'use strict';

// Checks the Browser Extras Pack: tab groups, bookmarks manager, task manager,
// theme studio, reader mode, download filters, session manager, privacy
// dashboard, aero gadgets, and automatic updates (with SHA-256 verification).
// Run: ./node_modules/.bin/electron scripts/check-extras.js <tempUserDataDir>

const { app, webContents } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const crypto = require('crypto');

const dir = process.argv[process.argv.length - 1];
if (dir && dir !== __filename) {
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
  try {
    const dlDir = path.join(dir, 'downloads');
    fs.mkdirSync(dlDir, { recursive: true });
    app.setPath('downloads', dlDir);
  } catch {}
}

const updater = require(path.join(__dirname, '..', 'app', 'main', 'updater.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function record(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  — ' + detail : ''));
}

let server = null;
let baseUrl = '';
const UPDATE_BYTES = Buffer.from('Portalicious test update package v999.0.0\n'.repeat(400));
const UPDATE_SHA = crypto.createHash('sha256').update(UPDATE_BYTES).digest('hex');

function startServer() {
  return new Promise((resolve) => {
    server = http.createServer((req, res) => {
      const url = req.url.split('?')[0];
      if (url === '/update.json') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          version: '999.0.0',
          notes: 'Test release notes for Portalicious 999.0.0',
          url: baseUrl + '/update.bin',
          sha256: UPDATE_SHA,
        }));
        return;
      }
      if (url === '/update.bin') {
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': UPDATE_BYTES.length });
        res.end(UPDATE_BYTES);
        return;
      }
      if (url === '/download.bin') {
        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-disposition': 'attachment; filename="portalicious-test-file.zip"',
          'content-length': String(1536 * 1024),
        });
        const chunk = Buffer.alloc(32 * 1024, 7);
        let sent = 0;
        const timer = setInterval(() => {
          if (res.writableEnded || sent >= 1536 * 1024) {
            clearInterval(timer);
            try { res.end(); } catch {}
            return;
          }
          res.write(chunk);
          sent += chunk.length;
        }, 70);
        req.on('close', () => clearInterval(timer));
        return;
      }
      if (url === '/article') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><head><title>Reader Test Article</title></head><body>' +
          '<nav>Home About Contact</nav>' +
          '<article><h1>Reader Test Article</h1>' +
          '<p>First paragraph with plenty of words so the reader mode picks this article up correctly.</p>' +
          '<p>Second paragraph with more text to make sure the reader keeps at least two paragraphs.</p>' +
          '<p>Third paragraph that also has enough length to pass the minimum text check.</p>' +
          '<p>Fourth paragraph with more readable words for the article body.</p>' +
          '</article>' +
          '<div class="ad">Buy now special offer</div>' +
          '<footer>Footer links here</footer></body></html>');
        return;
      }
      const title = url.includes('/extra') ? 'Extra Test Tab' : 'Extras Test Page';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><html><head><title>' + title + '</title></head><body><h1>' + title + '</h1><p>Test page content.</p></body></html>');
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

async function run() {
  try {
    await runChecks();
  } catch (err) {
    record('check script ran without errors', false, String((err && err.stack) || err));
  }
  return finish();
}

async function runChecks() {
  // ---- Updater unit checks (no browser window needed) ----
  record('updater compares versions correctly',
    updater.compareVersions('3.10.0', '3.9.9') === 1 &&
    updater.compareVersions('3.9.0', '3.9.0') === 0 &&
    updater.compareVersions('3.8.0', '3.9.0') === -1);
  const badDir = path.join(dir, 'bad-update-test');
  const badRes = await updater.downloadUpdate({ version: '1.0.0', url: baseUrl + '/update.bin', sha256: '0'.repeat(64) }, badDir);
  const badLeft = fs.existsSync(badDir) ? fs.readdirSync(badDir).length : 0;
  record('updater rejects a download with a bad checksum and deletes it',
    badRes && badRes.ok === false && /checksum/i.test(badRes.error || '') && badLeft === 0,
    JSON.stringify({ badRes, badLeft }));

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

  const waitFor = async (expression, tries = 40, gap = 250) => {
    for (let i = 0; i < tries; i++) {
      try {
        const v = await js(expression);
        if (v) return v;
      } catch {}
      await sleep(gap);
    }
    return null;
  };

  const openMenu = async (label) => {
    const opened = await js(`(() => {
      const menu = document.getElementById('page-menu');
      if (menu.classList.contains('hidden')) document.getElementById('page-menu-btn').click();
      const item = [...menu.querySelectorAll('.dropdown-item')].find((b) => b.textContent.trim() === ${JSON.stringify(label)});
      if (!item) return false;
      item.click();
      return true;
    })()`);
    await sleep(350);
    return opened;
  };

  await js(`(() => { const w = document.getElementById('welcome-overlay'); if (w) w.classList.add('hidden'); })()`);

  // ---- Open the article test tab ----
  await js(`window.aerosurf.createTab(${JSON.stringify(baseUrl + '/article')}, true)`);
  await sleep(2500);
  let state = await js('window.aerosurf.getTabState()');
  const articleTab = (state.tabs || []).find((t) => String(t.url || '').includes('/article')) || {};
  record('article test page opens', !!articleTab.id, JSON.stringify(articleTab.url));

  // ---- Page menu entries ----
  const menuLabels = await js(`(() => {
    document.getElementById('page-menu-btn').click();
    const labels = [...document.querySelectorAll('#page-menu .dropdown-item')].map((b) => b.textContent.trim());
    document.getElementById('page-menu-btn').click();
    return labels;
  })()`);
  const needed = ['Bookmarks Manager...', 'Reader Mode', 'Task Manager...', 'Sessions...', 'Privacy Dashboard...', 'Aero Gadgets...', 'Theme Studio...', 'Check for Updates...'];
  record('page menu lists all new tools', needed.every((l) => menuLabels.includes(l)), JSON.stringify(menuLabels));

  // ---- 1. TAB GROUPS ----
  let res = await js(`window.aerosurf.setTabGroup(${articleTab.id}, 'Work', '#3b82f6')`);
  await sleep(500);
  const groupState = await js(`(() => {
    const chip = document.querySelector('#tab-groups .tab-group-chip');
    const tab = document.querySelector('.browser-tab.has-group');
    const mark = tab ? tab.querySelector('.tab-group-mark') : null;
    return {
      chip: !!chip,
      chipText: chip ? chip.textContent.replace(/\\s+/g, ' ').trim() : '',
      markShown: mark ? getComputedStyle(mark).display !== 'none' : false,
      tab: !!tab,
    };
  })()`);
  record('tab group adds a coloured chip and tab mark',
    res && res.ok === true && groupState.chip && /Work/.test(groupState.chipText) && groupState.markShown && groupState.tab,
    JSON.stringify({ res, groupState }));

  await js(`document.querySelector('#tab-groups .tab-group-chip').click()`);
  await sleep(500);
  const collapsedState = await js(`(() => {
    const chip = document.querySelector('#tab-groups .tab-group-chip');
    const tab = [...document.querySelectorAll('.browser-tab')].find((el) => el.dataset ? false : el.querySelector('.tab-title').textContent === 'Reader Test Article');
    return {
      chipCollapsed: chip ? chip.classList.contains('collapsed') : false,
      hiddenCount: document.querySelectorAll('.browser-tab.group-hidden').length,
    };
  })()`);
  const stateCollapsed = await js('window.aerosurf.getTabState()');
  record('clicking a group chip collapses the group',
    collapsedState.chipCollapsed === true && collapsedState.hiddenCount >= 1 &&
    Array.isArray(stateCollapsed.collapsedGroups) && stateCollapsed.collapsedGroups.includes('Work'),
    JSON.stringify({ collapsedState, collapsed: stateCollapsed.collapsedGroups }));

  await js(`document.querySelector('#tab-groups .tab-group-chip').click()`);
  await sleep(500);
  const expandedState = await js(`(() => ({
    chipCollapsed: document.querySelector('#tab-groups .tab-group-chip').classList.contains('collapsed'),
    hiddenCount: document.querySelectorAll('.browser-tab.group-hidden').length,
  }))()`);
  record('clicking again expands the group',
    expandedState.chipCollapsed === false && expandedState.hiddenCount === 0,
    JSON.stringify(expandedState));

  // Tab context menu has group choices
  const tabMenuGroups = await js(`(() => {
    const el = document.querySelector('.browser-tab.has-group');
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 40 }));
    const labels = [...document.querySelectorAll('#tab-context-menu .dropdown-item')].map((b) => b.textContent.trim());
    document.body.click();
    return labels;
  })()`);
  record('tab menu has group choices',
    tabMenuGroups.some((l) => l.includes('Move to group: Work')) &&
    tabMenuGroups.some((l) => l.includes('Move to group: Gaming')) &&
    tabMenuGroups.includes('Remove from group'),
    JSON.stringify(tabMenuGroups));

  // ---- 2. THEME STUDIO ----
  const openedStudio = await openMenu('Theme Studio...');
  const studioUi = await js(`(() => {
    const panel = document.getElementById('extra-studio');
    return {
      open: !!panel && !panel.classList.contains('hidden'),
      glass: !!document.getElementById('ts-glass'),
      opacity: !!document.getElementById('ts-opacity'),
      tab: !!document.getElementById('ts-tab'),
      toolbar: !!document.getElementById('ts-toolbar'),
      wallpaper: !!document.getElementById('ts-wallpaper'),
      sounds: !!document.getElementById('ts-sounds-btn'),
    };
  })()`);
  record('Theme Studio opens with all appearance controls',
    openedStudio && studioUi.open && studioUi.glass && studioUi.opacity && studioUi.tab && studioUi.toolbar && studioUi.wallpaper && studioUi.sounds,
    JSON.stringify(studioUi));

  await js(`(() => {
    const glass = document.getElementById('ts-glass');
    glass.value = '#ff8800';
    glass.dispatchEvent(new Event('change', { bubbles: true }));
    const opacity = document.getElementById('ts-opacity');
    opacity.value = '50';
    opacity.dispatchEvent(new Event('input', { bubbles: true }));
    const toolbar = document.getElementById('ts-toolbar');
    toolbar.value = 'classic';
    toolbar.dispatchEvent(new Event('change', { bubbles: true }));
    const wall = document.getElementById('ts-wallpaper');
    wall.value = 'bliss-meadow.svg';
    wall.dispatchEvent(new Event('change', { bubbles: true }));
    const tab = document.getElementById('ts-tab');
    tab.value = '#22aa66';
    tab.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(600);
  const studioApplied = await js(`(() => {
    const root = document.documentElement;
    const style = root.style;
    return {
      glassVar: style.getPropertyValue('--studio-glass'),
      tabVar: style.getPropertyValue('--studio-tab'),
      toolbar: root.getAttribute('data-studio-toolbar'),
      wallpaperOn: root.getAttribute('data-studio-wallpaper'),
      wallpaperVar: style.getPropertyValue('--studio-wallpaper'),
    };
  })()`);
  const prefsAfterStudio = await js('window.aerosurf.getPrefs()');
  const studioPrefs = prefsAfterStudio && prefsAfterStudio.appearance && prefsAfterStudio.appearance.studio;
  record('Theme Studio applies glass colour, transparency, tab colour, toolbar and wallpaper',
    /255, 136, 0, 0\.50/.test(studioApplied.glassVar) &&
    studioApplied.tabVar === '#22aa66' &&
    studioApplied.toolbar === 'classic' &&
    studioApplied.wallpaperOn === 'on' && /bliss-meadow\.svg/.test(studioApplied.wallpaperVar) &&
    studioPrefs && studioPrefs.glass === '#ff8800' && Math.abs(studioPrefs.opacity - 0.5) < 0.01 &&
    studioPrefs.toolbar === 'classic' && studioPrefs.wallpaper === 'bliss-meadow.svg' && studioPrefs.tabColor === '#22aa66',
    JSON.stringify({ studioApplied, studioPrefs }));

  await js(`document.getElementById('ts-sounds-btn').click()`);
  await sleep(300);
  const soundsOff = await js('window.aerosurf.getPrefs()');
  await js(`document.getElementById('ts-sounds-btn').click()`);
  await sleep(300);
  const soundsOn = await js('window.aerosurf.getPrefs()');
  record('Theme Studio can turn interface sounds off and on',
    soundsOff.general.uiSounds === false && soundsOn.general.uiSounds === true,
    JSON.stringify({ off: soundsOff.general.uiSounds, on: soundsOn.general.uiSounds }));

  await js(`document.getElementById('ts-reset-btn').click()`);
  await sleep(400);
  const studioReset = await js('window.aerosurf.getPrefs()');
  record('Theme Studio reset restores the default glass look',
    studioReset.appearance.studio.glass === '#bfe6ff' && studioReset.appearance.studio.wallpaper === '',
    JSON.stringify(studioReset.appearance.studio));

  // ---- 2b. THEME STUDIO 2.0 ----
  const studioRichUi = await js(`(() => {
    const panel = document.getElementById('extra-studio');
    return {
      open: !!panel && !panel.classList.contains('hidden'),
      presets: document.querySelectorAll('.ts-preset').length,
      livePreview: !!(document.getElementById('ts-live-backdrop') && document.getElementById('ts-live-window') && document.getElementById('ts-live-tab')),
      accent: !!document.getElementById('ts-accent'),
      blur: !!document.getElementById('ts-blur'),
      radius: !!document.getElementById('ts-radius'),
      tabs: !!document.getElementById('ts-tabs'),
      font: !!document.getElementById('ts-font'),
      wallpaperChoose: !!document.getElementById('ts-wallpaper-choose'),
      homeTint: !!document.getElementById('ts-home-tint-btn'),
      homeWall: !!document.getElementById('ts-home-wall-btn'),
      saveTheme: !!document.getElementById('ts-save-theme-btn'),
      importBox: !!document.getElementById('ts-theme-import'),
      random: !!document.getElementById('ts-random-btn'),
      badge: (document.getElementById('ts-preset-badge') || {}).textContent || '',
    };
  })()`);
  record('Theme Studio shows preset gallery, live preview and advanced controls',
    studioRichUi.open && studioRichUi.presets >= 14 && studioRichUi.livePreview && studioRichUi.accent && studioRichUi.blur && studioRichUi.radius &&
    studioRichUi.tabs && studioRichUi.font && studioRichUi.wallpaperChoose && studioRichUi.homeTint && studioRichUi.homeWall && studioRichUi.saveTheme &&
    studioRichUi.importBox && studioRichUi.random && studioRichUi.badge === 'Vista Sky',
    JSON.stringify(studioRichUi));

  await js(`document.querySelector('.ts-preset[data-preset="lagoon-gloss"]').click()`);
  await sleep(450);
  const presetPrefs = await js('window.aerosurf.getPrefs()');
  const presetDom = await js(`(() => {
    const root = document.documentElement;
    const active = document.querySelector('.ts-preset.active');
    return {
      theme: root.getAttribute('data-theme'),
      activePreset: active ? active.dataset.preset : '',
      badge: (document.getElementById('ts-preset-badge') || {}).textContent || '',
      wallpaperOn: root.getAttribute('data-studio-wallpaper'),
      wallpaperVar: root.style.getPropertyValue('--studio-wallpaper'),
      glassInput: (document.getElementById('ts-glass') || {}).value || '',
      current: (document.getElementById('ts-current-preset') || {}).textContent || '',
    };
  })()`);
  const pl = presetPrefs.appearance.studio;
  record('Theme Studio preset applies a complete look and base theme',
    pl.preset === 'lagoon-gloss' && pl.glass === '#8ee7df' && pl.tabColor === '#2fc7c1' && pl.accent === '#0d9488' && pl.wallpaper === 'coral-reef.svg' && pl.blur === 22 && pl.radius === 14 &&
    presetDom.theme === 'vista-sky' && presetDom.activePreset === 'lagoon-gloss' && presetDom.badge === 'Lagoon Gloss' && presetDom.wallpaperOn === 'on' &&
    /coral-reef\.svg/.test(presetDom.wallpaperVar) && presetDom.glassInput === '#8ee7df' && /Lagoon Gloss/.test(presetDom.current),
    JSON.stringify({ pl, presetDom }));

  await js(`(() => {
    const setRange = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); };
    const setSel = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
    setRange('ts-blur', 34); setRange('ts-radius', 22); setRange('ts-saturation', 180); setRange('ts-shadow', 40);
    setSel('ts-tabs', 'pill'); setSel('ts-font', 'rounded');
    const accent = document.getElementById('ts-accent'); accent.value = '#dd3366'; accent.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(450);
  const advPrefs = await js('window.aerosurf.getPrefs()');
  const advDom = await js(`(() => {
    const r = document.documentElement; const st = r.style;
    return {
      blur: st.getPropertyValue('--studio-blur'), radius: st.getPropertyValue('--studio-radius'), sat: st.getPropertyValue('--studio-sat'), accent: st.getPropertyValue('--studio-accent'),
      tabsAttr: r.getAttribute('data-studio-tabs'), fontAttr: r.getAttribute('data-studio-font'), fontVar: st.getPropertyValue('--studio-font'),
    };
  })()`);
  const al = advPrefs.appearance.studio;
  record('Theme Studio sliders, accent, tab shape and font apply live',
    al.blur === 34 && al.radius === 22 && al.saturation === 180 && al.shadow === 40 && al.tabs === 'pill' && al.font === 'rounded' && al.accent === '#dd3366' && al.preset === 'custom' && al.wallpaper === 'coral-reef.svg' &&
    advDom.blur === '34px' && advDom.radius === '22px' && advDom.sat === '180%' && advDom.accent === '#dd3366' && advDom.tabsAttr === 'pill' && advDom.fontAttr === 'rounded' && /Trebuchet/.test(advDom.fontVar),
    JSON.stringify({ al, advDom }));

  await js(`document.querySelector('.ts-preset[data-preset="midnight-ocean"]').click()`);
  await sleep(500);
  const darkPrefs = await js('window.aerosurf.getPrefs()');
  const darkDom = await js(`(() => {
    const r = document.documentElement;
    return {
      theme: r.getAttribute('data-theme'), darkStudio: r.getAttribute('data-studio-dark'), glass: r.style.getPropertyValue('--studio-glass'),
      themeSelect: (document.getElementById('settings-theme') || {}).value || '',
    };
  })()`);
  const dl = darkPrefs.appearance.studio;
  record('Dark preset switches to Midnight and applies dark glass',
    darkPrefs.appearance.theme === 'midnight' && dl.preset === 'midnight-ocean' && dl.glass === '#16324f' && dl.tabs === 'flat' &&
    darkDom.theme === 'midnight' && darkDom.darkStudio === 'on' && /22, 50, 79, 0\.86/.test(darkDom.glass) && darkDom.themeSelect === 'midnight',
    JSON.stringify({ dl, darkDom }));

  await js(`document.querySelector('.ts-preset[data-preset="vista-sky"]').click()`);
  await sleep(450);
  await js(`(() => {
    const glass = document.getElementById('ts-glass'); glass.value = '#123456'; glass.dispatchEvent(new Event('change', { bubbles: true }));
    const name = document.getElementById('ts-theme-name'); name.value = 'Ocean Test';
    document.getElementById('ts-save-theme-btn').click();
  })()`);
  await sleep(500);
  const savedPrefs = await js('window.aerosurf.getPrefs()');
  const savedUi = await js(`(() => ({
    rows: document.querySelectorAll('.ts-saved-row').length,
    names: [...document.querySelectorAll('.ts-saved-row .ts-saved-name')].map((e) => e.textContent),
    msg: (document.getElementById('ts-theme-msg') || {}).textContent || '',
  }))()`);
  const savedList = savedPrefs.appearance.studio.savedThemes || [];
  record('Theme Studio saves a custom theme',
    savedList.length === 1 && savedList[0].name === 'Ocean Test' && savedList[0].values.glass === '#123456' && savedList[0].theme === 'vista-sky' && /^saved:/.test(savedPrefs.appearance.studio.preset) &&
    savedUi.rows === 1 && savedUi.names[0] === 'Ocean Test' && /Saved/.test(savedUi.msg),
    JSON.stringify({ savedList, savedUi }));

  await js(`document.querySelector('.ts-preset[data-preset="mint-breeze"]').click()`);
  await sleep(400);
  await js(`document.querySelector('[data-saved-apply]').click()`);
  await sleep(450);
  const reapplied = await js('window.aerosurf.getPrefs()');
  const savedDom = await js(`(() => ({ active: !!document.querySelector('.ts-saved-row.active'), glass: (document.getElementById('ts-glass') || {}).value || '' }))()`);
  await js(`document.querySelector('[data-saved-delete]').click()`);
  await sleep(500);
  const afterDelete = await js('window.aerosurf.getPrefs()');
  record('Theme Studio re-applies and deletes a saved theme',
    reapplied.appearance.studio.glass === '#123456' && /^saved:/.test(reapplied.appearance.studio.preset) && savedDom.active && savedDom.glass === '#123456' &&
    (afterDelete.appearance.studio.savedThemes || []).length === 0 && afterDelete.appearance.studio.preset === 'custom',
    JSON.stringify({ glass: reapplied.appearance.studio.glass, preset: reapplied.appearance.studio.preset, savedDom, left: (afterDelete.appearance.studio.savedThemes || []).length, afterPreset: afterDelete.appearance.studio.preset }));

  await js(`document.getElementById('ts-copy-theme-btn').click()`);
  await sleep(500);
  const exported = await js(`(() => { const area = document.getElementById('ts-theme-import'); return { text: area ? area.value : '', msg: (document.getElementById('ts-theme-msg') || {}).textContent || '' }; })()`);
  let exportOk = false;
  try {
    const parsedExport = JSON.parse(exported.text);
    exportOk = !!parsedExport && parsedExport.app === 'Portalicious Theme Studio' && /#123456/.test(JSON.stringify(parsedExport.values));
  } catch {}
  await js(`(() => {
    const area = document.getElementById('ts-theme-import');
    area.value = JSON.stringify({ app: 'Portalicious Theme Studio', version: 1, name: 'Imported Aurora', baseTheme: 'vista-sky', values: { glass: '#00aa88', tabColor: '#33ccaa', accent: '#008866', ignoredField: 'skip me', toolbar: 'glass', wallpaper: 'aero-sky.svg', tabs: 'pill', font: 'rounded', radius: 18, blur: 26, opacity: 0.8 } });
    document.getElementById('ts-theme-name').value = 'Imported Aurora';
    document.getElementById('ts-import-btn').click();
  })()`);
  await sleep(500);
  const imported = await js('window.aerosurf.getPrefs()');
  const impList = imported.appearance.studio.savedThemes || [];
  const impDom = await js(`(() => ({ rows: document.querySelectorAll('.ts-saved-row').length, glass: (document.getElementById('ts-glass') || {}).value || '', active: !!document.querySelector('.ts-saved-row.active') }))()`);
  record('Theme Studio copies and imports theme JSON',
    exported.text.length > 40 && exportOk && /copied|ready|box below/i.test(exported.msg) &&
    impList.some((t) => t.name === 'Imported Aurora' && t.values.glass === '#00aa88' && t.values.tabs === 'pill') &&
    imported.appearance.studio.glass === '#00aa88' && imported.appearance.studio.accent === '#008866' && /^saved:/.test(imported.appearance.studio.preset) && impDom.rows >= 1 && impDom.glass === '#00aa88' && impDom.active,
    JSON.stringify({ exportedMsg: exported.msg, exportOk, impList: impList.map((t) => t.name), glass: imported.appearance.studio.glass, preset: imported.appearance.studio.preset, impDom }));

  await js(`(() => { document.getElementById('ts-home-tint-btn').click(); document.getElementById('ts-home-wall-btn').click(); })()`);
  await sleep(500);
  const homeTogglesPrefs = await js('window.aerosurf.getPrefs()');
  const homeBtnText = await js(`(() => ({ tint: (document.getElementById('ts-home-tint-btn') || {}).textContent || '', wall: (document.getElementById('ts-home-wall-btn') || {}).textContent || '' }))()`);
  const beforeRandom = homeTogglesPrefs.appearance.studio.preset;
  await js(`document.getElementById('ts-random-btn').click()`);
  await sleep(450);
  const afterRandom = await js('window.aerosurf.getPrefs()');
  const randomPresetIds = ['vista-sky', 'win7-aero', 'aqua-glass', 'lagoon-gloss', 'mint-breeze', 'sakura-soda', 'sunset-chrome', 'golden-hour', 'aurora', 'candy-cloud', 'classic-silver', 'midnight-ocean', 'midnight-aurora', 'graphite-frost'];
  record('Theme Studio home toggles and Surprise me work',
    homeTogglesPrefs.appearance.studio.homeTint === false && homeTogglesPrefs.appearance.studio.applyHomeWallpaper === true &&
    /Off/.test(homeBtnText.tint) && /On/.test(homeBtnText.wall) && beforeRandom !== afterRandom.appearance.studio.preset && randomPresetIds.includes(afterRandom.appearance.studio.preset),
    JSON.stringify({ tint: homeTogglesPrefs.appearance.studio.homeTint, wall: homeTogglesPrefs.appearance.studio.applyHomeWallpaper, homeBtnText, before: beforeRandom, after: afterRandom.appearance.studio.preset }));

  await js(`document.getElementById('ts-reset-btn').click()`);
  await sleep(450);

  // ---- 3. READER MODE ----
  await js(`window.aerosurf.switchTab(${articleTab.id})`);
  await sleep(700);
  const openedReader = await openMenu('Reader Mode');
  const readerReady = await waitFor(`(() => {
    const paper = document.getElementById('reader-paper');
    return !!paper && document.querySelectorAll('#reader-paper p').length >= 2;
  })()`);
  const readerInfo = await js(`(() => {
    const paper = document.getElementById('reader-paper');
    const panel = document.getElementById('extra-reader');
    return {
      open: !!panel && !panel.classList.contains('hidden'),
      title: (paper.querySelector('h1') || {}).textContent || '',
      paragraphs: paper.querySelectorAll('p').length,
      text: paper.innerText,
      controls: !!(document.getElementById('rd-size') && document.getElementById('rd-family') && document.getElementById('rd-spacing') && document.getElementById('rd-theme')),
    };
  })()`);
  record('Reader Mode extracts the article and removes ads and navigation',
    openedReader && readerReady && readerInfo.open && readerInfo.title === 'Reader Test Article' &&
    readerInfo.paragraphs >= 4 && readerInfo.controls &&
    !/Buy now/.test(readerInfo.text) && !/Home About Contact/.test(readerInfo.text) && !/Footer links/.test(readerInfo.text),
    JSON.stringify({ openedReader, readerReady, title: readerInfo.title, paragraphs: readerInfo.paragraphs, controls: readerInfo.controls }));

  await js(`(() => {
    const size = document.getElementById('rd-size'); size.value = '24'; size.dispatchEvent(new Event('change', { bubbles: true }));
    const fam = document.getElementById('rd-family'); fam.value = 'sans'; fam.dispatchEvent(new Event('change', { bubbles: true }));
    const spacing = document.getElementById('rd-spacing'); spacing.value = '2.2'; spacing.dispatchEvent(new Event('change', { bubbles: true }));
    const theme = document.getElementById('rd-theme'); theme.value = 'sepia'; theme.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(300);
  const readerStyled = await js(`(() => {
    const paper = document.getElementById('reader-paper');
    return {
      fontSize: paper.style.fontSize,
      lineHeight: paper.style.lineHeight,
      sans: paper.classList.contains('reader-sans'),
      sepia: paper.classList.contains('reader-sepia'),
    };
  })()`);
  record('Reader Mode changes text size, font, spacing and background',
    readerStyled.fontSize === '24px' && readerStyled.lineHeight === '2.2' && readerStyled.sans && readerStyled.sepia,
    JSON.stringify(readerStyled));
  await js(`document.getElementById('rd-done-btn').click()`);
  await sleep(300);

  // ---- 4. TASK MANAGER ----
  await js(`window.aerosurf.createTab(${JSON.stringify(baseUrl + '/extra')}, true)`);
  await sleep(1800);
  const tabsBeforeTm = await js('window.aerosurf.getTabState()');
  const openedTasks = await openMenu('Task Manager...');
  await sleep(900);
  const taskInfo = await js(`(() => {
    const panel = document.getElementById('extra-tasks');
    const rows = [...document.querySelectorAll('#extra-tasks-body .tm-table tr[data-tab-row]')];
    return {
      open: !!panel && !panel.classList.contains('hidden'),
      rows: rows.length,
      summary: (document.querySelector('#extra-tasks-body .tm-summary') || {}).innerText || '',
      hasMemory: /KB|MB|GB|B/.test((document.querySelector('#extra-tasks-body .tm-meter') ? document.querySelector('#extra-tasks-body').innerText : '')),
      extensionsHeading: /Extensions/.test(document.getElementById('extra-tasks-body').innerText),
      extraRow: rows.some((r) => /extra/.test(r.innerText)),
    };
  })()`);
  record('Task Manager lists tabs with memory and CPU and an extensions section',
    openedTasks && taskInfo.open && taskInfo.rows >= 2 && taskInfo.extraRow && taskInfo.hasMemory && taskInfo.extensionsHeading &&
    /browser processes/.test(taskInfo.summary),
    JSON.stringify(taskInfo));

  const closedByTaskManager = await js(`(() => {
    const rows = [...document.querySelectorAll('#extra-tasks-body tr[data-tab-row]')];
    const row = rows.find((r) => r.innerText.includes('/extra'));
    const btn = row ? row.querySelector('[data-tm-close]') : null;
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  await sleep(1200);
  const tabsAfterTm = await js('window.aerosurf.getTabState()');
  record('Task Manager Close tab closes that tab',
    closedByTaskManager === true && tabsAfterTm.tabs.length === tabsBeforeTm.tabs.length - 1 &&
    !tabsAfterTm.tabs.some((t) => String(t.url || '').includes('/extra')),
    JSON.stringify({ before: tabsBeforeTm.tabs.length, after: tabsAfterTm.tabs.length }));

  // ---- 5. DOWNLOADS (filters, speed, pause/resume) ----
  await js(`window.aerosurf.createTab(${JSON.stringify(baseUrl + '/download.bin')}, true)`);
  await sleep(1100);
  const openedDl = await openMenu('Downloads...');
  const dlRowShown = await waitFor(`!!document.querySelector('#downloads-list .dl-row')`, 20, 200);
  await sleep(300);
  const dlProgress = await js(`(() => {
    const row = document.querySelector('#downloads-list .dl-row');
    return {
      open: !document.getElementById('downloads-panel').classList.contains('hidden'),
      name: row ? (row.querySelector('.dl-name') || {}).textContent : '',
      meta: row ? (row.querySelector('.dl-meta') || {}).textContent : '',
      hasBar: !!(row && row.querySelector('.dl-bar')),
      hasPause: !!(row && [...row.querySelectorAll('button')].find((b) => b.textContent === 'Pause')),
    };
  })()`);
  record('Downloads panel shows progress, speed and file type while downloading',
    openedDl && dlRowShown && dlProgress.open && dlProgress.name === 'portalicious-test-file.zip' &&
    /Downloading/.test(dlProgress.meta) && dlProgress.meta.includes('/s') && /Archives/.test(dlProgress.meta) &&
    dlProgress.hasBar && dlProgress.hasPause,
    JSON.stringify(dlProgress));

  const paused = await js(`(() => {
    const row = document.querySelector('#downloads-list .dl-row');
    const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent === 'Pause') : null;
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  await sleep(700);
  const dlPaused = await js(`(() => {
    const row = document.querySelector('#downloads-list .dl-row');
    return {
      meta: row ? (row.querySelector('.dl-meta') || {}).textContent : '',
      hasResume: !!(row && [...row.querySelectorAll('button')].find((b) => b.textContent === 'Resume')),
    };
  })()`);
  record('Download Pause pauses and offers Resume',
    paused && /Paused/.test(dlPaused.meta) && dlPaused.hasResume, JSON.stringify(dlPaused));
  await js(`(() => {
    const row = document.querySelector('#downloads-list .dl-row');
    const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent === 'Resume') : null;
    if (btn) btn.click();
  })()`);
  await sleep(500);

  const dlDone = await waitFor(`(() => {
    const row = document.querySelector('#downloads-list .dl-row');
    return !!row && /Completed/.test((row.querySelector('.dl-meta') || {}).textContent || '');
  })()`, 60, 300);
  record('Resumed download finishes', !!dlDone);

  await js(`(() => {
    const search = document.getElementById('downloads-search');
    search.value = 'zzz-no-file';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(250);
  const dlNoMatch = await js(`(() => ({
    rows: document.querySelectorAll('#downloads-list .dl-row').length,
    text: document.getElementById('downloads-list').innerText,
  }))()`);
  await js(`(() => {
    const search = document.getElementById('downloads-search');
    search.value = 'portalicious-test';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(250);
  const dlMatch = await js(`document.querySelectorAll('#downloads-list .dl-row').length`);
  await js(`(() => {
    const search = document.getElementById('downloads-search');
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const cat = document.getElementById('downloads-category');
    cat.value = 'Documents';
    cat.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(250);
  const dlWrongCat = await js(`document.querySelectorAll('#downloads-list .dl-row').length`);
  await js(`(() => {
    const cat = document.getElementById('downloads-category');
    cat.value = 'Archives';
    cat.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(250);
  const dlRightCat = await js(`document.querySelectorAll('#downloads-list .dl-row').length`);
  record('Downloads search and file-type filter work',
    dlNoMatch.rows === 0 && /No downloads match/.test(dlNoMatch.text) && dlMatch === 1 &&
    dlWrongCat === 0 && dlRightCat === 1,
    JSON.stringify({ dlNoMatch, dlMatch, dlWrongCat, dlRightCat }));

  // ---- 6. SESSIONS ----
  await js(`window.aerosurf.switchTab(${articleTab.id})`);
  await sleep(500);
  const tabsBeforeSession = await js('window.aerosurf.getTabState()');
  const openedSessions = await openMenu('Sessions...');
  await sleep(500);
  const sessSaved = await js(`(() => {
    const name = document.getElementById('sess-name');
    name.value = 'Check Session';
    document.getElementById('sess-save-btn').click();
    return true;
  })()`);
  await sleep(900);
  const sessListAfterSave = await js(`(() => {
    const row = document.querySelector('#sess-list .sess-row');
    return {
      open: !document.getElementById('extra-sessions').classList.contains('hidden'),
      rows: document.querySelectorAll('#sess-list .sess-row').length,
      name: row ? (row.querySelector('.sess-name') || {}).textContent : '',
      meta: row ? (row.querySelector('.sess-meta') || {}).textContent : '',
      hasRestoreLast: !!document.getElementById('sess-restore-last-btn'),
    };
  })()`);
  record('Session Manager saves the current tabs under a name',
    openedSessions && sessSaved && sessListAfterSave.open && sessListAfterSave.rows === 1 &&
    sessListAfterSave.name === 'Check Session' && /[0-9]+ tabs?/.test(sessListAfterSave.meta) && sessListAfterSave.hasRestoreLast,
    JSON.stringify(sessListAfterSave));

  await js(`(() => {
    const row = document.querySelector('#sess-list .sess-row');
    const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent === 'Restore') : null;
    if (btn) btn.click();
  })()`);
  await sleep(2200);
  const tabsAfterRestore = await js('window.aerosurf.getTabState()');
  const sessClosed = await js(`document.getElementById('extra-sessions').classList.contains('hidden')`);
  record('Session Restore opens the saved tabs again',
    tabsAfterRestore.tabs.length > tabsBeforeSession.tabs.length && sessClosed === true,
    JSON.stringify({ before: tabsBeforeSession.tabs.length, after: tabsAfterRestore.tabs.length, closed: sessClosed }));

  await openMenu('Sessions...');
  await sleep(500);
  await js(`(() => {
    const row = document.querySelector('#sess-list .sess-row');
    const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent === 'Delete') : null;
    if (btn) btn.click();
  })()`);
  await sleep(600);
  const sessAfterDelete = await js(`document.querySelectorAll('#sess-list .sess-row').length`);
  record('Session Delete removes the saved session', sessAfterDelete === 0, String(sessAfterDelete));

  // ---- 7. PRIVACY DASHBOARD ----
  await js(`window.aerosurf.switchTab(${articleTab.id})`);
  await sleep(400);
  const openedPrivacy = await openMenu('Privacy Dashboard...');
  const privacyLoaded = await waitFor(`document.querySelectorAll('#privacy-list .pv-row').length > 0`, 20, 250);
  await js(`(() => {
    const input = document.getElementById('privacy-add-origin');
    input.value = 'https://example.com';
    document.getElementById('privacy-add-btn').click();
  })()`);
  await sleep(900);
  const privacyRows = await js(`(() => {
    const rows = [...document.querySelectorAll('#privacy-list .pv-row')];
    const example = rows.find((r) => /example\\.com/.test(r.querySelector('.pv-site').textContent));
    return {
      open: !document.getElementById('extra-privacy').classList.contains('hidden'),
      count: rows.length,
      hasOriginSite: rows.some((r) => /127\\.0\\.0\\.1/.test(r.querySelector('.pv-site').textContent)),
      example: !!example,
      perms: example ? example.querySelectorAll('select[data-perm]').length : 0,
      labels: example ? [...example.querySelectorAll('.pv-perm')].map((p) => p.textContent).join(' ') : '',
    };
  })()`);
  record('Privacy Dashboard lists open sites and added sites with permission controls',
    openedPrivacy && privacyLoaded && privacyRows.open && privacyRows.hasOriginSite && privacyRows.example &&
    privacyRows.perms === 4 && /Camera/.test(privacyRows.labels) && /Microphone/.test(privacyRows.labels) &&
    /Location/.test(privacyRows.labels) && /Notifications/.test(privacyRows.labels),
    JSON.stringify(privacyRows));

  await js(`(() => {
    const row = [...document.querySelectorAll('#privacy-list .pv-row')].find((r) => /example\\.com/.test(r.querySelector('.pv-site').textContent));
    const sel = row ? row.querySelector('select[data-perm="camera"]') : null;
    if (!sel) return;
    sel.value = 'deny';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(600);
  const privacyPrefs = await js('window.aerosurf.getPrefs()');
  const examplePerms = privacyPrefs.privacy && privacyPrefs.privacy.permissions && privacyPrefs.privacy.permissions['https://example.com'];
  record('Privacy Dashboard saves a per-site permission',
    !!examplePerms && examplePerms.camera === 'deny', JSON.stringify(examplePerms));

  await js(`(() => {
    const row = [...document.querySelectorAll('#privacy-list .pv-row')].find((r) => /example\\.com/.test(r.querySelector('.pv-site').textContent));
    const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent === 'Forget site') : null;
    if (btn) btn.click();
  })()`);
  await sleep(900);
  const privacyAfterForget = await js(`(() => ({
    siteGone: ![...document.querySelectorAll('#privacy-list .pv-row')].some((r) => /example\\.com/.test(r.querySelector('.pv-site').textContent)),
    hasClearCookies: [...document.querySelectorAll('#privacy-list .pv-row button')].some((b) => b.textContent === 'Clear cookies'),
  }))()`);
  record('Privacy Dashboard Forget site removes the site and Clear cookies exists',
    privacyAfterForget.siteGone && privacyAfterForget.hasClearCookies, JSON.stringify(privacyAfterForget));

  // ---- 8. AERO GADGETS ----
  await sleep(300);
  const openedGadgets = await openMenu('Aero Gadgets...');
  await sleep(700);
  const gadgetUi = await js(`(() => {
    const body = document.getElementById('extra-gadgets-body');
    return {
      open: !document.getElementById('extra-gadgets').classList.contains('hidden'),
      clock: !!document.getElementById('gadget-clock-time'),
      calendar: !!document.getElementById('gadget-calendar') && !!document.querySelector('#gadget-calendar .today'),
      weather: !!document.getElementById('gadget-weather') && !!document.getElementById('gadget-city') && !!document.getElementById('gadget-weather-btn'),
      notes: !!document.getElementById('gadget-notes'),
      system: !!document.getElementById('gadget-system'),
      toggles: body ? body.querySelectorAll('[data-gadget-toggle]').length : 0,
      clockText: (document.getElementById('gadget-clock-time') || {}).textContent || '',
    };
  })()`);
  record('Aero Gadgets shows clock, calendar, weather, notes and system cards',
    openedGadgets && gadgetUi.open && gadgetUi.clock && gadgetUi.calendar && gadgetUi.weather &&
    gadgetUi.notes && gadgetUi.system && gadgetUi.toggles === 5 && /[0-9]/.test(gadgetUi.clockText),
    JSON.stringify(gadgetUi));

  const systemRowsReady = await waitFor(`document.querySelectorAll('#gadget-system-out .gadget-kv').length >= 5`, 20, 200);
  await js(`(() => {
    const t = document.getElementById('gadget-notes');
    t.value = 'Buy milk and batteries';
    t.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(500);
  const gadgetPrefsSaved = await js('window.aerosurf.getPrefs()');
  const gPrefs = gadgetPrefsSaved.appearance && gadgetPrefsSaved.appearance.gadgets;
  record('Aero Gadgets fills system information and saves notes',
    !!systemRowsReady && !!gPrefs && gPrefs.notes === 'Buy milk and batteries',
    JSON.stringify({ systemRowsReady, notes: gPrefs && gPrefs.notes }));

  await js(`(() => {
    const box = document.querySelector('[data-gadget-toggle="clock"]');
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(400);
  const clockHidden = await js(`!document.getElementById('gadget-clock')`);
  await js(`(() => {
    const box = document.querySelector('[data-gadget-toggle="clock"]');
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await sleep(400);
  const clockBack = await js(`!!document.getElementById('gadget-clock')`);
  record('Aero Gadgets can hide and show a gadget', clockHidden === true && clockBack === true,
    JSON.stringify({ clockHidden, clockBack }));

  await js(`(() => {
    const input = document.getElementById('gadget-city');
    input.value = '';
    document.getElementById('gadget-weather-btn').click();
  })()`);
  await sleep(400);
  const weatherPrompt = await js(`(document.getElementById('gadget-weather-out') || {}).textContent || ''`);
  record('Weather gadget asks for a city when empty', /Type a city name/.test(weatherPrompt), JSON.stringify(weatherPrompt));

  // ---- 9. BOOKMARKS MANAGER ----
  const openedBm = await openMenu('Bookmarks Manager...');
  await sleep(700);
  const bmUi = await js(`(() => {
    const panel = document.getElementById('extra-bookmarks');
    return {
      open: !!panel && !panel.classList.contains('hidden'),
      rows: document.querySelectorAll('#bm-tree .bm-m-row').length,
      folders: [...document.querySelectorAll('#bm-tree .bm-m-row.folder')].map((r) => r.dataset.bmTitle),
      icons: document.querySelectorAll('#bm-tree img.bm-m-icon').length,
      search: !!document.getElementById('bm-search'),
      exportBtn: !!document.getElementById('bm-export-btn'),
      importBtn: !!document.getElementById('bm-import-btn'),
      topZone: !!document.getElementById('bm-top-zone'),
    };
  })()`);
  record('Bookmarks Manager lists folders and links with icons, search, import/export',
    openedBm && bmUi.open && bmUi.rows >= 5 && bmUi.folders.includes('News') && bmUi.folders.includes('Popular') &&
    bmUi.icons >= 1 && bmUi.search && bmUi.exportBtn && bmUi.importBtn && bmUi.topZone,
    JSON.stringify(bmUi));

  await js(`(() => {
    const f = document.getElementById('bm-new-folder');
    f.value = 'Projects';
    document.getElementById('bm-add-folder-btn').click();
  })()`);
  await sleep(400);
  const folderAdded = await js(`[...document.querySelectorAll('#bm-tree .bm-m-row.folder')].some((r) => r.dataset.bmTitle === 'Projects')`);
  record('Bookmarks Manager adds a new folder', folderAdded === true);

  await js(`(() => {
    const folderRows = [...document.querySelectorAll('#bm-tree .bm-m-row.folder')];
    const folderIdx = folderRows.findIndex((r) => r.dataset.bmTitle === 'Projects');
    const sel = document.getElementById('bm-new-parent');
    const opt = [...sel.options].find((o) => /Projects/.test(o.textContent));
    sel.value = opt ? opt.value : '';
    document.getElementById('bm-new-title').value = 'Portalicious Docs';
    document.getElementById('bm-new-url').value = 'portalicious.example/docs';
    document.getElementById('bm-add-bookmark-btn').click();
  })()`);
  await sleep(500);
  const bmSaved = await js(`(() => {
    const list = JSON.parse(localStorage.getItem('aerosurf_bookmarks_v3') || '[]');
    const projects = list.find((b) => b.folder && b.title === 'Projects');
    return {
      inFolder: !!(projects && projects.items.some((i) => i.title === 'Portalicious Docs' && i.url === 'https://portalicious.example/docs')),
      title: projects ? projects.items.map((i) => i.title).join(',') : '',
    };
  })()`);
  record('Bookmarks Manager adds a bookmark inside a folder',
    bmSaved.inFolder === true, JSON.stringify(bmSaved));

  await js(`(() => {
    document.getElementById('bm-new-title').value = 'Drag Me';
    document.getElementById('bm-new-url').value = 'https://example.com/drag';
    document.getElementById('bm-new-parent').value = '';
    document.getElementById('bm-add-bookmark-btn').click();
  })()`);
  await sleep(500);
  const dragged = await js(`(() => {
    const src = [...document.querySelectorAll('#bm-tree .bm-m-row')].find((r) => !r.classList.contains('folder') && r.dataset.bmTitle === 'Drag Me');
    const target = [...document.querySelectorAll('#bm-tree .bm-m-row.folder')].find((r) => r.dataset.bmTitle === 'News');
    if (!src || !target) return { ok: false, reason: 'row not found' };
    const dt = new DataTransfer();
    src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    src.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
    const list = JSON.parse(localStorage.getItem('aerosurf_bookmarks_v3') || '[]');
    const news = list.find((b) => b.folder && b.title === 'News');
    return {
      ok: !!(news && news.items.some((i) => i.title === 'Drag Me')),
      childRow: [...document.querySelectorAll('#bm-tree .bm-m-children .bm-m-row')].some((r) => r.dataset.bmTitle === 'Drag Me'),
    };
  })()`);
  record('Bookmarks Manager drag and drop moves a bookmark into a folder',
    dragged.ok === true && dragged.childRow === true, JSON.stringify(dragged));

  await js(`(() => {
    document.getElementById('bm-add-folder-btn').click();
  })()`);
  await sleep(300);
  await js(`(() => {
    const search = document.getElementById('bm-search');
    search.value = 'Drag Me';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(400);
  const bmSearch = await js(`(() => {
    const titles = [...document.querySelectorAll('#bm-tree .bm-m-row')].map((r) => r.dataset.bmTitle);
    return { titles };
  })()`);
  await js(`(() => {
    const search = document.getElementById('bm-search');
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(300);
  const bmCleared = await js(`[...document.querySelectorAll('#bm-tree .bm-m-row')].length`);
  record('Bookmarks Manager search filters the list',
    bmSearch.titles.includes('Drag Me') && bmSearch.titles.includes('News') &&
    !bmSearch.titles.includes('Apple') && bmCleared > bmSearch.titles.length,
    JSON.stringify({ found: bmSearch.titles, cleared: bmCleared }));

  await js(`(() => {
    const row = [...document.querySelectorAll('#bm-tree .bm-m-row')].find((r) => !r.classList.contains('folder') && r.dataset.bmTitle === 'Drag Me');
    const btn = row ? [...row.querySelectorAll('button')].find((b) => b.textContent === 'Delete') : null;
    if (btn) btn.click();
  })()`);
  await sleep(400);
  const bmDeleted = await js(`![...document.querySelectorAll('#bm-tree .bm-m-row')].some((r) => r.dataset.bmTitle === 'Drag Me')`);
  record('Bookmarks Manager Delete removes a bookmark', bmDeleted === true);

  // ---- 10. AUTOMATIC UPDATES ----
  const openedUpdates = await openMenu('Check for Updates...');
  await sleep(700);
  const upUi = await js(`(() => ({
    open: !document.getElementById('extra-updates').classList.contains('hidden'),
    version: (document.querySelector('#extra-updates-body .up-current') || {}).textContent || '',
    feed: !!document.getElementById('up-feed'),
    auto: !!document.getElementById('up-auto-btn'),
    check: !!document.getElementById('up-check-btn'),
    download: !!document.getElementById('up-download-btn'),
  }))()`);
  record('Updates panel shows current version and feed controls',
    openedUpdates && upUi.open && /Portalicious/.test(upUi.version) && upUi.feed && upUi.auto && upUi.check && upUi.download,
    JSON.stringify(upUi));

  await js(`(() => {
    const feed = document.getElementById('up-feed');
    feed.value = ${JSON.stringify(baseUrl + '/update.json')};
    document.getElementById('up-check-btn').click();
  })()`);
  const upFound = await waitFor(`(() => {
    const s = document.getElementById('up-status');
    return !!s && /Version 999[.]0[.]0 is available/.test(s.textContent || '');
  })()`, 30, 250);
  const upPending = await js(`(() => ({
    notes: (document.getElementById('up-notes') || {}).textContent || '',
    hasDownload: !!(document.getElementById('up-download-btn') && !document.getElementById('up-download-btn').disabled),
    hasSkip: !!document.getElementById('up-skip-btn'),
  }))()`);
  const upPrefs = await js('window.aerosurf.getPrefs()');
  record('Update check finds a new version and shows its release notes',
    !!upFound && /Test release notes for Portalicious 999[.]0[.]0/.test(upPending.notes) && upPending.hasDownload && upPending.hasSkip &&
    upPrefs.updates && upPrefs.updates.feedUrl === baseUrl + '/update.json',
    JSON.stringify({ upFound, upPending, feedUrl: upPrefs.updates && upPrefs.updates.feedUrl }));

  await js(`document.getElementById('up-download-btn').click()`);
  const upVerified = await waitFor(`(() => {
    const s = document.getElementById('up-status');
    const badge = document.getElementById('up-downloaded-badge');
    return !!s && /verified/i.test(s.textContent || '') && !!badge && /Downloaded/.test(badge.textContent || '');
  })()`, 30, 250);
  const upInstall = await js(`(() => ({
    installEnabled: !!(document.getElementById('up-install-btn') && !document.getElementById('up-install-btn').disabled),
    status: (document.getElementById('up-status') || {}).textContent || '',
    badge: (document.getElementById('up-downloaded-badge') || {}).textContent || '',
  }))()`);
  record('Update download is checked with SHA-256 and unlocks Install',
    !!upVerified && upInstall.installEnabled && /verified/i.test(upInstall.status) && /Downloaded/.test(upInstall.badge),
    JSON.stringify(upInstall));

  await js(`window.aerosurf.updatesStatus().then((s) => window.__upStatus = s)`);
  await sleep(300);
  const upStatus = await js(`window.__upStatus`);
  record('Downloaded update file exists and has a verified path',
    !!upStatus && upStatus.downloaded === true && !!upStatus.downloadedPath && fs.existsSync(upStatus.downloadedPath),
    JSON.stringify({ downloaded: upStatus && upStatus.downloaded, path: upStatus && upStatus.downloadedPath }));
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
  }, 180000);
  if (guard.unref) guard.unref();
});
