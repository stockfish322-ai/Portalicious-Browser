'use strict';

/**
 * Browsing history — the web pages the user has visited.
 * Stored in its own JSON file in userData (aerosurf-history.json), most recent
 * first, de-duplicated by URL so the list stays easy to read. Aero:// pages
 * and other internal pages are never recorded (the main process only calls
 * add() for http/https addresses).
 */

const path = require('path');
const fs = require('fs');

const MAX_ENTRIES = 2000;
const MAX_TITLE_LENGTH = 200;

let storePath = null;
let entries = []; // [{ id, url, title, t }]
let nextId = 1;
let saveTimer = null;

function init(userDataDir) {
  storePath = path.join(userDataDir, 'aerosurf-history.json');
  entries = [];
  try {
    const raw = JSON.parse(fs.readFileSync(storePath, 'utf-8'));
    if (Array.isArray(raw)) {
      entries = raw
        .filter((e) => e && typeof e.url === 'string' && /^https?:/i.test(e.url))
        .slice(0, MAX_ENTRIES)
        .map((e, i) => ({
          id: Number(e.id) || (i + 1),
          url: e.url,
          title: String(e.title || '').slice(0, MAX_TITLE_LENGTH),
          t: Number(e.t) || 0,
        }));
    }
  } catch {}
  nextId = entries.reduce((max, e) => Math.max(max, Number(e.id) || 0), 0) + 1;
  return entries;
}

function save() {
  if (!storePath) return;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const tmp = storePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(entries));
      fs.renameSync(tmp, storePath);
    } catch (err) {
      console.error('[history] save failed:', err.message);
    }
  }, 200);
}

function cleanUrl(url) {
  const raw = String(url || '').trim();
  if (!/^https?:/i.test(raw)) return '';
  return raw.slice(0, 4096);
}

/** Records a page visit. Re-visiting a page moves it to the top. */
function add(url, title) {
  const clean = cleanUrl(url);
  if (!clean) return;
  entries = entries.filter((e) => e.url !== clean);
  entries.unshift({
    id: nextId++,
    url: clean,
    title: String(title || '').trim().slice(0, MAX_TITLE_LENGTH),
    t: Date.now(),
  });
  if (entries.length > MAX_ENTRIES) entries.length = MAX_ENTRIES;
  save();
}

/** Sets the title once the page reports it (did-navigate often arrives first). */
function updateTitle(url, title) {
  const clean = cleanUrl(url);
  const cleanTitle = String(title || '').trim().slice(0, MAX_TITLE_LENGTH);
  if (!clean || !cleanTitle) return;
  const entry = entries.find((e) => e.url === clean);
  if (!entry || entry.title === cleanTitle) return;
  entry.title = cleanTitle;
  save();
}

function remove(id) {
  const want = Number(id);
  if (!Number.isFinite(want)) return;
  const before = entries.length;
  entries = entries.filter((e) => e.id !== want);
  if (entries.length !== before) save();
}

function clear() {
  entries = [];
  save();
}

function all() {
  return entries.map((e) => ({ id: e.id, url: e.url, title: e.title, t: e.t }));
}

module.exports = { init, add, updateTitle, remove, clear, all, MAX_ENTRIES };
