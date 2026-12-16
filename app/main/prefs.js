'use strict';

/**
 * Persistent browser preferences (single JSON file in userData).
 *
 * Everything user-configurable lives here: Shield blocker state, appearance,
 * performance toggles, homepage, extensions. The file is written atomically
 * (tmp + rename) so a crash mid-write cannot corrupt it.
 */

const path = require('path');
const fs = require('fs');

let prefsPath = null;
let prefs = null;

function defaults() {
  return {
    general: {
      homepage: 'aero://home',
      searchEngine: 'google', // google | duckduckgo | bing | wikipedia
      startupSound: true,
      startupSoundPath: null, // user-supplied audio file, null = built-in chime
      uiSounds: true, // Frutiger Aero interface sounds (clicks, tabs, alerts)
      suggestEnabled: true,
      restoreSession: true, // reopen the tabs from the last time AeroSurf ran
      lustGuard: true, // adult sites open the "Defeat Lust" page instead
      translateTarget: 'en', // last language chosen in the translator panel
    },
    appearance: {
      theme: 'vista-sky',
      bubbles: true,
      waterTouch: true,
      bookmarksBar: true, // show the bookmarks bar and its shortcuts
      homeProfile: true, // homepage profile card
      homeWeather: true, // homepage weather widget
      homeMusic: true, // homepage music player
      homeQuickLaunch: true, // homepage quick launch grid
      liteMode: false,
      liteModeAutoSet: false,
      assistantCharacter: 'Rover', // Rover | Clippy | Merlin | none
      studio: {
        glass: '#bfe6ff',
        opacity: 0.85,
        tabColor: '#7fc8f5',
        accent: '#1a96e8',
        toolbar: 'glass', // glass | classic
        wallpaper: '', // built-in file name in wallpapers/, 'custom', or '' for default backdrop
        customWallpaper: '', // file URL of the user's own wallpaper image
        customWallpaperName: '',
        wallpaperDim: 0, // 0-80 percent dark overlay on the wallpaper
        wallpaperBlur: 0, // 0-24 px blur on the wallpaper
        blur: 18, // glass blur in px (0-40)
        saturation: 140, // glass saturation percent (80-220)
        gloss: 70, // gloss highlight strength (0-100)
        radius: 10, // browser window corner radius in px (0-28)
        shadow: 60, // window shadow strength (0-100)
        tabs: 'glossy', // glossy | pill | flat
        font: 'segoe', // segoe | rounded | humanist | serif | mono
        preset: 'vista-sky', // last preset id, or 'custom'
        homeTint: true, // tint the AeroSpace homepage glass with the studio colours
        applyHomeWallpaper: false, // also use the studio wallpaper on AeroSpace
        savedThemes: [], // user-saved { id, name, values } themes
      },
      gadgets: { clock: true, calendar: true, weather: true, notes: true, system: true },
    },
    tabGroups: {
      groups: [
        { name: 'Work', color: '#3b82f6' },
        { name: 'Gaming', color: '#a855f7' },
        { name: 'School', color: '#f59e0b' },
        { name: 'Entertainment', color: '#ec4899' },
      ],
      collapsed: [],
    },
    privacy: {
      sites: [],
      permissions: {}, // origin -> { camera, microphone, location, notifications }
    },
    updates: {
      feedUrl: '',
      autoCheck: true,
      skippedVersion: '',
      lastCheck: 0,
    },
    performance: {
      hardwareAcceleration: true,
    },
    shield: {
      enabled: true,
      strictness: 'full', // full | standard | ads
      pausedSites: [], // hostnames where the Shield is paused
      stats: { blockedAllTime: 0, sinceDate: null },
      cosmeticFilters: true,
      blockCookieBanners: true,
    },
    extensions: {
      installed: [], // { id, name, version, path, enabled, fromStore }
    },
    security: {
      // Logon password is optional: empty means the logon screen opens the
      // browser when Enter is pressed. Stored as scrypt hash + random salt.
      passwordHash: '',
      passwordSalt: '',
    },
    ai: {
      // Built-in browser assistant (Rover, Clippy, Merlin). Defaults to 'free'
      // so all characters work right away with no API key.
      provider: 'free', // free | off | claude | openai | grok
      keys: { claude: '', openai: '', grok: '' },
      models: { claude: 'claude-haiku-5-5', openai: 'gpt-6.2-sol', grok: 'grok-4.7' },
    },
    firstRunDone: false,
    disableGpu: false, // set automatically after GPU crashes, user-toggleable
  };
}

function init(userDataDir) {
  prefsPath = path.join(userDataDir, 'aerosurf-prefs.json');
  prefs = load();
  return prefs;
}

function load() {
  const base = defaults();
  if (prefsPath && fs.existsSync(prefsPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(prefsPath, 'utf-8'));
      return deepMerge(base, raw);
    } catch {
      // Corrupt file — fall back to defaults (keep the bad file aside once)
      try { fs.renameSync(prefsPath, prefsPath + '.bad'); } catch {}
    }
  }
  return base;
}

function deepMerge(base, extra) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  if (!extra || typeof extra !== 'object') return out;
  for (const key of Object.keys(extra)) {
    const b = base ? base[key] : undefined;
    const e = extra[key];
    if (e && typeof e === 'object' && !Array.isArray(e) && b && typeof b === 'object' && !Array.isArray(b)) {
      out[key] = deepMerge(b, e);
    } else if (e !== undefined) {
      out[key] = e;
    }
  }
  return out;
}

let saveTimer = null;
function save() {
  if (!prefsPath) return;
  // Small debounce so bursts of updates don't hammer the disk.
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const tmp = prefsPath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(prefs, null, 2));
      fs.renameSync(tmp, prefsPath);
    } catch (err) {
      console.error('[prefs] save failed:', err.message);
    }
  }, 150);
}

function get() {
  return prefs;
}

function update(section, values) {
  if (!prefs || typeof section !== 'string') return prefs;
  if (!prefs[section] || typeof prefs[section] !== 'object') {
    prefs[section] = values || {};
  } else {
    prefs[section] = { ...prefs[section], ...(values || {}) };
  }
  save();
  return prefs;
}

module.exports = { init, get, update, save, defaults };
