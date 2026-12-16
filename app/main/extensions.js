'use strict';

/**
 * AeroSurf extension manager.
 *
 * Chromium extensions in three flavors:
 *  1. "Load unpacked" — point at any folder on disk.
 *  2. Install from a .crx file (e.g. picked up from a Chrome Web Store
 *     download) — the CRX container is unpacked with a pure-JS ZIP reader.
 *  3. One-click store install: given a Chrome Web Store extension id, fetch
 *     the official .crx from Google's update endpoint and install it.
 *
 * A download of a .crx from the Web Store is intercepted in the browser and
 * offered as a one-click install, so "Add to Chrome" on the store site flows
 * straight into AeroSurf's installer.
 *
 * Note surfaced in the UI honestly: Chromium-family extension APIs in Electron
 * cover most MV2/MV3 surface; a few backend pieces (e.g. MV3 background
 * service workers) are incomplete, so the occasional store extension may
 * misbehave. Errors are reported in the Extensions panel.
 */

const path = require('path');
const fs = require('fs');
const AdmZip = require('adm-zip');

const STORE_DOWNLOAD_URL = 'https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3&prodversion=130.0.0.0&prodchannel=stable&os=win&arch=x64&nacl_arch=x86-64&x=id%3D__ID__%26uc&installsource=overwrite';

class ExtensionManager {
  constructor({ session, prefs, userDataDir, sendToChrome }) {
    this.session = session;
    this.prefs = prefs;
    this.userDataDir = userDataDir;
    this.installRoot = path.join(userDataDir, 'extensions');
    this.sendToChrome = sendToChrome || (() => {});
    this.lastError = null;
    try {
      fs.mkdirSync(this.installRoot, { recursive: true });
    } catch {}
  }

  records() {
    const prefs = this.prefs.get();
    if (!Array.isArray(prefs.extensions.installed)) {
      prefs.extensions.installed = [];
      this.prefs.save();
    }
    return prefs.extensions.installed;
  }

  // ------------------------------------------------------------ registry --

  syncFromSession() {
    // Merge session state (authoritative while running) into records.
    const records = this.records();
    let sessionExts = [];
    try {
      sessionExts = this.session.getAllExtensions();
    } catch {}

    const seen = new Set();
    for (const ext of sessionExts) {
      seen.add(ext.id);
      const rec = records.find((r) => r.id === ext.id);
      if (!rec) {
        records.push({
          id: ext.id,
          name: ext.name || 'Extension',
          version: ext.version || '1.0',
          path: ext.path,
          enabled: true,
          source: 'session',
        });
      } else {
        rec.name = ext.name || rec.name;
        rec.version = ext.version || rec.version;
        rec.enabled = true;
        rec.error = null;
      }
    }
    // Extensions loaded last boot but missing now (folder deleted etc.).
    for (const rec of records) {
      if (!seen.has(rec.id) && rec.enabled !== false) {
        rec.enabled = false;
        rec.error = 'Extension could not be loaded this session.';
      }
    }
    this.prefs.save();
    return records;
  }

  list() {
    const records = this.syncFromSession().map((r) => ({ ...r }));
    let sessionExts = [];
    try { sessionExts = this.session.getAllExtensions(); } catch {}
    const byId = new Map(sessionExts.map((e) => [e.id, e]));
    for (const rec of records) {
      const ext = byId.get(rec.id);
      rec.icon = iconDataUrlFor(ext);
      rec.running = !!ext;
    }
    return records;
  }

  // ------------------------------------------------------------- install --

  async installFromFolder(folderPath) {
    try {
      const ext = await this.session.loadExtension(folderPath, {
        allowFileAccess: true,
        overrideManifest: undefined,
      });
      const records = this.records();
      const existing = records.find((r) => r.id === ext.id);
      if (existing) {
        Object.assign(existing, { name: ext.name, version: ext.version, path: folderPath, enabled: true, error: null });
      } else {
        records.push({ id: ext.id, name: ext.name, version: ext.version, path: folderPath, enabled: true, source: 'unpacked' });
      }
      this.prefs.save();
      this.sendToChrome('extensions-changed', null);
      return { ok: true, id: ext.id, name: ext.name, version: ext.version };
    } catch (err) {
      this.lastError = err.message;
      return { ok: false, error: cleanError(err) };
    }
  }

  async installFromCrx(crxPath) {
    let parsed;
    try {
      parsed = unpackCrx(crxPath, this.installRoot);
    } catch (err) {
      return { ok: false, error: 'Not a valid .crx package: ' + cleanError(err) };
    }
    const result = await this.installFromFolder(parsed.dir);
    if (result.ok) {
      const records = this.records();
      const rec = records.find((r) => r.id === result.id);
      if (rec) rec.source = 'crx';
      this.prefs.save();
    } else {
      try { fs.rmSync(parsed.dir, { recursive: true, force: true }); } catch {}
    }
    return result;
  }

  async installFromStore(extensionIdOrUrl) {
    const raw = String(extensionIdOrUrl || '').trim();
    const match = raw.match(/([a-p]{32})/i);
    if (!match) {
      return { ok: false, error: 'Please enter a valid Chrome Web Store URL or 32-character extension ID.' };
    }
    const extensionId = match[1].toLowerCase();
    const urls = [
      STORE_DOWNLOAD_URL.replace('__ID__', extensionId),
      STORE_DOWNLOAD_URL.replace('prodversion=130.0.0.0', 'prodversion=120.0.0.0').replace('__ID__', extensionId),
    ];
    const { net } = require('electron');
    try {
      let buf = null;
      let lastStatus = 0;
      for (const url of urls) {
        const res = await net.fetch(url, { redirect: 'follow' });
        lastStatus = res.status;
        if (res.ok && res.status !== 204) {
          const arr = Buffer.from(await res.arrayBuffer());
          if (arr.length > 0) {
            buf = arr;
            break;
          }
        }
      }
      if (!buf) {
        if (lastStatus === 204) {
          return {
            ok: false,
            error: 'Chrome does not offer a direct download for this extension (HTTP 204). ' +
              'Some extensions are restricted from direct download; try another one.',
          };
        }
        return { ok: false, error: 'Chrome Web Store returned ' + lastStatus };
      }
      const crxPath = path.join(this.installRoot, extensionId + '.crx');
      fs.writeFileSync(crxPath, buf);
      const result = await this.installFromCrx(crxPath);
      if (result.ok) {
        const records = this.records();
        const rec = records.find((r) => r.id === result.id);
        if (rec) rec.source = 'store';
        this.prefs.save();
        try { fs.rmSync(crxPath, { force: true }); } catch {}
      }
      return result;
    } catch (err) {
      return { ok: false, error: 'Could not reach the Chrome Web Store: ' + cleanError(err) };
    }
  }

  // ------------------------------------------------------------ lifecycle --

  async remove(extensionId) {
    const records = this.records();
    const rec = records.find((r) => r.id === extensionId);
    try { await this.session.removeExtension(extensionId); } catch {}
    if (rec && rec.path && rec.source !== 'unpacked' && rec.path.startsWith(this.installRoot)) {
      try { fs.rmSync(rec.path, { recursive: true, force: true }); } catch {}
    }
    const idx = records.findIndex((r) => r.id === extensionId);
    if (idx >= 0) records.splice(idx, 1);
    this.prefs.save();
    this.sendToChrome('extensions-changed', null);
    return { ok: true };
  }

  async setEnabled(extensionId, enabled) {
    const records = this.records();
    const rec = records.find((r) => r.id === extensionId);
    if (!rec) return { ok: false, error: 'Unknown extension.' };
    try {
      if (enabled) {
        await this.session.loadExtension(rec.path, { allowFileAccess: true });
      } else {
        await this.session.removeExtension(extensionId);
      }
      rec.enabled = enabled;
      rec.error = null;
      this.prefs.save();
      this.sendToChrome('extensions-changed', null);
      return { ok: true };
    } catch (err) {
      rec.enabled = false;
      rec.error = cleanError(err);
      this.prefs.save();
      return { ok: false, error: cleanError(err) };
    }
  }

  /** Re-load persisted, enabled extensions at boot. */
  async loadPersisted() {
    const records = this.records();
    for (const rec of records) {
      if (rec.enabled === false) continue;
      try {
        await this.session.loadExtension(rec.path, { allowFileAccess: true });
        rec.error = null;
      } catch (err) {
        rec.enabled = false;
        rec.error = cleanError(err);
        console.warn('[extensions] failed to load', rec.name, err.message);
      }
    }
    this.prefs.save();
    return records;
  }

  /** Auto-load bundled uBlock Origin on first launch if not already installed. */
  async ensureBundledUblock(bundledDir) {
    if (!bundledDir) return null;
    const realDir = bundledDir.replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
    const targetDir = fs.existsSync(path.join(realDir, 'manifest.json')) ? realDir : bundledDir;
    if (!fs.existsSync(path.join(targetDir, 'manifest.json'))) return null;
    const prefs = this.prefs.get();
    if (prefs.extensions && prefs.extensions.bundledUblockDone) return null;
    const records = this.records();
    const already = records.find((r) => r.path === targetDir || /ublock/i.test(r.name || ''));
    if (already) {
      prefs.extensions.bundledUblockDone = true;
      this.prefs.save();
      return already;
    }
    const res = await this.installFromFolder(targetDir);
    if (res && res.ok) {
      const rec = records.find((r) => r.id === res.id);
      if (rec) rec.source = 'bundled';
      prefs.extensions.bundledUblockDone = true;
      this.prefs.save();
    }
    return res;
  }

  /** A .crx download from the store arrives here (called from will-download). */
  offerInstallForCrxDownload(item) {
    return item.getFilename().toLowerCase().endsWith('.crx');
  }
}

// ------------------------------------------------------------------ crx ----

function unpackCrx(crxPath, outRoot) {
  const buf = fs.readFileSync(crxPath);
  if (buf.length < 16 || buf.slice(0, 4).toString('ascii') !== 'Cr24') {
    throw new Error('missing Cr24 signature');
  }
  const version = buf.readUInt32LE(4);
  let zipStart = 0;
  if (version === 2) {
    const publicKeyLength = buf.readUInt32LE(8);
    const signatureLength = buf.readUInt32LE(12);
    zipStart = 16 + publicKeyLength + signatureLength;
  } else if (version === 3) {
    const headerLength = buf.readUInt32LE(8);
    zipStart = 12 + headerLength;
  } else {
    throw new Error('unsupported CRX version ' + version);
  }
  if (zipStart <= 0 || zipStart >= buf.length) {
    throw new Error('corrupt CRX header');
  }
  const zipData = buf.slice(zipStart);
  const zip = new AdmZip(zipData);
  // Read manifest for a folder name.
  const manifestEntry = zip.getEntry('manifest.json');
  if (!manifestEntry) throw new Error('no manifest.json inside package');
  const manifest = JSON.parse(zip.readAsText(manifestEntry));
  const id = sanitizeFolder(manifest.name || path.basename(crxPath, '.crx')) + '-' + Date.now().toString(36);
  const dir = path.join(outRoot, id);
  zip.extractAllTo(dir, true);
  return { dir, manifest };
}

function sanitizeFolder(name) {
  return String(name).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 48) || 'extension';
}

function cleanError(err) {
  return String((err && err.message) || err).replace(/^Error:\s*/, '');
}

function iconDataUrlFor(ext) {
  try {
    if (!ext || !ext.manifest || typeof ext.manifest.icons !== 'object') return null;
    const sizes = Object.keys(ext.manifest.icons).map(Number).sort((a, b) => b - a);
    if (!sizes.length) return null;
    const iconPath = ext.manifest.icons[sizes[0]];
    const file = path.join(ext.path, iconPath.replace(/\//g, path.sep));
    if (!fs.existsSync(file)) return null;
    const extname = path.extname(file).toLowerCase();
    const mime = extname === '.png' ? 'image/png' : extname === '.svg' ? 'image/svg+xml' : 'image/png';
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    return null;
  }
}

module.exports = { ExtensionManager, STORE_DOWNLOAD_URL };
