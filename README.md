# MyEditer

本地 Markdown 编辑器：Tauri 2 + React + TypeScript + CodeMirror 6，Rust 负责文件读写与目录遍历。当前版本 `v0.2.0`。

应用图标为深靛蓝圆角方块 + 白色几何 `M`（对应 MyEditer 与编辑/预览双栏）+ 青色编辑光标；矢量母版位于 `src-tauri/icons/icon.svg`，由 `node scripts/generate-icons.mjs` 一键生成全套 Tauri 图标（PNG / ICO / ICNS）与 Web favicon。

## 功能

- 左侧仅保留文件夹树（懒加载子目录，隐藏项跳过）；可拖动右侧分隔条调整宽度（160–600px），侧栏与主窗口间的 `‹` 箭头一键收起，收起后左边缘显示 `›` 箭头点击展开；宽度与折叠状态本地保存
- CodeMirror 6 Markdown 编辑区
- 多文件标签页：顶部标签栏同时打开多个文件，点击切换、点 `×` 关闭；每个标签独立保留内容、光标、撤销栈与滚动位置，未保存标签显示橙色圆点且关闭时确认；打开新文件不丢弃已打开标签，同路径重复打开直接激活
- 输入 `/` 引入 Markdown 语法：行首或空白后输入 `/` 弹出补全菜单（17 项：标题、粗体、斜体、删除线、下划线、待办、列表、引用、行内/块代码、链接、图片、表格、分隔线），支持中英文关键词过滤、`↑↓` 选择、`Enter`/`Tab` 插入并选中占位文本、`Esc` 关闭；`./images/` 与 `https://` 等路径不误触发
- 右侧 markdown-it 实时预览（80ms 节流），默认开启，可在「视图 → 显示预览」勾选关闭；支持斜体 `*x*`、删除线 `~~x~~`、下划线 `<u>` / `<ins>`（仅白名单无属性标签，其余原始 HTML 仍转义）、GFM 待办事项 `- [ ]` / `- [x]`（点击预览复选框可直接切换并回写源码）
- 图片直接显示：相对路径（基于当前文档目录）、Windows 绝对路径、`file://` 本地图片自动转为 `data:` URL 渲染；每次预览重渲染按文件修改时间校验缓存（图片文件变更后重新打开文档或编辑即刷新），缺失或非法格式显示可读提示；远程 `http(s)` 图片原样保留
- 预览渲染风格可切换：GitHub 风格 / 简洁风格（后者标题无横线），持久化到设置；全体字号可在「设置 → 字号」选 12 / 14 / 16 / 18 px
- 原生菜单：
  - 文件 → 新建（`Ctrl+N`）、打开（`Ctrl+O`）、打开文件夹（`Ctrl+Shift+O`）、关闭文件夹、关闭、保存（`Ctrl+S`）、另存为（`Ctrl+Shift+S`）、退出
  - 视图 → 显示预览（勾选切换当前会话）
  - 设置 → 预览窗口（持久化并立即生效）、语言（中文 / English，菜单与界面即时切换）、渲染风格（GitHub 风格 / 简洁风格，持久化）、字号（12 / 14 / 16 / 18 px，全体字号，持久化）
  - 帮助 → 关于（原生弹窗第一行显示产品与版本，第二行显示技术栈说明）
- 保存统一通过「文件 → 保存」或 `Ctrl+S` / `Mod-s`，仅作用于当前标签；顶部标签栏显示各标签文件名与未保存圆点
- 关闭未保存标签时会提示确认；打开新文件、新建标签或切换根目录不会丢弃已打开标签
- 切换/关闭笔记根目录通过「文件 → 打开文件夹...」/「文件 → 关闭文件夹」，只影响文件树

## 环境要求

- Node.js 20+
- Rust 稳定版（通过 [rustup](https://rustup.rs/) 安装）
- Windows 需 MSVC C++ 构建工具（Visual Studio Build Tools）与 WebView2 Runtime

## Windows 注意事项

Tauri 在 Windows 上需要 MSVC 链接器。若未安装，请以管理员身份运行：

```powershell
winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

建议用 **PowerShell 或 CMD** 执行下面的命令：Git Bash 自带的 `link.exe` 会遮蔽 MSVC 链接器，导致编译失败。

## 运行

```bash
npm install
npm run tauri dev
```

生产构建：

```bash
npm run tauri build
```

仅运行前端（无 Rust 后端，文件相关命令不可用）：

```bash
npm run dev
```

开发时若 Vite 出现坏缓存（页面空白、模块转换异常），一条命令终止旧进程、清缓存并强制重启：

```bash
npm run dev:clean
```

## GitHub CI / 发版

- `.github/workflows/ci.yml`：push、PR（或手动触发）时在 `windows-latest` 上跑 `npm ci` → `npm run build` → `cargo check`，只检查编译是否正常，不发布任何东西。
- `.github/workflows/release.yml`：推送 `v*` 标签时触发（`windows-latest`，`contents: write`）。先由 `scripts/set-version.mjs` 把 tag 版本号同步到 `package.json` / `package-lock.json` / `tauri.conf.json` / `Cargo.toml` / `Cargo.lock`（仅 CI 工作区临时改写，不提交），再用 `tauri-apps/tauri-action@v1` 构建 NSIS 安装包并发布到同名 tag 的正式 GitHub Release（release notes 由 GitHub 自动生成）；最后用 runner 自带的 GitHub CLI 把编译产物 `src-tauri/target/release/myediter.exe` 以 `MyEditer_<version>_x64-portable.exe` 追加上传到同一 Release。每个 Release 因此同时提供 **NSIS 安装包**与**免安装可执行文件**（后者需系统已装 WebView2 Runtime）。

发版操作：

```bash
git tag v0.2.0
git push origin v0.2.0
```

tag 必须为严格 `v<semver>`（如 `v0.2.0` / `v0.2.1-beta.1` / `v1.0.0+build.1`，不允许前导零），含 `-` 的预发布版本自动标记为预发布。tag 推送只触发发版工作流，不会重复跑编译检查。本地 5 处版本字段已与 `v0.2.0` 同步，关于弹窗与安装包图标均与该版本一致。

## 目录结构

```
src/                  前端 React 应用
  App.tsx             主界面：文件树 / 编辑器 / 预览
  App.css             布局与预览样式
  i18n.ts             中英文界面文案
  markdown.ts         markdown-it 实例、安全下划线白名单、GFM 任务列表规则与待办回写
  images.ts           本地图片解析、data URL 缓存与加载失败占位
  tabs.ts             多标签文档模型与增删改/另存纯函数
  slashCommands.ts    输入 / 的 Markdown 语法补全命令与模板
scripts/
  dev-clean.mjs       一键终止旧 Vite、清缓存并以 --force 重启
  generate-icons.mjs  由 icon.svg 几何参数生成全套图标（PNG/ICO/ICNS）与 Web favicon
  set-version.mjs     发版时把 git tag 版本同步到 5 处版本字段
.github/workflows/    ci.yml（编译检查）、release.yml（tag 发版）
src-tauri/            Rust 后端
  icons/              应用图标资源（icon.svg 为矢量母版，含全尺寸 PNG / icon.ico / icon.icns）
  src/lib.rs          tauri 命令、设置持久化、本地化原生菜单与关于弹窗
  capabilities/       权限配置
notes/                默认示例笔记目录
```

## 后续可扩展

文件监听（`notify`）、全文搜索（`tantivy`）、虚拟滚动文件树、增量 Markdown 解析。
