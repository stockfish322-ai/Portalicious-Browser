'use strict';

/**
 * AeroSurf 3.0 — Frutiger Aero browser shell.
 *
 * Architecture: one frameless BrowserWindow renders the chrome (tabs, omnibox,
 * panels); every tab is a BrowserView. Works on Electron 22 (Windows 7 SP1,
 * 32/64-bit) and Electron 45 (Windows 10/11) — no API newer than Electron 22
 * is used unguarded.
 */

const {
  app,
  BrowserWindow,
  BrowserView,
  ipcMain,
  shell,
  session,
  Menu,
  dialog,
} = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');

// Built-in AeroSurf pages animate blurred waves and marquees continuously.
// Left alone that repaints ~a full CPU core forever, even when nobody is
// touching the browser, so after IDLE_MS without input the page's animations
// are paused (state is kept, nothing is destroyed) and they resume on the
// first mouse move, key press, wheel or touch.
const AERO_IDLE_MS = 20000;
const AERO_IDLE_SCRIPT = "(() => {" +
  "if (window.__aeroIdleFreeze) return; window.__aeroIdleFreeze = true;" +
  "const st = document.createElement('style');" +
  "st.textContent = 'html[data-aero-idle=\"1\"] *,html[data-aero-idle=\"1\"] *::before,html[data-aero-idle=\"1\"] *::after{animation-play-state:paused!important}';" +
  "document.documentElement.appendChild(st);" +
  "let t = null;" +
  "const wake = () => { document.documentElement.removeAttribute('data-aero-idle');" +
  "  clearTimeout(t); t = setTimeout(() => document.documentElement.setAttribute('data-aero-idle', '1'), " + AERO_IDLE_MS + "); };" +
  "['pointermove','pointerdown','keydown','wheel','touchstart'].forEach((ev) => window.addEventListener(ev, wake, { passive: true }));" +
  "document.addEventListener('visibilitychange', () => {" +
  "  if (document.hidden) document.documentElement.setAttribute('data-aero-idle', '1'); else wake(); });" +
  "wake();" +
  "})();";

const fs = require('fs');
const crypto = require('crypto');

const prefsMod = require('./main/prefs');
const platform = require('./main/platform');
const netProxy = require('./main/net-proxy');
const searchHistory = require('./main/search-history');
const visitHistory = require('./main/history');
const { AeroShield } = require('./main/adblocker');
const lustGuard = require('./main/lust-guard');
const freeAssistant = require('./main/free-assistant');
const translator = require('./main/translator');
const reader = require('./main/reader');
const sessions = require('./main/sessions');
const updater = require('./main/updater');
const linuxIntegration = require('./main/linux-integration');
const { ExtensionManager } = require('./main/extensions');

// ---------------------------------------------------------------------------
// Command-line switches (must run before app.whenReady)
// ---------------------------------------------------------------------------

function readEarlyPrefs() {
  try {
    const file = path.join(app.getPath('userData'), 'aerosurf-prefs.json');
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch {
    return {};
  }
}

const earlyPrefs = readEarlyPrefs();

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Rasterize on the GPU whenever Chromium can, including the WARP path it uses
// when Windows reports only a basic display adapter. Measured on Speedometer 3
// on this laptop: 4.18 -> 4.59 with this switch, versus software rasterization.
app.commandLine.appendSwitch('enable-gpu-rasterization');
// Renderer backgrounding and background timer throttling stay at Chromium's
// defaults on purpose: forcing every hidden tab to run at full speed was the
// biggest CPU/battery drain in this browser, and nothing here needs it. Hidden
// tabs stop animating and their timers slow to 1 Hz until they are shown again.
// Window occlusion detection can cause visible input lag on Windows when the
// browser is partially covered; BackForwardCache costs RAM (scarce on 32-bit).
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,BackForwardCache');
if (earlyPrefs && earlyPrefs.disableGpu === true) {
  app.commandLine.appendSwitch('disable-gpu');
}

// Linux: let Electron pick Wayland or X11 automatically on Wayland desktops.
if (process.platform === 'linux' && process.env.XDG_SESSION_TYPE === 'wayland' &&
    !process.argv.some((a) => /^--ozone-platform/.test(String(a)))) {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
}

// Single instance: a second launch focuses the open window and opens any URLs
// it received (desktop links, terminal, file manager). Automated check scripts
// skip the lock so several test runs can start side by side.
const isCheckRun = process.argv.some((a) => /scripts[\\/]+(check-|smoke-test)/i.test(String(a)));
let hasSingleInstanceLock = true;
if (!isCheckRun) {
  hasSingleInstanceLock = app.requestSingleInstanceLock();
  if (!hasSingleInstanceLock) app.quit();
}
const pendingStartupUrls = [];
if (!isCheckRun) {
  pendingStartupUrls.push(...linuxIntegration.extractOpenUrls(process.argv.slice(1)));
  app.on('second-instance', (event, argv) => {
    openFromSecondInstance(linuxIntegration.extractOpenUrls(argv));
  });
}

// ---------------------------------------------------------------------------

let mainWindow = null;
let logonWindow = null;
let tabs = [];
let activeTabId = null;
let sessionRestoreAttempted = false;
let sessionSaveTimer = null;
let nextTabId = 1;
let CHROME_HEIGHT = 90;
let overlayOpen = false;
let roverPanelOpen = false;
let translatePanelOpen = false;
const ROVER_PANEL_WIDTH = 360;
let gpuCrashCount = 0;
const closedTabStack = [];
const CLOSED_TAB_LIMIT = 10;
const ZOOM_LEVELS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const siteZoom = new Map(); // hostname (or aero://page) -> zoom factor
let privacySes = null;
let pendingUpdate = null;
let pendingUpdatePath = '';

let prefs = null; // kept for module-level reference; use prefsMod.get()
let shield = null;
let extManager = null;

const PUBLIC_DIR = path.join(__dirname, 'public');
const PUBLIC_DIR_URL = PUBLIC_DIR.replace(/\\/g, '/').toLowerCase();

// ---- DOWNLOADS ----
const downloadRecords = new Map();
const downloadItems = new Map();
let nextDownloadId = 1;
const pendingCrxInstalls = new Set(); // temp .crx paths we auto-install

// Chrome Web Store pages get an install bridge injected (see store-bridge.js).
const STORE_BRIDGE_SCRIPT = (() => {
  try {
    return require('fs').readFileSync(path.join(__dirname, 'store-bridge.js'), 'utf8');
  } catch {
    return '';
  }
})();

function isStoreHost(host) {
  if (!host) return false;
  const h = String(host).toLowerCase();
  return h === 'chromewebstore.google.com' ||
    h.endsWith('.chromewebstore.google.com') ||
    h === 'chrome.google.com' ||
    h.endsWith('.chrome.google.com');
}

function downloadCategory(filename, mime) {
  const ext = String(filename || '').split('.').pop().toLowerCase();
  const m = String(mime || '').toLowerCase();
  if (/^(png|jpe?g|gif|webp|bmp|svg|ico|tiff?)$/.test(ext) || m.startsWith('image/')) return 'Images';
  if (/^(mp4|mkv|mov|avi|webm|wmv|m4v)$/.test(ext) || m.startsWith('video/')) return 'Video';
  if (/^(mp3|wav|ogg|m4a|flac|aac|wma)$/.test(ext) || m.startsWith('audio/')) return 'Audio';
  if (/^(zip|rar|7z|tar|gz|bz2|xz)$/.test(ext)) return 'Archives';
  if (/^(pdf|docx?|xlsx?|pptx?|txt|rtf|csv|md)$/.test(ext)) return 'Documents';
  if (/^(exe|msi|dmg|deb|rpm|apk)$/.test(ext)) return 'Programs';
  return 'Other';
}

function downloadPayload() {
  return Array.from(downloadRecords.values())
    .sort((a, b) => b.id - a.id)
    .map((r) => ({
      id: r.id,
      filename: r.filename,
      savePath: r.savePath,
      totalBytes: r.totalBytes,
      receivedBytes: r.receivedBytes,
      state: r.state,
      speed: r.state === 'progressing' ? Math.max(0, Math.round(r.speed || 0)) : 0,
      category: downloadCategory(r.filename, r.mime),
      startedAt: r.startedAt || 0,
    }));
}

// ---- DOWNLOAD BUBBLE ---------------------------------------------------
// A small always-on-parent window that floats over the page showing the most
// recent download and its progress. It has to be its own window: the page is a
// native BrowserView painted above the chrome DOM, so an in-page bubble would
// be hidden behind the website.
let downloadBubble = null;
let downloadBubbleTimer = null;
const DOWNLOAD_BUBBLE_SIZE = { width: 372, height: 112 };
const DOWNLOAD_BUBBLE_BOTTOM_INSET = 40;

function positionDownloadBubble() {
  if (!downloadBubble || downloadBubble.isDestroyed()) return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const bounds = mainWindow.getBounds();
  const { width, height } = DOWNLOAD_BUBBLE_SIZE;
  downloadBubble.setBounds({
    x: Math.round(bounds.x + bounds.width - width - 16),
    y: Math.round(bounds.y + bounds.height - DOWNLOAD_BUBBLE_BOTTOM_INSET - height),
    width,
    height,
  });
}

function pushToDownloadBubble(items) {
  if (!downloadBubble || downloadBubble.isDestroyed()) return;
  downloadBubble.webContents.send('bubble-downloads', items);
}

function hideDownloadBubble() {
  clearTimeout(downloadBubbleTimer);
  if (downloadBubble && !downloadBubble.isDestroyed()) downloadBubble.hide();
}

function createDownloadBubble() {
  downloadBubble = new BrowserWindow({
    parent: mainWindow,
    width: DOWNLOAD_BUBBLE_SIZE.width,
    height: DOWNLOAD_BUBBLE_SIZE.height,
    show: false,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'download-bubble-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  downloadBubble.loadFile(path.join(PUBLIC_DIR, 'download-bubble.html'));
  downloadBubble.once('ready-to-show', () => {
    positionDownloadBubble();
    pushToDownloadBubble(downloadPayload());
    if (downloadBubble && !downloadBubble.isDestroyed()) downloadBubble.showInactive();
  });
  downloadBubble.on('closed', () => { downloadBubble = null; });
}

function refreshDownloadBubble() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!downloadBubble) createDownloadBubble();
  const items = downloadPayload();
  const active = items.some((d) => d.state === 'progressing' || d.state === 'paused');
  positionDownloadBubble();
  pushToDownloadBubble(items);
  if (downloadBubble && !downloadBubble.isDestroyed() && !downloadBubble.isVisible()) {
    downloadBubble.showInactive();
  }
  clearTimeout(downloadBubbleTimer);
  // Keep the bubble up while bytes are moving; linger a moment when finished.
  if (!active) downloadBubbleTimer = setTimeout(hideDownloadBubble, 7000);
}

// What Chromium is actually doing for this window: hardware GPU, WARP, or
// pure software raster. Surfaced in Settings so a missing driver is visible.
function gpuStatus() {
  try {
    const status = app.getGPUFeatureStatus();
    return {
      compositing: String(status.gpu_compositing || 'unknown'),
      rasterization: String(status.rasterization || 'unknown'),
      webgl: String(status.webgl || 'unknown'),
    };
  } catch {
    return null;
  }
}

function sendToChrome(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, data);
  }
}

function uniqueDownloadPath(dir, filename) {
  const raw = String(filename || 'download');
  const clean = raw.replace(/[<>:"/\|?*\u0000-\u001f]/g, '_').trim() || 'download';
  const ext = path.extname(clean);
  const base = path.basename(clean, ext);
  let candidate = path.join(dir, clean);
  let counter = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, base + ' (' + counter + ')' + ext);
    counter += 1;
  }
  return candidate;
}

function clearFinishedDownloads() {
  for (const [id, rec] of downloadRecords) {
    if (rec.state !== 'progressing' && rec.state !== 'paused') {
      downloadItems.delete(id);
      downloadRecords.delete(id);
    }
  }
  sendDownloads();
}

function runDownloadAction(id, action) {
  if (action === 'clear') {
    clearFinishedDownloads();
    return true;
  }
  const key = Number(id);
  const record = downloadRecords.get(key);
  if (!record) return false;
  const item = downloadItems.get(key);
  switch (action) {
    case 'pause':
      if (item && !item.isPaused()) { item.pause(); record.state = 'paused'; sendDownloads(); }
      break;
    case 'resume':
      if (item && item.isPaused()) { item.resume(); record.state = 'progressing'; sendDownloads(); }
      break;
    case 'cancel':
      if (item) item.cancel();
      break;
    case 'open':
      if (record.state === 'completed' && record.savePath) shell.openPath(record.savePath);
      break;
    case 'show':
      if (record.savePath) shell.showItemInFolder(record.savePath);
      break;
    case 'remove':
      downloadItems.delete(key);
      downloadRecords.delete(key);
      sendDownloads();
      break;
    default:
      break;
  }
  return true;
}

function isCrxDownload(item) {
  try {
    const name = (item.getFilename() || '').toLowerCase();
    const url = (item.getURL() || '').toLowerCase();
    const mime = String(item.getMimeType ? item.getMimeType() || '' : '').toLowerCase();
    if (name.endsWith('.crx')) return true;
    if (mime.includes('x-chrome-extension') || mime.includes('application/crx')) return true;
    if (url.includes('clients2.google.com/service/update2/crx')) return true;
    if ((url.includes('chromewebstore') || url.includes('chrome.google.com')) && url.includes('crx')) return true;
    return false;
  } catch {
    return false;
  }
}

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  prefsMod.init(app.getPath('userData'));

  // Auto-recommend lite mode on legacy/low-spec machines (once).
  const appearance = prefsMod.get().appearance;
  if (!appearance.liteModeAutoSet) {
    prefsMod.update('appearance', {
      liteMode: platform.recommendLiteMode(),
      liteModeAutoSet: true,
    });
  }

  Menu.setApplicationMenu(null);

  const ses = session.defaultSession;
  privacySes = ses;

  // ---- SITE PERMISSIONS (camera, microphone, location, notifications) ----
  registerPrivacyHandlers(ses);

  // ---- NAMED SESSIONS ----
  sessions.init(app.getPath('userData'));

  // ---- SEARCH HISTORY (searches only, never URLs) ----
  searchHistory.init(app.getPath('userData'));

  // ---- BROWSING HISTORY (visited pages, http/https only) ----
  visitHistory.init(app.getPath('userData'));

  // ---- CHROME IDENTITY ---------------------------------------------------
  // The Chrome Web Store decides whether to offer "Add to Chrome" from the
  // User-Agent *and* the Sec-CH-UA client hints. Electron presents itself as
  // "Chromium" and never as "Google Chrome", which the store treats as an
  // unsupported browser. Every site gets a clean, ordinary Chrome UA; the
  // store hosts additionally get full Chrome client hints so the page renders
  // its normal install UI instead of the "switch to Chrome" notice.
  const CHROME_VERSION = process.versions.chrome || '120.0.0.0';
  const CHROME_MAJOR = CHROME_VERSION.split('.')[0];
  const LINUX = process.platform === 'linux';
  const CHROME_UA_PLATFORM = LINUX ? 'X11; Linux x86_64' : 'Windows NT 10.0; Win64; x64';
  const CHROME_UA = 'Mozilla/5.0 (' + CHROME_UA_PLATFORM + ') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' +
    CHROME_VERSION + ' Safari/537.36';
  try { ses.setUserAgent(CHROME_UA); } catch {}

  const CH_BRANDS = '"Google Chrome";v="' + CHROME_MAJOR + '", "Chromium";v="' + CHROME_MAJOR + '", "Not=A?Brand";v="24"';
  const CH_FULL = '"Google Chrome";v="' + CHROME_VERSION + '", "Chromium";v="' + CHROME_VERSION + '", "Not=A?Brand";v="24.0.0.0"';

  function setHeaderCaseInsensitive(headers, name, value) {
    const lower = name.toLowerCase();
    for (const key of Object.keys(headers)) {
      if (key.toLowerCase() === lower) delete headers[key];
    }
    headers[name] = value;
  }

  try {
    ses.webRequest.onBeforeSendHeaders(
      {
        urls: [
          '*://*.chromewebstore.google.com/*',
          '*://chrome.google.com/*',
          '*://clients2.google.com/*',
        ],
      },
      (details, callback) => {
        const h = details.requestHeaders;
        setHeaderCaseInsensitive(h, 'User-Agent', CHROME_UA);
        setHeaderCaseInsensitive(h, 'Sec-CH-UA', CH_BRANDS);
        setHeaderCaseInsensitive(h, 'Sec-CH-UA-Full-Version-List', CH_FULL);
        setHeaderCaseInsensitive(h, 'Sec-CH-UA-Platform', LINUX ? '"Linux"' : '"Windows"');
        setHeaderCaseInsensitive(h, 'Sec-CH-UA-Platform-Version', LINUX ? '""' : '"15.0.0"');
        setHeaderCaseInsensitive(h, 'Sec-CH-UA-Arch', '"x86"');
        setHeaderCaseInsensitive(h, 'Sec-CH-UA-Bitness', '"64"');
        setHeaderCaseInsensitive(h, 'Sec-CH-UA-Model', '""');
        setHeaderCaseInsensitive(h, 'Sec-CH-UA-Mobile', '?0');
        callback({ requestHeaders: h });
      }
    );
  } catch (err) {
    console.warn('[store] client-hint rewrite unavailable:', err.message);
  }

  // ---- EXTENSIONS (uBlock Origin + Chrome Web Store) ----
  extManager = new ExtensionManager({
    session: ses,
    prefs: prefsMod,
    userDataDir: app.getPath('userData'),
    sendToChrome,
  });
  extManager.loadPersisted()
    .then(() => extManager.ensureBundledUblock(path.join(__dirname, 'extensions', 'ublock-origin')))
    .catch((err) => console.error('[extensions] load failed:', err));

  // ---- DOWNLOAD MANAGER ----
  ses.on('will-download', (event, item) => {
    // .crx from the Chrome Web Store → auto-install flow, not a file download.
    if (isCrxDownload(item)) {
      try {
        const tempPath = path.join(app.getPath('temp'), 'aerosurf-' + Date.now() + '.crx');
        item.setSavePath(tempPath);
        pendingCrxInstalls.add(tempPath);
        item.once('done', (e, state) => {
          pendingCrxInstalls.delete(tempPath);
          if (state === 'completed') {
            extManager.installFromCrx(tempPath).then((result) => {
              try { fs.rmSync(tempPath, { force: true }); } catch {}
              if (result.ok) {
                sendToChrome('extensions-changed', { message: 'Installed from Chrome Web Store: ' + (result.name || 'extension') });
              } else {
                sendToChrome('extensions-changed', { message: 'Extension install failed: ' + (result.error || 'unknown error') });
              }
            });
          }
        });
        return;
      } catch {
        // fall through to normal download handling
      }
    }

    const id = nextDownloadId++;
    const record = {
      id,
      filename: item.getFilename() || 'download',
      savePath: '',
      totalBytes: item.getTotalBytes() || 0,
      receivedBytes: item.getReceivedBytes() || 0,
      state: 'progressing',
      speed: 0,
      mime: String(item.getMimeType ? item.getMimeType() || '' : ''),
      startedAt: Date.now(),
      lastTime: Date.now(),
      lastBytes: 0,
    };

    try {
      const savePath = uniqueDownloadPath(app.getPath('downloads'), record.filename);
      item.setSavePath(savePath);
      record.savePath = savePath;
    } catch {
      record.savePath = '';
    }

    downloadRecords.set(id, record);
    downloadItems.set(id, item);
    sendDownloads();

    let lastProgressSend = 0;
    item.on('updated', (e, state) => {
      record.receivedBytes = item.getReceivedBytes();
      record.totalBytes = item.getTotalBytes() || record.totalBytes;
      record.savePath = record.savePath || item.getSavePath();
      record.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
      const now = Date.now();
      const dt = now - (record.lastTime || now);
      if (record.state === 'progressing' && dt >= 120) {
        const db = record.receivedBytes - (record.lastBytes || 0);
        const instant = db > 0 ? (db * 1000) / dt : 0;
        record.speed = record.speed ? record.speed * 0.45 + instant * 0.55 : instant;
        record.lastBytes = record.receivedBytes;
        record.lastTime = now;
      } else if (record.state !== 'progressing') {
        record.speed = 0;
      }
      if (now - lastProgressSend >= 120) {
        lastProgressSend = now;
        sendDownloads();
      }
    });

    item.once('done', (e, state) => {
      record.receivedBytes = item.getReceivedBytes();
      record.totalBytes = item.getTotalBytes() || record.totalBytes;
      record.savePath = record.savePath || item.getSavePath();
      record.state = state === 'completed' ? 'completed' : state === 'cancelled' ? 'cancelled' : 'interrupted';
      downloadItems.delete(id);
      sendDownloads();
    });
  });

  const iconPath = process.platform === 'linux'
    ? path.join(PUBLIC_DIR, 'icon.png')
    : path.join(__dirname, 'AeroSurf.ico');

  // Linux desktop integration: create the application menu entry and icon for
  // the current user, so Portalicious shows up in the app grid and can be made
  // the default browser.
  if (process.platform === 'linux' && (app.isPackaged || process.env.PORTALICIOUS_LINUX_DESKTOP === '1')) {
    try {
      const integrated = linuxIntegration.ensureLinuxIntegration({
        app,
        iconSource: path.join(PUBLIC_DIR, 'icon.png'),
      });
      if (!integrated.ok) console.warn('[linux] desktop entry:', integrated.error || integrated.reason || 'skipped');
    } catch (err) {
      console.warn('[linux] desktop integration failed:', err.message);
    }
  }

  // ---- PORTALICIOUS LOGON -------------------------------------------------
  registerLogonIpc();
  // The browser window opens hidden behind a Windows 7 style logon screen.
  // login-preload.js sends 'logon-done' from the page, then the browser shows.
  logonWindow = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 720,
    minHeight: 520,
    icon: iconPath,
    title: 'Portalicious',
    frame: false,
    show: false,
    backgroundColor: '#0a6fd0',
    webPreferences: {
      preload: path.join(__dirname, 'login-preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  logonWindow.loadFile(path.join(PUBLIC_DIR, 'login-screen.html'));
  logonWindow.once('ready-to-show', () => {
    if (logonWindow && !logonWindow.isDestroyed()) logonWindow.show();
  });
  // Never lock the user out if the logon page really fails to load. Aborted
  // loads (code -3) happen on a normal start and must not skip the logon.
  // Closing the logon window any other way also opens the browser. Aborted or
  // failed sub-loads must never skip the logon screen, so only a real close
  // or the page's own "log on" message opens the browser.
  logonWindow.on('closed', () => showMainAfterLogon());


  mainWindow = new BrowserWindow({
    width: 1320,
    height: 850,
    minWidth: 800,
    minHeight: 500,
    icon: iconPath,
    title: 'Portalicious',
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: prefsMod.get().appearance.theme === 'midnight' ? '#0b1320' : '#dfe5ef',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  // Keep the download bubble glued to the bottom-right corner of the window.
  mainWindow.on('move', positionDownloadBubble);
  mainWindow.on('resize', positionDownloadBubble);
  mainWindow.on('minimize', hideDownloadBubble);

  mainWindow.loadFile(path.join(PUBLIC_DIR, 'index.html'));

  mainWindow.webContents.on('did-finish-load', () => {
    // Bring back the tabs from the previous run (on by default, see Settings →
    // General). The renderer skips its homepage tab when we report success.
    let sessionRestored = false;
    const prefsNow = prefsMod.get();
    if (!sessionRestoreAttempted && prefsNow.firstRunDone && prefsNow.general.restoreSession !== false) {
      const saved = loadSession();
      if (saved) {
        try {
          sessionRestored = restoreSessionTabs(saved);
        } catch (err) {
          console.warn('[session] restore failed:', err.message);
        }
      }
    }
    sessionRestoreAttempted = true;
    const osInfo = platform.osRelease();
    const startupUrls = pendingStartupUrls.splice(0);
    mainWindow.webContents.send('init', {
      isFirstRun: !prefsMod.get().firstRunDone,
      sessionRestored,
      startupUrls,
      prefs: prefsMod.get(),
      system: {
        version: app.getVersion(),
        electron: process.versions.electron,
        chrome: process.versions.chrome,
        windows: osInfo.name,
        osName: osInfo.name,
        platform: process.platform,
        legacy: osInfo.legacy,
        liteMode: prefsMod.get().appearance.liteMode,
        gpu: gpuStatus(),
      },
    });
    setTimeout(() => { runUpdateCheck(false).catch(() => {}); }, 4000);
  });

  mainWindow.on('close', () => {
    saveSessionNow();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    tabs = [];
  });

  registerIpc();

  // ---- LOGON HANDOFF ----
  ipcMain.on('logon-done', () => showMainAfterLogon());
  ipcMain.on('logon-quit', () => app.quit());

  // Resize BrowserViews when the window resizes
  mainWindow.on('resize', () => repositionActiveView());
  mainWindow.on('maximize', () => repositionActiveView());
  mainWindow.on('unmaximize', () => repositionActiveView());

  // Track web contents for the Shield (if enabled).
  app.on('web-contents-created', (e, wc) => {
    const type = wc.getType();
    if (shield && (type === 'browserView' || type === 'window')) {
      shield.trackWebContents(wc);
    }
  });

  // GPU crash fallback: two crashes in one session → relaunch without GPU.
  app.on('child-process-gone', (e, details) => {
    if (details && details.type === 'GPU' && details.reason === 'crashed') {
      gpuCrashCount += 1;
      console.warn('[gpu] crash #' + gpuCrashCount);
      if (gpuCrashCount >= 2 && prefsMod.get().disableGpu !== true) {
        prefsMod.update('disableGpu', true);
        app.relaunch();
        app.quit();
      }
    }
  });
});

// ---- LOGON PASSWORD -------------------------------------------------------
// Optional. With no password saved, the logon screen opens the browser when
// Enter is pressed. A saved password is kept as a salted scrypt hash.
let logonIpcReady = false;

function hashLogonPassword(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 32).toString('hex');
}

function passwordMatches(attempt, expectedHex, salt) {
  const a = Buffer.from(hashLogonPassword(attempt, salt), 'hex');
  const b = Buffer.from(String(expectedHex || ''), 'hex');
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

// ---- PRIVACY / SITE PERMISSIONS ------------------------------------------
function originFromUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin;
  } catch {}
  return '';
}

function recordPrivacySite(origin) {
  if (!origin) return;
  const privacy = prefsMod.get().privacy || {};
  const sites = Array.isArray(privacy.sites) ? privacy.sites.slice() : [];
  if (!sites.includes(origin)) {
    sites.push(origin);
    prefsMod.update('privacy', { sites: sites.slice(-200) });
  }
}

function privacyKeysFor(permission, details) {
  if (permission === 'media') {
    const types = details && Array.isArray(details.mediaTypes) ? details.mediaTypes : [];
    const keys = [];
    if (types.includes('video') || !types.length) keys.push('camera');
    if (types.includes('audio') || !types.length) keys.push('microphone');
    return keys.length ? keys : ['camera', 'microphone'];
  }
  if (permission === 'geolocation') return ['location'];
  if (permission === 'notifications') return ['notifications'];
  if (permission === 'cookies') return ['cookies'];
  return ['other:' + String(permission || '').slice(0, 30)];
}

function privacyDecision(origin, keys) {
  if (!origin) return null;
  const perms = (prefsMod.get().privacy || {}).permissions || {};
  const entry = perms[origin] || {};
  let explicit = false;
  for (const key of keys) {
    if (entry[key] === 'deny') return false;
    if (entry[key] === 'allow') explicit = true;
  }
  return explicit ? true : null;
}

function registerPrivacyHandlers(ses) {
  try {
    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      const origin = originFromUrl((details && details.requestingUrl) || (wc && wc.getURL && wc.getURL()));
      if (origin) recordPrivacySite(origin);
      const keys = privacyKeysFor(permission, details);
      const decision = privacyDecision(origin, keys);
      // Keep Chromium's normal allow-by-default behaviour until the user
      // chooses Deny for this site in the Privacy Dashboard.
      callback(decision === null ? true : decision);
    });
  } catch (err) {
    console.warn('[privacy] request handler unavailable:', err.message);
  }
  try {
    ses.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
      const origin = originFromUrl(requestingOrigin || (details && details.requestingUrl) || (wc && wc.getURL && wc.getURL()));
      if (!origin) return true;
      const keys = privacyKeysFor(permission, details);
      const decision = privacyDecision(origin, keys);
      return decision === null ? true : decision;
    });
  } catch (err) {
    console.warn('[privacy] check handler unavailable:', err.message);
  }
}

async function privacyListPayload() {
  const privacy = prefsMod.get().privacy || {};
  const siteSet = new Set(Array.isArray(privacy.sites) ? privacy.sites : []);
  tabs.forEach((t) => {
    const origin = originFromUrl(t.currentUrl);
    if (origin) siteSet.add(origin);
  });
  const sites = [];
  for (const origin of Array.from(siteSet).slice(0, 100)) {
    let cookieCount = 0;
    try {
      if (privacySes) cookieCount = (await privacySes.cookies.get({ url: origin })).length;
    } catch {}
    const perms = (privacy.permissions || {})[origin] || {};
    sites.push({
      origin,
      hostname: origin.replace(/^https?:\/\//, ''),
      cookieCount,
      permissions: {
        camera: perms.camera || 'default',
        microphone: perms.microphone || 'default',
        location: perms.location || 'default',
        notifications: perms.notifications || 'default',
      },
    });
  }
  return { sites };
}

async function clearCookiesForOrigin(origin) {
  if (!privacySes || !origin) return 0;
  let removed = 0;
  try {
    const cookies = await privacySes.cookies.get({ url: origin });
    for (const cookie of cookies) {
      const scheme = cookie.secure ? 'https://' : 'http://';
      const host = String(cookie.domain || '').replace(/^\./, '');
      const url = scheme + host + (cookie.path || '/');
      try { await privacySes.cookies.remove(url, cookie.name); removed += 1; } catch {}
    }
  } catch {}
  return removed;
}

// ---- NAMED SESSIONS ------------------------------------------------------
function currentSessionTabs() {
  return tabs.filter((t) => isRestorableUrl(t.currentUrl)).slice(0, 60).map((t) => ({
    url: t.currentUrl,
    title: t.title || '',
    group: t.group || null,
    groupColor: t.groupColor || null,
  }));
}

function openSessionEntries(entries, activeIndex = 0) {
  if (!Array.isArray(entries) || !entries.length) return 0;
  let opened = 0;
  let first = null;
  let target = null;
  entries.forEach((entry) => {
    if (!entry || !isRestorableUrl(entry.url)) return;
    const tab = createTab(entry.url, false);
    if (entry.group) {
      const def = ensureTabGroup(entry.group, entry.groupColor);
      tab.group = def.name;
      tab.groupColor = def.color;
    }
    if (!first) first = tab;
    if (opened === activeIndex) target = tab;
    opened += 1;
  });
  if (!opened) return 0;
  switchTab((target || first).id);
  sendTabUpdate();
  return opened;
}

// ---- AUTOMATIC UPDATES ---------------------------------------------------
async function runUpdateCheck(manual) {
  const cfg = prefsMod.get().updates || {};
  const currentVersion = app.getVersion();
  if (!String(cfg.feedUrl || '').trim()) {
    return { ok: true, available: false, noFeed: true, currentVersion, error: 'No update feed address is set. Add one below to check for new versions.' };
  }
  const result = await updater.checkForUpdate(cfg.feedUrl, currentVersion);
  prefsMod.update('updates', { lastCheck: Date.now() });
  if (!result.ok) return { ...result, currentVersion };
  if (result.available && result.version !== cfg.skippedVersion) {
    pendingUpdate = result;
    sendToChrome('update-available', result);
  }
  return result;
}

// ---- BROWSER TASK MANAGER ------------------------------------------------
function taskManagerPayload() {
  let metrics = [];
  try { metrics = app.getAppMetrics(); } catch {}
  const byPid = new Map();
  let totalMemoryKB = 0;
  for (const m of metrics) {
    if (!m) continue;
    byPid.set(m.pid, m);
    totalMemoryKB += (m.memory && m.memory.workingSetSize) || 0;
  }
  const tabRows = tabs.map((t) => {
    let pid = 0;
    try { pid = t.view && t.view.webContents.getOSProcessId(); } catch {}
    const metric = byPid.get(pid);
    return {
      id: t.id,
      title: t.title || 'New Tab',
      url: t.currentUrl || '',
      isAeroPage: !!t.isAeroPage,
      unresponsive: !!t.unresponsive,
      group: t.group || null,
      pid,
      memoryKB: (metric && metric.memory && metric.memory.workingSetSize) || 0,
      cpuPercent: (metric && metric.cpu && metric.cpu.percentCPUUsage) || 0,
      privateKB: (metric && metric.memory && (metric.memory.privateBytes || metric.memory.peakWorkingSetSize)) || 0,
    };
  }).sort((a, b) => b.memoryKB - a.memoryKB);
  let extensions = [];
  try {
    extensions = extManager ? extManager.list() : [];
  } catch {}
  return {
    tabs: tabRows,
    extensions: (extensions || []).map((e) => ({
      id: e.id,
      name: e.name,
      version: e.version || '',
      enabled: !!e.enabled,
      running: !!e.running,
    })),
    processCount: metrics.length,
    totalMemoryKB,
    updatedAt: Date.now(),
  };
}

function registerLogonIpc() {
  if (logonIpcReady) return;
  logonIpcReady = true;

  ipcMain.handle('logon:state', () => ({
    hasPassword: !!(prefsMod.get().security && prefsMod.get().security.passwordHash),
  }));

  ipcMain.handle('logon:submit', (event, { password } = {}) => {
    const sec = prefsMod.get().security || {};
    if (!sec.passwordHash) return { ok: true };
    return { ok: passwordMatches(String(password || ''), sec.passwordHash, sec.passwordSalt) };
  });

  ipcMain.handle('security:status', () => ({
    hasPassword: !!(prefsMod.get().security && prefsMod.get().security.passwordHash),
  }));

  ipcMain.handle('security:set-password', (event, { password } = {}) => {
    const value = String(password || '');
    if (!value) {
      prefsMod.update('security', { passwordHash: '', passwordSalt: '' });
      return { hasPassword: false };
    }
    const salt = crypto.randomBytes(16).toString('hex');
    prefsMod.update('security', {
      passwordHash: hashLogonPassword(value, salt),
      passwordSalt: salt,
    });
    return { hasPassword: true };
  });
}

let logonFinished = false;

/** Linux default-browser setup (Windows opens the Settings app instead). */
function requestSetDefaultBrowser() {
  if (process.platform === 'linux') {
    const result = linuxIntegration.setAsDefaultBrowser({
      execPath: linuxIntegration.resolveExecPath(app),
      iconSource: path.join(PUBLIC_DIR, 'icon.png'),
    });
    try { sendToChrome('default-browser-result', result); } catch {}
    return result;
  }
  shell.openExternal('ms-settings:defaultapps');
  return { ok: true, openedSettings: true };
}

/** A second launch: focus the window and open the URLs it passed. */
function openFromSecondInstance(urls) {
  const list = Array.isArray(urls) ? urls : [];
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    list.forEach((url, i) => createTab(url, i === list.length - 1));
    return;
  }
  if (logonWindow && !logonWindow.isDestroyed()) {
    if (list.length) pendingStartupUrls.push(...list);
    logonWindow.focus();
    return;
  }
  if (list.length) pendingStartupUrls.push(...list);
}

function showMainAfterLogon() {
  if (logonFinished) return;
  logonFinished = true;
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    repositionActiveView();
  }
  if (logonWindow && !logonWindow.isDestroyed()) logonWindow.close();
}

function registerIpc() {
  // ---- ROVER ASSISTANT ----
  // Answers in the side panel. 'free' works built-in with no API key; users
  // can also pick Claude, OpenAI, or Grok and save a key locally.
  const ROVER_SYSTEM = 'You are Rover, the built-in assistant of the Portalicious browser. ' +
    'Answer in short, clear sentences. You can suggest steps inside the browser, ' +
    'but you cannot change the computer or see the screen.';
  const ASSISTANT_PROVIDERS = ['free', 'off', 'claude', 'openai', 'grok'];

  function roverConfig() {
    const ai = prefsMod.get().ai || {};
    const provider = ASSISTANT_PROVIDERS.includes(ai.provider) ? ai.provider : 'free';
    const keys = ai.keys || {};
    const models = ai.models || {};
    return { provider, key: keys[provider] || '', model: models[provider] || '', keys, models };
  }

  ipcMain.handle('assistant:status', () => {
    const { provider, key } = roverConfig();
    return { provider, hasKey: !!key, free: provider === 'free' };
  });

  ipcMain.handle('assistant:set', (event, { provider, key } = {}) => {
    const current = prefsMod.get().ai || { keys: {}, models: {} };
    if (typeof provider === 'string' && ASSISTANT_PROVIDERS.includes(provider)) {
      prefsMod.update('ai', { provider });
    }
    if (typeof key === 'string') {
      const useProvider = ASSISTANT_PROVIDERS.includes(provider)
        ? provider
        : (prefsMod.get().ai || {}).provider;
      if (useProvider && useProvider !== 'off' && useProvider !== 'free') {
        prefsMod.update('ai', { keys: { ...(current.keys || {}), [useProvider]: key.trim() } });
      }
    }
    const next = roverConfig();
    return { provider: next.provider, hasKey: !!next.key, free: next.provider === 'free' };
  });

  ipcMain.handle('assistant:ask', async (event, { messages } = {}) => {
    const { provider, key, model } = roverConfig();
    const list = (Array.isArray(messages) ? messages : [])
      .slice(-12)
      .map((m) => ({ role: m && m.role === 'assistant' ? 'assistant' : 'user', content: String((m && m.content) || '').slice(0, 4000) }))
      .filter((m) => m.content);
    if (!list.length) return { ok: false, error: 'Type a question first.' };

    if (provider === 'free') {
      const appearance = prefsMod.get().appearance || {};
      const active = getActiveTab();
      const activeTab = active
        ? { title: active.view ? active.view.webContents.getTitle() : '', url: active.currentUrl || '' }
        : null;
      return freeAssistant.answerFree({
        messages: list,
        character: appearance.assistantCharacter || 'Rover',
        activeTab,
      });
    }
    if (provider === 'off') {
      return { ok: false, error: 'Assistant is off. Open Settings > Rover and choose Free (no key needed) or another service.' };
    }
    if (!key) {
      return { ok: false, error: 'No key saved for this service. Open Settings > Rover and paste a key.' };
    }

    try {
      if (provider === 'claude') {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({ model, max_tokens: 700, system: ROVER_SYSTEM, messages: list }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: (data.error && data.error.message) || ('Service error ' + res.status) };
        const text = (data.content || []).map((part) => part.text || '').join('').trim();
        return text ? { ok: true, text } : { ok: false, error: 'Rover got an empty answer.' };
      }

      const url = provider === 'grok'
        ? 'https://api.x.ai/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions';
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: ROVER_SYSTEM }, ...list] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: (data.error && data.error.message) || ('Service error ' + res.status) };
      const text = String((((data.choices || [])[0] || {}).message || {}).content || '').trim();
      return text ? { ok: true, text } : { ok: false, error: 'Rover got an empty answer.' };
    } catch (err) {
      return { ok: false, error: 'Rover could not reach the service: ' + err.message };
    }
  });

  // ---- TAB MANAGEMENT ----
  ipcMain.on('tab-create', (event, { url, activate } = {}) => {
    createTab(url || prefsMod.get().general.homepage || 'aero://home', activate !== false);
  });

  ipcMain.on('tab-close', (event, { id } = {}) => closeTab(id));

  ipcMain.on('tab-switch', (event, { id } = {}) => switchTab(id));

  ipcMain.on('tab-navigate', (event, { url } = {}) => {
    const tab = getActiveTab();
    if (!tab) return;
    // Search history: the omnibox and the toolbar search box both submit here.
    if (typeof url === 'string') {
      const normalized = normalizeAddressInput(url);
      if (extractSearchQuery(normalized)) {
        noteSearchIfSearchUrl(normalized);
      } else {
        noteSearchIfSearchUrl(url);
      }
    }
    navigateTab(tab, url);
  });

  ipcMain.on('tab-back', () => {
    const tab = getActiveTab();
    if (tab && tab.view.webContents.canGoBack()) {
      tab.view.webContents.goBack();
    }
  });

  ipcMain.on('tab-forward', () => {
    const tab = getActiveTab();
    if (tab && tab.view.webContents.canGoForward()) {
      tab.view.webContents.goForward();
    }
  });

  ipcMain.on('tab-reload', () => {
    const tab = getActiveTab();
    if (tab) {
      if (tab.isAeroPage) {
        navigateTab(tab, tab.currentUrl);
      } else {
        tab.view.webContents.reload();
      }
    }
  });

  ipcMain.on('tab-go-home', () => {
    const tab = getActiveTab();
    if (tab) navigateTab(tab, prefsMod.get().general.homepage || 'aero://home');
  });

  // ---- FIND ON PAGE ----
  ipcMain.handle('tab-find', (event, { text, forward, findNext } = {}) => {
    const tab = getActiveTab();
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return { ok: false, matches: 0, activeMatchOrdinal: 0 };
    const wc = tab.view.webContents;
    const query = String(text || '');
    if (!query) {
      try { wc.stopFindInPage('clearSelection'); } catch {}
      return { ok: true, matches: 0, activeMatchOrdinal: 0 };
    }
    wc.findInPage(query, { forward: forward !== false, findNext: !!findNext, matchCase: false });
    return { ok: true };
  });

  ipcMain.handle('tab-find-stop', () => {
    const tab = getActiveTab();
    if (tab && tab.view && !tab.view.webContents.isDestroyed()) {
      try { tab.view.webContents.stopFindInPage('clearSelection'); } catch {}
    }
    return true;
  });

  // ---- ZOOM (remembered per site) ----
  ipcMain.handle('tab-zoom', (event, { action } = {}) => zoomActiveTab(action));

  // ---- REOPEN CLOSED TAB ----
  ipcMain.handle('tab-reopen-closed', () => reopenClosedTab());

  // ---- TAB ACTIONS (context menu) ----
  ipcMain.handle('tab-duplicate', (event, { id } = {}) => {
    const tab = tabs.find((t) => t.id === id) || getActiveTab();
    if (!tab) return false;
    const copy = createTab(tab.currentUrl || prefsMod.get().general.homepage || 'aero://home', true);
    if (copy && tab.group) {
      copy.group = tab.group;
      copy.groupColor = tab.groupColor;
      sendTabUpdate();
    }
    return true;
  });

  // ---- TAB GROUPS ----
  ipcMain.handle('tab-set-group', (event, { id, group, color } = {}) => {
    const tab = tabs.find((t) => t.id === Number(id)) || getActiveTab();
    if (!tab) return { ok: false, error: 'No tab found.' };
    const name = String(group || '').trim().slice(0, 40);
    if (!name) {
      tab.group = null;
      tab.groupColor = null;
      sendTabUpdate();
      return { ok: true, group: null };
    }
    const def = ensureTabGroup(name, color);
    tab.group = def.name;
    tab.groupColor = def.color;
    sendTabUpdate();
    return { ok: true, group: def.name, color: def.color };
  });

  ipcMain.handle('tab-group-collapse', (event, { group, collapsed } = {}) => {
    const name = String(group || '').trim();
    if (!name) return { ok: false };
    const tg = prefsMod.get().tabGroups || {};
    const list = Array.isArray(tg.collapsed) ? tg.collapsed.slice() : [];
    const idx = list.indexOf(name);
    if (collapsed && idx < 0) list.push(name);
    if (!collapsed && idx >= 0) list.splice(idx, 1);
    prefsMod.update('tabGroups', { collapsed: list });
    if (collapsed) {
      const active = getActiveTab();
      if (active && active.group === name) {
        const visible = tabs.find((t) => !t.group || !list.includes(t.group));
        if (visible) switchTab(visible.id);
      }
    }
    sendTabUpdate();
    return { ok: true, collapsed: list };
  });

  ipcMain.handle('tab-pin', (event, { id } = {}) => {
    const tab = tabs.find((t) => t.id === id) || getActiveTab();
    if (!tab) return false;
    tab.pinned = !tab.pinned;
    // Pinned tabs stay at the left, in their current order.
    const pinned = tabs.filter((t) => t.pinned);
    const normal = tabs.filter((t) => !t.pinned);
    tabs.length = 0;
    tabs.push(...pinned, ...normal);
    sendTabUpdate();
    return { ok: true, pinned: tab.pinned };
  });

  ipcMain.handle('tab-mute', (event, { id } = {}) => {
    const tab = tabs.find((t) => t.id === id) || getActiveTab();
    if (!tab) return false;
    tab.muted = !tab.muted;
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      try { tab.view.webContents.setAudioMuted(tab.muted); } catch {}
    }
    sendTabUpdate();
    return { ok: true, muted: tab.muted };
  });

  // ---- WINDOW CONTROLS ----
  ipcMain.on('win-minimize', () => mainWindow && mainWindow.minimize());
  ipcMain.on('win-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });
  ipcMain.on('win-close', () => mainWindow && mainWindow.close());

  // ---- FIRST-RUN ----
  ipcMain.on('first-run-complete', (event, { setDefault } = {}) => {
    prefsMod.update('firstRunDone', true);
    if (setDefault) requestSetDefaultBrowser();
  });

  ipcMain.on('open-default-apps-settings', () => {
    requestSetDefaultBrowser();
  });

  ipcMain.on('set-chrome-height', (event, height) => {
    if (typeof height === 'number' && height > 40 && height < 300) {
      CHROME_HEIGHT = Math.round(height);
      repositionActiveView();
    }
  });

  ipcMain.on('chrome-overlay', (event, { open } = {}) => {
    overlayOpen = !!open;
    if (!mainWindow) return;
    const tab = getActiveTab();
    if (!tab || !tab.view) return;
    if (overlayOpen) {
      mainWindow.removeBrowserView(tab.view);
    } else {
      mainWindow.addBrowserView(tab.view);
      repositionActiveView();
    }
  });

  // The Rover panel is drawn by the page, so the page view must make room
  // for it. Otherwise the view covers the panel and the button seems dead.
  ipcMain.on('rover-panel', (event, { open } = {}) => {
    roverPanelOpen = !!open;
    repositionActiveView();
  });

  // The translator panel uses the same side-panel space as Rover.
  ipcMain.on('translate-panel', (event, { open } = {}) => {
    translatePanelOpen = !!open;
    repositionActiveView();
  });

  // ---- TRANSLATOR ----
  ipcMain.handle('translator:languages', () => translator.getLanguages());
  ipcMain.handle('translator:translate', (event, payload = {}) => translator.translate(payload));
  ipcMain.handle('tab-page-text', async (event, { selectionOnly } = {}) => {
    const tab = getActiveTab();
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) {
      return { ok: false, error: 'No page is open.' };
    }
    try {
      const text = await tab.view.webContents.executeJavaScript(`(() => {
        const selection = window.getSelection ? String(window.getSelection()) : '';
        if (${selectionOnly ? 'true' : 'false'}) return selection;
        return selection && selection.trim() ? selection : (document.body ? document.body.innerText : '');
      })()`, true);
      return { ok: true, text: String(text || '').slice(0, 5000) };
    } catch (err) {
      return { ok: false, error: 'Could not read the page text.' };
    }
  });

  ipcMain.on('open-external', (event, url) => {
    if (typeof url === 'string' && (/^https?:/i.test(url) || /^mailto:/i.test(url))) {
      shell.openExternal(url);
    }
  });

  // ---- QUERY TAB STATE ----
  ipcMain.handle('get-downloads', () => downloadPayload());
  ipcMain.on('download-action', (event, { id, action } = {}) => runDownloadAction(id, action));
  ipcMain.on('open-downloads-folder', () => shell.openPath(app.getPath('downloads')));
  ipcMain.on('download-bubble:close', () => hideDownloadBubble());
  ipcMain.on('download-bubble:ready', () => pushToDownloadBubble(downloadPayload()));

  ipcMain.handle('get-tabs', () => {
    return tabs.map((t) => ({
      id: t.id,
      title: t.title,
      url: t.currentUrl,
      isAeroPage: t.isAeroPage,
      pinned: !!t.pinned,
      muted: !!t.muted,
      unresponsive: !!t.unresponsive,
      group: t.group || null,
      groupColor: t.groupColor || null,
    }));
  });

  ipcMain.handle('get-tab-state', () => tabStatePayload());

  // ---- PREFS ----
  ipcMain.handle('prefs:get', () => prefsMod.get());
  ipcMain.handle('prefs:update', (event, { section, values } = {}) => {
    if (typeof section !== 'string' || !values || typeof values !== 'object') return prefsMod.get();
    prefsMod.update(section, values);
    sendToChrome('prefs-changed', prefsMod.get());
    refreshAeroPages();
    return prefsMod.get();
  });

  // ---- SHIELD (replaced by uBlock Origin extension) ----
  const disabledShieldState = () => ({ enabled: false, strictness: 'full', pausedSites: [], blockedAllTime: 0, cosmeticFilters: false, ready: false });
  ipcMain.handle('shield:get-state', () => (shield ? shield.publicState() : disabledShieldState()));
  ipcMain.handle('shield:toggle', (event, { enabled } = {}) => {
    if (!shield) return disabledShieldState();
    shield.toggleEnabled(!!enabled);
    return shield.publicState();
  });
  ipcMain.handle('shield:set-strictness', async (event, { strictness } = {}) => {
    if (!shield) return disabledShieldState();
    if (['ads', 'standard', 'full'].includes(strictness)) {
      await shield.setStrictness(strictness);
    }
    return shield.publicState();
  });
  ipcMain.handle('shield:pause-site', (event, { hostname } = {}) => {
    if (!shield) return disabledShieldState();
    if (typeof hostname === 'string' && hostname) shield.pauseForSite(hostname);
    return shield.publicState();
  });
  ipcMain.handle('shield:resume-site', (event, { hostname } = {}) => {
    if (!shield) return disabledShieldState();
    if (typeof hostname === 'string' && hostname) shield.resumeForSite(hostname);
    return shield.publicState();
  });
  ipcMain.handle('shield:set-cosmetic', (event, { enabled } = {}) => {
    if (!shield) return disabledShieldState();
    prefsMod.update('shield', { cosmeticFilters: !!enabled });
    sendToChrome('shield-state-changed', shield.publicState());
    return shield.publicState();
  });
  ipcMain.handle('shield:reset-stats', () => {
    if (!shield) return disabledShieldState();
    prefsMod.update('shield', { stats: { blockedAllTime: 0, sinceDate: new Date().toISOString() } });
    sendToChrome('shield-state-changed', shield.publicState());
    return shield.publicState();
  });

  // ---- COSMETICS (from page preloads) ----
  ipcMain.handle('aero-blocker:cosmetics', (event, payload = {}) => {
    if (!shield) return { styles: '', scripts: [] };
    return shield.computeCosmetics(payload, {
      getBaseRules: payload.lifecycle === 'start' ? true : false,
      withDom: true,
    });
  });

  // ---- SEARCH SUGGESTIONS ----
  ipcMain.handle('aero-page:suggest', (event, { engine, query } = {}) => {
    const q = String(query || '').trim();
    if (!q || q.length > 200) return [];
    const eng = engine || prefsMod.get().general.searchEngine || 'google';
    return netProxy.getSuggestions(eng, q);
  });

  // ---- SEARCH HISTORY (searches only) ----
  ipcMain.handle('search-history:match', (event, { query, limit } = {}) => {
    return searchHistory.match(query, limit);
  });
  ipcMain.handle('search-history:remove', (event, { query } = {}) => {
    searchHistory.remove(query);
    return true;
  });
  ipcMain.handle('search-history:clear', () => {
    searchHistory.clear();
    return true;
  });
  ipcMain.handle('search-history:all', () => {
    return searchHistory.all();
  });

  // ---- MUSIC SEARCH (built-in pages only) ----
  ipcMain.handle('aero-page:music-search', (event, { term, limit } = {}) => {
    if (!isAeroSender(event)) return { tracks: [], provider: 'none', blocked: true };
    return netProxy.searchMusic(String(term || ''), Number(limit) || 10);
  });

  // ---- HISTORY PAGE BRIDGE (built-in pages only) ----
  ipcMain.handle('aero-page:history-list', (event) => {
    if (!isAeroSender(event)) return [];
    return visitHistory.all();
  });

  ipcMain.handle('aero-page:history-remove', (event, { id } = {}) => {
    if (!isAeroSender(event)) return false;
    visitHistory.remove(id);
    return true;
  });

  ipcMain.handle('aero-page:history-clear', (event) => {
    if (!isAeroSender(event)) return false;
    visitHistory.clear();
    return true;
  });

  // ---- BOOKMARKS MANAGER IMPORT / EXPORT ----
  ipcMain.handle('bookmarks:export', async (event, { data } = {}) => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export bookmarks',
      defaultPath: path.join(app.getPath('documents'), 'portalicious-bookmarks.json'),
      filters: [{ name: 'Bookmarks JSON', extensions: ['json'] }],
    });
    if (!result || result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(result.filePath, JSON.stringify(data == null ? [] : data, null, 2));
      return { ok: true, file: result.filePath };
    } catch (err) {
      return { ok: false, error: 'Could not save the file: ' + err.message };
    }
  });

  ipcMain.handle('bookmarks:import', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import bookmarks',
      properties: ['openFile'],
      filters: [{ name: 'Bookmarks JSON', extensions: ['json'] }],
    });
    if (!result || result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    try {
      const parsed = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf-8'));
      if (!Array.isArray(parsed)) return { ok: false, error: 'That file does not contain a bookmark list.' };
      return { ok: true, bookmarks: parsed, file: result.filePaths[0] };
    } catch (err) {
      return { ok: false, error: 'Could not read that bookmark file: ' + err.message };
    }
  });

  // ---- TASK MANAGER ----
  ipcMain.handle('task-manager:list', () => taskManagerPayload());

  // ---- READER MODE ----
  ipcMain.handle('reader:extract', async () => {
    const tab = getActiveTab();
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return { ok: false, error: 'No page is open.' };
    if (tab.isAeroPage) return { ok: false, error: 'Reader Mode works on web pages, not built-in pages.' };
    try {
      const result = await tab.view.webContents.executeJavaScript(reader.readerScript(), true);
      if (!result || !result.ok) return { ok: false, error: (result && result.error) || 'Could not read this page.' };
      return result;
    } catch {
      return { ok: false, error: 'Could not read this page.' };
    }
  });

  // ---- SESSION MANAGER ----
  ipcMain.handle('sessions:list', () => sessions.list());
  ipcMain.handle('sessions:save', (event, { name } = {}) => {
    const list = currentSessionTabs();
    if (!list.length) return { ok: false, error: 'There are no tabs to save.' };
    const activeIdx = Math.max(0, currentSessionTabs().findIndex((t) => {
      const active = getActiveTab();
      return active && t.url === active.currentUrl;
    }));
    const res = sessions.save(name, list, activeIdx);
    return { ...res, list: sessions.list() };
  });
  ipcMain.handle('sessions:restore', (event, { id } = {}) => {
    const entry = sessions.get(String(id || ''));
    if (!entry) return { ok: false, error: 'Session not found.' };
    const count = openSessionEntries(entry.tabs, entry.activeIndex || 0);
    return { ok: count > 0, count, name: entry.name };
  });
  ipcMain.handle('sessions:delete', (event, { id } = {}) => ({
    ok: sessions.remove(String(id || '')),
    list: sessions.list(),
  }));
  ipcMain.handle('sessions:restore-last', () => {
    const saved = loadSession();
    if (!saved) return { ok: false, error: 'No previous window session was found.' };
    const count = openSessionEntries(saved.tabs, saved.activeIndex || 0);
    return { ok: count > 0, count };
  });

  // ---- PRIVACY DASHBOARD ----
  ipcMain.handle('privacy:list', () => privacyListPayload());
  ipcMain.handle('privacy:set', (event, { origin, permission, value } = {}) => {
    const cleanOrigin = originFromUrl(origin);
    const cleanPermission = String(permission || '');
    if (!cleanOrigin || !['camera', 'microphone', 'location', 'notifications', 'cookies'].includes(cleanPermission)) {
      return { ok: false, error: 'Invalid site or permission.' };
    }
    const privacy = prefsMod.get().privacy || {};
    const permissions = JSON.parse(JSON.stringify(privacy.permissions || {}));
    const entry = permissions[cleanOrigin] || {};
    if (value === 'allow' || value === 'deny') entry[cleanPermission] = value;
    else delete entry[cleanPermission];
    if (Object.keys(entry).length) permissions[cleanOrigin] = entry;
    else delete permissions[cleanOrigin];
    recordPrivacySite(cleanOrigin);
    prefsMod.update('privacy', { sites: (prefsMod.get().privacy || {}).sites || [], permissions });
    return { ok: true };
  });
  ipcMain.handle('privacy:clear-cookies', async (event, { origin } = {}) => {
    const cleanOrigin = originFromUrl(origin);
    if (!cleanOrigin) return { ok: false, error: 'Invalid site.' };
    const removed = await clearCookiesForOrigin(cleanOrigin);
    return { ok: true, removed };
  });
  ipcMain.handle('privacy:clear-site', async (event, { origin } = {}) => {
    const cleanOrigin = originFromUrl(origin);
    if (!cleanOrigin) return { ok: false, error: 'Invalid site.' };
    const removed = await clearCookiesForOrigin(cleanOrigin);
    const privacy = prefsMod.get().privacy || {};
    const sites = (privacy.sites || []).filter((s) => s !== cleanOrigin);
    const permissions = { ...(privacy.permissions || {}) };
    delete permissions[cleanOrigin];
    prefsMod.update('privacy', { sites, permissions });
    return { ok: true, removed };
  });

  // ---- AUTOMATIC UPDATES ----
  ipcMain.handle('updates:status', () => {
    const cfg = prefsMod.get().updates || {};
    return {
      version: app.getVersion(),
      feedUrl: cfg.feedUrl || '',
      autoCheck: cfg.autoCheck !== false,
      lastCheck: cfg.lastCheck || 0,
      skippedVersion: cfg.skippedVersion || '',
      pending: pendingUpdate,
      downloaded: !!pendingUpdatePath && fs.existsSync(pendingUpdatePath),
      downloadedPath: pendingUpdatePath || '',
    };
  });
  ipcMain.handle('updates:set', (event, { feedUrl, autoCheck, skippedVersion } = {}) => {
    const values = {};
    if (typeof feedUrl === 'string') values.feedUrl = feedUrl.trim();
    if (typeof autoCheck === 'boolean') values.autoCheck = autoCheck;
    if (typeof skippedVersion === 'string') values.skippedVersion = skippedVersion;
    prefsMod.update('updates', values);
    return { ok: true, updates: prefsMod.get().updates };
  });
  ipcMain.handle('updates:check', (event, { manual } = {}) => runUpdateCheck(!!manual));
  ipcMain.handle('updates:download', async () => {
    if (!pendingUpdate) return { ok: false, error: 'No update is pending. Check for updates first.' };
    const dir = path.join(app.getPath('temp'), 'aerosurf-updates');
    const result = await updater.downloadUpdate(pendingUpdate, dir);
    if (result.ok) pendingUpdatePath = result.path;
    return result;
  });
  ipcMain.handle('updates:install', async () => {
    if (!pendingUpdatePath || !fs.existsSync(pendingUpdatePath)) {
      return { ok: false, error: 'Download and verify the update first.' };
    }
    if (process.platform === 'linux') {
      const prepared = linuxIntegration.prepareUpdateFile(pendingUpdatePath);
      if (!prepared.ok) return prepared;
      // An AppImage update is a new executable: start it directly. A .deb,
      // .rpm or archive opens in the desktop's normal installer/archive app.
      if (prepared.executable && /\.appimage$/i.test(pendingUpdatePath)) {
        try {
          const child = spawn(pendingUpdatePath, [], { detached: true, stdio: 'ignore' });
          child.unref();
          return { ok: true, path: pendingUpdatePath, launched: true };
        } catch (err) {
          return { ok: false, error: 'Could not start the update file: ' + String((err && err.message) || err) };
        }
      }
      const openErr = await shell.openPath(pendingUpdatePath);
      if (openErr) return { ok: false, error: openErr };
      return { ok: true, path: pendingUpdatePath };
    }
    shell.openPath(pendingUpdatePath);
    return { ok: true, path: pendingUpdatePath };
  });

  // ---- IN-BROWSER NAVIGATION FROM AERO PAGES (gated) ----
  ipcMain.handle('aero-page:install-extension', async (event, { extensionId } = {}) => {
    const id = String(extensionId || '').trim().toLowerCase();
    if (!/^[a-p]{32}$/.test(id)) return { ok: false, error: 'Invalid extension id.' };
    if (!extManager) return { ok: false, error: 'Extension manager not ready.' };
    const result = await extManager.installFromStore(id);
    if (result && result.ok) {
      sendToChrome('extensions-changed', {
        message: 'Installed from Chrome Web Store: ' + (result.name || id),
      });
    } else {
      sendToChrome('extensions-changed', {
        message: 'Extension install failed: ' + ((result && result.error) || 'unknown error'),
      });
    }
    return result;
  });

  ipcMain.on('aero-page:navigate', (event, { url } = {}) => {
    if (!isAeroSender(event) || typeof url !== 'string') return;
    if (!/^(https?|aero):/i.test(url)) return;
    noteSearchIfSearchUrl(url);
    const tab = getActiveTab();
    if (tab) navigateTab(tab, url);
  });

  ipcMain.on('aero-page:open-in-new-tab', (event, { url } = {}) => {
    if (!isAeroSender(event) || typeof url !== 'string') return;
    if (!/^(https?|aero):/i.test(url)) return;
    noteSearchIfSearchUrl(url);
    createTab(url, true);
  });

  // ---- EXTENSIONS ----
  ipcMain.handle('extensions:list', () => extManager.list());
  ipcMain.handle('extensions:load-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Load unpacked extension',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    return extManager.installFromFolder(result.filePaths[0]);
  });
  ipcMain.handle('extensions:install-crx', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Install extension from .crx',
      filters: [{ name: 'Chrome Extension (.crx)', extensions: ['crx'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    return extManager.installFromCrx(result.filePaths[0]);
  });
  ipcMain.handle('extensions:install-store', (event, { extensionId } = {}) => {
    const id = String(extensionId || '').trim();
    return extManager.installFromStore(id);
  });
  ipcMain.handle('extensions:remove', (event, { id } = {}) => extManager.remove(String(id)));
  ipcMain.handle('extensions:set-enabled', (event, { id, enabled } = {}) => extManager.setEnabled(String(id), !!enabled));
  ipcMain.handle('extensions:open-store', (event, { query } = {}) => {
    let url = 'https://chromewebstore.google.com/';
    if (query && typeof query === 'string' && query.trim()) {
      url = 'https://chromewebstore.google.com/search/' + encodeURIComponent(query.trim());
    }
    createTab(url, true);
    return { ok: true };
  });

  // Freeze-frame of the active tab, used to keep the page visible behind
  // popups that have to be drawn outside the tab's BrowserView.
  ipcMain.handle('page-snapshot', async () => {
    const tab = getActiveTab();
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return null;
    try {
      const image = await tab.view.webContents.capturePage();
      return image && !image.isEmpty() ? image.toDataURL() : null;
    } catch {
      return null;
    }
  });

  // ---- STARTUP SOUND ----
  ipcMain.handle('startup-sound:choose', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a startup sound',
      properties: ['openFile'],
      filters: [
        { name: 'Audio files', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'webm'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    const file = result && !result.canceled ? result.filePaths[0] : null;
    if (!file) return { ok: false, canceled: true };
    try {
      const dir = path.join(app.getPath('userData'), 'sounds');
      fs.mkdirSync(dir, { recursive: true });
      // Remove a previous custom sound with a different extension.
      for (const name of fs.readdirSync(dir)) {
        if (/^startup\./i.test(name)) {
          try { fs.unlinkSync(path.join(dir, name)); } catch {}
        }
      }
      const ext = (path.extname(file) || '.mp3').toLowerCase();
      const dest = path.join(dir, 'startup' + ext);
      fs.copyFileSync(file, dest);
      prefsMod.update('general', { startupSoundPath: dest, startupSound: true });
      return { ok: true, path: dest, file: path.basename(file) };
    } catch (err) {
      return { ok: false, error: 'Could not copy that file: ' + err.message };
    }
  });

  ipcMain.handle('startup-sound:reset', () => {
    const current = prefsMod.get().general.startupSoundPath;
    if (current) {
      try { fs.unlinkSync(current); } catch {}
    }
    prefsMod.update('general', { startupSoundPath: null });
    return { ok: true };
  });

  // ---- THEME STUDIO WALLPAPER ----
  ipcMain.handle('theme:choose-wallpaper', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a Theme Studio wallpaper',
      properties: ['openFile'],
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'svg'] },
      ],
    });
    const file = result && !result.canceled ? result.filePaths[0] : null;
    if (!file) return { ok: false, canceled: true };
    try {
      const stat = fs.statSync(file);
      if (stat.size > 20 * 1024 * 1024) return { ok: false, error: 'That image is over 20 MB — pick a smaller one.' };
      const dir = path.join(app.getPath('userData'), 'wallpapers');
      fs.mkdirSync(dir, { recursive: true });
      for (const name of fs.readdirSync(dir)) {
        if (/^theme-wallpaper\./i.test(name)) {
          try { fs.unlinkSync(path.join(dir, name)); } catch {}
        }
      }
      const ext = (path.extname(file) || '.png').toLowerCase();
      const dest = path.join(dir, 'theme-wallpaper' + ext);
      fs.copyFileSync(file, dest);
      return { ok: true, url: pathToFileURL(dest).toString(), file: path.basename(file) };
    } catch (err) {
      return { ok: false, error: 'Could not copy that image: ' + err.message };
    }
  });

  ipcMain.handle('theme:clear-wallpaper', () => {
    try {
      const dir = path.join(app.getPath('userData'), 'wallpapers');
      if (fs.existsSync(dir)) {
        for (const name of fs.readdirSync(dir)) {
          if (/^theme-wallpaper\./i.test(name)) {
            try { fs.unlinkSync(path.join(dir, name)); } catch {}
          }
        }
      }
    } catch {}
    return { ok: true };
  });

  // ---- QUICK LAUNCH ICONS ----
  ipcMain.on('bookmark:menu', (event, { index, hasIcon } = {}) => {
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0) return;
    const menu = Menu.buildFromTemplate([
      { label: 'Change icon…', click: () => sendToChrome('bookmark-action', { action: 'icon', index: idx }) },
      { label: 'Reset icon', enabled: !!hasIcon, click: () => sendToChrome('bookmark-action', { action: 'reset-icon', index: idx }) },
      { type: 'separator' },
      { label: 'Delete shortcut', click: () => sendToChrome('bookmark-action', { action: 'delete', index: idx }) },
    ]);
    menu.popup({ window: mainWindow });
  });

  ipcMain.handle('bookmark:pick-icon', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose an icon for this shortcut',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'svg'] }],
    });
    const file = result && !result.canceled ? result.filePaths[0] : null;
    if (!file) return { ok: false, canceled: true };
    try {
      const buf = fs.readFileSync(file);
      if (buf.length > 4 * 1024 * 1024) return { ok: false, error: 'That image is over 4 MB — pick a smaller one.' };
      const ext = path.extname(file).slice(1).toLowerCase();
      const mime = ext === 'svg' ? 'image/svg+xml'
        : ext === 'ico' ? 'image/x-icon'
          : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
            : 'image/' + ext;
      return { ok: true, dataUrl: 'data:' + mime + ';base64,' + buf.toString('base64'), file: path.basename(file) };
    } catch (err) {
      return { ok: false, error: 'Could not read that image: ' + err.message };
    }
  });

  // ---- SYSTEM ----
  ipcMain.handle('system:info', () => {
    const osInfo = platform.osRelease();
    return {
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      windows: osInfo.name,
      osName: osInfo.name,
      osRelease: osInfo,
      platform: process.platform,
      isLinux: process.platform === 'linux',
      ram: platform.totalRamGB(),
      gpu: gpuStatus(),
      liteMode: prefsMod.get().appearance.liteMode,
      disableGpu: prefsMod.get().disableGpu === true,
    };
  });
  ipcMain.on('system:relaunch', () => {
    app.relaunch();
    app.quit();
  });
}

/** Only built-in pages (files inside app/public) may drive browser navigation. */
function isAeroSender(event) {
  try {
    const frameUrl = event.senderFrame && event.senderFrame.url;
    if (!frameUrl) return false;
    if (frameUrl.startsWith('aero://')) return true;
    const normalized = frameUrl.replace(/^file:\/\/\//i, '').replace(/\\/g, '/').toLowerCase();
    return normalized.startsWith(PUBLIC_DIR_URL + '/');
  } catch {
    return false;
  }
}

// ---- BUILT-IN PAGE STATE (homepage widgets + dark mode) ----------------
// Injected into aero:// pages so their badges/widgets follow Settings without
// the page needing its own copy of the preferences.
const AERO_PAGE_STYLE_ID = 'aero-page-state-style';
const AERO_PAGE_CSS = [
  'html.aero-hide-profile .profile-widget{display:none!important}',
  'html.aero-hide-weather .weather-widget{display:none!important}',
  'html.aero-hide-music .media-player{display:none!important}',
  'html.aero-hide-quicklaunch .quick-launch-header,html.aero-hide-quicklaunch #quick-launch-grid{display:none!important}',
  'html.aero-hide-profile.aero-hide-weather.aero-hide-music .sidebar{display:none!important}',
  // Dark mode dims whatever wallpaper is chosen instead of replacing it, so the
  // homepage wallpaper picker keeps working in Midnight.
  'html[data-aero-dark] body{background-color:#050b14}',
  'html[data-aero-dark] body::after{content:"";position:fixed;inset:0;pointer-events:none;z-index:1;background:linear-gradient(180deg,rgba(4,10,18,.30) 0%,rgba(3,8,15,.48) 100%)}',
  'html[data-aero-dark] .aero-window{background:linear-gradient(135deg,rgba(28,46,68,.55),rgba(10,20,34,.66))!important;border-color:rgba(130,175,225,.3)!important;backdrop-filter:blur(var(--aero-blur,8px)) saturate(135%)!important;-webkit-backdrop-filter:blur(var(--aero-blur,8px)) saturate(135%)!important}',
  'html[data-aero-dark] .title-bar{background:linear-gradient(180deg,rgba(120,160,210,.16),rgba(255,255,255,.02))!important}',
  'html[data-aero-dark] .window-body{background:rgba(8,18,30,.34)!important;border-color:rgba(120,170,220,.22)!important}',
  'html[data-aero-dark] .navbar{background:linear-gradient(180deg,rgba(40,60,86,.55),rgba(16,28,44,.5))!important;border-color:rgba(120,170,220,.22)!important}',
  'html[data-aero-dark] .nav-btn{color:#cfe2f7!important;background:linear-gradient(180deg,rgba(60,86,120,.55),rgba(24,38,56,.6))!important;border-color:rgba(120,170,220,.28)!important}',
  'html[data-aero-dark] .widget,html[data-aero-dark] .media-player{background:linear-gradient(180deg,rgba(36,54,78,.42),rgba(14,26,42,.55))!important;border-color:rgba(130,175,225,.25)!important;box-shadow:0 6px 18px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.08)!important;backdrop-filter:blur(calc(var(--aero-blur,8px) * .75)) saturate(130%)!important;-webkit-backdrop-filter:blur(calc(var(--aero-blur,8px) * .75)) saturate(130%)!important}',
  'html[data-aero-dark] .search-container{background:linear-gradient(180deg,rgba(36,54,78,.42),rgba(14,26,42,.55))!important;border-color:rgba(130,175,225,.28)!important;backdrop-filter:blur(calc(var(--aero-blur,8px) * .75)) saturate(130%)!important;-webkit-backdrop-filter:blur(calc(var(--aero-blur,8px) * .75)) saturate(130%)!important}',
  'html[data-aero-dark] .search-input{color:#e6f1fd!important;text-shadow:none!important}',
  'html[data-aero-dark] .search-input::placeholder{color:rgba(205,228,250,.6)!important}',
  'html[data-aero-dark] .quick-launch-title,html[data-aero-dark] .quick-launch-header h4{color:#e6f1fd!important;text-shadow:0 1px 3px rgba(0,0,0,.6)!important}',
  'html[data-aero-dark] .quick-link{background:linear-gradient(180deg,rgba(36,54,78,.55),rgba(14,26,42,.65))!important;border-color:rgba(130,175,225,.22)!important}',
  'html[data-aero-dark] .quick-link span{color:#dbeaf9!important}',
  'html[data-aero-dark] .profile-widget h4,html[data-aero-dark] #display-username{color:#e6f1fd!important;text-shadow:0 1px 3px rgba(0,0,0,.6)!important}',
  'html[data-aero-dark] .profile-widget p,html[data-aero-dark] #display-status-text,html[data-aero-dark] #display-bio{color:#c3d8ee!important;text-shadow:none!important}',
  'html[data-aero-dark] .weather-widget h2,html[data-aero-dark] .weather-widget p{color:#e6f1fd!important}',
  'html[data-aero-dark] .hero-banner::after{background:linear-gradient(180deg,rgba(10,20,34,.35),rgba(10,20,34,.05))!important}',
  // Theme Studio: tint AeroSpace glass, accent highlights and optional wallpaper.
  'html[data-aero-studio] .aero-window{background:linear-gradient(135deg,rgba(255,255,255,.22) 0%,var(--aero-studio-glass-soft) 45%,rgba(0,70,130,.08) 72%,rgba(255,255,255,.18) 100%)!important;border-color:rgba(var(--aero-studio-accent-rgb),.38)!important;border-radius:var(--aero-studio-radius,12px)!important}',
  'html[data-aero-studio] .widget,html[data-aero-studio] .media-player,html[data-aero-studio] .search-container{box-shadow:0 4px 14px rgba(var(--aero-studio-accent-rgb),.16),inset 0 1px 0 rgba(255,255,255,.72)!important;border-color:rgba(var(--aero-studio-accent-rgb),.28)!important}',
  'html[data-aero-studio] .quick-link:hover,html[data-aero-studio] .quick-link:focus-visible{border-color:rgba(var(--aero-studio-accent-rgb),.65)!important;box-shadow:0 6px 16px rgba(var(--aero-studio-accent-rgb),.28)!important}',
  'html[data-aero-studio] .nav-btn:hover{border-color:rgba(var(--aero-studio-accent-rgb),.55)!important;box-shadow:0 0 8px rgba(var(--aero-studio-accent-rgb),.32)!important}',
  'html[data-aero-studio-wall] body{background-image:var(--aero-studio-wallpaper)!important}',
].join('\n');

const AERO_PAGE_WALLPAPERS = ['aero-sky.svg', 'bliss-meadow.svg', 'coral-reef.svg', 'eco-dew.svg', 'tropical-lagoon.svg'];

function aeroStudioPageState() {
  const ap = prefsMod.get().appearance || {};
  const st = (ap.studio && typeof ap.studio === 'object') ? ap.studio : {};
  const cleanHex = (v, fb) => { const s = String(v || '').trim(); return /^#[0-9a-f]{6}$/i.test(s) ? s : fb; };
  const rgb = (hex) => ({ r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) });
  const glass = cleanHex(st.glass, '#bfe6ff');
  const accent = cleanHex(st.accent, '#1a96e8');
  const opacity = Math.max(0.2, Math.min(1, Number(st.opacity) || 0.85));
  const blur = Math.max(0, Math.min(40, Number(st.blur) || 0));
  const radius = Math.max(0, Math.min(28, Number(st.radius) || 0));
  const g = rgb(glass);
  const a = rgb(accent);
  const rgba = (c, alpha) => 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + alpha.toFixed(2) + ')';
  let wallpaper = '';
  if (st.wallpaper === 'custom' && typeof st.customWallpaper === 'string' && /^file:\/\//i.test(st.customWallpaper)) {
    wallpaper = st.customWallpaper.replace(/"/g, '%22');
  } else if (AERO_PAGE_WALLPAPERS.includes(st.wallpaper)) {
    wallpaper = 'wallpapers/' + st.wallpaper;
  }
  return {
    glass: rgba(g, opacity * 0.55),
    glassSoft: rgba(g, opacity * 0.32),
    accent: accent,
    accentRgb: a.r + ', ' + a.g + ', ' + a.b,
    blur: blur + 'px',
    radius: radius + 'px',
    homeTint: st.homeTint !== false,
    wallpaper: st.applyHomeWallpaper && wallpaper ? 'url("' + wallpaper + '")' : '',
  };
}

function aeroPageStateScript() {
  const ap = prefsMod.get().appearance;
  const hidden = [];
  if (ap.homeProfile === false) hidden.push('profile');
  if (ap.homeWeather === false) hidden.push('weather');
  if (ap.homeMusic === false) hidden.push('music');
  if (ap.homeQuickLaunch === false) hidden.push('quicklaunch');
  const dark = ap.theme === 'midnight';
  const studio = aeroStudioPageState();
  return `(() => {
    const root = document.documentElement;
    const all = ['profile','weather','music','quicklaunch'];
    const hidden = ${JSON.stringify(hidden)};
    all.forEach((n) => root.classList.toggle('aero-hide-' + n, hidden.includes(n)));
    if (hidden.includes('music')) { const a = document.getElementById('aero-audio'); if (a && !a.paused) a.pause(); }
    let style = document.getElementById(${JSON.stringify(AERO_PAGE_STYLE_ID)});
    if (!style) {
      style = document.createElement('style');
      style.id = ${JSON.stringify(AERO_PAGE_STYLE_ID)};
      style.textContent = ${JSON.stringify(AERO_PAGE_CSS)};
      document.head.appendChild(style);
    }
    root.style.setProperty('--aero-studio-glass', ${JSON.stringify(studio.glass)});
    root.style.setProperty('--aero-studio-glass-soft', ${JSON.stringify(studio.glassSoft)});
    root.style.setProperty('--aero-studio-accent', ${JSON.stringify(studio.accent)});
    root.style.setProperty('--aero-studio-accent-rgb', ${JSON.stringify(studio.accentRgb)});
    root.style.setProperty('--aero-studio-blur', ${JSON.stringify(studio.blur)});
    root.style.setProperty('--aero-studio-radius', ${JSON.stringify(studio.radius)});
    if (${studio.homeTint ? 'true' : 'false'}) root.setAttribute('data-aero-studio', '1');
    else root.removeAttribute('data-aero-studio');
    if (${studio.wallpaper ? 'true' : 'false'}) {
      root.setAttribute('data-aero-studio-wall', '1');
      root.style.setProperty('--aero-studio-wallpaper', ${JSON.stringify(studio.wallpaper)});
    } else {
      root.removeAttribute('data-aero-studio-wall');
      root.style.removeProperty('--aero-studio-wallpaper');
    }
    if (${dark ? 'true' : 'false'}) root.setAttribute('data-aero-dark', '1');
    else root.removeAttribute('data-aero-dark');
  })();`;
}

function applyAeroPageState(tab) {
  if (!tab || !tab.isAeroPage || !tab.view) return;
  const wc = tab.view.webContents;
  if (wc.isDestroyed()) return;
  wc.executeJavaScript(aeroPageStateScript()).catch(() => {});
}

function refreshAeroPages() {
  tabs.forEach(applyAeroPageState);
}

function tabStatePayload() {
  return {
    tabs: tabs.map((t) => ({
      id: t.id,
      title: t.title,
      url: t.currentUrl,
      isAeroPage: t.isAeroPage,
      pinned: !!t.pinned,
      muted: !!t.muted,
      unresponsive: !!t.unresponsive,
      group: t.group || null,
      groupColor: t.groupColor || null,
      canGoBack: t.view ? t.view.webContents.canGoBack() : false,
      canGoForward: t.view ? t.view.webContents.canGoForward() : false,
      shieldCount: shield && t.view ? shield.blockedCount(t.view.webContents.id) : 0,
    })),
    activeTabId,
    groups: (prefsMod.get().tabGroups && prefsMod.get().tabGroups.groups) || [],
    collapsedGroups: (prefsMod.get().tabGroups && prefsMod.get().tabGroups.collapsed) || [],
  };
}

function sendDownloads() {
  const items = downloadPayload();
  sendToChrome('downloads-updated', items);
  refreshDownloadBubble();
}

function getActiveTab() {
  return tabs.find((t) => t.id === activeTabId) || null;
}

// ---- ZOOM (remembered per site) ----
function zoomKeyForUrl(url) {
  const raw = String(url || '');
  if (raw.startsWith('aero://')) return 'aero:' + raw.slice(7).split(/[?#]/)[0];
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.hostname.toLowerCase();
  } catch {}
  return '';
}

function applyRememberedZoom(tab) {
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  const key = zoomKeyForUrl(tab.currentUrl);
  const factor = key ? (siteZoom.get(key) || 1) : 1;
  try { tab.view.webContents.setZoomFactor(factor); } catch {}
}

function zoomActiveTab(action) {
  const tab = getActiveTab();
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return { ok: false };
  const wc = tab.view.webContents;
  let current = 1;
  try { current = wc.getZoomFactor(); } catch {}
  let idx = 0;
  let best = Infinity;
  ZOOM_LEVELS.forEach((z, i) => {
    const d = Math.abs(z - current);
    if (d < best) { best = d; idx = i; }
  });
  let nextIdx = idx;
  if (action === 'in') nextIdx = Math.min(ZOOM_LEVELS.length - 1, idx + 1);
  else if (action === 'out') nextIdx = Math.max(0, idx - 1);
  else nextIdx = ZOOM_LEVELS.indexOf(1);
  const factor = ZOOM_LEVELS[nextIdx];
  const key = zoomKeyForUrl(tab.currentUrl);
  if (key) {
    if (factor === 1) siteZoom.delete(key);
    else siteZoom.set(key, factor);
  }
  try { wc.setZoomFactor(factor); } catch {}
  const percent = Math.round(factor * 100);
  sendToChrome('zoom-changed', { factor, percent });
  return { ok: true, factor, percent, remembered: !!key };
}

// ---- REOPEN CLOSED TAB ----
function reopenClosedTab() {
  const entry = closedTabStack.pop();
  if (!entry) return { ok: false };
  const tab = createTab(entry.url, true);
  if (tab && entry.group) {
    tab.group = entry.group;
    tab.groupColor = entry.groupColor || groupColorFor(entry.group);
    sendTabUpdate();
  }
  return { ok: true, url: entry.url };
}

function ensureTabGroup(name, color) {
  const tg = prefsMod.get().tabGroups || {};
  const groups = Array.isArray(tg.groups) ? tg.groups.slice() : [];
  let found = groups.find((g) => g && g.name === name);
  if (!found) {
    found = { name, color: /^#[0-9a-f]{3,8}$/i.test(String(color || '')) ? color : '#3b82f6' };
    groups.push(found);
    prefsMod.update('tabGroups', { groups });
  }
  return found;
}

function groupColorFor(name) {
  const groups = ((prefsMod.get().tabGroups || {}).groups) || [];
  const found = groups.find((g) => g && g.name === name);
  return (found && found.color) || '#3b82f6';
}

function createTab(url, activate) {
  const id = nextTabId++;

  const view = new BrowserView({
    webPreferences: {
      preload: path.join(__dirname, 'page-preload.bundle.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: true,
      spellcheck: false,
    },
  });

  const tab = {
    id,
    view,
    title: 'New Tab',
    currentUrl: url,
    isAeroPage: String(url || '').startsWith('aero://'),
    pinned: false,
    muted: false,
    unresponsive: false,
    group: null,
    groupColor: null,
  };

  // Lust guard: catch links and redirects before the adult page opens.
  view.webContents.on('will-navigate', (event, targetUrl) => {
    if (lustGuardActive() && lustGuard.isAdultUrl(targetUrl)) {
      event.preventDefault();
      loadLustGuard(tab);
    }
  });
  view.webContents.on('will-redirect', (event, targetUrl) => {
    if (lustGuardActive() && lustGuard.isAdultUrl(targetUrl)) {
      event.preventDefault();
      loadLustGuard(tab);
    }
  });

  // Keyboard shortcuts that must work while the web page itself has focus.
  view.webContents.on('before-input-event', (event, input) => {
    if (!input || input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    if (!ctrl || input.alt) return;
    const key = String(input.key || '').toLowerCase();
    if (key === 'f' && !input.shift) {
      event.preventDefault();
      sendToChrome('chrome-shortcut', { action: 'find' });
    } else if (input.shift && key === 't') {
      event.preventDefault();
      reopenClosedTab();
    } else if (key === '=' || key === '+' || key === 'add') {
      event.preventDefault();
      zoomActiveTab('in');
    } else if (key === '-' || key === '_' || key === 'subtract') {
      event.preventDefault();
      zoomActiveTab('out');
    } else if (key === '0' || key === 'numpad0') {
      event.preventDefault();
      zoomActiveTab('reset');
    }
  });

  // Find on page results come from the active tab only.
  view.webContents.on('found-in-page', (event, result) => {
    if (tab.id !== activeTabId) return;
    sendToChrome('find-result', {
      activeMatchOrdinal: (result && result.activeMatchOrdinal) || 0,
      matches: (result && result.matches) || 0,
      finalUpdate: !!(result && result.finalUpdate),
    });
  });

  // Mark tabs that stop answering so the Task Manager can show them.
  view.webContents.on('unresponsive', () => {
    tab.unresponsive = true;
    sendTabUpdate();
  });
  view.webContents.on('responsive', () => {
    tab.unresponsive = false;
    sendTabUpdate();
  });

  // Listen for page title changes
  view.webContents.on('page-title-updated', (e, title) => {
    tab.title = title;
    if (/^https?:/i.test(tab.currentUrl || '')) visitHistory.updateTitle(tab.currentUrl, title);
    sendTabUpdate();
  });

  // Listen for navigation
  view.webContents.on('did-navigate', (e, navUrl) => {
    if (lustGuardActive() && lustGuard.isAdultUrl(navUrl)) {
      loadLustGuard(tab);
      return;
    }
    const normalizedNav = navUrl.replace(/^file:\/\/\//i, '').replace(/\\/g, '/').toLowerCase();
    if (navUrl.startsWith('file:///') && normalizedNav.startsWith(PUBLIC_DIR_URL + '/')) {
      const fileName = normalizedNav.slice(PUBLIC_DIR_URL.length + 1).replace(/\.html$/i, '');
      tab.currentUrl = `aero://${fileName}`;
      tab.isAeroPage = true;
    } else {
      tab.currentUrl = navUrl;
      tab.isAeroPage = navUrl.startsWith('aero://');
      if (/^https?:/i.test(navUrl)) {
        visitHistory.add(navUrl, tab.title && tab.title !== 'New Tab' ? tab.title : '');
      }
    }
    applyRememberedZoom(tab);
    // Shield: run hostname-derived scriptlets in the page's main world.
    injectShieldScriptlets(tab);
    sendTabUpdate();
  });

  // Freeze the built-in pages' decoration once they sit idle (see
  // AERO_IDLE_SCRIPT above); regular websites are left completely alone.
  view.webContents.on('dom-ready', () => {
    if (tab.isAeroPage) applyAeroPageState(tab);
  });

  view.webContents.on('did-finish-load', () => {
    if (view.webContents.isDestroyed()) return;
    applyRememberedZoom(tab);
    if (tab.isAeroPage) {
      applyAeroPageState(tab);
      view.webContents.executeJavaScript(AERO_IDLE_SCRIPT).catch(() => {});
      return;
    }
    if (!STORE_BRIDGE_SCRIPT) return;
    let host = '';
    try { host = new URL(tab.currentUrl || '').hostname; } catch {}
    if (isStoreHost(host)) {
      view.webContents.executeJavaScript(STORE_BRIDGE_SCRIPT).catch(() => {});
    }
  });

  view.webContents.on('did-navigate-in-page', (e, navUrl) => {
    tab.currentUrl = navUrl;
    if (/^https?:/i.test(navUrl)) visitHistory.add(navUrl, '');
    sendTabUpdate();
  });

  // Loading indicators
  view.webContents.on('did-start-loading', () => {
    sendToChrome('tab-loading', { id: tab.id, loading: true });
  });

  view.webContents.on('did-stop-loading', () => {
    sendToChrome('tab-loading', { id: tab.id, loading: false });
  });

  // Open links with target=_blank in a new tab
  view.webContents.setWindowOpenHandler(({ url: newUrl }) => {
    createTab(newUrl, true);
    return { action: 'deny' };
  });

  tabs.push(tab);

  if (activate) {
    switchTab(id);
  }

  navigateTab(tab, url);
  sendTabUpdate();
  return tab;
}

/** uBO scriptlets for a main-frame navigation (main-world execution). */
function injectShieldScriptlets(tab) {
  if (!shield || !tab.view || !prefsMod.get().shield.enabled) return;
  const url = tab.view.webContents.getURL();
  if (!/^https?:/i.test(url)) return;
  try {
    const base = shield.baseCosmeticsForFrame(url);
    if (base.scripts && base.scripts.length) {
      for (const script of base.scripts) {
        tab.view.webContents.executeJavaScript(script).catch(() => {});
      }
    }
  } catch {}
}

// Search templates must match the ones the chrome UI offers.
const SEARCH_TEMPLATES = {
  google: 'https://www.google.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  bing: 'https://www.bing.com/search?q=',
  wikipedia: 'https://en.wikipedia.org/w/index.php?search=',
};

function searchUrlFor(query) {
  let engine = 'google';
  try {
    engine = prefsMod.get().general.searchEngine || 'google';
  } catch {}
  const template = SEARCH_TEMPLATES[engine] || SEARCH_TEMPLATES.google;
  return template + encodeURIComponent(query);
}

/**
 * If `url` is a search-engine result page (the kind our search boxes build),
 * returns the query that was searched for; otherwise null. Typed URLs and
 * normal page visits never match, which is what keeps URLs out of the
 * search history.
 */
function extractSearchQuery(url) {
  const raw = String(url || '');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const params = parsed.searchParams;
  const query = params.get('q') || params.get('search') || params.get('text');
  if (!query || !query.trim()) return null;

  const isSearchHost =
    host === 'google.com' || host.endsWith('.google.com') && (
      parsed.pathname === '/search' ||
      parsed.pathname.startsWith('/search') ||
      parsed.pathname === '/' || parsed.pathname === '/complete/search'
    ) ||
    host === 'duckduckgo.com' ||
    host === 'bing.com' ||
    host === 'wikipedia.org' || host.endsWith('.wikipedia.org');

  if (!isSearchHost) return null;
  // Wikipedia uses ?search= on /w/index.php only.
  if (host.endsWith('wikipedia.org') && parsed.pathname !== '/w/index.php') return null;
  // Google homepage ?q= is not a search *submission* from us unless /search.
  if (host === 'google.com' && parsed.pathname !== '/search') return null;

  return query.trim().slice(0, 200);
}

/** Records a search submission if the target URL is a search page. */
function noteSearchIfSearchUrl(url) {
  try {
    const q = extractSearchQuery(url);
    if (q) searchHistory.add(q);
  } catch {}
}

/**
 * Turns whatever the user typed in the omnibox into a URL to load:
 * built-in pages, explicit schemes, bare hosts, then search.
 */
function normalizeAddressInput(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return 'aero://home';

  // Built-in pages: aero:home, aero://home, aero:///home
  if (/^aero:/i.test(raw)) {
    const page = raw.replace(/^aero:(\/\/)?/i, '').replace(/^\/+/, '').trim();
    return 'aero://' + (page || 'home');
  }

  // Already a real URL.
  if (/^(https?|file|about|data|blob|ftp|view-source|chrome|chrome-extension|devtools|javascript):/i.test(raw)) {
    return raw;
  }

  // Host with a port (localhost:3000, 127.0.0.1:8080/app) or a bare IP.
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/|#|\?|$)/i.test(raw)) {
    return 'http://' + raw;
  }
  if (/^[a-z0-9.-]+:\d+(\/|#|\?|$)/i.test(raw) && !/\s/.test(raw)) {
    return 'http://' + raw;
  }

  // Looks like a hostname: has a dot, no spaces, no scheme.
  if (!/\s/.test(raw) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|#|\?|:|$)/i.test(raw)) {
    return 'https://' + raw;
  }
  // www.something (no dot after www handled above) — treat as host.
  if (!/\s/.test(raw) && /^www\./i.test(raw)) {
    return 'https://' + raw;
  }

  return searchUrlFor(raw);
}

// The lust guard is always on. There is no switch to turn it off.
function lustGuardActive() {
  return true;
}

function loadLustGuard(tab) {
  if (!tab || !tab.view) return;
  tab.isAeroPage = true;
  tab.currentUrl = 'aero://lust-guard';
  tab.view.webContents.loadFile(path.join(PUBLIC_DIR, 'lust-guard.html'));
  sendTabUpdate();
}

function navigateTab(tab, rawUrl) {
  let url = normalizeAddressInput(rawUrl);

  if (lustGuardActive() && lustGuard.isAdultUrl(url)) {
    loadLustGuard(tab);
    return;
  }

  tab.currentUrl = url;

  if (url.startsWith('aero://')) {
    tab.isAeroPage = true;
    const page = url.replace('aero://', '');
    const filePath = path.join(PUBLIC_DIR, `${page || 'home'}.html`);

    if (fs.existsSync(filePath)) {
      tab.view.webContents.loadFile(filePath);
    } else {
      tab.view.webContents.loadFile(path.join(PUBLIC_DIR, 'home.html'));
    }
  } else {
    tab.isAeroPage = false;
    tab.currentUrl = url;
    tab.view.webContents.loadURL(url);
  }

  sendTabUpdate();
}

function switchTab(id) {
  const tab = tabs.find((t) => t.id === id);
  if (!tab || !mainWindow) return;

  // Remove current active view
  const currentActive = getActiveTab();
  if (currentActive && currentActive.view) {
    mainWindow.removeBrowserView(currentActive.view);
  }

  activeTabId = id;
  if (!overlayOpen) {
    mainWindow.addBrowserView(tab.view);
    repositionActiveView();
  }
  sendTabUpdate();
}

function closeTab(id) {
  const idx = tabs.findIndex((t) => t.id === id);
  if (idx === -1) return;

  const tab = tabs[idx];

  // Remember the tab so Ctrl+Shift+T can reopen it.
  if (isRestorableUrl(tab.currentUrl)) {
    closedTabStack.push({ url: tab.currentUrl, title: tab.title || '', group: tab.group || null, groupColor: tab.groupColor || null });
    if (closedTabStack.length > CLOSED_TAB_LIMIT) closedTabStack.shift();
  }

  // Remove from window
  if (mainWindow && tab.view) {
    mainWindow.removeBrowserView(tab.view);
  }

  // Destroy the web contents (webContents.close() needs Electron >= 24)
  if (tab.view) {
    const wc = tab.view.webContents;
    if (typeof wc.close === 'function') {
      wc.close();
    } else if (typeof wc.destroy === 'function') {
      wc.destroy();
    }
  }

  tabs.splice(idx, 1);

  if (tabs.length === 0) {
    createTab(prefsMod.get().general.homepage || 'aero://home', true);
    return;
  }

  if (activeTabId === id) {
    const newIdx = Math.min(idx, tabs.length - 1);
    switchTab(tabs[newIdx].id);
  }

  sendTabUpdate();
}

function repositionActiveView() {
  const tab = getActiveTab();
  if (!tab || !tab.view || !mainWindow || overlayOpen) return;

  const bounds = mainWindow.getContentBounds();
  const width = (roverPanelOpen || translatePanelOpen)
    ? Math.max(1, bounds.width - ROVER_PANEL_WIDTH)
    : bounds.width;
  tab.view.setBounds({
    x: 0,
    y: CHROME_HEIGHT,
    width,
    height: Math.max(1, bounds.height - CHROME_HEIGHT),
  });
}

let tabUpdateTimer = null;
function sendTabUpdate() {
  scheduleSessionSave();
  // Coalesce bursts (title updates etc.) into one send per frame.
  if (tabUpdateTimer) return;
  tabUpdateTimer = setTimeout(() => {
    tabUpdateTimer = null;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('tabs-updated', tabStatePayload());
    }
  }, 16);
}

// ---- SESSION: reopen the last set of tabs --------------------------------
// A small JSON file next to the prefs records which pages were open, so a
// relaunch can restore them. Written lazily (700 ms after the last change) and
// again when the window closes.
const SESSION_TAB_LIMIT = 30;

function sessionFilePath() {
  return path.join(app.getPath('userData'), 'aerosurf-session.json');
}

function isRestorableUrl(url) {
  return typeof url === 'string' && (/^https?:/i.test(url) || url.startsWith('aero://'));
}

function sessionSnapshot() {
  const list = tabs.filter((t) => isRestorableUrl(t.currentUrl)).slice(0, SESSION_TAB_LIMIT);
  const activeIdx = list.findIndex((t) => t.id === activeTabId);
  return {
    savedAt: Date.now(),
    activeIndex: activeIdx >= 0 ? activeIdx : 0,
    tabs: list.map((t) => ({
      url: t.currentUrl,
      title: t.title,
      group: t.group || null,
      groupColor: t.groupColor || null,
    })),
  };
}

function saveSessionNow() {
  try {
    if (!tabs.length) return;
    const data = sessionSnapshot();
    if (!data.tabs.length) return;
    const file = sessionFilePath();
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn('[session] save failed:', err.message);
  }
}

function scheduleSessionSave() {
  if (sessionSaveTimer) return;
  sessionSaveTimer = setTimeout(() => {
    sessionSaveTimer = null;
    saveSessionNow();
  }, 700);
}

function loadSession() {
  try {
    const file = sessionFilePath();
    if (!fs.existsSync(file)) return null;
    const data = JSON.parse(fs.readFileSync(file, 'utf-8'));
    if (!data || !Array.isArray(data.tabs)) return null;
    const list = data.tabs
      .filter((t) => t && isRestorableUrl(t.url))
      .slice(0, SESSION_TAB_LIMIT);
    if (!list.length) return null;
    const idx = Math.min(Math.max(0, Number(data.activeIndex) || 0), list.length - 1);
    return { tabs: list, activeIndex: idx };
  } catch (err) {
    console.warn('[session] load failed:', err.message);
    return null;
  }
}

function restoreSessionTabs(session) {
  session.tabs.forEach((entry, i) => {
    const tab = createTab(entry.url, i === session.activeIndex);
    if (tab && entry.group) {
      tab.group = entry.group;
      tab.groupColor = entry.groupColor || groupColorFor(entry.group);
    }
  });
  if (!tabs.length) return false;
  if (!getActiveTab()) switchTab(tabs[0].id);
  sendTabUpdate();
  return true;
}




app.on('before-quit', () => {
  if (sessionSaveTimer) {
    clearTimeout(sessionSaveTimer);
    sessionSaveTimer = null;
  }
  saveSessionNow();
});

app.on('window-all-closed', () => {
  app.quit();
});
