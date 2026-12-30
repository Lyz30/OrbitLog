#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const port = Number(process.env.PORT || 4789);
const url = `http://127.0.0.1:${port}`;
const serverEntry = path.join(rootDir, "dist", "server", "index.js");

if (!fs.existsSync(serverEntry)) {
  console.error("[OrbitLog] 未找到构建产物 dist/server/index.js，请先运行 npm run build");
  process.exit(1);
}

function findDesktopBrowser() {
  if (process.platform === "win32") {
    const candidates = [
      path.join(
        process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
        "Microsoft\\Edge\\Application\\msedge.exe"
      ),
      path.join(
        process.env.ProgramFiles || "C:\\Program Files",
        "Microsoft\\Edge\\Application\\msedge.exe"
      ),
      path.join(
        process.env.ProgramFiles || "C:\\Program Files",
        "Google\\Chrome\\Application\\chrome.exe"
      ),
      path.join(
        process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
        "Google\\Chrome\\Application\\chrome.exe"
      ),
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  }
  if (process.platform === "darwin") {
    const candidates = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  }
  const linuxCandidates = [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
  ];
  return linuxCandidates.find((p) => fs.existsSync(p)) || null;
}

async function isHealthy() {
  try {
    const res = await fetch(`${url}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForHealth(retries = 45) {
  for (let i = 0; i < retries; i++) {
    if (await isHealthy()) return true;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function openDesktopWindow() {
  const browser = findDesktopBrowser();
  if (browser) {
    console.log(`[OrbitLog] 正在以独立桌面应用窗口打开 ${url}`);
    const appProc = spawn(
      browser,
      [`--app=${url}`, "--window-size=1360,860"],
      { detached: true, stdio: "ignore" }
    );
    appProc.unref();
  } else {
    console.log(`[OrbitLog] 本地服务已就绪，请在浏览器访问 ${url}`);
  }
}

// Reuse existing server if OrbitLog is already running on the target port
if (await isHealthy()) {
  console.log(`[OrbitLog] 检测到本地服务已在 ${url} 运行，直接打开窗口`);
  openDesktopWindow();
  process.exit(0);
}

const serverProc = spawn(process.execPath, [serverEntry], {
  cwd: rootDir,
  stdio: "inherit",
  env: { ...process.env, PORT: String(port) },
});

serverProc.on("exit", (code) => {
  if (code && code !== 0) {
    console.error(`[OrbitLog] 本地服务异常退出 (code=${code})`);
    process.exit(code);
  }
});

const ready = await waitForHealth();
if (!ready) {
  console.error("[OrbitLog] 本地服务启动超时");
  serverProc.kill();
  process.exit(1);
}

openDesktopWindow();

const shutdown = () => {
  serverProc.kill();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
