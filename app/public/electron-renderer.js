(() => {
  'use strict';

  const STORAGE_KEYS = {
    BOOKMARKS: 'aerosurf_bookmarks_v3',
    SETTINGS: 'aerosurf_settings_v3',
  };

  const DEFAULT_BOOKMARKS = [
    { title: 'Apple', url: 'https://www.apple.com' },
    { title: 'Yahoo!', url: 'https://www.yahoo.com' },
    { title: 'Google Maps', url: 'https://maps.google.com' },
    { title: 'YouTube', url: 'https://www.youtube.com' },
    { title: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Frutiger_Aero' },
    {
      title: 'News',
      folder: true,
      items: [
        { title: 'Hacker News', url: 'https://news.ycombinator.com' },
        { title: 'NPR News', url: 'https://text.npr.org' },
        { title: 'BBC News', url: 'https://www.bbc.com/news' },
      ],
    },
    {
      title: 'Popular',
      folder: true,
      items: [
        { title: 'AeroHome', url: 'aero://home' },
        { title: 'MDN Web Docs', url: 'https://developer.mozilla.org' },
        { title: 'Example.com', url: 'https://example.com' },
      ],
    },
  ];

  const THEMES = [
    { id: 'vista-sky', label: 'Light — Vista Sky' },
    { id: 'win7-aero', label: 'Windows 7 — Aero' },
    { id: 'win7-basic', label: 'Windows 7 — Basic' },
    { id: 'midnight', label: 'Dark — Midnight' },
  ];

  const SEARCH_ENGINES = {
    google: { name: 'Google', template: 'https://www.google.com/search?q=' },
    duckduckgo: { name: 'DuckDuckGo', template: 'https://duckduckgo.com/?q=' },
    bing: { name: 'Bing', template: 'https://www.bing.com/search?q=' },
    wikipedia: { name: 'Wikipedia', template: 'https://en.wikipedia.org/w/index.php?search=' },
  };

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  const prefs = {
    general: { homepage: 'aero://home', searchEngine: 'google', startupSound: true, uiSounds: true, suggestEnabled: true },
    appearance: {
      theme: 'vista-sky', bubbles: true, waterTouch: true, liteMode: false,
      studio: {
        glass: '#bfe6ff', opacity: 0.85, tabColor: '#7fc8f5', accent: '#1a96e8', toolbar: 'glass', wallpaper: '',
        customWallpaper: '', customWallpaperName: '', wallpaperDim: 0, wallpaperBlur: 0, blur: 18, saturation: 140,
        gloss: 70, radius: 10, shadow: 60, tabs: 'glossy', font: 'segoe', preset: 'vista-sky',
        homeTint: true, applyHomeWallpaper: false, savedThemes: [],
      },
      gadgets: { clock: true, calendar: true, weather: true, notes: true, system: true, city: '', notes: '' },
    },
    tabGroups: { groups: [], collapsed: [] },
    privacy: { sites: [], permissions: {} },
    updates: { feedUrl: '', autoCheck: true, skippedVersion: '', lastCheck: 0 },
    shield: { enabled: true, strictness: 'full', pausedSites: [], cosmeticFilters: true, blockedAllTime: 0 },
  };
  let system = { version: '3.0.0', electron: '', chrome: '', windows: '', osName: '', platform: '', legacy: false, gpu: null };

  let bookmarks = loadJSON(STORAGE_KEYS.BOOKMARKS, DEFAULT_BOOKMARKS);

  // DOM refs
  const tabStrip = document.getElementById('tab-strip');
  const newTabBtn = document.getElementById('new-tab-btn');
  const backBtn = document.getElementById('back-btn');
  const forwardBtn = document.getElementById('forward-btn');
  const reloadBtn = document.getElementById('reload-btn');
  const omniboxForm = document.getElementById('omnibox-form');
  const addressInput = document.getElementById('address-input');
  const omniSuggest = document.getElementById('omni-suggest');
  const searchboxForm = document.getElementById('searchbox-form');
  const searchInput = document.getElementById('search-input');
  const searchEngineBtn = document.getElementById('search-engine-btn');
  const searchEngineMenu = document.getElementById('search-engine-menu');
  const pageMenuBtn = document.getElementById('page-menu-btn');
  const pageMenu = document.getElementById('page-menu');
  const bookmarkStarBtn = document.getElementById('bookmark-star-btn');
  const bookmarksBar = document.getElementById('bookmarks-bar');
  const progressBar = document.getElementById('progress-bar');
  const statusText = document.getElementById('status-text');
  const quickThemeBtn = document.getElementById('quick-theme-btn');
  const bubblesLayer = document.getElementById('bubbles-layer');
  const welcomeOverlay = document.getElementById('welcome-overlay');
  const startupAudio = document.getElementById('startup-audio');
  const shieldBtn = document.getElementById('shield-btn');
  const shieldBtnWrap = document.getElementById('shield-btn-wrap');
  const shieldBadge = document.getElementById('shield-badge');
  const shieldMenu = document.getElementById('shield-menu');
  const toastEl = document.getElementById('toast');

  function escapeHtml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function hostnameOf(url) {
    try {
      const u = new URL(url);
      return u.hostname;
    } catch {
      return '';
    }
  }

  function osLabel() {
    if (typeof system.osName === 'string' && system.osName) return system.osName;
    if (typeof system.windows === 'string' && system.windows) return system.windows;
    if (system.platform === 'linux') return 'Linux';
    if (system.platform === 'darwin') return 'macOS';
    return 'Windows';
  }

  function applyPlatformUi() {
    if (system.platform !== 'linux') return;
    const desc = document.querySelector('#welcome-opt-default p');
    if (desc) desc.textContent = 'Registers Portalicious as the default web browser on Linux.';
  }

  // ---- THEME / EFFECTS ----
  function applyTheme(themeId) {
    // Only Light and Dark exist now; anything older migrates to Light.
    const found = THEMES.find((t) => t.id === themeId) || THEMES[0];
    prefs.appearance.theme = found.id;
    document.documentElement.setAttribute('data-theme', found.id);
    if (quickThemeBtn) quickThemeBtn.textContent = `Theme: ${found.label}`;
    window.aerosurf.updatePrefs('appearance', { theme: found.id });
    if (typeof applyThemeStudio === 'function') applyThemeStudio();
  }

  function applyLiteMode(lite) {
    prefs.appearance.liteMode = !!lite;
    document.documentElement.setAttribute('data-perf', lite ? 'lite' : 'full');
    renderBubbles();
  }

  // A local file URL works on both the Electron 22 (Windows 7) and Electron 45
  // builds; encodeURI keeps spaces and non-ASCII folder names intact.
  function soundFileUrl(filePath) {
    const normalized = String(filePath).split('\\').join('/').replace(/^\/+/, '');
    return encodeURI('file:///' + normalized);
  }
  function applyStartupSound(customPath) {
    if (!startupAudio) return;
    startupAudio.src = customPath ? soundFileUrl(customPath) : 'startup.mp3';
  }

  // ---- FRUTIGER AERO INTERFACE SOUNDS ----
  // Small glass-and-water WAV files generated by scripts/build-aero-sounds.mjs.
  const AERO_SOUNDS = {
    click: 'sounds/click.wav',
    tab: 'sounds/tab.wav',
    newTab: 'sounds/newtab.wav',
    closeTab: 'sounds/closetab.wav',
    toast: 'sounds/toast.wav',
    assistant: 'sounds/assistant.wav',
    assistantClick: 'sounds/assistant-click.wav',
    download: 'sounds/download.wav',
    error: 'sounds/error.wav',
  };
  const AERO_SOUND_VOLUME = {
    click: 0.3, tab: 0.34, newTab: 0.45, closeTab: 0.4,
    toast: 0.5, assistant: 0.45, assistantClick: 0.46, download: 0.5, error: 0.4,
  };
  const aeroSoundCache = {};
  function preloadAeroSounds() {
    for (const [name, src] of Object.entries(AERO_SOUNDS)) {
      try {
        const audio = new Audio(src);
        audio.preload = 'auto';
        aeroSoundCache[name] = audio;
      } catch {}
    }
  }
  function playSound(name, volume) {
    if (prefs.general.uiSounds === false) return;
    const cached = aeroSoundCache[name];
    if (!cached) return;
    try {
      const node = cached.cloneNode(true);
      node.volume = typeof volume === 'number' ? volume : (AERO_SOUND_VOLUME[name] || 0.4);
      node.play().catch(() => {});
    } catch {}
  }
  preloadAeroSounds();

  // One click handler gives every button a soft glass tick. Tabs, the new-tab
  // button and tab close buttons get their own water sounds.
  document.addEventListener('click', (e) => {
    if (!e.target || !e.target.closest) return;
    // The chosen assistant (floating character or toolbar button) gets its own
    // bright glass-bubble hello sound.
    if (e.target.closest('.clippy, #rover-btn')) { playSound('assistantClick'); return; }
    const el = e.target.closest('button, .browser-tab, .bm-item, .settings-tab');
    if (!el || el.disabled) return;
    if (el.closest('#new-tab-btn')) { playSound('newTab'); return; }
    if (el.closest('.tab-close')) { playSound('closeTab'); return; }
    if (el.closest('.browser-tab')) { playSound('tab'); return; }
    if (el.closest('.win-close')) { playSound('closeTab', 0.32); return; }
    playSound('click');
  }, true);

  function renderBubbles() {
    bubblesLayer.innerHTML = '';
    if (!prefs.appearance.bubbles || prefs.appearance.liteMode) return;
    for (let i = 0; i < 14; i++) {
      const b = document.createElement('div');
      b.className = 'bubble';
      const size = 18 + Math.random() * 50;
      b.style.width = `${size}px`;
      b.style.height = `${size}px`;
      b.style.left = `${Math.random() * 100}%`;
      b.style.animationDuration = `${11 + Math.random() * 14}s`;
      b.style.animationDelay = `${-Math.random() * 18}s`;
      bubblesLayer.appendChild(b);
    }
  }

  // Decorative animation stops while the window is in the background. Window
  // occlusion detection is off (it caused input lag on Windows), so Chromium
  // cannot notice on its own and the bubbles would keep the GPU busy forever.
  function setWindowIdle(idle) {
    document.documentElement.dataset.idle = idle ? '1' : '0';
  }
  // ...and after a stretch with no input at all, so a browser left open on the
  // desk stops animating instead of keeping the GPU warm.
  let chromeIdleTimer = null;
  function touchActivity() {
    setWindowIdle(false);
    clearTimeout(chromeIdleTimer);
    chromeIdleTimer = setTimeout(() => setWindowIdle(true), 20000);
  }
  ['pointermove', 'pointerdown', 'keydown', 'wheel'].forEach((ev) => {
    window.addEventListener(ev, touchActivity, { passive: true });
  });
  window.addEventListener('blur', () => {
    clearTimeout(chromeIdleTimer);
    setWindowIdle(true);
  });
  window.addEventListener('focus', touchActivity);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) setWindowIdle(true); else touchActivity();
  });
  touchActivity();

  // ---- SAMSUNG WATER TOUCH (chrome surface, mirrors the homepage effect) ----
  let waterAudioCtx = null;
  let activeRipples = 0;
  function playWaterDrop() {
    if (prefs.appearance.liteMode) return;
    try {
      if (!waterAudioCtx) waterAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (waterAudioCtx.state === 'suspended') waterAudioCtx.resume();
      const now = waterAudioCtx.currentTime;
      const osc = waterAudioCtx.createOscillator();
      const gain = waterAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(390, now);
      osc.frequency.exponentialRampToValueAtTime(1180, now + 0.075);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.095);
      osc.connect(gain);
      gain.connect(waterAudioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    } catch {}
  }
  function spawnRipple(x, y) {
    if (prefs.appearance.liteMode || document.hidden || activeRipples >= 4) return;
    activeRipples++;
    const ripple = document.createElement('div');
    ripple.className = 'chrome-water-ripple';
    ripple.style.left = `${x}px`;
    ripple.style.top = `${y}px`;
    ripple.innerHTML = '<div class="cwr-ring cwr-1"></div><div class="cwr-ring cwr-2"></div>';
    document.body.appendChild(ripple);
    setTimeout(() => {
      ripple.remove();
      activeRipples--;
    }, 650);
  }
  window.addEventListener('pointerdown', (e) => {
    if (!prefs.appearance.waterTouch || prefs.appearance.liteMode) return;
    spawnRipple(e.clientX, e.clientY);
    playWaterDrop();
  }, { passive: true });

  // ---- TABS (diff-rendered) ----
  let currentTabs = [];
  let currentActiveTabId = null;
  const tabEls = new Map();

  // Favicon URLs are cached per host: re-requesting them every render was a
  // steady trickle of network work and image decoding while switching tabs.
  const faviconUrlCache = new Map();

  function faviconFor(tab) {
    if (tab.isAeroPage) {
      return '<img src="icon.png" alt="" style="width:14px;height:14px;object-fit:contain;display:block">';
    }
    try {
      const u = new URL(tab.url || '');
      if ((u.protocol === 'http:' || u.protocol === 'https:') && !prefs.appearance.liteMode) {
        let src = faviconUrlCache.get(u.hostname);
        if (!src) {
          src = 'https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(u.hostname);
          faviconUrlCache.set(u.hostname, src);
        }
        return '<img src="' + src + '" alt="" onerror="this.remove()" style="width:12px;height:12px;object-fit:contain;display:block">';
      }
    } catch (e) {}
    return '🌐';
  }

  let tabGroupDefs = [];
  let collapsedGroupNames = [];

  function groupColorByName(name) {
    const found = tabGroupDefs.find((g) => g && g.name === name);
    return (found && found.color) || '#3b82f6';
  }

  function renderTabGroupChips() {
    const bar = document.getElementById('tab-groups');
    if (!bar) return;
    bar.innerHTML = '';
    const names = [];
    tabGroupDefs.forEach((g) => {
      if (g && g.name && currentTabs.some((t) => t.group === g.name) && !names.includes(g.name)) names.push(g.name);
    });
    currentTabs.forEach((t) => {
      if (t.group && !names.includes(t.group)) names.push(t.group);
    });
    names.forEach((name) => {
      const count = currentTabs.filter((t) => t.group === name).length;
      const collapsed = collapsedGroupNames.includes(name);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'tab-group-chip' + (collapsed ? ' collapsed' : '');
      chip.title = (collapsed ? 'Click to expand' : 'Click to collapse') + ' the ' + name + ' group (' + count + (count === 1 ? ' tab)' : ' tabs)');
      chip.style.background = groupColorByName(name);
      chip.innerHTML = '<span class="tg-caret">' + (collapsed ? '&#9656;' : '&#9662;') + '</span><span>' + escapeHtml(name) + '</span><span>' + count + '</span>';
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        window.aerosurf.collapseTabGroup(name, !collapsed);
      });
      bar.appendChild(chip);
    });
  }

  function renderTabs(tabs, activeId, groups, collapsedGroups) {
    currentTabs = tabs;
    currentActiveTabId = activeId;
    if (Array.isArray(groups)) tabGroupDefs = groups;
    if (Array.isArray(collapsedGroups)) collapsedGroupNames = collapsedGroups;

    // Remove nodes for closed tabs
    const seen = new Set(tabs.map((t) => t.id));
    for (const [id, el] of tabEls) {
      if (!seen.has(id)) {
        el.remove();
        tabEls.delete(id);
      }
    }

    // Create/update existing nodes (no full innerHTML rebuild → cheap)
    let needsOrder = false;
    tabs.forEach((tab, idx) => {
      let el = tabEls.get(tab.id);
      if (!el) {
        el = document.createElement('div');
        el.setAttribute('role', 'tab');
        el.className = 'browser-tab';
        el.addEventListener('click', () => window.aerosurf.switchTab(tab.id));
        el.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openTabMenu(tab.id, e.clientX, e.clientY);
        });

        const groupMark = document.createElement('span');
        groupMark.className = 'tab-group-mark';

        const iconSpan = document.createElement('span');
        iconSpan.className = 'tab-favicon';

        const muteMark = document.createElement('span');
        muteMark.className = 'tab-mute-mark';
        muteMark.title = 'Tab muted';
        muteMark.innerHTML = '<svg viewBox="0 0 14 14" width="11" height="11" aria-hidden="true"><path d="M2 5.2h2.4L7.2 2.8v8.4L4.4 8.8H2z" fill="currentColor"/><path d="M9.3 5.2l3 3.2M12.3 5.2l-3 3.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

        const titleSpan = document.createElement('span');
        titleSpan.className = 'tab-title';

        const closeBtn = document.createElement('button');
        closeBtn.className = 'tab-close';
        closeBtn.innerHTML = '&times;';
        closeBtn.title = 'Close Tab';
        closeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          window.aerosurf.closeTab(tab.id);
        });

        el.append(groupMark, iconSpan, muteMark, titleSpan, closeBtn);
        tabEls.set(tab.id, el);
        needsOrder = true;
      }
      const icon = el.querySelector('.tab-favicon');
      const title = el.querySelector('.tab-title');
      const iconHtml = faviconFor(tab);
      if (icon.innerHTML !== iconHtml) icon.innerHTML = iconHtml;
      const titleText = tab.title || 'New Tab';
      if (title.textContent !== titleText) title.textContent = titleText;
      if (title.title !== tab.url) title.title = tab.url;
      const isActive = tab.id === activeId;
      if (el.classList.contains('active') !== isActive) el.classList.toggle('active', isActive);
      if (el.classList.contains('pinned') !== !!tab.pinned) el.classList.toggle('pinned', !!tab.pinned);
      if (el.classList.contains('muted') !== !!tab.muted) el.classList.toggle('muted', !!tab.muted);
      const hasGroup = !!tab.group;
      if (el.classList.contains('has-group') !== hasGroup) el.classList.toggle('has-group', hasGroup);
      if (hasGroup) {
        const groupColor = tab.groupColor || groupColorByName(tab.group);
        el.style.setProperty('--tab-group-color', groupColor);
        const mark = el.querySelector('.tab-group-mark');
        if (mark) mark.style.background = groupColor;
      } else {
        el.style.removeProperty('--tab-group-color');
      }
      const hiddenByGroup = !!(hasGroup && collapsedGroupNames.includes(tab.group));
      if (el.classList.contains('group-hidden') !== hiddenByGroup) el.classList.toggle('group-hidden', hiddenByGroup);
      el.title = (tab.pinned ? (tab.title || 'Pinned tab') : '');
      if (el.parentElement !== tabStrip || tabStrip.children[idx] !== el) needsOrder = true;
    });

    if (needsOrder) {
      tabs.forEach((tab) => tabStrip.appendChild(tabEls.get(tab.id)));
    }
    renderTabGroupChips();

    // Nav buttons + omnibox for the active tab
    const active = tabs.find((t) => t.id === activeId);
    if (active) {
      backBtn.disabled = !active.canGoBack;
      forwardBtn.disabled = !active.canGoForward;
      if (document.activeElement !== addressInput && addressInput.value !== active.url) {
        addressInput.value = active.url;
      }
      if (active.shieldCount > 0) {
        shieldBadge.textContent = active.shieldCount > 999 ? '999+' : String(active.shieldCount);
        shieldBadge.classList.add('visible');
      } else {
        shieldBadge.classList.remove('visible');
      }
    } else {
      shieldBadge.classList.remove('visible');
    }
  }

  function setStatus(msg) {
    // The status bar is gone; surface the same feedback as a toast instead.
    if (statusText) {
      statusText.textContent = msg;
      return;
    }
    const el = document.getElementById('toast');
    if (el && !el.classList.contains('visible')) showToast(msg);
  }

  // ---- BOOKMARKS BAR ----
  // Hiding the bar removes the whole strip (and with it all shortcuts); the
  // bookmarks themselves stay in storage, so switching it back on restores it.
  function applyBookmarksBar(show) {
    if (!bookmarksBar) return;
    bookmarksBar.style.display = show ? '' : 'none';
    requestAnimationFrame(syncChromeHeight);
  }

  function renderBookmarksBar() {
    bookmarksBar.innerHTML = '';

    const homeBtn = document.createElement('button');
    homeBtn.className = 'bm-icon-btn';
    homeBtn.title = 'Home';
    homeBtn.innerHTML = `<svg viewBox="0 0 16 16" width="12" height="12"><path d="M2 2h3v3H2zM6.5 2h3v3h-3zM11 2h3v3h-3zM2 6.5h3v3H2zM6.5 6.5h3v3h-3zM11 6.5h3v3h-3zM2 11h3v3H2zM6.5 11h3v3h-3zM11 11h3v3h-3z" fill="currentColor"/></svg>`;
    homeBtn.addEventListener('click', () => window.aerosurf.navigate(prefs.general.homepage || 'aero://home'));
    bookmarksBar.appendChild(homeBtn);

    bookmarks.forEach((bm) => {
      const wrap = document.createElement('div');
      wrap.className = 'bm-link-wrap';
      const btn = document.createElement('button');
      btn.className = 'bm-link';

      if (bm.folder && Array.isArray(bm.items)) {
        btn.innerHTML = `<span>${escapeHtml(bm.title)}</span><span class="caret-down">&#9662;</span>`;
        const menu = document.createElement('div');
        menu.className = 'dropdown-menu hidden';
        bm.items.forEach((sub) => {
          const item = document.createElement('button');
          item.className = 'dropdown-item';
          item.textContent = sub.title;
          item.addEventListener('click', (e) => {
            e.stopPropagation();
            closeAllDropdowns();
            window.aerosurf.navigate(sub.url);
          });
          menu.appendChild(item);
        });
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const wasHidden = menu.classList.contains('hidden');
          closeAllDropdowns();
          if (wasHidden) menu.classList.remove('hidden');
          syncChromeOverlay();
        });
        btn.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openBookmarkMenu(bm);
        });
        wrap.append(btn, menu);
      } else {
        btn.title = bm.url + '  (right-click for options)';
        if (bm.icon) {
          const icon = document.createElement('img');
          icon.className = 'bm-icon';
          icon.src = bm.icon;
          icon.alt = '';
          btn.appendChild(icon);
        }
        btn.appendChild(document.createTextNode(bm.title));
        btn.addEventListener('click', () => window.aerosurf.navigate(bm.url));
        btn.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openBookmarkMenu(bm);
        });
        wrap.appendChild(btn);
      }
      bookmarksBar.appendChild(wrap);
    });
  }

  function closeAllDropdowns() {
    document.querySelectorAll('.dropdown-menu').forEach((m) => m.classList.add('hidden'));
    document.querySelectorAll('.chrome-menu-btn').forEach((b) => b.classList.remove('open'));
    hideOmniSuggest();
    syncChromeOverlay();
  }

  // Dropdown menus and omnibox suggestions hang below the chrome, and the tab's
  // BrowserView paints on top of everything in the content area, so it would cut
  // them off (only the first rows stay visible). While a popup actually reaches
  // past the chrome, take the view out of the window; put it back when it closes.
  function popupNeedsContentArea() {
    const popup = document.querySelector('.dropdown-menu:not(.hidden), .omni-suggest:not(.hidden)');
    if (!popup) return false;
    const cssChrome =
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--aero-chrome-h')) || 95;
    const r = popup.getBoundingClientRect();
    return r.bottom > cssChrome || r.right > window.innerWidth;
  }

  // Freeze-frame of the page: the popup has to be drawn where the tab's
  // BrowserView normally sits, so the view steps aside and this image keeps
  // the page on screen instead of the empty backdrop.
  async function showPageSnapshot() {
    // capturePage() is real work; lite mode shows the backdrop instead.
    if (prefs.appearance.liteMode) return;
    const snap = document.getElementById('page-snapshot');
    if (!snap || snap.dataset.active) return;
    let url = null;
    try {
      url = await window.aerosurf.getPageSnapshot();
    } catch (e) {}
    if (!url) return;
    snap.style.backgroundImage = 'url("' + url + '")';
    snap.dataset.active = '1';
    snap.classList.remove('hidden');
  }

  function hidePageSnapshot() {
    const snap = document.getElementById('page-snapshot');
    if (!snap) return;
    snap.classList.add('hidden');
    snap.style.backgroundImage = '';
    delete snap.dataset.active;
  }

  async function syncChromeOverlay() {
    const panel = document.querySelector('.aero-overlay:not(.hidden)');
    const popupOverflow = !panel && popupNeedsContentArea();
    if (popupOverflow) await showPageSnapshot();
    else hidePageSnapshot();
    try {
      window.aerosurf.chromeOverlay(!!panel || popupOverflow);
    } catch (e) {}
  }

  // ---- OMNIBOX SUGGESTIONS ----
  let suggestTimer = null;
  let suggestSeq = 0;
  let suggestItems = [];
  let suggestIndex = -1;

  function hideOmniSuggest() {
    omniSuggest.classList.add('hidden');
    omniSuggest.innerHTML = '';
    syncChromeOverlay();
    suggestItems = [];
    suggestIndex = -1;
  }

  function renderOmniSuggest() {
    omniSuggest.innerHTML = '';
    suggestItems.forEach((text, idx) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'omni-suggest-item' + (idx === suggestIndex ? ' selected' : '');
      row.setAttribute('role', 'option');
      row.innerHTML = `<span class="omni-suggest-magnify">🔍</span><span class="omni-suggest-text">${escapeHtml(text)}</span>`;
      row.addEventListener('click', () => {
        window.aerosurf.navigate(SEARCH_ENGINES[prefs.general.searchEngine].template + encodeURIComponent(text));
        hideOmniSuggest();
        addressInput.blur();
      });
      omniSuggest.appendChild(row);
    });
    if (suggestItems.length) {
      omniSuggest.classList.remove('hidden');
      syncChromeOverlay();
    } else hideOmniSuggest();
  }

  addressInput.addEventListener('input', () => {
    if (!prefs.general.suggestEnabled) return;
    const q = addressInput.value.trim();
    clearTimeout(suggestTimer);
    if (q.length < 2 || /(^https?:\/\/|^[a-z]+:\/\/)/i.test(q) || q.includes(' ')) {
      hideOmniSuggest();
      return;
    }
    suggestTimer = setTimeout(async () => {
      const seq = ++suggestSeq;
      const results = await window.aerosurf.suggest(prefs.general.searchEngine, q).catch(() => []);
      if (seq !== suggestSeq) return;
      const filtered = (results || []).filter((r) => r.toLowerCase() !== q.toLowerCase()).slice(0, 6);
      suggestItems = filtered;
      suggestIndex = -1;
      renderOmniSuggest();
    }, 160);
  });

  addressInput.addEventListener('keydown', (e) => {
    if (omniSuggest.classList.contains('hidden')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!suggestItems.length) return;
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      suggestIndex = (suggestIndex + delta + suggestItems.length + 1) % (suggestItems.length + 1);
      if (suggestIndex === suggestItems.length) {
        suggestIndex = -1; // back to typed text
      }
      renderOmniSuggest();
    } else if (e.key === 'Escape') {
      hideOmniSuggest();
    }
  });

  document.addEventListener('click', (e) => {
    if (!omniSuggest.contains(e.target) && e.target !== addressInput) hideOmniSuggest();
  });

  // ---- SEARCH ENGINE MENU ----
  function buildSearchEngineMenu() {
    searchEngineMenu.innerHTML = '';
    Object.entries(SEARCH_ENGINES).forEach(([key, eng]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dropdown-item';
      btn.innerHTML = `<span>${eng.name}</span><span>${prefs.general.searchEngine === key ? '✓' : ''}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        prefs.general.searchEngine = key;
        saveJSON(STORAGE_KEYS.SETTINGS, { searchEngine: key });
        window.aerosurf.updatePrefs('general', { searchEngine: key });
        searchInput.placeholder = 'Type to search';
        searchInput.title = 'Search with ' + eng.name;
        closeAllDropdowns();
      });
      searchEngineMenu.appendChild(btn);
    });
  }

  function buildPageMenu() {
    pageMenu.innerHTML = '';
    const items = [
      { label: 'New Tab', action: () => window.aerosurf.createTab(prefs.general.homepage || 'aero://home', true) },
      { label: 'Reopen Closed Tab', action: () => window.aerosurf.reopenClosedTab() },
      { label: 'Reload Page', action: () => window.aerosurf.reload() },
      { label: 'Find on Page...', action: () => openFindBar() },
      { label: 'Translate...', action: () => openTranslatePanel() },
      { label: 'History...', action: () => window.aerosurf.navigate('aero://history') },
      { sep: true },
      { label: 'Extensions...', action: () => showOverlay('extensions') },
      { label: 'Downloads...', action: () => showOverlay('downloads') },
      { label: 'Bookmarks Manager...', action: () => showOverlay('bookmarks') },
      { label: 'Reader Mode', action: () => showOverlay('reader') },
      { label: 'Task Manager...', action: () => showOverlay('tasks') },
      { label: 'Sessions...', action: () => showOverlay('sessions') },
      { label: 'Privacy Dashboard...', action: () => showOverlay('privacy') },
      { label: 'Aero Gadgets...', action: () => showOverlay('gadgets') },
      { label: 'Theme Studio...', action: () => showOverlay('studio') },
      { label: 'Check for Updates...', action: () => showOverlay('updates') },
      { label: 'Settings...', action: () => showOverlay('settings') },
      { sep: true },
      { label: 'Set as Default Browser...', action: () => window.aerosurf.openDefaultAppsSettings() },
    ];
    items.forEach((it) => {
      if (it.sep) {
        const sep = document.createElement('div');
        sep.className = 'dropdown-sep';
        pageMenu.appendChild(sep);
        return;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dropdown-item';
      btn.textContent = it.label;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeAllDropdowns();
        it.action();
      });
      pageMenu.appendChild(btn);
    });
  }

  // ---- SHIELD MENU ----
  let shieldState = { enabled: true, strictness: 'full', pausedSites: [], blockedAllTime: 0, ready: false };

  function renderShieldUi() {
    shieldBtnWrap.classList.toggle('off', !shieldState.enabled);
    shieldBtn.title = shieldState.enabled
      ? `Aero Shield — ON (${shieldState.strictness}) · ${shieldState.blockedAllTime} blocked all-time`
      : 'Aero Shield — OFF';
  }

  function buildShieldMenu() {
    shieldMenu.innerHTML = '';
    const active = currentTabs.find((t) => t.id === currentActiveTabId);
    const siteHost = active && !active.isAeroPage ? hostnameOf(active.url) : '';
    const paused = siteHost && (shieldState.pausedSites || []).includes(siteHost);

    const rows = [];
    rows.push({
      label: shieldState.enabled ? 'Shield: ON ✓' : 'Shield: OFF',
      action: () => window.aerosurf.shieldToggle(!shieldState.enabled),
    });
    if (siteHost) {
      rows.push({
        label: paused ? `Resume on ${siteHost}` : `Pause on ${siteHost}`,
        action: () => paused ? window.aerosurf.shieldResumeForSite(siteHost) : window.aerosurf.shieldPauseForSite(siteHost),
      });
    }
    rows.push({ label: `Blocked all-time: ${shieldState.blockedAllTime}`, action: () => showOverlay('settings', 'privacy') });
    rows.push({ label: 'Shield settings...', action: () => showOverlay('settings', 'privacy') });

    rows.forEach((row) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dropdown-item';
      btn.textContent = row.label;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeAllDropdowns();
        row.action();
      });
      shieldMenu.appendChild(btn);
    });
  }

  shieldBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasHidden = shieldMenu.classList.contains('hidden');
    closeAllDropdowns();
    if (wasHidden) {
      buildShieldMenu();
      shieldMenu.classList.remove('hidden');
    }
    syncChromeOverlay();
  });

  window.aerosurf.onShieldBlocked((data) => {
    if (data && data.active && data.tabCount > 0) {
      shieldBadge.textContent = data.tabCount > 999 ? '999+' : String(data.tabCount);
      shieldBadge.classList.add('visible');
    }
  });
  window.aerosurf.onShieldStateChanged((state) => {
    shieldState = { ...shieldState, ...state };
    renderShieldUi();
    syncSettingsUi();
  });

  // ---- WELCOME PAGE ----
  let pendingWelcomeUrls = [];

  function showWelcome() {
    welcomeOverlay.classList.remove('hidden');
    let wantDefault = true;
    let wantAero = false;
    const optEl = document.getElementById('welcome-opt-default');
    const aeroOptEl = document.getElementById('welcome-opt-aero');

    optEl.addEventListener('click', () => {
      wantDefault = !wantDefault;
      optEl.classList.toggle('selected', wantDefault);
    });

    // Windows 7/8 starts in Lite mode; let people opt into the full Aero look.
    if (aeroOptEl && system.legacy) {
      aeroOptEl.style.display = '';
      aeroOptEl.addEventListener('click', () => {
        wantAero = !wantAero;
        aeroOptEl.classList.toggle('selected', wantAero);
        prefs.appearance.liteMode = !wantAero;
        window.aerosurf.updatePrefs('appearance', { liteMode: !wantAero, liteModeAutoSet: true });
        applyLiteMode(!wantAero);
      });
    }

    document.getElementById('welcome-skip-btn').addEventListener('click', () => {
      welcomeOverlay.classList.add('hidden');
      window.aerosurf.completeFirstRun(false);
      if (!pendingWelcomeUrls.length) openHome();
    });

    document.getElementById('welcome-go-btn').addEventListener('click', () => {
      welcomeOverlay.classList.add('hidden');
      window.aerosurf.completeFirstRun(wantDefault);
      if (!pendingWelcomeUrls.length) openHome();
    });
  }

  // ---- HOMEPAGE ----
  function getHomepage() {
    return prefs.general.homepage || 'aero://home';
  }
  function openHome() { window.aerosurf.createTab(getHomepage(), true); }

  // ---- BOOKMARK UNDO STACK (Ctrl+Z) ----
  const bookmarkUndo = [];
  function snapshotBookmarks() { return JSON.parse(JSON.stringify(bookmarks)); }
  function pushBookmarkUndo(label) {
    bookmarkUndo.push({ label: label, state: snapshotBookmarks() });
    if (bookmarkUndo.length > 25) bookmarkUndo.shift();
  }
  function undoBookmarkDelete() {
    const entry = bookmarkUndo.pop();
    if (!entry) { setStatus('Nothing to undo'); return false; }
    bookmarks = entry.state;
    saveJSON(STORAGE_KEYS.BOOKMARKS, bookmarks);
    renderBookmarksBar();
    setStatus('Restored ' + entry.label);
    return true;
  }

  function deleteBookmark(bm, label) {
    const idx = bookmarks.findIndex((b) => b === bm || (b.url === bm.url && b.title === bm.title));
    if (idx < 0) return;
    pushBookmarkUndo(label || bm.title || bm.url);
    bookmarks.splice(idx, 1);
    saveJSON(STORAGE_KEYS.BOOKMARKS, bookmarks);
    renderBookmarksBar();
    setStatus('Deleted ' + (label || bm.title) + ' — press Ctrl+Z to restore');
  }

  // ---- QUICK LAUNCH ICONS ----
  function openBookmarkMenu(bm) {
    const index = bookmarks.indexOf(bm);
    if (index < 0) return;
    window.aerosurf.bookmarkMenu({ index, hasIcon: !!bm.icon });
  }

  // Icons are stored in localStorage with the bookmarks, so they are shrunk to
  // a small PNG first instead of keeping the picked file's original bytes.
  function shrinkIcon(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const size = 32;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          const scale = Math.min(size / img.width, size / img.height);
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  window.aerosurf.onBookmarkAction(async (data) => {
    if (!data) return;
    const bm = bookmarks[data.index];
    if (!bm) return;
    if (data.action === 'delete') {
      deleteBookmark(bm);
      return;
    }
    if (data.action === 'reset-icon') {
      if (!bm.icon) return;
      delete bm.icon;
      saveJSON(STORAGE_KEYS.BOOKMARKS, bookmarks);
      renderBookmarksBar();
      setStatus('Icon reset for ' + bm.title);
      return;
    }
    if (data.action === 'icon') {
      const picked = await window.aerosurf.pickBookmarkIcon();
      if (!picked || !picked.ok) {
        if (picked && picked.error) setStatus(picked.error);
        return;
      }
      const icon = await shrinkIcon(picked.dataUrl);
      if (!icon) {
        setStatus('That image could not be used — try a PNG or JPG.');
        return;
      }
      bm.icon = icon;
      saveJSON(STORAGE_KEYS.BOOKMARKS, bookmarks);
      renderBookmarksBar();
      setStatus('Icon updated for ' + bm.title);
    }
  });

  // ---- EVENT WIRING ----
  newTabBtn.addEventListener('click', () => openHome());
  backBtn.addEventListener('click', () => window.aerosurf.goBack());
  forwardBtn.addEventListener('click', () => window.aerosurf.goForward());
  reloadBtn.addEventListener('click', () => window.aerosurf.reload());

  omniboxForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = addressInput.value.trim();
    if (val) {
      hideOmniSuggest();
      window.aerosurf.navigate(val);
      addressInput.blur();
    }
  });

  searchboxForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = searchInput.value.trim();
    if (!q) return;
    const engine = SEARCH_ENGINES[prefs.general.searchEngine] || SEARCH_ENGINES.google;
    window.aerosurf.navigate(engine.template + encodeURIComponent(q));
    searchInput.value = '';
  });

  searchEngineBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasHidden = searchEngineMenu.classList.contains('hidden');
    closeAllDropdowns();
    buildSearchEngineMenu();
    if (wasHidden) searchEngineMenu.classList.remove('hidden');
    syncChromeOverlay();
  });

  pageMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasHidden = pageMenu.classList.contains('hidden');
    closeAllDropdowns();
    buildPageMenu();
    if (wasHidden) {
      pageMenu.classList.remove('hidden');
      pageMenuBtn.classList.add('open');
    }
    syncChromeOverlay();
  });

  document.addEventListener('click', () => closeAllDropdowns());

  bookmarkStarBtn.addEventListener('click', () => {
    const active = currentTabs.find((t) => t.id === currentActiveTabId);
    if (!active) return;
    const existingIdx = bookmarks.findIndex((b) => !b.folder && b.url === active.url);
    if (existingIdx >= 0) {
      bookmarks.splice(existingIdx, 1);
    } else {
      bookmarks.push({ title: active.title || active.url, url: active.url });
    }
    saveJSON(STORAGE_KEYS.BOOKMARKS, bookmarks);
    renderBookmarksBar();
  });

  if (quickThemeBtn) quickThemeBtn.addEventListener('click', () => {
    const idx = THEMES.findIndex((t) => t.id === prefs.appearance.theme);
    const next = THEMES[(idx + 1) % THEMES.length];
    applyTheme(next.id);
    syncSettingsUi();
  });

  // Window controls (Electron frameless)
  document.getElementById('win-min-btn').addEventListener('click', () => window.aerosurf.minimize());
  document.getElementById('win-max-btn').addEventListener('click', () => window.aerosurf.maximize());
  document.getElementById('win-close-btn').addEventListener('click', () => window.aerosurf.close());

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const ctrlKey = e.ctrlKey || e.metaKey;
    const keyName = String(e.key || '').toLowerCase();
    if (ctrlKey && !e.altKey && e.shiftKey && keyName === 't') {
      e.preventDefault();
      window.aerosurf.reopenClosedTab();
    } else if (ctrlKey && !e.altKey && keyName === 'f') {
      e.preventDefault();
      openFindBar();
    } else if (ctrlKey && !e.altKey && (keyName === '=' || keyName === '+')) {
      e.preventDefault();
      window.aerosurf.zoomTab('in');
    } else if (ctrlKey && !e.altKey && (keyName === '-' || keyName === '_')) {
      e.preventDefault();
      window.aerosurf.zoomTab('out');
    } else if (ctrlKey && !e.altKey && keyName === '0') {
      e.preventDefault();
      window.aerosurf.zoomTab('reset');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
      e.preventDefault();
      playSound('newTab');
      openHome();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w') {
      e.preventDefault();
      if (currentActiveTabId !== null) {
        playSound('closeTab');
        window.aerosurf.closeTab(currentActiveTabId);
      }
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      addressInput.focus();
      addressInput.select();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
      e.preventDefault();
      showOverlay('downloads');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undoBookmarkDelete();
    } else if (e.key === 'Escape') {
      if (openOverlay) { e.preventDefault(); hideOverlays(); }
    }
  });

  // ---- IPC LISTENERS ----
  window.aerosurf.onInit((data) => {
    if (data.prefs) {
      prefs.general = { ...prefs.general, ...data.prefs.general };
      prefs.appearance = { ...prefs.appearance, ...data.prefs.appearance };
      prefs.shield = { ...prefs.shield, ...data.prefs.shield };
      if (data.prefs.tabGroups) prefs.tabGroups = { ...prefs.tabGroups, ...data.prefs.tabGroups };
      if (data.prefs.privacy) prefs.privacy = { ...prefs.privacy, ...data.prefs.privacy };
      if (data.prefs.updates) prefs.updates = { ...prefs.updates, ...data.prefs.updates };
    }
    if (data.system) system = data.system;

    applyStartupSound(prefs.general.startupSoundPath);
    if (prefs.general.startupSound !== false && startupAudio) {
      startupAudio.volume = 0.65;
      startupAudio.play().catch(() => {});
    }

    applyTheme(prefs.appearance.theme || 'vista-sky');
    applyThemeStudio();
    applyLiteMode(prefs.appearance.liteMode);
    applyBookmarksBar(prefs.appearance.bookmarksBar !== false);
    applyShieldState(prefs.shield);
    searchInput.placeholder = 'Type to search';
    searchInput.title = 'Search with ' + (SEARCH_ENGINES[prefs.general.searchEngine] || SEARCH_ENGINES.google).name;

    applyPlatformUi();
    const startupUrls = Array.isArray(data.startupUrls) ? data.startupUrls : [];
    if (data.isFirstRun) {
      pendingWelcomeUrls = startupUrls;
      startupUrls.forEach((url, i) => window.aerosurf.createTab(url, i === startupUrls.length - 1));
      showWelcome();
    } else if (startupUrls.length) {
      startupUrls.forEach((url, i) => window.aerosurf.createTab(url, i === startupUrls.length - 1));
    } else if (!data.sessionRestored) {
      // Tabs were restored from the last session, so no homepage tab here.
      openHome();
    }
  });

  let lastActiveTabForFind = null;
  window.aerosurf.onTabsUpdated((data) => {
    if (lastActiveTabForFind !== null && data.activeTabId !== lastActiveTabForFind) closeFindBar(true);
    lastActiveTabForFind = data.activeTabId;
    renderTabs(data.tabs, data.activeTabId, data.groups || [], data.collapsedGroups || []);
  });

  window.aerosurf.onTabLoading((data) => {
    const active = currentTabs.find((t) => t.id === currentActiveTabId);
    if (data.id !== (active && active.id)) return;
    if (data.loading) {
      progressBar.classList.add('loading');
      progressBar.style.width = '68%';
    } else {
      progressBar.style.width = '100%';
      setTimeout(() => {
        progressBar.classList.remove('loading');
        progressBar.style.width = '0%';
      }, 260);
    }
  });

  // ---- FIND ON PAGE, ZOOM, AND TAB CONTEXT MENU ----
  const zoomToast = document.getElementById('zoom-toast');
  let zoomToastTimer = null;
  function showZoomToast(text) {
    if (!zoomToast) return;
    zoomToast.textContent = text;
    zoomToast.classList.add('visible');
    clearTimeout(zoomToastTimer);
    zoomToastTimer = setTimeout(() => zoomToast.classList.remove('visible'), 1400);
  }

  const findBar = document.getElementById('find-bar');
  const findInput = document.getElementById('find-input');
  const findCount = document.getElementById('find-count');
  const findPrevBtn = document.getElementById('find-prev-btn');
  const findNextBtn = document.getElementById('find-next-btn');
  const findCloseBtn = document.getElementById('find-close-btn');
  let findOpen = false;
  let findDebounce = null;

  function openFindBar() {
    if (!findBar) return;
    findOpen = true;
    findBar.classList.remove('hidden');
    requestAnimationFrame(syncChromeHeight);
    if (findInput) {
      findInput.focus();
      findInput.select();
      if (findInput.value.trim()) runFind(false, true);
    }
  }

  function closeFindBar(clear) {
    if (!findBar || !findOpen) return;
    findOpen = false;
    findBar.classList.add('hidden');
    if (findCount) findCount.textContent = '0 of 0';
    clearTimeout(findDebounce);
    try { window.aerosurf.stopFindInPage(); } catch {}
    requestAnimationFrame(syncChromeHeight);
    if (clear && findInput) findInput.value = '';
  }

  function runFind(findNext, forward) {
    if (!findBar || !findOpen) return;
    const q = findInput ? findInput.value : '';
    if (!q) {
      if (findCount) findCount.textContent = '0 of 0';
      try { window.aerosurf.stopFindInPage(); } catch {}
      return;
    }
    try { window.aerosurf.findInPage(q, forward !== false, !!findNext); } catch {}
  }

  if (findInput) {
    findInput.addEventListener('input', () => {
      clearTimeout(findDebounce);
      findDebounce = setTimeout(() => runFind(false, true), 100);
    });
    findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        runFind(true, !e.shiftKey);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeFindBar(true);
      }
    });
  }
  if (findPrevBtn) findPrevBtn.addEventListener('click', () => runFind(true, false));
  if (findNextBtn) findNextBtn.addEventListener('click', () => runFind(true, true));
  if (findCloseBtn) findCloseBtn.addEventListener('click', () => closeFindBar(true));

  window.aerosurf.onFindResult((data) => {
    if (!findOpen || !findCount) return;
    const matches = Number(data && data.matches) || 0;
    const ordinal = Number(data && data.activeMatchOrdinal) || 0;
    findCount.textContent = matches > 0 ? ordinal + ' of ' + matches : 'No matches';
  });
  window.aerosurf.onZoomChanged((data) => {
    if (data && typeof data.percent === 'number') showZoomToast('Zoom ' + data.percent + '%');
  });
  window.aerosurf.onChromeShortcut((data) => {
    if (data && data.action === 'find') openFindBar();
  });

  const tabContextMenu = document.getElementById('tab-context-menu');
  function openTabMenu(tabId, x, y) {
    if (!tabContextMenu) return;
    const target = currentTabs.find((t) => t.id === tabId);
    if (!target) return;
    closeAllDropdowns();
    tabContextMenu.innerHTML = '';
    const items = [
      { label: 'New Tab', action: () => openHome() },
      { label: 'Reload', action: () => { window.aerosurf.switchTab(tabId); window.aerosurf.reload(); } },
      { label: 'Duplicate', action: () => window.aerosurf.duplicateTab(tabId) },
      { label: target.pinned ? 'Unpin tab' : 'Pin tab', action: () => window.aerosurf.pinTab(tabId) },
      { label: target.muted ? 'Unmute tab' : 'Mute tab', action: () => window.aerosurf.muteTab(tabId) },
      { sep: true },
    ];
    const groupChoices = tabGroupDefs.length ? tabGroupDefs : [
      { name: 'Work', color: '#3b82f6' },
      { name: 'Gaming', color: '#a855f7' },
      { name: 'School', color: '#f59e0b' },
      { name: 'Entertainment', color: '#ec4899' },
    ];
    groupChoices.forEach((g) => {
      items.push({
        label: (target.group === g.name ? '✓ ' : '') + 'Move to group: ' + g.name,
        action: () => window.aerosurf.setTabGroup(tabId, g.name, g.color),
      });
    });
    if (target.group) items.push({ label: 'Remove from group', action: () => window.aerosurf.setTabGroup(tabId, null, null) });
    items.push({ sep: true });
    items.push({ label: 'Close tab', action: () => window.aerosurf.closeTab(tabId) });
    items.forEach((it) => {
      if (it.sep) {
        const sep = document.createElement('div');
        sep.className = 'dropdown-sep';
        tabContextMenu.appendChild(sep);
        return;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dropdown-item';
      btn.textContent = it.label;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        closeAllDropdowns();
        it.action();
      });
      tabContextMenu.appendChild(btn);
    });
    tabContextMenu.style.left = Math.max(4, Math.round(x)) + 'px';
    tabContextMenu.style.top = Math.max(4, Math.round(y)) + 'px';
    tabContextMenu.classList.remove('hidden');
    const rect = tabContextMenu.getBoundingClientRect();
    if (rect.right > window.innerWidth - 4) tabContextMenu.style.left = Math.max(4, window.innerWidth - rect.width - 4) + 'px';
    if (rect.bottom > window.innerHeight - 4) tabContextMenu.style.top = Math.max(4, window.innerHeight - rect.height - 4) + 'px';
    syncChromeOverlay();
  }

  // ---- OVERLAYS: DOWNLOADS + EXTENSIONS + SETTINGS ----
  const downloadsPanel = document.getElementById('downloads-panel');
  const downloadsList = document.getElementById('downloads-list');
  const extensionsPanel = document.getElementById('extensions-panel');
  const extensionsList = document.getElementById('extensions-list');
  const extensionsBtn = document.getElementById('extensions-btn');
  const downloadsBtn = document.getElementById('downloads-btn');
  const settingsBtn = document.getElementById('settings-btn');

  function fmtBytes(n) {
    const v = Number(n) || 0;
    if (v <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let num = v;
    while (num >= 1024 && i < units.length - 1) { num /= 1024; i += 1; }
    return num.toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
  }

  function stateLabel(state) {
    switch (state) {
      case 'progressing': return 'Downloading';
      case 'paused': return 'Paused';
      case 'completed': return 'Completed';
      case 'cancelled': return 'Cancelled';
      case 'interrupted': return 'Failed';
      default: return state || 'Unknown';
    }
  }

  let downloadsCache = [];

  function renderDownloads(items) {
    if (!downloadsList) return;
    downloadsCache = Array.isArray(items) ? items : [];
    const searchEl = document.getElementById('downloads-search');
    const catEl = document.getElementById('downloads-category');
    const query = searchEl ? searchEl.value.trim().toLowerCase() : '';
    const category = catEl ? catEl.value : 'all';
    if (!downloadsCache.length) {
      downloadsList.innerHTML = '<div class="dl-empty">No downloads yet. Anything you download in Portalicious lands here.</div>';
      return;
    }
    const filtered = downloadsCache.filter((d) => {
      if (category !== 'all' && (d.category || 'Other') !== category) return false;
      if (query && !String(d.filename || '').toLowerCase().includes(query)) return false;
      return true;
    });
    if (!filtered.length) {
      downloadsList.innerHTML = '<div class="dl-empty">No downloads match this search or file type.</div>';
      return;
    }
    downloadsList.innerHTML = '';
    filtered.forEach((d) => {
      const row = document.createElement('div');
      row.className = 'dl-row';

      const icon = document.createElement('div');
      icon.className = 'dl-icon';
      icon.textContent = d.state === 'completed' ? '📄' : d.state === 'interrupted' ? '⚠️' : '⬇️';

      const main = document.createElement('div');
      main.className = 'dl-main';

      const name = document.createElement('div');
      name.className = 'dl-name';
      name.textContent = d.filename || 'download';

      const meta = document.createElement('div');
      meta.className = 'dl-meta';
      const pct = d.totalBytes > 0 ? Math.min(100, Math.round((d.receivedBytes / d.totalBytes) * 100)) : 0;
      let metaText = stateLabel(d.state) + ' · ' + fmtBytes(d.receivedBytes) +
        (d.totalBytes > 0 ? ' of ' + fmtBytes(d.totalBytes) + ' (' + pct + '%)' : '');
      if (d.state === 'progressing' && Number(d.speed) > 0) metaText += ' · ' + fmtBytes(d.speed) + '/s';
      if (d.category) metaText += ' · ' + d.category;
      meta.textContent = metaText;
      main.append(name, meta);

      if (d.state === 'progressing' || d.state === 'paused') {
        const bar = document.createElement('div');
        bar.className = 'dl-bar';
        const fill = document.createElement('div');
        fill.className = 'dl-bar-fill';
        fill.style.width = (d.totalBytes > 0 ? pct : 8) + '%';
        bar.appendChild(fill);
        main.appendChild(bar);
      }

      const actions = document.createElement('div');
      actions.className = 'dl-actions';
      const addBtn = (label, action) => {
        const btn = document.createElement('button');
        btn.className = 'mini-gel-btn';
        btn.textContent = label;
        btn.addEventListener('click', () => window.aerosurf.downloadAction(d.id, action));
        actions.appendChild(btn);
      };
      if (d.state === 'progressing') addBtn('Pause', 'pause');
      if (d.state === 'paused') addBtn('Resume', 'resume');
      if (d.state === 'progressing' || d.state === 'paused') addBtn('Cancel', 'cancel');
      if (d.state === 'completed') { addBtn('Open', 'open'); addBtn('Show', 'show'); }
      addBtn('Remove', 'remove');

      row.append(icon, main, actions);
      downloadsList.appendChild(row);
    });
  }

  const downloadsSearchEl = document.getElementById('downloads-search');
  const downloadsCategoryEl = document.getElementById('downloads-category');
  if (downloadsSearchEl) downloadsSearchEl.addEventListener('input', () => renderDownloads(downloadsCache));
  if (downloadsCategoryEl) downloadsCategoryEl.addEventListener('change', () => renderDownloads(downloadsCache));

  // ---- EXTENSIONS PANEL ----
  async function renderExtensions() {
    if (!extensionsList) return;
    const items = await window.aerosurf.getExtensions().catch(() => []);
    extensionsList.innerHTML = '';
    if (!items || items.length === 0) {
      extensionsList.innerHTML = '<div class="dl-empty">No extensions installed yet. Use <b>Chrome Web Store</b>, <b>Install .crx...</b> or <b>Load unpacked...</b> above.</div>';
      return;
    }
    items.forEach((ext) => {
      const row = document.createElement('div');
      row.className = 'dl-row ext-row';

      const icon = document.createElement('div');
      icon.className = 'ext-icon';
      if (ext.icon) {
        const img = document.createElement('img');
        img.src = ext.icon;
        img.alt = '';
        icon.appendChild(img);
      } else {
        icon.textContent = '🧩';
      }

      const main = document.createElement('div');
      main.className = 'dl-main';
      const name = document.createElement('div');
      name.className = 'dl-name';
      name.textContent = `${ext.name} ${ext.version || ''}`;
      const meta = document.createElement('div');
      meta.className = 'dl-meta';
      meta.textContent = ext.running
        ? (ext.enabled ? 'Enabled · running' : 'Enabled')
        : (ext.error ? 'Error: ' + ext.error : 'Disabled');
      main.append(name, meta);

      const actions = document.createElement('div');
      actions.className = 'dl-actions';
      const mkBtn = (label, fn) => {
        const btn = document.createElement('button');
        btn.className = 'mini-gel-btn';
        btn.textContent = label;
        btn.addEventListener('click', fn);
        actions.appendChild(btn);
      };
      mkBtn(ext.enabled ? 'Disable' : 'Enable', () => window.aerosurf.setExtensionEnabled(ext.id, !ext.enabled));
      mkBtn('Remove', () => window.aerosurf.removeExtension(ext.id));

      row.append(icon, main, actions);
      extensionsList.appendChild(row);
    });
  }

  let openOverlay = null;
  const EXTRA_TITLES = {
    bookmarks: 'Bookmarks Manager',
    tasks: 'Task Manager',
    studio: 'Theme Studio',
    reader: 'Reader Mode',
    sessions: 'Session Manager',
    privacy: 'Privacy Dashboard',
    gadgets: 'Aero Gadgets',
    updates: 'Software Updates',
  };

  function ensureExtraOverlay(which) {
    let el = document.getElementById('extra-' + which);
    if (el) return el;
    el = document.createElement('section');
    el.className = 'aero-overlay hidden';
    el.id = 'extra-' + which;
    el.setAttribute('aria-label', EXTRA_TITLES[which] || which);
    const head = document.createElement('div');
    head.className = 'aero-overlay-head';
    const h2 = document.createElement('h2');
    h2.textContent = EXTRA_TITLES[which] || which;
    const actions = document.createElement('div');
    actions.className = 'aero-overlay-actions';
    const close = document.createElement('button');
    close.className = 'aero-overlay-close';
    close.id = 'extra-' + which + '-close';
    close.title = 'Close';
    close.innerHTML = '&#10005;';
    close.addEventListener('click', hideOverlays);
    actions.appendChild(close);
    head.append(h2, actions);
    const body = document.createElement('div');
    body.className = 'aero-overlay-body extra-overlay-body';
    body.id = 'extra-' + which + '-body';
    el.append(head, body);
    document.body.appendChild(el);
    return el;
  }

  function showOverlay(which, tab) {
    if (openOverlay === which) { hideOverlays(); return; }
    hideOverlays();
    openOverlay = which;
    let el = null;
    if (which === 'downloads') el = downloadsPanel;
    else if (which === 'extensions') el = extensionsPanel;
    else if (which === 'settings') el = document.getElementById('settings-panel');
    else el = ensureExtraOverlay(which);
    if (!el) return;
    el.classList.remove('hidden');
    syncChromeOverlay();
    if (which === 'downloads') {
      renderDownloads([]);
      window.aerosurf.getDownloads().then(renderDownloads).catch(() => {});
    }
    if (which === 'extensions') {
      renderExtensions();
    }
    if (which === 'settings') {
      syncSettingsUi();
      if (tab) switchSettingsTab(tab);
    }
    if (EXTRA_INIT[which]) EXTRA_INIT[which]();
  }

  function hideOverlays() {
    document.querySelectorAll('.aero-overlay').forEach((panel) => panel.classList.add('hidden'));
    stopExtraTimers();
    if (openOverlay === 'updates') updatesNotice = null;
    if (openOverlay) {
      openOverlay = null;
      syncChromeOverlay();
    }
  }

  if (extensionsBtn) extensionsBtn.addEventListener('click', () => showOverlay('extensions'));
  if (downloadsBtn) downloadsBtn.addEventListener('click', () => showOverlay('downloads'));
  if (settingsBtn) settingsBtn.addEventListener('click', () => showOverlay('settings'));

  const dlClose = document.getElementById('downloads-close-btn');
  const dlClear = document.getElementById('downloads-clear-btn');
  const dlFolder = document.getElementById('downloads-folder-btn');
  const stClose = document.getElementById('settings-close-btn');
  const extClose = document.getElementById('extensions-close-btn');
  const extStore = document.getElementById('ext-store-btn');
  const extCrx = document.getElementById('ext-crx-btn');
  const extFolder = document.getElementById('ext-folder-btn');
  const extStoreIdInput = document.getElementById('ext-store-id-input');
  const extStoreInstallBtn = document.getElementById('ext-store-install-btn');
  if (dlClose) dlClose.addEventListener('click', hideOverlays);
  if (stClose) stClose.addEventListener('click', hideOverlays);
  if (extClose) extClose.addEventListener('click', hideOverlays);
  if (dlClear) dlClear.addEventListener('click', () => window.aerosurf.downloadAction(0, 'clear'));
  if (dlFolder) dlFolder.addEventListener('click', () => window.aerosurf.openDownloadsFolder());
  if (extStore) extStore.addEventListener('click', () => {
    hideOverlays();
    window.aerosurf.openWebStore();
  });
  if (extStoreInstallBtn && extStoreIdInput) {
    const installFromInput = async () => {
      const val = extStoreIdInput.value.trim();
      if (!val) return;
      extStoreInstallBtn.disabled = true;
      extStoreInstallBtn.textContent = 'Installing...';
      const result = await window.aerosurf.installExtensionFromStore(val);
      extStoreInstallBtn.disabled = false;
      extStoreInstallBtn.textContent = 'Install';
      if (result && result.ok) {
        extStoreIdInput.value = '';
        setStatus('Extension installed: ' + result.name);
        renderExtensions();
      } else if (result && result.error) {
        setStatus('Install failed: ' + result.error);
        showToast('Install failed: ' + result.error);
      }
    };
    extStoreInstallBtn.addEventListener('click', installFromInput);
    extStoreIdInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') installFromInput();
    });
  }
  if (extCrx) extCrx.addEventListener('click', async () => {
    const result = await window.aerosurf.installExtensionCrx();
    if (result && result.ok) {
      setStatus('Extension installed: ' + result.name);
      renderExtensions();
    } else if (result && result.error) {
      setStatus('Install failed: ' + result.error);
    }
  });
  if (extFolder) extFolder.addEventListener('click', async () => {
    const result = await window.aerosurf.loadExtensionFolder();
    if (result && result.ok) {
      setStatus('Extension loaded: ' + result.name);
      renderExtensions();
    } else if (result && result.error) {
      setStatus('Load failed: ' + result.error);
    }
  });

  const seenCompletedDownloads = new Set();
  let downloadsPrimed = false;
  window.aerosurf.onDownloadsUpdated((items) => {
    const list = Array.isArray(items) ? items : [];
    const completed = list.filter((d) => d && d.state === 'completed');
    if (downloadsPrimed && completed.some((d) => !seenCompletedDownloads.has(d.id))) {
      playSound('download');
    }
    completed.forEach((d) => seenCompletedDownloads.add(d.id));
    downloadsPrimed = true;
    if (openOverlay === 'downloads') renderDownloads(items);
  });
  window.aerosurf.onExtensionsChanged((data) => {
    if (openOverlay === 'extensions') renderExtensions();
    if (data && data.message) showToast(data.message);
    else setStatus('Extensions updated');
  });

  // ---- TOAST ----
  let toastTimer = null;
  function showToast(message) {
    if (!toastEl) return;
    toastEl.textContent = message;
    toastEl.classList.add('visible');
    playSound('toast');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 4200);
  }

  // ---- ROVER ASSISTANT ----
  const roverPanel = document.getElementById('rover-panel');
  const roverLog = document.getElementById('rover-log');
  const roverForm = document.getElementById('rover-form');
  const roverInput = document.getElementById('rover-input');
  const roverThread = [];
  let roverBusy = false;

  function roverBubble(text, who) {
    if (!roverLog) return null;
    const row = document.createElement('div');
    row.className = 'rover-msg ' + (who === 'user' ? 'from-user' : 'from-rover');
    row.textContent = text;
    roverLog.appendChild(row);
    roverLog.scrollTop = roverLog.scrollHeight;
    return row;
  }

  async function askRover(text) {
    const question = String(text || '').trim();
    if (!question || roverBusy) return;
    roverBusy = true;
    roverInput.value = '';
    roverBubble(question, 'user');
    roverThread.push({ role: 'user', content: question });
    const pending = roverBubble('Thinking…', 'rover');
    let result = null;
    try {
      result = await window.aerosurf.roverAsk(roverThread);
    } catch (err) {
      result = { ok: false, error: String(err && err.message || err) };
    }
    const label = CHARACTERS[characterName] ? CHARACTERS[characterName].title : 'Rover';
    pending.textContent = result && result.ok ? result.text : (label + ': ' + ((result && result.error) || 'no answer'));
    playSound(result && result.ok ? 'assistant' : 'error');
    if (result && result.ok) {
      roverThread.push({ role: 'assistant', content: result.text });
      characterSay(result.text);
    } else {
      roverThread.pop();
    }
    roverLog.scrollTop = roverLog.scrollHeight;
    roverBusy = false;
    roverInput.focus();
  }

  function setRoverPanelOpen(open) {
    if (!roverPanel) return;
    roverPanel.classList.toggle('hidden', !open);
    if (window.aerosurf.setRoverPanel) window.aerosurf.setRoverPanel(!!open);
  }

  async function openRover() {
    if (!roverPanel) return;
    setTranslatePanelOpen(false);
    setCharacterLabel(characterName);
    setRoverPanelOpen(true);
    if (!roverThread.length) {
      const info = CHARACTERS[characterName];
      roverBubble(info ? info.greeting : 'Hi! Ask me about the browser, quick math, or any topic—free with no key needed.', 'rover');
      try {
        const status = window.aerosurf.roverStatus ? await window.aerosurf.roverStatus() : null;
        if (status && status.provider === 'off') {
          const row = roverBubble('Assistant is currently off. ', 'rover');
          if (row) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'mini-gel-btn';
            btn.style.marginTop = '6px';
            btn.style.display = 'block';
            btn.textContent = 'Use for free (no key)';
            btn.addEventListener('click', async () => {
              await window.aerosurf.roverSet('free', null);
              refreshRoverSettings();
              btn.remove();
              roverBubble('Free mode is now on! Ask me anything.', 'rover');
            });
            row.appendChild(btn);
          }
        }
      } catch {}
    }
    roverInput.focus();
  }

  const roverBtn = document.getElementById('rover-btn');
  if (roverBtn) {
    roverBtn.addEventListener('click', () => {
      roverPanel.classList.contains('hidden') ? openRover() : setRoverPanelOpen(false);
    });
  }
  const roverCloseBtn = document.getElementById('rover-close-btn');
  if (roverCloseBtn) roverCloseBtn.addEventListener('click', () => setRoverPanelOpen(false));
  if (roverForm) {
    roverForm.addEventListener('submit', (e) => {
      e.preventDefault();
      askRover(roverInput.value);
    });
  }

  // ---- Clippy style characters: Rover, Clippy, Merlin ----
  const CHARACTERS = {
    Rover: {
      title: 'Rover',
      personality: 'cheerful guide',
      greeting: 'Hi, I am Rover. Click me when you want help with the browser.',
    },
    Clippy: {
      title: 'Clippy',
      personality: 'classic helper',
      greeting: 'It looks like you are browsing the web. Need a hand?',
    },
    Merlin: {
      title: 'Merlin',
      personality: 'wise wizard',
      greeting: 'Greetings, traveller. Merlin the wizard is at your service.',
    },
  };
  let characterAgent = null;
  let characterName = 'Rover';

  function setCharacterLabel(name) {
    const titleEl = document.getElementById('rover-title');
    const sub = document.querySelector('.rover-sub');
    const info = CHARACTERS[name];
    if (titleEl) titleEl.textContent = info ? info.title : 'Rover';
    if (sub) sub.textContent = info ? info.personality : 'Browser assistant';
    if (roverInput) roverInput.placeholder = info ? ('Ask ' + info.title + '...') : 'Ask Rover...';
  }

  function loadCharacter(name) {
    characterName = name || 'none';
    setCharacterLabel(characterName);
    if (characterAgent) {
      try { characterAgent.hide(); } catch {}
      characterAgent = null;
    }
    if (window.jQuery) window.jQuery('.clippy').remove();
    if (!CHARACTERS[characterName] || !window.clippy || !window.jQuery) return;
    window.clippy.load(characterName, (agent) => {
      characterAgent = agent;
      try { agent.show(); } catch {}
      try { agent.moveTo(window.innerWidth - 170, window.innerHeight - 150); } catch {}
      window.jQuery('.clippy').on('click', openRover);
      setTimeout(() => {
        try { agent.speak(CHARACTERS[characterName].greeting); } catch {}
      }, 1200);
    }, () => {}, 'vendor/clippy/agents/');
  }

  function characterSay(text) {
    if (!text) return;
    if (!characterAgent) return;
    try { characterAgent.speak(String(text).slice(0, 240)); } catch {}
  }

  const characterSelect = document.getElementById('settings-assistant-character');
  if (characterSelect) {
    characterSelect.addEventListener('change', () => {
      prefs.appearance.assistantCharacter = characterSelect.value;
      window.aerosurf.updatePrefs('appearance', { assistantCharacter: characterSelect.value });
      loadCharacter(characterSelect.value);
      playSound('assistantClick');
      setStatus('Assistant character: ' + characterSelect.value);
    });
  }

  const roverProviderSel = document.getElementById('settings-rover-provider');
  const roverKeyInput = document.getElementById('settings-rover-key');
  const roverKeyDesc = document.getElementById('settings-rover-key-desc');

  async function refreshRoverSettings() {
    if (!window.aerosurf.roverStatus) return;
    let state = null;
    try { state = await window.aerosurf.roverStatus(); } catch {}
    const provider = (state && state.provider) || 'free';
    if (roverProviderSel) roverProviderSel.value = provider;
    if (characterSelect) characterSelect.value = prefs.appearance.assistantCharacter || 'Rover';
    if (roverKeyInput) {
      const needsKey = provider === 'claude' || provider === 'openai' || provider === 'grok';
      roverKeyInput.disabled = !needsKey;
      roverKeyInput.placeholder = needsKey ? 'Paste key' : 'Not needed';
    }
    if (roverKeyDesc) {
      if (provider === 'free') {
        roverKeyDesc.textContent = 'No API key needed in Free mode. Switch to Claude, OpenAI, or Grok above to use your own key.';
      } else if (provider === 'off') {
        roverKeyDesc.textContent = 'Assistant is turned off. Choose Free mode above to use it without a key.';
      } else {
        roverKeyDesc.textContent = state && state.hasKey
          ? 'A key is saved for this service. Paste a new one to replace it.'
          : 'No key saved. Paste the key from your AI service account.';
      }
    }
  }

  if (roverProviderSel) {
    roverProviderSel.addEventListener('change', async () => {
      await window.aerosurf.roverSet(roverProviderSel.value, null);
      refreshRoverSettings();
      setStatus('Rover service: ' + roverProviderSel.value);
    });
  }
  if (roverKeyInput) {
    roverKeyInput.addEventListener('change', async () => {
      const value = roverKeyInput.value.trim();
      if (!value) return;
      await window.aerosurf.roverSet(roverProviderSel ? roverProviderSel.value : undefined, value);
      roverKeyInput.value = '';
      refreshRoverSettings();
      showToast('Rover key saved');
    });
  }
  refreshRoverSettings();

  // ---- TRANSLATOR ----
  const translatePanel = document.getElementById('translate-panel');
  const translateSource = document.getElementById('translate-source');
  const translateTarget = document.getElementById('translate-target');
  const translateInput = document.getElementById('translate-input');
  const translateResult = document.getElementById('translate-result');
  const translateDetected = document.getElementById('translate-detected');
  const translateGoBtn = document.getElementById('translate-go-btn');
  const translatePageBtn = document.getElementById('translate-page-btn');
  const translateSelectionBtn = document.getElementById('translate-selection-btn');
  const translateSwapBtn = document.getElementById('translate-swap-btn');
  const translateCopyBtn = document.getElementById('translate-copy-btn');
  const translateCloseBtn = document.getElementById('translate-close-btn');
  const translateBtn = document.getElementById('translate-btn');
  const translateSub = document.getElementById('translate-sub');
  let translateBusy = false;
  let translateLanguages = [];
  let translateLanguagesLoaded = false;
  let translateDetectedCode = '';

  function fillLanguageSelect(select, languages, includeAuto) {
    if (!select) return;
    select.innerHTML = '';
    if (includeAuto) {
      const auto = document.createElement('option');
      auto.value = 'auto';
      auto.textContent = 'Detect language';
      select.appendChild(auto);
    }
    for (const lang of languages) {
      const opt = document.createElement('option');
      opt.value = lang.code;
      opt.textContent = lang.name;
      select.appendChild(opt);
    }
  }

  async function loadTranslateLanguages() {
    if (translateLanguagesLoaded) return;
    translateLanguagesLoaded = true;
    let list = [];
    try {
      const res = await window.aerosurf.translateLanguages();
      list = res && Array.isArray(res.languages) ? res.languages : [];
    } catch {}
    if (!list.length) list = [{ code: 'en', name: 'English' }];
    translateLanguages = list;
    fillLanguageSelect(translateSource, list, true);
    fillLanguageSelect(translateTarget, list, false);
    const saved = (prefs.general && prefs.general.translateTarget) || 'en';
    if (list.some((l) => l.code === saved)) translateTarget.value = saved;
    if (translateSub) translateSub.textContent = list.length + ' languages';
  }

  function setTranslatePanelOpen(open) {
    if (!translatePanel) return;
    translatePanel.classList.toggle('hidden', !open);
    if (open) {
      setRoverPanelOpen(false);
      loadTranslateLanguages();
      setTimeout(() => { if (translateInput) translateInput.focus(); }, 50);
    }
    if (window.aerosurf.setTranslatePanel) window.aerosurf.setTranslatePanel(!!open);
  }

  function openTranslatePanel() {
    setTranslatePanelOpen(true);
  }

  async function runTranslate() {
    if (!translateInput || !translateResult || translateBusy) return;
    const text = translateInput.value.trim();
    if (!text) {
      translateResult.textContent = 'Type or paste text to translate.';
      return;
    }
    const source = translateSource ? translateSource.value : 'auto';
    const target = translateTarget ? translateTarget.value : 'en';
    if (source !== 'auto' && source === target) {
      translateResult.textContent = 'Choose two different languages.';
      return;
    }
    translateBusy = true;
    if (translateGoBtn) translateGoBtn.disabled = true;
    translateResult.textContent = 'Translating…';
    if (translateDetected) translateDetected.textContent = 'Translation';
    try {
      const res = await window.aerosurf.translate({ text, source, target });
      if (res && res.ok) {
        translateResult.textContent = res.text;
        translateDetectedCode = res.detected || '';
        const fromName = source === 'auto'
          ? ((translateLanguages.find((l) => l.code === res.detected) || {}).name || 'Detected')
          : ((translateLanguages.find((l) => l.code === source) || {}).name || source);
        const toName = (translateLanguages.find((l) => l.code === target) || {}).name || target;
        if (translateDetected) translateDetected.textContent = fromName + ' → ' + toName;
        prefs.general.translateTarget = target;
        window.aerosurf.updatePrefs('general', { translateTarget: target });
      } else {
        translateResult.textContent = (res && res.error) || 'Could not translate that text.';
      }
    } catch {
      translateResult.textContent = 'Could not translate that text.';
    } finally {
      translateBusy = false;
      if (translateGoBtn) translateGoBtn.disabled = false;
    }
  }

  async function usePageText(selectionOnly) {
    if (!translateInput || !translateResult) return;
    translateResult.textContent = selectionOnly ? 'Reading the selection…' : 'Reading the page…';
    try {
      const res = await window.aerosurf.getPageText(!!selectionOnly);
      if (!res || !res.ok) {
        translateResult.textContent = (res && res.error) || 'Could not read the page.';
        return;
      }
      const text = String(res.text || '').trim();
      if (!text) {
        translateResult.textContent = selectionOnly ? 'Select text on the page first.' : 'This page has no readable text.';
        return;
      }
      translateInput.value = text;
      runTranslate();
    } catch {
      translateResult.textContent = 'Could not read the page.';
    }
  }

  function swapTranslateLanguages() {
    if (!translateSource || !translateTarget) return;
    let source = translateSource.value;
    if (source === 'auto') source = translateDetectedCode || translateTarget.value;
    const target = translateTarget.value;
    translateSource.value = target;
    translateTarget.value = source;
    const resultText = translateResult ? translateResult.textContent : '';
    if (translateInput && resultText && resultText !== 'Translating…') {
      translateInput.value = resultText;
    }
    runTranslate();
  }

  async function copyTranslation() {
    const text = translateResult ? translateResult.textContent : '';
    if (!text || text === 'Translating…') return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      ta.remove();
    }
    showToast('Translation copied');
  }

  if (translateBtn) {
    translateBtn.addEventListener('click', () => {
      translatePanel.classList.contains('hidden') ? openTranslatePanel() : setTranslatePanelOpen(false);
    });
  }
  if (translateCloseBtn) translateCloseBtn.addEventListener('click', () => setTranslatePanelOpen(false));
  if (translateGoBtn) translateGoBtn.addEventListener('click', runTranslate);
  if (translatePageBtn) translatePageBtn.addEventListener('click', () => usePageText(false));
  if (translateSelectionBtn) translateSelectionBtn.addEventListener('click', () => usePageText(true));
  if (translateSwapBtn) translateSwapBtn.addEventListener('click', swapTranslateLanguages);
  if (translateCopyBtn) translateCopyBtn.addEventListener('click', copyTranslation);
  if (translateTarget) {
    translateTarget.addEventListener('change', () => {
      prefs.general.translateTarget = translateTarget.value;
      window.aerosurf.updatePrefs('general', { translateTarget: translateTarget.value });
    });
  }
  if (translateInput) {
    translateInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        runTranslate();
      }
    });
  }

  // ---- LOGON PASSWORD ----
  // Optional password: no password means the logon screen opens on Enter.
  const passwordDialog = document.getElementById('password-dialog');
  const passwordDesc = document.getElementById('settings-password-desc');
  const passwordBtn = document.getElementById('settings-password-btn');
  const passwordNew = document.getElementById('password-new');
  const passwordConfirm = document.getElementById('password-confirm');
  const passwordError = document.getElementById('password-error');

  async function refreshPasswordUi() {
    if (!window.aerosurf.getPasswordStatus) return;
    let status = null;
    try { status = await window.aerosurf.getPasswordStatus(); } catch {}
    const on = !!(status && status.hasPassword);
    if (passwordDesc) {
      passwordDesc.textContent = on
        ? 'A password is asked on the logon screen before the browser opens.'
        : 'No password. Press Enter on the logon screen to open the browser.';
    }
    if (passwordBtn) passwordBtn.textContent = on ? 'Change password' : 'Set password';
  }

  function openPasswordDialog() {
    if (!passwordDialog) return;
    passwordNew.value = '';
    passwordConfirm.value = '';
    passwordError.textContent = '';
    passwordDialog.classList.remove('hidden');
    passwordNew.focus();
  }

  function closePasswordDialog() {
    if (passwordDialog) passwordDialog.classList.add('hidden');
  }

  if (passwordBtn) passwordBtn.addEventListener('click', openPasswordDialog);
  const passwordCancelBtn = document.getElementById('password-cancel-btn');
  if (passwordCancelBtn) passwordCancelBtn.addEventListener('click', closePasswordDialog);
  const passwordSaveBtn = document.getElementById('password-save-btn');
  if (passwordSaveBtn) passwordSaveBtn.addEventListener('click', async () => {
    const value = passwordNew.value;
    if (!value) {
      passwordError.textContent = 'Type a password, or press Remove password.';
      return;
    }
    if (value !== passwordConfirm.value) {
      passwordError.textContent = 'The two passwords do not match.';
      return;
    }
    await window.aerosurf.setPassword(value);
    closePasswordDialog();
    refreshPasswordUi();
    showToast('Logon password saved');
    setStatus('Logon password saved — it is asked before the browser opens');
  });
  const passwordRemoveBtn = document.getElementById('password-remove-btn');
  if (passwordRemoveBtn) passwordRemoveBtn.addEventListener('click', async () => {
    await window.aerosurf.setPassword('');
    closePasswordDialog();
    refreshPasswordUi();
    showToast('Logon password removed');
    setStatus('Logon password removed — Enter opens the browser');
  });
  if (passwordDialog) {
    passwordDialog.addEventListener('click', (e) => { if (e.target === passwordDialog) closePasswordDialog(); });
  }
  refreshPasswordUi();

  // ---- SETTINGS UI ----
  function switchSettingsTab(tab) {
    document.querySelectorAll('.settings-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.settings-page').forEach((p) => p.classList.toggle('hidden', p.dataset.page !== tab));
  }
  document.querySelectorAll('.settings-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchSettingsTab(btn.dataset.tab));
  });

  function applyShieldState(state) {
    shieldState = { ...shieldState, ...state };
    renderShieldUi();
  }

  function syncSettingsUi() {
    const homeInput = document.getElementById('settings-homepage');
    const searchSel = document.getElementById('settings-search');
    const suggestBtn = document.getElementById('settings-suggest-btn');
    const restoreBtn = document.getElementById('settings-restore-btn');
    const soundBtn = document.getElementById('settings-sound-btn');
    const uiSoundBtn = document.getElementById('settings-uisounds-btn');
    const themeSel = document.getElementById('settings-theme');
    const bubblesBtn = document.getElementById('settings-bubbles-btn');
    const bookmarksBarBtn = document.getElementById('settings-bookmarksbar-btn');
    const homeProfileBtn = document.getElementById('settings-homeprofile-btn');
    const homeWeatherBtn = document.getElementById('settings-homeweather-btn');
    const homeMusicBtn = document.getElementById('settings-homemusic-btn');
    const homeQuickLaunchBtn = document.getElementById('settings-homequicklaunch-btn');
    const waterBtn = document.getElementById('settings-watertouch-btn');
    const aeroRow = document.getElementById('settings-aero-row');
    const aeroBtn = document.getElementById('settings-aero-btn');
    const liteBtn = document.getElementById('settings-lite-btn');
    const hwBtn = document.getElementById('settings-hwaccel-btn');
    const soundFileDesc = document.getElementById('settings-sound-file-desc');
    const gpuDesc = document.getElementById('settings-gpu-desc');
    const shieldBtnSet = document.getElementById('settings-shield-btn');
    const strictSel = document.getElementById('settings-strictness');
    const cosmeticBtn = document.getElementById('settings-cosmetic-btn');
    const totalDesc = document.getElementById('shield-total-desc');
    const pausedDesc = document.getElementById('shield-paused-desc');
    const aboutInfo = document.getElementById('about-info');
    const aboutEngine = document.getElementById('about-engine');

    if (homeInput) homeInput.value = getHomepage();
    if (searchSel) searchSel.value = prefs.general.searchEngine || 'google';
    if (suggestBtn) suggestBtn.textContent = prefs.general.suggestEnabled === false ? 'Off' : 'On';
    if (restoreBtn) restoreBtn.textContent = prefs.general.restoreSession === false ? 'Off' : 'On';
    if (soundBtn) soundBtn.textContent = prefs.general.startupSound === false ? 'Off' : 'On';
    if (uiSoundBtn) uiSoundBtn.textContent = prefs.general.uiSounds === false ? 'Off' : 'On';
    if (soundFileDesc) {
      const customPath = prefs.general.startupSoundPath;
      soundFileDesc.textContent = customPath
        ? 'Using ' + String(customPath).split(/[\\/]/).pop() + '. Choose another file to replace it, or Default for the built-in chime.'
        : 'Using the built-in Frutiger Aero chime. Choose an MP3, WAV, OGG, M4A or FLAC file to use your own.';
    }
    if (themeSel) themeSel.value = prefs.appearance.theme || 'vista-sky';
    if (bubblesBtn) bubblesBtn.textContent = prefs.appearance.bubbles === false ? 'Off' : 'On';
    if (bookmarksBarBtn) bookmarksBarBtn.textContent = prefs.appearance.bookmarksBar === false ? 'Off' : 'On';
    if (homeProfileBtn) homeProfileBtn.textContent = prefs.appearance.homeProfile === false ? 'Off' : 'On';
    if (homeWeatherBtn) homeWeatherBtn.textContent = prefs.appearance.homeWeather === false ? 'Off' : 'On';
    if (homeMusicBtn) homeMusicBtn.textContent = prefs.appearance.homeMusic === false ? 'Off' : 'On';
    if (homeQuickLaunchBtn) homeQuickLaunchBtn.textContent = prefs.appearance.homeQuickLaunch === false ? 'Off' : 'On';
    if (waterBtn) waterBtn.textContent = prefs.appearance.waterTouch === false ? 'Off' : 'On';
    // Windows Aero switch: only meaningful on legacy Windows (7/8/8.1).
    if (aeroRow) aeroRow.style.display = system.legacy ? '' : 'none';
    if (aeroBtn) aeroBtn.textContent = prefs.appearance.liteMode ? 'Off' : 'On';
    if (liteBtn) liteBtn.textContent = prefs.appearance.liteMode ? 'Lite' : 'Full';
    if (hwBtn) hwBtn.textContent = window.aerosurf._hwAccel === false ? 'Off' : 'On';
    if (shieldBtnSet) shieldBtnSet.textContent = shieldState.enabled ? 'On' : 'Off';
    if (strictSel) strictSel.value = shieldState.strictness || 'full';
    if (cosmeticBtn) cosmeticBtn.textContent = shieldState.cosmeticFilters === false ? 'Off' : 'On';
    if (totalDesc) {
      const since = shieldState.sinceDate ? ' since ' + new Date(shieldState.sinceDate).toLocaleDateString() : '';
      totalDesc.textContent = (shieldState.blockedAllTime || 0) + ' ads & trackers blocked' + since + '. The counter also shows on the shield icon.';
    }
    if (pausedDesc) {
      const list = shieldState.pausedSites || [];
      pausedDesc.textContent = list.length ? list.join(', ') : 'None. Pause the Shield for any site from the shield icon in the toolbar.';
    }
    if (gpuDesc) {
      const gpu = system.gpu;
      if (!gpu) {
        gpuDesc.textContent = 'Graphics status unavailable.';
      } else if (/software|unavailable|disabled/.test(gpu.compositing + ' ' + gpu.rasterization)) {
        gpuDesc.textContent = 'Software rendering (' + gpu.compositing + '). Chromium found no usable GPU driver, so pages are painted on the CPU. Installing the AMD, Intel or NVIDIA graphics driver for this laptop is the biggest single speed-up available.';
      } else {
        gpuDesc.textContent = 'Hardware accelerated — compositing ' + gpu.compositing + ', rasterization ' + gpu.rasterization + '.';
      }
    }
    if (aboutInfo) {
      aboutInfo.textContent = `Version ${system.version || '3.0.0'} — running on ${osLabel()} (${system.electron ? 'Electron ' + system.electron : ''})`;
    }
    if (aboutEngine) {
      aboutEngine.textContent = system.chrome ? 'Chromium ' + system.chrome + ' rendering engine' : 'Chromium';
    }
  }

  // Homepage widget toggles: settings button id → appearance pref key.
  const HOME_WIDGET_BUTTONS = {
    'settings-homeprofile-btn': 'homeProfile',
    'settings-homeweather-btn': 'homeWeather',
    'settings-homemusic-btn': 'homeMusic',
    'settings-homequicklaunch-btn': 'homeQuickLaunch',
  };

  // Settings inputs (delegated listeners; elements exist from load)
  const settingsEl = document.getElementById('settings-panel');
  if (settingsEl) {
    settingsEl.addEventListener('change', (e) => {
      const id = e.target.id;
      if (id === 'settings-homepage') {
        const value = e.target.value.trim() || 'aero://home';
        prefs.general.homepage = value;
        window.aerosurf.updatePrefs('general', { homepage: value });
        setStatus('Homepage saved');
      } else if (id === 'settings-search') {
        prefs.general.searchEngine = e.target.value;
        searchInput.placeholder = 'Type to search';
    searchInput.title = 'Search with ' + (SEARCH_ENGINES[prefs.general.searchEngine] || SEARCH_ENGINES.google).name;
        window.aerosurf.updatePrefs('general', { searchEngine: e.target.value });
        saveJSON(STORAGE_KEYS.SETTINGS, { searchEngine: e.target.value });
      } else if (id === 'settings-theme') {
        applyTheme(e.target.value);
      } else if (id === 'settings-strictness') {
        window.aerosurf.shieldSetStrictness(e.target.value);
        setStatus('Protection level: ' + e.target.value + ' — rebuilding filter engine...');
      }
    });

    settingsEl.addEventListener('click', async (e) => {
      const id = e.target.id;
      if (id === 'settings-suggest-btn') {
        prefs.general.suggestEnabled = prefs.general.suggestEnabled === false;
        window.aerosurf.updatePrefs('general', { suggestEnabled: prefs.general.suggestEnabled });
        e.target.textContent = prefs.general.suggestEnabled === false ? 'Off' : 'On';
      } else if (id === 'settings-restore-btn') {
        prefs.general.restoreSession = prefs.general.restoreSession === false;
        window.aerosurf.updatePrefs('general', { restoreSession: prefs.general.restoreSession });
        e.target.textContent = prefs.general.restoreSession === false ? 'Off' : 'On';
        setStatus(prefs.general.restoreSession === false
          ? 'Session restore off — AeroSurf will start on your homepage'
          : 'Session restore on — your tabs come back next time');
      } else if (id === 'settings-sound-btn') {
        prefs.general.startupSound = prefs.general.startupSound === false;
        window.aerosurf.updatePrefs('general', { startupSound: prefs.general.startupSound });
        e.target.textContent = prefs.general.startupSound === false ? 'Off' : 'On';
      } else if (id === 'settings-uisounds-btn') {
        prefs.general.uiSounds = prefs.general.uiSounds === false;
        window.aerosurf.updatePrefs('general', { uiSounds: prefs.general.uiSounds });
        e.target.textContent = prefs.general.uiSounds === false ? 'Off' : 'On';
        if (prefs.general.uiSounds) playSound('toast');
      } else if (id === 'settings-sound-choose-btn') {
        const picked = await window.aerosurf.chooseStartupSound();
        if (picked && picked.ok) {
          prefs.general.startupSoundPath = picked.path;
          applyStartupSound(true);
          if (startupAudio) {
            startupAudio.volume = 0.65;
            startupAudio.currentTime = 0;
            startupAudio.play().catch(() => {});
          }
          syncSettingsUi();
          showToast('Startup sound updated');
          setStatus('Startup sound: ' + picked.file);
        } else if (picked && picked.error) {
          setStatus(picked.error);
        }
      } else if (id === 'settings-sound-reset-btn') {
        await window.aerosurf.resetStartupSound();
        prefs.general.startupSoundPath = null;
        applyStartupSound(false);
        syncSettingsUi();
        setStatus('Startup sound: built-in chime');
      } else if (HOME_WIDGET_BUTTONS[id]) {
        const key = HOME_WIDGET_BUTTONS[id];
        prefs.appearance[key] = prefs.appearance[key] === false;
        window.aerosurf.updatePrefs('appearance', { [key]: prefs.appearance[key] });
        e.target.textContent = prefs.appearance[key] === false ? 'Off' : 'On';
        setStatus(prefs.appearance[key] === false
          ? 'Hidden on the homepage — turn it back on here any time'
          : 'Shown on the homepage');
      } else if (id === 'settings-bookmarksbar-btn') {
        prefs.appearance.bookmarksBar = prefs.appearance.bookmarksBar === false;
        window.aerosurf.updatePrefs('appearance', { bookmarksBar: prefs.appearance.bookmarksBar });
        e.target.textContent = prefs.appearance.bookmarksBar === false ? 'Off' : 'On';
        applyBookmarksBar(prefs.appearance.bookmarksBar);
        setStatus(prefs.appearance.bookmarksBar === false
          ? 'Bookmarks bar hidden — turn it back on here any time'
          : 'Bookmarks bar shown');
      } else if (id === 'settings-bubbles-btn') {
        prefs.appearance.bubbles = prefs.appearance.bubbles === false;
        window.aerosurf.updatePrefs('appearance', { bubbles: prefs.appearance.bubbles });
        e.target.textContent = prefs.appearance.bubbles === false ? 'Off' : 'On';
        renderBubbles();
      } else if (id === 'settings-watertouch-btn') {
        prefs.appearance.waterTouch = prefs.appearance.waterTouch === false;
        window.aerosurf.updatePrefs('appearance', { waterTouch: prefs.appearance.waterTouch });
        e.target.textContent = prefs.appearance.waterTouch === false ? 'Off' : 'On';
      } else if (id === 'settings-aero-btn') {
        prefs.appearance.liteMode = !prefs.appearance.liteMode;
        window.aerosurf.updatePrefs('appearance', {
          liteMode: prefs.appearance.liteMode,
          liteModeAutoSet: true,
        });
        applyLiteMode(prefs.appearance.liteMode);
        e.target.textContent = prefs.appearance.liteMode ? 'Off' : 'On';
        const liteBtnEl = document.getElementById('settings-lite-btn');
        if (liteBtnEl) liteBtnEl.textContent = prefs.appearance.liteMode ? 'Lite' : 'Full';
        setStatus(prefs.appearance.liteMode ? 'Aero effects off — Lite mode' : 'Aero effects on — full glass');
      } else if (id === 'settings-lite-btn') {
        prefs.appearance.liteMode = !prefs.appearance.liteMode;
        window.aerosurf.updatePrefs('appearance', { liteMode: prefs.appearance.liteMode });
        applyLiteMode(prefs.appearance.liteMode);
        e.target.textContent = prefs.appearance.liteMode ? 'Lite' : 'Full';
        setStatus('Effects quality: ' + (prefs.appearance.liteMode ? 'Lite' : 'Full'));
      } else if (id === 'settings-hwaccel-btn') {
        const turnOn = window.aerosurf._hwAccel === false;
        window.aerosurf.updatePrefs('disableGpu', !turnOn);
        window.aerosurf._hwAccel = turnOn;
        e.target.textContent = turnOn ? 'On' : 'Off';
        showToast(turnOn ? 'Hardware acceleration on — relaunching...' : 'Hardware acceleration off — relaunching...');
        setTimeout(() => window.aerosurf.relaunchBrowser(), 1200);
      } else if (id === 'settings-shield-btn') {
        const state = await window.aerosurf.shieldToggle(!shieldState.enabled);
        applyShieldState(state);
      } else if (id === 'settings-cosmetic-btn') {
        const state = await window.aerosurf.shieldSetCosmetic(shieldState.cosmeticFilters === false);
        applyShieldState(state);
      } else if (id === 'settings-shield-reset-btn') {
        const state = await window.aerosurf.shieldResetStats();
        applyShieldState(state);
        syncSettingsUi();
      } else if (id === 'shield-unpause-all-btn') {
        const sites = (shieldState.pausedSites || []).slice();
        for (const site of sites) {
          // eslint-disable-next-line no-await-in-loop
          await window.aerosurf.shieldResumeForSite(site);
        }
      } else if (id === 'settings-studio-btn') {
        showOverlay('studio');
      } else if (id === 'settings-extensions-btn') {
        showOverlay('extensions');
      } else if (id === 'settings-store-btn') {
        hideOverlays();
        window.aerosurf.openWebStore();
      } else if (id === 'settings-undo-btn') {
        undoBookmarkDelete();
      }
    });
  }

  const homeInput = document.getElementById('settings-homepage');
  if (homeInput) {
    homeInput.addEventListener('change', () => {
      const raw = homeInput.value.trim();
      const value = raw || 'aero://home';
      prefs.general.homepage = value;
      homeInput.value = value;
      setStatus('Homepage saved');
    });
  }
  const searchSel = document.getElementById('settings-search');
  if (searchSel) {
    searchSel.addEventListener('change', () => {
      prefs.general.searchEngine = searchSel.value;
      saveJSON(STORAGE_KEYS.SETTINGS, { searchEngine: searchSel.value });
      searchInput.placeholder = 'Type to search';
    searchInput.title = 'Search with ' + (SEARCH_ENGINES[prefs.general.searchEngine] || SEARCH_ENGINES.google).name;
    });
  }
  const bubblesBtn = document.getElementById('settings-bubbles-btn');
  if (bubblesBtn) {
    bubblesBtn.addEventListener('click', () => {
      prefs.appearance.bubbles = prefs.appearance.bubbles === false;
      saveJSON(STORAGE_KEYS.SETTINGS, { bubbles: prefs.appearance.bubbles });
      bubblesBtn.textContent = prefs.appearance.bubbles === false ? 'Off' : 'On';
      renderBubbles();
    });
  }
  const extInSettings = document.getElementById('settings-extensions-btn');
  if (extInSettings) extInSettings.addEventListener('click', () => showOverlay('extensions'));
  const undoBtn = document.getElementById('settings-undo-btn');
  if (undoBtn) undoBtn.addEventListener('click', undoBookmarkDelete);

  window.aerosurf.onShieldUpdated((data) => {
    setStatus(data && data.ok ? 'Shield filter lists refreshed.' : 'Shield refresh failed — will retry later.');
  });

  // ======================================================================
  // BROWSER EXTRAS PACK
  // ======================================================================
  let extraTimers = [];
  function addExtraTimer(id) { extraTimers.push(id); }
  function stopExtraTimers() {
    extraTimers.forEach((id) => { clearInterval(id); clearTimeout(id); });
    extraTimers = [];
  }

  // ---- Theme Studio helpers ----
  function clampOpacity(n) {
    const value = Number(n);
    if (isNaN(value)) return 0.85;
    return Math.max(0.2, Math.min(1, value));
  }
  function clampNumber(n, min, max, fallback) {
    const value = Number(n);
    if (isNaN(value)) return fallback;
    return Math.max(min, Math.min(max, value));
  }
  function validHexColor(hex, fallback) {
    const value = String(hex || '').trim();
    return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
  }
  function hexToRgb(hex, fallback = '#bfe6ff') {
    const clean = validHexColor(hex, fallback).replace('#', '');
    return { r: parseInt(clean.slice(0, 2), 16), g: parseInt(clean.slice(2, 4), 16), b: parseInt(clean.slice(4, 6), 16) };
  }
  function rgbaFromHex(hex, alpha) {
    const c = hexToRgb(hex);
    const a = Math.max(0, Math.min(1, Number(alpha) || 0)).toFixed(2);
    return 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + a + ')';
  }
  function darkenHex(hex, amount) {
    const c = hexToRgb(hex);
    const d = (v) => Math.max(0, Math.min(255, Math.round(v * (1 - amount))));
    return 'rgb(' + d(c.r) + ', ' + d(c.g) + ', ' + d(c.b) + ')';
  }
  function lightenHex(hex, amount) {
    const c = hexToRgb(hex);
    const l = (v) => Math.min(255, Math.round(v + (255 - v) * amount));
    return 'rgb(' + l(c.r) + ', ' + l(c.g) + ', ' + l(c.b) + ')';
  }
  function perceivedBrightness(hex) {
    const c = hexToRgb(hex);
    return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
  }
  function contrastText(hex) {
    return perceivedBrightness(hex) < 0.62 ? '#ffffff' : '#102434';
  }

  const STUDIO_DEFAULTS = {
    glass: '#bfe6ff', opacity: 0.85, tabColor: '#7fc8f5', accent: '#1a96e8', toolbar: 'glass', wallpaper: '',
    customWallpaper: '', customWallpaperName: '', wallpaperDim: 0, wallpaperBlur: 0, blur: 18, saturation: 140,
    gloss: 70, radius: 10, shadow: 60, tabs: 'glossy', font: 'segoe', preset: 'vista-sky',
    homeTint: true, applyHomeWallpaper: false, savedThemes: [],
  };
  const STUDIO_LOOK_KEYS = [
    'glass', 'opacity', 'tabColor', 'accent', 'toolbar', 'wallpaper', 'customWallpaper', 'customWallpaperName',
    'wallpaperDim', 'wallpaperBlur', 'blur', 'saturation', 'gloss', 'radius', 'shadow', 'tabs', 'font',
    'homeTint', 'applyHomeWallpaper',
  ];
  const WALLPAPER_OPTIONS = [
    { file: '', label: 'Default Aero backdrop' },
    { file: 'aero-sky.svg', label: 'Aero Sky' },
    { file: 'bliss-meadow.svg', label: 'Bliss Meadow' },
    { file: 'coral-reef.svg', label: 'Coral Reef' },
    { file: 'eco-dew.svg', label: 'Eco Dew' },
    { file: 'tropical-lagoon.svg', label: 'Tropical Lagoon' },
  ];
  const STUDIO_FONTS = {
    segoe: { label: 'Segoe UI — Windows Aero', stack: '"Segoe UI", "Noto Sans", "Ubuntu", "Cantarell", "Lucida Grande", Tahoma, Arial, sans-serif' },
    rounded: { label: 'Trebuchet — soft rounded', stack: '"Trebuchet MS", "Segoe UI", "Noto Sans", "Ubuntu", Verdana, sans-serif' },
    humanist: { label: 'Verdana — clear humanist', stack: 'Verdana, "Segoe UI", "Noto Sans", "Ubuntu", Geneva, sans-serif' },
    serif: { label: 'Georgia — elegant serif', stack: 'Georgia, "Times New Roman", "Noto Serif", serif' },
    mono: { label: 'Consolas — technical mono', stack: '"Cascadia Mono", Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace' },
  };

  function makeLook(overrides) {
    const look = {};
    const src = overrides || {};
    STUDIO_LOOK_KEYS.forEach((k) => {
      look[k] = Object.prototype.hasOwnProperty.call(src, k) ? src[k] : STUDIO_DEFAULTS[k];
    });
    return look;
  }
  function makePreset(id, name, tagline, theme, overrides) {
    return { id, name, tagline, theme, values: makeLook(overrides) };
  }

  // Curated Frutiger Aero looks. Each preset sets the base theme too, so dark
  // presets always keep readable light text.
  const THEME_PRESETS = [
    makePreset('vista-sky', 'Vista Sky', 'The classic Portalicious blue glass', 'vista-sky', {}),
    makePreset('win7-aero', 'Windows 7 Aero', 'Deep blue glass with heavy gloss', 'win7-aero', {
      glass: '#a9d9ff', opacity: 0.8, tabColor: '#63bdf2', accent: '#0f83c9', wallpaper: 'aero-sky.svg',
      blur: 24, saturation: 165, gloss: 90, radius: 8, shadow: 75, tabs: 'glossy', font: 'segoe',
    }),
    makePreset('aqua-glass', 'Aqua Glass', 'Crystal clear turquoise lagoon', 'vista-sky', {
      glass: '#9fe8ff', opacity: 0.72, tabColor: '#48c6ff', accent: '#00a6e0', wallpaper: 'tropical-lagoon.svg',
      blur: 28, saturation: 170, gloss: 100, radius: 18, shadow: 70, tabs: 'glossy', font: 'segoe',
    }),
    makePreset('lagoon-gloss', 'Lagoon Gloss', 'Sea-green glass and coral light', 'vista-sky', {
      glass: '#8ee7df', opacity: 0.78, tabColor: '#2fc7c1', accent: '#0d9488', wallpaper: 'coral-reef.svg',
      blur: 22, saturation: 155, gloss: 85, radius: 14, shadow: 65, tabs: 'glossy', font: 'segoe',
    }),
    makePreset('mint-breeze', 'Mint Breeze', 'Fresh eco green with pill tabs', 'vista-sky', {
      glass: '#c8f7dd', opacity: 0.82, tabColor: '#4fd692', accent: '#18a558', wallpaper: 'eco-dew.svg',
      blur: 18, saturation: 140, gloss: 65, radius: 12, shadow: 55, tabs: 'pill', font: 'segoe',
    }),
    makePreset('sakura-soda', 'Sakura Soda', 'Soft pink glass with a bubbly glow', 'vista-sky', {
      glass: '#ffd6ea', opacity: 0.8, tabColor: '#ff9dcc', accent: '#e64c9a', wallpaper: '',
      blur: 22, saturation: 150, gloss: 85, radius: 18, shadow: 65, tabs: 'pill', font: 'rounded',
    }),
    makePreset('sunset-chrome', 'Sunset Chrome', 'Warm peach glass and orange light', 'vista-sky', {
      glass: '#ffd4b8', opacity: 0.78, tabColor: '#ff9e6b', accent: '#f0642d', wallpaper: 'aero-sky.svg',
      blur: 18, saturation: 160, gloss: 75, radius: 12, shadow: 60, tabs: 'glossy', font: 'segoe',
    }),
    makePreset('golden-hour', 'Golden Hour', 'Mellow yellow glass over meadow green', 'vista-sky', {
      glass: '#ffeab3', opacity: 0.82, tabColor: '#f7c65b', accent: '#d9991e', wallpaper: 'bliss-meadow.svg',
      blur: 16, saturation: 135, gloss: 65, radius: 10, shadow: 55, tabs: 'flat', font: 'humanist',
    }),
    makePreset('aurora', 'Northern Lights', 'Luminous aqua and mint aurora', 'vista-sky', {
      glass: '#b7f4ff', opacity: 0.75, tabColor: '#7ce0d3', accent: '#23b5a4', wallpaper: 'eco-dew.svg',
      blur: 28, saturation: 190, gloss: 95, radius: 20, shadow: 70, tabs: 'pill', font: 'segoe',
    }),
    makePreset('candy-cloud', 'Candy Cloud', 'Lavender glass with round pastel tabs', 'vista-sky', {
      glass: '#f3d9ff', opacity: 0.82, tabColor: '#c58cff', accent: '#9b5de5', wallpaper: '',
      blur: 24, saturation: 160, gloss: 90, radius: 22, shadow: 65, tabs: 'pill', font: 'rounded',
    }),
    makePreset('classic-silver', 'Classic Silver', 'Windows 7 Basic with flat silver chrome', 'win7-basic', {
      glass: '#dbe4ec', opacity: 0.95, tabColor: '#b9c5d3', accent: '#4d7aa8', toolbar: 'classic', wallpaper: '',
      blur: 0, saturation: 100, gloss: 20, radius: 4, shadow: 30, tabs: 'flat', font: 'humanist',
    }),
    makePreset('midnight-ocean', 'Midnight Ocean', 'Deep blue night glass and bright links', 'midnight', {
      glass: '#16324f', opacity: 0.86, tabColor: '#2a6a9e', accent: '#4aa8ff', wallpaper: 'aero-sky.svg',
      blur: 26, saturation: 140, gloss: 45, radius: 12, shadow: 80, tabs: 'flat', font: 'segoe',
    }),
    makePreset('midnight-aurora', 'Midnight Aurora', 'Dark teal glass with glowing aurora', 'midnight', {
      glass: '#1c2f49', opacity: 0.84, tabColor: '#3f6ea0', accent: '#57c7ff', wallpaper: 'tropical-lagoon.svg',
      blur: 30, saturation: 170, gloss: 55, radius: 16, shadow: 85, tabs: 'pill', font: 'segoe',
    }),
    makePreset('graphite-frost', 'Graphite Frost', 'Calm dark graphite with frost blue accents', 'midnight', {
      glass: '#2b3442', opacity: 0.88, tabColor: '#4b5d75', accent: '#7aa7d9', wallpaper: 'aero-sky.svg',
      blur: 18, saturation: 110, gloss: 30, radius: 8, shadow: 60, tabs: 'flat', font: 'humanist',
    }),
  ];

  function validWallpaper(value) {
    if (typeof value !== 'string') return '';
    if (value === 'custom' || WALLPAPER_OPTIONS.some((w) => w.file === value)) return value;
    return '';
  }
  function cleanLook(source) {
    const out = {};
    const src = source && typeof source === 'object' ? source : {};
    STUDIO_LOOK_KEYS.forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(src, key)) out[key] = src[key];
    });
    return out;
  }
  function normalizeStudio(input) {
    const raw = { ...STUDIO_DEFAULTS, ...(input || {}) };
    const savedThemes = Array.isArray(raw.savedThemes) ? raw.savedThemes.slice(0, 24).map((t) => {
      if (!t || typeof t !== 'object' || !t.name) return null;
      return {
        id: String(t.id || ('my-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6))),
        name: String(t.name).slice(0, 48),
        theme: typeof t.theme === 'string' ? t.theme : '',
        values: cleanLook(t.values || t),
      };
    }).filter(Boolean) : [];
    return {
      ...raw,
      glass: validHexColor(raw.glass, STUDIO_DEFAULTS.glass),
      tabColor: validHexColor(raw.tabColor, STUDIO_DEFAULTS.tabColor),
      accent: validHexColor(raw.accent, STUDIO_DEFAULTS.accent),
      opacity: clampOpacity(raw.opacity),
      blur: clampNumber(raw.blur, 0, 40, STUDIO_DEFAULTS.blur),
      saturation: clampNumber(raw.saturation, 80, 220, STUDIO_DEFAULTS.saturation),
      gloss: clampNumber(raw.gloss, 0, 100, STUDIO_DEFAULTS.gloss),
      radius: clampNumber(raw.radius, 0, 28, STUDIO_DEFAULTS.radius),
      shadow: clampNumber(raw.shadow, 0, 100, STUDIO_DEFAULTS.shadow),
      wallpaperDim: clampNumber(raw.wallpaperDim, 0, 80, 0),
      wallpaperBlur: clampNumber(raw.wallpaperBlur, 0, 24, 0),
      toolbar: raw.toolbar === 'classic' ? 'classic' : 'glass',
      tabs: ['glossy', 'pill', 'flat'].includes(raw.tabs) ? raw.tabs : 'glossy',
      font: STUDIO_FONTS[raw.font] ? raw.font : 'segoe',
      wallpaper: validWallpaper(raw.wallpaper),
      customWallpaper: typeof raw.customWallpaper === 'string' ? raw.customWallpaper : '',
      customWallpaperName: typeof raw.customWallpaperName === 'string' ? raw.customWallpaperName : '',
      preset: typeof raw.preset === 'string' ? raw.preset : 'custom',
      homeTint: raw.homeTint !== false,
      applyHomeWallpaper: !!raw.applyHomeWallpaper,
      savedThemes,
    };
  }
  function studioPrefs() {
    const s = (prefs.appearance && prefs.appearance.studio) || {};
    return normalizeStudio({ ...STUDIO_DEFAULTS, ...s });
  }
  function wallpaperUrlFor(s) {
    if (s.wallpaper === 'custom' && s.customWallpaper) return s.customWallpaper;
    if (s.wallpaper === 'custom') return '';
    if (s.wallpaper && WALLPAPER_OPTIONS.some((w) => w.file === s.wallpaper)) return 'wallpapers/' + s.wallpaper;
    return '';
  }
  function wallpaperCssFor(s) {
    const url = wallpaperUrlFor(s);
    return url ? 'url("' + url.replace(/"/g, '%22') + '") center / cover no-repeat' : '';
  }
  function presetDisplayName(s) {
    const savedMatch = /^saved:(.+)$/.exec(String(s.preset || ''));
    if (savedMatch) {
      const saved = s.savedThemes.find((t) => t.id === savedMatch[1]);
      if (saved) return saved.name;
    }
    const preset = THEME_PRESETS.find((p) => p.id === s.preset);
    return preset ? preset.name : 'Custom mix';
  }

  function applyThemeStudio(studio) {
    const s = normalizeStudio(studio || studioPrefs());
    const root = document.documentElement;
    root.style.setProperty('--studio-glass', rgbaFromHex(s.glass, s.opacity));
    root.style.setProperty('--studio-glass-light', rgbaFromHex(s.glass, Math.min(1, s.opacity + 0.1)));
    root.style.setProperty('--studio-glass-dark', rgbaFromHex(s.glass, Math.min(1, s.opacity + 0.12)));
    root.style.setProperty('--studio-glass-soft', rgbaFromHex(s.glass, Math.max(0.1, s.opacity - 0.25)));
    root.style.setProperty('--studio-glass-edge', darkenHex(s.glass, 0.35));
    root.style.setProperty('--studio-tab', s.tabColor);
    root.style.setProperty('--studio-tab-light', lightenHex(s.tabColor, 0.35));
    root.style.setProperty('--studio-tab-dark', darkenHex(s.tabColor, 0.22));
    root.style.setProperty('--studio-tab-text', contrastText(s.tabColor));
    root.style.setProperty('--studio-accent', s.accent);
    root.style.setProperty('--studio-accent-light', lightenHex(s.accent, 0.35));
    root.style.setProperty('--studio-accent-dark', darkenHex(s.accent, 0.28));
    root.style.setProperty('--studio-accent-soft', rgbaFromHex(s.accent, 0.18));
    root.style.setProperty('--studio-accent-glow', rgbaFromHex(s.accent, 0.45));
    root.style.setProperty('--studio-bg-top', darkenHex(s.accent, 0.55));
    root.style.setProperty('--studio-bg-mid', s.accent);
    root.style.setProperty('--studio-bg-bottom', lightenHex(s.glass, 0.15));
    root.style.setProperty('--studio-blur', s.blur + 'px');
    root.style.setProperty('--studio-sat', s.saturation + '%');
    root.style.setProperty('--studio-gloss-alpha', (s.gloss / 100 * 0.65).toFixed(2));
    root.style.setProperty('--studio-radius', s.radius + 'px');
    const sh = s.shadow;
    const shadow = sh <= 0 ? 'none' : '0 ' + Math.round(12 + sh * 0.22) + 'px ' + Math.round(24 + sh * 0.55) + 'px rgba(4, 38, 74, ' + (0.12 + sh * 0.0045).toFixed(2) + '), 0 3px 10px rgba(4, 38, 74, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.92)';
    root.style.setProperty('--studio-shell-shadow', shadow);
    root.style.setProperty('--studio-font', (STUDIO_FONTS[s.font] || STUDIO_FONTS.segoe).stack);
    root.style.setProperty('--studio-wallpaper-dim', (s.wallpaperDim / 100).toFixed(2));
    root.style.setProperty('--studio-wallpaper-blur', s.wallpaperBlur + 'px');
    root.setAttribute('data-studio', 'on');
    root.setAttribute('data-studio-toolbar', s.toolbar);
    root.setAttribute('data-studio-tabs', s.tabs);
    root.setAttribute('data-studio-font', s.font);
    const darkStudio = prefs.appearance.theme === 'midnight' && perceivedBrightness(s.glass) < 0.5;
    if (darkStudio) root.setAttribute('data-studio-dark', 'on');
    else root.removeAttribute('data-studio-dark');
    const wallUrl = wallpaperUrlFor(s);
    if (wallUrl) {
      root.setAttribute('data-studio-wallpaper', 'on');
      root.style.setProperty('--studio-wallpaper', 'url("' + wallUrl.replace(/"/g, '%22') + '")');
    } else {
      root.removeAttribute('data-studio-wallpaper');
      root.style.removeProperty('--studio-wallpaper');
    }
    prefs.appearance.studio = s;
  }

  function updateStudioPreview() {
    const s = studioPrefs();
    const root = document.documentElement;
    const back = document.getElementById('ts-live-backdrop');
    const win = document.getElementById('ts-live-window');
    const chrome = document.getElementById('ts-live-chrome');
    const tab = document.getElementById('ts-live-tab');
    const accentDot = document.getElementById('ts-live-accent');
    const cta = document.getElementById('ts-live-cta');
    const wallCss = wallpaperCssFor(s);
    if (back) {
      if (wallCss) {
        const dim = (s.wallpaperDim / 100).toFixed(2);
        back.style.background = 'linear-gradient(rgba(4, 18, 34, ' + dim + '), rgba(4, 18, 34, ' + dim + ')), ' + wallCss;
      } else {
        back.style.background = 'linear-gradient(160deg, ' + darkenHex(s.accent, 0.45) + ', ' + s.accent + ' 52%, ' + lightenHex(s.glass, 0.18) + ')';
      }
      back.style.filter = s.wallpaperBlur > 0 ? 'blur(' + Math.round(s.wallpaperBlur / 2) + 'px)' : 'none';
    }
    if (win) {
      win.style.borderRadius = s.radius + 'px';
      win.style.boxShadow = s.shadow <= 0 ? 'none' : '0 18px 40px rgba(0, 30, 60, ' + (0.18 + s.shadow * 0.0025).toFixed(2) + ')';
      win.style.fontFamily = (STUDIO_FONTS[s.font] || STUDIO_FONTS.segoe).stack;
    }
    if (chrome) {
      if (s.toolbar === 'classic') {
        chrome.style.background = 'linear-gradient(180deg, #f2f5fa 0%, #e4e9f2 48%, #d7deea 100%)';
      } else {
        chrome.style.background = 'linear-gradient(180deg, ' + rgbaFromHex(s.glass, Math.min(1, s.opacity + 0.12)) + ' 0%, ' + rgbaFromHex(s.glass, s.opacity) + ' 55%, ' + rgbaFromHex(s.glass, Math.min(1, s.opacity + 0.1)) + ' 100%)';
      }
    }
    if (tab) {
      tab.style.background = 'linear-gradient(180deg, #ffffff 0%, ' + lightenHex(s.tabColor, 0.35) + ' 42%, ' + s.tabColor + ' 100%)';
      tab.style.color = contrastText(s.tabColor);
      tab.style.borderRadius = s.tabs === 'pill' ? '999px' : (s.tabs === 'flat' ? '3px 3px 0 0' : '8px 8px 0 0');
      if (s.toolbar === 'classic') tab.style.background = '#c9d3e0';
    }
    if (accentDot) accentDot.style.background = s.accent;
    if (cta) cta.style.background = 'linear-gradient(180deg, ' + lightenHex(s.accent, 0.25) + ', ' + s.accent + ')', cta.style.boxShadow = 'inset 0 1px 0 rgba(255,255,255,.55), 0 2px 6px ' + rgbaFromHex(s.accent, 0.45);
    const currentLabel = document.getElementById('ts-current-preset');
    if (currentLabel) currentLabel.innerHTML = 'Current look: <b>' + escapeHtml(presetDisplayName(s)) + '</b>';
    const badge = document.getElementById('ts-preset-badge');
    if (badge) badge.textContent = presetDisplayName(s);
    root.style.setProperty('--studio-live-accent', s.accent);
  }

  function studioControlValue(id, fallback) {
    const el = document.getElementById(id);
    return el ? el.value : fallback;
  }
  function readStudioControls() {
    const cur = studioPrefs();
    const opacityRaw = parseInt(studioControlValue('ts-opacity', String(Math.round(cur.opacity * 100))), 10);
    return normalizeStudio({
      ...cur,
      glass: studioControlValue('ts-glass', cur.glass),
      opacity: isNaN(opacityRaw) ? cur.opacity : clampOpacity(opacityRaw / 100),
      tabColor: studioControlValue('ts-tab', cur.tabColor),
      accent: studioControlValue('ts-accent', cur.accent),
      toolbar: studioControlValue('ts-toolbar', cur.toolbar),
      wallpaper: studioControlValue('ts-wallpaper', cur.wallpaper),
      wallpaperDim: studioControlValue('ts-wdim', cur.wallpaperDim),
      wallpaperBlur: studioControlValue('ts-wblur', cur.wallpaperBlur),
      blur: studioControlValue('ts-blur', cur.blur),
      saturation: studioControlValue('ts-saturation', cur.saturation),
      gloss: studioControlValue('ts-gloss', cur.gloss),
      radius: studioControlValue('ts-radius', cur.radius),
      shadow: studioControlValue('ts-shadow', cur.shadow),
      tabs: studioControlValue('ts-tabs', cur.tabs),
      font: studioControlValue('ts-font', cur.font),
      homeTint: cur.homeTint !== false,
      applyHomeWallpaper: !!cur.applyHomeWallpaper,
      savedThemes: cur.savedThemes,
      customWallpaper: cur.customWallpaper,
      customWallpaperName: cur.customWallpaperName,
    });
  }
  function setStudioRangeLabels(s) {
    const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
    set('ts-opacity-label', Math.round(s.opacity * 100) + '%');
    set('ts-blur-label', Math.round(s.blur) + 'px');
    set('ts-saturation-label', Math.round(s.saturation) + '%');
    set('ts-gloss-label', Math.round(s.gloss) + '%');
    set('ts-radius-label', Math.round(s.radius) + 'px');
    set('ts-shadow-label', Math.round(s.shadow) + '%');
    set('ts-wdim-label', Math.round(s.wallpaperDim) + '%');
    set('ts-wblur-label', Math.round(s.wallpaperBlur) + 'px');
    set('ts-glass-hex', s.glass);
    set('ts-tab-hex', s.tabColor);
    set('ts-accent-hex', s.accent);
  }
  function syncStudioControls(s) {
    const set = (id, value) => {
      const el = document.getElementById(id);
      if (el && value !== undefined && value !== null) el.value = String(value);
    };
    set('ts-glass', s.glass);
    set('ts-tab', s.tabColor);
    set('ts-accent', s.accent);
    set('ts-opacity', Math.round(s.opacity * 100));
    set('ts-blur', Math.round(s.blur));
    set('ts-saturation', Math.round(s.saturation));
    set('ts-gloss', Math.round(s.gloss));
    set('ts-radius', Math.round(s.radius));
    set('ts-shadow', Math.round(s.shadow));
    set('ts-toolbar', s.toolbar);
    set('ts-tabs', s.tabs);
    set('ts-font', s.font);
    set('ts-wdim', Math.round(s.wallpaperDim));
    set('ts-wblur', Math.round(s.wallpaperBlur));
    const wall = document.getElementById('ts-wallpaper');
    if (wall) {
      const wanted = s.wallpaper || '';
      wall.value = wanted;
      if (wall.value !== wanted) wall.value = '';
    }
    setStudioRangeLabels(s);
    const tintBtn = document.getElementById('ts-home-tint-btn');
    if (tintBtn) tintBtn.textContent = 'Home tint: ' + (s.homeTint ? 'On' : 'Off');
    const wallBtn = document.getElementById('ts-home-wall-btn');
    if (wallBtn) wallBtn.textContent = 'Home wallpaper: ' + (s.applyHomeWallpaper ? 'On' : 'Off');
    const note = document.getElementById('ts-wallpaper-note');
    if (note) {
      note.textContent = s.wallpaper === 'custom' && s.customWallpaperName
        ? 'Custom image: ' + s.customWallpaperName
        : (s.wallpaper ? 'Built-in wallpaper selected.' : 'Using the default Aero backdrop.');
    }
  }
  function markStudioCustom() {
    const badge = document.getElementById('ts-preset-badge');
    if (badge) badge.textContent = 'Custom mix';
    const label = document.getElementById('ts-current-preset');
    if (label) label.innerHTML = 'Current look: <b>Custom mix</b>';
    document.querySelectorAll('.ts-preset.active').forEach((el) => el.classList.remove('active'));
    document.querySelectorAll('.ts-saved-row.active').forEach((el) => el.classList.remove('active'));
  }
  function commitStudio(next, opts) {
    const s = normalizeStudio(next);
    applyThemeStudio(s);
    window.aerosurf.updatePrefs('appearance', { studio: s });
    syncSettingsUi();
    if (opts && opts.rerender) openThemeStudio();
    else {
      setStudioRangeLabels(s);
      updateStudioPreview();
      markStudioCustom();
    }
  }
  function applyStudioPreset(id) {
    const preset = THEME_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    if (preset.theme && prefs.appearance.theme !== preset.theme) applyTheme(preset.theme);
    const base = studioPrefs();
    const next = normalizeStudio({ ...base, ...preset.values, savedThemes: base.savedThemes, preset: preset.id });
    applyThemeStudio(next);
    window.aerosurf.updatePrefs('appearance', { studio: next });
    syncSettingsUi();
    const badge = document.getElementById('ts-preset-badge');
    if (badge) badge.textContent = preset.name;
    const label = document.getElementById('ts-current-preset');
    if (label) label.innerHTML = 'Current look: <b>' + escapeHtml(preset.name) + '</b>';
    document.querySelectorAll('.ts-preset').forEach((el) => el.classList.toggle('active', el.dataset.preset === preset.id));
    document.querySelectorAll('.ts-saved-row').forEach((el) => el.classList.remove('active'));
    syncStudioControls(next);
    updateStudioPreview();
    showToast('Theme applied: ' + preset.name);
  }
  function resetStudio() {
    const base = studioPrefs();
    if (prefs.appearance.theme !== 'vista-sky') applyTheme('vista-sky');
    const next = normalizeStudio({ ...STUDIO_DEFAULTS, savedThemes: base.savedThemes, preset: 'vista-sky' });
    applyThemeStudio(next);
    window.aerosurf.updatePrefs('appearance', { studio: next });
    syncSettingsUi();
    openThemeStudio();
    showToast('Theme Studio reset');
  }
  function savedThemeSnapshot(s) {
    return cleanLook(normalizeStudio({ ...STUDIO_DEFAULTS, ...cleanLook(s), savedThemes: [] }));
  }
  function persistSavedThemes(list, presetId) {
    const base = studioPrefs();
    const next = normalizeStudio({ ...base, savedThemes: list, preset: presetId || base.preset });
    applyThemeStudio(next);
    window.aerosurf.updatePrefs('appearance', { studio: next });
    syncSettingsUi();
    openThemeStudio();
  }
  function saveCurrentTheme() {
    const input = document.getElementById('ts-theme-name');
    const current = studioPrefs();
    const name = (input && input.value.trim() ? input.value.trim() : 'My theme ' + (current.savedThemes.length + 1)).slice(0, 48);
    const existing = current.savedThemes.find((t) => t.name.toLowerCase() === name.toLowerCase());
    const entry = {
      id: existing ? existing.id : 'my-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      name,
      theme: prefs.appearance.theme || 'vista-sky',
      values: savedThemeSnapshot(current),
    };
    const list = [entry, ...current.savedThemes.filter((t) => String(t.id) !== String(entry.id))].slice(0, 24);
    persistSavedThemes(list, 'saved:' + entry.id);
    showToast('Theme saved: ' + name);
    const msg = document.getElementById('ts-theme-msg');
    if (msg) { msg.className = 'ts-msg'; msg.textContent = 'Saved “' + name + '”. Find it under My themes.'; }
  }
  function applySavedTheme(id) {
    const base = studioPrefs();
    const saved = base.savedThemes.find((t) => String(t.id) === String(id));
    if (!saved) return;
    if (saved.theme && THEMES.some((t) => t.id === saved.theme) && prefs.appearance.theme !== saved.theme) applyTheme(saved.theme);
    const next = normalizeStudio({ ...base, ...saved.values, savedThemes: base.savedThemes, preset: 'saved:' + saved.id });
    applyThemeStudio(next);
    window.aerosurf.updatePrefs('appearance', { studio: next });
    syncSettingsUi();
    const badge = document.getElementById('ts-preset-badge');
    if (badge) badge.textContent = saved.name;
    const label = document.getElementById('ts-current-preset');
    if (label) label.innerHTML = 'Current look: <b>' + escapeHtml(saved.name) + '</b>';
    document.querySelectorAll('.ts-preset').forEach((el) => el.classList.remove('active'));
    document.querySelectorAll('.ts-saved-row').forEach((el) => el.classList.toggle('active', el.dataset.savedId === String(saved.id)));
    syncStudioControls(next);
    updateStudioPreview();
    showToast('Theme applied: ' + saved.name);
  }
  function deleteSavedTheme(id) {
    const base = studioPrefs();
    const list = base.savedThemes.filter((t) => String(t.id) !== String(id));
    const wasActive = base.preset === 'saved:' + id;
    persistSavedThemes(list, wasActive ? 'custom' : base.preset);
    if (wasActive) markStudioCustom();
    showToast('Saved theme deleted');
  }
  async function copyThemeJson() {
    const s = studioPrefs();
    const payload = {
      app: 'Portalicious Theme Studio', version: 1, name: presetDisplayName(s),
      baseTheme: prefs.appearance.theme || 'vista-sky', values: savedThemeSnapshot(s),
    };
    const text = JSON.stringify(payload, null, 2);
    const area = document.getElementById('ts-theme-import');
    if (area) area.value = text;
    let copied = false;
    try { await navigator.clipboard.writeText(text); copied = true; } catch {}
    if (!copied && area) {
      area.focus();
      area.select();
      try { copied = document.execCommand('copy'); } catch {}
    }
    const msg = document.getElementById('ts-theme-msg');
    if (msg) {
      msg.className = 'ts-msg';
      msg.textContent = copied ? 'Theme JSON copied to the clipboard. Paste it below or share it.' : 'Theme JSON is in the box below — copy it from there.';
    }
    showToast(copied ? 'Theme JSON copied' : 'Theme JSON ready');
  }
  function importThemeJson() {
    const area = document.getElementById('ts-theme-import');
    const msg = document.getElementById('ts-theme-msg');
    const bad = (t) => { if (msg) { msg.className = 'ts-msg bad'; msg.textContent = t; } };
    const text = area ? area.value.trim() : '';
    if (!text) { bad('Paste theme JSON into the box first.'); return; }
    let data;
    try { data = JSON.parse(text); } catch (err) { bad('That is not valid JSON: ' + err.message); return; }
    const values = data && typeof data === 'object' ? (data.values && typeof data.values === 'object' ? data.values : data) : null;
    if (!values || typeof values !== 'object' || Array.isArray(values)) { bad('Theme JSON must be an object with theme colours and settings.'); return; }
    const base = studioPrefs();
    const input = document.getElementById('ts-theme-name');
    const name = String((input && input.value.trim()) || (data && data.name) || 'Imported theme').slice(0, 48);
    const normalized = normalizeStudio({ ...STUDIO_DEFAULTS, ...cleanLook(values), savedThemes: [] });
    const baseTheme = data && THEMES.some((t) => t.id === data.baseTheme) ? data.baseTheme : '';
    const entry = {
      id: 'my-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      name, theme: baseTheme, values: savedThemeSnapshot(normalized),
    };
    const list = [entry, ...base.savedThemes.filter((t) => t.name.toLowerCase() !== name.toLowerCase())].slice(0, 24);
    if (entry.theme && prefs.appearance.theme !== entry.theme) applyTheme(entry.theme);
    const next = normalizeStudio({ ...base, ...entry.values, savedThemes: list, preset: 'saved:' + entry.id });
    applyThemeStudio(next);
    window.aerosurf.updatePrefs('appearance', { studio: next });
    syncSettingsUi();
    openThemeStudio();
    showToast('Theme imported: ' + name);
  }
  function randomizeStudio() {
    const cur = studioPrefs();
    const choices = THEME_PRESETS.filter((p) => p.id !== cur.preset);
    const pick = choices[Math.floor(Math.random() * choices.length)] || THEME_PRESETS[0];
    applyStudioPreset(pick.id);
  }
  async function pickCustomWallpaper() {
    const picked = await window.aerosurf.chooseThemeWallpaper().catch(() => null);
    if (!picked || !picked.ok) {
      if (picked && picked.error) showToast(picked.error);
      syncStudioControls(studioPrefs());
      return;
    }
    const base = studioPrefs();
    const current = readStudioControls();
    const next = normalizeStudio({
      ...base, ...current, wallpaper: 'custom', customWallpaper: picked.url, customWallpaperName: picked.file, preset: 'custom',
    });
    applyThemeStudio(next);
    window.aerosurf.updatePrefs('appearance', { studio: next });
    syncSettingsUi();
    openThemeStudio();
    showToast('Wallpaper set: ' + picked.file);
  }
  async function clearCustomWallpaper() {
    await window.aerosurf.clearThemeWallpaper().catch(() => null);
    const base = studioPrefs();
    const next = normalizeStudio({
      ...base, customWallpaper: '', customWallpaperName: '', wallpaper: base.wallpaper === 'custom' ? '' : base.wallpaper, preset: 'custom',
    });
    applyThemeStudio(next);
    window.aerosurf.updatePrefs('appearance', { studio: next });
    openThemeStudio();
    showToast('Custom wallpaper cleared');
  }
  function presetSwatchCss(preset) {
    const wall = wallpaperCssFor(preset.values);
    if (wall) return wall;
    return 'linear-gradient(160deg, ' + darkenHex(preset.values.accent, 0.45) + ', ' + preset.values.accent + ' 52%, ' + lightenHex(preset.values.glass, 0.18) + ')';
  }
  function savedSwatchCss(values) {
    const v = normalizeStudio({ ...STUDIO_DEFAULTS, ...(values || {}) });
    const wall = wallpaperCssFor(v);
    if (wall) return wall;
    return 'linear-gradient(160deg, ' + darkenHex(v.accent, 0.45) + ', ' + v.accent + ' 52%, ' + lightenHex(v.glass, 0.18) + ')';
  }

  function openThemeStudio() {
    const body = document.getElementById('extra-studio-body');
    if (!body) return;
    const s = studioPrefs();
    const soundsOn = prefs.general.uiSounds !== false;
    const opacityPct = Math.round(clampOpacity(s.opacity) * 100);
    const rangeRow = (id, label, min, max, step, value, unit) => `
      <div class="ts-slider-row">
        <div class="ts-slider-head"><label for="${id}">${label}</label><span class="ts-value" id="${id}-label">${value}${unit}</span></div>
        <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}" />
      </div>`;
    const colorRow = (id, label, value) => `
      <div class="ts-control-row">
        <label for="${id}">${label}</label>
        <div class="ts-color-wrap"><input type="color" id="${id}" value="${escapeHtml(value)}" /><span class="ts-hex" id="${id}-hex">${escapeHtml(value)}</span></div>
      </div>`;
    const presetsHtml = THEME_PRESETS.map((p) => {
      const active = s.preset === p.id;
      return `<button type="button" class="ts-preset${active ? ' active' : ''}" data-preset="${escapeHtml(p.id)}" title="${escapeHtml(p.tagline)}">
        <span class="ts-preset-thumb" style="background:${escapeHtml(presetSwatchCss(p))}">
          <span class="ts-preset-mini" style="background:linear-gradient(180deg, ${rgbaFromHex(p.values.glass, Math.min(1, p.values.opacity + 0.1))}, ${rgbaFromHex(p.values.glass, p.values.opacity)});border-radius:${Math.max(2, Math.min(9, Math.round(p.values.radius / 2)))}px"></span>
          <span class="ts-preset-mini-tab" style="background:${escapeHtml(p.values.tabColor)}"></span>
          <span class="ts-preset-mini-accent" style="background:${escapeHtml(p.values.accent)}"></span>
        </span>
        <span class="ts-preset-name">${escapeHtml(p.name)}</span>
        <span class="ts-preset-tag">${escapeHtml(p.tagline)}</span>
      </button>`;
    }).join('');
    const savedHtml = s.savedThemes.length ? s.savedThemes.map((t) => {
      const active = s.preset === 'saved:' + t.id;
      return `<div class="ts-saved-row${active ? ' active' : ''}" data-saved-id="${escapeHtml(t.id)}">
        <span class="ts-saved-swatch" style="background:${escapeHtml(savedSwatchCss(t.values))}"></span>
        <span class="ts-saved-name">${escapeHtml(t.name)}</span>
        <button type="button" class="mini-gel-btn" data-saved-apply="${escapeHtml(t.id)}">Apply</button>
        <button type="button" class="mini-gel-btn" data-saved-delete="${escapeHtml(t.id)}">Delete</button>
      </div>`;
    }).join('') : '<div class="extra-note">No saved themes yet. Tune a look you like, give it a name, and press Save current theme.</div>';
    const wallpaperName = s.wallpaper === 'custom' && s.customWallpaperName ? 'Custom: ' + s.customWallpaperName : 'Custom image…';
    const wallpaperOpts = WALLPAPER_OPTIONS.map((w) => `<option value="${escapeHtml(w.file)}"${s.wallpaper === w.file ? ' selected' : ''}>${escapeHtml(w.label)}</option>`).join('') +
      `<option value="custom"${s.wallpaper === 'custom' ? ' selected' : ''}>${escapeHtml(wallpaperName)}</option>`;
    const fontOpts = Object.keys(STUDIO_FONTS).map((id) => `<option value="${id}"${s.font === id ? ' selected' : ''}>${escapeHtml(STUDIO_FONTS[id].label)}</option>`).join('');
    const prevScroll = body.scrollTop || 0;
    body.innerHTML = `
      <div class="ts-studio">
        <div class="ts-hero">
          <div id="ts-live-backdrop" class="ts-live-backdrop">
            <div id="ts-live-window" class="ts-live-window">
              <div id="ts-live-chrome" class="ts-live-chrome">
                <div class="ts-live-tabsrow">
                  <span class="ts-live-tab">Home</span>
                  <span class="ts-live-tab active" id="ts-live-tab">Portalicious</span>
                </div>
                <div class="ts-live-toolbar">
                  <span class="ts-live-dot"></span><span class="ts-live-dot"></span>
                  <span class="ts-live-omnibox"><i class="ts-live-accent" id="ts-live-accent"></i>portalicious://studio</span>
                  <span class="ts-live-chip">Theme Studio</span>
                </div>
              </div>
              <div class="ts-live-content">
                <div class="ts-live-card">
                  <b>AeroSpace</b>
                  <span>Live glass preview</span>
                  <button type="button" class="ts-live-cta" id="ts-live-cta">Explore</button>
                </div>
                <div class="ts-live-lines"><span></span><span></span><span></span></div>
              </div>
            </div>
          </div>
          <div class="ts-hero-side">
            <span class="ts-hero-kicker">LIVE THEME WORKSHOP</span>
            <h3 id="ts-current-preset">Current look: <b>${escapeHtml(presetDisplayName(s))}</b></h3>
            <p>Pick a Frutiger Aero preset, or shape every detail yourself. All changes apply live to the browser chrome and the AeroSpace homepage tint.</p>
            <div class="extra-toolbar ts-hero-actions">
              <button type="button" class="mini-gel-btn" id="ts-random-btn">Surprise me</button>
              <button type="button" class="mini-gel-btn" id="ts-copy-theme-btn">Copy theme JSON</button>
              <button type="button" class="mini-gel-btn" id="ts-reset-btn">Reset studio</button>
            </div>
          </div>
        </div>

        <div class="ts-card ts-preset-card">
          <div class="ts-card-head">
            <div><h3>Theme presets</h3><p>14 hand-made Frutiger Aero looks. Click any card to apply it instantly.</p></div>
            <span class="extra-badge good" id="ts-preset-badge">${escapeHtml(presetDisplayName(s))}</span>
          </div>
          <div class="ts-preset-grid">${presetsHtml}</div>
        </div>

        <div class="ts-grid">
          <div class="ts-card">
            <h3>Colours &amp; glass</h3>
            <p>Glass tint, active tab, accent and gloss for the whole browser.</p>
            ${colorRow('ts-glass', 'Glass tint', s.glass)}
            ${rangeRow('ts-opacity', 'Glass opacity', 20, 100, 5, opacityPct, '%')}
            ${rangeRow('ts-gloss', 'Gloss shine', 0, 100, 5, Math.round(s.gloss), '%')}
            ${colorRow('ts-tab', 'Active tab colour', s.tabColor)}
            ${colorRow('ts-accent', 'Accent colour', s.accent)}
          </div>
          <div class="ts-card">
            <h3>Glass depth &amp; shape</h3>
            <p>Blur and saturation behind the glass, plus window shape and shadow.</p>
            ${rangeRow('ts-blur', 'Background blur', 0, 40, 1, Math.round(s.blur), 'px')}
            ${rangeRow('ts-saturation', 'Colour boost', 80, 220, 5, Math.round(s.saturation), '%')}
            ${rangeRow('ts-radius', 'Window corners', 0, 28, 1, Math.round(s.radius), 'px')}
            ${rangeRow('ts-shadow', 'Window shadow', 0, 100, 5, Math.round(s.shadow), '%')}
            <div class="ts-swatch-row" aria-hidden="true">
              <span class="ts-swatch" style="background:${escapeHtml(s.glass)}"></span>
              <span class="ts-swatch" style="background:${escapeHtml(s.tabColor)}"></span>
              <span class="ts-swatch" style="background:${escapeHtml(s.accent)}"></span>
              <span class="ts-hex">Glass · Tab · Accent</span>
            </div>
          </div>
          <div class="ts-card">
            <h3>Toolbar, tabs &amp; type</h3>
            <p>Choose the toolbar material, the tab silhouette and the browser font.</p>
            <label for="ts-toolbar">Toolbar appearance</label>
            <select id="ts-toolbar" class="settings-input">
              <option value="glass"${s.toolbar === 'glass' ? ' selected' : ''}>Frutiger Aero glass</option>
              <option value="classic"${s.toolbar === 'classic' ? ' selected' : ''}>Classic silver</option>
            </select>
            <label for="ts-tabs">Tab shape</label>
            <select id="ts-tabs" class="settings-input">
              <option value="glossy"${s.tabs === 'glossy' ? ' selected' : ''}>Glossy Aero tabs</option>
              <option value="pill"${s.tabs === 'pill' ? ' selected' : ''}>Rounded pill tabs</option>
              <option value="flat"${s.tabs === 'flat' ? ' selected' : ''}>Flat classic tabs</option>
            </select>
            <label for="ts-font">Browser font</label>
            <select id="ts-font" class="settings-input">${fontOpts}</select>
          </div>
          <div class="ts-card">
            <h3>Wallpaper</h3>
            <p>Backdrop behind the browser glass. Use a built-in scene or your own image.</p>
            <label for="ts-wallpaper">Wallpaper</label>
            <select id="ts-wallpaper" class="settings-input">${wallpaperOpts}</select>
            <div class="extra-toolbar ts-actions-row">
              <button type="button" class="mini-gel-btn" id="ts-wallpaper-choose">Choose image…</button>
              <button type="button" class="mini-gel-btn" id="ts-wallpaper-clear">Clear custom</button>
            </div>
            <p class="extra-note" id="ts-wallpaper-note"></p>
            ${rangeRow('ts-wdim', 'Darken wallpaper', 0, 80, 5, Math.round(s.wallpaperDim), '%')}
            ${rangeRow('ts-wblur', 'Blur wallpaper', 0, 24, 1, Math.round(s.wallpaperBlur), 'px')}
          </div>
          <div class="ts-card">
            <h3>AeroSpace homepage</h3>
            <p>Carry Theme Studio into the classic AeroSpace page.</p>
            <div class="ts-control-row"><label>Glass &amp; accent tint</label><button type="button" class="mini-gel-btn" id="ts-home-tint-btn">Home tint: ${s.homeTint ? 'On' : 'Off'}</button></div>
            <div class="ts-control-row"><label>Studio wallpaper on Home</label><button type="button" class="mini-gel-btn" id="ts-home-wall-btn">Home wallpaper: ${s.applyHomeWallpaper ? 'On' : 'Off'}</button></div>
            <p class="extra-note">The tint matches your glass, accent and corner radius on aero://aerosurf. Pages on the web are never changed.</p>
          </div>
          <div class="ts-card">
            <h3>Sounds &amp; feedback</h3>
            <p>Frutiger Aero glass and water sounds for clicks, tabs and alerts.</p>
            <div class="extra-toolbar">
              <button type="button" class="mini-gel-btn" id="ts-sounds-btn">Interface sounds: ${soundsOn ? 'On' : 'Off'}</button>
              <button type="button" class="mini-gel-btn" id="ts-test-sound">Play test sound</button>
            </div>
          </div>
          <div class="ts-card ts-card-wide">
            <h3>My themes</h3>
            <p>Save your favourite looks, share them as JSON, or import a theme from a friend.</p>
            <div class="extra-toolbar ts-actions-row">
              <input type="text" id="ts-theme-name" class="settings-input" maxlength="48" placeholder="My theme name" autocomplete="off" spellcheck="false" />
              <button type="button" class="mini-gel-btn" id="ts-save-theme-btn">Save current theme</button>
            </div>
            <div class="ts-saved-list" id="ts-saved-themes">${savedHtml}</div>
            <label for="ts-theme-import">Import or share theme JSON</label>
            <textarea id="ts-theme-import" class="ts-theme-import" placeholder="Paste theme JSON here, then press Import. Use Copy theme JSON to fill this box with the current look." spellcheck="false"></textarea>
            <div class="extra-toolbar ts-actions-row">
              <button type="button" class="mini-gel-btn" id="ts-import-btn">Import theme</button>
            </div>
            <div class="ts-msg" id="ts-theme-msg"></div>
          </div>
        </div>
      </div>`;
    body.scrollTop = prevScroll;
    syncStudioControls(s);
    updateStudioPreview();
    const applyFromControls = () => {
      commitStudio({ ...readStudioControls(), preset: 'custom' });
    };
    ['ts-glass', 'ts-tab', 'ts-accent'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) { el.addEventListener('input', applyFromControls); el.addEventListener('change', applyFromControls); }
    });
    ['ts-opacity', 'ts-blur', 'ts-saturation', 'ts-gloss', 'ts-radius', 'ts-shadow', 'ts-wdim', 'ts-wblur'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', applyFromControls);
    });
    ['ts-toolbar', 'ts-tabs', 'ts-font'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('change', applyFromControls);
    });
    const wallpaper = document.getElementById('ts-wallpaper');
    if (wallpaper) wallpaper.addEventListener('change', () => {
      if (wallpaper.value === 'custom') { pickCustomWallpaper(); return; }
      applyFromControls();
    });
    const presetGrid = body.querySelector('.ts-preset-grid');
    if (presetGrid) presetGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-preset]');
      if (card) applyStudioPreset(card.dataset.preset);
    });
    const savedList = document.getElementById('ts-saved-themes');
    if (savedList) savedList.addEventListener('click', (e) => {
      const applyBtn = e.target.closest('[data-saved-apply]');
      if (applyBtn) { applySavedTheme(applyBtn.dataset.savedApply); return; }
      const delBtn = e.target.closest('[data-saved-delete]');
      if (delBtn) deleteSavedTheme(delBtn.dataset.savedDelete);
    });
    const chooseBtn = document.getElementById('ts-wallpaper-choose');
    if (chooseBtn) chooseBtn.addEventListener('click', pickCustomWallpaper);
    const clearBtn = document.getElementById('ts-wallpaper-clear');
    if (clearBtn) clearBtn.addEventListener('click', clearCustomWallpaper);
    const tintBtn = document.getElementById('ts-home-tint-btn');
    if (tintBtn) tintBtn.addEventListener('click', () => {
      const cur = studioPrefs();
      const next = normalizeStudio({ ...readStudioControls(), homeTint: !cur.homeTint, preset: 'custom' });
      commitStudio(next);
      syncStudioControls(studioPrefs());
    });
    const homeWallBtn = document.getElementById('ts-home-wall-btn');
    if (homeWallBtn) homeWallBtn.addEventListener('click', () => {
      const cur = studioPrefs();
      const next = normalizeStudio({ ...readStudioControls(), applyHomeWallpaper: !cur.applyHomeWallpaper, preset: 'custom' });
      commitStudio(next);
      syncStudioControls(studioPrefs());
    });
    const soundsBtn = document.getElementById('ts-sounds-btn');
    if (soundsBtn) soundsBtn.addEventListener('click', () => {
      prefs.general.uiSounds = prefs.general.uiSounds === false;
      window.aerosurf.updatePrefs('general', { uiSounds: prefs.general.uiSounds });
      soundsBtn.textContent = 'Interface sounds: ' + (prefs.general.uiSounds ? 'On' : 'Off');
      if (prefs.general.uiSounds) playSound('toast');
      syncSettingsUi();
    });
    const testBtn = document.getElementById('ts-test-sound');
    if (testBtn) testBtn.addEventListener('click', () => playSound('newTab'));
    const resetBtn = document.getElementById('ts-reset-btn');
    if (resetBtn) resetBtn.addEventListener('click', resetStudio);
    const randomBtn = document.getElementById('ts-random-btn');
    if (randomBtn) randomBtn.addEventListener('click', randomizeStudio);
    const copyBtn = document.getElementById('ts-copy-theme-btn');
    if (copyBtn) copyBtn.addEventListener('click', copyThemeJson);
    const saveBtn = document.getElementById('ts-save-theme-btn');
    if (saveBtn) saveBtn.addEventListener('click', saveCurrentTheme);
    const nameInput = document.getElementById('ts-theme-name');
    if (nameInput) nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); saveCurrentTheme(); }
    });
    const importBtn = document.getElementById('ts-import-btn');
    if (importBtn) importBtn.addEventListener('click', importThemeJson);
  }

  // ---- Reader Mode ----
  const READER_KEY = 'aerosurf_reader_v1';
  let readerPrefs = loadJSON(READER_KEY, { fontSize: 18, family: 'serif', spacing: 1.65, theme: 'light' });

  function applyReaderStyle() {
    const paper = document.getElementById('reader-paper');
    if (!paper) return;
    paper.style.fontSize = (Number(readerPrefs.fontSize) || 18) + 'px';
    paper.style.lineHeight = String(Number(readerPrefs.spacing) || 1.65);
    paper.classList.toggle('reader-sans', readerPrefs.family === 'sans');
    paper.classList.toggle('reader-sepia', readerPrefs.theme === 'sepia');
    paper.classList.toggle('reader-dark', readerPrefs.theme === 'dark');
  }

  function renderReaderPaper(data) {
    const body = document.getElementById('extra-reader-body');
    if (!body) return;
    const sizes = [14, 16, 18, 20, 22, 24, 28];
    const sizeOpts = sizes.map((n) => `<option value="${n}"${Number(readerPrefs.fontSize) === n ? ' selected' : ''}>${n} px</option>`).join('');
    const spacingOpts = [[1.4, 'Compact'], [1.65, 'Normal'], [1.9, 'Relaxed'], [2.2, 'Wide']]
      .map(([v, l]) => `<option value="${v}"${Math.abs(Number(readerPrefs.spacing) - v) < 0.05 ? ' selected' : ''}>${l}</option>`).join('');
    body.innerHTML = `<div class="reader-shell">
      <div class="reader-toolbar">
        <label for="rd-size">Text size</label>
        <select id="rd-size" class="settings-input">${sizeOpts}</select>
        <label for="rd-family">Font</label>
        <select id="rd-family" class="settings-input">
          <option value="serif"${readerPrefs.family === 'serif' ? ' selected' : ''}>Serif (Georgia)</option>
          <option value="sans"${readerPrefs.family === 'sans' ? ' selected' : ''}>Sans-serif (Segoe UI)</option>
        </select>
        <label for="rd-spacing">Spacing</label>
        <select id="rd-spacing" class="settings-input">${spacingOpts}</select>
        <label for="rd-theme">Background</label>
        <select id="rd-theme" class="settings-input">
          <option value="light"${readerPrefs.theme === 'light' ? ' selected' : ''}>Paper</option>
          <option value="sepia"${readerPrefs.theme === 'sepia' ? ' selected' : ''}>Sepia</option>
          <option value="dark"${readerPrefs.theme === 'dark' ? ' selected' : ''}>Dark</option>
        </select>
        <button type="button" class="mini-gel-btn" id="rd-done-btn">Back to page</button>
      </div>
      <article class="reader-paper" id="reader-paper">
        <h1>${escapeHtml(data.title || 'Reader')}</h1>
        ${data.site ? `<div class="reader-site">${escapeHtml(data.site)}</div>` : ''}
        ${data.html || ''}
      </article>
    </div>`;
    applyReaderStyle();
    const save = () => { saveJSON(READER_KEY, readerPrefs); applyReaderStyle(); };
    const size = document.getElementById('rd-size');
    if (size) size.addEventListener('change', () => { readerPrefs.fontSize = parseInt(size.value, 10) || 18; save(); });
    const fam = document.getElementById('rd-family');
    if (fam) fam.addEventListener('change', () => { readerPrefs.family = fam.value === 'sans' ? 'sans' : 'serif'; save(); });
    const spacing = document.getElementById('rd-spacing');
    if (spacing) spacing.addEventListener('change', () => { readerPrefs.spacing = Number(spacing.value) || 1.65; save(); });
    const theme = document.getElementById('rd-theme');
    if (theme) theme.addEventListener('change', () => { readerPrefs.theme = theme.value; save(); });
    const done = document.getElementById('rd-done-btn');
    if (done) done.addEventListener('click', hideOverlays);
  }

  async function openReaderMode() {
    const body = document.getElementById('extra-reader-body');
    if (!body) return;
    body.innerHTML = '<div class="extra-empty">Reading the page and removing clutter…</div>';
    const res = await window.aerosurf.readerExtract().catch((err) => ({ ok: false, error: String((err && err.message) || err) }));
    if (!res || !res.ok) {
      body.innerHTML = '<div class="extra-empty">' + escapeHtml((res && res.error) || 'Could not read this page.') + '</div>';
      return;
    }
    renderReaderPaper(res);
  }

  // ---- Task Manager ----
  async function refreshTaskManager() {
    const body = document.getElementById('extra-tasks-body');
    if (!body || openOverlay !== 'tasks') return;
    const data = await window.aerosurf.taskManagerList().catch(() => null);
    if (!data) {
      body.innerHTML = '<div class="extra-empty">Could not read process information.</div>';
      return;
    }
    const tabRows = data.tabs || [];
    const extensions = data.extensions || [];
    const maxMem = Math.max.apply(null, [1].concat(tabRows.map((t) => Number(t.memoryKB) || 0)));
    let html = '<div class="tm-summary"><span>' + tabRows.length + (tabRows.length === 1 ? ' tab' : ' tabs') + '</span>' +
      '<span>' + (data.processCount || 0) + ' browser processes</span>' +
      '<span>' + fmtBytes((data.totalMemoryKB || 0) * 1024) + ' memory in use</span></div>';
    html += '<div class="extra-section-title">Tabs and pages</div>';
    if (!tabRows.length) html += '<div class="extra-empty">No tabs are open.</div>';
    else {
      html += '<div class="extra-card"><table class="tm-table"><thead><tr><th>Tab</th><th>Memory</th><th>CPU</th><th>Process</th><th></th></tr></thead><tbody>';
      tabRows.forEach((t) => {
        const pct = Math.max(2, Math.min(100, Math.round(((Number(t.memoryKB) || 0) / maxMem) * 100)));
        html += '<tr data-tab-row="' + t.id + '"><td><div class="tm-name">' + escapeHtml(t.title || 'New Tab') +
          (t.unresponsive ? '<span class="tm-badge-unresponsive">Not responding</span>' : '') +
          '</div><div class="tm-url">' + escapeHtml(t.url || '') + '</div></td>' +
          '<td>' + fmtBytes((Number(t.memoryKB) || 0) * 1024) + '<div class="tm-meter"><div class="tm-meter-fill" style="width:' + pct + '%"></div></div></td>' +
          '<td>' + (Number(t.cpuPercent) || 0).toFixed(1) + '%</td>' +
          '<td>' + (t.pid || '—') + '</td>' +
          '<td><button type="button" class="mini-gel-btn tm-close-btn" data-tm-close="' + t.id + '">Close tab</button></td></tr>';
      });
      html += '</tbody></table></div>';
    }
    html += '<div class="extra-section-title">Extensions</div>';
    if (!extensions.length) {
      html += '<div class="extra-card"><div class="extra-note">No extensions are installed.</div></div>';
    } else {
      html += '<div class="extra-card"><table class="tm-table"><thead><tr><th>Extension</th><th>Version</th><th>State</th></tr></thead><tbody>';
      extensions.forEach((e) => {
        const state = e.running ? '<span class="extra-badge good">Running</span>'
          : (e.enabled ? '<span class="extra-badge">Enabled</span>' : '<span class="extra-badge bad">Disabled</span>');
        html += '<tr><td class="tm-name">' + escapeHtml(e.name || e.id) + '</td><td>' + escapeHtml(e.version || '') + '</td><td>' + state + '</td></tr>';
      });
      html += '</tbody></table><div class="extra-note" style="margin-top:8px;">Chromium does not report memory for each extension separately. Extension processes are included in the total above.</div></div>';
    }
    body.innerHTML = html;
    body.querySelectorAll('[data-tm-close]').forEach((btn) => btn.addEventListener('click', () => {
      window.aerosurf.closeTab(Number(btn.dataset.tmClose));
      setTimeout(refreshTaskManager, 350);
    }));
  }
  function startTaskManager() {
    refreshTaskManager();
    addExtraTimer(setInterval(refreshTaskManager, 1500));
  }

  // ---- Session Manager ----
  function renderSessionList(list) {
    const box = document.getElementById('sess-list');
    if (!box) return;
    box.innerHTML = '';
    const rows = Array.isArray(list) ? list : [];
    if (!rows.length) {
      box.innerHTML = '<div class="extra-empty">No saved sessions yet. Give this set of tabs a name and press Save current tabs.</div>';
      return;
    }
    rows.forEach((s) => {
      const row = document.createElement('div');
      row.className = 'sess-row';
      const main = document.createElement('div');
      main.className = 'sess-main';
      const name = document.createElement('div');
      name.className = 'sess-name';
      name.textContent = s.name || 'Session';
      const meta = document.createElement('div');
      meta.className = 'sess-meta';
      const when = s.savedAt ? new Date(s.savedAt).toLocaleString() : '';
      const preview = (s.tabs || []).slice(0, 3).map((t) => t.title || t.url).join(' | ');
      meta.textContent = s.tabCount + (s.tabCount === 1 ? ' tab' : ' tabs') + (when ? ' · ' + when : '') + (preview ? ' · ' + preview : '');
      meta.title = (s.tabs || []).map((t) => t.url).join('\n');
      main.append(name, meta);
      const actions = document.createElement('div');
      actions.className = 'sess-actions';
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'mini-gel-btn';
      restore.textContent = 'Restore';
      restore.addEventListener('click', async () => {
        const res = await window.aerosurf.sessionsRestore(s.id).catch(() => null);
        if (res && res.ok) {
          hideOverlays();
          showToast('Restored “' + (s.name || 'session') + '” with ' + res.count + (res.count === 1 ? ' tab' : ' tabs'));
        } else showToast((res && res.error) || 'Could not restore that session.');
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'mini-gel-btn';
      del.textContent = 'Delete';
      del.addEventListener('click', async () => {
        const res = await window.aerosurf.sessionsDelete(s.id).catch(() => null);
        if (res && res.ok) renderSessionList(res.list || []);
      });
      actions.append(restore, del);
      row.append(main, actions);
      box.appendChild(row);
    });
  }

  async function openSessionsManager() {
    const body = document.getElementById('extra-sessions-body');
    if (!body) return;
    body.innerHTML = `
      <div class="extra-toolbar">
        <input type="text" id="sess-name" class="settings-input wide" placeholder="Session name (for example: Work tabs)" autocomplete="off" />
        <button type="button" class="mini-gel-btn" id="sess-save-btn">Save current tabs</button>
        <button type="button" class="mini-gel-btn" id="sess-restore-last-btn">Reopen last closed window</button>
      </div>
      <p class="extra-note">Saved sessions keep every open tab, tab groups included. Restoring a session opens its tabs as new tabs.</p>
      <div class="extra-note" id="sess-msg"></div>
      <div class="extra-section-title">Saved sessions</div>
      <div id="sess-list" class="bm-manager-list"><div class="extra-empty">Loading saved sessions…</div></div>`;
    const list = await window.aerosurf.sessionsList().catch(() => []);
    renderSessionList(list);
    const nameInput = document.getElementById('sess-name');
    const msg = document.getElementById('sess-msg');
    const saveBtn = document.getElementById('sess-save-btn');
    if (saveBtn) saveBtn.addEventListener('click', async () => {
      const res = await window.aerosurf.sessionsSave(nameInput ? nameInput.value.trim() : '').catch(() => null);
      if (res && res.ok) {
        if (nameInput) nameInput.value = '';
        if (msg) msg.textContent = 'Session saved.';
        renderSessionList(res.list || []);
        showToast('Session saved');
      } else if (msg) msg.textContent = (res && res.error) || 'Could not save the session.';
    });
    const lastBtn = document.getElementById('sess-restore-last-btn');
    if (lastBtn) lastBtn.addEventListener('click', async () => {
      const res = await window.aerosurf.sessionsRestoreLast().catch(() => null);
      if (res && res.ok) {
        hideOverlays();
        showToast('Reopened the last window with ' + res.count + (res.count === 1 ? ' tab' : ' tabs'));
      } else if (msg) msg.textContent = (res && res.error) || 'No previous window session was found.';
    });
  }

  // ---- Privacy Dashboard ----
  const PRIVACY_PERMISSIONS = [
    ['camera', 'Camera'],
    ['microphone', 'Microphone'],
    ['location', 'Location'],
    ['notifications', 'Notifications'],
  ];

  async function renderPrivacyList() {
    const box = document.getElementById('privacy-list');
    if (!box) return;
    const data = await window.aerosurf.privacyList().catch(() => ({ sites: [] }));
    const sites = (data && data.sites) || [];
    box.innerHTML = '';
    if (!sites.length) {
      box.innerHTML = '<div class="extra-empty">No sites yet. Open a website or add one above to manage its permissions.</div>';
      return;
    }
    sites.slice().sort((a, b) => String(a.hostname || '').localeCompare(String(b.hostname || ''))).forEach((site) => {
      const row = document.createElement('div');
      row.className = 'pv-row';
      row.dataset.origin = site.origin;
      const head = document.createElement('div');
      head.className = 'pv-head';
      const title = document.createElement('span');
      title.className = 'pv-site';
      title.textContent = site.hostname || site.origin;
      title.title = site.origin;
      const cookies = document.createElement('span');
      cookies.className = 'pv-cookies';
      cookies.textContent = (site.cookieCount || 0) + (site.cookieCount === 1 ? ' cookie' : ' cookies');
      const clearCookies = document.createElement('button');
      clearCookies.type = 'button';
      clearCookies.className = 'mini-gel-btn';
      clearCookies.textContent = 'Clear cookies';
      clearCookies.addEventListener('click', async () => {
        const res = await window.aerosurf.privacyClearCookies(site.origin).catch(() => null);
        if (res && res.ok) {
          showToast('Removed ' + (res.removed || 0) + ' cookies for ' + (site.hostname || site.origin));
          renderPrivacyList();
        }
      });
      const forget = document.createElement('button');
      forget.type = 'button';
      forget.className = 'mini-gel-btn';
      forget.textContent = 'Forget site';
      forget.addEventListener('click', async () => {
        const res = await window.aerosurf.privacyClearSite(site.origin).catch(() => null);
        if (res && res.ok) {
          showToast('Forgot ' + (site.hostname || site.origin));
          renderPrivacyList();
        }
      });
      head.append(title, cookies, clearCookies, forget);
      const perms = document.createElement('div');
      perms.className = 'pv-perms';
      const savedPerms = site.permissions || {};
      PRIVACY_PERMISSIONS.forEach(([key, label]) => {
        const wrap = document.createElement('label');
        wrap.className = 'pv-perm';
        wrap.appendChild(document.createTextNode(label));
        const sel = document.createElement('select');
        sel.className = 'settings-input';
        sel.dataset.perm = key;
        [['default', 'Ask'], ['allow', 'Allow'], ['deny', 'Deny']].forEach(([value, text]) => {
          const opt = document.createElement('option');
          opt.value = value;
          opt.textContent = text;
          if ((savedPerms[key] || 'default') === value) opt.selected = true;
          sel.appendChild(opt);
        });
        sel.addEventListener('change', async () => {
          const res = await window.aerosurf.privacySet(site.origin, key, sel.value).catch(() => null);
          if (res && res.ok) showToast(label + ' for ' + (site.hostname || site.origin) + ': ' + sel.value);
          else showToast('Could not save that permission.');
        });
        wrap.appendChild(sel);
        perms.appendChild(wrap);
      });
      row.append(head, perms);
      box.appendChild(row);
    });
  }

  function openPrivacyDashboard() {
    const body = document.getElementById('extra-privacy-body');
    if (!body) return;
    body.innerHTML = `
      <div class="extra-toolbar">
        <input type="text" id="privacy-add-origin" class="settings-input wide" placeholder="Add a site, for example https://example.com" autocomplete="off" spellcheck="false" />
        <button type="button" class="mini-gel-btn" id="privacy-add-btn">Add site</button>
        <button type="button" class="mini-gel-btn" id="privacy-refresh-btn">Refresh</button>
      </div>
      <p class="extra-note">Choose what each website may use. Sites you open appear here automatically. “Clear cookies” removes saved cookies for that site.</p>
      <div class="extra-note" id="privacy-msg"></div>
      <div id="privacy-list" class="bm-manager-list"><div class="extra-empty">Loading sites…</div></div>`;
    renderPrivacyList();
    const input = document.getElementById('privacy-add-origin');
    const msg = document.getElementById('privacy-msg');
    const add = async () => {
      let raw = input ? input.value.trim() : '';
      if (!raw) return;
      if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
      const res = await window.aerosurf.privacySet(raw, 'cookies', 'default').catch(() => null);
      if (res && res.ok) {
        if (input) input.value = '';
        if (msg) msg.textContent = 'Site added.';
        renderPrivacyList();
      } else if (msg) msg.textContent = 'Type a valid web address, for example https://example.com.';
    };
    const addBtn = document.getElementById('privacy-add-btn');
    if (addBtn) addBtn.addEventListener('click', add);
    if (input) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    const refresh = document.getElementById('privacy-refresh-btn');
    if (refresh) refresh.addEventListener('click', renderPrivacyList);
  }

  // ---- Aero Gadgets ----
  const WEATHER_CODES = {
    0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog',
    51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 61: 'Light rain', 63: 'Rain',
    65: 'Heavy rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 80: 'Rain showers',
    81: 'Rain showers', 82: 'Heavy showers', 95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with hail',
  };
  let gadgetWeatherBusy = false;

  function gadgetPrefs() {
    const def = { clock: true, calendar: true, weather: true, notes: true, system: true, city: '', notes: '' };
    return { ...def, ...(prefs.appearance.gadgets || {}) };
  }
  function saveGadgets(g) {
    prefs.appearance.gadgets = g;
    window.aerosurf.updatePrefs('appearance', { gadgets: g });
  }
  function calendarHtml(date) {
    const year = date.getFullYear();
    const month = date.getMonth();
    const first = new Date(year, month, 1).getDay();
    const days = new Date(year, month + 1, 0).getDate();
    const title = date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    let html = '<div class="gadget-date" style="margin:0 0 8px;font-weight:700;">' + escapeHtml(title) + '</div>' +
      '<div class="gadget-weekdays"><span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span></div>' +
      '<div class="gadget-days">';
    for (let i = 0; i < first; i++) html += '<span></span>';
    for (let d = 1; d <= days; d++) html += '<span' + (d === date.getDate() ? ' class="today"' : '') + '>' + d + '</span>';
    html += '</div>';
    return html;
  }
  function updateGadgetClock() {
    const timeEl = document.getElementById('gadget-clock-time');
    const dateEl = document.getElementById('gadget-clock-date');
    const now = new Date();
    if (timeEl) timeEl.textContent = now.toLocaleTimeString();
    if (dateEl) dateEl.textContent = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  }
  async function loadGadgetWeather(city) {
    const out = document.getElementById('gadget-weather-out');
    if (!out) return;
    const name = String(city || '').trim();
    if (!name) {
      out.innerHTML = '<div class="gadget-weather-desc">Type a city name and press Show to see the weather.</div>';
      return;
    }
    if (gadgetWeatherBusy) return;
    gadgetWeatherBusy = true;
    out.innerHTML = '<div class="gadget-weather-desc">Loading weather for ' + escapeHtml(name) + '…</div>';
    try {
      const geoRes = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' + encodeURIComponent(name));
      const geo = await geoRes.json();
      const place = geo && geo.results && geo.results[0];
      if (!place) {
        out.innerHTML = '<div class="gadget-weather-desc">City not found. Check the spelling.</div>';
        return;
      }
      const wRes = await fetch('https://api.open-meteo.com/v1/forecast?current_weather=true&latitude=' + encodeURIComponent(place.latitude) + '&longitude=' + encodeURIComponent(place.longitude));
      const w = await wRes.json();
      const cur = w && w.current_weather;
      if (!cur) {
        out.innerHTML = '<div class="gadget-weather-desc">Weather data is not available right now.</div>';
        return;
      }
      const desc = WEATHER_CODES[cur.weathercode] || WEATHER_CODES[cur.weather_code] || 'Weather';
      const label = place.name + (place.country ? ', ' + place.country : '');
      out.innerHTML = '<div class="gadget-weather-temp">' + Math.round(cur.temperature) + '°C</div>' +
        '<div class="gadget-weather-desc">' + escapeHtml(desc) + ' · Wind ' + Math.round(cur.windspeed || 0) + ' km/h</div>' +
        '<div class="gadget-weather-desc">' + escapeHtml(label) + '</div>';
    } catch (err) {
      out.innerHTML = '<div class="gadget-weather-desc">Could not load weather. Check your internet connection.</div>';
    } finally {
      gadgetWeatherBusy = false;
    }
  }
  function renderGadgets() {
    const body = document.getElementById('extra-gadgets-body');
    if (!body) return;
    const g = gadgetPrefs();
    const toggles = [['clock', 'Clock'], ['calendar', 'Calendar'], ['weather', 'Weather'], ['notes', 'Notes'], ['system', 'System info']];
    let html = '<div class="extra-toolbar"><div class="gadget-toggles">' +
      toggles.map(([key, label]) => `<label><input type="checkbox" data-gadget-toggle="${key}"${g[key] !== false ? ' checked' : ''} /> ${label}</label>`).join('') +
      '</div></div><div class="gadget-grid">';
    if (g.clock !== false) {
      html += '<div class="gadget-card" id="gadget-clock"><h3>Clock</h3><div class="gadget-clock" id="gadget-clock-time">--:--:--</div><div class="gadget-date" id="gadget-clock-date"></div></div>';
    }
    if (g.calendar !== false) {
      html += '<div class="gadget-card" id="gadget-calendar"><h3>Calendar</h3>' + calendarHtml(new Date()) + '</div>';
    }
    if (g.weather !== false) {
      html += '<div class="gadget-card" id="gadget-weather"><h3>Weather</h3>' +
        '<div class="gadget-weather-form"><input id="gadget-city" type="text" placeholder="City (for example London)" value="' + escapeHtml(g.city || '') + '" />' +
        '<button type="button" class="mini-gel-btn" id="gadget-weather-btn">Show</button></div>' +
        '<div id="gadget-weather-out"></div></div>';
    }
    if (g.notes !== false) {
      html += '<div class="gadget-card" id="gadget-notes-card"><h3>Notes</h3><textarea class="gadget-notes" id="gadget-notes" placeholder="Write a quick note...">' + escapeHtml(g.notes || '') + '</textarea></div>';
    }
    if (g.system !== false) {
      html += '<div class="gadget-card" id="gadget-system"><h3>System information</h3><div id="gadget-system-out"><div class="gadget-kv"><span>Loading…</span></div></div></div>';
    }
    html += '</div>';
    body.innerHTML = html;
    updateGadgetClock();
    body.querySelectorAll('[data-gadget-toggle]').forEach((box) => box.addEventListener('change', () => {
      const next = { ...gadgetPrefs(), [box.dataset.gadgetToggle]: !!box.checked };
      saveGadgets(next);
      renderGadgets();
    }));
    const cityInput = document.getElementById('gadget-city');
    const weatherBtn = document.getElementById('gadget-weather-btn');
    if (weatherBtn) weatherBtn.addEventListener('click', () => {
      const val = cityInput ? cityInput.value.trim() : '';
      saveGadgets({ ...gadgetPrefs(), city: val });
      loadGadgetWeather(val);
    });
    if (cityInput) cityInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (weatherBtn) weatherBtn.click(); }
    });
    if (g.weather !== false) loadGadgetWeather(g.city || '');
    const notes = document.getElementById('gadget-notes');
    if (notes) notes.addEventListener('change', () => {
      saveGadgets({ ...gadgetPrefs(), notes: notes.value });
      showToast('Notes saved');
    });
    if (g.system !== false) {
      window.aerosurf.getSystemInfo().then((info) => {
        const out = document.getElementById('gadget-system-out');
        if (!out || !info) return;
        const rows = [
          ['Portalicious', info.version || system.version || ''],
          ['Electron', info.electron || system.electron || ''],
          ['Chromium', info.chrome || system.chrome || ''],
          ['Operating system', osLabel()],
          ['Screen', window.screen.width + ' x ' + window.screen.height],
          ['CPU threads', String(navigator.hardwareConcurrency || 'unknown')],
          ['Graphics', info.gpu ? String(info.gpu.compositing || 'unknown') : 'unknown'],
        ];
        out.innerHTML = rows.map(([k, v]) => '<div class="gadget-kv"><span>' + escapeHtml(k) + '</span><b>' + escapeHtml(v) + '</b></div>').join('');
      }).catch(() => {});
    }
  }
  function openGadgetCenter() {
    renderGadgets();
    addExtraTimer(setInterval(updateGadgetClock, 1000));
  }

  // ---- Bookmarks Manager ----
  let bmDragSource = null;
  let bmQuery = '';

  function normalizeBookmarkUrl(raw) {
    let value = String(raw || '').trim();
    if (!value) return '';
    if (!/^(https?:|aero:)/i.test(value)) {
      if (/^[\w.-]+\.[a-z]{2,}/i.test(value)) value = 'https://' + value;
      else return '';
    }
    return value;
  }
  function normalizeBookmarks(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    list.forEach((raw) => {
      if (!raw || typeof raw !== 'object') return;
      if (raw.folder) {
        const items = [];
        (Array.isArray(raw.items) ? raw.items : []).forEach((child) => {
          if (!child || typeof child !== 'object' || child.folder) return;
          const url = normalizeBookmarkUrl(child.url);
          if (!url) return;
          const item = { title: String(child.title || url).slice(0, 200), url };
          if (typeof child.icon === 'string' && child.icon.slice(0, 5) === 'data:') item.icon = child.icon;
          items.push(item);
        });
        out.push({ title: String(raw.title || 'Folder').slice(0, 120), folder: true, items });
      } else {
        const url = normalizeBookmarkUrl(raw.url);
        if (!url) return;
        const item = { title: String(raw.title || url).slice(0, 200), url };
        if (typeof raw.icon === 'string' && raw.icon.slice(0, 5) === 'data:') item.icon = raw.icon;
        out.push(item);
      }
    });
    return out;
  }
  function bookmarkIconUrl(item) {
    if (!item) return '';
    if (item.icon) return item.icon;
    try {
      const u = new URL(item.url || '');
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return 'https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(u.hostname);
      }
    } catch {}
    return '';
  }
  function persistBookmarks() {
    saveJSON(STORAGE_KEYS.BOOKMARKS, bookmarks);
    renderBookmarksBar();
  }
  function deleteBookmarkTarget(target) {
    let item = null;
    if (target.type === 'folder') {
      item = bookmarks[target.folder];
      if (!item || !item.folder) return;
    } else if (target.folder === null) {
      item = bookmarks[target.index];
      if (!item) return;
    } else {
      const folder = bookmarks[target.folder];
      item = folder && folder.folder ? folder.items[target.index] : null;
      if (!item) return;
    }
    pushBookmarkUndo(item.title || item.url || 'bookmark');
    if (target.type === 'folder' || target.folder === null) bookmarks.splice(target.index, 1);
    else bookmarks[target.folder].items.splice(target.index, 1);
    persistBookmarks();
    refreshBookmarkFolderSelect();
    renderBookmarkTree();
    setStatus('Deleted ' + (item.title || item.url) + ' — press Ctrl+Z to restore');
  }
  function readDragSource(e) {
    try { return JSON.parse(e.dataTransfer.getData('text/plain')); } catch { return null; }
  }
  function moveBookmark(source, target) {
    if (!source || !target) return false;
    let moving = null;
    if (source.kind === 'top') {
      moving = bookmarks[source.index];
    } else if (source.kind === 'item') {
      const folder = bookmarks[source.folder];
      moving = folder && folder.folder && folder.items ? folder.items[source.index] : null;
    }
    if (!moving) return false;
    if (moving.folder) {
      if (target.type === 'folder') return false;
      if (target.type === 'item' && target.folder !== null) return false;
    }
    if (target.type === 'folder') {
      if (source.kind === 'top' && source.index === target.folder) return false;
      if (!bookmarks[target.folder] || !bookmarks[target.folder].folder) return false;
    }
    let targetRef = null;
    if (target.type === 'item') {
      if (target.folder === null) targetRef = bookmarks[target.index] || null;
      else {
        const folder = bookmarks[target.folder];
        targetRef = folder && folder.folder && folder.items ? folder.items[target.index] || null : null;
      }
      if (moving === targetRef) return false;
    }
    if (source.kind === 'top') {
      bookmarks.splice(source.index, 1);
    } else {
      bookmarks[source.folder].items.splice(source.index, 1);
    }
    if (target.type === 'folder') {
      bookmarks[target.folder].items.push(moving);
    } else if (target.type === 'item' && targetRef) {
      if (target.folder === null) {
        const idx = bookmarks.indexOf(targetRef);
        if (idx >= 0) bookmarks.splice(idx, 0, moving); else bookmarks.push(moving);
      } else {
        const folder = bookmarks[target.folder];
        if (folder && folder.folder && folder.items) {
          const idx = folder.items.indexOf(targetRef);
          if (idx >= 0) folder.items.splice(idx, 0, moving); else folder.items.push(moving);
        } else bookmarks.push(moving);
      }
    } else {
      bookmarks.push(moving);
    }
    persistBookmarks();
    refreshBookmarkFolderSelect();
    renderBookmarkTree();
    return true;
  }
  function matchesBmQuery(item, q) {
    if (!q) return true;
    const hay = ((item.title || '') + ' ' + (item.url || '')).toLowerCase();
    return hay.includes(q);
  }

  function makeBookmarkRow(item, source, target, dropFolderIndex) {
    const row = document.createElement('div');
    row.className = 'bm-m-row' + (item.folder ? ' folder' : '');
    row.draggable = true;
    row.dataset.bmKind = source.kind;
    row.dataset.bmTitle = item.title || '';
    if (item.folder) {
      const folderIcon = document.createElement('span');
      folderIcon.className = 'bm-m-icon';
      folderIcon.textContent = '📁';
      row.appendChild(folderIcon);
    } else {
      const iconSrc = bookmarkIconUrl(item);
      if (iconSrc) {
        const img = document.createElement('img');
        img.className = 'bm-m-icon';
        img.alt = '';
        img.src = iconSrc;
        img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
        row.appendChild(img);
      } else {
        const mark = document.createElement('span');
        mark.className = 'bm-m-icon';
        mark.textContent = '🔖';
        row.appendChild(mark);
      }
    }
    const main = document.createElement('div');
    main.className = 'bm-m-main';
    const title = document.createElement('div');
    title.className = 'bm-m-title';
    title.textContent = item.title || (item.folder ? 'Folder' : item.url || 'Bookmark');
    main.appendChild(title);
    const sub = document.createElement('div');
    sub.className = 'bm-m-url';
    sub.textContent = item.folder ? ((item.items || []).length + ' bookmarks') : (item.url || '');
    main.appendChild(sub);
    row.appendChild(main);
    const actions = document.createElement('div');
    actions.className = 'bm-m-actions';
    const addAction = (label, fn) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-gel-btn';
      btn.textContent = label;
      btn.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
      actions.appendChild(btn);
    };
    if (item.folder) {
      addAction('Delete folder', () => deleteBookmarkTarget(target));
    } else {
      addAction('Open', () => { window.aerosurf.navigate(item.url); hideOverlays(); });
      addAction('Icon', async () => {
        const picked = await window.aerosurf.pickBookmarkIcon();
        if (!picked || !picked.ok) {
          if (picked && picked.error) showToast(picked.error);
          return;
        }
        const shrunk = await shrinkIcon(picked.dataUrl);
        if (!shrunk) {
          showToast('That image could not be used — try a PNG or JPG.');
          return;
        }
        item.icon = shrunk;
        persistBookmarks();
        renderBookmarkTree();
        showToast('Bookmark icon updated');
      });
      addAction('Delete', () => deleteBookmarkTarget(target));
    }
    row.appendChild(actions);
    row.addEventListener('dragstart', (e) => {
      bmDragSource = source;
      try {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', JSON.stringify(source));
      } catch {}
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => {
      row.classList.remove('dragging');
      bmDragSource = null;
    });
    row.addEventListener('dragover', (e) => {
      e.preventDefault();
      row.classList.add('drag-over');
    });
    row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      row.classList.remove('drag-over');
      const src = bmDragSource || readDragSource(e);
      if (!src) return;
      const dest = target.type === 'folder'
        ? { type: 'folder', folder: target.folder }
        : { type: 'item', folder: dropFolderIndex, index: target.index };
      moveBookmark(src, dest);
    });
    return row;
  }

  function renderBookmarkTree() {
    const tree = document.getElementById('bm-tree');
    if (!tree) return;
    tree.innerHTML = '';
    const q = bmQuery.trim().toLowerCase();
    let shown = 0;
    bookmarks.forEach((item, i) => {
      if (!item) return;
      if (item.folder) {
        const children = Array.isArray(item.items) ? item.items : [];
        const folderMatch = !q || String(item.title || '').toLowerCase().includes(q);
        const matchedChildren = children.map((child, j) => ({ child, j })).filter(({ child }) => folderMatch || matchesBmQuery(child, q));
        if (q && !folderMatch && !matchedChildren.length) return;
        tree.appendChild(makeBookmarkRow(item, { kind: 'top', index: i }, { type: 'folder', folder: i }, i));
        const wrap = document.createElement('div');
        wrap.className = 'bm-m-children';
        matchedChildren.forEach(({ child, j }) => {
          wrap.appendChild(makeBookmarkRow(child, { kind: 'item', folder: i, index: j }, { type: 'item', folder: i, index: j }, i));
        });
        if (!matchedChildren.length) {
          const empty = document.createElement('div');
          empty.className = 'extra-note';
          empty.textContent = q ? 'No bookmarks in this folder match.' : 'This folder is empty. Drag a bookmark here.';
          wrap.appendChild(empty);
        }
        wrap.addEventListener('dragover', (e) => e.preventDefault());
        wrap.addEventListener('drop', (e) => {
          if (e.target !== wrap) return;
          e.preventDefault();
          e.stopPropagation();
          const src = bmDragSource || readDragSource(e);
          if (src) moveBookmark(src, { type: 'folder', folder: i });
        });
        tree.appendChild(wrap);
        shown += 1;
      } else {
        if (q && !matchesBmQuery(item, q)) return;
        tree.appendChild(makeBookmarkRow(item, { kind: 'top', index: i }, { type: 'item', folder: null, index: i }, null));
        shown += 1;
      }
    });
    if (!shown) {
      const empty = document.createElement('div');
      empty.className = 'extra-empty';
      empty.textContent = q ? 'No bookmarks match your search.' : 'No bookmarks yet. Add one above.';
      tree.appendChild(empty);
    }
  }

  function refreshBookmarkFolderSelect() {
    const sel = document.getElementById('bm-new-parent');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '<option value="">Top level</option>' + bookmarks.map((b, i) => (
      b && b.folder ? '<option value="' + i + '">' + escapeHtml(b.title || 'Folder') + '</option>' : ''
    )).join('');
    if (Array.prototype.some.call(sel.options, (o) => o.value === prev)) sel.value = prev;
  }

  function openBookmarksManager() {
    const body = document.getElementById('extra-bookmarks-body');
    if (!body) return;
    if (!body.dataset.ready) {
      body.innerHTML = `
        <div class="extra-toolbar">
          <input type="text" id="bm-search" class="settings-input wide" placeholder="Search bookmarks..." autocomplete="off" spellcheck="false" />
          <button type="button" class="mini-gel-btn" id="bm-export-btn">Export</button>
          <button type="button" class="mini-gel-btn" id="bm-import-btn">Import</button>
        </div>
        <div class="extra-toolbar">
          <input type="text" id="bm-new-title" class="settings-input" placeholder="Bookmark title" autocomplete="off" />
          <input type="text" id="bm-new-url" class="settings-input wide" placeholder="https://example.com" autocomplete="off" spellcheck="false" />
          <select id="bm-new-parent" class="settings-input" aria-label="Folder"></select>
          <button type="button" class="mini-gel-btn" id="bm-add-bookmark-btn">Add bookmark</button>
        </div>
        <div class="extra-toolbar">
          <input type="text" id="bm-new-folder" class="settings-input" placeholder="New folder name" autocomplete="off" />
          <button type="button" class="mini-gel-btn" id="bm-add-folder-btn">New folder</button>
          <span class="extra-note">Drag a row onto a folder to move it. Drag onto “Top level” to move it out.</span>
        </div>
        <div class="bm-m-row" id="bm-top-zone" style="justify-content:center;color:#4a7a9c;font-size:12px;cursor:default;">Drop a bookmark or folder here to move it to the top level</div>
        <div id="bm-tree" class="bm-manager-list"></div>`;
      const search = document.getElementById('bm-search');
      if (search) search.addEventListener('input', () => {
        bmQuery = search.value;
        renderBookmarkTree();
      });
      const addBookmark = () => {
        const titleEl = document.getElementById('bm-new-title');
        const urlEl = document.getElementById('bm-new-url');
        const parentEl = document.getElementById('bm-new-parent');
        const url = normalizeBookmarkUrl(urlEl ? urlEl.value : '');
        if (!url) { showToast('Type a web address first.'); return; }
        const title = titleEl && titleEl.value.trim() ? titleEl.value.trim() : url;
        const item = { title, url };
        const parent = parentEl ? parentEl.value : '';
        if (parent !== '' && bookmarks[Number(parent)] && bookmarks[Number(parent)].folder) bookmarks[Number(parent)].items.push(item);
        else bookmarks.push(item);
        if (titleEl) titleEl.value = '';
        if (urlEl) urlEl.value = '';
        persistBookmarks();
        refreshBookmarkFolderSelect();
        renderBookmarkTree();
        showToast('Bookmark added');
      };
      const addBookmarkBtn = document.getElementById('bm-add-bookmark-btn');
      if (addBookmarkBtn) addBookmarkBtn.addEventListener('click', addBookmark);
      const urlInput = document.getElementById('bm-new-url');
      if (urlInput) urlInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addBookmark(); } });
      const addFolderBtn = document.getElementById('bm-add-folder-btn');
      if (addFolderBtn) addFolderBtn.addEventListener('click', () => {
        const nameEl = document.getElementById('bm-new-folder');
        const name = nameEl ? nameEl.value.trim() : '';
        if (!name) { showToast('Type a folder name first.'); return; }
        bookmarks.push({ title: name, folder: true, items: [] });
        if (nameEl) nameEl.value = '';
        persistBookmarks();
        refreshBookmarkFolderSelect();
        renderBookmarkTree();
        showToast('Folder added');
      });
      const exportBtn = document.getElementById('bm-export-btn');
      if (exportBtn) exportBtn.addEventListener('click', async () => {
        const res = await window.aerosurf.exportBookmarks(bookmarks).catch(() => null);
        if (res && res.ok) showToast('Bookmarks exported');
        else if (res && res.error) showToast(res.error);
      });
      const importBtn = document.getElementById('bm-import-btn');
      if (importBtn) importBtn.addEventListener('click', async () => {
        const res = await window.aerosurf.importBookmarks().catch(() => null);
        if (res && res.ok && Array.isArray(res.bookmarks)) {
          pushBookmarkUndo('Imported bookmarks');
          bookmarks = normalizeBookmarks(res.bookmarks);
          saveJSON(STORAGE_KEYS.BOOKMARKS, bookmarks);
          renderBookmarksBar();
          refreshBookmarkFolderSelect();
          renderBookmarkTree();
          showToast('Imported ' + bookmarks.length + ' bookmarks');
        } else if (res && res.error) showToast(res.error);
      });
      const topZone = document.getElementById('bm-top-zone');
      if (topZone) {
        topZone.addEventListener('dragover', (e) => { e.preventDefault(); topZone.classList.add('drag-over'); });
        topZone.addEventListener('dragleave', () => topZone.classList.remove('drag-over'));
        topZone.addEventListener('drop', (e) => {
          e.preventDefault();
          topZone.classList.remove('drag-over');
          const src = bmDragSource || readDragSource(e);
          if (src) moveBookmark(src, { type: 'top' });
        });
      }
      body.dataset.ready = '1';
    }
    const searchNow = document.getElementById('bm-search');
    if (searchNow) searchNow.value = bmQuery;
    refreshBookmarkFolderSelect();
    renderBookmarkTree();
  }

  // ---- Automatic Updates ----
  let updatesNotice = null;

  function setUpdatesNotice(text, kind) {
    updatesNotice = { text: String(text || ''), kind: kind || '' };
    const el = document.getElementById('up-status');
    if (el) {
      el.textContent = updatesNotice.text;
      el.className = 'up-status' + (updatesNotice.kind ? ' ' + updatesNotice.kind : '');
    }
  }

  async function openUpdatesPanel() {
    const body = document.getElementById('extra-updates-body');
    if (!body) return;
    const st = await window.aerosurf.updatesStatus().catch(() => null);
    if (!st) {
      body.innerHTML = '<div class="extra-empty">Could not read update settings.</div>';
      return;
    }
    const pending = st.pending;
    const statusText = updatesNotice ? updatesNotice.text : (st.lastCheck ? 'Last checked: ' + new Date(st.lastCheck).toLocaleString() : 'Updates have not been checked yet.');
    const statusClass = updatesNotice && updatesNotice.kind ? ' ' + updatesNotice.kind : '';
    let pendingHtml = '<div class="extra-card"><div class="extra-note">No new version is waiting. Set an update feed address above, then press Check now.</div></div>';
    if (pending && pending.version) {
      pendingHtml = '<div class="extra-card">' +
        '<div class="extra-section-title">Version ' + escapeHtml(pending.version) + ' is available</div>' +
        '<div class="up-notes" id="up-notes">' + escapeHtml(pending.notes || 'No release notes were provided.') + '</div>' +
        '<div class="extra-toolbar" style="margin-top:10px;">' +
        '<span class="extra-badge' + (st.downloaded ? ' good' : '') + '" id="up-downloaded-badge">' + (st.downloaded ? 'Downloaded & SHA-256 verified' : 'Not downloaded yet') + '</span>' +
        (pending.sha256 ? '<span class="extra-note">SHA-256: ' + escapeHtml(String(pending.sha256).slice(0, 16)) + '…</span>' : '<span class="extra-note">No SHA-256 checksum in the feed — download is blocked for safety.</span>') +
        '</div></div>';
    }
    body.innerHTML = `
      <div class="extra-card">
        <div class="up-current">Portalicious ${escapeHtml(st.version || '')}</div>
        <p class="extra-note">Automatic updates check a small JSON feed for a newer version. Every download is checked against its SHA-256 checksum before it can be opened.</p>
        <div class="extra-toolbar">
          <input type="text" id="up-feed" class="settings-input wide" placeholder="https://example.com/portalicious-update.json" value="${escapeHtml(st.feedUrl || '')}" autocomplete="off" spellcheck="false" />
          <button type="button" class="mini-gel-btn" id="up-save-btn">Save</button>
          <button type="button" class="mini-gel-btn" id="up-auto-btn">Auto check: ${st.autoCheck !== false ? 'On' : 'Off'}</button>
          <button type="button" class="mini-gel-btn" id="up-check-btn">Check now</button>
        </div>
        <div class="up-status${statusClass}" id="up-status">${escapeHtml(statusText)}</div>
      </div>
      ${pendingHtml}
      <div class="extra-toolbar">
        <button type="button" class="mini-gel-btn" id="up-download-btn"${pending && pending.version ? '' : ' disabled'}>Download update</button>
        <button type="button" class="mini-gel-btn" id="up-install-btn"${st.downloaded ? '' : ' disabled'}>Install update</button>
        ${pending && pending.version ? '<button type="button" class="mini-gel-btn" id="up-skip-btn">Skip this version</button>' : ''}
      </div>
      <p class="extra-note">Feed format: { "version": "${escapeHtml(system.version || '3.11.0')}", "notes": "What is new", "url": "https://…/${escapeHtml(system.platform === 'linux' ? 'Portalicious-' + (system.version || '3.11.0') + '-linux-x64.AppImage' : 'Portalicious Setup.exe')}", "sha256": "64-character hex checksum" }</p>`;
    const feed = document.getElementById('up-feed');
    const saveBtn = document.getElementById('up-save-btn');
    if (saveBtn) saveBtn.addEventListener('click', async () => {
      const res = await window.aerosurf.updatesSet({ feedUrl: feed ? feed.value.trim() : '' }).catch(() => null);
      if (res && res.ok) {
        setUpdatesNotice('Update settings saved.', 'good');
        showToast('Update settings saved');
      }
    });
    const autoBtn = document.getElementById('up-auto-btn');
    if (autoBtn) autoBtn.addEventListener('click', async () => {
      const next = !(st.autoCheck !== false);
      const res = await window.aerosurf.updatesSet({ autoCheck: next }).catch(() => null);
      if (res && res.ok) {
        st.autoCheck = next;
        autoBtn.textContent = 'Auto check: ' + (next ? 'On' : 'Off');
      }
    });
    const checkBtn = document.getElementById('up-check-btn');
    if (checkBtn) checkBtn.addEventListener('click', async () => {
      if (feed) await window.aerosurf.updatesSet({ feedUrl: feed.value.trim() }).catch(() => null);
      setUpdatesNotice('Checking for updates…');
      const res = await window.aerosurf.updatesCheck(true).catch((err) => ({ ok: false, error: String((err && err.message) || err) }));
      if (res && res.ok && res.available) setUpdatesNotice('Version ' + res.version + ' is available.', 'good');
      else if (res && res.ok && res.noFeed) setUpdatesNotice(res.error || 'No update feed address is set.', 'bad');
      else if (res && res.ok) setUpdatesNotice('You have the newest version (' + (res.currentVersion || st.version) + ').', 'good');
      else setUpdatesNotice((res && res.error) || 'Could not check for updates.', 'bad');
      openUpdatesPanel();
    });
    const downloadBtn = document.getElementById('up-download-btn');
    if (downloadBtn) downloadBtn.addEventListener('click', async () => {
      setUpdatesNotice('Downloading the update and checking its SHA-256 checksum…');
      const res = await window.aerosurf.updatesDownload().catch((err) => ({ ok: false, error: String((err && err.message) || err) }));
      if (res && res.ok) setUpdatesNotice('Update downloaded and verified with SHA-256.', 'good');
      else setUpdatesNotice((res && res.error) || 'Could not download the update.', 'bad');
      openUpdatesPanel();
    });
    const installBtn = document.getElementById('up-install-btn');
    if (installBtn) installBtn.addEventListener('click', async () => {
      const res = await window.aerosurf.updatesInstall().catch((err) => ({ ok: false, error: String((err && err.message) || err) }));
      if (res && res.ok) setUpdatesNotice('The verified update file was opened. Follow the installer steps to finish updating Portalicious.', 'good');
      else setUpdatesNotice((res && res.error) || 'Could not open the update.', 'bad');
    });
    const skipBtn = document.getElementById('up-skip-btn');
    if (skipBtn) skipBtn.addEventListener('click', async () => {
      await window.aerosurf.updatesSet({ skippedVersion: pending.version }).catch(() => null);
      setUpdatesNotice('Version ' + pending.version + ' will be skipped.', '');
      openUpdatesPanel();
    });
  }

  window.aerosurf.onUpdateAvailable((info) => {
    if (!info || !info.version) return;
    showToast('New version ' + info.version + ' is available — open Check for Updates');
    if (openOverlay === 'updates') {
      updatesNotice = { text: 'Version ' + info.version + ' is available.', kind: 'good' };
      openUpdatesPanel();
    }
  });

  window.aerosurf.onDefaultBrowserResult((res) => {
    if (!res) return;
    showToast(res.message || (res.ok ? 'Default browser updated.' : 'Could not set the default browser.'));
  });

  const EXTRA_INIT = {
    bookmarks: openBookmarksManager,
    tasks: startTaskManager,
    studio: openThemeStudio,
    reader: openReaderMode,
    sessions: openSessionsManager,
    privacy: openPrivacyDashboard,
    gadgets: openGadgetCenter,
    updates: openUpdatesPanel,
  };

  // ---- INIT ----
  applyTheme(prefs.appearance.theme || 'vista-sky');
  applyThemeStudio();
  applyLiteMode(prefs.appearance.liteMode);
  searchInput.placeholder = 'Type to search';
    searchInput.title = 'Search with ' + (SEARCH_ENGINES[prefs.general.searchEngine] || SEARCH_ENGINES.google).name;
  renderBubbles();
  renderBookmarksBar();
  renderShieldUi();
  loadCharacter(prefs.appearance.assistantCharacter || 'Rover');

  window.aerosurf.getShieldState().then((state) => applyShieldState(state)).catch(() => {});
  window.aerosurf.getSystemInfo().then((info) => {
    system = { ...system, ...info };
    window.aerosurf._hwAccel = info.disableGpu !== true;
    syncSettingsUi();
  }).catch(() => {});
  syncSettingsUi();

  function syncChromeHeight() {
    const track = document.querySelector('.aero-progress-track');
    if (track) {
      const rect = track.getBoundingClientRect();
      if (rect.bottom > 0) {
        window.aerosurf.setChromeHeight(rect.bottom);
        document.documentElement.style.setProperty('--aero-chrome-h', rect.bottom + 'px');
      }
    }
    const bar = document.querySelector('.status-bar');
    if (bar) {
      document.documentElement.style.setProperty('--aero-status-h', bar.getBoundingClientRect().height + 'px');
    }
  }
  window.addEventListener('resize', syncChromeHeight);
  requestAnimationFrame(syncChromeHeight);
})();
