'use strict';

// Checks the Browser Basics Pack: find on page, zoom, history page,
// reopen closed tab, and the tab right-click menu (pin, mute, duplicate).
// Run: ./node_modules/.bin/electron scripts/check-basics.js <tempUserDataDir>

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
      const isSecond = req.url.includes('second');
      const title = isSecond ? 'Second Test Page' : 'History Test Page';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>' + title + '</title></head><body><h1>' + title +
        '</h1><p>alpha beta alpha gamma alpha</p></body></html>');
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
      if (predicate(w)) return w;
    } catch {}
  }
  return null;
}

async function run() {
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

  // ---- OPEN A LOCAL TEST PAGE ----
  await js(`window.aerosurf.createTab(${JSON.stringify(baseUrl + '/page')}, true)`);
  await sleep(2500);
  const state = await js('window.aerosurf.getTabState()');
  const active = (state.tabs || []).find((t) => t.id === state.activeTabId) || {};
  record('test page opens', String(active.url || '').startsWith(baseUrl + '/page'), JSON.stringify(active.url));
  const viewWc = findWc((w) => w.getURL().startsWith(baseUrl));
  record('test page view is loaded', !!viewWc);

  // ---- FIND ON PAGE ----
  await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))`);
  await sleep(300);
  const findState = await js(`(() => {
    const b = document.getElementById('find-bar');
    const i = document.getElementById('find-input');
    return { open: !!b && !b.classList.contains('hidden'), focused: document.activeElement === i };
  })()`);
  record('Ctrl+F opens the find bar and focuses the box', findState.open === true && findState.focused === true, JSON.stringify(findState));

  await js(`(() => { const i = document.getElementById('find-input'); i.value = 'alpha'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(1000);
  let countText = await js(`document.getElementById('find-count').textContent`);
  record('Find shows the match count', /^\d+ of 3$/.test(countText || ''), JSON.stringify(countText));
  const firstOrdinal = parseInt(countText, 10) || 0;

  await js(`document.getElementById('find-next-btn').click()`);
  await sleep(700);
  countText = await js(`document.getElementById('find-count').textContent`);
  const secondOrdinal = parseInt(countText, 10) || 0;
  record('Find next moves to the next match', /of 3$/.test(countText || '') && secondOrdinal !== firstOrdinal,
    JSON.stringify({ first: firstOrdinal, second: secondOrdinal, text: countText }));

  await js(`document.getElementById('find-prev-btn').click()`);
  await sleep(700);
  const backText = await js(`document.getElementById('find-count').textContent`);
  record('Find previous moves back', /of 3$/.test(backText || '') && (parseInt(backText, 10) || 0) === firstOrdinal,
    JSON.stringify({ text: backText }));

  await js(`(() => { const i = document.getElementById('find-input'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); })()`);
  await sleep(300);
  const findClosed = await js(`document.getElementById('find-bar').classList.contains('hidden')`);
  record('Esc closes the find bar', findClosed === true);

  if (viewWc) {
    viewWc.sendInputEvent({ type: 'keyDown', keyCode: 'F', modifiers: ['control'] });
    viewWc.sendInputEvent({ type: 'keyUp', keyCode: 'F', modifiers: ['control'] });
    await sleep(600);
    const reopened = await js(`!document.getElementById('find-bar').classList.contains('hidden')`);
    record('Ctrl+F works while the page has focus', reopened === true);
    await js(`document.getElementById('find-close-btn').click()`);
    await sleep(200);
  }

  // ---- ZOOM ----
  const zoomIn = await js(`window.aerosurf.zoomTab('in')`);
  await sleep(300);
  record('Zoom in goes to 110%', zoomIn && zoomIn.ok === true && Math.abs(zoomIn.factor - 1.1) < 0.001 && zoomIn.percent === 110, JSON.stringify(zoomIn));
  const zoomToastText = await js(`(() => { const t = document.getElementById('zoom-toast'); return { text: t.textContent, visible: t.classList.contains('visible') }; })()`);
  record('Zoom toast says Zoom 110%', zoomToastText.text === 'Zoom 110%' && zoomToastText.visible === true, JSON.stringify(zoomToastText));
  record('Page zoom factor is 1.1', !!viewWc && Math.abs(viewWc.getZoomFactor() - 1.1) < 0.02, viewWc ? String(viewWc.getZoomFactor()) : 'no view');

  await js(`window.aerosurf.navigate(${JSON.stringify(baseUrl + '/second')})`);
  await sleep(2200);
  const secondView = findWc((w) => w.getURL().includes('/second'));
  record('Zoom is remembered for the same site',
    !!secondView && Math.abs(secondView.getZoomFactor() - 1.1) < 0.02,
    secondView ? String(secondView.getZoomFactor()) : 'no view');

  const zoomReset = await js(`window.aerosurf.zoomTab('reset')`);
  await sleep(300);
  record('Zoom reset goes back to 100%', zoomReset && zoomReset.ok === true && Math.abs(zoomReset.factor - 1) < 0.001 && zoomReset.percent === 100, JSON.stringify(zoomReset));

  // ---- REOPEN CLOSED TAB ----
  await js(`window.aerosurf.createTab(${JSON.stringify(baseUrl + '/closed-page')}, true)`);
  await sleep(1600);
  const beforeClose = await js('window.aerosurf.getTabState()');
  const closedTab = (beforeClose.tabs || []).find((t) => t.id === beforeClose.activeTabId);
  await js(`window.aerosurf.closeTab(${closedTab.id})`);
  await sleep(700);
  const afterClose = await js('window.aerosurf.getTabState()');
  record('Closing a tab removes it', (afterClose.tabs || []).length === beforeClose.tabs.length - 1,
    JSON.stringify({ before: beforeClose.tabs.length, after: afterClose.tabs.length }));

  const reopened = await js('window.aerosurf.reopenClosedTab()');
  await sleep(1800);
  const afterReopen = await js('window.aerosurf.getTabState()');
  const activeReopened = (afterReopen.tabs || []).find((t) => t.id === afterReopen.activeTabId) || {};
  record('Reopen closed tab brings it back',
    !!reopened && reopened.ok === true && String(activeReopened.url || '').includes('/closed-page') &&
    afterReopen.tabs.length === beforeClose.tabs.length,
    JSON.stringify({ reopened, activeUrl: activeReopened.url }));

  // ---- PAGE MENU ----
  const menuLabels = await js(`(() => {
    document.getElementById('page-menu-btn').click();
    const labels = [...document.querySelectorAll('#page-menu .dropdown-item')].map((b) => b.textContent.trim());
    document.getElementById('page-menu-btn').click();
    return labels;
  })()`);
  record('Page menu has History, Reopen and Find',
    Array.isArray(menuLabels) && menuLabels.includes('History...') && menuLabels.includes('Reopen Closed Tab') && menuLabels.includes('Find on Page...'),
    JSON.stringify(menuLabels));

  // ---- TAB CONTEXT MENU ----
  await js(`(() => {
    const el = document.querySelector('.browser-tab.active');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: Math.round(r.left + 8), clientY: Math.round(r.top + 8) }));
  })()`);
  await sleep(500);
  const menu = await js(`(() => {
    const m = document.getElementById('tab-context-menu');
    return { open: !m.classList.contains('hidden'), labels: [...m.querySelectorAll('.dropdown-item')].map((b) => b.textContent.trim()) };
  })()`);
  record('Right-click tab opens the tab menu',
    menu.open === true && ['New Tab', 'Reload', 'Duplicate', 'Pin tab', 'Mute tab', 'Close tab'].every((l) => menu.labels.includes(l)),
    JSON.stringify(menu));

  await js(`(() => {
    const m = document.getElementById('tab-context-menu');
    const b = [...m.querySelectorAll('.dropdown-item')].find((x) => x.textContent.trim() === 'Duplicate');
    b.click();
  })()`);
  await sleep(1800);
  const afterDup = await js('window.aerosurf.getTabState()');
  record('Tab menu Duplicate opens a copy', afterDup.tabs.length === afterReopen.tabs.length + 1,
    JSON.stringify({ before: afterReopen.tabs.length, after: afterDup.tabs.length }));
  const menuHidden = await js(`document.getElementById('tab-context-menu').classList.contains('hidden')`);
  record('Tab menu closes after a choice', menuHidden === true);

  const activeNow = (afterDup.tabs || []).find((t) => t.id === afterDup.activeTabId) || {};

  const pinRes = await js(`window.aerosurf.pinTab(${activeNow.id})`);
  await sleep(600);
  const afterPin = await js('window.aerosurf.getTabState()');
  const pinnedTab = (afterPin.tabs || []).find((t) => t.id === activeNow.id) || {};
  const pinDom = await js(`(() => {
    const el = document.querySelector('.browser-tab.pinned');
    if (!el) return null;
    const title = el.querySelector('.tab-title');
    return { width: Math.round(el.getBoundingClientRect().width), titleDisplay: getComputedStyle(title).display };
  })()`);
  record('Pin marks the tab and moves it to the left',
    !!pinRes && pinRes.pinned === true && pinnedTab.pinned === true && afterPin.tabs[0].id === activeNow.id && !!pinDom,
    JSON.stringify({ pinRes, first: afterPin.tabs[0] && afterPin.tabs[0].id, target: activeNow.id }));
  record('Pinned tab is narrow and hides its title',
    !!pinDom && pinDom.width <= 52 && pinDom.titleDisplay === 'none', JSON.stringify(pinDom));

  const muteRes = await js(`window.aerosurf.muteTab(${activeNow.id})`);
  await sleep(600);
  const afterMute = await js('window.aerosurf.getTabState()');
  const mutedTab = (afterMute.tabs || []).find((t) => t.id === activeNow.id) || {};
  const mutedAny = webContents.getAllWebContents().some((w) => {
    try { return w.getURL().includes('/closed-page') && w.isAudioMuted(); } catch { return false; }
  });
  const muteDom = await js(`(() => {
    const el = document.querySelector('.browser-tab.muted');
    if (!el) return null;
    const mark = el.querySelector('.tab-mute-mark');
    return { markDisplay: mark ? getComputedStyle(mark).display : 'missing' };
  })()`);
  record('Mute marks the tab and mutes its audio',
    !!muteRes && muteRes.muted === true && mutedTab.muted === true && mutedAny === true,
    JSON.stringify({ muteRes, muted: mutedTab.muted, audioMuted: mutedAny }));
  record('Muted tab shows the mute mark', !!muteDom && muteDom.markDisplay !== 'none' && muteDom.markDisplay !== 'missing', JSON.stringify(muteDom));
  await js(`window.aerosurf.muteTab(${activeNow.id})`);
  await sleep(300);
  await js(`window.aerosurf.pinTab(${activeNow.id})`);
  await sleep(300);

  // ---- HISTORY PAGE ----
  await js(`window.aerosurf.createTab('aero://history', true)`);
  await sleep(2000);
  const histWc = findWc((w) => w.getURL().endsWith('history.html'));
  record('History page loads from aero://history', !!histWc);
  if (histWc) {
    const waitFor = async (code, ms = 3500) => {
      const start = Date.now();
      while (Date.now() - start < ms) {
        const v = await histWc.executeJavaScript(code).catch(() => null);
        if (v) return v;
        await sleep(150);
      }
      return null;
    };
    const loaded = await waitFor(`(() => {
      const rows = document.querySelectorAll('.hist-row').length;
      if (!rows) return null;
      return {
        rows,
        heading: (document.querySelector('h1') || {}).textContent || '',
        text: document.body.innerText,
        hasSearch: !!document.getElementById('history-search'),
      };
    })()`);
    record('History page lists visited pages',
      !!loaded && /History Test Page/.test(loaded.text) && /Second Test Page/.test(loaded.text),
      JSON.stringify(loaded ? { rows: loaded.rows, heading: loaded.heading } : null));
    record('History page has title and search box',
      !!loaded && /history/i.test(loaded.heading || '') && loaded.hasSearch === true,
      JSON.stringify(loaded && loaded.heading));
    if (loaded) {
      const filtered = await histWc.executeJavaScript(`(() => {
        const i = document.getElementById('history-search');
        i.value = 'second';
        i.dispatchEvent(new Event('input', { bubbles: true }));
        const rows = [...document.querySelectorAll('.hist-row')].map((r) => r.innerText);
        return { count: rows.length, text: rows.join(' | ') };
      })()`);
      record('History search filters the list',
        filtered.count >= 1 && /Second Test Page/.test(filtered.text) && !/History Test Page/.test(filtered.text),
        JSON.stringify(filtered));
      const none = await histWc.executeJavaScript(`(() => {
        const i = document.getElementById('history-search');
        i.value = 'zzzz-no-match';
        i.dispatchEvent(new Event('input', { bubbles: true }));
        const empty = document.getElementById('history-empty');
        return { rows: document.querySelectorAll('.hist-row').length, emptyShown: !empty.classList.contains('hidden'), text: empty.textContent };
      })()`);
      record('History search shows an empty message', none.rows === 0 && none.emptyShown === true, JSON.stringify(none));

      const beforeDelete = await histWc.executeJavaScript(`(() => {
        const i = document.getElementById('history-search');
        i.value = '';
        i.dispatchEvent(new Event('input', { bubbles: true }));
        const rows = document.querySelectorAll('.hist-row').length;
        document.querySelector('.hist-remove').click();
        return rows;
      })()`);
      await sleep(700);
      const afterDelete = await histWc.executeJavaScript(`document.querySelectorAll('.hist-row').length`);
      record('Remove deletes one history entry', afterDelete === beforeDelete - 1,
        JSON.stringify({ before: beforeDelete, after: afterDelete }));

      await histWc.executeJavaScript(`(() => { const b = document.getElementById('history-clear'); b.click(); b.click(); })()`);
      await sleep(800);
      const cleared = await histWc.executeJavaScript(`(() => ({
        rows: document.querySelectorAll('.hist-row').length,
        emptyShown: !document.getElementById('history-empty').classList.contains('hidden'),
        emptyText: document.getElementById('history-empty').textContent,
      }))()`);
      record('Clear all empties the history',
        cleared.rows === 0 && cleared.emptyShown === true && /No history yet/.test(cleared.emptyText), JSON.stringify(cleared));
    }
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
});
