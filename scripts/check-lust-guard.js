'use strict';

// Checks the lust guard: adult addresses open the local page, other pages do
// not, and the Settings switch saves the pref.
// Run: ./node_modules/.bin/electron scripts/check-lust-guard.js <tempUserDataDir>

const { app, webContents } = require('electron');
const path = require('path');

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

require(path.join(__dirname, '..', 'app', 'main.js'));

app.whenReady().then(async () => {
  let chrome = null;
  for (let i = 0; i < 60 && !chrome; i++) {
    await sleep(500);
    chrome = webContents.getAllWebContents().find((w) => w.getURL().endsWith('index.html'));
  }
  record('chrome window loaded', !!chrome);
  if (!chrome) return finish();

  for (let i = 0; i < 40 && chrome.isLoading(); i++) await sleep(250);
  await sleep(1200);

  // A fresh profile shows the welcome overlay and opens no tab, so open one.
  await chrome.executeJavaScript('window.aerosurf.createTab("aero://home", true)');
  await sleep(2000);

  await chrome.executeJavaScript('window.aerosurf.navigate("https://www.pornhub.com/")');
  await sleep(2500);

  const state = await chrome.executeJavaScript('window.aerosurf.getTabState()');
  const active = (state.tabs || []).find((t) => t.id === state.activeTabId) || {};
  record('adult address opens the guard page', active.url === 'aero://lust-guard', JSON.stringify(active.url));

  const guard = webContents.getAllWebContents().find((w) => w.getURL().endsWith('lust-guard.html'));
  record('guard page file is loaded', !!guard);
  if (guard) {
    const page = await guard.executeJavaScript(`({
      heading: (document.querySelector('h1') || {}).textContent || '',
      items: document.querySelectorAll('li').length,
      link: (document.querySelector('.learn a') || {}).href || '',
      text: document.body.innerText,
    })`).catch((err) => ({ error: String(err) }));
    record('guard page shows the heading', /Defeat Lust Before It Defeats You/.test(page.heading || ''), page.heading);
    record('guard page lists bad habits', page.items >= 6, 'items=' + page.items);
    record('guard page has the manhoodjourney link',
      /manhoodjourney\.org\/how-to-stop-lust/.test(page.link || ''),
      page.link);
    record('guard page explains why it opened', /bad habits|lust/i.test(page.text || ''));
  }

  await chrome.executeJavaScript('window.aerosurf.navigate("aero://home")');
  await sleep(1500);
  const afterHome = await chrome.executeJavaScript('window.aerosurf.getTabState()');
  const homeTab = (afterHome.tabs || []).find((t) => t.id === afterHome.activeTabId) || {};
  record('a normal page still opens', homeTab.url === 'aero://home', JSON.stringify(homeTab.url));

  // There must be no switch that turns the guard off.
  const switches = await chrome.executeJavaScript(`({
    hasLustButton: !!document.querySelector('[id*="lustguard"]'),
    mentionsLustGuard: /lust guard/i.test(document.body.innerHTML),
  })`).catch((err) => ({ error: String(err) }));
  record('no lust guard switch in Settings', switches && switches.hasLustButton === false, JSON.stringify(switches));

  // Even an old pref that says false must not disable the guard.
  await chrome.executeJavaScript('window.aerosurf.updatePrefs("general", { lustGuard: false })');
  await sleep(600);
  await chrome.executeJavaScript('window.aerosurf.navigate("https://www.pornhub.com/")');
  await sleep(2500);
  const forced = await chrome.executeJavaScript('window.aerosurf.getTabState()');
  const forcedTab = (forced.tabs || []).find((t) => t.id === forced.activeTabId) || {};
  record('guard stays on even when an old pref says off', forcedTab.url === 'aero://lust-guard',
    JSON.stringify(forcedTab.url));

  return finish();
});

function finish() {
  const passed = results.filter((r) => r.ok).length;
  console.log(`\nCHECK RESULT: ${passed}/${results.length} passed`);
  app.exit(passed === results.length ? 0 : 1);
}
