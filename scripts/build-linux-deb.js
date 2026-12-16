'use strict';

// Build a Debian (.deb) package from release/linux-unpacked for Linux x64.
// This works on Windows too (electron-builder's own deb target needs fpm,
// which is Linux/macOS only). On Linux you can also use:
//   npx electron-builder --linux deb --x64
//
// Usage: node scripts/build-linux-deb.js

const fs = require('fs');
const os = require('os');
const path = require('path');
const tar = require('tar');
const { fixTarModes, gzipFile } = require('./tar-tools');
const linux = require('../app/main/linux-integration');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const UNPACKED = path.join(ROOT, 'release', 'linux-unpacked');
const OUT = path.join(ROOT, 'release', 'Portalicious-' + VERSION + '-linux-amd64.deb');
const INSTALL_DIR = 'opt/' + pkg.productName;

function fail(message) {
  console.error('build-linux-deb: ' + message);
  process.exit(1);
}

if (!fs.existsSync(path.join(UNPACKED, 'portalicious'))) {
  fail('release/linux-unpacked/portalicious was not found. Build the Linux app first: npx electron-builder --linux dir --x64');
}

function addArMember(name, data) {
  const mtime = Math.floor(Date.now() / 1000);
  const header = [
    (name + '/').padEnd(16, ' '),
    String(mtime).padStart(12, ' '),
    '0'.padStart(6, ' '),
    '0'.padStart(6, ' '),
    '100644'.padEnd(8, ' '),
    String(data.length).padStart(10, ' '),
    '`\n',
  ].join('');
  if (header.length !== 60) throw new Error('Bad ar header length');
  const pad = data.length % 2 === 1 ? Buffer.from('\n') : Buffer.alloc(0);
  return Buffer.concat([Buffer.from(header, 'ascii'), data, pad]);
}

function dirSizeBytes(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    const stat = fs.lstatSync(cur);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(cur)) stack.push(path.join(cur, name));
    } else if (stat.isFile()) {
      total += stat.size;
    }
  }
  return total;
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'portalicious-deb-'));
  const dataRoot = path.join(tempRoot, 'data');
  const controlRoot = path.join(tempRoot, 'control');
  try {
    console.log('Staging app files...');
    const optDir = path.join(dataRoot, INSTALL_DIR);
    fs.mkdirSync(path.dirname(optDir), { recursive: true });
    fs.cpSync(UNPACKED, optDir, { recursive: true });

    // /usr/bin launcher (a script instead of a symlink, so it also works when
    // this package is built on Windows).
    const binDir = path.join(dataRoot, 'usr', 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(binDir, 'portalicious'), '#!/bin/sh\nexec /' + INSTALL_DIR + '/portalicious "$@"\n', { mode: 0o755 });

    // Desktop entry and icon.
    const appsDir = path.join(dataRoot, 'usr', 'share', 'applications');
    fs.mkdirSync(appsDir, { recursive: true });
    const desktopEntry = linux.buildDesktopEntry({
      execPath: '/' + INSTALL_DIR + '/portalicious',
      name: pkg.productName,
      comment: pkg.build.linux.synopsis,
    });
    fs.writeFileSync(path.join(appsDir, linux.DESKTOP_FILE), desktopEntry, { mode: 0o644 });

    const iconDir = path.join(dataRoot, 'usr', 'share', 'icons', 'hicolor', '256x256', 'apps');
    fs.mkdirSync(iconDir, { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'app', 'public', 'icon.png'), path.join(iconDir, 'portalicious.png'));

    // Control scripts.
    fs.mkdirSync(controlRoot, { recursive: true });
    const postinst = [
      '#!/bin/sh',
      'set -e',
      'if command -v update-desktop-database >/dev/null 2>&1; then',
      '  update-desktop-database -q /usr/share/applications || true',
      'fi',
      'if command -v gtk-update-icon-cache >/dev/null 2>&1; then',
      '  gtk-update-icon-cache -q -t /usr/share/icons/hicolor || true',
      'fi',
      'if [ -d /etc/apt/sources.list.d ] && [ -w /etc/apt/sources.list.d ]; then',
      '  echo "Portalicious is installed. Open it from your app menu or run: portalicious"',
      'fi',
      'exit 0',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(controlRoot, 'postinst'), postinst, { mode: 0o755 });
    const prerm = [
      '#!/bin/sh',
      'set -e',
      'if command -v update-desktop-database >/dev/null 2>&1; then',
      '  update-desktop-database -q /usr/share/applications || true',
      'fi',
      'exit 0',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(controlRoot, 'prerm'), prerm, { mode: 0o755 });

    const installedKb = Math.ceil(dirSizeBytes(dataRoot) / 1024);
    const control = [
      'Package: portalicious',
      'Version: ' + VERSION,
      'Section: web',
      'Priority: optional',
      'Architecture: amd64',
      'Maintainer: ' + pkg.build.linux.maintainer,
      'Installed-Size: ' + installedKb,
      'Depends: libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils, libatspi2.0-0, libuuid1, libsecret-1-0, libgbm1, libasound2',
      'Homepage: ' + pkg.homepage,
      'Description: ' + pkg.build.linux.synopsis,
      ' ' + pkg.build.linux.description,
      '',
    ].join('\n');
    fs.writeFileSync(path.join(controlRoot, 'control'), control, { mode: 0o644 });

    console.log('Packing control archive...');
    const controlTar = path.join(tempRoot, 'control.tar');
    const controlTarGz = path.join(tempRoot, 'control.tar.gz');
    await tar.c({ cwd: controlRoot, file: controlTar }, ['control', 'postinst', 'prerm']);
    fixTarModes(controlTar, { control: 0o644, postinst: 0o755, prerm: 0o755 });
    await gzipFile(controlTar, controlTarGz);

    console.log('Packing data archive...');
    const dataTar = path.join(tempRoot, 'data.tar');
    const dataTarGzFile = path.join(tempRoot, 'data.tar.gz');
    await tar.c({ cwd: dataRoot, file: dataTar, portable: true }, ['opt', 'usr']);
    fixTarModes(dataTar, {
      [INSTALL_DIR + '/portalicious']: 0o755,
      [INSTALL_DIR + '/chrome_crashpad_handler']: 0o755,
      [INSTALL_DIR + '/chrome-sandbox']: 0o4755,
      'usr/bin/portalicious': 0o755,
    });
    await gzipFile(dataTar, dataTarGzFile);
    const dataTarGz = fs.readFileSync(dataTarGzFile);
    const debianBinary = Buffer.from('2.0\n', 'ascii');
    const out = Buffer.concat([
      Buffer.from('!<arch>\n', 'ascii'),
      addArMember('debian-binary', debianBinary),
      addArMember('control.tar.gz', fs.readFileSync(controlTarGz)),
      addArMember('data.tar.gz', dataTarGz),
    ]);
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, out);
    console.log('Built ' + path.relative(ROOT, OUT) + ' (' + (out.length / (1024 * 1024)).toFixed(1) + ' MB)');
  } finally {
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
