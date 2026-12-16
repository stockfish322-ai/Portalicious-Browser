'use strict';

/**
 * Runs inside Electron (electron/scripts/smoke-test.js <userDataDir>).
 *
 * Boots the real app with a throwaway profile, waits for the chrome to
 * render, then drives it through the features that changed in 3.0:
 * tabs, aero://home navigation, Shield engine + blocking, suggestions,
 * music search proxy, prefs. Writes a JSON report and exits.
 */

const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');

const userDataDir = process.argv[process.argv.length - 1];
app.setPath('userData', userDataDir);
app.setPath('sessionData', userDataDir);

// Test results
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || '' });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  — ' + detail : ''));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Local "ad server" so the blocking test is deterministic.
let adServer = null;
let adHits = 0;

function startAdServer() {
  return new Promise((resolve) => {
    adServer = http.createServer((req, res) => {
      adHits += 1;
      res.writeHead(200, { 'Content-Type': req.url.endsWith('.js') ? 'application/javascript' : 'text/html' });
      if (req.url.endsWith('.js')) {
        res.end('document.documentElement.setAttribute("data-ok-loaded", "1");');      } else if (req.url.endsWith('.css')) {
        res.end('body{background:#eee}');
      } else {
        res.end('<html><body><h1>ad</h1></body></html>');
      }
    });
    adServer.listen(0, '127.0.0.1', () => resolve(adServer.address().port));
  });
}

function getAdPageUrl(port) {
  // Page that pulls a script + image from a well-known ad host (blocked by EasyList)
  // and one from localhost (allowed, sanity check the page itself loads).
  return 'data:text/html,' + encodeURIComponent(
    `<html><body><h1 id="t">smoke</h1>
     <script src="http://127.0.0.1:${port}/ok.js"></script>
     <script src="https://www.google-analytics.com/analytics.js"></script>
     <img src="https://pagead2.googlesyndication.com/pagead/imgad?id=CICAgKDz-MOw_xABGAEyCNyqmOXqHzBw">
     </body></html>`
  );
}

app.whenReady().then(async () => {
  const port = await startAdServer();
  process.env.AEROSURF_SMOKE = '1';

  // Load the real app (it registers its own app listeners).
  const appMain = path.join(__dirname, '..', 'app', 'main.js');
  let appError = null;
  try {
    require(appMain);
  } catch (err) {
    appError = err;
  }
  record('app main.js loads without throwing', !appError, appError && appError.message);

  // Wait for the chrome window
  let win = null;
  for (let i = 0; i < 60 && !win; i++) {
    await sleep(250);
    win = BrowserWindow.getAllWindows()[0];
  }
  record('chrome window created', !!win);
  if (!win) return finish();

  // Wait for the chrome renderer to finish loading
  for (let i = 0; i < 80; i++) {
    if (!win.webContents.isLoading()) break;
    await sleep(250);
  }
  await sleep(1500);

  // Collect console errors from the chrome renderer
  const consoleErrors = [];
  win.webContents.on('console-message', (e, level, message) => {
    if (level >= 2) consoleErrors.push(message);
  });

  // 1. The chrome exposes the bridge
  const bridge = await win.webContents.executeJavaScript(
    'typeof window.aerosurf === "object" && typeof window.aerosurf.navigate === "function"'
  );
  record('chrome bridge (window.aerosurf) exposed', bridge === true);

  // 2. Prefs initialised
  const prefs = await win.webContents.executeJavaScript('window.aerosurf.getPrefs()');
  record('prefs loaded with defaults', !!prefs && prefs.general && prefs.appearance && prefs.shield, 'homepage=' + (prefs && prefs.general && prefs.general.homepage));

  // 3. A tab was opened on the homepage
  await sleep(800);
  const tabState = await win.webContents.executeJavaScript('window.aerosurf.getTabState()');
  record('homepage tab opened on launch', tabState.tabs.length >= 1 && tabState.tabs.some((t) => t.isAeroPage && t.url === 'aero://home'),
    'tabs=' + JSON.stringify(tabState.tabs.map((t) => t.url)));

  // 4. System info
  const sys = await win.webContents.executeJavaScript('window.aerosurf.getSystemInfo()');
  record('system info', !!sys && !!sys.chrome, `chrome=${sys.chrome} electron=${sys.electron} os=${sys.windows && sys.windows.name} ram=${sys.ram}GB`);

  // 5. Search suggestions (network)
  const suggestions = await win.webContents.executeJavaScript('window.aerosurf.suggest("google", "frutiger")');
  record('search suggestions via main-process proxy', Array.isArray(suggestions) && suggestions.length > 0, JSON.stringify(suggestions).slice(0, 120));

  // 6. Shield engine ready
  let shieldState = null;
  for (let i = 0; i < 240; i++) {
    shieldState = await win.webContents.executeJavaScript('window.aerosurf.getShieldState()');
    if (shieldState && shieldState.ready) break;
    await sleep(500);
  }
  record('Aero Shield engine ready', shieldState && shieldState.ready, 'strictness=' + (shieldState && shieldState.strictness));

  // 7. Music search proxy from the homepage (aero sender only)
  // The chrome window itself is not an aero:// page; call through a real aero page below.
  const tabsAfterHome = await win.webContents.executeJavaScript('window.aerosurf.getTabs()');

  // Find the homepage view's webContents via getAllWebContents
  const { webContents } = require('electron');
  const homeWC = webContents.getAllWebContents().find((wc) => wc.getURL().endsWith('home.html'));
  record('homepage view rendered (home.html loaded)', !!homeWC, homeWC && homeWC.getURL());

  if (homeWC) {
    for (let i = 0; i < 40 && homeWC.isLoading(); i++) await sleep(250);
    await sleep(500);
    const pageBridge = await homeWC.executeJavaScript('typeof window.aeroPage === "object"');
    record('homepage bridge (window.aeroPage) exposed in page', pageBridge === true);

    const doctypeMode = await homeWC.executeJavaScript('document.compatMode');
    record('homepage renders in standards mode (fences removed)', doctypeMode === 'CSS1Compat', doctypeMode);

    const wallpaper = await homeWC.executeJavaScript('getComputedStyle(document.body).backgroundImage');
    record('homepage wallpaper loads locally', /bliss-meadow\.svg/.test(wallpaper), wallpaper.slice(0, 100));

    const settingsTabs = await homeWC.executeJavaScript('[...document.querySelectorAll(".settings-tab-btn")].map(b => b.textContent.trim())');
    record('homepage settings has General/Appearance/Customize tabs',
      settingsTabs.length === 3 && settingsTabs[0] === 'General' && settingsTabs[1] === 'Appearance' && settingsTabs[2] === 'Customize Homepage',
      JSON.stringify(settingsTabs));

    const widgetRows = await homeWC.executeJavaScript('["wv-profile","wv-weather","wv-music","wv-quicklaunch","wv-hero"].map(id => !!document.getElementById(id))');
    record('homepage Customize tab lists removable widgets', widgetRows.every(Boolean), JSON.stringify(widgetRows));

    // Widget removal actually hides the widget
    await homeWC.executeJavaScript('document.getElementById("wv-profile").click()');
    const profileHidden = await homeWC.executeJavaScript('document.body.dataset.hideProfile === "1" && getComputedStyle(document.querySelector(".profile-widget")).display === "none"');
    record('removing the profile widget hides it', profileHidden === true);

    // Water touch effect
    const ripple = await homeWC.executeJavaScript(`(function(){
      const before = document.querySelectorAll('.s3-water-ripple').length;
      document.body.dispatchEvent(new PointerEvent('pointerdown', {bubbles:true, clientX:50, clientY:50}));
      return document.querySelectorAll('.s3-water-ripple').length - before;
    })()`);
    record('Samsung water-touch ripple spawns on click', ripple === 1, 'ripples added=' + ripple);

    // Music search through the aero page bridge
    const music = await homeWC.executeJavaScript('window.aeroPage.musicSearch("Fireflies Owl City", 5)');
    record('music search returns playable tracks', !!music && Array.isArray(music.tracks) && music.tracks.length > 0 && !!music.tracks[0].url,
      music && (music.provider + ': ' + (music.tracks[0] && (music.tracks[0].title + ' — ' + music.tracks[0].artist))));

    const defaultPlaylist = await homeWC.executeJavaScript('window.aeroPage.musicSearch("", 1)');
    record('default Aero playlist loads', !!defaultPlaylist && defaultPlaylist.tracks.length >= 3, defaultPlaylist && ('tracks=' + defaultPlaylist.tracks.length));

    // Homepage suggestions
    const homeSuggest = await homeWC.executeJavaScript('window.aeroPage.suggest("duckduckgo", "aero")');
    record('homepage search suggestions', Array.isArray(homeSuggest) && homeSuggest.length > 0, JSON.stringify(homeSuggest).slice(0, 120));

    // The settings save path doesn't throw
    const saved = await homeWC.executeJavaScript(`(function(){ try { openSettings(); saveSettings(); return true; } catch (e) { return String(e); } })()`);
    record('homepage settings open + save without error', saved === true, String(saved));
  }

  // 8. Blocking: load a page with a known tracker + ad request
  if (shieldState && shieldState.ready) {
    const blockedBefore = (await win.webContents.executeJavaScript('window.aerosurf.getShieldState()')).blockedAllTime || 0;
    await win.webContents.executeJavaScript(`window.aerosurf.navigate(${JSON.stringify(getAdPageUrl(port))})`);
    await sleep(4500);
    const pageWC = webContents.getAllWebContents().find((wc) => wc.getURL().startsWith('data:text/html'));
    record('test page loaded', !!pageWC);
    if (pageWC) {
      const probe = await pageWC.executeJavaScript(`({
        okScriptRan: document.documentElement.getAttribute('data-ok-loaded') === '1',
        trackerRan: typeof window.ga === 'function'
      })`).catch((e) => ({ error: String(e) }));
      record('localhost request allowed (no over-blocking)', probe.okScriptRan === true, JSON.stringify(probe));
      record('Google Analytics script blocked (window.ga undefined)', probe.trackerRan === false, 'typeof ga=' + (probe.trackerRan === false ? 'undefined' : 'function'));
    }
    const afterState = await win.webContents.executeJavaScript('window.aerosurf.getShieldState()');
    const blockedDelta = (afterState.blockedAllTime || 0) - blockedBefore;
    record('Shield counted the blocked requests', blockedDelta >= 1, 'blocked this page=' + blockedDelta);

    // Toggle Shield off → requests flow; toggle on again
    const offState = await win.webContents.executeJavaScript('window.aerosurf.shieldToggle(false)');
    record('Shield can be turned off', offState && offState.enabled === false);
    const onState = await win.webContents.executeJavaScript('window.aerosurf.shieldToggle(true)');
    record('Shield can be turned back on', onState && onState.enabled === true);
  }

  // 9. Real-world page loads (https) and cosmetics inject
  await win.webContents.executeJavaScript('window.aerosurf.navigate("https://example.com/")');
  let exampleWC = null;
  for (let i = 0; i < 60 && !exampleWC; i++) {
    await sleep(250);
    exampleWC = webContents.getAllWebContents().find((wc) => wc.getURL().startsWith('https://example.com'));
  }
  record('https page loads in a tab', !!exampleWC);
  if (exampleWC) {
    for (let i = 0; i < 60 && exampleWC.isLoading(); i++) await sleep(250);
    const title = await exampleWC.executeJavaScript('document.title');
    record('page title read back', /example/i.test(title), title);
    const hasShieldStyle = await exampleWC.executeJavaScript('!!document.getElementById("aero-shield-styles")');
    record('Shield content script active in page (style element present)', hasShieldStyle === true);
  }

  // 10. Extensions manager list
  const exts = await win.webContents.executeJavaScript('window.aerosurf.getExtensions()');
  record('extensions manager responds', Array.isArray(exts), 'count=' + (exts && exts.length));

  // 11. Tab management
  await win.webContents.executeJavaScript('window.aerosurf.createTab("aero://home", true)');
  await sleep(600);
  const two = await win.webContents.executeJavaScript('window.aerosurf.getTabState()');
  record('new tab opens', two.tabs.length >= 3, 'tabs=' + two.tabs.length);
  await win.webContents.executeJavaScript(`window.aerosurf.closeTab(${two.activeTabId})`);
  await sleep(400);
  const back = await win.webContents.executeJavaScript('window.aerosurf.getTabState()');
  record('tab closes and active tab switches', back.tabs.length === two.tabs.length - 1 && back.activeTabId !== two.activeTabId, 'active=' + back.activeTabId);

  // 12. Prefs persist
  await win.webContents.executeJavaScript('window.aerosurf.updatePrefs("shield", { strictness: "standard" })');
  await sleep(400);
  const prefsFile = path.join(userDataDir, 'aerosurf-prefs.json');
  let persisted = null;
  try { persisted = JSON.parse(fs.readFileSync(prefsFile, 'utf8')); } catch {}
  record('prefs persisted to disk', !!persisted && persisted.shield && persisted.shield.strictness === 'standard');

  record('no console errors in chrome renderer', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));

  return finish();
});

function finish() {
  const report = { electron: process.versions.electron, chrome: process.versions.chrome, results, passed: results.filter((r) => r.ok).length, total: results.length };
  const out = path.join(userDataDir, 'smoke-report.json');
  try { fs.writeFileSync(out, JSON.stringify(report, null, 2)); } catch {}
  console.log(`\nSMOKE RESULT: ${report.passed}/${report.total} passed`);
  if (adServer) adServer.close();
  app.exit(report.passed === report.total ? 0 : 1);
}
