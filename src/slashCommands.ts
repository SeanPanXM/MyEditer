import type {
  Completion,
  CompletionContext,
  CompletionResult,
} from "@codemirror/autocomplete";
import type { Lang } from "./i18n";

interface SlashSpec {
  label: string;
  template: string;
}

interface SlashCommand {
  id: string;
  keywords: string[];
  zh: SlashSpec;
  en: SlashSpec;
}

/** 模板中成对的 ▏ 标记占位选区的起止；不含标记时直接插入并把光标放在末尾。 */
const CURSOR = "▏";

const COMMANDS: SlashCommand[] = [
  {
    id: "h1",
    keywords: ["标题", "一级", "title", "heading", "一级标题"],
    zh: { label: "一级标题", template: `# ${CURSOR}标题${CURSOR}` },
    en: { label: "Heading 1", template: `# ${CURSOR}Heading${CURSOR}` },
  },
  {
    id: "h2",
    keywords: ["标题", "二级", "title", "heading", "二级标题"],
    zh: { label: "二级标题", template: `## ${CURSOR}标题${CURSOR}` },
    en: { label: "Heading 2", template: `## ${CURSOR}Heading${CURSOR}` },
  },
  {
    id: "h3",
    keywords: ["标题", "三级", "title", "heading", "三级标题"],
    zh: { label: "三级标题", template: `### ${CURSOR}标题${CURSOR}` },
    en: { label: "Heading 3", template: `### ${CURSOR}Heading${CURSOR}` },
  },
  {
    id: "bold",
    keywords: ["粗体", "加粗", "strong", "bold"],
    zh: { label: "粗体", template: `**${CURSOR}粗体文本${CURSOR}**` },
    en: { label: "Bold", template: `**${CURSOR}bold text${CURSOR}**` },
  },
  {
    id: "italic",
    keywords: ["斜体", "em", "italic"],
    zh: { label: "斜体", template: `*${CURSOR}斜体文本${CURSOR}*` },
    en: { label: "Italic", template: `*${CURSOR}italic text${CURSOR}*` },
  },
  {
    id: "strike",
    keywords: ["删除线", "划线", "del", "strikethrough"],
    zh: { label: "删除线", template: `~~${CURSOR}删除线文本${CURSOR}~~` },
    en: { label: "Strikethrough", template: `~~${CURSOR}strikethrough${CURSOR}~~` },
  },
  {
    id: "underline",
    keywords: ["下划线", "u", "ins", "underline"],
    zh: { label: "下划线", template: `<u>${CURSOR}下划线文本${CURSOR}</u>` },
    en: { label: "Underline", template: `<u>${CURSOR}underlined text${CURSOR}</u>` },
  },
  {
    id: "todo",
    keywords: ["待办", "任务", "勾选", "task", "checkbox", "todo"],
    zh: { label: "待办事项", template: `- [ ] ${CURSOR}待办事项${CURSOR}` },
    en: { label: "Task list", template: `- [ ] ${CURSOR}Task${CURSOR}` },
  },
  {
    id: "list",
    keywords: ["列表", "无序", "bullet", "ul", "list"],
    zh: { label: "无序列表", template: `- ${CURSOR}列表项${CURSOR}` },
    en: { label: "Bullet list", template: `- ${CURSOR}List item${CURSOR}` },
  },
  {
    id: "order",
    keywords: ["有序", "列表", "编号", "number", "ol", "ordered"],
    zh: { label: "有序列表", template: `1. ${CURSOR}列表项${CURSOR}` },
    en: { label: "Numbered list", template: `1. ${CURSOR}List item${CURSOR}` },
  },
  {
    id: "quote",
    keywords: ["引用", "blockquote", "quote"],
    zh: { label: "引用", template: `> ${CURSOR}引用内容${CURSOR}` },
    en: { label: "Quote", template: `> ${CURSOR}Quote${CURSOR}` },
  },
  {
    id: "inline",
    keywords: ["行内代码", "代码", "inline", "code"],
    zh: { label: "行内代码", template: `\`${CURSOR}代码${CURSOR}\`` },
    en: { label: "Inline code", template: `\`${CURSOR}code${CURSOR}\`` },
  },
  {
    id: "code",
    keywords: ["代码块", "代码", "fenced", "codeblock", "code"],
    zh: { label: "代码块", template: "```\n" + `${CURSOR}代码${CURSOR}` + "\n```" },
    en: { label: "Code block", template: "```\n" + `${CURSOR}code${CURSOR}` + "\n```" },
  },
  {
    id: "link",
    keywords: ["链接", "超链接", "url", "link"],
    zh: { label: "链接", template: `[${CURSOR}链接文字${CURSOR}](https://)` },
    en: { label: "Link", template: `[${CURSOR}link text${CURSOR}](https://)` },
  },
  {
    id: "image",
    keywords: ["图片", "插图", "img", "image"],
    zh: { label: "图片", template: `![${CURSOR}图片描述${CURSOR}](./images/)` },
    en: { label: "Image", template: `![${CURSOR}alt text${CURSOR}](./images/)` },
  },
  {
    id: "table",
    keywords: ["表格", "table"],
    zh: {
      label: "表格",
      template: `| ${CURSOR}列 1${CURSOR} | 列 2 |\n| --- | --- |\n| 内容 | 内容 |`,
    },
    en: {
      label: "Table",
      template: `| ${CURSOR}Column 1${CURSOR} | Column 2 |\n| --- | --- |\n| Cell | Cell |`,
    },
  },
  {
    id: "hr",
    keywords: ["分隔线", "横线", "divider", "horizontal", "hr"],
    zh: { label: "分隔线", template: "---" },
    en: { label: "Divider", template: "---" },
  },
];

/** 仅在行首或空白/左括号之后的 / 触发，避免 ./images/、https:// 误弹。 */
const SLASH_PREFIX = /(?:^|[\s(（])(\/[^\s/]*)$/;

export function matchSlashQuery(lineTextBeforeCursor: string): {
  from: number;
  query: string;
} | null {
  const m = SLASH_PREFIX.exec(lineTextBeforeCursor);
  if (!m) return null;
  const token = m[1];
  return {
    from: m.index + m[0].length - token.length,
    query: token.slice(1).toLowerCase(),
  };
}

export function filterSlashCommands(
  lang: Lang,
  query: string,
): { label: string; detail: string; template: string; id: string }[] {
  return COMMANDS.filter(
    (cmd) =>
      !query ||
      cmd.id.includes(query) ||
      cmd.keywords.some((k) => k.toLowerCase().includes(query)),
  ).map((cmd) => ({
    id: cmd.id,
    label: `/${cmd.id}`,
    detail: cmd[lang].label,
    template: cmd[lang].template,
  }));
}

export function slashCompletionSource(langRef: { current: Lang }) {
  return (context: CompletionContext): CompletionResult | null => {
    const line = context.state.doc.lineAt(context.pos);
    const match = matchSlashQuery(line.text.slice(0, context.pos - line.from));
    if (!match) return null;
    const items = filterSlashCommands(langRef.current, match.query);
    if (!items.length) return null;
    const options: Completion[] = items.map((item, index) => ({
      label: item.label,
      detail: item.detail,
      type: "keyword",
      boost: COMMANDS.length - index,
      apply(view, _completion, from, to) {
        const parts = item.template.split(CURSOR);
        const insert = parts.join("");
        const anchor = from + parts[0].length;
        const head = parts.length >= 3 ? anchor + parts[1].length : anchor;
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor, head },
          scrollIntoView: true,
        });
        view.focus();
      },
    }));
    return { from: line.from + match.from, options, filter: false };
  };
}
