const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const fs = require("fs");
const path = require("path");
const { encrypt, decrypt } = require("./vault");
const { safeInboxDir, directlyInside } = require("./inbox-files");
const { createInboxController } = require("./inbox-controller");
const { parseDocument, tokenAccepted, looksLikeRequest } = require("../src/inbox.js");
const { backupBudgetOnce } = require("./backup");

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

app.setAppUserModelId("local.budget");

let win;

function budgetFile() {
  return path.join(app.getPath("userData"), "budget.json");
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 720,
    minHeight: 560,
    title: "Budget",
    backgroundColor: "#F8FAFC",
    autoHideMenuBar: true,
    icon: path.join(__dirname, "..", "assets", "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, "..", "src", "index.html"));
}

function ensureDesktopShortcut() {
  if (process.platform !== "win32" || !app.isPackaged) return;
  try {
    const ico = path.join(process.resourcesPath, "icon.ico");
    shell.writeShortcutLink(path.join(app.getPath("desktop"), "Budget.lnk"), {
      target: process.execPath,
      cwd: path.dirname(process.execPath),
      description: "Ouvrir Budget",
      icon: fs.existsSync(ico) ? ico : process.execPath,
      iconIndex: 0,
      appUserModelId: "local.budget",
    });
  } catch (err) {
    console.error(err);
  }
}

if (gotLock) {
  app.whenReady().then(() => {
    createWindow();
    ensureDesktopShortcut();
    startInbox();
  });

  app.on("will-quit", () => {
    clearInterval(inboxTimer);
    clearTimeout(inboxSoon);
    if (inboxWatcher) inboxWatcher.close();
  });

  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.on("window-all-closed", () => app.quit());
}

ipcMain.handle("budget:load", () => {
  try {
    backupBudgetOnce(budgetFile());
    return JSON.parse(fs.readFileSync(budgetFile(), "utf8"));
  } catch (err) {
    return null;
  }
});

ipcMain.handle("budget:save", (_event, data) => {
  fs.mkdirSync(path.dirname(budgetFile()), { recursive: true });
  fs.writeFileSync(budgetFile(), JSON.stringify(data, null, 2));
  return true;
});

ipcMain.handle("budget:reset", () => {
  try {
    fs.unlinkSync(budgetFile());
  } catch (err) {
    /* déjà absent */
  }
  return true;
});

ipcMain.handle("budget:export", async (_event, { password, payload, suggestedName }) => {
  const parent = BrowserWindow.getFocusedWindow();
  const picked = await dialog.showSaveDialog(parent, {
    title: "Exporter le profil",
    defaultPath: suggestedName || "profil.budget",
    filters: [{ name: "Profil Budget", extensions: ["budget"] }],
  });
  if (picked.canceled || !picked.filePath) return { canceled: true };
  const file = picked.filePath.endsWith(".budget") ? picked.filePath : picked.filePath + ".budget";
  fs.writeFileSync(file, JSON.stringify(encrypt(password, payload), null, 2));
  return { canceled: false, file };
});

ipcMain.handle("budget:pick", async () => {
  const parent = BrowserWindow.getFocusedWindow();
  const picked = await dialog.showOpenDialog(parent, {
    title: "Importer un profil",
    filters: [{ name: "Profil Budget", extensions: ["budget", "json"] }],
    properties: ["openFile"],
  });
  if (picked.canceled || !picked.filePaths[0]) return null;
  return fs.readFileSync(picked.filePaths[0], "utf8");
});

ipcMain.handle("budget:decrypt", (_event, { packed, password }) => {
  return decrypt(password, JSON.parse(packed));
});

const inbox = createInboxController();
let inboxTimer = null;
let inboxSoon = null;
let inboxWatcher = null;
let inboxWatchDir = "";

function settingsFile() {
  return path.join(app.getPath("userData"), "settings.json");
}

function inboxLogFile() {
  return path.join(app.getPath("userData"), "inbox-log.json");
}

function defaultInboxDir() {
  return path.join(app.getPath("userData"), "inbox");
}

function readSettings() {
  try {
    const data = JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
    if (!data || typeof data !== "object") return { inboxDir: "", token: "" };
    return {
      inboxDir: typeof data.inboxDir === "string" ? data.inboxDir : "",
      token: typeof data.token === "string" ? data.token : "",
    };
  } catch (err) {
    return { inboxDir: "", token: "" };
  }
}

function writeSettings(data) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  const tmp = settingsFile() + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify({ inboxDir: data.inboxDir || "", token: data.token || "" }, null, 2));
  fs.renameSync(tmp, settingsFile());
}

function currentInboxDir() {
  return readSettings().inboxDir || defaultInboxDir();
}

function readInboxLog() {
  try {
    const data = JSON.parse(fs.readFileSync(inboxLogFile(), "utf8"));
    return Array.isArray(data) ? data.slice(0, 40) : [];
  } catch (err) {
    return [];
  }
}

function rememberInbox(entry) {
  const log = readInboxLog();
  log.unshift({
    at: new Date().toISOString(),
    file: entry.file || entry.name || "",
    ok: !!entry.ok,
    summary: entry.summary || "",
    lines: Array.isArray(entry.lines) ? entry.lines.slice(0, 30) : [],
    error: entry.error || "",
  });
  fs.mkdirSync(path.dirname(inboxLogFile()), { recursive: true });
  fs.writeFileSync(inboxLogFile(), JSON.stringify(log.slice(0, 40), null, 2));
}

function inboxStatus(error) {
  const settings = readSettings();
  return {
    dir: settings.inboxDir || defaultInboxDir(),
    isDefault: !settings.inboxDir,
    tokenSet: !!settings.token,
    log: readInboxLog(),
    error: error || "",
  };
}

let noticeQueue = [];
let inboxPageReady = false;

function sendInbox(files) {
  if (!win || win.isDestroyed() || !files || !files.length) return;
  win.webContents.send("inbox:pending", files);
}

function flushNotices() {
  if (!inboxPageReady || !win || win.isDestroyed() || !noticeQueue.length) return;
  const batch = noticeQueue.splice(0, noticeQueue.length);
  win.webContents.send("inbox:notice", batch);
}

function queueNotice(items) {
  if (!items || !items.length) return;
  noticeQueue = noticeQueue.concat(items);
  flushNotices();
}

function watchInbox(dir) {
  if (inboxWatcher) {
    try { inboxWatcher.close(); } catch (err) { /* déjà fermé */ }
    inboxWatcher = null;
  }
  inboxWatchDir = dir;
  try {
    inboxWatcher = fs.watch(dir, { persistent: true }, () => scheduleInbox(800));
    inboxWatcher.on("error", () => { inboxWatcher = null; });
  } catch (err) {
    inboxWatcher = null;
  }
}

function scanInbox() {
  const dir = currentInboxDir();
  let result;
  try {
    result = inbox.scan(dir, { token: readSettings().token, minAgeMs: 1500, failAgeMs: 20000 });
  } catch (err) {
    console.error(err);
    return inboxStatus("Dossier inaccessible.");
  }
  for (const row of result.settled) rememberInbox(row);
  if (result.settled.length) {
    queueNotice(result.settled.map((row) => ({
      kind: "bad",
      text: (row.name || "Fichier") + " refusé ✕ " + (row.error || "échec"),
    })));
  }
  sendInbox(result.pending);
  if (inboxWatchDir !== dir) watchInbox(dir);
  if (result.waiting) scheduleInbox(2000);
  return inboxStatus("");
}

function scheduleInbox(delay) {
  clearTimeout(inboxSoon);
  inboxSoon = setTimeout(() => { scanInbox(); }, delay);
}

function startInbox() {
  scanInbox();
  inboxTimer = setInterval(() => { scanInbox(); }, 90000);
}

ipcMain.handle("inbox:status", () => inboxStatus(""));

ipcMain.handle("inbox:ready", () => {
  inboxPageReady = true;
  flushNotices();
  sendInbox(inbox.markReady());
  scheduleInbox(500);
  return inboxStatus("");
});

ipcMain.handle("inbox:settle", (_event, outcome) => {
  const body = outcome || {};
  inbox.settle(currentInboxDir(), body.name, body);
  rememberInbox(body);
  return inboxStatus("");
});

ipcMain.handle("inbox:release", (_event, name) => {
  inbox.release(name);
  scheduleInbox(2000);
  return true;
});

ipcMain.handle("inbox:note", (_event, outcome) => {
  rememberInbox(outcome || {});
  return inboxStatus("");
});

ipcMain.handle("inbox:chooseDir", async () => {
  const parent = BrowserWindow.getFocusedWindow() || win;
  const picked = await dialog.showOpenDialog(parent, {
    title: "Dossier des demandes",
    properties: ["openDirectory", "createDirectory"],
  });
  if (picked.canceled || !picked.filePaths[0]) return Object.assign({ canceled: true }, inboxStatus(""));
  const safe = safeInboxDir(picked.filePaths[0], app.getPath("userData"));
  if (!safe.ok) return Object.assign({ canceled: false, ok: false }, inboxStatus(safe.error));
  const settings = readSettings();
  settings.inboxDir = safe.dir;
  writeSettings(settings);
  inbox.reset();
  return Object.assign({ canceled: false, ok: true }, scanInbox());
});

ipcMain.handle("inbox:resetDir", () => {
  const settings = readSettings();
  settings.inboxDir = "";
  writeSettings(settings);
  inbox.reset();
  return scanInbox();
});

ipcMain.handle("inbox:setToken", (_event, token) => {
  const settings = readSettings();
  settings.token = typeof token === "string" ? token.slice(0, 200) : "";
  writeSettings(settings);
  inbox.reset();
  scheduleInbox(300);
  return inboxStatus("");
});

ipcMain.handle("inbox:pickFile", async () => {
  const parent = BrowserWindow.getFocusedWindow() || win;
  const picked = await dialog.showOpenDialog(parent, {
    title: "Importer une demande",
    filters: [{ name: "Demande Budget", extensions: ["json"] }],
    properties: ["openFile"],
  });
  if (picked.canceled || !picked.filePaths[0]) return { canceled: true };
  const file = picked.filePaths[0];
  const dir = currentInboxDir();
  const inInbox = directlyInside(dir, file);
  const name = path.basename(file);
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    return { canceled: false, ok: false, error: "fichier illisible", inInbox, name };
  }
  if (!looksLikeRequest(text)) return { canceled: false, ok: false, error: "pas une demande", inInbox, name };
  const parsed = parseDocument(text);
  if (!parsed.ok) {
    if (inInbox) {
      inbox.settle(dir, name, { ok: false, error: parsed.error, lines: [], summary: "" });
      rememberInbox({ name, ok: false, error: parsed.error, lines: [], summary: "" });
    }
    return { canceled: false, ok: false, error: parsed.error || "fichier refusé", inInbox, name, settled: !!inInbox };
  }
  if (!tokenAccepted(readSettings().token, parsed.document.token)) {
    if (inInbox) {
      inbox.settle(dir, name, { ok: false, error: "jeton refusé", lines: [], summary: "" });
      rememberInbox({ name, ok: false, error: "jeton refusé", lines: [], summary: "" });
    }
    return { canceled: false, ok: false, error: "jeton refusé", inInbox, name, settled: !!inInbox };
  }
  return { canceled: false, ok: true, name, text, inInbox };
});
