'use strict';

// Automatic update checker and safe downloader for Portalicious.
// The feed is a small JSON document:
// { "version": "3.9.1", "notes": "...", "url": "https://.../Portalicious Setup.exe", "sha256": "..." }
// The downloaded file is always hashed before it can be opened.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');

function parseVersion(v) {
  return String(v || '').replace(/^v/i, '').split(/[.+-]/).map((n) => parseInt(n, 10) || 0);
}

function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

async function checkForUpdate(feedUrl, currentVersion, fetcher = fetch) {
  const url = String(feedUrl || '').trim();
  if (!url) return { ok: false, error: 'No update feed address is set.' };
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'The update feed must be an http or https address.' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetcher(url, {
      signal: ctrl.signal,
      headers: { 'accept': 'application/json', 'user-agent': 'Portalicious/' + currentVersion },
    });
    if (!res.ok) return { ok: false, error: 'Update feed returned ' + res.status + '.' };
    const data = await res.json();
    if (!data || typeof data.version !== 'string' || !data.version.trim()) {
      return { ok: false, error: 'The update feed is not valid.' };
    }
    const newer = compareVersions(data.version, currentVersion) > 0;
    return {
      ok: true,
      currentVersion,
      available: newer,
      version: data.version.trim(),
      notes: String(data.notes || data.releaseNotes || '').slice(0, 5000),
      url: typeof data.url === 'string' ? data.url.trim() : '',
      sha256: typeof data.sha256 === 'string' ? data.sha256.trim().toLowerCase() : '',
      publishedAt: data.publishedAt || null,
    };
  } catch (err) {
    return { ok: false, error: 'Could not check for updates: ' + (err && err.message ? err.message : 'network error') };
  } finally {
    clearTimeout(timer);
  }
}

function httpGet(url, redirects = 5) {
  return new Promise((resolve, reject) => {
    const mod = /^https:/i.test(url) ? https : http;
    const req = mod.get(url, { headers: { 'user-agent': 'Portalicious-Updater' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        httpGet(next, redirects - 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error('Download returned ' + res.statusCode));
        return;
      }
      resolve(res);
    });
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error('Download timed out')));
  });
}

async function downloadUpdate(info, destDir) {
  if (!info || !info.version) return { ok: false, error: 'Nothing to download. Check for updates first.' };
  if (!info.url || !/^https?:\/\//i.test(info.url)) return { ok: false, error: 'The update feed has no download link.' };
  if (!info.sha256 || !/^[a-f0-9]{64}$/i.test(info.sha256)) {
    return { ok: false, error: 'The update feed has no valid SHA-256 checksum, so the download cannot be verified.' };
  }
  try {
    fs.mkdirSync(destDir, { recursive: true });
    const urlPath = new URL(info.url).pathname;
    let ext = path.extname(urlPath) || '.bin';
    if (!/^\.[a-z0-9]{1,8}$/i.test(ext)) ext = '.bin';
    const safeVersion = String(info.version).replace(/[^a-z0-9._-]/gi, '_');
    const dest = path.join(destDir, 'Portalicious-' + safeVersion + '-update' + ext);
    const res = await httpGet(info.url);
    const hash = crypto.createHash('sha256');
    let bytes = 0;
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(dest);
      res.on('data', (chunk) => { hash.update(chunk); bytes += chunk.length; });
      res.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      res.pipe(out);
    });
    const actual = hash.digest('hex');
    if (actual !== info.sha256.toLowerCase()) {
      try { fs.unlinkSync(dest); } catch {}
      return { ok: false, error: 'The download failed the checksum check and was deleted.', actual, expected: info.sha256 };
    }
    return { ok: true, path: dest, bytes, sha256: actual, version: info.version };
  } catch (err) {
    return { ok: false, error: 'Could not download the update: ' + (err && err.message ? err.message : 'unknown error') };
  }
}

module.exports = { compareVersions, checkForUpdate, downloadUpdate };
