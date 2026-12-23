use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::menu::{
    CheckMenuItem, CheckMenuItemBuilder, Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder,
};
use tauri::{Emitter, Manager, Wry};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    default_preview: bool,
    language: String,
}

/// 下发给前端的完整视图状态：持久化设置 + 当前会话预览显隐。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SettingsView {
    default_preview: bool,
    language: String,
    preview_visible: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            default_preview: true,
            language: "zh".to_string(),
        }
    }
}

#[derive(Clone)]
struct MenuHandles {
    menu: Menu<Wry>,
    show_preview: CheckMenuItem<Wry>,
    default_preview: CheckMenuItem<Wry>,
    lang_zh: CheckMenuItem<Wry>,
    lang_en: CheckMenuItem<Wry>,
}

#[derive(Clone)]
struct AppState {
    settings: Arc<Mutex<Settings>>,
    preview_visible: Arc<AtomicBool>,
    menu: Arc<Mutex<Option<MenuHandles>>>,
}

/// 锁中毒时恢复数据而不是 panic（release 配置 panic = "abort" 会直接终止进程）。
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn settings_view(state: &AppState) -> SettingsView {
    let s = lock(&state.settings);
    SettingsView {
        default_preview: s.default_preview,
        language: s.language.clone(),
        preview_visible: state.preview_visible.load(Ordering::SeqCst),
    }
}

fn normalize_language(lang: &str) -> String {
    if lang == "en" {
        "en".to_string()
    } else {
        "zh".to_string()
    }
}

fn settings_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("获取应用数据目录失败: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建应用数据目录失败: {e}"))?;
    Ok(dir.join("settings.json"))
}

fn load_settings(app: &tauri::AppHandle) -> Settings {
    match settings_path(app).and_then(|p| fs::read_to_string(p).map_err(|e| e.to_string())) {
        Ok(text) => match serde_json::from_str::<Settings>(&text) {
            Ok(mut s) => {
                s.language = normalize_language(&s.language);
                s
            }
            Err(e) => {
                eprintln!("settings.json 解析失败，使用默认设置: {e}");
                Settings::default()
            }
        },
        Err(e) => {
            eprintln!("settings.json 读取失败，使用默认设置: {e}");
            Settings::default()
        }
    }
}

fn save_settings(app: &tauri::AppHandle, settings: &Settings) -> Result<(), String> {
    let path = settings_path(app)?;
    let text = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    // 先写同目录临时文件，再替换，避免写入中途失败留下半截 settings.json。
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| format!("写入设置临时文件失败: {e}"))?;
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("删除旧设置失败: {e}"))?;
    }
    match fs::rename(&tmp, &path) {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            Err(format!("替换设置文件失败: {e}"))
        }
    }
}

/// 以 Rust 侧状态为唯一数据源，显式刷新所有勾选项。
/// Windows/muda 在派发 MenuEvent 之前会先翻转 CheckMenuItem 的原生勾选状态，
/// 因此每次事件处理后都统一回写，避免预翻转导致状态错乱。
fn sync_checks(state: &AppState) {
    let settings = lock(&state.settings).clone();
    let preview = state.preview_visible.load(Ordering::SeqCst);
    if let Some(handles) = lock(&state.menu).as_ref() {
        let _ = handles.show_preview.set_checked(preview);
        let _ = handles.default_preview.set_checked(settings.default_preview);
        let _ = handles.lang_zh.set_checked(settings.language == "zh");
        let _ = handles.lang_en.set_checked(settings.language == "en");
    }
}

struct Labels {
    file: &'static str,
    new: &'static str,
    open: &'static str,
    open_folder: &'static str,
    close_folder: &'static str,
    close: &'static str,
    save: &'static str,
    save_as: &'static str,
    quit: &'static str,
    view: &'static str,
    show_preview: &'static str,
    settings: &'static str,
    default_preview: &'static str,
    language: &'static str,
    lang_zh: &'static str,
    lang_en: &'static str,
    help: &'static str,
    about: &'static str,
    about_title: &'static str,
    about_body: &'static str,
    ok: &'static str,
}

fn labels(lang: &str) -> Labels {
    if lang == "en" {
        Labels {
            file: "File",
            new: "New",
            open: "Open...",
            open_folder: "Open Folder...",
            close_folder: "Close Folder",
            close: "Close",
            save: "Save",
            save_as: "Save As...",
            quit: "Exit",
            view: "View",
            show_preview: "Show Preview",
            settings: "Settings",
            default_preview: "Enable Preview by Default",
            language: "Language",
            lang_zh: "中文 (Simplified Chinese)",
            lang_en: "English",
            help: "Help",
            about: "About",
            about_title: "About MyEditer",
            about_body: concat!(
                "MyEditer v",
                env!("CARGO_PKG_VERSION"),
                " — A fast local Markdown editor built with Tauri 2, Rust, React and CodeMirror 6."
            ),
            ok: "OK",
        }
    } else {
        Labels {
            file: "文件",
            new: "新建",
            open: "打开...",
            open_folder: "打开文件夹...",
            close_folder: "关闭文件夹",
            close: "关闭",
            save: "保存",
            save_as: "另存为...",
            quit: "退出",
            view: "视图",
            show_preview: "显示预览",
            settings: "设置",
            default_preview: "默认开启预览窗口",
            language: "语言",
            lang_zh: "中文（简体）",
            lang_en: "English",
            help: "帮助",
            about: "关于",
            about_title: "关于 MyEditer",
            about_body: concat!(
                "MyEditer v",
                env!("CARGO_PKG_VERSION"),
                " — 基于 Tauri 2、Rust、React 与 CodeMirror 6 的本地轻量 Markdown 编辑器。"
            ),
            ok: "确定",
        }
    }
}

fn build_menu(
    app: &tauri::AppHandle,
    settings: &Settings,
    preview_visible: bool,
) -> Result<MenuHandles, tauri::Error> {
    let l = labels(&settings.language);

    let new_item = MenuItemBuilder::with_id("new", l.new)
        .accelerator("Ctrl+N")
        .build(app)?;
    let open_item = MenuItemBuilder::with_id("open", l.open)
        .accelerator("Ctrl+O")
        .build(app)?;
    let open_folder_item = MenuItemBuilder::with_id("open_folder", l.open_folder)
        .accelerator("Ctrl+Shift+O")
        .build(app)?;
    let close_folder_item = MenuItemBuilder::with_id("close_folder", l.close_folder).build(app)?;
    let close_item = MenuItemBuilder::with_id("close", l.close).build(app)?;
    let save_item = MenuItemBuilder::with_id("save", l.save)
        .accelerator("Ctrl+S")
        .build(app)?;
    let save_as_item = MenuItemBuilder::with_id("save_as", l.save_as)
        .accelerator("Ctrl+Shift+S")
        .build(app)?;
    let quit_item = MenuItemBuilder::with_id("quit", l.quit).build(app)?;

    let file_menu = SubmenuBuilder::new(app, l.file)
        .items(&[
            &new_item,
            &open_item,
            &open_folder_item,
            &close_folder_item,
            &close_item,
        ])
        .separator()
        .items(&[&save_item, &save_as_item])
        .separator()
        .item(&quit_item)
        .build()?;

    let show_preview = CheckMenuItemBuilder::new(l.show_preview)
        .id("toggle_preview")
        .checked(preview_visible)
        .build(app)?;
    let view_menu = SubmenuBuilder::new(app, l.view)
        .item(&show_preview)
        .build()?;

    let default_preview = CheckMenuItemBuilder::new(l.default_preview)
        .id("default_preview")
        .checked(settings.default_preview)
        .build(app)?;
    let lang_zh = CheckMenuItemBuilder::new(l.lang_zh)
        .id("lang_zh")
        .checked(settings.language == "zh")
        .build(app)?;
    let lang_en = CheckMenuItemBuilder::new(l.lang_en)
        .id("lang_en")
        .checked(settings.language == "en")
        .build(app)?;
    let language_menu = SubmenuBuilder::new(app, l.language)
        .items(&[&lang_zh, &lang_en])
        .build()?;
    let settings_menu = SubmenuBuilder::new(app, l.settings)
        .item(&default_preview)
        .separator()
        .item(&language_menu)
        .build()?;

    let about_item = MenuItemBuilder::with_id("about", l.about).build(app)?;
    let help_menu = SubmenuBuilder::new(app, l.help)
        .item(&about_item)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&file_menu, &view_menu, &settings_menu, &help_menu])
        .build()?;

    Ok(MenuHandles {
        menu,
        show_preview,
        default_preview,
        lang_zh,
        lang_en,
    })
}

fn register_menu_events(app: &tauri::AppHandle, state: Arc<AppState>) {
    app.on_menu_event(move |app, event| {
        let id = event.id().0.as_str();
        match id {
            "toggle_preview" => {
                let next = !state.preview_visible.load(Ordering::SeqCst);
                state.preview_visible.store(next, Ordering::SeqCst);
                sync_checks(&state);
                let _ = app.emit("preview-state", next);
            }
            "default_preview" => {
                let next = {
                    let mut s = lock(&state.settings);
                    s.default_preview = !s.default_preview;
                    if let Err(e) = save_settings(app, &s) {
                        eprintln!("保存设置失败: {e}");
                    }
                    s.default_preview
                };
                // 设置项同时立即作用于当前会话，保证所见即所得。
                state.preview_visible.store(next, Ordering::SeqCst);
                sync_checks(&state);
                let _ = app.emit("preview-state", next);
                let _ = app.emit("settings-changed", settings_view(&state));
            }
            "lang_zh" | "lang_en" => {
                let lang = if id == "lang_en" { "en" } else { "zh" };
                let (changed, settings) = {
                    let mut s = lock(&state.settings);
                    let changed = s.language != lang;
                    if changed {
                        s.language = lang.to_string();
                        if let Err(e) = save_settings(app, &s) {
                            eprintln!("保存设置失败: {e}");
                        }
                    }
                    (changed, s.clone())
                };
                if changed {
                    let preview = state.preview_visible.load(Ordering::SeqCst);
                    match build_menu(app, &settings, preview) {
                        Ok(handles) => {
                            // 先让新菜单生效，成功后再替换句柄，失败时旧菜单仍可用。
                            match app.set_menu(handles.menu.clone()) {
                                Ok(_) => {
                                    *lock(&state.menu) = Some(handles);
                                }
                                Err(e) => eprintln!("切换语言后重建菜单失败: {e}"),
                            }
                        }
                        Err(e) => eprintln!("构建本地化菜单失败: {e}"),
                    }
                }
                sync_checks(&state);
                let _ = app.emit("settings-changed", settings_view(&state));
            }
            "about" => {
                let l = labels(&lock(&state.settings).language);
                app.dialog()
                    .message(l.about_body)
                    .title(l.about_title)
                    .kind(MessageDialogKind::Info)
                    .buttons(MessageDialogButtons::OkCustom(l.ok.to_string()))
                    .show(|_| {});
            }
            "quit" => app.exit(0),
            _ => {
                let _ = app.emit("menu-action", id);
            }
        }
    });
}

/// 首次启动时使用的默认根目录：依次尝试项目 notes/、当前目录、用户文档目录。
#[tauri::command]
fn default_root() -> Result<String, String> {
    let mut candidates = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("notes"));
        candidates.push(cwd.join("..").join("notes"));
        candidates.push(cwd);
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        candidates.push(Path::new(&home).join("Documents"));
        candidates.push(PathBuf::from(&home));
    }
    candidates
        .into_iter()
        .find(|p| p.is_dir())
        .map(|p| p.to_string_lossy().into_owned())
        .ok_or_else(|| "找不到可用的默认目录".to_string())
}

/// 列出目录内容：目录在前，同级按名称排序；跳过隐藏项。
#[tauri::command]
fn list_dir(path: String) -> Result<Vec<FileEntry>, String> {
    let mut entries = Vec::new();
    let dir = fs::read_dir(Path::new(&path)).map_err(|e| e.to_string())?;

    for item in dir {
        let item = item.map_err(|e| e.to_string())?;
        let name = item.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let kind = item.file_type().map_err(|e| e.to_string())?;
        let is_dir = kind.is_dir();
        if !is_dir && !kind.is_file() {
            continue;
        }
        entries.push(FileEntry {
            name,
            path: item.path().to_string_lossy().into_owned(),
            is_dir,
        });
    }

    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });
    Ok(entries)
}

#[tauri::command]
fn read_file(path: String) -> Result<String, String> {
    let text = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    Ok(text)
}

#[tauri::command]
fn write_file(path: String, content: String) -> Result<(), String> {
    fs::write(&path, content).map_err(|e| e.to_string())
}

/// 读取当前设置与当前会话预览状态，供前端初始化。
#[tauri::command]
fn get_settings(state: tauri::State<'_, AppState>) -> Result<SettingsView, String> {
    Ok(settings_view(&state))
}

/// 选择笔记根目录。
#[tauri::command]
async fn pick_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    Ok(app
        .dialog()
        .file()
        .blocking_pick_folder()
        .map(|p| p.to_string()))
}

/// 菜单「打开」：选择单个 Markdown 文件。
#[tauri::command]
async fn pick_file(app: tauri::AppHandle) -> Result<Option<String>, String> {
    Ok(app
        .dialog()
        .file()
        .add_filter("Markdown", &["md", "markdown"])
        .blocking_pick_file()
        .map(|p| p.to_string()))
}

/// 菜单「另存为」：选择保存路径。
#[tauri::command]
async fn save_file_dialog(app: tauri::AppHandle) -> Result<Option<String>, String> {
    Ok(app
        .dialog()
        .file()
        .add_filter("Markdown", &["md", "markdown"])
        .blocking_save_file()
        .map(|p| p.to_string()))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // 通过 Builder::menu 在窗口创建前注册应用级菜单，避免 set_menu 在主线程排队导致菜单丢失。
        .menu(|app| {
            let settings = load_settings(app);
            let preview_visible = settings.default_preview;
            let state = AppState {
                settings: Arc::new(Mutex::new(settings.clone())),
                preview_visible: Arc::new(AtomicBool::new(preview_visible)),
                menu: Arc::new(Mutex::new(None)),
            };
            app.manage(state.clone());
            let state = Arc::new(state);
            let handles = build_menu(app, &settings, preview_visible)?;
            *lock(&state.menu) = Some(handles.clone());
            register_menu_events(app, state);
            Ok(handles.menu)
        })
        .invoke_handler(tauri::generate_handler![
            default_root,
            list_dir,
            read_file,
            write_file,
            get_settings,
            pick_folder,
            pick_file,
            save_file_dialog
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
