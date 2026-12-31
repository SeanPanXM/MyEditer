import { dirname } from "./images";

export interface DocTab {
  id: string;
  path: string | null;
  title: string;
  content: string;
  savedContent: string;
}

export interface TabsState {
  tabs: DocTab[];
  activeId: string | null;
  untitledSeq: number;
}

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** Windows 盘符与 UNC 路径大小写不敏感且 /、\ 等价；不改变原始 path 的显示与读写。 */
export function normalizePath(path: string): string {
  const raw = path.replace(/\\/g, "/");
  const prefix = raw.startsWith("//") ? "//" : "";
  const unified = prefix + raw.slice(prefix.length).replace(/\/{2,}/g, "/").replace(/\/$/, "");
  return prefix || /^[A-Za-z]:\//.test(unified) ? unified.toLowerCase() : unified;
}

export function isDirty(tab: DocTab): boolean {
  return tab.content !== tab.savedContent;
}

export function activeTabOf(state: TabsState): DocTab | null {
  return state.tabs.find((t) => t.id === state.activeId) ?? null;
}

export function hasDirtyTab(state: TabsState): boolean {
  return state.tabs.some(isDirty);
}

export function tabImageBaseDir(tab: DocTab | null, root: string): string {
  return tab?.path ? dirname(tab.path) : root;
}

export function createTabsState(): TabsState {
  return { tabs: [], activeId: null, untitledSeq: 1 };
}

export function newTab(state: TabsState, untitledTitle: string): TabsState {
  const id = `untitled:${state.untitledSeq}`;
  const tab: DocTab = {
    id,
    path: null,
    title: untitledTitle,
    content: "",
    savedContent: "",
  };
  return {
    tabs: [...state.tabs, tab],
    activeId: id,
    untitledSeq: state.untitledSeq + 1,
  };
}

/** 已打开的同路径标签直接激活，不重新读盘也不覆盖本地未保存内容。 */
export function openTab(state: TabsState, path: string, content: string): TabsState {
  const key = normalizePath(path);
  const existing = state.tabs.find((t) => t.path && normalizePath(t.path) === key);
  if (existing) return { ...state, activeId: existing.id };
  const tab: DocTab = {
    id: `path:${key}`,
    path,
    title: baseName(path),
    content,
    savedContent: content,
  };
  return { tabs: [...state.tabs, tab], activeId: tab.id, untitledSeq: state.untitledSeq };
}

export function findTabByPath(state: TabsState, path: string): DocTab | undefined {
  const key = normalizePath(path);
  return state.tabs.find((t) => t.path && normalizePath(t.path) === key);
}

export function activateTab(state: TabsState, id: string): TabsState {
  if (!state.tabs.some((t) => t.id === id)) return state;
  return { ...state, activeId: id };
}

/** 关闭标签后优先激活右侧邻居，其次左侧邻居。 */
export function closeTab(state: TabsState, id: string): TabsState {
  const idx = state.tabs.findIndex((t) => t.id === id);
  if (idx < 0) return state;
  const tabs = state.tabs.filter((t) => t.id !== id);
  let activeId = state.activeId;
  if (activeId === id) {
    const next = tabs[idx] ?? tabs[idx - 1] ?? null;
    activeId = next ? next.id : null;
  }
  return { ...state, tabs, activeId };
}

export function updateTabContent(state: TabsState, id: string, content: string): TabsState {
  return {
    ...state,
    tabs: state.tabs.map((t) => (t.id === id ? { ...t, content } : t)),
  };
}

/** 只更新 savedContent，不触碰 content，避免异步写盘期间的新输入被覆盖。 */
export function setTabSaved(state: TabsState, id: string, savedContent: string): TabsState {
  return {
    ...state,
    tabs: state.tabs.map((t) => (t.id === id ? { ...t, savedContent } : t)),
  };
}

/**
 * 另存为：只更新路径/标题/已保存快照，保留原 id（对应编辑器 state 不丢）。
 * 若目标路径已有重复标签：干净标签直接移除；脏标签仅在 removableDirtyId 与用户确认一致时移除，
 * 避免写盘期间新打开的未保存标签被静默丢弃。
 */
export function renameTab(
  state: TabsState,
  id: string,
  path: string,
  savedContent: string,
  removableDirtyId?: string | null,
): { state: TabsState; removedId: string | null } {
  const current = state.tabs.find((t) => t.id === id);
  if (!current) return { state, removedId: null };
  let tabs = state.tabs.map((t) =>
    t.id === id
      ? { ...t, path, title: baseName(path), savedContent }
      : t,
  );
  let removedId: string | null = null;
  const key = normalizePath(path);
  const dup = tabs.find((t) => t.id !== id && t.path && normalizePath(t.path) === key);
  if (dup && (!isDirty(dup) || dup.id === removableDirtyId)) {
    removedId = dup.id;
    tabs = tabs.filter((t) => t.id !== dup.id);
  }
  // 若被移除的重复标签恰好是活动标签，活动焦点转回本次另存为的标签，避免 activeId 悬空。
  const activeId = state.activeId === removedId ? id : state.activeId;
  return { state: { ...state, tabs, activeId }, removedId };
}
