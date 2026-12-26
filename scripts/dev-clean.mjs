import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const port = 1420;
const cacheDir = path.join(root, "node_modules", ".vite");

function pidsListening(targetPort) {
  if (process.platform !== "win32") return [];
  // 不带 -p，覆盖 IPv4 与 IPv6（Vite 在 Windows 上常监听 [::1]:1420）
  let out;
  try {
    out = execFileSync("netstat", ["-ano"], {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });
  } catch (e) {
    console.warn(`[dev:clean] netstat 执行失败，跳过旧进程检查: ${e.message}`);
    return [];
  }
  const pids = new Set();
  for (const line of out.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5 || cols[0] !== "TCP") continue;
    if (cols[3] !== "LISTENING" || !cols[1].endsWith(`:${targetPort}`)) continue;
    if (/^\d+$/.test(cols[4]) && cols[4] !== String(process.pid)) pids.add(cols[4]);
  }
  return [...pids];
}

function stopOldVite() {
  for (const pid of pidsListening(port)) {
    let name = "";
    try {
      name = execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/NH"], {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      });
    } catch (e) {
      console.warn(`[dev:clean] 查询 PID ${pid} 失败: ${e.message}`);
      continue;
    }
    if (!/node\.exe/i.test(name)) {
      console.warn(`[dev:clean] 端口 ${port} 被非 node 进程 PID=${pid} 占用，跳过`);
      continue;
    }
    try {
      execFileSync("taskkill", ["/PID", pid, "/F"], { stdio: "pipe" });
      console.log(`[dev:clean] 已终止旧 Vite PID=${pid}`);
    } catch (e) {
      console.warn(`[dev:clean] 终止 PID ${pid} 失败: ${e.message}`);
    }
  }
}

const started = Date.now();
stopOldVite();
if (fs.existsSync(cacheDir)) {
  fs.rmSync(cacheDir, { recursive: true, force: true });
  console.log(`[dev:clean] 已清理 ${path.relative(root, cacheDir)}`);
}
console.log(`[dev:clean] 启动 vite --force（耗时 ${Date.now() - started}ms）...`);

const viteBin = path.join(root, "node_modules", "vite", "bin", "vite.js");
const child = spawn(process.execPath, [viteBin, "--force"], {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});
child.on("error", (e) => {
  console.error("[dev:clean] 启动 Vite 失败:", e.message);
  process.exit(1);
});
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => child.kill(sig));
}
