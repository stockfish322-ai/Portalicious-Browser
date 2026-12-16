'use strict';

// Linux desktop integration for Portalicious.
//
// Handles the parts a Linux desktop expects from a browser:
// - a freedesktop .desktop entry and icon in the user's application menu
// - registering as the default handler for http/https links and HTML pages
// - opening URLs passed on the command line or by a second launch
// - preparing downloaded update files (AppImage/deb/tar.gz) for install

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const APP_ID = 'portalicious';
const DESKTOP_FILE = APP_ID + '.desktop';
const ICON_NAME = APP_ID;
const MIME_TYPES = [
  'x-scheme-handler/http',
  'x-scheme-handler/https',
  'x-scheme-handler/about',
  'x-scheme-handler/unknown',
  'text/html',
  'text/xml',
  'application/xhtml+xml',
];

/** Quote one argument for a desktop entry Exec= line. */
function quoteDesktopExec(value) {
  let s = String(value == null ? '' : value);
  // Field codes start with %, so a literal % in the path must be doubled.
  s = s.replace(/%/g, '%%');
  s = s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/`/g, '\\`').replace(/\$/g, '\\$');
  return '"' + s + '"';
}

function buildDesktopEntry(options = {}) {
  const execPath = String(options.execPath || '');
  const iconName = options.iconName || ICON_NAME;
  const name = options.name || 'Portalicious';
  const comment = options.comment || 'Frutiger Aero web browser';
  const categories = options.categories || 'Network;WebBrowser;';
  const mime = (Array.isArray(options.mimeTypes) && options.mimeTypes.length ? options.mimeTypes : MIME_TYPES).join(';') + ';';
  return [
    '[Desktop Entry]',
    'Version=1.0',
    'Type=Application',
    'Name=' + name,
    'GenericName=Web Browser',
    'Comment=' + comment,
    'Exec=' + quoteDesktopExec(execPath) + ' %U',
    'Icon=' + iconName,
    'Terminal=false',
    'Categories=' + categories,
    'MimeType=' + mime,
    'StartupNotify=true',
    'StartupWMClass=portalicious',
    '',
  ].join('\n');
}

/**
 * Pull browser URLs out of a command line (argv). Supports web links,
 * aero:// pages, file:// links, and absolute paths to local HTML files.
 */
function extractOpenUrls(argv) {
  const out = [];
  const list = Array.isArray(argv) ? argv : [];
  list.forEach((arg) => {
    if (typeof arg !== 'string') return;
    const value = arg.trim();
    if (!value || value.startsWith('-')) return;
    if (/^(https?:|aero:)/i.test(value)) {
      out.push(value);
      return;
    }
    if (/^file:\/\//i.test(value)) {
      out.push(value);
      return;
    }
    if (/^\/[^\0]+\.(html?|xhtml)$/i.test(value)) {
      out.push('file://' + encodeURI(value));
    }
  });
  return Array.from(new Set(out));
}

/** Run a command and return a plain result instead of throwing. */
function runCommand(command, args, options = {}) {
  const runner = options.exec || spawnSync;
  try {
    const res = runner(command, args, {
      encoding: 'utf-8',
      timeout: options.timeoutMs || 15000,
      env: options.env || process.env,
    });
    return {
      ok: !res.error && res.status === 0,
      status: typeof res.status === 'number' ? res.status : -1,
      stdout: String(res.stdout || '').trim(),
      stderr: String(res.stderr || '').trim(),
      error: res.error ? String(res.error.message || res.error) : '',
    };
  } catch (err) {
    return { ok: false, status: -1, stdout: '', stderr: '', error: String((err && err.message) || err) };
  }
}

/** The stable path to give the desktop entry: AppImage path if mounted. */
function resolveExecPath(appObj, env = process.env) {
  if (env && env.APPIMAGE) return env.APPIMAGE;
  try {
    if (appObj && typeof appObj.getPath === 'function') {
      const exe = appObj.getPath('exe');
      if (exe) return exe;
    }
  } catch {}
  if (env && env.PORTALICIOUS_EXEC) return env.PORTALICIOUS_EXEC;
  return process.execPath;
}

/**
 * Write ~/.local/share/applications/portalicious.desktop and copy the app
 * icon into the user's hicolor icon theme. All paths are injectable for tests.
 */
function installDesktopEntry(options = {}) {
  const home = options.home || os.homedir();
  const execPath = options.execPath;
  if (!execPath) return { ok: false, error: 'No executable path for the desktop entry.' };
  const run = options.run || runCommand;
  const dataHome = options.dataHome || path.join(home, '.local', 'share');
  const appsDir = path.join(dataHome, 'applications');
  const iconDir = path.join(dataHome, 'icons', 'hicolor', '256x256', 'apps');
  try {
    fs.mkdirSync(appsDir, { recursive: true });
    const desktopFile = path.join(appsDir, DESKTOP_FILE);
    fs.writeFileSync(desktopFile, buildDesktopEntry({ ...(options.entry || {}), execPath }), { mode: 0o755 });
    fs.chmodSync(desktopFile, 0o755);
    let iconFile = '';
    if (options.iconSource && fs.existsSync(options.iconSource)) {
      fs.mkdirSync(iconDir, { recursive: true });
      iconFile = path.join(iconDir, ICON_NAME + '.png');
      fs.copyFileSync(options.iconSource, iconFile);
      fs.chmodSync(iconFile, 0o644);
    }
    const updated = run('update-desktop-database', [appsDir]);
    return {
      ok: true,
      desktopFile,
      iconFile,
      updatedDatabase: !!(updated && updated.ok),
    };
  } catch (err) {
    return { ok: false, error: 'Could not install the desktop entry: ' + String((err && err.message) || err) };
  }
}

/**
 * Make Portalicious the default handler for web links on Linux using the
 * freedesktop XDG tools that every desktop environment provides.
 */
function setAsDefaultBrowser(options = {}) {
  const install = installDesktopEntry(options);
  if (!install.ok) return install;
  const run = options.run || runCommand;
  const settings = run('xdg-settings', ['set', 'default-web-browser', DESKTOP_FILE]);
  const mimeResults = {};
  MIME_TYPES.forEach((mime) => {
    mimeResults[mime] = run('xdg-mime', ['default', DESKTOP_FILE, mime]);
  });
  const httpOk = !!(mimeResults['x-scheme-handler/http'] && mimeResults['x-scheme-handler/http'].ok);
  const httpsOk = !!(mimeResults['x-scheme-handler/https'] && mimeResults['x-scheme-handler/https'].ok);
  const ok = !!(settings && settings.ok) || (httpOk && httpsOk);
  return {
    ok,
    desktopFile: install.desktopFile,
    message: ok
      ? 'Portalicious is now the default browser on Linux.'
      : 'Could not set Portalicious as the default browser. It was added to your app list — choose Portalicious in your desktop settings.',
  };
}

/** Called once when the packaged Linux app starts, to create the app menu entry. */
function ensureLinuxIntegration(options = {}) {
  if (process.platform !== 'linux' && !options.force) {
    return { ok: false, skipped: true, reason: 'not-linux' };
  }
  const execPath = options.execPath || resolveExecPath(options.app, options.env || process.env);
  return installDesktopEntry({ ...options, execPath });
}

/** Mark downloaded Linux update files executable when needed. */
function prepareUpdateFile(filePath) {
  if (!filePath) return { ok: false, error: 'No update file was found.' };
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return { ok: false, error: 'The update path is not a file.' };
    const executable = /\.(appimage|sh)$/i.test(filePath);
    if (executable) fs.chmodSync(filePath, 0o755);
    return { ok: true, path: filePath, executable };
  } catch (err) {
    return { ok: false, error: 'Could not prepare the update file: ' + String((err && err.message) || err) };
  }
}

module.exports = {
  APP_ID,
  DESKTOP_FILE,
  ICON_NAME,
  MIME_TYPES,
  quoteDesktopExec,
  buildDesktopEntry,
  extractOpenUrls,
  runCommand,
  resolveExecPath,
  installDesktopEntry,
  setAsDefaultBrowser,
  ensureLinuxIntegration,
  prepareUpdateFile,
};
