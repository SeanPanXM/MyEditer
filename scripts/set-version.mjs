// 发版时把 git tag 的版本号同步到所有版本字段（CI 内临时写入，不提交）。
// 用法：node scripts/set-version.mjs v0.1.2
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tag = (process.argv[2] ?? process.env.GITHUB_REF_NAME ?? "").trim();
// 严格 semver（含可选预发布与构建元数据），不允许前导零或空预发布段。
const SEMVER =
  /^v((0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?)$/;
const match = SEMVER.exec(tag);
if (!match) {
  console.error(`[set-version] tag 必须是 v<semver>（如 v0.1.2 或 v0.1.2-beta.1），收到: "${tag}"`);
  process.exit(1);
}
const version = match[1];

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function write(rel, text) {
  const target = path.join(root, rel);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, text);
  if (fs.existsSync(target)) fs.unlinkSync(target);
  fs.renameSync(tmp, target);
}

function writeJson(rel, mutate) {
  const raw = read(rel);
  const data = JSON.parse(raw);
  mutate(data);
  // 保留原文件的行尾（CRLF / LF）与末尾换行，避免 CI 里产生整文件噪声 diff。
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const trailing = raw.endsWith("\n") ? eol : "";
  write(rel, JSON.stringify(data, null, 2).replace(/\n/g, eol) + trailing);
}

writeJson("package.json", (d) => {
  d.version = version;
});
writeJson("package-lock.json", (d) => {
  d.version = version;
  if (d.packages?.[""]) d.packages[""].version = version;
});
writeJson("src-tauri/tauri.conf.json", (d) => {
  d.version = version;
});

// Cargo.toml 只在 [package] 段内替换第一个 version = "..."。
const cargoRel = "src-tauri/Cargo.toml";
const cargo = read(cargoRel);
const pkgStart = cargo.indexOf("[package]");
const nextSection = cargo.indexOf("\n[", pkgStart + 1);
const pkgEnd = nextSection < 0 ? cargo.length : nextSection;
if (pkgStart < 0) throw new Error("[set-version] Cargo.toml 缺少 [package] 段");
const block = cargo.slice(pkgStart, pkgEnd);
const versionLine = /^version = "[^"]*"$/m;
if (!versionLine.test(block)) throw new Error("[set-version] Cargo.toml [package] 段缺少 version");
write(cargoRel, cargo.slice(0, pkgStart) + block.replace(versionLine, `version = "${version}"`) + cargo.slice(pkgEnd));

// Cargo.lock 中本包的版本记录；不更新会让 cargo 在 CI 里隐式改写锁文件。
const lockRel = "src-tauri/Cargo.lock";
const lock = read(lockRel);
const lockRe = /^(name = "myediter"\r?\nversion = ")[^"]*(")/m;
if (!lockRe.test(lock)) throw new Error("[set-version] Cargo.lock 找不到 myediter 包版本");
write(lockRel, lock.replace(lockRe, (_all, a, b) => `${a}${version}${b}`));

if (process.env.GITHUB_ENV) {
  fs.appendFileSync(process.env.GITHUB_ENV, `MYEDITER_VERSION=${version}\n`);
}
console.log(`[set-version] ${tag} -> ${version}（package.json / package-lock.json / tauri.conf.json / Cargo.toml / Cargo.lock）`);
