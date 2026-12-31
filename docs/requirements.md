# MyEditer 需求文档

| 项目 | 内容 |
| --- | --- |
| 项目名称 | MyEditer（本地 Markdown 编辑器） |
| 文档版本 | v0.2.0 |
| 更新日期 | 2026-12-31 |
| 文档状态 | 基于 v0.2.0 实现整理（已配置应用图标并统一版本与发布信息） |
| 仓库路径 | `D:/workspace/MyEditer` |

---

## 1. 项目背景与目标

### 1.1 背景

需要一款运行在本地电脑上的 Markdown 编辑器，支持边编辑边实时渲染预览，并带有左侧文件夹树用于浏览本地笔记目录。**性能与响应速度是核心关注点**，技术选型上尽可能使用 Rust。

### 1.2 目标

| 编号 | 目标 | 说明 |
| --- | --- | --- |
| G1 | 本地离线可用 | 所有文件读写均在本机完成，不依赖网络服务 |
| G2 | 实时渲染 | 编辑区内容变更后自动更新右侧预览 |
| G3 | 文件夹浏览 | 左侧栏以树形结构展示目录，支持逐层展开与文件打开 |
| G4 | 性能优先 | 小安装包、低空闲内存、大文档编辑不卡顿 |
| G5 | 尽可能使用 Rust | 文件系统、目录扫描、对话框等重活由 Rust 承担 |

### 1.3 技术选型结论

选定 **Tauri 2 + React 19 + TypeScript + CodeMirror 6 + markdown-it**。

| 方案 | 安装包 / 空闲内存 | Rust 占比 | 文本编辑体验 | 结论 |
| --- | --- | --- | --- | --- |
| **Tauri 2**（选用） | 约 3–10 MB / 30–100 MB | 核心全 Rust，界面跑系统 WebView | 成熟（CodeMirror 6） | 最贴合性能 + Rust 目标 |
| egui / eframe | 极快，无 WebView | 100% | 较弱，中文 IME、选区、大文档需自研 | 次选 |
| iced | 快 | 100% | 文本组件不成熟、生态小 | 不推荐 |
| GPUI（Zed 同款） | 极致 | 100% | Zed 在用 | API 不稳定、文档少 |
| Electron | 80–200 MB / 150–400 MB | 0% | 最成熟 | 与性能和 Rust 目标冲突 |

选型理由：Markdown 编辑器最难的部分是**编辑体验**（光标、选区、撤销栈、中文输入法、大文档滚动），Web 生态已打磨成熟，自研性价比低；Tauri 让 Rust 聚焦在真正需要性能的 IO 与计算层。

---

## 2. 运行环境与构建

### 2.1 环境与依赖

| 层次 | 依赖 | 版本 / 要求 |
| --- | --- | --- |
| 桌面壳 | Tauri 2 | `tauri = "2"`、`tauri-plugin-dialog = "2"` |
| 前端框架 | React / ReactDOM | `^19.1.0` |
| 语言 | TypeScript | `~6.0.3` |
| 构建工具 | Vite / @vitejs/plugin-react | `^8.0.16` / `^6.0.2` |
| 编辑器 | CodeMirror 6（`codemirror`、`@codemirror/state`、`@codemirror/view`、`@codemirror/lang-markdown`） | `^6.x` |
| Markdown 渲染 | markdown-it | `^14.1.0` |
| Tauri JS API | `@tauri-apps/api`、`@tauri-apps/plugin-dialog` | `^2` |
| Rust | rustc / cargo | 稳定版（当前验证环境 1.100.1，edition 2024） |
| Windows 前置 | MSVC C++ 构建工具、WebView2 Runtime | Visual Studio 2022 Build Tools (VCTools) |

### 2.2 构建命令

```bash
npm install
npm run tauri dev      # 开发模式（需 PowerShell / CMD）
npm run tauri build    # 生产构建
npm run build          # 仅前端类型检查 + 打包
npm run dev            # 仅前端（文件相关命令不可用）
```

### 2.3 Windows 环境约束

1. 必须用 **PowerShell 或 CMD** 执行 Tauri 命令。Git Bash 自带的 `link.exe` 会遮蔽 MSVC 链接器，导致 `link: extra operand`。
2. MSVC 构建工具安装命令（管理员身份）：
   ```powershell
   winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
   ```
3. 国内网络下 rustup 建议使用镜像 `https://rsproxy.cn`，Cargo 镜像配置在 `C:/Users/lixia/.cargo/config.toml`。

---

## 3. 功能需求（已实现）

### 3.1 界面布局

三栏结构，窗口标题为 `MyEditer`，默认 `1280 × 820`，最小 `800 × 600`：

```
┌──────────────┬──────────────────────────────────────────┐
│              │ 标签栏（多文件标签 / 未保存圆点）            │
│ 侧边栏 260px ├───┬────────────────┬─────────────────────┤
│ 可拖动/折叠  │‹  │ 编辑区 CodeMirror│ 实时预览（可隐藏）  │
│ 仅文件夹树   │   │                │ markdown-it 渲染    │
│              │   │                │                     │
└──────────────┴───┴────────────────┴─────────────────────┘
```

- 预览关闭时，`.panes` 的 `grid-template-columns` 从 `1fr 1fr` 切换为 `1fr`，编辑区占满右侧空间。
- 侧边栏默认 `260px`，右侧 `5px` 分隔条可拖动调整到 `160–600px`（拖动期间直接改 DOM 尺寸，松手才写 `localStorage` 与 React state）；分隔条右侧 `18px` 箭头按钮 `‹` 一键把整个侧边栏收到最左边（宽度 0、分隔条隐藏），收起后该箭头变为 `›` 并贴在窗口最左边，点击重新展开。宽度与折叠状态存于 `localStorage`，重启后保持。
- 顶部 `40px` 标签栏横向列出已打开文档，每个标签显示文件名、未保存橙色圆点与 `×` 关闭按钮，当前标签高亮并带蓝色底线；不放置保存按钮、侧栏按钮与菜单提示文字，保存统一走「文件 → 保存」/`Ctrl+S`。
- 操作出错时在标签栏下方显示红色错误条。
- 界面文案随「设置 → 语言」在中英文之间即时切换（`src/i18n.ts`）。

### 3.2 文件夹树（`src/App.tsx` `TreeNode`）

| 需求 | 实现说明 |
| --- | --- |
| 默认根目录 | Rust `default_root` 依次探测 `cwd/notes` → `cwd/../notes` → `cwd` → `USERPROFILE/Documents` → `USERPROFILE`，取第一个存在目录；项目附带 `notes/welcome.md` 示例 |
| 切换根目录 | 菜单「文件 → 打开文件夹...」（`Ctrl+Shift+O`）调用 `pick_folder`，只切换根目录与文件树，保留已打开标签 |
| 关闭根目录 | 菜单「文件 → 关闭文件夹」清空文件树，侧边栏显示「未打开文件夹」占位；保留已打开标签，不丢弃文档 |
| 懒加载 | 目录首次展开时才调用 `list_dir` 拉取子项，缓存于组件 state，再次展开不重复请求 |
| 排序规则 | 目录排在文件前，同级按名称不区分大小写升序排序 |
| 过滤规则 | 跳过 `.` 开头的隐藏项，以及既非目录也非普通文件的条目 |
| 展开/折叠 | 点击目录节点切换 `▾` / `▸`；点击文件节点打开内容 |
| 当前高亮 | 与当前活动标签的 `path` 完全一致的文件行高亮显示 |
| 缩进 | 按深度 `12 + depth * 16` px 缩进 |

### 3.3 编辑区（`src/App.tsx` `MarkdownEditor`）

| 需求 | 实现说明 |
| --- | --- |
| 编辑器 | CodeMirror 6 + `basicSetup` + `markdown()` 语法高亮 |
| 内容同步 | `EditorView.updateListener` 在 `docChanged` 时把全文同步到当前标签的 `content` |
| 快捷键 | `Mod-s` 保存当前标签（原生菜单 `Ctrl+S` 同时触发，通过 `savingRef` 防重入） |
| 空态 | 未打开标签时显示引导文案「从左侧选择文件，或点击菜单『文件 → 新建』开始编辑」 |
| 多标签状态 | `src/tabs.ts` 管理 `DocTab[]` + `activeId`；`MarkdownEditor` 用 `Map<tabId, EditorState>` 缓存各标签完整 state（含光标、选区、撤销栈）与滚动位置，切换通过 `view.setState` 恢复，不重建 EditorView；同路径重复打开直接激活且不覆盖未保存内容；`Ctrl+S` 只写当前标签，异步保存后仅更新 `savedContent` 避免覆盖新输入 |
| 斜杠语法提示 | 基于已装 `@codemirror/autocomplete` 的 `autocompletion({ override: [slashCompletionSource(langRef)] })`；`src/slashCommands.ts` 提供 17 项语法模板（标题 1–3、粗体、斜体、删除线、下划线、待办、有序/无序列表、引用、行内/块代码、链接、图片、表格、分隔线），中英文文案随语言即时切换；仅当 `/` 位于行首或空白/左括号之后才触发，避免 `./images/`、`https://` 误弹；按命令 id 与中英文关键词过滤，`Enter`/`Tab` 插入并选中 `▏` 标记的占位文本，`Esc` 关闭 |
| 未保存确认 | 单标签 `content !== savedContent` 判定为 dirty；仅关闭脏标签时弹出 `window.confirm`，打开新文件、新建标签、切换根目录不丢弃内容故不弹确认 |

### 3.4 实时预览

| 需求 | 实现说明 |
| --- | --- |
| 渲染器 | `markdown-it`，配置 `html: false`（禁用原始 HTML，防止注入）、`linkify: true`、`breaks: false`；通过 `safe_underline` core rule 仅放行无属性 `<u>` / `<ins>` 标签，并放行 `file://` 链接供图片解析 |
| 节流 | `content` 变化后 80ms `setTimeout` 去抖，避免每次按键全量解析 |
| 默认状态 | 由「设置 → 预览窗口」决定（默认 `true`，持久化于 `settings.json`）；「视图 → 显示预览」可临时开关当前会话 |
| 样式 | 支持标题、段落、列表、引用、行内代码、代码块、表格、链接、图片、斜体 `*x*` / `_x_`（`em`，`italic` 叠加 `inline-block + skewX(-10deg)` 使中文可见倾斜，英文叠加轻微倾斜仍自然）、删除线 `~~x~~`（`s`，`line-through` + 灰色）、下划线 `<u>` / `<ins>`（`text-underline-offset: 0.12em`） |
| 下划线 | `html: false` 下 `<u>` / `<ins>` 原本会被转义；`src/markdown.ts` 的 `safe_underline` core rule 将 inline 文本节点中的 `<u>`、`</u>`、`<ins>`、`</ins>` 拆成 `html_inline` 标签节点，标签内部仍正常解析 Markdown 语法（如 `<u>**粗体**</u>`）；带属性标签（`<u class=x>`）与 `<script>` 等其它原始 HTML 仍被转义 |
| 图片显示 | `src/images.ts` 对渲染后 `<img>` 的非远程 `src` 调用 Rust `resolve_image`：相对路径基于当前文档目录（无文档时基于根目录），支持 Windows 绝对路径与 `file://` URL、解码 `%XX`、规范化 `.` / `..`、限制 10 MB 与白名单格式（png/jpg/jpeg/gif/webp/bmp/svg/ico/avif），转为 `data:` URL 后交给 WebView 直接渲染；以 `mtime` 版本号做增量缓存（仅随 `content` / `imageBaseDir` 变化触发预览重渲染时校验，图片文件变更后重新打开文档或编辑即刷新），避免每次按键重复编码；缺失或非法图片显示红色 `.image-error` 提示，远程 `http(s)` 与 `data:` URL 原样保留 |
| 全体字号 | 「设置 → 字号」选 `12 / 14 / 16 / 18 px`（默认 14，持久化于 `settings.json` 的 `fontSize`）；写入根 `font-size`，CSS 用 `rem`/`em` 相对单位、CodeMirror 主题用 `1rem`，标签栏/侧栏/编辑器/预览同步变化，固定布局尺寸（侧栏宽度、标签栏高度）不缩放 |
| 待办事项 | `src/markdown.ts` 通过 markdown-it core rule 解析 GFM 任务列表 `- [ ]` / `- [x]` / `* [ ]` / 编号列表，渲染 `<ul class="task-list">` 与 `input.task-checkbox`；`data-task-line` 携带 `list_item_open.map[0]`（0-based 源码行号），点击复选框经 `toggleTaskLine` 做单字符最小替换并调用 CodeMirror `dispatch` 回写源码，不重置光标或撤销栈；代码块内 `- [ ]` 不会被误解析 |
| 渲染风格 | 「设置 → 渲染风格」切换，持久化于 `settings.json` 的 `renderStyle`：`github`（默认，h1/h2 带下划线）与 `clean`（标题无横线）；前端通过 `<article data-render-style>` + CSS 属性选择器切换，不改动解析结果 |

### 3.5 原生菜单与文件操作

菜单在 Rust 侧通过 `MenuBuilder` / `SubmenuBuilder` / `MenuItemBuilder` / `CheckMenuItemBuilder` 构建。

| 菜单 | 项目 | 快捷键 | 行为 |
| --- | --- | --- | --- |
| 文件 | 新建 | `Ctrl+N` | 新建未命名标签并激活，不影响其他标签；保存时走「另存为」 |
| 文件 | 打开... | `Ctrl+O` | 弹出文件对话框（筛选 `md` / `markdown`）；已打开同路径则直接激活，否则新开标签 |
| 文件 | 打开文件夹... | `Ctrl+Shift+O` | 弹出文件夹对话框，切换左侧文件树根目录；保留已打开标签 |
| 文件 | 关闭文件夹 | — | 清空文件树（非退出应用）；保留已打开标签 |
| 文件 | 关闭 | — | **关闭当前标签页**（非退出应用）；未保存时先确认 |
| 文件 | 保存 | `Ctrl+S` | 有路径则直接写回；未命名文档转「另存为」 |
| 文件 | 另存为... | `Ctrl+Shift+S` | 弹出保存对话框，写入后刷新左侧文件树 |
| 文件 | 退出 | — | Rust 侧 `app.exit(0)` 退出应用 |
| 视图 | 显示预览 | — | 勾选式菜单项，默认跟随设置；控制当前会话右侧预览显隐 |
| 设置 | 预览窗口 | — | 勾选式菜单项（旧文案「默认开启预览窗口」），写入 `%APPDATA%/com.workbuddy.myediter/settings.json`；下次启动沿用，并立即作用于当前会话 |
| 设置 | 语言 → 中文（简体） / English | — | 勾选式菜单项，重建本地化原生菜单并广播 `settings-changed`，前端界面同步切换，持久化 |
| 设置 | 渲染风格 → GitHub 风格 / 简洁风格（English：GitHub / Clean） | — | 勾选式菜单项，写入 `settings.json` 的 `renderStyle` 并广播 `settings-changed`，前端切换 `data-render-style`，持久化；子项标签不含括号说明 |
| 设置 | 字号 → 12 px / 14 px / 16 px / 18 px | — | 勾选式菜单项，写入 `settings.json` 的 `fontSize` 并广播 `settings-changed`，前端设置根 `font-size`，持久化 |
| 帮助 | 关于 | — | 原生消息弹窗正文两行：第一行应用名与版本（`CARGO_PKG_VERSION`），第二行技术栈说明 |

---

## 4. 系统架构与接口

### 4.1 分层

```
前端 WebView（React + CodeMirror + markdown-it）
   ├─ App.tsx / App.css / i18n.ts
   ├─ markdown.ts（markdown-it 实例 + 安全下划线白名单 + GFM 任务列表规则 + 待办回写）
   └─ images.ts（本地图片路径解析、data URL 缓存与错误占位）
        │  invoke / listen  (Tauri IPC, serde 序列化)
        ▼
Rust 核心层（src-tauri/src/lib.rs）
   ├─ 文件命令：default_root / list_dir / read_file / write_file / resolve_image
   ├─ 设置命令：get_settings（settings.json 持久化）
   ├─ 对话框命令：pick_folder / pick_file / save_file_dialog
   └─ 原生菜单：build_menu（中英文本地化）+ register_menu_events + 关于弹窗
```

配置：`tauri.conf.json`（窗口 / 构建 / 打包）、`capabilities/default.json`（权限 `core:default`、`dialog:default`）；开发脚本 `scripts/dev-clean.mjs`（`npm run dev:clean` 一键清缓存重启）。

### 4.2 Rust 命令清单（IPC 入站）

| 命令 | 签名 | 说明 |
| --- | --- | --- |
| `default_root` | `fn() -> Result<String, String>` | 返回默认根目录 |
| `list_dir` | `fn(path: String) -> Result<Vec<FileEntry>, String>` | 列目录，`FileEntry { name, path, isDir }`（serde camelCase） |
| `read_file` | `fn(path: String) -> Result<String, String>` | 读取 UTF-8 文本 |
| `write_file` | `fn(path: String, content: String) -> Result<(), String>` | 写入文件 |
| `get_settings` | `fn(state: State<'_, AppState>) -> Result<SettingsView, String>` | 返回 `{ defaultPreview, language, renderStyle, fontSize, previewVisible }`；`AppState` 通过 `app.manage(state.clone())` 注册，前端据此初始化语言、渲染风格、字号与当前会话预览状态 |
| `pick_folder` | `async fn(app: AppHandle) -> Result<Option<String>, String>` | 选择文件夹 |
| `pick_file` | `async fn(app: AppHandle) -> Result<Option<String>, String>` | 选择 Markdown 文件 |
| `save_file_dialog` | `async fn(app: AppHandle) -> Result<Option<String>, String>` | 选择保存路径 |
| `resolve_image` | `fn(src: String, base_dir: String, cached_version: Option<u64>) -> Result<ResolvedImage, String>` | 解析本地图片路径并返回 `{ dataUrl: Option<String>, version: u64 }`；`version` 为文件修改时间纳秒，与 `cached_version` 一致时只返回版本不重复编码 |

> 约束：Tauri 2 中定义在 `lib.rs` 根作用域的 `#[tauri::command]` 函数**不能加 `pub`**，否则报 `E0255: __cmd__xxx is defined multiple times`。

### 4.3 事件清单（IPC 出站）

| 事件名 | Payload | 发送方 | 接收方 | 用途 |
| --- | --- | --- | --- | --- |
| `menu-action` | `string`（`"new" / "open" / "open_folder" / "close_folder" / "close" / "save" / "save_as"`） | Rust `on_menu_event` | 前端 | 触发对应文件操作 |
| `preview-state` | `boolean`（菜单勾选后的新状态） | Rust `on_menu_event` | 前端 | 幂等设置 `previewVisible` |
| `settings-changed` | `SettingsView`（`{ defaultPreview, language, renderStyle, fontSize, previewVisible }`） | Rust `on_menu_event` | 前端 | 同步界面语言、渲染风格、全体字号与 Rust 当前会话预览状态，避免切换语言时重置临时预览开关 |

Rust 是预览与设置勾选状态的唯一数据源：`AppState`（`Arc<Mutex<Settings>>` + `Arc<AtomicBool>` + 菜单句柄）保存状态；Windows/muda 会在派发菜单事件前预翻转 `CheckMenuItem`，因此每次事件后通过 `sync_checks` 显式回写所有勾选项，并 `emit("preview-state", next)` / `emit("settings-changed", settings)`，前端直接 `set` 而非 `toggle`。

### 4.4 持续集成与发版（GitHub Actions）

| 工作流 | 触发 | 运行器 / 权限 | 行为 |
| --- | --- | --- | --- |
| `.github/workflows/ci.yml` | `push`（任意分支）、`pull_request`、`workflow_dispatch` | `windows-latest` / `contents: read` | `actions/setup-node@v4` + `dtolnay/rust-toolchain@stable` + `swatinem/rust-cache@v2`，依次 `npm ci`、`npm run build`（tsc + vite build）、`cargo check --manifest-path src-tauri/Cargo.toml`；只检查编译，不发版 |
| `.github/workflows/release.yml` | `push` 到 `v*` 标签 | `windows-latest` / `contents: write` | 先经 `env: TAG` 传入 tag 并 `node scripts/set-version.mjs "$TAG"` 同步版本，再 `npm ci`，`tauri-apps/tauri-action@v1` 以 `args: '--bundles nsis'` 构建并以同名 tag 建正式 Release（`generateReleaseNotes: true`，tag 名含 `-` 的预发布版本自动设 `prerelease`）；最后用 runner 预装的 GitHub CLI 把裸编译产物 `src-tauri/target/release/myediter.exe` 重命名为 `MyEditer_<version>_x64-portable.exe` 追加上传（`gh release upload "$TAG" "$asset" --clobber`），每个 Release 同时含 NSIS 安装包与免安装 exe |

`scripts/set-version.mjs` 是版本号唯一写入点：tag 必须为严格 `v<semver>`（如 `v0.1.2`、`v0.1.2-beta.1`、`v1.0.0+build.1`，拒绝前导零与空预发布段），同步 `package.json`、`package-lock.json`（含 `packages[""].version`）、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`（仅 `[package]` 段）、`src-tauri/Cargo.lock`（`myediter` 包），非法 tag 非零退出；写入采用临时文件 + 替换并保留原文件行尾，CI 内临时改写不提交回仓库。tag 名通过 `env: TAG` 传给脚本而非直接插值进 `run`，避免 git tag 中的 shell 元字符造成命令注入。

发版操作：`git tag v0.2.0 && git push origin v0.2.0`。两条工作流触发条件互斥（分支推送 vs tag 推送），tag 推送不会重复跑 CI。

---

## 5. 非功能需求

| 类别 | 要求 | 当前实现 / 状态 |
| --- | --- | --- |
| 性能 | 启动快、低内存、输入流畅 | Rust 承担 IO；80ms 预览去抖；文件树懒加载；Release 配置 `lto = true`、`opt-level = 3`、`codegen-units = 1`、`strip = true`、`panic = "abort"` |
| 体积 | 安装包远小于 Electron | Tauri 2 复用系统 WebView；当前前端产物约 941 kB（gzip 325 kB，CodeMirror 占大头，可后续按需裁剪） |
| 稳定性 | 不出现 UI 线程死锁 / 挂起 | 对话框命令必须用 `async fn`；菜单监听处理 StrictMode 异步 cleanup 竞态；保存操作 `savingRef` 防重入 |
| 安全性 | 禁止渲染不受信 HTML | `markdown-it` 设置 `html: false` + 仅白名单 `<u>` / `<ins>` 无属性标签；图片读取限本地路径白名单后缀与 10 MB，输出受控 `data:image/...` URL；Tauri capability 仅开放 `core:default` 与 `dialog:default`；当前 `csp: null`（待收紧） |
| 可维护性 | 前后端职责清晰 | 前端只管 UI 与状态，文件与系统交互全在 Rust 侧，通过明确命令/事件契约通信 |

### 5.1 关键设计约束（已踩坑并修复）

1. **对话框死锁（AppHang）**：`pick_folder` / `pick_file` / `save_file_dialog` 若写成同步 `#[tauri::command] fn`，内部调用 `blocking_pick_*` 会阻塞主线程导致 Windows 判定 `Application Hang (ID 1002 / AppHangB1)` 并终止进程。Tauri 官方要求 `blocking_*` 只能用于 `async fn` 命令。现已全部改为 `async fn`。
2. **StrictMode 双重监听**：`main.tsx` 启用 `React.StrictMode`，开发模式下 useEffect 执行两轮；`listen()` 返回 Promise，首次 cleanup 时 `unlisten` 尚未赋值，导致残留监听器 → 菜单事件被处理两次 → 预览开关翻转两次无效。现用 `cancelled` 标志在 `.then` 中注销迟到监听器。
3. **幂等状态同步 + muda 预翻转陷阱**：Windows 上 `muda` 在派发 `MenuEvent` 之前已对 `CheckMenuItem` 做了 `state.checked = !state.checked` 并 `set_checked`。若事件回调里再 `is_checked()` 取反，会把勾选改回原值，导致「显示预览」永远无法关闭。现以 Rust `AtomicBool` 为唯一数据源、直接 `set_checked(next)` 并 `emit("preview-state", next)`，前端直接 `set` 而非 `toggle`。
4. **快捷键防重入**：原生 `Ctrl+S` 与 CodeMirror `Mod-s` 会同时触发，用 `savingRef` 防止重复弹保存对话框。
5. **菜单注册时机**：菜单通过 `tauri::Builder::menu(|app| build_menu(app))` 在 `Builder::build` 阶段注册为应用级菜单，而非在 `.setup()` 里 `app.set_menu()` 排队到主线程后者执行；后者在 WebView2 初始化受阻时会丢失菜单（窗口无菜单栏、菜单事件不触发）。`Builder::menu` 在事件循环和窗口创建前完成，实测 `GetMenu` 非空且「显示预览」勾选状态可正常切换。
6. **诊断注意**：不要把诊断日志写进 `src-tauri/`，会触发 dev 文件监听重建、干扰手动启动的进程实例。
7. **状态注册类型**：`app.manage()` 必须注册 `AppState` 本身（内部字段为 `Arc<Mutex<...>>` 并 `#[derive(Clone)]`），若注册 `Arc<AppState>`，命令的 `State<'_, AppState>` 会报 `state not managed`。
8. **原生弹窗多行文本（更正）**：Windows 上 `tauri-plugin-dialog` 经 rfd 的 `TaskDialogIndirect` 传递 `pszContent`，**支持 `\n` 换行**，正文可以分两行。此前误判为「对话框截断多行」并把版本与技术栈合并成单行，实际是截图脚本在高 DPI（`devicePixelRatio=2`）下按 `GetWindowRect` 的逻辑像素尺寸截取，只拍到窗口左上 1/4 区域；按 2× 物理像素截图即可看到完整两行。验证截图须做 DPI 适配，不要据此改产品文案。
9. **本地化菜单重建**：切换语言时用 `build_menu` 生成新菜单并 `app.set_menu`，只有语言真正变化才重建，避免重复点击导致菜单 ID 持续增长；`on_menu_event` 是一次性注册的 App 级监听，无需重复注册；必须 `set_menu` 成功后再替换 `state.menu` 句柄，失败时旧菜单仍可用。
10. **设置健壮性**：`Settings` 加 `#[serde(default)]` 容忍缺字段；写入采用同目录临时文件 + 替换避免半截配置；所有 `Mutex` 通过 `lock()` 在中毒时 `into_inner()` 恢复（`release` 配置 `panic = "abort"`，不可直接 `expect`）；`settings-changed` / `get_settings` 下发 `SettingsView` 携带 Rust 当前会话 `previewVisible`，前端不自行推导预览状态。
11. **状态归属**：`settings.json` 只存菜单设置项（`defaultPreview` / `language` / `renderStyle` / `fontSize`）；侧边栏宽度与折叠状态是纯 UI 视图状态，存 `localStorage`，不进入 Rust 存档，避免为布局改动引入新 IPC 命令与存档迁移。新增设置字段一律靠 `#[serde(default)]` + `normalize_*` 兼容旧存档与非法值。
12. **Vite 坏缓存一键清除**：连续多次编辑同一 dev 会话时，Vite 偶尔缓存到空的模块转换结果，页面 `#root` 空白并报 `does not provide an export named 'default'`，而 `npm run build` 正常。`npm run dev:clean`（`scripts/dev-clean.mjs`）用 `netstat -ano`（**不带 `-p`**，否则漏掉 Vite 监听的 IPv6 `[::1]:1420`）定位端口PID，仅终止 `node.exe`，删除 `node_modules/.vite` 后以 `vite --force` 重启，整个清理 + 启动约 0.5 秒；非 node 进程占用端口时只告警不误杀。
13. **任务列表行号定位**：GFM 任务列表解析不能靠条目出现序号映射源码（代码块、缩进、列表类型都会造成偏移），用 `list_item_open.map[0]` 的 0-based 行号写入 `data-task-line`，另用 `data-task-text` 携带渲染时的行文本快照；点击先 `preventDefault()`，仅当源码该行文本与快照一致时才按行匹配并只替换 `[ ]` ↔ `[x]` 括号内一个字符，避免 80ms 预览滞后期间增删行改错行。行匹配支持缩进、编号列表与引用块（`> - [ ]`）。
14. **中文斜体合成**：`:root` 设 `font-synthesis: none`，且微软雅黑等中文字体无真正斜体字面、WebView2/DirectWrite 对 CJK 不做字形合成；仅给 `.markdown-body em` 放开 `font-synthesis: style` 或改 `oblique 25deg` 实测中文仍直立。最终用 `display: inline-block; max-width: 100%; margin: 0 0.04em; font-style: italic; font-synthesis: style; transform: skewX(-10deg)` 合成视觉斜体，`max-width` 防长段斜体横向溢出，小 `margin` 补偿 inline-block 吸收的相邻空格，英文 `italic` 叠加轻微倾斜仍自然。验收必须截图肉眼确认，不能只看 `computedStyle.fontStyle`。
15. **下划线安全白名单**：直接把 `html: false` 改成 `html: true` 会让 `<script>` 等任意原始 HTML 进入预览，破坏安全边界。保持 `html: false`，在 `safe_underline` core rule 中只把 inline 文本节点里的完整无属性标签 `<u>` / `</u>` / `<ins>` / `</ins>` 转为 `html_inline` 节点；其余 HTML 仍走默认转义。拆节点而非整段替换，使 `<u>**粗体**</u>` 内部 Markdown 仍然生效。
16. **本地图片显示**：WebView 不能直接加载任意本地磁盘路径（且 markdown-it 会把含空格路径编码成 `%20`、拒绝 `file://` 协议）。方案为 Rust `resolve_image` 解码 `%XX`、支持 `file://`（仅图片后缀放行，普通 `file://` 链接降级为不可点击 `<span>`）、基于当前文档目录解析相对路径、规范化 `.` / `..`、白名单校验后缀与 10 MB 上限后编码为 `data:` URL；前端 `resolveImages` 异步替换 `src`，同批次相同图片 IPC 去重，用 `mtime` 版本号缓存（上限 200 条）避免每次按键重复编码，文档重渲染时按 `mtime` 校验刷新缓存。失败时显示 `.image-error` 而非静默破图；远程图片原样保留。
17. **应用图标与版本一致性**：以 `src-tauri/icons/icon.svg` 为矢量母版（深靛蓝 `#1E3A8A→#2563EB` 圆角方块 + 白色几何 `M` + 青色 `#22D3EE` 编辑光标），`scripts/generate-icons.mjs` 用纯 Node 按同一套几何参数生成 14 个 PNG、含 16/32/48/64/128/256 的 `icon.ico`、8 chunk 的 `icon.icns` 和 `public/myediter-icon.svg`（`index.html` favicon），零第三方依赖且可重复生成；`tauri.conf.json` 的 `bundle.icon` 引用该套资源，Windows 安装包与 exe 图标随之更新。版本号统一由 `scripts/set-version.mjs` 同步 5 处字段，仓库原有 `v0.1.2` 标签已存在，故本次升至 `v0.2.0`（高于既有 tag）；关于弹窗由 `CARGO_PKG_VERSION` 读取，README / 需求文档 / 发版示例 tag 与之保持一致。

---

## 6. 验收标准

| 编号 | 场景 | 期望结果 |
| --- | --- | --- |
| A1 | 首次启动 | 自动加载 `notes/`，打开 `welcome.md` 相关目录，三栏显示，预览默认开启 |
| A2 | 展开文件夹树 | 目录在前、隐藏项不显示、子目录懒加载、点击文件加载内容到编辑区 |
| A3 | 编辑 Markdown | 80ms 后右侧预览同步更新，标题/列表/代码块等样式正确 |
| A4 | 视图 → 显示预览 | 取消勾选后预览消失、编辑区占满；再次勾选恢复预览；菜单勾选状态与显示一致 |
| A5 | 文件 → 新建 | 新增「未命名.md」空标签并激活，原有标签保留；输入后可保存 |
| A6 | 文件 → 保存 / 另存为 | 内容写盘成功，未保存圆点消失，左侧文件树刷新 |
| A7 | 文件 → 打开 | 可选择 `.md` 文件并新开标签加载；同路径重复打开直接激活且不覆盖未保存内容，不再弹切换确认 |
| A8 | 文件 → 关闭 / 退出 | 关闭仅关闭当前标签页（未保存时确认）；退出关闭整个应用 |
| A9 | 文件 → 打开文件夹... / 关闭文件夹 | 打开时切换根目录并刷新文件树；关闭后清空文件树、显示「未打开文件夹」；两种操作均保留已打开标签；侧边栏仅显示文件夹树，无其他控件 |
| A11 | 窗口标题 | 左上角标题为 `MyEditer`，不含 `- Markdown` 后缀 |
| A12 | 工具栏精简 | 顶部为标签栏，无保存按钮、无「菜单：文件 / 视图」提示；保存仅通过「文件 → 保存」/`Ctrl+S` |
| A13 | 设置 → 预览窗口 | 取消勾选后预览关闭并写盘，重启后保持；再次勾选恢复 |
| A14 | 设置 → 语言 / 帮助 → 关于 | 切换 English 后菜单与界面均为英文且重启保持；「关于」弹窗正文第一行标题与版本、第二行技术栈说明 |
| A15 | 设置 → 渲染风格 | 切到「简洁风格」后标题无横线、菜单勾选与 `settings.json` 一致；切回 GitHub 风格恢复横线；重启后保持 |
| A16 | 侧边栏宽度与折叠 | 拖动分隔条可改变宽度（160–600px）；侧栏边缘箭头可收起 / 展开；刷新与重启后宽度和状态保持 |
| A17 | 老存档兼容 | `settings.json` 缺 `renderStyle` / `fontSize` 时分别回落 `github` / `14`，菜单与预览样式、字号均为默认 |
| A18 | 侧栏边缘箭头折叠 | 侧栏与主窗口间显示 `‹`，点击后侧栏宽度 0、箭头变 `›` 贴左边缘，再点恢复；工具栏无 `☰`；拖动宽度与重启状态保持 |
| A19 | 斜体 / 删除线 / 待办 | `*x*` 与 `~~x~~` 渲染为 `<em>`（斜体）/ `<s>`（删除线）；`- [ ]` / `- [x]` 显示复选框，点击切换并最小替换回写源码与编辑器 |
| A20 | Vite 坏缓存一键清除 | `npm run dev:clean` 终止 1420 上的旧 node 进程、清 `node_modules/.vite` 并以 `vite --force` 重启，数秒内 1420 返回 200 |
| A21 | 渲染风格子项文案 | 「设置 → 渲染风格」子项不含括号说明（中文「GitHub 风格 / 简洁风格」，英文「GitHub / Clean」） |
| A22 | 中文斜体可见 | 预览 `*中文斜体*` 截图肉眼可见倾斜，删除线与英文斜体保持正常 |
| A23 | 全体字号 | 「设置 → 字号」12/14/16/18 px 切换后标签栏、侧栏、编辑器、预览文字同步变化，菜单勾选与 `settings.json` 一致，重启保持 |
| A24 | 设置 → 预览窗口文案 | 中文菜单项显示「预览窗口」（英文 `Preview Window`），勾选与预览显隐、持久化设置同步 |
| A25 | 下划线 `<u>` / `<ins>` | 预览显示下划线且标签内部 Markdown 生效；`<script>` 与带属性标签仍被转义 |
| A26 | 图片直接显示 | 相对路径、Windows 绝对路径与 `file://` 本地图片在预览中直接显示；缺失图片显示可读错误提示，图片文件变更后重新打开文档或编辑时按 mtime 刷新 |
| A27 | GitHub CI 编译检查 | `.github/workflows/ci.yml` 在 push / PR 触发，`npm ci`、`npm run build`、`cargo check` 三步全绿；tag 推送不触发该工作流 |
| A28 | tag 自动发版 | `.github/workflows/release.yml` 在 `v*` tag 推送触发；版本号由 tag 同步到 5 处字段，构建 NSIS 安装包并发布到同名 tag 的正式 GitHub Release（自动生成 release notes），同时追加上传免安装 `MyEditer_<version>_x64-portable.exe` |
| A29 | 多文件标签页 | 同时打开多个文件形成标签栏；切换后各自内容、光标、撤销栈与滚动位置保持；脏标签显示圆点且关闭时确认；同路径重复打开直接激活；保存/预览/待办回写只作用于当前标签 |
| A30 | 输入 `/` 引入 Markdown 语法 | 行首或空白后输入 `/` 弹出 17 项中英双语语法菜单，过滤 `/h2`、`/下划线` 等，Enter/Tab 插入模板并选中占位文本，Esc 关闭；`./images/`、`https://` 不误触发；语言切换后菜单文案同步 |
| A31 | 应用图标与版本一致性 | 窗口、任务栏、NSIS 安装包与 Web favicon 均显示新几何 M 图标，无 Tauri 默认圆环图标；5 处版本字段、关于弹窗、README、需求文档与发版示例 tag 均为 `v0.2.0` |
| A10 | 构建 | `cargo check`、`npm run build`、`npm run tauri dev` 均通过，应用无 AppHang |

---

## 7. 后续迭代需求（规划中，尚未实现）

按优先级排列：

| 优先级 | 需求 | 说明 |
| --- | --- | --- |
| P1 | 文件监听（`notify`） | Rust 后台监听目录变化，外部改动自动同步到文件树与当前文档 |
| P1 | 虚拟滚动文件树 | 大目录（上千文件）只渲染可视区节点 |
| P2 | 全文搜索（`tantivy`） | Rust 侧索引，支持跨目录内容/文件名检索 |
| P2 | 增量 Markdown 解析 | 大文档只重渲染变更块，避免每次重建整棵 AST 与 `innerHTML` |
| P2 | 元数据缓存（`rusqlite`） | 目录快照与解析结果缓存，优化冷启动 |
| P3 | 语法高亮增强 | 代码块使用 Shiki / highlight.js 高亮 |
| P3 | 数学公式与图表 | KaTeX 公式、Mermaid 图表 |
| P3 | 编辑器增强 | 自动保存、拼写检查、主题切换、分屏拖拽调整比例 |
| P3 | 安全加固 | 配置严格 CSP；完善「打开文件夹」前的未保存确认 |

---

## 8. 附：当前实现验证记录

- `npm run build`：通过（产物约 941.59 kB，gzip 324.68 kB）
- `cargo check`：通过
- `npm run tauri dev`：编译成功并启动 `myediter.exe`，Vite 开发服务器 `http://localhost:1420/` 返回 200
- 已知问题：曾因对话框命令在同步 `#[tauri::command]` 中调用 `blocking_*` 触发 Windows `Application Hang (ID 1002 / AppHangB1)`，已改为 `async fn` 消除该代码缺陷。但**后台任务方式运行 `tauri dev` 仍会在数分钟后复现 AppHangB1**（2026-12-23 20:16:40 再次记录到 `Application Hang 1002`，随后 `myediter.exe` 以退出码 1 结束）；前台独立运行 / 持续监控时未复现，代码层无周期性阻塞任务，高度怀疑与后台任务会话空闲时被宿主或系统冻结窗口消息循环有关。建议用户在自己本地前台终端运行 `npm run tauri dev`，而非依赖后台任务长期托管
- **A4「视图 → 显示预览」实测通过（2026-12-23 21:30）**：启动 Vite + `myediter.exe`，通过 Win32 `GetMenu` 定位「视图 → 显示预览」（`WM_COMMAND`）连续点击 4 次，并通过 WebView2 CDP 读取实时 DOM，结果：

  | 步骤 | 菜单勾选 | `.preview-pane` | `.panes` grid 列 | 窗口响应 |
  | --- | --- | --- | --- | --- |
  | 初始 | `True` | 存在 | `1fr 1fr` | 是 |
  | 点击 1 | `False` | 不存在 | `1fr` | 是 |
  | 点击 2 | `True` | 存在 | `1fr 1fr` | 是 |
  | 点击 3 | `False` | 不存在 | `1fr` | 是 |
  | 点击 4 | `True` | 存在 | `1fr 1fr` | 是 |

  菜单勾选状态与前端预览面板显隐完全同步，预览可正常关闭与恢复；最终状态恢复为预览开启。
- **本机 WebView2 环境注意**：2026-12-23 19:48 系统更新 WebView2 运行时到 `159.0.4402.78` 后，在该会话中启动的子进程默认缺少 `--type=renderer`，导致 WebView 区域黑屏/CDP 超时；设置 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--no-sandbox --disable-gpu --remote-debugging-port=9222"` 后 renderer 正常启动并加载 `http://localhost:1420/`。这是宿主环境/运行时问题，非应用代码缺陷；若遇到黑屏，可尝试重启系统或回退 WebView2 运行时。
- **A12–A14 实测通过（2026-12-23 21:55）**：`npx tsc --noEmit`、`npm run build`、`cargo build` 均通过；Win32 菜单点击 + CDP DOM 核对结果：
  - 工具栏 `.primary-btn` / `.hint` / `.toolbar-actions` 数量均为 0，仅显示文件名；「文件 → 保存（`Ctrl+S`）」仍存在。
  - 「视图 → 显示预览」勾选与 `.preview-pane` 同步（`True/False` ↔ `1fr 1fr`/`1fr`）。
  - 「设置 → 默认开启预览窗口」取消勾选后复选框与预览同步关闭，`settings.json` 写入 `defaultPreview: false`；设成 English 后菜单全英文化、前端 `htmlLang=en`、空态文案变英文；重启应用后英文菜单、预览关闭、两个勾选状态全部保持。
  - 「帮助 → 关于」弹出 `#32770` 原生对话框，标题 `About MyEditer`，正文显示 `MyEditer v0.1.0 — A fast local Markdown editor built with Tauri 2, Rust, React and CodeMirror 6.`。
  - 切回中文并恢复默认预览后，菜单与前端恢复中文、预览开启，`settings.json` 为 `{"defaultPreview": true, "language": "zh"}`。
- **A15–A17 实测通过（2026-12-26 10:30）**：`npx tsc --noEmit`、`npm run build`、`cargo build` 均通过；以「老存档」（`{"defaultPreview": true, "language": "zh"}`，缺 `renderStyle`）启动，Win32 菜单点击 + WebView2 CDP 读 DOM + Win32 截图：
  - 老存档回落 `github`：菜单「GitHub 风格」勾选、`data-render-style=github`、h1/h2 `border-bottom: 1px solid`。
  - 切「简洁风格」：`data-render-style=clean`、h1/h2 边框 `0px / none`、菜单勾选 `(False, True)`、`settings.json` 写入 `"renderStyle": "clean"`；切回 GitHub 恢复横线；再切回简洁风格，三次切换勾选与 DOM 始终一致。
  - 英文菜单重建后（`Settings → Render Style`）切换风格同样生效，`settings.json` 与 `data-render-style` 同步；切回中文后勾选状态保持。
  - 拖动分隔条：侧栏 `260px → 360px`，`localStorage` 记录 `360`；点 `☰` 折叠后侧栏 `0px`、分隔条数 0，再点恢复 `360px`；重启应用后宽度 `360px`、展开状态、简洁风格、菜单勾选全部保持。
  - 「关于」弹窗按 2× DPI 物理像素截图：正文第一行 `MyEditer v0.1.0`，第二行 `基于 Tauri 2、Rust、React 与 CodeMirror 6 的本地轻量 Markdown 编辑器。`，分行显示正常（同时更正 5.1 第 8 条此前的错误归因）。
- **独立审查后回归（2026-12-26）**：修掉拖动期间 `widthRef` 被重渲染覆盖的竞态（改为实时宽度唯一来源），补 `blur`/卸载时清理拖动监听与光标。实测拖动中途触发菜单重渲染宽度仍为 360、松手写盘 360；触发 `blur` 后光标与 `userSelect` 复位、后续 `mousemove` 不再改宽度；重启后全部状态保持。
- **A18–A20 实测通过（2026-12-26 10:55）**：`npx tsc --noEmit`、`npm run build`、`cargo check` 通过；Win32 + WebView2 CDP 验证：
  - 侧栏：展开态 `‹` 位于 `x=165`（侧栏 160 + 分隔条 5），点击后侧栏 `0`、分隔条 `0`、`›` 位于 `x=0`，再点恢复；拖动 `160→260` 仍生效且 localStorage 记录 `260`；工具栏 `.sidebar-toggle` 数量为 0。
  - Markdown：确认 `markdown-it` 默认已解析斜体 `<em>` 与删除线 `<s>`（含 CJK 紧贴），补强 CSS 后实测 `font-style: italic` 与 `line-through` + 灰色；新增 GFM 任务列表 core rule 后，`- [ ]` / `- [x]` 渲染为 `input.task-checkbox`（`data-task-line=4/5`），代码块内 `- [ ]` 不误解析；点击三个来回均正确切换源码对应字符（`- [ ] 待办一` ↔ `- [x] 待办一`、`- [x] 已完成` ↔ `- [ ] 已完成`）并同步预览。
  - `npm run dev:clean`：实测终止占用 `[::1]:1420` 的旧 Vite PID、清理 `node_modules/.vite` 用时 318ms，Vite `ready in 208 ms`，页面正常渲染。
- **独立审查后回归（2026-12-26 10:55）**：审查无「必须修」，落实 3 条建议修（点击 `preventDefault()` + `data-task-text` 行态快照、`TASK_LINE` 支持 `>` 引用块、`dev-clean` 加 10MB `maxBuffer` 与异常容错）。实测 `> - [ ]`、`1. [x]`、含 `**粗体**` / `` `code` `` 的待办点击均正确回写且格式保留；单测行文本快照失配返回 `null`；`dev:clean` 容错版清理 411ms + Vite 260ms 就绪。
- **A21–A23 实测通过（2026-12-26 11:20）**：`npx tsc --noEmit`、`npm run build`、`cargo build` 通过；Win32 菜单 + CDP DOM + 截图：
  - 渲染风格子项：中文 `GitHub 风格 / 简洁风格`，英文 `GitHub / Clean`，均无括号内容。
  - 中文斜体：先仅放开 `font-synthesis: style` 与 `oblique 25deg`，放大截图确认中文仍直立（英文已倾斜）；改用 `inline-block + skewX(-10deg)` 后放大截图确认中文明显倾斜、空格与英文斜体自然。
  - 字号：12/14/16/18 px 四档切换，根字号与工具栏/编辑器/预览同步，侧栏文字按比例（`0.93rem`）缩放；菜单勾选与 `settings.json` 中 `fontSize` 一致；设 18 px 重启后仍为 18 px 且菜单勾选保持，随后恢复默认 14 px。
- **A24–A26 实测通过（2026-12-26 12:10）**：`npx tsc --noEmit`、`npm run build`、`cargo build` 通过；Win32 菜单 + WebView2 CDP DOM + 截图：
  - 菜单「设置 → 预览窗口」中文显示「预览窗口」，切 English 显示 `Preview Window`，切回中文仍为「预览窗口」。
  - `<u>下划线</u> 和 <ins>插入</ins>`、`<u>**加粗下划线**</u>` 渲染为真实 `<u>` / `<ins>` / `<strong>` 且截图可见下划线；`<script>alert(1)</script>` 与 `<u class=x>` 仍被转义。
  - `notes/_verify.md` 中相对路径 `./images/verify.png`、绝对路径 `<D:/workspace/MyEditer/notes/images/verify.png>`、`file:///D:/workspace/MyEditer/notes/images/verify.png` 三种本地图片均转为 `data:image/png;base64,...`，`naturalWidth/Height` 由 8×8 变为 64×64（替换图片文件后重新打开文档，无需重启即按 mtime 刷新）；缺失图片显示 `.image-error` 红色提示；远程 `https://` 图片原样保留。
  - 回归：含 `<u>` 的待办 `- [ ] 待办 <u>下划线</u>` 点击复选框仍正确回写 `[ ]` → `[x]`。
- **CI 工作流静态与本地复现验收（2026-12-26 13:10）**：
  - YAML 解析（Node `yaml`）通过：`ci.yml` 触发器 `{push:{branches:["**"]}, pull_request, workflow_dispatch}`、`permissions.contents=read`、7 步；`release.yml` 触发器 `{push:{tags:["v*"]}}`、`permissions.contents=write`、7 步；`on` 键未被当成 YAML 1.1 布尔值；action 版本 `actions/checkout@v4`、`actions/setup-node@v4`、`dtolnay/rust-toolchain@stable`、`swatinem/rust-cache@v2`、`tauri-apps/tauri-action@v1` 与官方文档一致。
  - `npx tauri build --help` 确认 `-b, --bundles` 参数存在，`args: '--bundles nsis'` 合法。
  - `node scripts/set-version.mjs v9.9.9` 连跑两次，5 处版本字段均为 `9.9.9` 且第二次结果一致；非法 tag `release-1` 与无参数均退出码 1；验后从备份恢复原版本（package.json 0.1.1 / Cargo.toml 0.1.0 / tauri.conf.json 0.1.0）。
  - 本地复现 CI 三步：`npm ci`（62 包、0 漏洞）、`npm run build`（981ms）、`cargo check --manifest-path src-tauri/Cargo.toml`（通过）。
  - 说明：未真实推送到 GitHub，Release 实际发布需用户 push `v*` tag 后在 Actions 页面确认。
- **独立审查后回归（2026-12-26 13:20）**：1 条必须修 + 6 条建议修，修完复核：
  - 必须修：`release.yml` 原把 `${{ github.ref_name }}` 直接插值进 `run:`，git tag 允许 shell 元字符 → 改 `env: TAG` + `run: node scripts/set-version.mjs "$TAG"`；注入样例 tag `v1.0.0";echo pwned;#` 实测被严格 semver 拒绝且退出码 1。
  - `set-version.mjs` 换严格 semver 正则（拒绝 `v01.2.3`、`v1.0.0-.`，接受 `v1.0.0+build.1`），`writeJson` 保留 CRLF 行尾与末尾换行（3 个 JSON 文件 CRLF 计数不变、无 BOM）；含 `+build.1` 时 `cargo check` 仍通过。
  - 台账验收项与实际命令对齐（`npm ci`，非 `--ignore-scripts`），检查器「变更单 6，已闭 6，未闭 0」。
  - 可回放证据命令 `%TEMP%\ci_evidence.mjs`：连跑两次均 `PASS 6/FAIL 0`（set-version 语法、TypeScript、前端构建、2 个 workflow 结构、注入防护）。
- **Release 追加 Windows 可执行文件验收（2026-12-26 13:45）**：
  - 根因核对：`tauri-action` 只上传 bundle 产物，`--bundles nsis` 下仅有 NSIS 安装包；编译出的裸 `src-tauri/target/release/myediter.exe` 不在 bundle 目录，本地实测该文件存在（4.8 MB）。
  - `windows-latest` 镜像清单确认预装 GitHub CLI 2.107.0 与 Bash 5.3.20；官方 `gh release upload <tag> <files> --clobber` 语法核对通过。
  - `release.yml` 新增第 8 步（`shell: bash`，`env: GH_TOKEN / TAG`，`run` 内无 `${{ }}` 插值）：先校验 exe 存在，再 `cp` 为 `MyEditer_<version>_x64-portable.exe`，最后 `gh release upload "$TAG" "$asset" --clobber`；`releaseBody` 同步补充免安装 exe 说明。
  - 假 `gh` 本地模拟：产物缺失 → 打印 `::error::` 且退出码 1、不调用 gh；正常 → `release upload v0.1.2-beta.1 MyEditer_0.1.2-beta.1_x64-portable.exe --clobber`、资产内容与原 exe 逐字节一致。
  - 可回放证据命令 `%TEMP%\ci_evidence.mjs` 扩到 8 项，带/不带 YAML 解析器共跑三次均 `PASS 8/FAIL 0`；`npm ci`（0 漏洞）、`npm run build`、`cargo check` 复跑无回归；`ci.yml` 未改。
  - 说明：仍未真实 push，实际 Release 资产需在推送 `v*` tag 后到 Actions 页面确认。
- **独立审查后回归（2026-12-26 13:50）**：审查结论「可验收」，无必须修；3 条建议修全部落实：4.4 表格的 `set-version.mjs` 调用改为 `env: TAG` + `"$TAG"` 表述（消除与注入防护说明的矛盾）、台账验收项措辞改为「步骤 7→8、核心 inputs 不变」并勾选、台账回填结果/审查/结论。另补记 `--clobber` 风险（先删同名资产，上传失败会丢原资产，仅重跑同名 tag 触发且可再次重跑补传）。台账检查器「变更单 7，已闭 7，未闭 0」，证据脚本 `PASS 8/FAIL 0`。

- **多标签页与 `/` 语法提示实测通过（2026-12-31 22:35）**：
  - `npx tsc --noEmit`、`npm run build`、`cargo check --manifest-path src-tauri/Cargo.toml` 全绿；纯逻辑自验：三次打开/激活/编辑非活动标签/同路径重开不覆盖/另存为去重/关闭邻居激活，以及 `matchSlashQuery` 对 `./images/a.png`、`https://` 返回 null、对 `/h1` 与 `hello /todo` 正确返回起点与 query。
  - Win32 原生菜单 + WebView2 CDP DOM + 截图真机验收：
    - 打开 `tab_a.md` / `tab_b.md` / `tab_c.md` 形成 3 标签；预览、文件树高亮、图片（8×8）与 `<u>` 下划线跟随当前标签；切走再切回后内容一致且 `Ctrl+Z` 撤销栈保留。
    - 脏标签关闭弹确认（取消则保留、确认则关闭并激活邻居），干净标签关闭 confirm 调用 0 次；菜单新建生成 `Untitled.md` 标签，菜单关闭回退到前一标签。
    - `Ctrl+S` 仅写当前标签：保存 `tab_a.md` 时 `tab_b.md` 未落盘；保存 `tab_b.md` 后仅其脏标记消失；预览待办复选框点击正确回写源码 `- [x]`。
    - 输入 `/` 弹出 17 项中文语法菜单，`/h2` 过滤到 1 项，`Enter` 插入 `## 标题` 且「标题」被选中；`Esc` 关闭；`./images/verify.png` 与 `https://example.com/` 不误触发；切英文后 `/` 菜单文案变为 `Heading 1` / `Bold`，切回中文后存档仍 `language: zh`。

- **应用图标与版本统一实测通过（2026-12-31 23:08）**：
  - 图标母版 `src-tauri/icons/icon.svg`（深靛蓝圆角方块 + 白色几何 M + 青色编辑光标），`scripts/generate-icons.mjs` 纯 Node 生成 14 个 PNG（30/32/44/50/71/89/107/128/142/150/256/284/310/512）、`icon.ico`（16/32/48/64/128/256 DIB）、`icon.icns`（ic12/ic11/ic07/ic13/ic08/ic09/ic14/ic10 共 8 chunk）与 `public/myediter-icon.svg`；全部格式头、尺寸、哈希与备份中的 Tauri 默认图标不同；`index.html` favicon 已切换为 `/myediter-icon.svg`，`dist/` 同步包含该文件。
  - `node scripts/set-version.mjs v0.2.0` 连跑两次 5 处版本字段均为 `0.2.0` 且文件哈希不变；`npx tsc --noEmit`、`npm run build`、`cargo check` 全绿；`npm run tauri build -- --bundles nsis` 产出 `src-tauri/target/release/myediter.exe` 与 `MyEditer_0.2.0_x64-setup.exe`（1.66 MiB）。
  - 真机 Win32 验证：主窗口 `WM_GETICON` 的 ICON_BIG / ICON_SMALL 均与 `icon.ico` 32×32 逐字节 100% 匹配；「帮助 → 关于」弹窗 2× DPI 截图显示第一行 `MyEditer v0.2.0`、第二行技术栈说明、标题独立成行。
  - 备注：本地打包工具缓存缺少 NSIS / WiX，通过 `curl -k` 手动补齐 `%LOCALAPPDATA%\tauri\nsis-3.13` 后 NSIS 打包通过；NSIS 内部图标为自定义块格式，未做逐像素提取校验，但其输入为同一 `bundle.icon`。未创建或推送 `v0.2.0` tag，发布需用户在 GitHub 侧执行。
