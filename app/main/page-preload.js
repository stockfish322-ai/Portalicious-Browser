'use strict';

/**
 * Page preload — runs in EVERY page rendered in a tab (aero pages and web
 * pages alike). Two responsibilities:
 *
 * 1. Safe `window.aeroPage` bridge for built-in aero:// pages (music search
 *    proxy, search suggestions, in-browser navigation). `navigateInBrowser`
 *    is validated in the main process against the sender's frame URL, so a
 *    random web page cannot abuse it.
 *
 * 2. The Aero Shield content-script half of cosmetic filtering: DOM feature
 *    collection (classes/ids/hrefs), stylesheet injection and procedural
 *    (extended) selector evaluation. Runs entirely in the isolated preload
 *    world — a failure here must never break a web page.
 *
 * This file is bundled with esbuild into `page-preload.bundle.js` (sandbox
 * preloads can't require external packages).
 */

const { contextBridge, ipcRenderer } = require('electron');
const { DOMMonitor, extractFeaturesFromDOM } = require('@ghostery/adblocker-content');
const { parse: parseSelector, querySelectorAll, matches: selectorMatches } = require('@ghostery/adblocker-extended-selectors');

// ------------------------------------------------------------------ bridge --

contextBridge.exposeInMainWorld('aeroPage', {
  isAeroShell: typeof window !== 'undefined' && window.location && window.location.protocol === 'file:',
  musicSearch: (term, limit) => ipcRenderer.invoke('aero-page:music-search', { term, limit }),
  suggest: (engine, query) => ipcRenderer.invoke('aero-page:suggest', { engine, query }),
  navigateInBrowser: (url) => ipcRenderer.send('aero-page:navigate', { url }),
  openInNewTab: (url) => ipcRenderer.send('aero-page:open-in-new-tab', { url }),
  historyList: () => ipcRenderer.invoke('aero-page:history-list'),
  historyRemove: (id) => ipcRenderer.invoke('aero-page:history-remove', { id }),
  historyClear: () => ipcRenderer.invoke('aero-page:history-clear'),
});

// ------------------------------------------------- shield content script ----

try {
  (function shieldContent() {
    const STYLE_ELEMENT_ID = 'aero-shield-styles';
    const STYLE_MARKER = '/*aero-shield*/';

    let active = null; // null until we know; boolean after first response
    let appliedAstIds = new Set();
    let pendingFeatures = null;
    let round = 0;

    function injectStyles(css) {
      if (!css) return;
      try {
        let el = document.getElementById(STYLE_ELEMENT_ID);
        if (!el) {
          el = document.createElement('style');
          el.id = STYLE_ELEMENT_ID;
          (document.head || document.documentElement).appendChild(el);
        }
        // Replace content per round: the engine returns the accumulated
        // stylesheet for the page, not a diff.
        if (!el.textContent.startsWith(STYLE_MARKER)) {
          el.textContent = STYLE_MARKER + css + '\n' + el.textContent;
        } else {
          const rest = el.textContent.slice(el.textContent.indexOf('\n') + 1);
          el.textContent = STYLE_MARKER + css + '\n' + rest;
        }
      } catch {}
    }

    function hideElement(el, remove) {
      try {
        if (!el || !el.ownerDocument) return;
        if (remove) {
          el.remove();
        } else {
          el.style.setProperty('display', 'none', 'important');
        }
      } catch {}
    }

    function applyExtended(extended) {
      if (!Array.isArray(extended) || !extended.length || !document.documentElement) return;
      for (const entry of extended) {
        try {
          if (!entry || !entry.ast) continue;
          if (appliedAstIds.has(entry.id)) continue;
          appliedAstIds.add(entry.id);
          const ast = parseSelector(entry.ast);
          if (!ast) continue;
          const remove = entry.attribute === 'remove';
          const found = querySelectorAll(document, ast);
          for (const el of found) hideElement(el, remove);
        } catch {}
      }
    }

    function checkNewElements(elements) {
      if (!elements || !elements.length) return;
      // Fast path: nothing extended queued yet.
      try {
        for (const el of elements) {
          // Elements are re-checked against known ASTs via matches(); ASTs
          // live in the page's isolated world already parsed lazily.
          for (const entry of lastExtended) {
            try {
              const ast = parsedAstCache.get(entry.id) || (parsedAstCache.set(entry.id, parseSelector(entry.ast)), parsedAstCache.get(entry.id));
              if (ast && selectorMatches(el, ast)) hideElement(el, entry.attribute === 'remove');
            } catch {}
          }
        }
      } catch {}
    }

    const parsedAstCache = new Map();
    let lastExtended = [];

    async function sendRound(features, lifecycle) {
      try {
        const response = await ipcRenderer.invoke('aero-blocker:cosmetics', {
          url: window.location.href,
          lifecycle,
          ancestors: [],
          ...features,
        });
        if (!response || response.paused) {
          active = false;
          return;
        }
        active = response.active !== false;
        if (active) {
          injectStyles(response.styles);
          if (Array.isArray(response.extended)) {
            lastExtended = response.extended;
            applyExtended(response.extended);
          }
        }
      } catch {}
    }

    function initialRound() {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => runStart(), { once: true });
      } else {
        runStart();
      }
    }

    function runStart() {
      try {
        const features = extractFeaturesFromDOM([document.documentElement]);
        sendRound(features, 'start');
        startMonitor();
      } catch {
        startMonitor();
      }
    }

    function startMonitor() {
      try {
        const monitor = new DOMMonitor((update) => {
          try {
            if (!active) return;
            if (update && update.type === 'elements') {
              checkNewElements(update.elements);
            } else if (update && update.ids && update.classes && update.hrefs) {
              // Deduplicate rounds while one is in flight.
              pendingFeatures = update;
              if (round === 0) {
                round += 1;
                const flush = () => {
                  const next = pendingFeatures;
                  pendingFeatures = null;
                  round = 0;
                  if (next) sendRound(next, 'dom-update');
                };
                // Batch features that arrive within the same tick.
                setTimeout(flush, 120);
              }
            }
          } catch {}
        });
        monitor.start(window);
      } catch {}
    }

    if (window.location.protocol !== 'aero:') {
      initialRound();
    }
  })();
} catch {
  // Never break a page because of the Shield.
}
