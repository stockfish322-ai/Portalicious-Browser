'use strict';

// Checks the Frutiger Aero interface sound pack: the sound files are valid,
// the Settings switch exists and saves its pref, and sounds can play.
// Run: ./node_modules/.bin/electron scripts/check-sounds.js <tempUserDataDir>

const { app, webContents } = require('electron');
const path = require('path');
const fs = require('fs');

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

const SOUND_NAMES = ['click', 'tab', 'newtab', 'closetab', 'toast', 'assistant', 'assistant-click', 'download', 'error', 'unlock'];
const soundsDir = path.join(__dirname, '..', 'app', 'public', 'sounds');

for (const name of SOUND_NAMES) {
  const file = path.join(soundsDir, name + '.wav');
  let ok = false;
  let detail = 'missing';
  if (fs.existsSync(file)) {
    const buf = fs.readFileSync(file);
    const riff = buf.toString('ascii', 0, 4) === 'RIFF';
    const wave = buf.toString('ascii', 8, 12) === 'WAVE';
    ok = riff && wave && buf.length > 1000;
    detail = buf.length + ' bytes';
  }
  record('sound file ' + name + '.wav is valid', ok, detail);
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

  const info = await chrome.executeJavaScript(`(async () => {
    const prefs = await window.aerosurf.getPrefs();
    const btn = document.getElementById('settings-uisounds-btn');
    return {
      button: !!btn,
      label: btn ? btn.textContent.trim() : '',
      defaultOn: !!(prefs && prefs.general && prefs.general.uiSounds === true),
      rowText: /Frutiger Aero/i.test((btn && btn.closest('.aero-setting-row') || {}).textContent || ''),
    };
  })()`).catch((err) => ({ error: String(err) }));
  record('Interface sounds switch exists in Settings', info && info.button === true, JSON.stringify(info));
  record('Interface sounds is on by default', info && info.defaultOn === true, JSON.stringify(info));
  record('Switch explains the Frutiger Aero sounds', info && info.rowText === true, JSON.stringify(info));

  const toggled = await chrome.executeJavaScript(`(async () => {
    const btn = document.getElementById('settings-uisounds-btn');
    btn.click();
    await new Promise((r) => setTimeout(r, 400));
    const offPrefs = await window.aerosurf.getPrefs();
    const offLabel = btn.textContent.trim();
    btn.click();
    await new Promise((r) => setTimeout(r, 400));
    const onPrefs = await window.aerosurf.getPrefs();
    return {
      off: offPrefs && offPrefs.general && offPrefs.general.uiSounds === false,
      offLabel,
      on: onPrefs && onPrefs.general && onPrefs.general.uiSounds === true,
      onLabel: btn.textContent.trim(),
    };
  })()`).catch((err) => ({ error: String(err) }));
  record('Switch turns interface sounds off and saves the pref',
    toggled && toggled.off === true && toggled.offLabel === 'Off', JSON.stringify(toggled));
  record('Switch turns interface sounds back on',
    toggled && toggled.on === true && toggled.onLabel === 'On', JSON.stringify(toggled));

  const play = await chrome.executeJavaScript(`(async () => {
    try {
      const a = new Audio('sounds/newtab.wav');
      a.volume = 0;
      await a.play();
      const p = window.aerosurf.getPrefs();
      document.getElementById('new-tab-btn').click();
      return { played: true, state: a.readyState, prefOk: !!(await p) };
    } catch (err) {
      return { played: false, error: String(err) };
    }
  })()`).catch((err) => ({ error: String(err) }));
  record('Aero sound file plays in the browser page', play && play.played === true, JSON.stringify(play));

  const assistantSound = await chrome.executeJavaScript(`(() => {
    const played = [];
    const orig = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { played.push(String(this.src || '')); return Promise.resolve(); };
    try {
      const roverBtn = document.getElementById('rover-btn');
      roverBtn.click();
      const roverSrc = played.slice();
      const panel = document.getElementById('rover-panel');
      if (panel && !panel.classList.contains('hidden')) {
        const closeBtn = document.getElementById('rover-close-btn');
        if (closeBtn) closeBtn.click();
      }

      played.length = 0;
      const clippy = document.createElement('div');
      clippy.className = 'clippy';
      const inner = document.createElement('span');
      clippy.appendChild(inner);
      document.body.appendChild(clippy);
      inner.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const clippySrc = played.slice();
      clippy.remove();
      return { roverSrc, clippySrc };
    } finally {
      HTMLMediaElement.prototype.play = orig;
    }
  })()`).catch((err) => ({ error: String(err) }));
  const roverPlayed = ((assistantSound && assistantSound.roverSrc) || []).join(' ');
  const clippyPlayed = ((assistantSound && assistantSound.clippySrc) || []).join(' ');
  record('Clicking the assistant toolbar button plays the Aero assistant sound',
    /assistant-click\.wav/.test(roverPlayed), JSON.stringify(assistantSound));
  record('Clicking the floating assistant character plays the Aero assistant sound',
    /assistant-click\.wav/.test(clippyPlayed), JSON.stringify(assistantSound));

  return finish();
});

function finish() {
  const passed = results.filter((r) => r.ok).length;
  console.log(`\nCHECK RESULT: ${passed}/${results.length} passed`);
  app.exit(passed === results.length ? 0 : 1);
}
