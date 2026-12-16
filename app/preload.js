'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aerosurf', {
  // Tab management
  createTab: (url, activate) => ipcRenderer.send('tab-create', { url, activate }),
  closeTab: (id) => ipcRenderer.send('tab-close', { id }),
  switchTab: (id) => ipcRenderer.send('tab-switch', { id }),
  navigate: (url) => ipcRenderer.send('tab-navigate', { url }),
  goBack: () => ipcRenderer.send('tab-back'),
  goForward: () => ipcRenderer.send('tab-forward'),
  reload: () => ipcRenderer.send('tab-reload'),
  goHome: () => ipcRenderer.send('tab-go-home'),

  // Find on page, zoom, closed tabs, tab actions
  findInPage: (text, forward, findNext) => ipcRenderer.invoke('tab-find', { text, forward, findNext }),
  stopFindInPage: () => ipcRenderer.invoke('tab-find-stop'),
  onFindResult: (cb) => ipcRenderer.on('find-result', (e, data) => cb(data)),
  zoomTab: (action) => ipcRenderer.invoke('tab-zoom', { action }),
  onZoomChanged: (cb) => ipcRenderer.on('zoom-changed', (e, data) => cb(data)),
  onChromeShortcut: (cb) => ipcRenderer.on('chrome-shortcut', (e, data) => cb(data)),
  reopenClosedTab: () => ipcRenderer.invoke('tab-reopen-closed'),
  duplicateTab: (id) => ipcRenderer.invoke('tab-duplicate', { id }),
  pinTab: (id) => ipcRenderer.invoke('tab-pin', { id }),
  muteTab: (id) => ipcRenderer.invoke('tab-mute', { id }),
  setTabGroup: (id, group, color) => ipcRenderer.invoke('tab-set-group', { id, group, color }),
  collapseTabGroup: (group, collapsed) => ipcRenderer.invoke('tab-group-collapse', { group, collapsed }),

  // Window controls
  minimize: () => ipcRenderer.send('win-minimize'),
  maximize: () => ipcRenderer.send('win-maximize'),
  close: () => ipcRenderer.send('win-close'),

  // First run
  completeFirstRun: (setDefault) => ipcRenderer.send('first-run-complete', { setDefault }),
  openDefaultAppsSettings: () => ipcRenderer.send('open-default-apps-settings'),
  onDefaultBrowserResult: (cb) => ipcRenderer.on('default-browser-result', (e, data) => cb(data)),

  // Events from main
  onInit: (callback) => ipcRenderer.on('init', (e, data) => callback(data)),
  onTabsUpdated: (callback) => ipcRenderer.on('tabs-updated', (e, data) => callback(data)),
  onTabLoading: (callback) => ipcRenderer.on('tab-loading', (e, data) => callback(data)),

  // Layout
  setChromeHeight: (height) => ipcRenderer.send('set-chrome-height', height),

  // Query state
  getTabState: () => ipcRenderer.invoke('get-tab-state'),
  getTabs: () => ipcRenderer.invoke('get-tabs'),

  // Chrome overlay (hides the page view while a panel is open)
  chromeOverlay: (open) => ipcRenderer.send('chrome-overlay', { open }),

  // External links
  openExternal: (url) => ipcRenderer.send('open-external', url),

  // Downloads
  getDownloads: () => ipcRenderer.invoke('get-downloads'),
  downloadAction: (id, action) => ipcRenderer.send('download-action', { id, action }),
  openDownloadsFolder: () => ipcRenderer.send('open-downloads-folder'),
  onDownloadsUpdated: (cb) => ipcRenderer.on('downloads-updated', (e, data) => cb(data)),

  // ---------------------------------------------------------- prefs ----
  getPrefs: () => ipcRenderer.invoke('prefs:get'),
  updatePrefs: (section, values) => ipcRenderer.invoke('prefs:update', { section, values }),
  getPageSnapshot: () => ipcRenderer.invoke('page-snapshot'),

  // --------------------------------------------------------- shield ----
  getShieldState: () => ipcRenderer.invoke('shield:get-state'),
  shieldToggle: (enabled) => ipcRenderer.invoke('shield:toggle', { enabled }),
  shieldSetStrictness: (strictness) => ipcRenderer.invoke('shield:set-strictness', { strictness }),
  shieldPauseForSite: (hostname) => ipcRenderer.invoke('shield:pause-site', { hostname }),
  shieldResumeForSite: (hostname) => ipcRenderer.invoke('shield:resume-site', { hostname }),
  shieldSetCosmetic: (enabled) => ipcRenderer.invoke('shield:set-cosmetic', { enabled }),
  shieldResetStats: () => ipcRenderer.invoke('shield:reset-stats'),
  onShieldBlocked: (cb) => ipcRenderer.on('shield-blocked', (e, data) => cb(data)),
  onShieldStateChanged: (cb) => ipcRenderer.on('shield-state-changed', (e, data) => cb(data)),
  onShieldUpdated: (cb) => ipcRenderer.on('shield-updated', (e, data) => cb(data)),

  // -------------------------------------------------- startup sound ----
  chooseStartupSound: () => ipcRenderer.invoke('startup-sound:choose'),
  resetStartupSound: () => ipcRenderer.invoke('startup-sound:reset'),

  // -------------------------------------------------- Theme Studio ----
  chooseThemeWallpaper: () => ipcRenderer.invoke('theme:choose-wallpaper'),
  clearThemeWallpaper: () => ipcRenderer.invoke('theme:clear-wallpaper'),

  // --------------------------------------------------- bookmarks ---------
  bookmarkMenu: (info) => ipcRenderer.send('bookmark:menu', info),
  pickBookmarkIcon: () => ipcRenderer.invoke('bookmark:pick-icon'),
  exportBookmarks: (data) => ipcRenderer.invoke('bookmarks:export', { data }),
  importBookmarks: () => ipcRenderer.invoke('bookmarks:import'),
  onBookmarkAction: (cb) => ipcRenderer.on('bookmark-action', (e, data) => cb(data)),

  // ------------------------------------------ task manager / reader ----
  taskManagerList: () => ipcRenderer.invoke('task-manager:list'),
  readerExtract: () => ipcRenderer.invoke('reader:extract'),

  // ------------------------------------------------------ sessions ----
  sessionsList: () => ipcRenderer.invoke('sessions:list'),
  sessionsSave: (name) => ipcRenderer.invoke('sessions:save', { name }),
  sessionsRestore: (id) => ipcRenderer.invoke('sessions:restore', { id }),
  sessionsDelete: (id) => ipcRenderer.invoke('sessions:delete', { id }),
  sessionsRestoreLast: () => ipcRenderer.invoke('sessions:restore-last'),

  // ------------------------------------------------ privacy dashboard ----
  privacyList: () => ipcRenderer.invoke('privacy:list'),
  privacySet: (origin, permission, value) => ipcRenderer.invoke('privacy:set', { origin, permission, value }),
  privacyClearCookies: (origin) => ipcRenderer.invoke('privacy:clear-cookies', { origin }),
  privacyClearSite: (origin) => ipcRenderer.invoke('privacy:clear-site', { origin }),

  // ------------------------------------------------ automatic updates ----
  updatesStatus: () => ipcRenderer.invoke('updates:status'),
  updatesSet: (values) => ipcRenderer.invoke('updates:set', values),
  updatesCheck: (manual) => ipcRenderer.invoke('updates:check', { manual: !!manual }),
  updatesDownload: () => ipcRenderer.invoke('updates:download'),
  updatesInstall: () => ipcRenderer.invoke('updates:install'),
  onUpdateAvailable: (cb) => ipcRenderer.on('update-available', (e, data) => cb(data)),

  // ----------------------------------------------------- suggestions ----
  suggest: (engine, query) => ipcRenderer.invoke('aero-page:suggest', { engine, query }),

  // -------------------------------------------------- search history ----
  matchSearchHistory: (query, limit) => ipcRenderer.invoke('search-history:match', { query, limit }),
  removeSearchHistoryItem: (query) => ipcRenderer.invoke('search-history:remove', { query }),
  clearSearchHistory: () => ipcRenderer.invoke('search-history:clear'),
  getAllSearchHistory: () => ipcRenderer.invoke('search-history:all'),

  // ----------------------------------------------------- extensions ----
  getExtensions: () => ipcRenderer.invoke('extensions:list'),
  loadExtensionFolder: () => ipcRenderer.invoke('extensions:load-folder'),
  installExtensionCrx: () => ipcRenderer.invoke('extensions:install-crx'),
  installExtensionFromStore: (extensionId) => ipcRenderer.invoke('extensions:install-store', { extensionId }),
  removeExtension: (id) => ipcRenderer.invoke('extensions:remove', { id }),
  setExtensionEnabled: (id, enabled) => ipcRenderer.invoke('extensions:set-enabled', { id, enabled }),
  openWebStore: (query) => ipcRenderer.invoke('extensions:open-store', { query }),
  onExtensionsChanged: (cb) => ipcRenderer.on('extensions-changed', (e, data) => cb(data)),

  // --------------------------------------------------------- Rover ----
  roverAsk: (messages) => ipcRenderer.invoke('assistant:ask', { messages }),
  roverStatus: () => ipcRenderer.invoke('assistant:status'),
  roverSet: (provider, key) => ipcRenderer.invoke('assistant:set', { provider, key }),
  setRoverPanel: (open) => ipcRenderer.send('rover-panel', { open }),

  // ------------------------------------------------------ translator ----
  translateLanguages: () => ipcRenderer.invoke('translator:languages'),
  translate: (payload) => ipcRenderer.invoke('translator:translate', payload),
  getPageText: (selectionOnly) => ipcRenderer.invoke('tab-page-text', { selectionOnly: !!selectionOnly }),
  setTranslatePanel: (open) => ipcRenderer.send('translate-panel', { open }),

  // -------------------------------------------------- logon password ----
  getPasswordStatus: () => ipcRenderer.invoke('security:status'),
  setPassword: (password) => ipcRenderer.invoke('security:set-password', { password }),

  // --------------------------------------------------------- system ----
  getSystemInfo: () => ipcRenderer.invoke('system:info'),
  relaunchBrowser: () => ipcRenderer.send('system:relaunch'),
});
