'use strict';

// Built-in free assistant for Rover, Clippy, and Merlin.
// Works offline for browser help, math, unit conversion, date/time,
// active-tab info, and character chat. Online it adds free dictionary
// lookups and a web search (Simple English Wikipedia snippets plus
// DuckDuckGo and English Wikipedia summaries) to answer questions such as
// "what is the capital of France". No API key is needed.

const CHARACTER_VOICES = {
  Rover: {
    greeting: 'Woof! Hi there! Ask me about Portalicious, quick math, or any topic.',
    thanks: 'Happy to help! Let me know if you need anything else.',
    howAreYou: 'I am wagging my tail and ready to help! What can I do for you?',
    about: 'I am Rover, your built-in Portalicious browser guide. I work for free right inside the browser, with no API key needed.',
    fallback: (q) => `I searched the web but could not find a clear answer for "${q}". Try typing it in the "Type to search" box at the top right for full web results.`,
  },
  Clippy: {
    greeting: 'It looks like you are browsing the web! Ask me for browser tips, quick math, or a topic summary.',
    thanks: 'You are very welcome! It looks like you are all set.',
    howAreYou: 'It looks like you are checking on me! I am doing great and ready to help.',
    about: 'I am Clippy, your classic helper! I work for free inside Portalicious without any API key.',
    fallback: (q) => `It looks like you are asking about "${q}". I searched the web but did not find a clear answer. Try the "Type to search" box in the toolbar for full web results.`,
  },
  Merlin: {
    greeting: 'Greetings, traveller! Ask of me browser wisdom, quick sums, or lore from the web.',
    thanks: 'The pleasure is mine, seeker of knowledge.',
    howAreYou: 'I am well, traveller, and my scrolls are ready. What do you seek?',
    about: 'I am Merlin the wizard, bound to Portalicious to guide you freely without need of an API key.',
    fallback: (q) => `I searched the web for "${q}" but my tome holds no clear answer. Cast your query into the "Type to search" box in the toolbar for full web results.`,
  },
};

const JOKES = [
  'Why did the browser go to the beach? To surf the web!',
  'Why was the computer cold? It left its Windows open!',
  'What do you call a fake noodle? An impasta!',
  'Why did the math book look sad? It had too many problems.',
];

const HELP_TOPICS = [
  {
    match: /\b(theme|themes|dark|midnight|vista|win7|windows 7|aero|basic|skin|color|colour)\b/i,
    answer: 'Open Settings > Appearance > Browser theme to switch between Vista Sky, Windows 7 Aero, Windows 7 Basic, and Midnight (dark).',
  },
  {
    match: /\b(clippy|merlin|rover|character|mascot|wizard|paperclip)\b/i,
    answer: 'Open Settings > Rover > Assistant character to pick Rover, Clippy, Merlin, or Off.',
  },
  {
    match: /\b(free|api key|claude|openai|grok|key|paid|cost|price)\b/i,
    answer: 'Free mode is built in and needs no API key. You can switch between Free mode, Claude, OpenAI, or Grok anytime in Settings > Rover.',
  },
  {
    match: /\b(password|logon|login|lock|pin|sign in)\b/i,
    answer: 'Open Settings > General > Logon password to set, change, or remove your optional startup password.',
  },
  {
    match: /\b(bookmark|bookmarks|star|favorite|favourites)\b/i,
    answer: 'Click the star button left of the address bar to bookmark the current page. You can show or hide the bookmarks bar in Settings > Appearance.',
  },
  {
    match: /\b(extension|extensions|ublock|adblock|ad block|shield|ads|store)\b/i,
    answer: 'Click the puzzle icon in the toolbar or open Settings > Extensions to manage add-ons or browse the Chrome Web Store. uBlock Origin is already included.',
  },
  {
    match: /\b(download|downloads)\b/i,
    answer: 'Click the download arrow icon in the toolbar or press Ctrl+J to open Downloads.',
  },
  {
    match: /\b(lust|guard|adult|block|porn)\b/i,
    answer: 'Lust Guard is built in and automatically redirects adult websites to the local aero://lust-guard page.',
  },
  {
    match: /\b(tab|tabs|window)\b/i,
    answer: 'Press Ctrl+T for a new tab and Ctrl+W to close the current tab. You can also click the + button at the top of the tab bar.',
  },
  {
    match: /\b(address bar|url|link|navigate|go to a site)\b/i,
    answer: 'Press Ctrl+L to jump to the address bar. Type a web address and press Enter.',
  },
  {
    match: /\b(shortcut|shortcuts|hotkey|hotkeys|keyboard)\b/i,
    answer: 'Useful shortcuts: Ctrl+T for New Tab, Ctrl+W to close a tab, Ctrl+L for the address bar, Ctrl+J for Downloads, and Ctrl+Z to undo a deleted bookmark.',
  },
  {
    match: /\b(slow|lag|lite|performance|gpu|hardware|bubble|bubbles|sound|chime)\b/i,
    answer: 'Open Settings > Performance to switch Effects quality to Lite or toggle Hardware acceleration. Startup sounds and bubbles are in Settings > General and Appearance.',
  },
];

// ---- TEXT HELPERS ----

const CONTRACTIONS = [
  [/\bwhat's\b|\bwhats\b/g, 'what is'],
  [/\bhow's\b|\bhows\b/g, 'how is'],
  [/\bwho's\b|\bwhos\b/g, 'who is'],
  [/\bwhere's\b|\bwheres\b/g, 'where is'],
  [/\bwhen's\b|\bwhens\b/g, 'when is'],
  [/\bwhy's\b|\bwhys\b/g, 'why is'],
  [/\bthat's\b/g, 'that is'],
  [/\bit's\b/g, 'it is'],
  [/\bi'm\b/g, 'i am'],
  [/\bdon't\b/g, 'do not'],
  [/\bcan't\b/g, 'cannot'],
  [/\bdidn't\b/g, 'did not'],
  [/\bisn't\b/g, 'is not'],
  [/\bwon't\b/g, 'will not'],
];

function normalize(raw) {
  let text = String(raw || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2212/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  for (const [re, rep] of CONTRACTIONS) text = text.replace(re, rep);
  return text;
}

function formatNumber(n) {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(6)));
}

function formatUnit(n) {
  if (!Number.isFinite(n)) return '';
  if (Number.isInteger(n)) return String(n);
  const rounded = Math.round(n * 1e6) / 1e6;
  return String(rounded);
}

function shortenSentences(text, maxChars = 360) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const lastDot = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (lastDot > 80) return cut.slice(0, lastDot + 1);
  return cut.replace(/\s+\S*$/, '') + '...';
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (m, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n < 0x2500 ? String.fromCharCode(n) : ' ';
    })
    .replace(/&#(\d+);/g, (m, dec) => {
      const n = Number(dec);
      return Number.isFinite(n) && n > 0 && n < 0x2500 ? String.fromCharCode(n) : ' ';
    });
}

// ---- MATH ----

const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

function expandNumberWords(text) {
  const re = new RegExp('\\b(' + Object.keys(NUMBER_WORDS).join('|') + ')\\b', 'g');
  return text
    .replace(re, (w) => String(NUMBER_WORDS[w]))
    .replace(/\b(\d+)\s+hundred\b/g, (m, d) => String(Number(d) * 100))
    .replace(/\bhundred\b/g, '100');
}

function parseMath(expr) {
  const tokens = expr.match(/\d+(?:\.\d+)?|[+\-*/()%^]/g);
  if (!tokens) return null;

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpr() {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm() {
    let left = parsePower();
    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const op = consume();
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('division by zero');
        left /= right;
      } else {
        if (right === 0) throw new Error('division by zero');
        left %= right;
      }
    }
    return left;
  }

  function parsePower() {
    const base = parseUnary();
    if (peek() === '^') {
      consume();
      return Math.pow(base, parsePower());
    }
    return base;
  }

  function parseUnary() {
    if (peek() === '-') { consume(); return -parseUnary(); }
    if (peek() === '+') { consume(); return parseUnary(); }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (tok === '(') {
      consume();
      const val = parseExpr();
      if (consume() !== ')') throw new Error('mismatched parens');
      return val;
    }
    if (tok !== undefined && /^\d/.test(tok)) {
      consume();
      return Number(tok);
    }
    throw new Error('unexpected token');
  }

  const result = parseExpr();
  if (pos !== tokens.length || !Number.isFinite(result)) return null;
  return result;
}

function tryMath(rawInput) {
  const text = normalize(rawInput);
  if (!text) return null;

  const sqrtMatch = text.match(/^(?:what is\s+|calculate\s+|compute\s+)?(?:the\s+)?(?:square root|sqrt)\s+of\s+(-?\d+(?:\.\d+)?)\s*\??$/);
  if (sqrtMatch) {
    const n = Number(sqrtMatch[1]);
    if (n < 0) return 'A negative number has no real square root.';
    return `The square root of ${sqrtMatch[1]} is ${formatNumber(Math.sqrt(n))}.`;
  }

  const percentText = text.replace(/\bpercent\b/g, '%');
  const pctMatch = percentText.match(/^(?:(?:what is|calculate|compute|solve)\s+)?(-?\d+(?:\.\d+)?)\s*%\s+of\s+(-?\d+(?:\.\d+)?)\s*\??$/);
  if (pctMatch) {
    const value = (Number(pctMatch[1]) / 100) * Number(pctMatch[2]);
    if (Number.isFinite(value)) return `${pctMatch[1]}% of ${pctMatch[2]} is ${formatNumber(value)}.`;
  }

  const hasWordOperator = /\b(?:plus|minus|times|multiplied by|multiply by|divided by|divide by|to the power of|squared|cubed)\b/.test(text);
  let work = text;
  if (hasWordOperator) work = expandNumberWords(work);

  const expr = work
    .replace(/^(?:what is|what are|calculate|calc|compute|evaluate|solve|work out|how much is|how many is|equals?|=)\s+/, '')
    .replace(/\bplus\b/g, '+')
    .replace(/\bminus\b/g, '-')
    .replace(/\b(?:times|multiplied by|multiply by)\b/g, '*')
    .replace(/\b(?:divided by|divide by)\b/g, '/')
    .replace(/\b(?:to the power of|raised to)\b/g, '^')
    .replace(/\bsquared\b/g, '^2')
    .replace(/\bcubed\b/g, '^3')
    .replace(/(\d)\s*x\s*(\d)/g, '$1*$2')
    .replace(/\bx\b/g, '*')
    .replace(/[?=\s]+$/g, '')
    .replace(/\s+(?:please|pls)$/g, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .trim();

  if (!expr || !/\d/.test(expr)) return null;
  if (!/[+\-*/%^]/.test(expr)) return null;
  if (!/^[0-9+\-*/().%^ \t]+$/.test(expr)) return null;

  try {
    const result = parseMath(expr);
    if (result === null) return null;
    const shown = expr.replace(/\s+/g, ' ').replace(/\s+\^/g, '^').trim();
    return `${shown} = ${formatNumber(result)}.`;
  } catch (err) {
    if (/division by zero/i.test(err.message)) {
      return 'Division by zero is not defined. Check the numbers.';
    }
    return null;
  }
}

function looksLikeCalculation(raw) {
  const t = normalize(raw);
  if (!/\d/.test(t)) return false;
  const cleaned = t
    .replace(/^(?:what is|what are|calculate|calc|compute|evaluate|solve|work out|how much is|how many is|equals?|=)\s+/, '')
    .replace(/[?=\s]+$/g, '');
  if (!/^[0-9+\-*/().%^×÷x\s]+$/.test(cleaned)) return false;
  return /[+\-*/%^×÷x]/.test(cleaned);
}

// ---- UNIT CONVERSION ----

const TEMP_UNITS = {
  c: 'c', celsius: 'c', centigrade: 'c',
  f: 'f', fahrenheit: 'f',
  k: 'k', kelvin: 'k',
};

const FACTOR_UNITS = [
  {
    dim: 'length',
    units: {
      mm: 0.001, millimeter: 0.001, millimeters: 0.001, millimetre: 0.001, millimetres: 0.001,
      cm: 0.01, centimeter: 0.01, centimeters: 0.01, centimetre: 0.01, centimetres: 0.01,
      m: 1, meter: 1, meters: 1, metre: 1, metres: 1,
      km: 1000, kilometer: 1000, kilometers: 1000, kilometre: 1000, kilometres: 1000,
      in: 0.0254, inch: 0.0254, inches: 0.0254,
      ft: 0.3048, foot: 0.3048, feet: 0.3048,
      yd: 0.9144, yard: 0.9144, yards: 0.9144,
      mi: 1609.344, mile: 1609.344, miles: 1609.344,
    },
  },
  {
    dim: 'mass',
    units: {
      mg: 1e-6, milligram: 1e-6, milligrams: 1e-6,
      g: 0.001, gram: 0.001, grams: 0.001,
      kg: 1, kilogram: 1, kilograms: 1, kilo: 1, kilos: 1,
      lb: 0.45359237, lbs: 0.45359237, pound: 0.45359237, pounds: 0.45359237,
      oz: 0.028349523125, ounce: 0.028349523125, ounces: 0.028349523125,
      stone: 6.35029318, stones: 6.35029318,
    },
  },
  {
    dim: 'volume',
    units: {
      ml: 0.001, milliliter: 0.001, milliliters: 0.001, millilitre: 0.001, millilitres: 0.001,
      l: 1, liter: 1, liters: 1, litre: 1, litres: 1,
      cup: 0.2365882365, cups: 0.2365882365,
      pint: 0.473176473, pints: 0.473176473,
      quart: 0.946352946, quarts: 0.946352946,
      gallon: 3.785411784, gallons: 3.785411784,
    },
  },
  {
    dim: 'data',
    units: {
      byte: 1, bytes: 1,
      kb: 1024, kilobyte: 1024, kilobytes: 1024,
      mb: 1048576, megabyte: 1048576, megabytes: 1048576,
      gb: 1073741824, gigabyte: 1073741824, gigabytes: 1073741824,
      tb: 1099511627776, terabyte: 1099511627776, terabytes: 1099511627776,
    },
  },
];

function tryConvert(rawInput) {
  const text = normalize(rawInput)
    .replace(/^(?:convert|change)\s+/, '')
    .replace(/^what is\s+/, '')
    .replace(/\bdegrees?\b/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[?.\s]+$/g, '')
    .trim();

  const m = text.match(/^(-?\d+(?:\.\d+)?)\s*([a-z]+)\s+(?:to|in|into)\s+([a-z]+)$/);
  if (!m) return null;

  const amount = Number(m[1]);
  const from = m[2];
  const to = m[3];
  if (!Number.isFinite(amount)) return null;

  const fromTemp = TEMP_UNITS[from];
  const toTemp = TEMP_UNITS[to];
  if (fromTemp && toTemp) {
    let c;
    if (fromTemp === 'c') c = amount;
    else if (fromTemp === 'f') c = (amount - 32) * 5 / 9;
    else c = amount - 273.15;
    let out;
    if (toTemp === 'c') out = c;
    else if (toTemp === 'f') out = c * 9 / 5 + 32;
    else out = c + 273.15;
    return `${m[1]} ${from} = ${formatUnit(out)} ${to}.`;
  }

  for (const group of FACTOR_UNITS) {
    if (Object.prototype.hasOwnProperty.call(group.units, from) &&
        Object.prototype.hasOwnProperty.call(group.units, to)) {
      const out = amount * group.units[from] / group.units[to];
      return `${m[1]} ${from} = ${formatUnit(out)} ${to}.`;
    }
  }
  return null;
}

// ---- FREE ONLINE LOOKUPS ----

const WEB_USER_AGENT = 'Portalicious/3.7 (Desktop Browser)';

async function fetchJson(url, timeoutMs = 5500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': WEB_USER_AGENT },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function cleanLookupQuery(raw) {
  return normalize(raw)
    .replace(/^(?:can you\s+|please\s+|could you\s+|do you know\s+|i want to know\s+)/, '')
    .replace(/^(?:tell me about|tell me|explain|describe|define)\s+/, '')
    .replace(/^(?:who is|who was|who are|what is|what are|what was|what were|what does|where is|where are|where was|when is|when was|when did|why is|why are|why did|why does|how did|how does)\s+/, '')
    .replace(/[?!.]+$/g, '')
    .replace(/^(?:a|an|the)\s+/, '')
    .replace(/^(?:the\s+)?capital\s+of\s+/, 'capital of ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---- WEB SEARCH ANSWER PICKER ----

const QUESTION_STOPWORDS = new Set([
  'what', 'whats', 'when', 'where', 'who', 'whom', 'whose', 'which', 'why', 'how',
  'is', 'are', 'was', 'were', 'am', 'be', 'been', 'being', 'the', 'a', 'an', 'and', 'or',
  'of', 'in', 'on', 'at', 'to', 'for', 'from', 'by', 'with', 'about', 'into', 'over', 'after', 'before',
  'do', 'does', 'did', 'can', 'could', 'would', 'should', 'will', 'shall', 'may', 'might',
  'you', 'your', 'me', 'my', 'i', 'we', 'us', 'our', 'tell', 'say', 'know', 'please', 'kindly',
  'current', 'currently', 'today', 'now', 'name', 'called', 'many', 'much', 'some', 'any',
  'there', 'their', 'this', 'that', 'these', 'those', 'it', 'its', 'world', 'earth',
  'actually', 'exactly', 'really',
]);

const KEYWORD_SYNONYMS = {
  tallest: ['highest'], highest: ['tallest'],
  largest: ['biggest', 'greatest'], biggest: ['largest', 'greatest'],
  fastest: ['quickest'], quickest: ['fastest'],
  smallest: ['littlest'],
  wrote: ['written', 'author'], written: ['wrote', 'author'],
  invented: ['inventor'], discovered: ['discoverer'], founded: ['founder'],
  created: ['creator', 'made'], made: ['created'],
};

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function keywordsFor(rawQuery) {
  const words = normalize(rawQuery).replace(/[^a-z0-9\s'-]/g, ' ').split(/\s+/);
  const out = [];
  for (const w of words) {
    if (w.length < 2 || QUESTION_STOPWORDS.has(w)) continue;
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

function splitSentences(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) || [clean];
  return parts.map((s) => s.trim()).filter(Boolean);
}

function sentenceScore(sentence, keywords, phrase, wantsCurrent) {
  const low = sentence.toLowerCase();
  let hits = 0;
  for (const kw of keywords) {
    const forms = [kw, ...(KEYWORD_SYNONYMS[kw] || [])];
    if (forms.some((f) => new RegExp('\\b' + escapeRegExp(f) + '\\b', 'i').test(low))) hits += 1;
  }
  if (!hits) return -1;
  let score = hits * 1.5;
  const plain = low.replace(/["'\u201c\u201d\u2018\u2019]/g, '');
  const plainPhrase = phrase ? phrase.replace(/["'\u201c\u201d\u2018\u2019]/g, '') : '';
  const phraseAt = plainPhrase.length > 3 ? plain.indexOf(plainPhrase) : -1;
  if (phraseAt >= 0) {
    score += 2;
    // "...appointed by the President of France" is not an answer to "who is the president of France".
    const before = plain.slice(Math.max(0, phraseAt - 28), phraseAt);
    if (/\b(?:by|of|to|for|from|with)\s+(?:the\s+)?$/.test(before)) score -= 1.5;
  }
  if (/\b(is|are|was|were|has been|means|refers to|called)\b/.test(low)) score += 0.5;
  if (wantsCurrent && /\bcurrent(?:ly)?\b/.test(low)) score += 2;
  if (/[.!?]["')\]]?\s*$/.test(sentence)) score += 0.4;
  if (sentence.length < 18) score -= 1;
  // A "second largest" or "10th tallest" answer is not the top answer to "what is the largest".
  if (/\b(?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|one of the|\d+(?:st|nd|rd|th))[\s-]+(?:largest|biggest|tallest|highest|longest|smallest|fastest|oldest|youngest|deepest|hottest|coldest)\b/i.test(low)) score -= 2.5;
  if (/\b(?:after|behind)\s+[a-z]+/i.test(low)) score -= 0.6;
  // Sentences like "it is not the longest river" do not answer the question.
  if (/\b(?:not|never|isn't|wasn't|no longer)\b.{0,30}\b(?:largest|biggest|tallest|highest|longest|smallest|fastest|oldest|youngest|deepest|hottest|coldest)\b/i.test(low)) score -= 1.5;
  if (/^(this is a list|the following|this article is about|for other uses|may refer to|for the current .* see)\b/i.test(sentence)) score -= 2.5;
  return score;
}

function bestSentenceFromText(text, keywords, phrase, wantsCurrent) {
  let best = '';
  let bestScore = -Infinity;
  for (const sentence of splitSentences(text)) {
    const score = sentenceScore(sentence, keywords, phrase, wantsCurrent);
    if (score > bestScore) {
      bestScore = score;
      best = sentence;
    }
  }
  return bestScore >= 1.5 ? { text: best, score: bestScore } : null;
}

function titleBaseOf(title) {
  return String(title || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
}

function pickBestWebCandidate(candidates, keywords, phrase, wantsCurrent, titleSubject = '') {
  let best = null;
  for (const candidate of candidates) {
    if (!candidate || !candidate.text) continue;
    const found = bestSentenceFromText(candidate.text, keywords, phrase, wantsCurrent);
    if (!found) continue;
    let score = found.score;
    if (candidate.title && /\blist of\b/i.test(candidate.title)) score -= 0.4;
    if (candidate.source === 'ddg' && score < 2) score -= 0.5;
    const titleBase = titleBaseOf(candidate.title);
    const disambiguated = !!candidate.title && titleBase !== candidate.title;
    // Prefer the main article over spin-offs such as "Hamlet (1996 film)".
    if (disambiguated) score -= 0.8;
    if (titleBase) {
      const titleWords = titleBase.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
      const matchedKeywords = keywords.filter((k) => titleWords.includes(k));
      if (matchedKeywords.length) score += 0.5;
      // "Who is the president..." should prefer the President article, not "Prime Minister".
      if (titleSubject && matchedKeywords.length && !matchedKeywords.includes(titleSubject)) score -= 1.5;
    }
    if (!best || score > best.score) {
      best = {
        text: found.text,
        score,
        title: candidate.title || '',
        source: candidate.source || '',
        disambiguated,
      };
    }
  }
  return best;
}

function tidyWebAnswer(sentence, title) {
  let text = String(sentence || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  // Turn "Giant planets Jupiter – The largest planet..." into "Jupiter: The largest planet...".
  const dash = text.match(/^.{0,60}?\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]+)?)\s+[–—-]\s+(.{12,})$/);
  if (dash) text = dash[1] + ': ' + dash[2];
  if (title && /^(it|its|he|she|they|this|these|those|there|his|her|their)\b/i.test(text) &&
      !new RegExp('\\b' + escapeRegExp(title) + '\\b', 'i').test(text)) {
    text = title + ': ' + text;
  }
  if (!/[.!?]["')\]]?$/.test(text) &&
      !/\b(the|of|in|and|or|a|an|to|for|with|from|by|is|are|was|were)$/i.test(text)) {
    text += '.';
  }
  return shortenSentences(text, 360);
}

function extractDefineTarget(raw) {
  const t = normalize(raw).replace(/[?!.]+$/g, '').trim();
  let m = t.match(/^(?:define|definition of|meaning of)\s+(?:the word\s+|the\s+)?([a-z][a-z'-]*(?:\s+[a-z][a-z'-]*)?)$/);
  if (m) return m[1];
  m = t.match(/^what does\s+(?:the word\s+|the\s+)?([a-z][a-z'-]*)\s+mean$/);
  if (m) return m[1];
  m = t.match(/^what is the meaning of\s+(?:the word\s+|the\s+)?([a-z][a-z'-]*(?:\s+[a-z][a-z'-]*)?)$/);
  return m ? m[1] : null;
}

async function lookupDefinition(word) {
  const data = await fetchJson('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(word));
  if (!data) return null;
  const groups = Array.isArray(data.en) ? data.en : [];
  const lines = [];
  for (const group of groups) {
    for (const item of (group.definitions || [])) {
      const text = stripHtml(item.definition || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      lines.push(text);
      if (lines.length >= 2) break;
    }
    if (lines.length >= 2) break;
  }
  if (!lines.length) return null;
  return shortenSentences(`Definition of "${word}": ${lines.join(' ')}`, 340);
}

const WEB_CACHE = new Map();
const WEB_CACHE_TTL = 10 * 60 * 1000;

async function cachedFetchJson(fetcher, url) {
  // Cache only live responses; test fetchers stay pure.
  if (fetcher !== fetchJson) return fetcher(url);
  const hit = WEB_CACHE.get(url);
  if (hit && Date.now() - hit.t < WEB_CACHE_TTL) return hit.v;
  const value = await fetcher(url);
  if (value) {
    if (WEB_CACHE.size > 60) WEB_CACHE.delete(WEB_CACHE.keys().next().value);
    WEB_CACHE.set(url, { t: Date.now(), v: value });
  }
  return value;
}

async function lookupPublicKnowledge(rawQuery, fetcher = fetchJson) {
  const topic = cleanLookupQuery(rawQuery);
  if (!topic || topic.length < 2) return null;
  if (!/[a-z]{2,}/i.test(topic)) return null;

  const keywords = keywordsFor(rawQuery);
  if (!keywords.length) return null;
  const phrase = topic.toLowerCase();
  const text = normalize(rawQuery);
  const wantsCurrent = /\b(who|current|currently|now|today)\b/i.test(rawQuery);
  const titleSubject = /^(?:who is|who's|who was|who are|whos)\b/i.test(text) ? (keywords[0] || '') : '';

  // Phase 1: DuckDuckGo Instant Answer plus Simple English Wikipedia search
  // snippets. Most factual questions (like "capital of France") get a direct
  // sentence from these two requests alone.
  const [ddg, simpleSearch] = await Promise.all([
    cachedFetchJson(fetcher, 'https://api.duckduckgo.com/?q=' + encodeURIComponent(topic) + '&format=json&no_html=1&skip_disambig=1'),
    cachedFetchJson(fetcher, 'https://simple.wikipedia.org/w/api.php?action=query&list=search&srsearch=' +
      encodeURIComponent(topic) + '&srlimit=4&srprop=snippet&format=json&utf8=1'),
  ]);

  if (ddg) {
    if (ddg.Answer) return shortenSentences(stripHtml(ddg.Answer));
    if (ddg.Definition) return shortenSentences(stripHtml(ddg.Definition));
  }

  const candidates = [];
  if (ddg) {
    if (ddg.AbstractText) candidates.push({ text: stripHtml(ddg.AbstractText), title: '', source: 'ddg' });
    for (const item of (Array.isArray(ddg.RelatedTopics) ? ddg.RelatedTopics : [])) {
      if (item && typeof item.Text === 'string' && item.Text.length > 20) {
        candidates.push({ text: stripHtml(item.Text), title: '', source: 'ddg' });
      }
    }
  }

  const simpleHits = ((simpleSearch && simpleSearch.query && simpleSearch.query.search) || [])
    .filter((hit) => hit && hit.title);
  for (const hit of simpleHits) {
    const snippet = stripHtml(hit.snippet || '');
    if (snippet) candidates.push({ text: snippet, title: hit.title, source: 'simple' });
  }

  let best = pickBestWebCandidate(candidates, keywords, phrase, wantsCurrent, titleSubject);
  if (best && best.score >= 4 && !best.disambiguated) return tidyWebAnswer(best.text, best.title);

  // Phase 2: English Wikipedia search and article summaries for tougher questions.
  const wikiSearch = await cachedFetchJson(fetcher,
    'https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' +
    encodeURIComponent(topic) + '&srlimit=3&srprop=snippet&format=json&utf8=1');
  const wikiHits = ((wikiSearch && wikiSearch.query && wikiSearch.query.search) || [])
    .filter((hit) => hit && hit.title);
  for (const hit of wikiHits) {
    const snippet = stripHtml(hit.snippet || '');
    if (snippet) candidates.push({ text: snippet, title: hit.title, source: 'wiki' });
  }
  best = pickBestWebCandidate(candidates, keywords, phrase, wantsCurrent, titleSubject);
  if (best && best.score >= 4 && !best.disambiguated) return tidyWebAnswer(best.text, best.title);

  for (const hit of wikiHits.slice(0, 2)) {
    const summary = await cachedFetchJson(fetcher,
      'https://en.wikipedia.org/api/rest_v1/page/summary/' +
      encodeURIComponent(hit.title.replace(/ /g, '_')));
    if (summary && summary.extract && summary.type !== 'disambiguation') {
      candidates.push({ text: stripHtml(summary.extract), title: hit.title, source: 'wiki-summary' });
    }
  }
  for (const hit of simpleHits.slice(0, 1)) {
    const summary = await cachedFetchJson(fetcher,
      'https://simple.wikipedia.org/api/rest_v1/page/summary/' +
      encodeURIComponent(hit.title.replace(/ /g, '_')));
    if (summary && summary.extract && summary.type !== 'disambiguation') {
      candidates.push({ text: stripHtml(summary.extract), title: hit.title, source: 'simple-summary' });
    }
  }

  best = pickBestWebCandidate(candidates, keywords, phrase, wantsCurrent, titleSubject);
  if (best) return tidyWebAnswer(best.text, best.title);
  return null;
}

// ---- MAIN ENTRY ----

async function answerFree({ messages, character, activeTab } = {}) {
  const voice = CHARACTER_VOICES[character] || CHARACTER_VOICES.Rover;
  const lastUser = [...(Array.isArray(messages) ? messages : [])]
    .reverse()
    .find((m) => m && m.role === 'user' && m.content);
  const raw = String((lastUser && lastUser.content) || '').trim();
  if (!raw) return { ok: false, error: 'Type a question first.' };

  const text = normalize(raw);
  const compact = text.replace(/[!.?]+$/g, '').trim();

  if (/^(hi|hello|hey|hiya|yo|greetings|good\s+(?:morning|afternoon|evening))$/.test(compact)) {
    return { ok: true, text: voice.greeting };
  }
  if (/^(thanks|thank you|thank you so much|thx|ty|cheers)\b/.test(compact)) {
    return { ok: true, text: voice.thanks };
  }
  if (/\b(how are you|how are you doing|how is it going|how are things)\b/.test(text)) {
    return { ok: true, text: voice.howAreYou };
  }
  if (/\b(who are you|what are you|what can you do|what do you do|what is your name|your name)\b/.test(text)) {
    return { ok: true, text: voice.about };
  }
  if (/\b(who (?:made|created|built|developed) you|who is your (?:maker|creator|developer))\b/.test(text)) {
    return { ok: true, text: 'I am built right into Portalicious. No outside service is needed in Free mode.' };
  }
  if (/\b(tell me a joke|say something funny|make me laugh|a joke)\b/.test(text)) {
    return { ok: true, text: JOKES[Math.floor(Math.random() * JOKES.length)] };
  }
  if (/\b(flip a coin|coin flip|heads or tails)\b/.test(text)) {
    return { ok: true, text: Math.random() < 0.5 ? 'It came up Heads!' : 'It came up Tails!' };
  }
  if (/\b(?:roll|rolling)\b.*\b(?:die|dice)\b/.test(text)) {
    return { ok: true, text: `The die shows ${1 + Math.floor(Math.random() * 6)}.` };
  }
  if (/\b(what page|current page|current tab|this page|this site|where am i)\b/.test(text)) {
    if (activeTab && activeTab.url) {
      return {
        ok: true,
        text: `You are viewing "${activeTab.title || 'Untitled'}" (${activeTab.url}).`,
      };
    }
    return { ok: true, text: 'No webpage tab is open right now. Press Ctrl+T to open a new tab.' };
  }
  if (/\b(what time|current time|what date|today'?s date|what day|what year|what is the date)\b/.test(text)) {
    const now = new Date();
    return {
      ok: true,
      text: `It is ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} on ${now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}.`,
    };
  }
  if (/^(help|commands|what can you help with|list your commands)$/.test(compact)) {
    return {
      ok: true,
      text: 'I can help with Portalicious settings, shortcuts, themes, quick math, unit conversions, definitions, the current tab, and web searches for facts and topics. I use dictionary and Wikipedia web lookups for questions like "what is the capital of France". All of this is free with no API key.',
    };
  }

  const mathAnswer = tryMath(raw);
  if (mathAnswer) return { ok: true, text: mathAnswer };

  const conversion = tryConvert(raw);
  if (conversion) return { ok: true, text: conversion };

  if (looksLikeCalculation(raw)) {
    return { ok: true, text: 'I could not solve that one. Check the numbers and operators, for example: 2 + 2 or 20% of 50.' };
  }

  for (const topic of HELP_TOPICS) {
    if (topic.match.test(text)) {
      return { ok: true, text: topic.answer };
    }
  }

  const defineWord = extractDefineTarget(raw);
  if (defineWord) {
    const definition = await lookupDefinition(defineWord);
    if (definition) return { ok: true, text: definition };
  }

  const webSummary = await lookupPublicKnowledge(raw);
  if (webSummary) return { ok: true, text: webSummary };

  return { ok: true, text: voice.fallback(raw.slice(0, 80)) };
}

module.exports = {
  answerFree,
  // Small helpers exposed so the checks can test web answers without live network.
  _test: { lookupPublicKnowledge, bestSentenceFromText, keywordsFor, tidyWebAnswer, cleanLookupQuery },
};
