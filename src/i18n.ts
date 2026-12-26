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
  confirmOpen: string;
  confirmNew: string;
  confirmClose: string;
  confirmCloseFolder: string;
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
    confirmOpen: "当前文档未保存，确定打开其他文件吗？",
    confirmNew: "当前文档未保存，确定新建吗？",
    confirmClose: "当前文档未保存，确定关闭吗？",
    confirmCloseFolder: "当前文档未保存，确定关闭文件夹吗？",
    toggleSidebar: "收起 / 展开侧边栏",
    resizeSidebar: "拖动调整侧边栏宽度",
  },
  en: {
    untitled: "Untitled.md",
    noFile: "No file opened",
    emptyFolder: "No folder opened",
    emptyEditor: "Select a file from the tree, or use File → New to start editing",
    unsaved: "Unsaved",
    confirmOpen: "Current document has unsaved changes. Open another file?",
    confirmNew: "Current document has unsaved changes. Create a new document?",
    confirmClose: "Current document has unsaved changes. Close it?",
    confirmCloseFolder: "Current document has unsaved changes. Close the folder?",
    toggleSidebar: "Collapse / expand sidebar",
    resizeSidebar: "Drag to resize sidebar",
  },
};

export function getMessages(lang: Lang): Messages {
  return messages[lang] ?? messages.zh;
}
