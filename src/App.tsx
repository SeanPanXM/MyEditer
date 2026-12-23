import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { markdown } from "@codemirror/lang-markdown";
import MarkdownIt from "markdown-it";
import { getMessages, type Lang, type Settings } from "./i18n";
import "./App.css";

interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
}

const md = new MarkdownIt({ html: false, linkify: true, breaks: false });

function TreeNode({
  entry,
  depth,
  activePath,
  onOpen,
}: {
  entry: FileEntry;
  depth: number;
  activePath: string | null;
  onOpen: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<FileEntry[] | null>(null);

  const handleClick = async () => {
    if (entry.isDir) {
      if (!expanded && children === null) {
        try {
          const list = await invoke<FileEntry[]>("list_dir", { path: entry.path });
          setChildren(list);
        } catch (e) {
          console.error("读取目录失败", e);
        }
      }
      setExpanded((v) => !v);
    } else {
      onOpen(entry.path);
    }
  };

  const isActive = activePath === entry.path;

  return (
    <div>
      <button
        className={`tree-row ${isActive ? "active" : ""}`}
        style={{ paddingLeft: 12 + depth * 16 }}
        onClick={handleClick}
        title={entry.path}
      >
        <span className="tree-caret">{entry.isDir ? (expanded ? "▾" : "▸") : ""}</span>
        <span className={`tree-icon ${entry.isDir ? "dir" : "file"}`} />
        <span className="tree-name">{entry.name}</span>
      </button>
      {expanded && children && (
        <div>
          {children.map((child) => (
            <TreeNode
              key={child.path}
              entry={child}
              depth={depth + 1}
              activePath={activePath}
              onOpen={onOpen}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function MarkdownEditor({
  initialValue,
  onChange,
  onSave,
}: {
  initialValue: string;
  onChange: (value: string) => void;
  onSave: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;

  useEffect(() => {
    if (!host.current) return;
    const state = EditorState.create({
      doc: initialValue,
      extensions: [
        basicSetup,
        markdown(),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
        keymap.of([
          {
            key: "Mod-s",
            preventDefault: true,
            run: () => {
              onSaveRef.current();
              return true;
            },
          },
        ]),
        EditorView.theme({
          "&": { height: "100%", fontSize: "14px" },
          ".cm-scroller": {
            fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
            lineHeight: "1.7",
          },
        }),
      ],
    });
    const view = new EditorView({ state, parent: host.current });
    return () => view.destroy();
  }, []);

  return <div className="editor-host" ref={host} />;
}

export default function App() {
  const [root, setRoot] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [untitled, setUntitled] = useState(false);
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [preview, setPreview] = useState("");
  const [previewVisible, setPreviewVisible] = useState(true);
  const [lang, setLang] = useState<Lang>("zh");
  const [error, setError] = useState("");

  const t = getMessages(lang);
  const dirty = content !== savedContent;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const savingRef = useRef(false);

  const loadRoot = useCallback(async (path: string) => {
    try {
      const list = await invoke<FileEntry[]>("list_dir", { path });
      setRoot(path);
      setEntries(list);
      setError("");
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    invoke<string>("default_root")
      .then((path) => loadRoot(path))
      .catch((e) => setError(String(e)));
    invoke<Settings>("get_settings")
      .then((s) => {
        setLang(s.language);
        // Rust 侧 preview_visible 以持久化的 defaultPreview 初始化，此处直接采用当前会话状态。
        setPreviewVisible(s.previewVisible);
        document.documentElement.lang = s.language === "en" ? "en" : "zh-CN";
      })
      .catch((e) => setError(String(e)));
  }, [loadRoot]);

  const openFile = useCallback(async (path: string) => {
    if (dirtyRef.current && !window.confirm(t.confirmOpen)) {
      return;
    }
    try {
      const text = await invoke<string>("read_file", { path });
      setActivePath(path);
      setUntitled(false);
      setContent(text);
      setSavedContent(text);
      setError("");
    } catch (e) {
      setError(String(e));
    }
  }, [t]);

  const saveAs = useCallback(async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      const path = await invoke<string | null>("save_file_dialog");
      if (!path) return;
      await invoke("write_file", { path, content });
      setActivePath(path);
      setUntitled(false);
      setSavedContent(content);
      if (root) await loadRoot(root);
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      savingRef.current = false;
    }
  }, [content, root, loadRoot]);

  const save = useCallback(async () => {
    if (!activePath) {
      await saveAs();
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      await invoke("write_file", { path: activePath, content });
      setSavedContent(content);
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      savingRef.current = false;
    }
  }, [activePath, content, saveAs]);

  const newDoc = useCallback(() => {
    if (dirtyRef.current && !window.confirm(t.confirmNew)) return;
    setActivePath(null);
    setUntitled(true);
    setContent("");
    setSavedContent("");
    setError("");
  }, [t]);

  const closeDoc = useCallback(() => {
    if (dirtyRef.current && !window.confirm(t.confirmClose)) return;
    setActivePath(null);
    setUntitled(false);
    setContent("");
    setSavedContent("");
    setError("");
  }, [t]);

  const chooseFolder = useCallback(async () => {
    try {
      const folder = await invoke<string | null>("pick_folder");
      if (folder) {
        await loadRoot(folder);
        setActivePath(null);
        setUntitled(false);
        setContent("");
        setSavedContent("");
      }
    } catch (e) {
      setError(String(e));
    }
  }, [loadRoot]);

  const closeFolder = useCallback(() => {
    if (dirtyRef.current && !window.confirm(t.confirmCloseFolder)) return;
    setRoot("");
    setEntries([]);
    setActivePath(null);
    setUntitled(false);
    setContent("");
    setSavedContent("");
    setError("");
  }, [t]);

  const menuHandlers = useRef({
    newDoc,
    openFile,
    closeDoc,
    save,
    saveAs,
    chooseFolder,
    closeFolder,
  });
  menuHandlers.current = {
    newDoc,
    openFile,
    closeDoc,
    save,
    saveAs,
    chooseFolder,
    closeFolder,
  };

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen<string>("menu-action", (event) => {
      const h = menuHandlers.current;
      switch (event.payload) {
        case "new":
          h.newDoc();
          break;
        case "open":
          invoke<string | null>("pick_file")
            .then((path) => {
              if (path) h.openFile(path);
            })
            .catch((e) => setError(String(e)));
          break;
        case "close":
          h.closeDoc();
          break;
        case "save":
          h.save();
          break;
        case "save_as":
          h.saveAs();
          break;
        case "open_folder":
          h.chooseFolder();
          break;
        case "close_folder":
          h.closeFolder();
          break;
        default:
          break;
      }
    })
      .then((fn) => {
        // StrictMode 下首次 mount 会立即 cleanup，此时 Promise 尚未 resolve。
        // 若已取消，立刻注销这个 listener，避免残留第二个监听器导致事件被处理两次。
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch((e) => setError(String(e)));
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // 预览显隐由 Rust 菜单的勾选状态驱动，直接 set 而非 toggle，保证幂等。
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen<boolean>("preview-state", (event) => {
      setPreviewVisible(event.payload);
    })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch((e) => setError(String(e)));
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // 设置菜单（默认预览、界面语言）变更后同步前端状态。
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen<Settings>("settings-changed", (event) => {
      // payload 携带 Rust 当前会话的 previewVisible，保证前后端与菜单勾选始终一致。
      const nextLang: Lang = event.payload.language === "en" ? "en" : "zh";
      setLang(nextLang);
      setPreviewVisible(event.payload.previewVisible);
      document.documentElement.lang = nextLang === "en" ? "en" : "zh-CN";
    })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch((e) => setError(String(e)));
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setPreview(md.render(content)), 80);
    return () => window.clearTimeout(timer);
  }, [content]);

  const fileName = untitled
    ? t.untitled
    : activePath
      ? activePath.split(/[\\/]/).pop()
      : t.noFile;

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="tree">
          {entries.length > 0 ? (
            entries.map((entry) => (
              <TreeNode
                key={entry.path}
                entry={entry}
                depth={0}
                activePath={activePath}
                onOpen={openFile}
              />
            ))
          ) : (
            <div className="tree-empty">{t.emptyFolder}</div>
          )}
        </div>
      </aside>

      <main className="workspace">
        <header className="toolbar">
          <div className="file-title">
            {fileName}
            {dirty && <span className="dirty-dot" title={t.unsaved} />}
          </div>
        </header>
        {error && <div className="error-bar">{error}</div>}
        <div
          className="panes"
          style={{ gridTemplateColumns: previewVisible ? "1fr 1fr" : "1fr" }}
        >
          <section className="pane editor-pane">
            {activePath || untitled ? (
              <MarkdownEditor
                key={activePath ?? "untitled"}
                initialValue={content}
                onChange={setContent}
                onSave={save}
              />
            ) : (
              <div className="empty">{t.emptyEditor}</div>
            )}
          </section>
          {previewVisible && (
            <section className="pane preview-pane">
              <article
                className="markdown-body"
                dangerouslySetInnerHTML={{ __html: preview }}
              />
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
