'use strict';

// Build a portable Linux x64 tar.gz from release/linux-unpacked.
// File modes are fixed for Unix (executable app binary, setuid chrome-sandbox),
// so the archive also works when it is cross-built on Windows.
//
// Usage: node scripts/build-linux-tar.js

const fs = require('fs');
const os = require('os');
const path = require('path');
const tar = require('tar');
const { fixTarModes, gzipFile } = require('./tar-tools');

const ROOT = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const UNPACKED = path.join(ROOT, 'release', 'linux-unpacked');
const FOLDER = 'Portalicious-' + VERSION + '-linux-x64';
const OUT = path.join(ROOT, 'release', FOLDER + '.tar.gz');

function fail(message) {
  console.error('build-linux-tar: ' + message);
  process.exit(1);
}

if (!fs.existsSync(path.join(UNPACKED, 'portalicious'))) {
  fail('release/linux-unpacked/portalicious was not found. Build the Linux app first: npx electron-builder --linux dir --x64');
}

async function main() {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'portalicious-tar-'));
  try {
    console.log('Staging app files...');
    const stage = path.join(tempRoot, FOLDER);
    fs.cpSync(UNPACKED, stage, { recursive: true });
    const plainTar = path.join(tempRoot, 'app.tar');
    console.log('Packing tar archive...');
    await tar.c({ cwd: tempRoot, file: plainTar, portable: true }, [FOLDER]);
    fixTarModes(plainTar, {
      [FOLDER + '/portalicious']: 0o755,
      [FOLDER + '/chrome_crashpad_handler']: 0o755,
      [FOLDER + '/chrome-sandbox']: 0o4755,
    });
    console.log('Compressing archive...');
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    await gzipFile(plainTar, OUT);
    console.log('Built ' + path.relative(ROOT, OUT) + ' (' + (fs.statSync(OUT).size / (1024 * 1024)).toFixed(1) + ' MB)');
  } finally {
    try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
