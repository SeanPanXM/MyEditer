import { invoke } from "@tauri-apps/api/core";

interface ResolvedImage {
  dataUrl: string | null;
  version: number;
}

interface CacheEntry {
  version: number;
  dataUrl: string;
}

const MAX_CACHE = 200;
const cache = new Map<string, CacheEntry>();
// 同一渲染批次中重复出现的相同图片只发起一次 IPC。
const inflight = new Map<string, Promise<ResolvedImage>>();
const IMG_TAG = /<img\b[^>]*>/gi;
const SRC_ATTR = /\bsrc\s*=\s*"([^"]*)"/i;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function decodeAttr(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function dirname(path: string): string {
  const idx = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return idx >= 0 ? path.slice(0, idx) : "";
}

/**
 * 把渲染后 HTML 中的本地图片 src 异步替换为 WebView 可直接显示的 data URL。
 * 远程 http(s) 与 data URL 原样保留；缺失或非法图片显示为可读占位提示。
 */
export async function resolveImages(html: string, baseDir: string): Promise<string> {
  const tags = html.match(IMG_TAG);
  if (!tags?.length) return html;
  const replacements = new Map<string, string>();

  await Promise.all(
    tags.map(async (tag) => {
      const srcMatch = SRC_ATTR.exec(tag);
      if (!srcMatch) return;
      const src = decodeAttr(srcMatch[1]);
      if (!src || /^(?:data:|https?:|blob:)/i.test(src)) return;

      const key = `${baseDir}\0${src}`;
      const cached = cache.get(key);
      let pending = inflight.get(key);
      if (!pending) {
        pending = invoke<ResolvedImage>("resolve_image", {
          src,
          baseDir,
          cachedVersion: cached?.version ?? null,
        }).finally(() => inflight.delete(key));
        inflight.set(key, pending);
      }
      let result: ResolvedImage;
      try {
        result = await pending;
      } catch (e) {
        replacements.set(
          tag,
          `<span class="image-error">[图片无法显示: ${escapeHtml(String(e))}]</span>`,
        );
        return;
      }

      if (result.dataUrl) {
        cache.set(key, { version: result.version, dataUrl: result.dataUrl });
        if (cache.size > MAX_CACHE) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
      }
      const entry = cache.get(key);
      if (!entry) {
        replacements.set(tag, `<span class="image-error">[图片无法显示: 未加载]</span>`);
        return;
      }
      const dataUrl = entry.dataUrl;
      replacements.set(tag, tag.replace(SRC_ATTR, () => `src="${dataUrl}"`));
    }),
  );

  return html.replace(IMG_TAG, (tag) => replacements.get(tag) ?? tag);
}
