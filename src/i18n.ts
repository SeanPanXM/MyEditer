export type Lang = "zh" | "en";
export type RenderStyle = "github" | "clean";

export interface Settings {
  defaultPreview: boolean;
  language: Lang;
  renderStyle: RenderStyle;
  fontSize: number;
  previewVisible: boolean;
}

export interface Messages {
  untitled: string;
  noFile: string;
  emptyFolder: string;
  emptyEditor: string;
  unsaved: string;
  closeTab: string;
  confirmClose: string;
  confirmOverwriteTab: string;
  toggleSidebar: string;
  resizeSidebar: string;
}

const messages: Record<Lang, Messages> = {
  zh: {
    untitled: "未命名.md",
    noFile: "未打开文件",
    emptyFolder: "未打开文件夹",
    emptyEditor: "从左侧选择文件，或点击菜单「文件 → 新建」开始编辑",
    unsaved: "未保存",
    closeTab: "关闭标签页",
    confirmClose: "当前标签页未保存，确定关闭吗？",
    confirmOverwriteTab: "目标路径已在另一个标签中打开且有未保存修改，另存为将覆盖并关闭该标签，继续吗？",
    toggleSidebar: "收起 / 展开侧边栏",
    resizeSidebar: "拖动调整侧边栏宽度",
  },
  en: {
    untitled: "Untitled.md",
    noFile: "No file opened",
    emptyFolder: "No folder opened",
    emptyEditor: "Select a file from the tree, or use File → New to start editing",
    unsaved: "Unsaved",
    closeTab: "Close tab",
    confirmClose: "Current tab has unsaved changes. Close it?",
    confirmOverwriteTab: "That path is already open in another tab with unsaved changes. Saving as will discard those changes and close that tab. Continue?",
    toggleSidebar: "Collapse / expand sidebar",
    resizeSidebar: "Drag to resize sidebar",
  },
};

export function getMessages(lang: Lang): Messages {
  return messages[lang] ?? messages.zh;
}
