'use strict';
const { DAY, iso } = require('./tmdb');

const BLOCKED_GENRES = new Set(['Animation', 'Fantasy', 'Music']);
const BLOCKED_KEYWORDS = /\b(sports?|musical|football|soccer|boxing|baseball|basketball|wrestling)\b/;
// TMDB has one "Sci-Fi & Fantasy" genre for TV, so keywords decide which half a show belongs to.
const FANTASY_KEYWORDS = /\b(fantasy|magic|dragons?|witch(es)?|vampires?|sword and sorcery|fairy tale)\b/;
// TMDB release types: 4 digital, 5 physical, 6 TV.
const HOME_RELEASE = new Set([4, 5, 6]);

function fitsTaste(item, blockedLanguages) {
  if (item.genres.some((g) => BLOCKED_GENRES.has(g))) return false;
  if (item.keywords.some((k) => BLOCKED_KEYWORDS.test(k))) return false;
  if (item.genres.includes('Sci-Fi & Fantasy') && item.keywords.some((k) => FANTASY_KEYWORDS.test(k))) return false;
  return !blockedLanguages.includes(item.language);
}

/**
 * Nuvio's add-on API carries no stream quality, so "available in HD" is inferred: a home release
 * exists, or the film left cinemas long enough ago that one is certain. Series count once aired.
 */
function isAvailable(item, now) {
  const today = iso(now);
  if (!item.date || item.date > today) return false;
  if (item.type === 'series') return true;
  if (item.releases.some((r) => HOME_RELEASE.has(r.kind) && r.date <= today)) return true;
  return item.date <= iso(new Date(now - 180 * DAY));
}

/** First digital release in any region, or null. */
function digitalDate(item) {
  return item.releases.filter((r) => r.kind === 4).map((r) => r.date).sort()[0] || null;
}

/** Deterministic daily order: same all day, different tomorrow. */
function dailyShuffle(items, day, salt) {
  let seed = 2166136261;
  for (const c of `${day}:${salt}`) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619) >>> 0;
  const random = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/** Drops characters that Nuvio's fonts draw as an empty box; keeps the joiners and direction marks Arabic needs. */
const cleanText = (text) => text
  .replace(/\r\n?/g, '\n')
  .replace(/[\t\u2028\u2029]/g, ' ')
  .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b\ufeff\ufffc\ufffd]/g, '')
  .trim();

/**
 * Arabic title on its own line above the description. Nuvio takes the direction of the whole text from its first
 * letter, so English under an Arabic line needs marks on both sides to keep its punctuation in place.
 */
function describe(arabic, text) {
  if (!arabic || !text) return text || arabic || undefined;
  return `${arabic}\n${/[\u0600-\u06ff]/.test(text) ? text : `\u200e${text}\u200e`}`;
}

module.exports = { cleanText, describe, fitsTaste, isAvailable, digitalDate, dailyShuffle };
