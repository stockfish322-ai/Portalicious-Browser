'use strict';

// Named browsing sessions for the Session Manager. Saved separately from the
// automatic last-session file so restoring a saved session never destroys the
// tabs that were open at exit.

const fs = require('fs');
const path = require('path');

const MAX_SESSIONS = 50;
let filePath = null;

function init(userDataDir) {
  filePath = path.join(userDataDir, 'aerosurf-saved-sessions.json');
}

function readAll() {
  if (!filePath || !fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return Array.isArray(parsed) ? parsed.filter((s) => s && Array.isArray(s.tabs)) : [];
  } catch {
    return [];
  }
}

function writeAll(list) {
  if (!filePath) return;
  try {
    const tmp = filePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(list.slice(0, MAX_SESSIONS), null, 2));
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.warn('[sessions] save failed:', err.message);
  }
}

function list() {
  return readAll().map((s) => ({
    id: s.id,
    name: s.name,
    savedAt: s.savedAt,
    tabCount: s.tabs.length,
    tabs: s.tabs.map((t) => ({ title: t.title || t.url, url: t.url })),
  }));
}

function save(name, tabs, activeIndex) {
  const cleanName = String(name || '').trim().slice(0, 80) || ('Session ' + new Date().toLocaleString());
  const list = readAll();
  const entry = {
    id: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: cleanName,
    savedAt: Date.now(),
    activeIndex: Math.max(0, Number(activeIndex) || 0),
    tabs: (Array.isArray(tabs) ? tabs : []).slice(0, 60).map((t) => ({
      url: String(t.url || ''),
      title: String(t.title || ''),
      group: t.group || null,
      groupColor: t.groupColor || null,
    })),
  };
  list.unshift(entry);
  writeAll(list);
  return { ok: true, session: entry };
}

function get(id) {
  return readAll().find((s) => s.id === id) || null;
}

function remove(id) {
  const list = readAll();
  const next = list.filter((s) => s.id !== id);
  writeAll(next);
  return next.length !== list.length;
}

module.exports = { init, list, save, get, remove, MAX_SESSIONS };
