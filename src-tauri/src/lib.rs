use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::menu::{CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::Emitter;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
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

/// 选择笔记根目录。
#[tauri::command]
async fn pick_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    Ok(app
        .dialog()
        .file()
        .blocking_pick_folder()
        .map(|p| p.to_string()))
}

/// 菜单「打开」：选择单个 Markdown 文件。
#[tauri::command]
async fn pick_file(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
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
    use tauri_plugin_dialog::DialogExt;
    Ok(app
        .dialog()
        .file()
        .add_filter("Markdown", &["md", "markdown"])
        .blocking_save_file()
        .map(|p| p.to_string()))
}

fn build_menu(app: &tauri::AppHandle) -> Result<(), tauri::Error> {
    let new_item = MenuItemBuilder::with_id("new", "新建")
        .accelerator("Ctrl+N")
        .build(app)?;
    let open_item = MenuItemBuilder::with_id("open", "打开...")
        .accelerator("Ctrl+O")
        .build(app)?;
    let close_item = MenuItemBuilder::with_id("close", "关闭").build(app)?;
    let save_item = MenuItemBuilder::with_id("save", "保存")
        .accelerator("Ctrl+S")
        .build(app)?;
    let save_as_item = MenuItemBuilder::with_id("save_as", "另存为...")
        .accelerator("Ctrl+Shift+S")
        .build(app)?;
    let quit_item = MenuItemBuilder::with_id("quit", "退出").build(app)?;

    let file_menu = SubmenuBuilder::new(app, "文件")
        .items(&[&new_item, &open_item, &close_item])
        .separator()
        .items(&[&save_item, &save_as_item])
        .separator()
        .item(&quit_item)
        .build()?;

    let preview_item = CheckMenuItemBuilder::new("显示预览")
        .id("toggle_preview")
        .checked(true)
        .build(app)?;
    let view_menu = SubmenuBuilder::new(app, "视图")
        .item(&preview_item)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&file_menu, &view_menu])
        .build()?;
    app.set_menu(menu)?;

    let preview_item = preview_item.clone();
    app.on_menu_event(move |app, event| {
        let id = event.id().0.as_str();
        match id {
            "toggle_preview" => {
                if let Ok(checked) = preview_item.is_checked() {
                    let next = !checked;
                    let _ = preview_item.set_checked(next);
                    // 把最新的勾选状态发给前端，前端直接 set（幂等），避免双份 toggle 状态不同步。
                    let _ = app.emit("preview-state", next);
                }
            }
            "quit" => app.exit(0),
            _ => {
                let _ = app.emit("menu-action", id);
            }
        }
    });

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            build_menu(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            default_root,
            list_dir,
            read_file,
            write_file,
            pick_folder,
            pick_file,
            save_file_dialog
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
