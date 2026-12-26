import MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";
import type StateCore from "markdown-it/lib/rules_core/state_core.mjs";

// 仅放行 <u> / <ins> 这两个无属性下划线标签，其余原始 HTML 仍由 html:false 转义。
const UNDERLINE_TAG = /<\/?(?:u|ins)>/gi;
// file:// 仅用于本地图片解析，且仅放行常见图片后缀。
const LOCAL_IMAGE_FILE = /^file:\/\/.+\.(?:png|jpe?g|gif|webp|bmp|svg|ico|avif)(?:[?#]|$)/i;
// GFM 任务列表标记：[ ] / [x] / [X] 后跟至少一个空白
const TASK_PREFIX = /^\[([ xX])\][ \t]+/;
// 支持缩进、编号列表与引用块（> - [ ]）中的任务标记
const TASK_LINE = /^([ \t]*(?:>[ \t]*)*(?:[-*+]|\d+[.)])[ \t]+)\[([ xX])\]/;

function escapeAttr(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/**
 * 创建带 GFM 任务列表支持的 markdown-it 实例。
 * markdown-it 默认已支持斜体（*x* / _x_）与删除线（~~x~~），此处只补任务列表。
 */
export function createMarkdown(): MarkdownIt {
  const md = new MarkdownIt({ html: false, linkify: true, breaks: false });

  // markdown-it 默认拒绝 file: 协议；仅对图片后缀放行，由 Rust 校验路径与格式并转成 data URL。
  const defaultValidateLink = md.validateLink.bind(md);
  md.validateLink = (url) =>
    LOCAL_IMAGE_FILE.test(url) ? true : defaultValidateLink(url);

  // 保持 html:false 的安全边界，只在 inline 的文本节点中识别成对的 <u>/<ins> 标签。
  // 拆成 text + html_inline 子节点后，标签内部仍可正常解析 **粗体** 等 Markdown 语法。
  // 同时把 file:// 普通链接降级为不可点击的 <span>，避免 file 协议被当成可点链接。
  md.core.ruler.push("safe_underline", (state: StateCore) => {
    const tagRe = new RegExp(UNDERLINE_TAG.source, UNDERLINE_TAG.flags);
    for (const tok of state.tokens) {
      if (tok.type !== "inline" || !tok.children) continue;
      const nextChildren: Token[] = [];
      let changed = false;
      for (const child of tok.children) {
        if (child.type !== "text") {
          nextChildren.push(child);
          continue;
        }
        tagRe.lastIndex = 0;
        const content = child.content;
        let first = tagRe.exec(content);
        if (!first) {
          nextChildren.push(child);
          continue;
        }
        changed = true;
        let last = 0;
        while (first) {
          if (first.index > last) {
            const text = new state.Token("text", "", 0);
            text.content = content.slice(last, first.index);
            nextChildren.push(text);
          }
          const tag = new state.Token("html_inline", "", 0);
          tag.content = first[0].toLowerCase();
          nextChildren.push(tag);
          last = tagRe.lastIndex;
          first = tagRe.exec(content);
        }
        if (last < content.length) {
          const text = new state.Token("text", "", 0);
          text.content = content.slice(last);
          nextChildren.push(text);
        }
      }
      const children = changed ? nextChildren : tok.children;
      for (let i = 0; i < children.length; i++) {
        const link = children[i];
        if (link.type !== "link_open" || !/^file:\/\//i.test(link.attrGet("href") ?? "")) {
          continue;
        }
        link.type = "html_inline";
        link.content = "<span>";
        link.attrs = null;
        let depth = 1;
        for (let j = i + 1; j < children.length && depth > 0; j++) {
          if (children[j].type === "link_open") depth++;
          else if (children[j].type === "link_close") {
            depth--;
            if (depth === 0) {
              children[j].type = "html_inline";
              children[j].content = "</span>";
              children[j].attrs = null;
            }
          }
        }
      }
      if (changed) tok.children = nextChildren;
    }
  });

  md.core.ruler.push("task_lists", (state) => {
    const tokens = state.tokens;
    const stack: Array<{ token: Token; hasTask: boolean }> = [];

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type === "bullet_list_open" || tok.type === "ordered_list_open") {
        stack.push({ token: tok, hasTask: false });
      } else if (tok.type === "bullet_list_close" || tok.type === "ordered_list_close") {
        const top = stack.pop();
        if (top?.hasTask) top.token.attrJoin("class", "task-list");
      } else if (tok.type === "list_item_open") {
        // list_item_open 之后是 paragraph_open，再之后才是 inline
        const para = tokens[i + 1];
        const inline = tokens[i + 2];
        if (para?.type !== "paragraph_open" || inline?.type !== "inline") continue;
        const match = TASK_PREFIX.exec(inline.content);
        if (!match) continue;

        const checked = match[1].toLowerCase() === "x";
        const line = tok.map?.[0];
        if (line === undefined) continue;

        inline.content = inline.content.slice(match[0].length);
        let toStrip = match[0].length;
        for (const child of inline.children ?? []) {
          if (toStrip <= 0) break;
          if (child.type !== "text" && child.type !== "code_inline") break;
          const take = Math.min(toStrip, child.content.length);
          child.content = child.content.slice(take);
          toStrip -= take;
        }

        tok.attrJoin("class", "task-list-item");
        const cb = new state.Token("html_inline", "", 0);
        cb.content = `<input class="task-checkbox" type="checkbox" data-task-line="${line}" data-task-text="${escapeAttr(inline.content.trim())}"${checked ? " checked" : ""}>`;
        tokens.splice(i + 2, 0, cb);
        i += 2; // 跳过 paragraph_open 与刚插入的 html_inline
        if (stack.length) stack[stack.length - 1].hasTask = true;
      }
    }
  });

  return md;
}

/**
 * 把源码中指定 0-based 行的任务标记在 [ ] 与 [x] 之间切换，返回最小编辑区间。
 * expectedText 为预览渲染时的行文本快照，用于防止 80ms 预览滞后期间增删行导致改错行。
 */
export function toggleTaskLine(
  source: string,
  line: number,
  expectedText?: string,
): TextChange | null {
  const lines = source.split("\n");
  const text = lines[line];
  if (text === undefined) return null;
  const match = TASK_LINE.exec(text);
  if (!match) return null;
  if (expectedText !== undefined && text.slice(match[0].length).trim() !== expectedText.trim()) {
    return null;
  }
  let from = 0;
  for (let i = 0; i < line; i++) from += lines[i].length + 1;
  const col = from + match[1].length + 1; // 方括号内的字符位置
  return {
    from: col,
    to: col + 1,
    insert: match[2].toLowerCase() === "x" ? " " : "x",
  };
}
