import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { markdown } from "@codemirror/lang-markdown";
import {
  createMarkdown,
  toggleTaskLine,
  type TextChange,
} from "./markdown";
import { getMessages, type Lang, type RenderStyle, type Settings } from "./i18n";
import { dirname, resolveImages } from "./images";
import "./App.css";

const SIDEBAR_MIN = 160;
const SIDEBAR_MAX = 600;
const SIDEBAR_DEFAULT = 260;

function readSidebarWidth(): number {
  const raw = Number(window.localStorage.getItem("myediter.sidebarWidth"));
  return Number.isFinite(raw) && raw >= SIDEBAR_MIN && raw <= SIDEBAR_MAX
    ? raw
    : SIDEBAR_DEFAULT;
}

interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
}

const md = createMarkdown();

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

interface MarkdownEditorHandle {
  applyChange: (change: TextChange) => void;
}

const MarkdownEditor = forwardRef<
  MarkdownEditorHandle,
  {
    initialValue: string;
    onChange: (value: string) => void;
    onSave: () => void;
  }
>(function MarkdownEditor({ initialValue, onChange, onSave }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;

  useImperativeHandle(ref, () => ({
    applyChange(change) {
      viewRef.current?.dispatch({ changes: change });
    },
  }), []);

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
          "&": { height: "100%", fontSize: "1rem" },
          ".cm-scroller": {
            fontFamily: "ui-monospace, SFMono-Regular, Consolas, monospace",
            lineHeight: "1.7",
          },
        }),
      ],
    });
    const view = new EditorView({ state, parent: host.current });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  return <div className="editor-host" ref={host} />;
});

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
  const [renderStyle, setRenderStyle] = useState<RenderStyle>("github");
  const [sidebarWidth, setSidebarWidth] = useState(readSidebarWidth);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => window.localStorage.getItem("myediter.sidebarCollapsed") === "1",
  );
  const [error, setError] = useState("");

  const editorRef = useRef<MarkdownEditorHandle>(null);
  const sidebarRef = useRef<HTMLElement | null>(null);
  // 实时宽度的唯一来源：拖动期间直接改 DOM，React 重渲染也按它出尺寸，避免被旧 state 覆盖。
  const widthRef = useRef(sidebarWidth);
  const resizeCleanupRef = useRef<(() => void) | null>(null);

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

  const applySettings = useCallback((s: Settings) => {
    const nextLang: Lang = s.language === "en" ? "en" : "zh";
    setLang(nextLang);
    setRenderStyle(s.renderStyle === "clean" ? "clean" : "github");
    // payload 携带 Rust 当前会话的 previewVisible，保证前后端与菜单勾选始终一致。
    setPreviewVisible(s.previewVisible);
    document.documentElement.lang = nextLang === "en" ? "en" : "zh-CN";
    document.documentElement.style.fontSize = `${s.fontSize}px`;
  }, []);

  useEffect(() => {
    invoke<string>("default_root")
      .then((path) => loadRoot(path))
      .catch((e) => setError(String(e)));
    invoke<Settings>("get_settings")
      .then(applySettings)
      .catch((e) => setError(String(e)));
  }, [loadRoot, applySettings]);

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

  // 设置菜单（默认预览、界面语言、渲染风格、字号）变更后同步前端状态。
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    listen<Settings>("settings-changed", (event) => {
      applySettings(event.payload);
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
  }, [applySettings]);

  // 拖动时直接改 DOM 尺寸，松手才落盘并同步 React state，避免每帧重渲染整棵组件树。
  const startResize = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = widthRef.current;
      const onMove = (ev: MouseEvent) => {
        const next = Math.min(
          SIDEBAR_MAX,
          Math.max(SIDEBAR_MIN, startWidth + ev.clientX - startX),
        );
        if (sidebarRef.current) {
          sidebarRef.current.style.width = `${next}px`;
          sidebarRef.current.style.flexBasis = `${next}px`;
        }
        widthRef.current = next;
      };
      const cancel = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("blur", onUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        resizeCleanupRef.current = null;
      };
      function onUp() {
        cancel();
        setSidebarWidth(widthRef.current);
        window.localStorage.setItem("myediter.sidebarWidth", String(widthRef.current));
      }
      // 窗口外松手 / Alt-Tab / 组件卸载时都能恢复监听与光标状态。
      resizeCleanupRef.current = cancel;
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("blur", onUp);
    },
    [],
  );

  useEffect(() => () => resizeCleanupRef.current?.(), []);

  useEffect(() => {
    window.localStorage.setItem(
      "myediter.sidebarCollapsed",
      sidebarCollapsed ? "1" : "0",
    );
  }, [sidebarCollapsed]);

  const imageBaseDir = activePath ? dirname(activePath) : root;

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const html = md.render(content);
      resolveImages(html, imageBaseDir)
        .then((resolved) => {
          if (!cancelled) setPreview(resolved);
        })
        .catch((e) => {
          if (!cancelled) {
            setError(String(e));
            setPreview(html);
          }
        });
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [content, imageBaseDir]);

  // 点击预览中的待办复选框，按源码行号做最小字符替换并同步回编辑器。
  const onPreviewClick = useCallback(
    (e: ReactMouseEvent<HTMLElement>) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement) || !target.classList.contains("task-checkbox")) {
        return;
      }
      // 阻止浏览器先翻转 checked，统一由源码重新渲染驱动，避免行号失配时视觉与源码不一致。
      e.preventDefault();
      const line = Number(target.getAttribute("data-task-line"));
      const expectedText = target.getAttribute("data-task-text") ?? undefined;
      const change = toggleTaskLine(content, line, expectedText);
      if (change) editorRef.current?.applyChange(change);
    },
    [content],
  );

  const fileName = untitled
    ? t.untitled
    : activePath
      ? activePath.split(/[\\/]/).pop()
      : t.noFile;

  return (
    <div className="app">
      <aside
        ref={sidebarRef}
        className="sidebar"
        style={{
          width: sidebarCollapsed ? 0 : widthRef.current,
          flex: `0 0 ${sidebarCollapsed ? 0 : widthRef.current}px`,
        }}
      >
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
      {!sidebarCollapsed && (
        <div
          className="sidebar-resizer"
          onMouseDown={startResize}
          title={t.resizeSidebar}
        />
      )}
      <button
        className="sidebar-collapse-btn"
        onClick={() => setSidebarCollapsed((v) => !v)}
        title={t.toggleSidebar}
        aria-label={t.toggleSidebar}
      >
        {sidebarCollapsed ? "›" : "‹"}
      </button>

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
                ref={editorRef}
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
                data-render-style={renderStyle}
                onClick={onPreviewClick}
                dangerouslySetInnerHTML={{ __html: preview }}
              />
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
