# MyEditer 需求文档

| 项目 | 内容 |
| --- | --- |
| 项目名称 | MyEditer（本地 Markdown 编辑器） |
| 文档版本 | v0.1.0 |
| 更新日期 | 2026-12-23 |
| 文档状态 | 基于当前实现整理（v0.1.0 骨架已可运行） |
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
│              │ 工具栏（仅文件名 / 未保存圆点）             │
│ 侧边栏 260px ├────────────────────┬─────────────────────┤
│ 仅文件夹树   │ 编辑区 CodeMirror  │ 实时预览（可隐藏）   │
│              │                    │ markdown-it 渲染    │
│              │                    │                     │
└──────────────┴────────────────────┴─────────────────────┘
```

- 预览关闭时，`.panes` 的 `grid-template-columns` 从 `1fr 1fr` 切换为 `1fr`，编辑区占满右侧空间。
- 工具栏仅显示当前文件名（未命名文档显示「未命名.md」，无文档显示「未打开文件」）与未保存橙色圆点；不放置保存按钮与菜单提示文字，保存统一走「文件 → 保存」/`Ctrl+S`。
- 操作出错时在工具栏下方显示红色错误条。
- 界面文案随「设置 → 语言」在中英文之间即时切换（`src/i18n.ts`）。

### 3.2 文件夹树（`src/App.tsx` `TreeNode`）

| 需求 | 实现说明 |
| --- | --- |
| 默认根目录 | Rust `default_root` 依次探测 `cwd/notes` → `cwd/../notes` → `cwd` → `USERPROFILE/Documents` → `USERPROFILE`，取第一个存在目录；项目附带 `notes/welcome.md` 示例 |
| 切换根目录 | 菜单「文件 → 打开文件夹...」（`Ctrl+Shift+O`）调用 `pick_folder`，加载后清空当前编辑内容 |
| 关闭根目录 | 菜单「文件 → 关闭文件夹」清空文件树与当前文档，侧边栏显示「未打开文件夹」占位；未保存时先确认 |
| 懒加载 | 目录首次展开时才调用 `list_dir` 拉取子项，缓存于组件 state，再次展开不重复请求 |
| 排序规则 | 目录排在文件前，同级按名称不区分大小写升序排序 |
| 过滤规则 | 跳过 `.` 开头的隐藏项，以及既非目录也非普通文件的条目 |
| 展开/折叠 | 点击目录节点切换 `▾` / `▸`；点击文件节点打开内容 |
| 当前高亮 | 与 `activePath` 完全一致的文件行高亮显示 |
| 缩进 | 按深度 `12 + depth * 16` px 缩进 |

### 3.3 编辑区（`src/App.tsx` `MarkdownEditor`）

| 需求 | 实现说明 |
| --- | --- |
| 编辑器 | CodeMirror 6 + `basicSetup` + `markdown()` 语法高亮 |
| 内容同步 | `EditorView.updateListener` 在 `docChanged` 时把全文同步到 React `content` state |
| 快捷键 | `Mod-s` 保存（原生菜单 `Ctrl+S` 同时触发，通过 `savingRef` 防重入） |
| 空态 | 未打开文件时显示引导文案「从左侧选择文件，或点击菜单『文件 → 新建』开始编辑」 |
| 未保存确认 | `content !== savedContent` 判定为 dirty；打开其他文件、新建、关闭时弹出 `window.confirm` 确认 |

### 3.4 实时预览

| 需求 | 实现说明 |
| --- | --- |
| 渲染器 | `markdown-it`，配置 `html: false`（禁用原始 HTML，防止注入）、`linkify: true`、`breaks: false` |
| 节流 | `content` 变化后 80ms `setTimeout` 去抖，避免每次按键全量解析 |
| 默认状态 | 由「设置 → 默认开启预览窗口」决定（默认 `true`，持久化于 `settings.json`）；「视图 → 显示预览」可临时开关当前会话 |
| 样式 | 支持标题、段落、列表、引用、行内代码、代码块、表格、链接、图片等基础 Markdown 样式 |

### 3.5 原生菜单与文件操作

菜单在 Rust 侧通过 `MenuBuilder` / `SubmenuBuilder` / `MenuItemBuilder` / `CheckMenuItemBuilder` 构建。

| 菜单 | 项目 | 快捷键 | 行为 |
| --- | --- | --- | --- |
| 文件 | 新建 | `Ctrl+N` | 创建未命名空文档；保存时走「另存为」 |
| 文件 | 打开... | `Ctrl+O` | 弹出文件对话框（筛选 `md` / `markdown`），确认后读取 |
| 文件 | 打开文件夹... | `Ctrl+Shift+O` | 弹出文件夹对话框，切换左侧文件树的根目录 |
| 文件 | 关闭文件夹 | — | 清空文件树与当前文档（非退出应用）；未保存时先确认 |
| 文件 | 关闭 | — | **关闭当前文档**（清空编辑区与预览，非退出应用） |
| 文件 | 保存 | `Ctrl+S` | 有路径则直接写回；未命名文档转「另存为」 |
| 文件 | 另存为... | `Ctrl+Shift+S` | 弹出保存对话框，写入后刷新左侧文件树 |
| 文件 | 退出 | — | Rust 侧 `app.exit(0)` 退出应用 |
| 视图 | 显示预览 | — | 勾选式菜单项，默认跟随设置；控制当前会话右侧预览显隐 |
| 设置 | 默认开启预览窗口 | — | 勾选式菜单项，写入 `%APPDATA%/com.workbuddy.myediter/settings.json`；下次启动沿用，并立即作用于当前会话 |
| 设置 | 语言 → 中文（简体） / English | — | 勾选式菜单项，重建本地化原生菜单并广播 `settings-changed`，前端界面同步切换，持久化 |
| 帮助 | 关于 | — | 原生消息弹窗显示应用名、版本（`CARGO_PKG_VERSION`）与技术栈 |

---

## 4. 系统架构与接口

### 4.1 分层

```
前端 WebView（React + CodeMirror + markdown-it）
        │  invoke / listen  (Tauri IPC, serde 序列化)
        ▼
Rust 核心层（src-tauri/src/lib.rs）
   ├─ 文件命令：default_root / list_dir / read_file / write_file
   ├─ 设置命令：get_settings（settings.json 持久化）
   ├─ 对话框命令：pick_folder / pick_file / save_file_dialog
   └─ 原生菜单：build_menu（中英文本地化）+ register_menu_events + 关于弹窗
```

配置：`tauri.conf.json`（窗口 / 构建 / 打包）、`capabilities/default.json`（权限 `core:default`、`dialog:default`）。

### 4.2 Rust 命令清单（IPC 入站）

| 命令 | 签名 | 说明 |
| --- | --- | --- |
| `default_root` | `fn() -> Result<String, String>` | 返回默认根目录 |
| `list_dir` | `fn(path: String) -> Result<Vec<FileEntry>, String>` | 列目录，`FileEntry { name, path, isDir }`（serde camelCase） |
| `read_file` | `fn(path: String) -> Result<String, String>` | 读取 UTF-8 文本 |
| `write_file` | `fn(path: String, content: String) -> Result<(), String>` | 写入文件 |
| `get_settings` | `fn(state: State<'_, AppState>) -> Result<SettingsView, String>` | 返回 `{ defaultPreview, language, previewVisible }`；`AppState` 通过 `app.manage(state.clone())` 注册，前端据此初始化语言与当前会话预览状态 |
| `pick_folder` | `async fn(app: AppHandle) -> Result<Option<String>, String>` | 选择文件夹 |
| `pick_file` | `async fn(app: AppHandle) -> Result<Option<String>, String>` | 选择 Markdown 文件 |
| `save_file_dialog` | `async fn(app: AppHandle) -> Result<Option<String>, String>` | 选择保存路径 |

> 约束：Tauri 2 中定义在 `lib.rs` 根作用域的 `#[tauri::command]` 函数**不能加 `pub`**，否则报 `E0255: __cmd__xxx is defined multiple times`。

### 4.3 事件清单（IPC 出站）

| 事件名 | Payload | 发送方 | 接收方 | 用途 |
| --- | --- | --- | --- | --- |
| `menu-action` | `string`（`"new" / "open" / "open_folder" / "close_folder" / "close" / "save" / "save_as"`） | Rust `on_menu_event` | 前端 | 触发对应文件操作 |
| `preview-state` | `boolean`（菜单勾选后的新状态） | Rust `on_menu_event` | 前端 | 幂等设置 `previewVisible` |
| `settings-changed` | `SettingsView`（`{ defaultPreview, language, previewVisible }`） | Rust `on_menu_event` | 前端 | 同步界面语言与 Rust 当前会话预览状态，避免切换语言时重置临时预览开关 |

Rust 是预览与设置勾选状态的唯一数据源：`AppState`（`Arc<Mutex<Settings>>` + `Arc<AtomicBool>` + 菜单句柄）保存状态；Windows/muda 会在派发菜单事件前预翻转 `CheckMenuItem`，因此每次事件后通过 `sync_checks` 显式回写所有勾选项，并 `emit("preview-state", next)` / `emit("settings-changed", settings)`，前端直接 `set` 而非 `toggle`。

---

## 5. 非功能需求

| 类别 | 要求 | 当前实现 / 状态 |
| --- | --- | --- |
| 性能 | 启动快、低内存、输入流畅 | Rust 承担 IO；80ms 预览去抖；文件树懒加载；Release 配置 `lto = true`、`opt-level = 3`、`codegen-units = 1`、`strip = true`、`panic = "abort"` |
| 体积 | 安装包远小于 Electron | Tauri 2 复用系统 WebView；当前前端产物约 941 kB（gzip 325 kB，CodeMirror 占大头，可后续按需裁剪） |
| 稳定性 | 不出现 UI 线程死锁 / 挂起 | 对话框命令必须用 `async fn`；菜单监听处理 StrictMode 异步 cleanup 竞态；保存操作 `savingRef` 防重入 |
| 安全性 | 禁止渲染不受信 HTML | `markdown-it` 设置 `html: false`；Tauri capability 仅开放 `core:default` 与 `dialog:default`；当前 `csp: null`（待收紧） |
| 可维护性 | 前后端职责清晰 | 前端只管 UI 与状态，文件与系统交互全在 Rust 侧，通过明确命令/事件契约通信 |

### 5.1 关键设计约束（已踩坑并修复）

1. **对话框死锁（AppHang）**：`pick_folder` / `pick_file` / `save_file_dialog` 若写成同步 `#[tauri::command] fn`，内部调用 `blocking_pick_*` 会阻塞主线程导致 Windows 判定 `Application Hang (ID 1002 / AppHangB1)` 并终止进程。Tauri 官方要求 `blocking_*` 只能用于 `async fn` 命令。现已全部改为 `async fn`。
2. **StrictMode 双重监听**：`main.tsx` 启用 `React.StrictMode`，开发模式下 useEffect 执行两轮；`listen()` 返回 Promise，首次 cleanup 时 `unlisten` 尚未赋值，导致残留监听器 → 菜单事件被处理两次 → 预览开关翻转两次无效。现用 `cancelled` 标志在 `.then` 中注销迟到监听器。
3. **幂等状态同步 + muda 预翻转陷阱**：Windows 上 `muda` 在派发 `MenuEvent` 之前已对 `CheckMenuItem` 做了 `state.checked = !state.checked` 并 `set_checked`。若事件回调里再 `is_checked()` 取反，会把勾选改回原值，导致「显示预览」永远无法关闭。现以 Rust `AtomicBool` 为唯一数据源、直接 `set_checked(next)` 并 `emit("preview-state", next)`，前端直接 `set` 而非 `toggle`。
4. **快捷键防重入**：原生 `Ctrl+S` 与 CodeMirror `Mod-s` 会同时触发，用 `savingRef` 防止重复弹保存对话框。
5. **菜单注册时机**：菜单通过 `tauri::Builder::menu(|app| build_menu(app))` 在 `Builder::build` 阶段注册为应用级菜单，而非在 `.setup()` 里 `app.set_menu()` 排队到主线程后者执行；后者在 WebView2 初始化受阻时会丢失菜单（窗口无菜单栏、菜单事件不触发）。`Builder::menu` 在事件循环和窗口创建前完成，实测 `GetMenu` 非空且「显示预览」勾选状态可正常切换。
6. **诊断注意**：不要把诊断日志写进 `src-tauri/`，会触发 dev 文件监听重建、干扰手动启动的进程实例。
7. **状态注册类型**：`app.manage()` 必须注册 `AppState` 本身（内部字段为 `Arc<Mutex<...>>` 并 `#[derive(Clone)]`），若注册 `Arc<AppState>`，命令的 `State<'_, AppState>` 会报 `state not managed`。
8. **原生弹窗多行文本**：Windows 上 `tauri-plugin-dialog` 的 `message` 对话框对 `\n\n` 后的正文可能截断显示，版本与技术栈应合并为单行文本。
9. **本地化菜单重建**：切换语言时用 `build_menu` 生成新菜单并 `app.set_menu`，只有语言真正变化才重建，避免重复点击导致菜单 ID 持续增长；`on_menu_event` 是一次性注册的 App 级监听，无需重复注册；必须 `set_menu` 成功后再替换 `state.menu` 句柄，失败时旧菜单仍可用。
10. **设置健壮性**：`Settings` 加 `#[serde(default)]` 容忍缺字段；写入采用同目录临时文件 + 替换避免半截配置；所有 `Mutex` 通过 `lock()` 在中毒时 `into_inner()` 恢复（`release` 配置 `panic = "abort"`，不可直接 `expect`）；`settings-changed` / `get_settings` 下发 `SettingsView` 携带 Rust 当前会话 `previewVisible`，前端不自行推导预览状态。

---

## 6. 验收标准

| 编号 | 场景 | 期望结果 |
| --- | --- | --- |
| A1 | 首次启动 | 自动加载 `notes/`，打开 `welcome.md` 相关目录，三栏显示，预览默认开启 |
| A2 | 展开文件夹树 | 目录在前、隐藏项不显示、子目录懒加载、点击文件加载内容到编辑区 |
| A3 | 编辑 Markdown | 80ms 后右侧预览同步更新，标题/列表/代码块等样式正确 |
| A4 | 视图 → 显示预览 | 取消勾选后预览消失、编辑区占满；再次勾选恢复预览；菜单勾选状态与显示一致 |
| A5 | 文件 → 新建 | 出现「未命名.md」空文档，输入后可保存 |
| A6 | 文件 → 保存 / 另存为 | 内容写盘成功，未保存圆点消失，左侧文件树刷新 |
| A7 | 文件 → 打开 | 可选择 `.md` 文件并加载；当前文档未保存时先确认 |
| A8 | 文件 → 关闭 / 退出 | 关闭仅清空当前文档；退出关闭整个应用 |
| A9 | 文件 → 打开文件夹... / 关闭文件夹 | 打开时切换根目录并刷新文件树；关闭后清空文件树、显示「未打开文件夹」；侧边栏仅显示文件夹树，无其他控件 |
| A11 | 窗口标题 | 左上角标题为 `MyEditer`，不含 `- Markdown` 后缀 |
| A12 | 工具栏精简 | 无保存按钮、无「菜单：文件 / 视图」提示；保存仅通过「文件 → 保存」/`Ctrl+S` |
| A13 | 设置 → 默认开启预览窗口 | 取消勾选后预览关闭并写盘，重启后保持；再次勾选恢复 |
| A14 | 设置 → 语言 / 帮助 → 关于 | 切换 English 后菜单与界面均为英文且重启保持；「关于」弹窗显示版本信息 |
| A10 | 构建 | `cargo check`、`npm run build`、`npm run tauri dev` 均通过，应用无 AppHang |

---

## 7. 后续迭代需求（规划中，尚未实现）

按优先级排列：

| 优先级 | 需求 | 说明 |
| --- | --- | --- |
| P1 | 文件监听（`notify`） | Rust 后台监听目录变化，外部改动自动同步到文件树与当前文档 |
| P1 | 多标签页 | 同时打开多个文档，切换时各自保留撤销栈与滚动位置 |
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
