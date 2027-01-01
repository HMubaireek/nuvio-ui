'use strict';
const fs = require('fs');
const path = require('path');
const { mapLimit } = require('./http');
const { DAY, iso } = require('./tmdb');
const { fitsTaste, isAvailable, digitalDate, dailyShuffle } = require('./rules');

const list = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'lists', `${name}.json`), 'utf8'));
const shortDate = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const number = (n) => n.toLocaleString('ar-EG');
const TONIGHT = 'اختيار الليلة';
const unique = (items) => [...new Map(items.map((i) => [i.imdbId, i])).values()];

/** Builds every row. Returns [{ id, type, name, items }] in home-screen order. */
async function buildRows({ tmdb, imdb, priv, config, now }) {
  const today = iso(now);
  const dayOffset = (days) => iso(new Date(now.getTime() + days * DAY));
  // lists/hidden.json removes a title everywhere, as if already watched.
  const hidden = new Set(list('hidden').map((h) => h.id));
  // Entries carry an IMDb id, a TMDB id, or both, depending on where they came from.
  const keys = (e) => [e.id || e.imdbId, e.tmdbId && `${e.type}:${e.tmdbId}`].filter(Boolean);
  const seenKeys = new Set([...priv.ratings.flatMap(keys), ...hidden]);
  const seen = { has: (e) => keys(e).some((k) => seenKeys.has(k)) };
  const size = config.rowSize;
  const rating = (i) => i.imdb[0];
  const votes = (i) => i.imdb[1];
  const byRating = (a, b) => rating(b) - rating(a) || votes(b) - votes(a);

  const load = async (type, ids) => (await mapLimit([...new Set(ids)].filter(Boolean), 20, (id) => tmdb.details(type, id)))
    .filter((i) => i && i.imdbId && !hidden.has(i.imdbId) && i.title && (i.backdrop || i.poster))
    .map((i) => ({ ...i, imdb: imdb.get(i.imdbId) || [0, 0] }));
  const fresh = (i) => !seen.has(i) && fitsTaste(i, config.blockedLanguages);
  const ready = (i) => fresh(i) && isAvailable(i, now);
  const rated = (min, minVotes = config.minVotes) => (i) => rating(i) >= min && votes(i) >= minVotes;
  const pool = async (type, params, pages) => load(type, await tmdb.discover(type === 'series' ? 'tv' : 'movie', params, pages));
  const daily = (items, salt) => dailyShuffle(items, today, salt).slice(0, size);

  /**
   * A hand-picked list, then films like it: those TMDB recommends for two or more of its titles,
   * and those with the given TMDB themes. The additions follow the general rules; the list does not.
   */
  const curated = async (name, { keywords, genres, similar: useSimilar = true, series = false }) => {
    const entries = list(name);
    const ids = await mapLimit(entries, 10, (e) => tmdb.search(e.type || 'movie', e.title, e.year));
    entries.forEach((e, i) => { if (!ids[i]) console.warn(`  ! ${name}: no match for "${e.title}" (${e.year})`); });
    const of = (type) => load(type, ids.filter((_, i) => (entries[i].type || 'movie') === type));
    const items = [...await of('movie'), ...await of('series')];
    const counts = new Map();
    if (useSimilar) {
      const found = await mapLimit(ids.filter((id, i) => id && (entries[i].type || 'movie') === 'movie'), 10,
        (id) => tmdb.get(`/movie/${id}/recommendations`, { language: 'en-US' }));
      for (const r of found.flatMap((f) => (f && f.results) || [])) counts.set(r.id, (counts.get(r.id) || 0) + 1);
    }
    const themed = (type) => pool(type, { with_keywords: keywords, 'vote_count.gte': 150, 'vote_average.gte': 6.5, sort_by: 'vote_count.desc' }, 15);
    const additions = [
      ...await load('movie', [...counts].filter(([, n]) => n >= 2).map(([id]) => id)),
      ...await themed('movie'), ...(series ? await themed('series') : []),
    ].filter(ready).filter(rated(7, 10000)).filter((i) => i.genres.some((g) => genres.includes(g)) && !i.genres.includes('Documentary'));
    const picked = unique(items).filter((i) => !seen.has(i) && isAvailable(i, now));
    return unique([...daily(picked, name), ...daily(additions, `${name}-more`)]).slice(0, size);
  };

  // --- From the IMDb exports -------------------------------------------------------------------
  const resolve = async (entries) => {
    const ids = await mapLimit(entries, 20, (e) => e.tmdbId || tmdb.fromImdb(e.id, e.type));
    const of = (type) => load(type, ids.filter((_, i) => entries[i].type === type));
    return [...await of('movie'), ...await of('series')];
  };
  // Pre-sorted by the best rating at hand, so only strong candidates need a lookup.
  const unwatched = priv.watchlist.filter((w) => !seen.has(w));
  const score = (w) => (imdb.get(w.id) || [w.score || 0])[0];
  const watchlistByRating = unwatched.slice().sort((a, b) => score(b) - score(a));
  const wanted = (await resolve(watchlistByRating.slice(0, size * 3))).filter(ready).sort(byRating);
  const newest = unwatched.slice().sort((a, b) => b.added.localeCompare(a.added));
  const order = new Map(newest.flatMap((w, i) => keys(w).map((k) => [k, i])));
  const position = (i) => Math.min(...keys(i).map((k) => (order.has(k) ? order.get(k) : Infinity)));
  const recentlyAdded = (await resolve(newest.slice(0, size * 3))).filter(ready)
    .sort((a, b) => position(a) - position(b)).slice(0, size);

  // --- Followed shows: rated 7+ or on the watchlist, plus lists/following.json ------------------
  const followedIds = [
    ...priv.ratings.filter((r) => r.type === 'series' && r.rating >= config.followMinRating),
    ...priv.watchlist.filter((w) => w.type === 'series'),
  ];
  const extra = list('following');
  const extraIds = await mapLimit(extra, 10, (e) => tmdb.search('series', e.title, e.year));
  const followed = unique([...await resolve(followedIds), ...await load('series', extraIds)]);
  const newEpisodes = followed
    .filter((i) => i.lastEpisode && i.lastEpisode.air_date >= dayOffset(-config.newEpisodeDays) && i.lastEpisode.air_date <= today)
    .sort((a, b) => b.lastEpisode.air_date.localeCompare(a.lastEpisode.air_date))
    .map((i) => ({ ...i, badge: `الموسم ${number(i.lastEpisode.season_number)} الحلقة ${number(i.lastEpisode.episode_number)}، ${shortDate(i.lastEpisode.air_date)}` }))
    .slice(0, size);
  const returning = followed
    .filter((i) => i.nextEpisode && i.nextEpisode.episode_number === 1 && i.nextEpisode.season_number > 1 && i.nextEpisode.air_date > today)
    .sort((a, b) => a.nextEpisode.air_date.localeCompare(b.nextEpisode.air_date))
    .map((i) => ({ ...i, badge: `الموسم ${number(i.nextEpisode.season_number)}، ${shortDate(i.nextEpisode.air_date)}` }))
    .slice(0, size);

  // --- Digital releases -------------------------------------------------------------------------
  const digital = async (from, to) => {
    const pools = await Promise.all(config.digitalRegions.map((region) => tmdb.discover('movie', {
      region, with_release_type: 4, 'release_date.gte': from, 'release_date.lte': to, sort_by: 'popularity.desc',
    }, 10)));
    return (await load('movie', pools.flat()))
      .map((i) => ({ ...i, digital: digitalDate(i) }))
      .filter((i) => i.digital && i.digital >= from && i.digital <= to && fresh(i));
  };
  const newDigital = (await digital(dayOffset(-config.digitalWindowDays), today))
    .filter(rated(6.5)).sort((a, b) => b.digital.localeCompare(a.digital)).slice(0, size);
  const comingDigital = (await digital(dayOffset(1), dayOffset(config.digitalWindowDays)))
    .filter((i) => votes(i) < 200 || rating(i) >= 6) // early ratings count only once there are enough
    .sort((a, b) => b.popularity - a.popularity).slice(0, size)
    // The most awaited ones fill the first page; each part runs in date order.
    .map((i, n) => ({ ...i, later: n >= config.pageSize }))
    .sort((a, b) => a.later - b.later || a.digital.localeCompare(b.digital))
    .map((i) => ({ ...i, badge: `متاح ${shortDate(i.digital)}` }));

  // --- Discovery rows ---------------------------------------------------------------------------
  const taste = (i) => i.genres.some((g) => config.tasteGenres.includes(g));
  const shortSeries = daily((await pool('series', { with_type: 2, with_genres: '9648|80|18', 'vote_count.gte': 60, sort_by: 'vote_average.desc' }, 20))
    .filter((i) => i.episodes >= 4 && i.episodes <= 8 && i.seasons === 1 && !i.genres.includes('Documentary')).filter(ready).filter(rated(7.5)), 'short');
  const hindi = (await pool('movie', { with_original_language: 'hi', with_genres: 53, 'vote_count.gte': 10, sort_by: 'vote_average.desc' }, 15))
    .filter(ready).filter(rated(7)).sort(byRating).slice(0, size);
  const under100 = daily((await pool('movie', { 'with_runtime.gte': 60, 'with_runtime.lte': 99, 'vote_count.gte': 1200, 'vote_average.gte': 6.6, without_genres: '16,14,10402', sort_by: 'vote_average.desc' }, 15))
    .filter((i) => i.runtime && i.runtime < 100).filter(ready).filter(rated(7)), 'under100');
  const gems = daily((await pool('movie', { 'vote_count.gte': 80, 'vote_count.lte': 900, 'vote_average.gte': 6.9, with_genres: '53|9648|80', without_genres: '16,14,10402,99', 'primary_release_date.gte': '1995-01-01', sort_by: 'vote_average.desc' }, 20))
    .filter(ready).filter(taste).filter(rated(7)).filter((i) => votes(i) < 50000), 'gems');
  const egyptian = async (type) => pool(type, { with_origin_country: 'EG', with_genres: 35, sort_by: 'popularity.desc' }, 15);
  const egyptianComedy = daily([...await egyptian('movie'), ...await egyptian('series')]
    .filter((i) => i.overview && !i.genres.some((g) => /Talk|Reality|Documentary/.test(g))).filter(ready).filter(rated(7, 200)), 'egyptian');

  // --- Because you liked: most recent film rated high enough, then the ones before it -----------
  const liked = priv.ratings.filter((r) => r.type === 'movie' && r.rating >= config.likedMinRating)
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  let similar = [];
  for (const source of liked) {
    const id = source.tmdbId || await tmdb.fromImdb(source.id, 'movie');
    const found = id ? await tmdb.get(`/movie/${id}/recommendations`, { language: 'en-US' }) : null;
    similar = unique([...similar, ...(await load('movie', ((found && found.results) || []).map((r) => r.id))).filter(ready).filter(rated(6.5))]);
    if (similar.length >= size) break;
  }

  const hooks = await curated('hooks', {
    keywords: '4776|1562|18233|162914|10718|1930', // race against time, hostage, one night, fugitive, kidnapping
    genres: ['Thriller', 'Action', 'Crime', 'Mystery'],
  });
  const masterminds = await curated('masterminds', {
    similar: false,
    series: true,
    keywords: '10051|18023|15076|226499|10453|15363|2492', // heist, mastermind, cat and mouse, manhunt, con artist, bank robbery
    genres: ['Thriller', 'Crime', 'Mystery', 'Action', 'Action & Adventure'],
  });
  const trueStories = await curated('true-stories', {
    similar: false,
    series: true,
    keywords: '9672|33722', // based on a true story, true crime
    genres: ['Thriller', 'Crime', 'Mystery', 'Action', 'War', 'Action & Adventure', 'War & Politics'],
  });
  const twists = await curated('twists', {
    keywords: '12565|12570', // psychological thriller, whodunit
    genres: ['Mystery'],
  });

  // One pick first, then alternatives: pressing right on the remote is "show me another".
  const movies = unique([...wanted, ...hooks, ...masterminds, ...trueStories, ...twists, ...hindi, ...gems]).filter((i) => i.type === 'movie' && rating(i) >= 7);
  const tonight = dailyShuffle(movies, today, 'tonight').slice(0, size).map((i, n) => (n === 0 ? { ...i, badge: TONIGHT } : i));

  return [
    { id: 'tonight', type: 'movie', name: TONIGHT, items: tonight },
    { id: 'new-digital', type: 'movie', name: 'جديد المشاهدة المنزلية', items: newDigital },
    { id: 'watchlist', type: 'movie', name: 'قائمة المشاهدة', items: recentlyAdded },
    { id: 'new-episodes', type: 'series', name: 'حلقات جديدة', items: newEpisodes },
    { id: 'returning', type: 'series', name: 'مواسم جديدة قريبًا', items: returning },
    { id: 'short-series', type: 'series', name: 'مسلسلات قصيرة', items: shortSeries },
    { id: 'hooks', type: 'movie', name: 'تشدّك من أول ١٠ دقائق', items: hooks },
    { id: 'masterminds', type: 'movie', name: 'عقول مدبّرة ومطاردات', items: masterminds },
    { id: 'true-stories', type: 'movie', name: 'قصص حقيقية مشوّقة', items: trueStories },
    { id: 'hindi', type: 'movie', name: 'إثارة هندية', items: hindi },
    { id: 'twists', type: 'movie', name: 'نهايات غير متوقعة', items: twists },
    { id: 'because', type: 'movie', name: 'لأنك أحببت…', items: similar.slice(0, size) },
    { id: 'under-100', type: 'movie', name: 'أقل من ١٠٠ دقيقة', items: under100 },
    { id: 'hidden-gems', type: 'movie', name: 'جواهر مخفية', items: gems },
    { id: 'coming-digital', type: 'movie', name: 'قريبًا للمشاهدة المنزلية', items: comingDigital },
    { id: 'egyptian-comedy', type: 'movie', name: 'كوميديا مصرية', items: egyptianComedy },
    { id: 'watchlist-top', type: 'movie', name: 'الأعلى تقييمًا في قائمتي', items: wanted.slice(0, size) },
  ];
}

module.exports = { buildRows };
