'use strict';

/**
 * Main-process fetch proxy for services that don't send CORS headers.
 *
 * The AeroSpace homepage (a file:// page) cannot fetch the iTunes / Deezer
 * search APIs or search suggestions from the renderer because those endpoints
 * answer without `Access-Control-Allow-Origin`. Routing the requests through
 * the main process (net.fetch, no CORS restrictions) is what makes the music
 * player and the suggestion lists work.
 */

const { net } = require('electron');

const TIMEOUT_MS = 12000;

function httpFetch(url, extraHeaders) {
  // Electron >= 19 provides net.fetch. It ignores CORS, follows redirects.
  if (net && typeof net.fetch === 'function') {
    return net.fetch(url, {
      headers: { 'User-Agent': 'AeroSurf/3.0', ...(extraHeaders || {}) },
      signal: AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined,
    });
  }
  // Fallback (never reached on our two supported runtimes, kept for safety).
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? require('https') : require('http');
    const req = mod.get(url, { headers: extraHeaders || {} }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        httpFetch(new URL(res.headers.location, url).toString(), extraHeaders).then(resolve, reject);
        res.resume();
        return;
      }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, text: () => body }));
    });
    req.on('error', reject);
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error('timeout')));
  });
}

async function fetchJson(url) {
  const res = await httpFetch(url);
  const text = await res.text();
  return JSON.parse(text);
}

// ---------------------------------------------------------------- suggest --

const SUGGEST_ENDPOINTS = {
  google: (q) => `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(q)}`,
  duckduckgo: (q) => `https://duckduckgo.com/ac/?q=${encodeURIComponent(q)}&type=list`,
  bing: (q) => `https://www.bing.com/autocomplete/search?q=${encodeURIComponent(q)}&requestid=0&form=AERP`,
  wikipedia: (q) => `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=8&namespace=0&format=json`,
};

function normalizeSuggestPayload(data) {
  // [query, [s1, s2, ...]] is the shape used by firefox/list clients.
  if (Array.isArray(data) && Array.isArray(data[1])) {
    return data[1].map((item) => (typeof item === 'string' ? item : String((item && item[0]) || ''))).filter(Boolean);
  }
  // Bing: {"AS":{"Results":[{"Suggests":[{"Txt": ...}]}]}}
  const bingSuggestions = data && data.AS && Array.isArray(data.AS.Results)
    ? data.AS.Results.flatMap((r) => (r.Suggests || []).map((s) => s.Txt)).filter(Boolean)
    : null;
  if (bingSuggestions) return bingSuggestions;
  return [];
}

async function getSuggestions(engine, query) {
  const builder = SUGGEST_ENDPOINTS[engine] || SUGGEST_ENDPOINTS.google;
  const url = builder(query);
  try {
    const data = await fetchJson(url);
    return normalizeSuggestPayload(data).slice(0, 8);
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ music --

async function searchItunes(term, limit) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=${limit}`;
  const data = await fetchJson(url);
  const results = Array.isArray(data && data.results) ? data.results : [];
  return results
    .filter((item) => item.previewUrl)
    .map((item) => ({
      id: `it-${item.trackId}`,
      title: item.trackName || 'Unknown Track',
      artist: item.artistName || 'Unknown Artist',
      album: item.collectionName || '',
      artwork: (item.artworkUrl100 || item.artworkUrl60 || '').replace('100x100', '200x200'),
      url: item.previewUrl,
      source: 'itunes',
    }));
}

async function searchDeezer(term, limit) {
  const url = `https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=${limit}`;
  const data = await fetchJson(url);
  const results = Array.isArray(data && data.data) ? data.data : [];
  return results
    .filter((item) => item.preview)
    .map((item) => ({
      id: `dz-${item.id}`,
      title: item.title || 'Unknown Track',
      artist: (item.artist && item.artist.name) || 'Unknown Artist',
      album: (item.album && item.album.title) || '',
      artwork: (item.album && item.album.cover_medium) || '',
      url: item.preview,
      source: 'deezer',
    }));
}

const DEFAULT_PLAYLIST_QUERIES = [
  'Fireflies Owl City',
  'Lease Takeshi Abo',
  'Simple and Clean Hikaru Utada',
  'Veridis Quo Daft Punk',
  'Aquatic Ambience Scandroid',
  'Sunroof Nicky Youre',
];

async function searchMusic(term, limit) {
  const cap = Math.max(1, Math.min(20, Number(limit) || 10));
  const trimmed = String(term || '').trim();

  if (!trimmed) {
    // Default Frutiger Aero playlist: gather one track per query in parallel.
    const settled = await Promise.allSettled(
      DEFAULT_PLAYLIST_QUERIES.map((q) => searchItunes(q, 1))
    );
    const tracks = [];
    for (const entry of settled) {
      if (entry.status === 'fulfilled' && entry.value && entry.value[0]) tracks.push(entry.value[0]);
    }
    if (tracks.length) return { tracks, provider: 'itunes' };
    const fallback = await searchDeezer('Owl City', cap).catch(() => []);
    return { tracks: fallback, provider: fallback.length ? 'deezer' : 'none' };
  }

  try {
    const tracks = await searchItunes(trimmed, cap);
    if (tracks.length) return { tracks, provider: 'itunes' };
  } catch {}
  try {
    const tracks = await searchDeezer(trimmed, cap);
    if (tracks.length) return { tracks, provider: 'deezer' };
  } catch {}
  return { tracks: [], provider: 'none' };
}

module.exports = { getSuggestions, searchMusic };
