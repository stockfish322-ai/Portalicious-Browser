'use strict';

/**
 * Lust guard: a small list of adult sites plus a few name patterns. When a
 * page matches, the browser loads a local page about defeating lust instead.
 */

const SITES = [
  'pornhub.com',
  'xvideos.com',
  'xnxx.com',
  'xhamster.com',
  'xhamster.desi',
  'redtube.com',
  'youporn.com',
  'porn.com',
  'spankbang.com',
  'tube8.com',
  'beeg.com',
  'txxx.com',
  'hqporner.com',
  'eporner.com',
  'drtuber.com',
  'brazzers.com',
  'bangbros.com',
  'realitykings.com',
  'mofos.com',
  'chaturbate.com',
  'stripchat.com',
  'cam4.com',
  'bongacams.com',
  'livejasmin.com',
  'onlyfans.com',
  'fansly.com',
  'manyvids.com',
  'clips4sale.com',
  'literotica.com',
  'nhentai.net',
  'e-hentai.org',
  'rule34.xxx',
  'hanime.tv',
  'hentaihaven.xxx',
  'sex.com',
  'adultfriendfinder.com',
  'ashleymadison.com',
  'fetlife.com',
];

// Matched inside the hostname with dots and dashes removed, so "porn-hub-x"
// and "bestporn" are caught too.
const KEYWORDS = ['porn', 'xxx', 'hentai', 'xvideos', 'xnxx', 'xhamster', 'redtube', 'youporn', 'spankbang', 'chaturbate', 'onlyfans', 'brazzers', 'cum', 'nsfw'];

function isAdultHost(hostname) {
  if (!hostname) return false;
  const host = String(hostname).toLowerCase().replace(/^www\./, '');
  if (!host) return false;
  for (const site of SITES) {
    if (host === site || host.endsWith('.' + site)) return true;
  }
  const flat = host.replace(/[^a-z0-9]/g, '');
  return KEYWORDS.some((word) => flat.includes(word));
}

function isAdultUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return isAdultHost(parsed.hostname);
  } catch {
    return false;
  }
}

module.exports = { isAdultHost, isAdultUrl, SITES, KEYWORDS };
