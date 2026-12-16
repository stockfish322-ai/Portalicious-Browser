'use strict';

// Reader Mode extraction script. Runs inside the active page, strips menus,
// ads and other clutter, and returns clean article HTML that the browser chrome
// renders in a comfortable reading overlay.

function readerScript() {
  return `(() => {
    const title = document.title || 'Reader';
    const site = location.hostname || '';
    const drop = 'script,style,noscript,iframe,form,button,input,select,textarea,nav,header,footer,aside,[role="navigation"],[role="banner"],[role="complementary"],[aria-hidden="true"],.ad,.ads,.advert,.advertisement,.sidebar,.comments,.share,.social,.cookie,.newsletter,.promo,.related';
    const candidates = [];
    const push = (el) => {
      if (!el || candidates.includes(el)) return;
      const clone = el.cloneNode(true);
      clone.querySelectorAll(drop).forEach((n) => n.remove());
      const paras = [...clone.querySelectorAll('p')].map((p) => (p.innerText || '').trim()).filter((t) => t.length > 25);
      const chars = paras.reduce((n, t) => n + t.length, 0);
      if (paras.length >= 1 && chars > 120) candidates.push({ src: el, clone, chars, paras: paras.length, score: chars + paras.length * 40 });
    };
    push(document.querySelector('article'));
    push(document.querySelector('main'));
    push(document.querySelector('[role="main"]'));
    document.querySelectorAll('section,div').forEach((el) => {
      if (el.querySelector('article,main') || el === document.body) return;
      const ps = el.querySelectorAll(':scope > p');
      if (ps.length >= 2) push(el);
    });
    push(document.body);
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    if (!best) return { ok: false, error: 'This page has no readable article text.' };
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const parts = [];
    const seen = new Set();
    const add = (tag, text) => {
      const t = String(text || '').replace(/\\s+/g, ' ').trim();
      if (!t || seen.has(tag + t)) return;
      seen.add(tag + t);
      if (tag === 'p' && t.length < 2) return;
      parts.push('<' + tag + '>' + esc(t) + '</' + tag + '>');
    };
    const walk = (node) => {
      for (const child of Array.from(node.children || [])) {
        const tag = child.tagName.toLowerCase();
        if (tag === 'h1') add('h2', child.innerText);
        else if (tag === 'h2') add('h2', child.innerText);
        else if (tag === 'h3') add('h3', child.innerText);
        else if (tag === 'p') add('p', child.innerText || child.textContent);
        else if (tag === 'blockquote') add('blockquote', child.innerText);
        else if (tag === 'li') add('li', child.innerText);
        else if (tag === 'pre') add('pre', child.innerText);
        else if (['div', 'section', 'article', 'main', 'span'].includes(tag)) walk(child);
        else if (child.children && child.children.length) walk(child);
      }
    };
    walk(best.clone);
    if (parts.length < 1) return { ok: false, error: 'This page has no readable article text.' };
    return {
      ok: true,
      title,
      site,
      html: parts.join('\\n'),
      chars: parts.join(' ').length,
    };
  })()`;
}

module.exports = { readerScript };
