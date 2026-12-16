'use strict';

// Unit checks for the Linux implementation: distro detection, desktop entry
// generation, default-browser registration, command-line URL handling and
// update file preparation. Runs with plain Node (no Electron window needed):
//   node scripts/check-linux.js

const fs = require('fs');
const os = require('os');
const path = require('path');

const platform = require(path.join(__dirname, '..', 'app', 'main', 'platform.js'));
const linux = require(path.join(__dirname, '..', 'app', 'main', 'linux-integration.js'));

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  — ' + detail : ''));
}

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portalicious-linux-check-'));
  return dir;
}

try {
  // ---- Distro detection ----
  const ubuntuOsRelease = [
    'NAME="Ubuntu"',
    'VERSION="24.04.1 LTS (Noble Numbat)"',
    'ID=ubuntu',
    'ID_LIKE=debian',
    'PRETTY_NAME="Ubuntu 24.04.1 LTS"',
    'VERSION_ID="24.04"',
    '',
  ].join('\n');
  const parsed = platform.parseOsRelease(ubuntuOsRelease);
  const ubuntu = platform.linuxRelease((p) => {
    if (p === '/etc/os-release') return ubuntuOsRelease;
    throw new Error('missing');
  });
  record('Linux distro is read from /etc/os-release',
    parsed.ID === 'ubuntu' && ubuntu.name === 'Ubuntu 24.04.1 LTS' && ubuntu.id === 'ubuntu' &&
    ubuntu.version === '24.04' && ubuntu.family === 'linux' && ubuntu.legacy === false,
    JSON.stringify(ubuntu));

  const fallback = platform.linuxRelease((p) => {
    if (p === '/usr/lib/os-release') return 'NAME="Debian GNU/Linux"\nVERSION_ID="12"\n';
    throw new Error('missing');
  });
  record('Linux detection falls back to /usr/lib/os-release',
    fallback.name === 'Debian GNU/Linux' && fallback.version === '12', JSON.stringify(fallback));

  const unknown = platform.linuxRelease(() => { throw new Error('missing'); });
  record('Linux detection falls back to "Linux" when no os-release exists',
    unknown.name === 'Linux', JSON.stringify(unknown));

  const currentOs = platform.osRelease();
  record('Current OS label works on this platform',
    !!currentOs && typeof currentOs.name === 'string' && currentOs.name.length > 0,
    JSON.stringify(currentOs));

  // ---- Desktop entry ----
  const entry = linux.buildDesktopEntry({ execPath: '/opt/Portalicious/portalicious' });
  record('Desktop entry has the right browser fields',
    entry.includes('[Desktop Entry]') &&
    entry.includes('Type=Application') &&
    entry.includes('Name=Portalicious') &&
    entry.includes('Exec="/opt/Portalicious/portalicious" %U') &&
    entry.includes('Icon=portalicious') &&
    entry.includes('Categories=Network;WebBrowser;') &&
    entry.includes('MimeType=') &&
    entry.includes('x-scheme-handler/http;') &&
    entry.includes('x-scheme-handler/https;') &&
    entry.includes('text/html;') &&
    entry.includes('StartupWMClass=portalicious'),
    entry.split('\n').filter((l) => /^(Exec|Icon|Categories|MimeType)=/.test(l)).join(' | '));

  const spaced = linux.quoteDesktopExec('/home/me/My Apps/Portalicious "Aero" $100%');
  record('Desktop Exec quoting handles spaces, quotes, $ and %',
    spaced.includes('"/home/me/My Apps/Portalicious \\"Aero\\" \\$100%%"'),
    spaced);

  // ---- Command line URLs ----
  const argvUrls = linux.extractOpenUrls([
    '/opt/portalicious/portalicious',
    '--ozone-platform-hint=auto',
    'https://example.com/page?x=1',
    'http://localhost:3000/',
    'aero://home',
    'file:///home/me/test.html',
    '/home/me/My Notes/page.html',
    '--flag',
    'just-a-word',
    'https://example.com/page?x=1',
  ]);
  record('Command-line URLs are extracted and de-duplicated',
    argvUrls.length === 5 &&
    argvUrls[0] === 'https://example.com/page?x=1' &&
    argvUrls[1] === 'http://localhost:3000/' &&
    argvUrls[2] === 'aero://home' &&
    argvUrls[3] === 'file:///home/me/test.html' &&
    argvUrls[4] === 'file:///home/me/My%20Notes/page.html',
    JSON.stringify(argvUrls));

  // ---- Installing the desktop entry ----
  const tempHome = makeTempDir();
  const iconSource = path.join(__dirname, '..', 'app', 'public', 'icon.png');
  const commands = [];
  const fakeRun = (ok = true) => (cmd, args) => {
    commands.push({ cmd, args, ok });
    return { ok, status: ok ? 0 : 1, stdout: '', stderr: '', error: '' };
  };

  const installed = linux.installDesktopEntry({
    home: tempHome,
    execPath: '/opt/Portalicious/portalicious',
    iconSource,
    run: fakeRun(true),
  });
  const desktopPath = path.join(tempHome, '.local', 'share', 'applications', 'portalicious.desktop');
  const iconPath = path.join(tempHome, '.local', 'share', 'icons', 'hicolor', '256x256', 'apps', 'portalicious.png');
  record('Desktop entry and icon are installed in the user profile',
    installed.ok === true && fs.existsSync(desktopPath) && fs.existsSync(iconPath) &&
    fs.readFileSync(desktopPath, 'utf8').includes('Exec="/opt/Portalicious/portalicious" %U') &&
    fs.statSync(iconPath).size > 0 &&
    commands.some((c) => c.cmd === 'update-desktop-database'),
    JSON.stringify({ desktopFile: installed.desktopFile, iconFile: installed.iconFile }));

  // ---- Default browser registration ----
  const cmd2 = [];
  const defaultRes = linux.setAsDefaultBrowser({
    home: tempHome,
    execPath: '/opt/Portalicious/portalicious',
    iconSource,
    run: (cmd, args) => {
      cmd2.push({ cmd, args });
      return { ok: true, status: 0, stdout: '', stderr: '', error: '' };
    },
  });
  record('Default browser registration calls xdg-settings and xdg-mime',
    defaultRes.ok === true &&
    cmd2.some((c) => c.cmd === 'xdg-settings' && c.args[0] === 'set' && c.args[1] === 'default-web-browser' && c.args[2] === 'portalicious.desktop') &&
    cmd2.some((c) => c.cmd === 'xdg-mime' && c.args[0] === 'default' && c.args[1] === 'portalicious.desktop' && c.args[2] === 'x-scheme-handler/http') &&
    cmd2.some((c) => c.cmd === 'xdg-mime' && c.args[2] === 'x-scheme-handler/https') &&
    /default browser/i.test(defaultRes.message),
    JSON.stringify({ ok: defaultRes.ok, commands: cmd2.map((c) => c.cmd + ' ' + c.args.join(' ')) }));

  const defaultFail = linux.setAsDefaultBrowser({
    home: tempHome,
    execPath: '/opt/Portalicious/portalicious',
    iconSource,
    run: () => ({ ok: false, status: 1, stdout: '', stderr: 'no desktop', error: '' }),
  });
  record('Default browser failure gives a helpful message',
    defaultFail.ok === false && /Could not set Portalicious as the default browser/.test(defaultFail.message),
    defaultFail.message);

  // ---- Executable path resolution ----
  const appImagePath = linux.resolveExecPath({ getPath: () => '/tmp/.mount_abc/portalicious' }, { APPIMAGE: '/home/me/Portalicious.AppImage' });
  const installedPath = linux.resolveExecPath({ getPath: () => '/opt/Portalicious/portalicious' }, {});
  record('AppImage uses its stable AppImage path, installed builds use the exe path',
    appImagePath === '/home/me/Portalicious.AppImage' && installedPath === '/opt/Portalicious/portalicious',
    JSON.stringify({ appImagePath, installedPath }));

  // ---- Update file preparation ----
  const updateDir = path.join(tempHome, 'updates');
  fs.mkdirSync(updateDir, { recursive: true });
  const appImageFile = path.join(updateDir, 'Portalicious-3.10.0-update.AppImage');
  fs.writeFileSync(appImageFile, 'stub');
  const prepared = linux.prepareUpdateFile(appImageFile);
  const mode = fs.statSync(appImageFile).mode & 0o777;
  const missing = linux.prepareUpdateFile(path.join(updateDir, 'missing.AppImage'));
  record('Linux update preparation marks AppImage files executable',
    prepared.ok === true && prepared.executable === true && (process.platform === 'win32' || (mode & 0o111) !== 0) && missing.ok === false,
    JSON.stringify({ prepared, mode: mode.toString(8), missing }));

  try { fs.rmSync(tempHome, { recursive: true, force: true }); } catch {}

  // ---- Build configuration ----
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const linuxCfg = pkg.build && pkg.build.linux;
  record('Build config targets Linux AppImage and deb packages',
    !!linuxCfg && Array.isArray(linuxCfg.target) &&
    linuxCfg.target.includes('AppImage') && linuxCfg.target.includes('deb') &&
    linuxCfg.executableName === 'portalicious' &&
    linuxCfg.icon === 'app/public/icon.png' &&
    Array.isArray(linuxCfg.mimeTypes) && linuxCfg.mimeTypes.includes('x-scheme-handler/https') &&
    !!pkg.scripts['dist:linux'],
    JSON.stringify({ targets: linuxCfg && linuxCfg.target, executable: linuxCfg && linuxCfg.executableName }));

  // ---- Linux-friendly CSS fonts ----
  const styles = fs.readFileSync(path.join(__dirname, '..', 'app', 'public', 'styles.css'), 'utf8');
  const login = fs.readFileSync(path.join(__dirname, '..', 'app', 'public', 'login-screen.html'), 'utf8');
  record('UI font stacks include Linux system fonts',
    styles.includes('Noto Sans') && styles.includes('Ubuntu') && styles.includes('Cantarell') &&
    login.includes('Noto Sans') && login.includes('Ubuntu'),
    JSON.stringify({ styles: styles.includes('Noto Sans'), login: login.includes('Ubuntu') }));
} catch (err) {
  record('linux check script ran without errors', false, String((err && err.stack) || err));
}

const passed = results.filter((r) => r.ok).length;
console.log('\nCHECK RESULT: ' + passed + '/' + results.length + ' passed');
process.exit(passed === results.length ? 0 : 1);
