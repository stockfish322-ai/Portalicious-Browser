'use strict';

/**
 * Search history — the words the user has searched for, nothing else.
 *
 * Only search submissions are recorded (address bar, toolbar search box, and
 * the AeroSpace homepage search box). URLs that are typed or visited are never
 * written here. The list is capped, de-duplicated (most recent first), and
 * stored in its own JSON file in userData so it can be cleared independently
 * of every other setting.
 */

const path = require('path');
const fs = require('fs');

const MAX_ENTRIES = 500;
const MAX_QUERY_LENGTH = 200;

let storePath = null;
let entries = []; // [{ q, t }] — most recent first
let saveTimer = null;

function init(userDataDir) {
  storePath = path.join(userDataDir, 'aerosurf-search-history.json');
  entries = [];
  try {
    const raw = JSON.parse(fs.readFileSync(storePath, 'utf-8'));
    if (Array.isArray(raw)) {
      entries = raw
        .filter((e) => e && typeof e.q === 'string' && e.q.trim())
        .slice(0, MAX_ENTRIES)
        .map((e) => ({ q: e.q.slice(0, MAX_QUERY_LENGTH), t: Number(e.t) || 0 }));
    }
  } catch {}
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
      console.error('[search-history] save failed:', err.message);
    }
  }, 200);
}

function normalize(query) {
  return String(query == null ? '' : query).replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_LENGTH);
}

/** Records a search. Re-searching something moves it to the top. */
function add(query) {
  const q = normalize(query);
  if (!q) return;
  entries = entries.filter((e) => e.q.toLowerCase() !== q.toLowerCase());
  entries.unshift({ q, t: Date.now() });
  if (entries.length > MAX_ENTRIES) entries.length = MAX_ENTRIES;
  save();
}

function remove(query) {
  const q = normalize(query);
  if (!q) return;
  const before = entries.length;
  entries = entries.filter((e) => e.q.toLowerCase() !== q.toLowerCase());
  if (entries.length !== before) save();
}

function clear() {
  entries = [];
  save();
}

function all() {
  return entries.map((e) => ({ q: e.q, t: e.t }));
}

/**
 * Past searches matching what is being typed. Empty input returns the most
 * recent searches. Results are most-recent-first.
 */
function match(input, limit) {
  const q = normalize(input).toLowerCase();
  const cap = Math.max(1, Math.min(50, Number(limit) || 10));
  const source = q
    ? entries.filter((e) => e.q.toLowerCase().includes(q) && e.q.toLowerCase() !== q)
    : entries;
  return source.slice(0, cap).map((e) => e.q);
}

module.exports = { init, add, remove, clear, all, match, MAX_ENTRIES };
