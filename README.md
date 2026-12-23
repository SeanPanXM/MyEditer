# MyEditer

本地 Markdown 编辑器骨架：Tauri 2 + React + TypeScript + CodeMirror 6，Rust 负责文件读写与目录遍历。

## 功能

- 左侧仅保留文件夹树（懒加载子目录，隐藏项跳过）
- CodeMirror 6 Markdown 编辑区
- 右侧 markdown-it 实时预览（80ms 节流），默认开启，可在「视图 → 显示预览」勾选关闭
- 原生菜单：
  - 文件 → 新建（`Ctrl+N`）、打开（`Ctrl+O`）、打开文件夹（`Ctrl+Shift+O`）、关闭文件夹、关闭、保存（`Ctrl+S`）、另存为（`Ctrl+Shift+S`）、退出
  - 视图 → 显示预览（勾选切换当前会话）
  - 设置 → 默认开启预览窗口（持久化并立即生效）、语言（中文 / English，菜单与界面即时切换）
  - 帮助 → 关于（原生弹窗显示版本信息）
- 保存统一通过「文件 → 保存」或 `Ctrl+S` / `Mod-s`，工具栏仅显示当前文件名与未保存圆点
- 未保存时切换文件 / 新建 / 关闭 / 关闭文件夹会提示确认
- 切换/关闭笔记根目录通过「文件 → 打开文件夹...」/「文件 → 关闭文件夹」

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

## 目录结构

```
src/                  前端 React 应用
  App.tsx             主界面：文件树 / 编辑器 / 预览
  App.css             布局与预览样式
  i18n.ts             中英文界面文案
src-tauri/            Rust 后端
  src/lib.rs          tauri 命令、设置持久化、本地化原生菜单与关于弹窗
  capabilities/       权限配置
notes/                默认示例笔记目录
```

## 后续可扩展

文件监听（`notify`）、全文搜索（`tantivy`）、多标签页、虚拟滚动文件树、增量 Markdown 解析。
