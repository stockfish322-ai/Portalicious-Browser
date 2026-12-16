/* AeroSurf — Chrome Web Store install bridge.
 *
 * Injected into chromewebstore.google.com pages. The store's own "Add to
 * Chrome" button calls Chrome-private APIs (chrome.webstorePrivate) that do not
 * exist outside Chrome, so clicking it in any other Chromium browser does
 * nothing. This script routes that click into AeroSurf's own installer
 * (main process: crx download -> unpack -> session.loadExtension) and adds a
 * fallback button for pages where the store hides the native one entirely.
 */
(() => {
  if (window.__aeroStoreBridge) return;
  window.__aeroStoreBridge = true;

  const ID_RE = /\/detail\/(?:[^/?#]+\/)?([a-p]{32})/i;
  const api = window.aeroPage;

  // Blink builds navigator.userAgentData from the browser's own brand info, so
  // rewriting request headers is not enough: page scripts still see "Chromium".
  // Tell store scripts they are talking to Google Chrome.
  try {
    const major = (navigator.userAgent.match(/Chrome\/(\d+)/) || [])[1] || '140';
    const full = (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] || major + '.0.0.0';
    const brands = [
      { brand: 'Google Chrome', version: major },
      { brand: 'Chromium', version: major },
      { brand: 'Not=A?Brand', version: '24' }
    ];
    const brandList = brands.map((b) => ({
      brand: b.brand,
      version: b.brand === 'Not=A?Brand' ? '24.0.0.0' : full
    }));
    const data = {
      brands,
      mobile: false,
      platform: 'Windows',
      getHighEntropyValues: async () => ({
        brands, mobile: false, platform: 'Windows', platformVersion: '15.0.0',
        architecture: 'x86', bitness: '64', model: '', uaFullVersion: full, fullVersionList: brandList
      }),
      toJSON: () => ({ brands, mobile: false, platform: 'Windows' })
    };
    Object.defineProperty(Navigator.prototype, 'userAgentData', {
      configurable: true,
      get: () => data
    });
  } catch {}

  // The store install flow calls a Chrome-private API that exists only in
  // Google Chrome. Provide a compatible stand-in that hands the extension id to
  // AeroSurf installer, so the native "Add to Chrome" button works too.
  try {
    const c = (window.chrome = window.chrome || {});
    if (!c.webstorePrivate) {
      c.webstorePrivate = {
        beginInstallWithManifest3: function (details, cb) {
          const id = (details && details.id) || currentId();
          if (id) install(id);
          if (typeof cb === "function") cb(id ? "" : "unknown error");
        },
        completeInstall: function (id, cb) { if (typeof cb === "function") cb(""); },
        getBrowserLogin: function () {},
        getWebGLStatus: function (cb) { if (typeof cb === "function") cb("webgl_allowed"); }
      };
    }
  } catch {}

  function currentId() {
    const m = String(location.href).match(ID_RE);
    return m ? m[1].toLowerCase() : null;
  }

  function toast(text) {
    let el = document.getElementById('aero-store-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'aero-store-toast';
      el.style.cssText =
        'position:fixed;right:18px;bottom:70px;z-index:2147483647;padding:10px 16px;' +
        'border-radius:12px;background:rgba(12,36,64,.94);color:#eaf6ff;' +
        'font:600 13px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.32);' +
        'transition:opacity .25s;max-width:320px';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.opacity = '1';
    clearTimeout(el.__aeroTimer);
    el.__aeroTimer = setTimeout(() => { el.style.opacity = '0'; }, 4200);
  }

  async function install(id) {
    if (!api || typeof api.installExtension !== 'function') {
      toast('AeroSurf installer is not available on this page.');
      return;
    }
    toast('Installing in AeroSurf\u2026');
    try {
      const res = await api.installExtension(id);
      if (res && res.ok) {
        toast('Installed ' + (res.name || 'extension') + ' ' + (res.version || ''));
      } else {
        toast('Install failed: ' + ((res && res.error) || 'unknown error'));
      }
    } catch (err) {
      toast('Install failed: ' + (err && err.message ? err.message : String(err)));
    }
  }
  window.__aeroStoreInstall = install;

  // Catch the store's own install button before its handler runs.
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target;
      const el = target && target.closest ? target.closest('button, a, [role="button"]') : null;
      if (!el) return;
      const label = ((el.getAttribute('aria-label') || '') + ' ' + (el.textContent || '')).toLowerCase();
      if (!label.includes('add to chrome') && !label.includes('install')) return;
      const id = currentId();
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      install(id);
    },
    true
  );

  // Fallback button for detail pages (covers "browser not supported" layouts).
  function ensureButton() {
    const id = currentId();
    const existing = document.getElementById('aero-store-install');
    if (!id) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;
    const b = document.createElement('button');
    b.id = 'aero-store-install';
    b.type = 'button';
    b.textContent = 'Install in AeroSurf';
    b.style.cssText =
      'position:fixed;right:18px;bottom:18px;z-index:2147483647;padding:10px 16px;' +
      'border-radius:999px;border:1px solid #8fbbe8;background:linear-gradient(#fdfeff,#dceafb);' +
      'color:#12314f;font:600 13px system-ui,sans-serif;cursor:pointer;' +
      'box-shadow:0 8px 22px rgba(10,40,80,.28)';
    b.addEventListener('click', () => install(id));
    document.body.appendChild(b);
  }
  ensureButton();
  setInterval(ensureButton, 1200);
})();
