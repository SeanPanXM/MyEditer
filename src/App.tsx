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
import {
  acceptCompletion,
  autocompletion,
  currentCompletions,
} from "@codemirror/autocomplete";
import { basicSetup } from "codemirror";
import { markdown } from "@codemirror/lang-markdown";
import {
  createMarkdown,
  toggleTaskLine,
  type TextChange,
} from "./markdown";
import { getMessages, type Lang, type RenderStyle, type Settings } from "./i18n";
import { resolveImages } from "./images";
import { slashCompletionSource } from "./slashCommands";
import {
  activateTab,
  activeTabOf,
  closeTab,
  createTabsState,
  findTabByPath,
  isDirty,
  newTab,
  openTab,
  renameTab,
  setTabSaved,
  tabImageBaseDir,
  updateTabContent,
  type TabsState,
} from "./tabs";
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
  saveState: (id: string) => void;
  loadState: (id: string, doc: string) => void;
  removeState: (id: string) => void;
  pruneStates: (keepIds: Set<string>) => void;
}

const MarkdownEditor = forwardRef<
  MarkdownEditorHandle,
  {
    initialValue: string;
    lang: Lang;
    onChange: (value: string) => void;
    onSave: () => void;
  }
>(function MarkdownEditor({ initialValue, lang, onChange, onSave }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const statesRef = useRef(new Map<string, EditorState>());
  const scrollRef = useRef(new Map<string, number>());
  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const langRef = useRef(lang);
  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  langRef.current = lang;

  const makeState = useCallback(
    (doc: string) =>
      EditorState.create({
        doc,
        extensions: [
          basicSetup,
          markdown(),
          autocompletion({
            override: [slashCompletionSource(langRef)],
            activateOnTypingDelay: 60,
            icons: false,
          }),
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
            {
              // 仅在补全弹窗打开时由 Tab 接受补全，否则交回默认缩进行为。
              key: "Tab",
              run: (view) =>
                currentCompletions(view.state).length > 0
                  ? acceptCompletion(view)
                  : false,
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
      }),
    [],
  );

  useImperativeHandle(ref, () => ({
    applyChange(change) {
      viewRef.current?.dispatch({ changes: change });
    },
    saveState(id) {
      const view = viewRef.current;
      if (!view) return;
      statesRef.current.set(id, view.state);
      scrollRef.current.set(id, view.scrollDOM.scrollTop);
    },
    loadState(id, doc) {
      const view = viewRef.current;
      if (!view) return;
      // 每个标签缓存完整 EditorState，保留光标、选区与撤销栈；滚动位置单独恢复。
      view.setState(statesRef.current.get(id) ?? makeState(doc));
      const top = scrollRef.current.get(id) ?? 0;
      requestAnimationFrame(() => {
        if (viewRef.current) viewRef.current.scrollDOM.scrollTop = top;
      });
    },
    removeState(id) {
      statesRef.current.delete(id);
      scrollRef.current.delete(id);
    },
    pruneStates(keepIds) {
      for (const id of statesRef.current.keys()) {
        if (!keepIds.has(id)) statesRef.current.delete(id);
      }
      for (const id of scrollRef.current.keys()) {
        if (!keepIds.has(id)) scrollRef.current.delete(id);
      }
    },
  }), [makeState]);

  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({ state: makeState(initialValue), parent: host.current });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [makeState]);

  return <div className="editor-host" ref={host} />;
});

export default function App() {
  const [root, setRoot] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [tabsState, setTabsState] = useState<TabsState>(createTabsState);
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
  const prevActiveIdRef = useRef<string | null>(null);
  const tabsStateRef = useRef(tabsState);
  tabsStateRef.current = tabsState;

  const t = getMessages(lang);
  const tabs = tabsState.tabs;
  const activeId = tabsState.activeId;
  const activeTab = activeTabOf(tabsState);
  const content = activeTab?.content ?? "";
  const contentRef = useRef(content);
  contentRef.current = content;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const savingRef = useRef(false);

  // 切换标签时保存旧 EditorState 并载入目标标签的完整 state（光标、选区、撤销栈、滚动位置）。
  useEffect(() => {
    const ed = editorRef.current;
    if (!ed) return;
    const prev = prevActiveIdRef.current;
    if (prev === activeId) return;
    if (prev && tabsStateRef.current.tabs.some((tab) => tab.id === prev)) {
      ed.saveState(prev);
    }
    if (activeId) ed.loadState(activeId, contentRef.current);
    prevActiveIdRef.current = activeId;
  }, [activeId]);

  // 标签列表变化时清理已关闭标签的编辑器状态，避免手动同步遗漏与内存残留。
  const tabIdsKey = tabs.map((tab) => tab.id).join("\0");
  useEffect(() => {
    editorRef.current?.pruneStates(new Set(tabIdsKey ? tabIdsKey.split("\0") : []));
  }, [tabIdsKey]);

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

  const rootRef = useRef(root);
  rootRef.current = root;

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
    // 已打开的同路径标签直接激活，保留其未保存内容；否则新开标签，不丢弃其他标签。
    const existing = findTabByPath(tabsStateRef.current, path);
    if (existing) {
      setTabsState((prev) => activateTab(prev, existing.id));
      setError("");
      return;
    }
    try {
      const text = await invoke<string>("read_file", { path });
      setTabsState((prev) => openTab(prev, path, text));
      setError("");
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const saveAs = useCallback(async (id?: string | null) => {
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      const targetId = id ?? tabsStateRef.current.activeId;
      const path = await invoke<string | null>("save_file_dialog");
      if (!path) return;
      const target = tabsStateRef.current.tabs.find((tab) => tab.id === targetId);
      if (!target) return;
      // 目标路径已在另一标签打开且未保存时必须先确认，禁止静默丢弃其内容和撤销栈。
      const dup = findTabByPath(tabsStateRef.current, path);
      let confirmedDupId: string | null = null;
      if (dup && dup.id !== target.id && isDirty(dup)) {
        if (!window.confirm(t.confirmOverwriteTab)) return;
        confirmedDupId = dup.id;
      }
      const snapshot = target.content;
      await invoke("write_file", { path, content: snapshot });
      // 函数式更新：写盘期间的新输入不会被旧快照覆盖；只移除干净重复标签或用户已确认的脏标签。
      setTabsState((prev) => renameTab(prev, target.id, path, snapshot, confirmedDupId).state);
      if (rootRef.current) await loadRoot(rootRef.current);
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      savingRef.current = false;
    }
  }, [loadRoot, t]);

  const save = useCallback(async (id?: string | null) => {
    const targetId = id ?? tabsStateRef.current.activeId;
    const target = tabsStateRef.current.tabs.find((tab) => tab.id === targetId);
    if (!target) return;
    if (!target.path) {
      await saveAs(target.id);
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      const snapshot = target.content;
      await invoke("write_file", { path: target.path, content: snapshot });
      // 只更新 savedContent，避免写盘期间的新输入被旧快照覆盖。
      setTabsState((prev) => setTabSaved(prev, target.id, snapshot));
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      savingRef.current = false;
    }
  }, [saveAs]);

  const newDoc = useCallback(() => {
    setTabsState((prev) => newTab(prev, t.untitled));
    setError("");
  }, [t.untitled]);

  const closeDoc = useCallback((id?: string | null) => {
    const targetId = id ?? tabsStateRef.current.activeId;
    const target = tabsStateRef.current.tabs.find((tab) => tab.id === targetId);
    if (!target) return;
    if (isDirty(target) && !window.confirm(t.confirmClose)) return;
    editorRef.current?.removeState(target.id);
    setTabsState((prev) => closeTab(prev, target.id));
    setError("");
  }, [t]);

  // 打开/关闭文件夹只切换根目录与文件树，不丢弃已打开的标签页。
  const chooseFolder = useCallback(async () => {
    try {
      const folder = await invoke<string | null>("pick_folder");
      if (folder) {
        await loadRoot(folder);
        setError("");
      }
    } catch (e) {
      setError(String(e));
    }
  }, [loadRoot]);

  const closeFolder = useCallback(() => {
    setRoot("");
    setEntries([]);
    setError("");
  }, []);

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

  const imageBaseDir = tabImageBaseDir(activeTab, root);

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
                activePath={activeTab?.path ?? null}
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
        <div className="tab-bar" role="tablist">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              className={`tab ${tab.id === activeId ? "active" : ""}`}
              role="tab"
              aria-selected={tab.id === activeId}
              title={tab.path ?? tab.title}
              onClick={() => setTabsState((prev) => activateTab(prev, tab.id))}
            >
              <span className="tab-title">{tab.title}</span>
              {isDirty(tab) && <span className="tab-dirty" title={t.unsaved} />}
              <button
                className="tab-close"
                onClick={(e) => {
                  e.stopPropagation();
                  closeDoc(tab.id);
                }}
                title={t.closeTab}
                aria-label={`${t.closeTab}: ${tab.title}`}
              >
                ×
              </button>
            </div>
          ))}
        </div>
        {error && <div className="error-bar">{error}</div>}
        <div
          className="panes"
          style={{ gridTemplateColumns: previewVisible ? "1fr 1fr" : "1fr" }}
        >
          <section className="pane editor-pane">
            {tabs.length > 0 ? (
              <MarkdownEditor
                ref={editorRef}
                initialValue={content}
                lang={lang}
                onChange={(value) => {
                  const id = activeIdRef.current;
                  if (id) setTabsState((prev) => updateTabContent(prev, id, value));
                }}
                onSave={() => save()}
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
