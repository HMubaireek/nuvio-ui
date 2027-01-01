'use strict';
const { mapLimit } = require('./http');

/** Everything in one TMDB account list, newest first. Never cached: it is personal and must be fresh. */
async function accountList(tmdb, session, accountId, kind, type) {
  const path = `/account/${accountId}/${kind}/${type === 'series' ? 'tv' : 'movies'}`;
  const page = (n) => tmdb.get(path, { session_id: session, sort_by: 'created_at.desc', page: n }, 0);
  const first = await page(1);
  const rest = await mapLimit(Array.from({ length: Math.max(0, first.total_pages - 1) }, (_, i) => i + 2), 8, page);
  return [first, ...rest].flatMap((p) => p.results)
    .map((r) => ({ tmdbId: r.id, type, rating: r.rating, score: r.vote_count >= 30 ? r.vote_average : 0 }));
}

/**
 * A bulk import gives every title the same moment, so titles also found in the IMDb export keep
 * their IMDb date. Anything else was added on TMDB after the import, and comes first.
 */
function withDates(live, exported, field) {
  const key = (e) => `${e.type}:${e.tmdbId}`;
  const known = new Map(exported.filter((e) => e.tmdbId).map((e) => [key(e), e]));
  const byId = new Map(exported.map((e) => [e.id, e]));
  return live.map((e) => {
    const old = known.get(key(e)) || byId.get(e.imdbId);
    return { ...e, id: old && old.id, [field]: old ? old[field] : '9999' };
  }).sort((a, b) => b[field].localeCompare(a[field]));
}

/** Live watchlist and ratings from TMDB. The IMDb export adds dates, and ratings the import missed. */
async function loadAccount(tmdb, session, exported) {
  const account = await tmdb.get('/account', { session_id: session }, 0);
  const all = async (kind) => (await Promise.all(['movie', 'series'].map((type) => accountList(tmdb, session, account.id, kind, type)))).flat();
  const identify = (entries) => mapLimit(entries, 20, async (e) => ({ ...e, tmdbId: await tmdb.fromImdb(e.id, e.type) }));
  const [watchlist, ratings, oldWatchlist, oldRatings] = await Promise.all([
    all('watchlist'), all('rated'), identify(exported.watchlist), identify(exported.ratings)]);
  // TMDB's lookup by IMDb id misses some titles, so ask the other way round for those still without a date.
  const matched = new Set(oldWatchlist.map((e) => `${e.type}:${e.tmdbId}`));
  await mapLimit(watchlist.filter((e) => !matched.has(`${e.type}:${e.tmdbId}`)), 20, async (e) => {
    const found = await tmdb.details(e.type, e.tmdbId);
    e.imdbId = found && found.imdbId;
  });
  const live = new Set(ratings.map((r) => `${r.type}:${r.tmdbId}`));
  console.log(`TMDB account: ${watchlist.length} on the watchlist, ${ratings.length} rated`);
  return {
    watchlist: withDates(watchlist, oldWatchlist, 'added'),
    ratings: [...withDates(ratings, oldRatings, 'date'), ...oldRatings.filter((r) => !live.has(`${r.type}:${r.tmdbId}`))],
  };
}

module.exports = { loadAccount, withDates };
