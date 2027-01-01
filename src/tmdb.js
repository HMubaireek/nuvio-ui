'use strict';
const { getCached } = require('./http');

const HAS_ARABIC = /[\u0600-\u06FF]/;
const DAY = 86400e3;
// "Name (1951)" and "Name (film)" are disambiguation, not part of the name.
const cleanArabic = (text) => text.replace(/\s*\([^)]*\)\s*$/, '').trim();
const iso = (date) => date.toISOString().slice(0, 10);

class Tmdb {
  constructor(key) {
    if (!key) throw new Error('TMDB_API_KEY is not set (see README: Setup).');
    this.key = key.trim();
    this.memo = new Map();
  }

  async get(path, params = {}, maxAgeHours = 20) {
    const query = new URLSearchParams({ ...params, api_key: this.key });
    const body = await getCached(`https://api.themoviedb.org/3${path}?${query}`, { maxAgeHours, label: `TMDB ${path}` });
    return body && JSON.parse(body.toString('utf8'));
  }

  async discover(kind, params, pages) {
    const all = await Promise.all(Array.from({ length: pages }, (_, i) =>
      this.get(`/discover/${kind}`, { language: 'en-US', include_adult: 'false', ...params, page: i + 1 })));
    return all.flatMap((r) => (r && r.results) || []).map((r) => r.id);
  }

  async fromImdb(id, type) {
    const found = await this.get(`/find/${id}`, { external_source: 'imdb_id' }, 24 * 30);
    const hit = found && found[type === 'series' ? 'tv_results' : 'movie_results'][0];
    return hit ? hit.id : null;
  }

  async search(type, title, year) {
    const kind = type === 'series' ? 'tv' : 'movie';
    const yearKey = type === 'series' ? 'first_air_date_year' : 'year';
    const found = await this.get(`/search/${kind}`, { query: title, [yearKey]: year }, 24 * 30);
    // Exact title only: the top result for "The Call" (2020) is "The Call of the Wild".
    const plain = (text) => (text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const hit = ((found && found.results) || []).find((r) => [r.title, r.name, r.original_title, r.original_name].some((t) => plain(t) === plain(title)));
    return hit ? hit.id : null;
  }

  details(type, id) {
    const key = `${type}:${id}`;
    if (!this.memo.has(key)) {
      const kind = type === 'series' ? 'tv' : 'movie';
      const extra = type === 'series' ? 'content_ratings' : 'release_dates';
      this.memo.set(key, this.get(`/${kind}/${id}`, {
        language: 'en-US', append_to_response: `external_ids,translations,keywords,${extra}`,
      }).then((d) => d && normalize(type, d)));
    }
    return this.memo.get(key);
  }
}

function normalize(type, d) {
  const translations = (d.translations && d.translations.translations) || [];
  const pick = (lang) => translations.filter((t) => t.iso_639_1 === lang).map((t) => t.data.title || t.data.name).filter(Boolean);
  const original = d.original_title || d.original_name || '';
  const shown = d.title || d.name || '';
  const english = HAS_ARABIC.test(shown) ? pick('en')[0] || shown : shown;
  const arabic = pick('ar').find((t) => HAS_ARABIC.test(t)) || (HAS_ARABIC.test(original) ? original : null);
  const keywords = ((d.keywords && (d.keywords.keywords || d.keywords.results)) || []).map((k) => k.name.toLowerCase());
  return {
    type,
    tmdbId: d.id,
    imdbId: (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || null,
    title: english,
    arabic: arabic && cleanArabic(arabic),
    language: d.original_language,
    countries: d.origin_country || [],
    genres: (d.genres || []).map((g) => g.name),
    keywords,
    overview: d.overview || '',
    overviewArabic: translations.filter((t) => t.iso_639_1 === 'ar').map((t) => t.data.overview).find((t) => HAS_ARABIC.test(t || '')) || null,
    date: d.release_date || d.first_air_date || '',
    runtime: d.runtime || (d.episode_run_time && d.episode_run_time[0]) || (d.last_episode_to_air && d.last_episode_to_air.runtime) || null,
    poster: d.poster_path,
    backdrop: d.backdrop_path,
    popularity: d.popularity || 0,
    episodes: d.number_of_episodes || 0,
    seasons: d.number_of_seasons || 0,
    lastEpisode: d.last_episode_to_air || null,
    nextEpisode: d.next_episode_to_air || null,
    releases: ((d.release_dates && d.release_dates.results) || [])
      .flatMap((c) => c.release_dates.map((r) => ({ region: c.iso_3166_1, kind: r.type, date: r.release_date.slice(0, 10) }))),
  };
}

module.exports = { Tmdb, normalize, cleanArabic, HAS_ARABIC, DAY, iso };
