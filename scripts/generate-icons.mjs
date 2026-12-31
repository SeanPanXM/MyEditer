// 从 src-tauri/icons/icon.svg 的同一套几何参数生成 Tauri 全套图标与 ICO / ICNS。
// 用法：node scripts/generate-icons.mjs
// 无第三方依赖；PNG / ICO(DIB) / ICNS 均为标准格式，可重复执行且结果一致。
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const iconDir = path.join(root, "src-tauri", "icons");
const publicDir = path.join(root, "public");

const SIZE = 1024;
const BG_TOP = [0x1e, 0x3a, 0x8a];
const BG_BOTTOM = [0x25, 0x63, 0xeb];
const WHITE = [0xff, 0xff, 0xff];
const CYAN = [0x22, 0xd3, 0xee];
const M_POINTS = [
  [238, 726],
  [238, 318],
  [512, 588],
  [786, 318],
  [786, 726],
];
const M_HALF_WIDTH = 56;
const CARET = { cx: 512, cy: 738, hx: 36, hy: 74, r: 36 };
const CORNER_RADIUS = 224;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// 圆角矩形有符号距离：<=0 在内部。
function sdRoundedBox(px, py, cx, cy, hx, hy, r) {
  const qx = Math.abs(px - cx) - (hx - r);
  const qy = Math.abs(py - cy) - (hy - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp((pax * bax + pay * bay) / (bax * bax + bay * bay), 0, 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdM(px, py) {
  let d = Infinity;
  for (let i = 0; i < M_POINTS.length - 1; i++) {
    const [ax, ay] = M_POINTS[i];
    const [bx, by] = M_POINTS[i + 1];
    d = Math.min(d, sdSegment(px, py, ax, ay, bx, by));
  }
  return d - M_HALF_WIDTH;
}

const cov = (d, aa = 1) => clamp(0.5 - d / aa, 0, 1);

// source-over 合成（straight alpha 输入输出）。
function over(dstR, dstG, dstB, dstA, src, srcA) {
  if (srcA <= 0) return [dstR, dstG, dstB, dstA];
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return [0, 0, 0, 0];
  const k = dstA * (1 - srcA);
  return [
    (src[0] * srcA + dstR * k) / outA,
    (src[1] * srcA + dstG * k) / outA,
    (src[2] * srcA + dstB * k) / outA,
    outA,
  ];
}

function renderMaster() {
  const buf = Buffer.alloc(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    const t = (y + 0.5) / SIZE;
    const bg = [
      BG_TOP[0] + (BG_BOTTOM[0] - BG_TOP[0]) * t,
      BG_TOP[1] + (BG_BOTTOM[1] - BG_TOP[1]) * t,
      BG_TOP[2] + (BG_BOTTOM[2] - BG_TOP[2]) * t,
    ];
    const py = y + 0.5;
    for (let x = 0; x < SIZE; x++) {
      const px = x + 0.5;
      let r = 0, g = 0, b = 0, a = 0;
      [r, g, b, a] = over(r, g, b, a, bg, cov(sdRoundedBox(px, py, 512, 512, 512, 512, CORNER_RADIUS)));
      [r, g, b, a] = over(r, g, b, a, WHITE, cov(sdM(px, py)));
      [r, g, b, a] = over(r, g, b, a, CYAN, cov(sdRoundedBox(px, py, CARET.cx, CARET.cy, CARET.hx, CARET.hy, CARET.r)));
      const o = (y * SIZE + x) * 4;
      buf[o] = Math.round(clamp(r, 0, 255));
      buf[o + 1] = Math.round(clamp(g, 0, 255));
      buf[o + 2] = Math.round(clamp(b, 0, 255));
      buf[o + 3] = Math.round(clamp(a * 255, 0, 255));
    }
  }
  return buf;
}

// 面积平均缩放（对预乘 alpha 求平均，再解预乘），非整数尺寸也清晰。
function resize(src, sw, sh, dw, dh) {
  const out = Buffer.alloc(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const y0 = (y * sh) / dh;
    const y1 = ((y + 1) * sh) / dh;
    const iy0 = Math.floor(y0);
    const iy1 = Math.min(sh - 1, Math.ceil(y1) - 1);
    for (let x = 0; x < dw; x++) {
      const x0 = (x * sw) / dw;
      const x1 = ((x + 1) * sw) / dw;
      const ix0 = Math.floor(x0);
      const ix1 = Math.min(sw - 1, Math.ceil(x1) - 1);
      let pr = 0, pg = 0, pb = 0, pa = 0, weight = 0;
      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(y1, sy + 1) - Math.max(y0, sy);
        if (wy <= 0) continue;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(x1, sx + 1) - Math.max(x0, sx);
          const w = wx * wy;
          if (w <= 0) continue;
          const o = (sy * sw + sx) * 4;
          const a = src[o + 3] / 255;
          pr += src[o] * a * w;
          pg += src[o + 1] * a * w;
          pb += src[o + 2] * a * w;
          pa += a * w;
          weight += w;
        }
      }
      const o = (y * dw + x) * 4;
      const alpha = pa / weight;
      if (alpha > 0) {
        out[o] = Math.round(clamp(pr / pa, 0, 255));
        out[o + 1] = Math.round(clamp(pg / pa, 0, 255));
        out[o + 2] = Math.round(clamp(pb / pa, 0, 255));
      }
      out[o + 3] = Math.round(clamp(alpha * 255, 0, 255));
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(rgba, w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// 标准 32bpp DIB（BGRA + AND mask），所有 Windows 版本与 ico 解析器兼容。
function encodeIcoEntry(rgba, size) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // XOR + AND
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(size * size * 4, 20);
  const xor = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = ((size - 1 - y) * size + x) * 4;
      const d = (y * size + x) * 4;
      xor[d] = rgba[s + 2];
      xor[d + 1] = rgba[s + 1];
      xor[d + 2] = rgba[s];
      xor[d + 3] = rgba[s + 3];
    }
  }
  const maskRow = Math.ceil(size / 32) * 4;
  const and = Buffer.alloc(maskRow * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = ((size - 1 - y) * size + x) * 4;
      if (rgba[s + 3] < 128) {
        and[y * maskRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }
  return Buffer.concat([header, xor, and]);
}

function encodeIco(entries) {
  const dir = Buffer.alloc(6 + entries.length * 16);
  dir.writeUInt16LE(0, 0);
  dir.writeUInt16LE(1, 2);
  dir.writeUInt16LE(entries.length, 4);
  let offset = dir.length;
  const blobs = [];
  entries.forEach(({ size, rgba }, i) => {
    const blob = encodeIcoEntry(rgba, size);
    const o = 6 + i * 16;
    dir[o] = size >= 256 ? 0 : size;
    dir[o + 1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(blob.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += blob.length;
    blobs.push(blob);
  });
  return Buffer.concat([dir, ...blobs]);
}

function encodeIcns(images) {
  const chunks = images.map(({ type, png }) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 4, "ascii");
    head.writeUInt32BE(8 + png.length, 4);
    return Buffer.concat([head, png]);
  });
  const total = 8 + chunks.reduce((s, c) => s + c.length, 0);
  const head = Buffer.alloc(8);
  head.write("icns", 0, 4, "ascii");
  head.writeUInt32BE(total, 4);
  return Buffer.concat([head, ...chunks]);
}

function main() {
  const master = renderMaster();
  const cache = new Map([[SIZE, master]]);
  const scaled = (n) => {
    if (!cache.has(n)) cache.set(n, resize(master, SIZE, SIZE, n, n));
    return cache.get(n);
  };

  const pngTargets = [
    ["32x32.png", 32],
    ["128x128.png", 128],
    ["128x128@2x.png", 256],
    ["icon.png", 512],
    ["Square30x30Logo.png", 30],
    ["Square44x44Logo.png", 44],
    ["Square71x71Logo.png", 71],
    ["Square89x89Logo.png", 89],
    ["Square107x107Logo.png", 107],
    ["Square142x142Logo.png", 142],
    ["Square150x150Logo.png", 150],
    ["Square284x284Logo.png", 284],
    ["Square310x310Logo.png", 310],
    ["StoreLogo.png", 50],
  ];

  for (const [name, n] of pngTargets) {
    fs.writeFileSync(path.join(iconDir, name), encodePng(scaled(n), n, n));
  }

  const icoSizes = [16, 32, 48, 64, 128, 256];
  fs.writeFileSync(
    path.join(iconDir, "icon.ico"),
    encodeIco(icoSizes.map((size) => ({ size, rgba: scaled(size) }))),
  );

  const icnsMap = [
    ["ic12", 32],
    ["ic11", 64],
    ["ic07", 128],
    ["ic13", 256],
    ["ic08", 256],
    ["ic09", 512],
    ["ic14", 512],
    ["ic10", 1024],
  ];
  fs.writeFileSync(
    path.join(iconDir, "icon.icns"),
    encodeIcns(icnsMap.map(([type, n]) => ({ type, png: encodePng(scaled(n), n, n) }))),
  );

  // SVG 母版同步到 Web favicon 目录。
  const svg = fs.readFileSync(path.join(iconDir, "icon.svg"));
  fs.writeFileSync(path.join(publicDir, "myediter-icon.svg"), svg);

  console.log(`[icons] 已生成 ${pngTargets.length} 个 PNG、icon.ico(${icoSizes.join("/")})、icon.icns(${icnsMap.length} chunks) 与 public/myediter-icon.svg`);
}

main();
