'use strict';

// Checks the translator: language list, translation parsing, long-text
// chunking, the side panel, page-text capture, and the saved target language.
// Run: ./node_modules/.bin/electron scripts/check-translate.js <tempUserDataDir>

const { app, webContents, BrowserWindow } = require('electron');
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

const translator = require(path.join(__dirname, '..', 'app', 'main', 'translator.js'));

let server = null;
let baseUrl = '';

function startServer() {
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>Translate Test Page</title></head><body>' +
        '<h1>Translate Test Page</h1><p>Hello from the test page. This is a translation test.</p></body></html>');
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

async function waitFor(wc, expression, tries = 40, gap = 300) {
  for (let i = 0; i < tries; i++) {
    try {
      if (await wc.executeJavaScript(expression, true)) return true;
    } catch {}
    await sleep(gap);
  }
  return false;
}

async function run() {
  // ---- MODULE TESTS (no network) ----
  const mockLanguages = async () => ({
    sl: { auto: 'Detect language', en: 'English', fr: 'French', es: 'Spanish' },
    tl: { en: 'English', fr: 'French', es: 'Spanish' },
  });
  const langs = await translator.getLanguages(mockLanguages);
  const codes = (langs.languages || []).map((l) => l.code);
  record('Translator language list loads and sorts names',
    langs.ok === true && codes.join(',') === 'en,fr,es', JSON.stringify(codes));

  const mockTranslate = async (url) => {
    if (url.includes('translate_a/single')) return [[['Bonjour', 'Hello', null, null, 10]], null, 'en'];
    return null;
  };
  const translated = await translator.translate({ text: 'Hello', source: 'auto', target: 'fr', fetcher: mockTranslate });
  record('Translator returns translated text and detected language',
    translated.ok === true && translated.text === 'Bonjour' && translated.detected === 'en',
    JSON.stringify(translated));

  let calls = 0;
  const mockLong = async () => {
    calls += 1;
    return [[['ok', 'x', null, null, 10]], null, 'en'];
  };
  const longText = 'word '.repeat(1200).trim();
  const longResult = await translator.translate({ text: longText, target: 'fr', fetcher: mockLong });
  record('Long text is split into safe chunks',
    longResult.ok === true && calls >= 2, JSON.stringify({ calls, chars: longText.length }));

  const offlineLangs = await translator.getLanguages(async () => null);
  const offlineList = offlineLangs.languages || [];
  const offlineCodes = offlineList.map((l) => l.code);
  const mustHave = ['en', 'fr', 'es', 'de', 'ja', 'ko', 'zh-CN', 'zh-TW', 'hi', 'ar', 'ru', 'pt', 'sw', 'ab', 'ace', 'yue', 'haw', 'hmn', 'ckb', 'lus', 'sat', 'doi', 'bho', 'mai', 'gom', 'mni-Mtei', 'sr', 'tl', 'iw', 'am', 'zu'];
  record('Complete language list is bundled for offline use',
    offlineLangs.fallback === true && offlineList.length >= 249 &&
    new Set(offlineCodes).size === offlineList.length &&
    mustHave.every((c) => offlineCodes.includes(c)) &&
    offlineList.every((l) => /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(l.code) && String(l.name || '').trim()),
    JSON.stringify({ count: offlineList.length, unique: new Set(offlineCodes).size, missing: mustHave.filter((c) => !offlineCodes.includes(c)) }));

  // ---- UI TESTS ----
  let chrome = null;
  for (let i = 0; i < 60 && !chrome; i++) {
    await sleep(500);
    chrome = findWc((w) => w.getURL().endsWith('index.html'));
  }
  record('chrome window loaded', !!chrome);
  if (!chrome) return finish();

  for (let i = 0; i < 40 && chrome.isLoading(); i++) await sleep(250);
  await sleep(1200);
  const js = (code) => chrome.executeJavaScript(code, true);

  await js(`(() => { const w = document.getElementById('welcome-overlay'); if (w) w.classList.add('hidden'); })()`);
  await js(`window.aerosurf.createTab(${JSON.stringify(baseUrl + '/page')}, true)`);
  await sleep(2500);

  const menu = await js(`(() => {
    document.getElementById('page-menu-btn').click();
    const text = document.getElementById('page-menu').innerText;
    document.getElementById('page-menu-btn').click();
    return text;
  })()`);
  record('Page menu has Translate', /Translate\.\.\./.test(menu), JSON.stringify(menu));

  await js(`document.getElementById('page-menu-btn').click()`);
  await sleep(200);
  await js(`(() => {
    const btn = [...document.querySelectorAll('#page-menu .dropdown-item')].find((b) => /^Translate/.test(b.textContent));
    if (btn) btn.click();
  })()`);
  await sleep(600);
  const opened = await js(`(() => {
    const p = document.getElementById('translate-panel');
    return { open: !!p && !p.classList.contains('hidden'), display: p ? getComputedStyle(p).display : '' };
  })()`);
  record('Page menu opens the translator panel', opened.open === true && opened.display === 'flex', JSON.stringify(opened));

  const loaded = await waitFor(chrome,
    `document.querySelectorAll('#translate-target option').length >= 249`, 50, 300);
  const languages = await js(`(() => {
    const source = document.getElementById('translate-source');
    const target = document.getElementById('translate-target');
    return {
      sourceCount: source ? source.options.length : 0,
      targetCount: target ? target.options.length : 0,
      firstSource: source && source.options[0] ? source.options[0].value : '',
      codes: target ? [...target.options].map((o) => o.value) : [],
      target: target ? target.value : '',
      sub: (document.getElementById('translate-sub') || {}).textContent || '',
    };
  })()`);
  record('Translator offers every language in the panel',
    loaded === true && languages.targetCount >= 249 &&
    ['en', 'fr', 'es', 'ja', 'de', 'zh-CN', 'zh-TW', 'hi', 'ar', 'sw', 'ab', 'ace', 'yue', 'haw', 'ckb', 'lus', 'sat', 'doi', 'mni-Mtei', 'sr', 'tl', 'iw'].every((c) => languages.codes.includes(c)) &&
    new Set(languages.codes).size === languages.codes.length &&
    languages.codes.every((c) => /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/.test(c)),
    JSON.stringify({ count: languages.targetCount, sub: languages.sub }));
  record('Source language can detect automatically',
    languages.firstSource === 'auto' && languages.sourceCount === languages.targetCount + 1,
    JSON.stringify({ first: languages.firstSource, source: languages.sourceCount, target: languages.targetCount }));

  const saved = await js(`(async () => {
    const target = document.getElementById('translate-target');
    target.value = 'fr';
    target.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 500));
    const prefs = await window.aerosurf.getPrefs();
    return prefs && prefs.general && prefs.general.translateTarget;
  })()`);
  record('Translator remembers the target language', saved === 'fr', JSON.stringify(saved));

  const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().endsWith('index.html'));
  const view = win && win.getBrowserViews()[0];
  if (view) {
    const content = win.getContentBounds();
    const bounds = view.getBounds();
    record('Page view makes room for the translator panel', content.width - bounds.width >= 350,
      `view ${bounds.width} of ${content.width}`);
  } else {
    record('Page view makes room for the translator panel', false, 'no browser view');
  }

  await js(`document.getElementById('translate-page-btn').click()`);
  await sleep(1500);
  const pageText = await js(`document.getElementById('translate-input').value`);
  record('Page text button fills the translator with the page text',
    /Hello from the test page/.test(pageText || ''), JSON.stringify(String(pageText || '').slice(0, 120)));

  await js(`document.getElementById('translate-close-btn').click()`);
  await sleep(600);
  const closed = await js(`document.getElementById('translate-panel').classList.contains('hidden')`);
  record('Translator close button closes the panel', closed === true);
  if (view) {
    const content = win.getContentBounds();
    const bounds = view.getBounds();
    record('Page view returns to full width after closing the translator',
      Math.abs(content.width - bounds.width) <= 2, `view ${bounds.width} of ${content.width}`);
  } else {
    record('Page view returns to full width after closing the translator', false, 'no browser view');
  }

  return finish();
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
