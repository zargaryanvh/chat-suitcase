// Chat Suitcase as a Windows desktop app: its own window, a tray icon, a Start-menu entry.
// The local server (dist/server) runs as a child process using this app's own runtime
// (ELECTRON_RUN_AS_NODE), so no separate Node.js install is needed. The screens are the same
// React app, loaded from http://127.0.0.1:<port>.
//
// It must run outside Claude: a process started from inside the Claude desktop app (a Store app)
// gets its AppData redirected and is ended when Claude quits, in the middle of the guide. So a copy
// started from inside Claude reopens itself through Windows Explorer and exits.
'use strict';
const { app, BrowserWindow, Menu, Tray, dialog, nativeImage, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const PORT = Number(process.env.CCM_PORT || 5191);
const URL_BASE = `http://127.0.0.1:${PORT}`;
const ROOT = app.getAppPath();
const SERVER_JS = path.join(ROOT, 'dist', 'server', 'index.js');
const ICON = path.join(ROOT, 'build', 'icon.ico');
const HOME = path.join(os.homedir(), '.chat-suitcase');
const LOG_FILE = path.join(HOME, 'logs', 'desktop-app.log');

let win = null;
let tray = null;
let server = null;
let quitting = false;
let usingOtherCopy = false;
let restarts = [];
let toldAboutTray = false;

function logLine(text) {
  try {
    fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 5 * 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.old');
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${String(text).trimEnd()}\n`);
  } catch { /* logging never stops the app */ }
}

const insideClaude = Boolean(process.env.CLAUDECODE || process.env.CLAUDE_CODE_SESSION_ID || process.env.CLAUDE_PID);
let leaving = false;
if (insideClaude && app.isPackaged) {
  // Explorer starts it again as if double-clicked: a normal process, untouched when Claude quits.
  logLine('Started from inside Claude; reopening through Windows Explorer.');
  spawn('explorer.exe', [process.execPath], { detached: true, stdio: 'ignore' }).unref();
  leaving = true;
} else if (!app.requestSingleInstanceLock()) {
  leaving = true; // already open: the running copy shows its window (second-instance below)
}
if (leaving) app.exit(0);
app.on('second-instance', () => showWindow());
app.setAppUserModelId('com.zargaryanvh.chatsuitcase');

function get(pathname, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(URL_BASE + pathname, { timeout: timeoutMs }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
  });
}

function startServer() {
  if (!fs.existsSync(SERVER_JS)) {
    dialog.showErrorBox('Chat Suitcase', `The app is not built yet (${SERVER_JS} is missing). Run: npm run build`);
    app.exit(1);
    return;
  }
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', CCM_PORT: String(PORT), CCM_DESKTOP_APP: '1' };
  server = spawn(process.execPath, [SERVER_JS], { cwd: ROOT, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  logLine(`Server started (process ${server.pid}).`);
  server.stdout.on('data', (d) => logLine(d));
  server.stderr.on('data', (d) => logLine(d));
  server.on('exit', (code) => {
    logLine(`Server stopped (code ${code}).`);
    server = null;
    if (quitting) return;
    // Never leave the window without a server: start it again, unless it keeps falling over.
    const now = Date.now();
    restarts = restarts.filter((t) => now - t < 60_000).concat(now);
    if (restarts.length > 5) {
      dialog.showErrorBox('Chat Suitcase', `The app's server keeps stopping. Details are in ${LOG_FILE}.`);
      return;
    }
    setTimeout(() => { if (!quitting) { startServer(); waitForServer().then(() => win && win.reload()); } }, 1000);
  });
}

async function waitForServer(ms = 30_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const r = await get('/api/profile');
    if (r && r.status === 200) return true;
    await new Promise((res) => setTimeout(res, 250));
  }
  return false;
}

const LOADING = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><head><meta charset="utf-8"><title>Chat Suitcase</title>
<style>:root{color-scheme:light dark}body{margin:0;height:100vh;display:grid;place-items:center;font:15px "Segoe UI",system-ui,sans-serif;background:#f6f8fc;color:#1f2a44}
@media (prefers-color-scheme:dark){body{background:#121826;color:#e6ebf5}}.b{width:180px;height:4px;border-radius:2px;background:rgba(82,144,255,.2);overflow:hidden;margin:14px auto 0}
.b i{display:block;width:40%;height:100%;background:#5290FF;animation:m 1.1s ease-in-out infinite}@keyframes m{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}</style>
</head><body><div style="text-align:center"><b>Chat Suitcase</b><div>Starting...</div><div class="b"><i></i></div></div></body></html>`)}`;

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'Chat Suitcase',
    icon: ICON,
    autoHideMenuBar: true,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.removeMenu();
  win.once('ready-to-show', () => win.show());
  win.loadURL(LOADING);
  // Links to other sites open in the browser; the window only ever shows this app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(URL_BASE)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });
  win.webContents.on('page-title-updated', (e) => { e.preventDefault(); });
  // Closing the window keeps the app in the tray (a backup or copy may be running); Quit is in the tray menu.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!toldAboutTray && tray) {
      toldAboutTray = true;
      tray.displayBalloon({ iconType: 'info', title: 'Chat Suitcase is still running', content: 'It is in the tray next to the clock. Right-click it and choose Quit to close it.' });
    }
  });
}

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

async function jobRunning() {
  const r = await get('/api/job');
  try { const j = r && JSON.parse(r.body); return j && j.running ? j : null; } catch { return null; }
}

async function quitApp() {
  const job = await jobRunning();
  if (job) {
    showWindow();
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Keep running', 'Quit anyway'],
      defaultId: 0,
      cancelId: 0,
      title: 'Chat Suitcase',
      message: `"${job.kind}" is still running.`,
      detail: 'Quitting now stops it halfway. Wait for it to finish, then quit.',
    });
    if (response !== 1) return;
  }
  quitting = true;
  if (server) { try { server.kill(); } catch { /* already gone */ } }
  if (tray) tray.destroy();
  app.quit();
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(ICON));
  tray.setToolTip('Chat Suitcase');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Open Chat Suitcase', click: showWindow },
    { label: 'Open in the browser', click: () => shell.openExternal(URL_BASE) },
    { type: 'separator' },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      enabled: app.isPackaged,
      click: (item) => { app.setLoginItemSettings({ openAtLogin: item.checked, args: ['--hidden'] }); tray.setContextMenu(menu()); },
    },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitApp(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
}

app.whenReady().then(async () => {
  if (leaving) return;
  logLine(`Desktop app ${app.getVersion()} starting from ${ROOT}.`);
  buildTray();
  createWindow();
  if (process.argv.includes('--hidden')) win.once('ready-to-show', () => win.hide());

  const other = await get('/api/profile');
  if (other && other.status === 200) {
    // Another copy (Start.cmd's black window) already has the port.
    const { response } = await dialog.showMessageBox(win, {
      type: 'info',
      buttons: ['Use the running one', 'Quit'],
      defaultId: 0,
      cancelId: 1,
      title: 'Chat Suitcase',
      message: 'Chat Suitcase is already running in another window (Start.cmd).',
      detail: 'This window can show that one. For the desktop app on its own: close the black Start.cmd window, then open the app again.',
    });
    if (response === 1) { quitting = true; app.quit(); return; }
    usingOtherCopy = true;
  } else {
    startServer();
  }
  if (!(await waitForServer())) {
    dialog.showErrorBox('Chat Suitcase', `The app's server did not start. Details are in ${LOG_FILE}.`);
  }
  win.loadURL(URL_BASE);
  logLine(usingOtherCopy ? 'Showing the copy that was already running.' : 'Window ready.');
});

app.on('window-all-closed', () => { /* stay in the tray */ });
app.on('before-quit', () => {
  quitting = true;
  if (server) { try { server.kill(); } catch { /* already gone */ } }
});
