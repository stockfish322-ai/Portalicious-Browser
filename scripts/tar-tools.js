'use strict';

// Helpers for building Linux packages on Windows: fix file modes and owner
// info inside tar headers (Windows file systems do not track Unix execute and
// setuid bits), then gzip the result. Used by build-linux-deb.js and
// build-linux-tar.js.

const fs = require('fs');
const zlib = require('zlib');

function normalizePath(p) {
  return String(p || '').replace(/^\.\//, '').replace(/\/+$/, '');
}

/** Rewrite modes, uid/gid and checksums in an uncompressed tar file in place. */
function fixTarModes(tarFile, overrides = {}) {
  const wanted = {};
  for (const key of Object.keys(overrides)) wanted[normalizePath(key)] = overrides[key];
  const fd = fs.openSync(tarFile, 'r+');
  try {
    const total = fs.fstatSync(fd).size;
    const header = Buffer.alloc(512);
    let offset = 0;
    while (offset + 512 <= total) {
      const read = fs.readSync(fd, header, 0, 512, offset);
      if (read < 512) break;
      let allZero = true;
      for (let i = 0; i < 512; i++) {
        if (header[i] !== 0) { allZero = false; break; }
      }
      if (allZero) break; // end-of-archive blocks
      const name = header.slice(0, 100).toString('utf8').replace(/\0.*$/, '');
      const prefix = header.slice(345, 500).toString('utf8').replace(/\0.*$/, '');
      const full = normalizePath((prefix ? prefix + '/' : '') + name);
      const type = String.fromCharCode(header[156]);
      const isDir = type === '5';
      const isFile = type === '0' || type === '7' || header[156] === 0;
      let mode = null;
      if (isDir) mode = 0o755;
      else if (isFile) mode = 0o644;
      if (Object.prototype.hasOwnProperty.call(wanted, full)) mode = wanted[full];
      if (mode !== null) {
        header.write(mode.toString(8).padStart(7, '0') + '\0', 100, 8, 'ascii');
      }
      // Own everything by root:root (uid 0, gid 0).
      header.write('0000000\0', 108, 8, 'ascii');
      header.write('0000000\0', 116, 8, 'ascii');
      header.fill(0, 265, 297);
      header.write('root', 265, 4, 'ascii');
      header.fill(0, 297, 329);
      header.write('root', 297, 4, 'ascii');
      // Recompute the header checksum.
      header.fill(0x20, 148, 156);
      let sum = 0;
      for (let i = 0; i < 512; i++) sum += header[i];
      header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
      fs.writeSync(fd, header, 0, 512, offset);
      const sizeStr = header.slice(124, 136).toString('ascii').replace(/\0/g, ' ').trim();
      const size = parseInt(sizeStr, 8) || 0;
      offset += 512 + Math.ceil(size / 512) * 512;
    }
  } finally {
    fs.closeSync(fd);
  }
}

/** Gzip a file with a streaming pipeline. */
function gzipFile(src, dest) {
  return new Promise((resolve, reject) => {
    const rs = fs.createReadStream(src);
    const gz = zlib.createGzip({ level: 9 });
    const ws = fs.createWriteStream(dest);
    const fail = (err) => { try { rs.destroy(); gz.destroy(); ws.destroy(); } catch {} reject(err); };
    rs.on('error', fail);
    gz.on('error', fail);
    ws.on('error', fail);
    ws.on('finish', resolve);
    rs.pipe(gz).pipe(ws);
  });
}

module.exports = { fixTarModes, gzipFile, normalizePath };
