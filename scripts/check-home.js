'use strict';

// Checks the new-tab homepage built from the attached design: layout, brand
// logo, welcome tip, most-visited tiles from real history, full history list,
// history search, and navigation from homepage links.
// Run: ./node_modules/.bin/electron scripts/check-home.js <tempUserDataDir>

const { app, webContents } = require('electron');
const path = require('path');
const http = require('http');

const dir = process.argv[process.argv.length - 1];
if (dir && dir !== __filename) {
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  — ' + detail : ''));
}

let server = null;
let baseUrl = '';

function startServer() {
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      const isBeta = req.url.includes('beta');
      const title = isBeta ? 'Beta Home Site' : 'Alpha Home Site';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>' + title + '</title></head><body><h1>' + title + '</h1></body></html>');
    });
    server.listen(0, '127.0.0.1', () => {
      baseUrl = 'http://127.0.0.1:' + server.address().port;
      resolve();
    });
  });
}

function findWc(predicate) {
  for (const w of webContents.getAllWebContents()) {
    try {
      if (!w.isDestroyed() && predicate(w)) return w;
    } catch {}
  }
  return null;
}

function findAllHome() {
  const out = [];
  for (const w of webContents.getAllWebContents()) {
    try {
      if (!w.isDestroyed() && w.getURL().endsWith('/home.html')) out.push(w);
    } catch {}
  }
  return out;
}

async function waitFor(wc, expression, tries = 30, gap = 300) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await wc.executeJavaScript(expression, true)) return true;
    } catch {}
    await sleep(gap);
  }
  return false;
}

async function run() {
  try {
    await runChecks();
  } catch (err) {
    record('check script ran without errors', false, String((err && err.message) || err));
  }
  return finish();
}

async function runChecks() {
  let chrome = null;
  for (let i = 0; i < 60 && !chrome; i++) {
    await sleep(500);
    chrome = findWc((w) => w.getURL().endsWith('index.html'));
  }
  record('chrome window loaded', !!chrome);
  if (!chrome) return;

  for (let i = 0; i < 40 && chrome.isLoading(); i++) await sleep(250);
  await sleep(1200);
  const js = (code) => chrome.executeJavaScript(code, true);

  await js(`(() => { const w = document.getElementById('welcome-overlay'); if (w) w.classList.add('hidden'); })()`);

  // ---- FRESH HOMEPAGE (no history yet) ----
  await js(`window.aerosurf.createTab('aero://home', true)`);
  await sleep(2200);
  let homeWc = null;
  for (let i = 0; i < 30 && !homeWc; i++) {
    await sleep(300);
    const list = findAllHome();
    homeWc = list[list.length - 1] || null;
  }
  record('homepage opens at aero://home', !!homeWc, homeWc ? homeWc.getURL() : null);
  if (!homeWc) return;

  const ready = await waitFor(homeWc, `document.documentElement.dataset.homeReady === '1'`);
  record('homepage script finishes loading', ready);

  const first = await homeWc.executeJavaScript(`(() => {
    const logo = document.querySelector('.brand-logo');
    const welcome = document.getElementById('welcome');
    return {
      title: document.title,
      heading: (document.querySelector('h1') || {}).textContent,
      gridTiles: document.querySelectorAll('#mostVisitedGrid .thumbnail').length,
      siteTiles: document.querySelectorAll('.thumbnail.site-tile').length,
      brandName: (document.querySelector('.portal-name') || {}).textContent,
      logoLoaded: !!logo && logo.complete && logo.naturalWidth > 0,
      logoFile: logo ? logo.getAttribute('src') : '',
      panels: [...document.querySelectorAll('.panel h2')].map((h) => h.textContent.trim()),
      welcomeShown: !!welcome && !welcome.hidden,
      searchBox: !!document.getElementById('historySearch'),
      historyToggle: !!document.getElementById('historyToggle'),
      bookmark: ((document.querySelector('.bookmark') || {}).textContent || '').trim(),
      bookmarkHref: (document.querySelector('.bookmark') || {}).getAttribute ? document.querySelector('.bookmark').getAttribute('href') : '',
    };
  })()`, true);

  record('Homepage has the attached layout',
    first.heading === 'Most visited' && first.gridTiles === 6 && first.brandName === 'Portalicious' &&
    first.panels.includes('Searches') && first.panels.includes('Recent bookmarks') &&
    first.searchBox && first.historyToggle && first.title === 'Portalicious',
    JSON.stringify(first));
  record('Homepage brand logo loads', first.logoLoaded === true && first.logoFile === 'portalicious-logo.png',
    JSON.stringify({ loaded: first.logoLoaded, file: first.logoFile }));
  record('Homepage shows the welcome tip when there is no history',
    first.welcomeShown === true && first.siteTiles === 0, JSON.stringify({ welcome: first.welcomeShown, tiles: first.siteTiles }));
  record('Homepage has the Bing bookmark', /Bing/.test(first.bookmark) && /bing\.com/.test(first.bookmarkHref),
    JSON.stringify({ text: first.bookmark, href: first.bookmarkHref }));

  const emptyHistory = await homeWc.executeJavaScript(`(() => {
    document.getElementById('historyToggle').click();
    const box = document.getElementById('fullHistory');
    const opened = { hidden: box.hidden, text: box.innerText, toggle: document.getElementById('historyToggle').textContent };
    document.getElementById('historyToggle').click();
    const closed = { hidden: box.hidden, toggle: document.getElementById('historyToggle').textContent };
    return { opened, closed };
  })()`, true);
  record('Show full history says the history is empty',
    emptyHistory.opened.hidden === false && /Your history is empty\./.test(emptyHistory.opened.text) &&
    emptyHistory.opened.toggle === 'Hide full history «' && emptyHistory.closed.hidden === true &&
    emptyHistory.closed.toggle === 'Show full history »',
    JSON.stringify(emptyHistory));

  const emptySearch = await homeWc.executeJavaScript(`(() => {
    const i = document.getElementById('historySearch');
    i.value = 'zzz-nothing';
    i.dispatchEvent(new Event('input', { bubbles: true }));
    return {
      feedback: document.getElementById('searchFeedback').textContent,
      results: document.querySelectorAll('.search-result').length,
    };
  })()`, true);
  record('Homepage search shows the no-match text',
    /No local history matches “zzz-nothing”\./.test(emptySearch.feedback) && emptySearch.results === 0,
    JSON.stringify(emptySearch));

  const dismissed = await homeWc.executeJavaScript(`(() => {
    document.getElementById('dismissTip').click();
    return {
      gone: !document.getElementById('welcome'),
      saved: localStorage.getItem('portalicious_home_tip_dismissed'),
    };
  })()`, true);
  record('Welcome tip closes and the choice is saved', dismissed.gone === true && dismissed.saved === '1',
    JSON.stringify(dismissed));

  const firstState = await js('window.aerosurf.getTabState()');
  const firstHomeId = firstState.activeTabId;

  // ---- VISIT PAGES TO BUILD HISTORY ----
  await js(`window.aerosurf.createTab(${JSON.stringify(baseUrl + '/alpha')}, true)`);
  await sleep(2500);
  await js(`window.aerosurf.createTab(${JSON.stringify(baseUrl + '/beta')}, true)`);
  await sleep(2500);
  const visitState = await js('window.aerosurf.getTabState()');
  const visitActive = (visitState.tabs || []).find((t) => t.id === visitState.activeTabId) || {};
  record('test pages load for history', String(visitActive.url || '') === baseUrl + '/beta', JSON.stringify(visitActive.url));

  // ---- RELOAD THE SAME HOMEPAGE TAB WITH HISTORY ----
  await js(`window.aerosurf.switchTab(${firstHomeId})`);
  await sleep(500);
  try {
    await homeWc.executeJavaScript('location.reload()', true);
  } catch {}
  await sleep(1800);
  const histReady = await waitFor(
    homeWc,
    `document.documentElement.dataset.homeReady === '1' && document.querySelectorAll('.thumbnail.site-tile').length > 0`,
    40, 300);
  record('Homepage reloads with history data', histReady);
  const liveHome = homeWc;

  const withHistory = await liveHome.executeJavaScript(`(() => {
    const tiles = [...document.querySelectorAll('.thumbnail.site-tile')];
    const welcome = document.getElementById('welcome');
    return {
      totalTiles: document.querySelectorAll('#mostVisitedGrid .thumbnail').length,
      siteTiles: tiles.length,
      siteText: tiles.map((t) => t.innerText.replace(/\\n/g, ' / ')).join(' | '),
      welcomeHidden: !welcome || welcome.hidden,
    };
  })()`, true);
  record('Most visited shows the site from real history',
    withHistory.totalTiles === 6 && withHistory.siteTiles >= 1 &&
    /127\.0\.0\.1/.test(withHistory.siteText) && /(Alpha|Beta) Home Site/.test(withHistory.siteText),
    JSON.stringify(withHistory));
  record('Welcome tip stays closed after reload', withHistory.welcomeHidden === true);

  const fullHistory = await liveHome.executeJavaScript(`(() => {
    document.getElementById('historyToggle').click();
    const box = document.getElementById('fullHistory');
    return {
      hidden: box.hidden,
      rows: box.querySelectorAll('.history-row').length,
      titles: [...box.querySelectorAll('.history-item')].map((b) => b.textContent),
      hasOpenFull: !!box.querySelector('.open-full'),
    };
  })()`, true);
  record('Full history lists real visits',
    fullHistory.hidden === false && fullHistory.rows >= 2 &&
    fullHistory.titles.includes('Alpha Home Site') && fullHistory.titles.includes('Beta Home Site') &&
    fullHistory.hasOpenFull === true,
    JSON.stringify(fullHistory));

  const searchHit = await liveHome.executeJavaScript(`(() => {
    const i = document.getElementById('historySearch');
    i.value = 'beta';
    i.dispatchEvent(new Event('input', { bubbles: true }));
    return {
      feedback: document.getElementById('searchFeedback').textContent,
      results: [...document.querySelectorAll('.search-result')].map((b) => b.textContent),
    };
  })()`, true);
  record('Homepage history search finds matches',
    /1 match/.test(searchHit.feedback) && searchHit.results.length === 1 && /Beta Home Site/.test(searchHit.results[0]),
    JSON.stringify(searchHit));

  const searchMiss = await liveHome.executeJavaScript(`(() => {
    const i = document.getElementById('historySearch');
    i.value = 'zzz-nothing';
    i.dispatchEvent(new Event('input', { bubbles: true }));
    return {
      feedback: document.getElementById('searchFeedback').textContent,
      results: document.querySelectorAll('.search-result').length,
    };
  })()`, true);
  record('Homepage search clears matches on a miss',
    /No local history matches “zzz-nothing”\./.test(searchMiss.feedback) && searchMiss.results === 0,
    JSON.stringify(searchMiss));

  // Full history link opens aero://history in the same tab.
  const clickedOpenFull = await liveHome.executeJavaScript(
    `(() => { const b = document.querySelector('.open-full'); if (b) b.click(); return !!b; })()`, true);
  await sleep(1800);
  const stateAfterLink = await js('window.aerosurf.getTabState()');
  const activeAfterLink = (stateAfterLink.tabs || []).find((t) => t.id === stateAfterLink.activeTabId) || {};
  record('Open full history page goes to aero://history',
    clickedOpenFull === true && /^(aero:\/\/history|.*history\.html)/.test(String(activeAfterLink.url || '')),
    JSON.stringify({ clicked: clickedOpenFull, url: activeAfterLink.url }));

  // Most visited tile opens the site.
  await js(`window.aerosurf.createTab('aero://home', true)`);
  await sleep(2200);
  const homes2 = findAllHome();
  const liveHome2 = homes2[homes2.length - 1];
  record('Homepage opens again at aero://home', homes2.length === 1 && !!liveHome2,
    JSON.stringify({ homes: homes2.length }));
  if (liveHome2) {
    await waitFor(liveHome2, `document.documentElement.dataset.homeReady === '1' && document.querySelectorAll('.thumbnail.site-tile').length > 0`, 40, 300);
    await liveHome2.executeJavaScript(`(() => { const t = document.querySelector('.thumbnail.site-tile'); if (t) t.click(); })()`, true);
    await sleep(2200);
  }
  const stateAfterTile = await js('window.aerosurf.getTabState()');
  const activeAfterTile = (stateAfterTile.tabs || []).find((t) => t.id === stateAfterTile.activeTabId) || {};
  record('Most visited tile opens the site',
    !!liveHome2 && String(activeAfterTile.url || '').startsWith(baseUrl + '/'),
    JSON.stringify(activeAfterTile.url));
}

function finish() {
  try { if (server) server.close(); } catch {}
  const passed = results.filter((r) => r.ok).length;
  console.log(`\nCHECK RESULT: ${passed}/${results.length} passed`);
  app.exit(passed === results.length ? 0 : 1);
}

startServer().then(() => {
  require(path.join(__dirname, '..', 'app', 'main.js'));
  app.whenReady().then(run);
  const guard = setTimeout(() => {
    record('check script finished before the timeout', false);
    finish();
  }, 150000);
  if (guard.unref) guard.unref();
});
