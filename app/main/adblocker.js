'use strict';

/**
 * Aero Shield — the built-in ad & tracker blocker.
 *
 * Engine: @ghostery/adblocker (same engine family as Ghostery), loaded with
 * EasyList + EasyPrivacy + uBlock Origin filter sets, annoyances and cookie
 * banners. It supports:
 *   - network request blocking + data-URL redirects (uBO resources),
 *   - cosmetic filtering (element hiding CSS),
 *   - scriptlet injections (uBO scriptlets, main world),
 *   - extended (procedural) selectors evaluated in the page's isolated world,
 *   - CSP directives,
 *   - per-site pause, global pause, strictness levels.
 *
 * The serialized engine is cached in userData so startup is instant; lists
 * refresh in the background when stale.
 */

const path = require('path');
const fs = require('fs');
const { FiltersEngine, Request, Config, fetchWithRetry } = require('@ghostery/adblocker');
const { parse } = require('tldts-experimental');

const { net } = require('electron');

const LIST_SETS = {
  ads: 'adsLists',
  standard: 'adsAndTrackingLists',
  full: 'fullLists',
};

const STALE_AFTER_MS = 24 * 60 * 60 * 1000; // refresh lists daily

function fetchImpl(url) {
  if (net && typeof net.fetch === 'function') {
    return net.fetch(url).then(async (res) => ({
      status: res.status,
      text: () => res.text(),
      arrayBuffer: () => res.arrayBuffer(),
    }));
  }
  // Minimal https fallback (Node 16, Electron 22 safety net).
  return new Promise((resolve, reject) => {
    const req = require('https').get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        fetchImpl(new URL(res.headers.location, url).toString()).then(resolve, reject);
        res.resume();
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, text: async () => body, arrayBuffer: async () => Buffer.from(body) }));
    });
    req.on('error', reject);
    req.setTimeout(20000, () => req.destroy(new Error('timeout')));
  });
}

class AeroShield {
  constructor({ userDataDir, prefs, sendToChrome, refreshUiBadge }) {
    this.userDataDir = userDataDir;
    this.prefs = prefs;
    this.sendToChrome = sendToChrome || (() => {});
    this.refreshUiBadge = refreshUiBadge || (() => {});
    this.engine = null;
    this.enginePromise = null;
    this.cachePath = path.join(userDataDir, 'shield-engine.bin');
    this.blockedByTab = new Map(); // webContentsId -> count
    this.mainFrameUrlByWC = new Map(); // webContentsId -> last main frame URL
    this.attachedSessions = new Set();
    this.updating = false;
  }

  // ------------------------------------------------------------- engine ----

  strictness() {
    const s = this.prefs.get().shield.strictness;
    return LIST_SETS[s] ? s : 'full';
  }

  listUrls() {
    const adblocker = require('@ghostery/adblocker');
    return adblocker[LIST_SETS[this.strictness()]];
  }

  async init() {
    // Fast path: deserialize cached engine if strictness + freshness match.
    if (!this.enginePromise) {
      this.enginePromise = this.loadEngine();
    }
    const engine = await this.enginePromise;
    this.engine = engine;
    this.scheduleRefreshIfNeeded();
    return engine;
  }

  cacheMeta() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.cachePath + '.meta', 'utf-8'));
      return raw;
    } catch {
      return null;
    }
  }

  async loadEngine() {
    const meta = this.cacheMeta();
    const wanted = this.strictness();
    if (meta && meta.strictness === wanted && fs.existsSync(this.cachePath)) {
      const fresh = Date.now() - meta.fetchedAt < STALE_AFTER_MS;
      try {
        const buf = fs.readFileSync(this.cachePath);
        const engine = FiltersEngine.deserialize(new Uint8Array(buf));
        if (fresh) return engine;
        this.engine = engine; // serve stale engine immediately
        this.refreshInBackground();
        return engine;
      } catch (err) {
        console.warn('[shield] cache unreadable, rebuilding:', err.message);
      }
    }
    return this.buildAndCache();
  }

  async buildAndCache() {
    const adblocker = require('@ghostery/adblocker');
    const urls = this.listUrls();
    console.log('[shield] building engine from', urls.length, 'lists...');
    const engine = await FiltersEngine.fromLists(
      (url) => fetchWithRetry(fetchImpl, url),
      urls,
      { enableCompression: true, enableHtmlFiltering: false, integrityCheck: false, guessRequestTypeFromUrl: true }
    );
    this.engine = engine;
    try {
      const serialized = engine.serialize();
      fs.writeFileSync(this.cachePath, Buffer.from(serialized));
      fs.writeFileSync(this.cachePath + '.meta', JSON.stringify({
        strictness: this.strictness(),
        fetchedAt: Date.now(),
        size: serialized.length,
      }));
      console.log('[shield] engine cached,', (serialized.length / 1024 / 1024).toFixed(1), 'MB');
    } catch (err) {
      console.warn('[shield] cache write failed:', err.message);
    }
    return engine;
  }

  scheduleRefreshIfNeeded() {
    const meta = this.cacheMeta();
    if (!meta || Date.now() - meta.fetchedAt >= STALE_AFTER_MS) {
      this.refreshInBackground();
    } else {
      // Check again later even when fresh.
      setTimeout(() => this.scheduleRefreshIfNeeded(), STALE_AFTER_MS).unref?.();
    }
  }

  refreshInBackground() {
    if (this.updating || !navigatorOnLine()) return;
    this.updating = true;
    console.log('[shield] refreshing lists in background...');
    this.buildAndCache()
      .then(() => {
        this.updating = false;
        this.sendToChrome('shield-updated', { ok: true, strictness: this.strictness() });
      })
      .catch((err) => {
        this.updating = false;
        console.warn('[shield] refresh failed:', err.message);
        this.sendToChrome('shield-updated', { ok: false, strictness: this.strictness() });
      });
  }

  async setStrictness(strictness) {
    this.prefs.update('shield', { strictness });
    this.enginePromise = null;
    this.engine = null;
    await this.init();
  }

  async ensureReady() {
    if (!this.engine) await this.init();
    return this.engine;
  }

  // ------------------------------------------------------- site pause ------

  pausedSites() {
    return new Set(this.prefs.get().shield.pausedSites || []);
  }

  pauseForSite(hostname) {
    const list = new Set(this.prefs.get().shield.pausedSites || []);
    list.add(hostname);
    this.prefs.update('shield', { pausedSites: Array.from(list) });
    this.sendToChrome('shield-state-changed', this.publicState());
  }

  resumeForSite(hostname) {
    const list = new Set(this.prefs.get().shield.pausedSites || []);
    list.delete(hostname);
    this.prefs.update('shield', { pausedSites: Array.from(list) });
    this.sendToChrome('shield-state-changed', this.publicState());
  }

  toggleEnabled(enabled) {
    this.prefs.update('shield', { enabled: !!enabled });
    this.sendToChrome('shield-state-changed', this.publicState());
  }

  isEnabledFor(hostname) {
    const shield = this.prefs.get().shield;
    if (!shield.enabled) return false;
    if (!hostname) return shield.enabled;
    return !this.pausedSites().has(hostname);
  }

  publicState() {
    const shield = this.prefs.get().shield;
    return {
      enabled: shield.enabled,
      strictness: shield.strictness,
      pausedSites: shield.pausedSites || [],
      cosmeticFilters: shield.cosmeticFilters,
      ready: !!this.engine,
      blockedAllTime: shield.stats.blockedAllTime || 0,
    };
  }

  // ------------------------------------------------------ interception ----

  attach(session) {
    if (this.attachedSessions.has(session)) return;
    this.attachedSessions.add(session);

    const filter = { urls: ['*://*/*'] };

    session.webRequest.onBeforeRequest(filter, (details, callback) => {
      this.handleBeforeRequest(details, callback);
    });

    session.webRequest.onHeadersReceived(filter, (details, callback) => {
      this.handleHeadersReceived(details, callback);
    });
  }

  trackWebContents(wc) {
    wc.on('did-navigate', (e, url) => {
      this.mainFrameUrlByWC.set(wc.id, url);
    });
    wc.on('destroyed', () => {
      this.blockedByTab.delete(wc.id);
      this.mainFrameUrlByWC.delete(wc.id);
    });
  }

  blockedCount(wcId) {
    return this.blockedByTab.get(wcId) || 0;
  }

  handleBeforeRequest(details, callback) {
    // Fast path: engine not ready yet → allow (first launch only).
    if (!this.engine) {
      callback({});
      return;
    }

    let request = null;
    try {
      const urlInfo = parse(details.url);
      const sourceUrl = details.referrer || this.mainFrameUrlByWC.get(details.webContentsId) || details.url;
      const srcInfo = parse(sourceUrl);
      request = Request.fromRawDetails({
        requestId: String(details.id),
        tabId: details.webContentsId || -1,
        url: details.url,
        hostname: urlInfo.hostname || '',
        domain: urlInfo.domain || '',
        sourceUrl,
        sourceHostname: srcInfo.hostname || '',
        sourceDomain: srcInfo.domain || '',
        type: details.type || 'other',
      });
    } catch {
      callback({});
      return;
    }

    // Site paused or Shield disabled → allow and skip cosmetics.
    const siteHostname = this.mainFrameUrlByWC.get(details.webContentsId) || request.sourceHostname;
    const siteDomain = (parse(siteHostname || '') || {}).domain || siteHostname || '';
    if (!this.isEnabledFor(siteDomain || siteHostname)) {
      callback({});
      return;
    }

    let response;
    try {
      response = this.engine.match(request);
    } catch {
      callback({});
      return;
    }

    if (response.match) {
      this.noteBlocked(details.webContentsId, siteDomain || siteHostname);
      if (response.redirect && response.redirect.dataUrl) {
        callback({ redirectURL: response.redirect.dataUrl });
      } else {
        callback({ cancel: true });
      }
      return;
    }

    callback({});
  }

  handleHeadersReceived(details, callback) {
    if (!this.engine || details.type !== 'mainFrame') {
      callback({});
      return;
    }
    try {
      const urlInfo = parse(details.url);
      const sourceUrl = details.referrer || details.url;
      const srcInfo = parse(sourceUrl);
      const request = Request.fromRawDetails({
        requestId: String(details.id),
        tabId: details.webContentsId || -1,
        url: details.url,
        hostname: urlInfo.hostname || '',
        domain: urlInfo.domain || '',
        sourceUrl,
        sourceHostname: srcInfo.hostname || '',
        sourceDomain: srcInfo.domain || '',
        type: 'mainFrame',
      });
      const siteHostname = urlInfo.hostname || '';
      const siteDomain = urlInfo.domain || siteHostname;
      if (!this.isEnabledFor(siteDomain)) {
        callback({});
        return;
      }
      const csp = this.engine.getCSPDirectives(request);
      if (!csp) {
        callback({});
        return;
      }
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'content-security-policy': [...(details.responseHeaders['content-security-policy'] || []), csp],
        },
      });
    } catch {
      callback({});
    }
  }

  noteBlocked(wcId, siteHostname) {
    if (wcId == null) return;
    this.blockedByTab.set(wcId, (this.blockedByTab.get(wcId) || 0) + 1);
    const shield = this.prefs.get().shield;
    const stats = { blockedAllTime: (shield.stats.blockedAllTime || 0) + 1, sinceDate: shield.stats.sinceDate || new Date().toISOString() };
    this.prefs.update('shield', { stats });
    this.sendToChrome('shield-blocked', {
      webContentsId: wcId,
      tabCount: this.blockedByTab.get(wcId),
      total: stats.blockedAllTime,
    });
  }

  // ---------------------------------------------------------- cosmetics ---

  /**
   * Compute cosmetics for a page.
   *
   * - `withDom` (true): features/classes/ids come from the page preload's DOM
   *   monitor; used for the incremental rounds.
   * - `withDom` (false): hostname-only round used at dom-ready, giving base
   *   styles + scriptlets before DOM features are known.
   */
  computeCosmetics(payload, opts = {}) {
    const empty = { active: false, paused: false, styles: '', scripts: [], extended: [] };
    if (!this.engine || !this.prefs.get().shield.enabled) return { ...empty, active: false };
    if (!this.prefs.get().shield.cosmeticFilters) return { ...empty, active: false };

    const { url, hostname, domain, ancestors, classes, ids, hrefs } = payload;
    if (!this.isEnabledFor(domain || hostname)) {
      return { ...empty, paused: true };
    }

    const getBaseRules = opts.getBaseRules !== undefined ? opts.getBaseRules : true;
    const withDom = opts.withDom !== false;

    try {
      const result = this.engine.getCosmeticsFilters({
        url,
        hostname,
        domain: domain || null,
        ancestors: ancestors || [],
        classes: withDom ? (classes || []) : [],
        hrefs: withDom ? (hrefs || []) : [],
        ids: withDom ? (ids || []) : [],
        getBaseRules,
        getInjectionRules: true,
        getExtendedRules: true,
        getRulesFromDOM: withDom,
        getRulesFromHostname: true,
      });
      return {
        active: true,
        paused: false,
        styles: result.styles || '',
        scripts: result.scripts || [],
        extended: result.extended || [],
      };
    } catch (err) {
      console.warn('[shield] cosmetics failed:', err.message);
      return { ...empty };
    }
  }

  /** Styles + scriptlets for a top-level document, injected at dom-ready. */
  baseCosmeticsForFrame(url) {
    if (!this.engine || !this.prefs.get().shield.enabled || !this.prefs.get().shield.cosmeticFilters) {
      return { styles: '', scripts: [] };
    }
    const info = parse(url);
    if (!this.isEnabledFor(info.domain || info.hostname)) {
      return { styles: '', scripts: [] };
    }
    try {
      const result = this.engine.getCosmeticsFilters({
        url,
        hostname: info.hostname || '',
        domain: info.domain || null,
        getBaseRules: true,
        getInjectionRules: true,
        getExtendedRules: true,
        getRulesFromDOM: false,
        getRulesFromHostname: true,
      });
      return { styles: result.styles || '', scripts: result.scripts || [] };
    } catch {
      return { styles: '', scripts: [] };
    }
  }
}

function navigatorOnLine() {
  try {
    // Node-side check is coarse; treat as online and let failures retry.
    return true;
  } catch {
    return false;
  }
}

module.exports = { AeroShield };
