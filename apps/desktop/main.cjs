const { app, BrowserWindow, Menu, Tray, nativeImage, shell } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const SERVER_URL = "http://127.0.0.1:8000";
const MINIO_CONSOLE_URL = "http://10.0.50.20:30901";

let mainWindow = null;
let tray = null;
let backendProcess = null;
let isQuitting = false;

function resolveRepoRoot() {
  const candidates = [
    path.resolve(__dirname, "..", ".."),
    path.resolve(process.execPath, "..", "..", "..", ".."),
    process.cwd(),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "apps", "api", "app", "main.py"))) {
      return dir;
    }
  }
  return null;
}

function checkHealth() {
  return new Promise((resolve) => {
    const req = http.get(`${SERVER_URL}/api/health`, { timeout: 1500 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureBackendRunning() {
  if (await checkHealth()) {
    return;
  }
  const repoRoot = resolveRepoRoot();
  if (!repoRoot) {
    return;
  }

  const pyExe =
    process.platform === "win32"
      ? path.join(repoRoot, "apps", "api", ".venv", "Scripts", "python.exe")
      : path.join(repoRoot, "apps", "api", ".venv", "bin", "python");
  const executable = fs.existsSync(pyExe) ? pyExe : "python";

  backendProcess = spawn(
    executable,
    ["-m", "uvicorn", "app.main:app", "--app-dir", path.join(repoRoot, "apps", "api"), "--host", "0.0.0.0", "--port", "8000"],
    {
      cwd: repoRoot,
      windowsHide: true,
      stdio: "ignore",
    }
  );

  for (let i = 0; i < 30; i += 1) {
    if (await checkHealth()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

function createTray() {
  const iconPath = path.join(__dirname, "assets", "icon.png");
  const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : nativeImage.createEmpty();
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip("YTMusic Downloader (Audio-Only)");

  const menu = Menu.buildFromTemplate([
    {
      label: "Buka YTMusic Downloader",
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: "Buka MinIO Console",
      click: () => shell.openExternal(MINIO_CONSOLE_URL),
    },
    { type: "separator" },
    {
      label: "Keluar",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on("double-click", () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createWindow() {
  const iconPath = path.join(__dirname, "assets", "icon.png");
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#030303",
    autoHideMenuBar: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    title: "YTMusic Downloader",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(SERVER_URL);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    await ensureBackendRunning();
    createWindow();
    createTray();
  });

  app.on("before-quit", () => {
    isQuitting = true;
    if (backendProcess && !backendProcess.killed) {
      try {
        backendProcess.kill();
      } catch {
        // ignore
      }
    }
  });
}
