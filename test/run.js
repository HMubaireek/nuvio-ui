'use strict';
// Offline checks: no API key, no network. Plain asserts, since node:test needs Node 16.17+.
const assert = require('assert');
const { parseCsv } = require('../src/csv');
const { fromCsv, pack, unpack } = require('../src/private-data');
const { normalize } = require('../src/tmdb');
const { cleanText, pages, fitsTaste, isAvailable, digitalDate, dailyShuffle } = require('../src/rules');
const { withDates } = require('../src/account');
const { buildRows } = require('../src/rows');
const art = require('../src/art');
const { loadImage, createCanvas } = require('@napi-rs/canvas');

const NOW = new Date('2027-01-01T12:00:00Z');
const tests = {
  'CSV handles quotes, commas, newlines and CRLF'() {
    assert.deepStrictEqual(parseCsv('\uFEFFA,B\r\n"x, ""y""","1\n2"\r\n'), [{ A: 'x, "y"', B: '1\n2' }]);
  },
  'text loses invisible characters but keeps Arabic joiners'() {
    assert.strictEqual(cleanText('\u2028One\r\ntwo\u200b'), 'One\ntwo');
    assert.strictEqual(cleanText('\u200fمی\u200cخواهم'), '\u200fمی\u200cخواهم');
  },
  'rows split into pages that end with an empty one'() {
    assert.deepStrictEqual(pages([1, 2, 3], 2), [{ skip: 0, items: [1, 2] }, { skip: 2, items: [3] }, { skip: 3, items: [] }]);
    assert.deepStrictEqual(pages([1, 2], 2), [{ skip: 0, items: [1, 2] }, { skip: 2, items: [] }]);
  },
  'private data drops episodes and survives packing'() {
    const data = fromCsv(
      'Const,Your Rating,Date Rated,Title Type\ntt1,8,2026-01-01,Movie\ntt2,7,2026-01-02,TV Episode\ntt3,9,2026-01-03,TV Mini Series\n',
      'Const,Created,Title Type\ntt4,2026-01-01,TV Movie\ntt5,2026-01-01,Video\ntt6,2026-01-01,Video Game\n');
    assert.deepStrictEqual(data.ratings.map((r) => [r.id, r.type]), [['tt1', 'movie'], ['tt3', 'series']]);
    assert.deepStrictEqual(data.watchlist.map((w) => [w.id, w.type]), [['tt4', 'movie'], ['tt5', 'movie']]);
    assert.deepStrictEqual(unpack(pack(data)), data);
  },
  'titles: English first, Arabic from translation or original'() {
    const t = (iso, title) => ({ iso_639_1: iso, data: { title } });
    const foreign = normalize('movie', { title: 'Heat', original_title: 'Heat', translations: { translations: [t('ar', 'حرارة')] } });
    assert.deepStrictEqual([foreign.title, foreign.arabic], ['Heat', 'حرارة']);
    const egyptian = normalize('movie', { title: 'السادة الأفاضل', original_title: 'السادة الأفاضل', translations: { translations: [t('en', 'The Gentlemen')] } });
    assert.deepStrictEqual([egyptian.title, egyptian.arabic], ['The Gentlemen', 'السادة الأفاضل']);
    const described = normalize('movie', { title: 'X', overview: 'English', translations: { translations: [{ iso_639_1: 'ar', data: { overview: '' } }, { iso_639_1: 'ar', data: { overview: 'وصف' } }] } });
    assert.strictEqual(described.overviewArabic, 'وصف');
    const latin = normalize('movie', { title: 'X', original_title: 'X', translations: { translations: [t('ar', 'X')] } });
    assert.strictEqual(latin.arabic, null);
  },
  'taste rules'() {
    const item = (o) => ({ genres: [], keywords: [], language: 'en', ...o });
    assert(fitsTaste(item({ genres: ['Thriller'] }), ['ta', 'ml']));
    assert(!fitsTaste(item({ genres: ['Animation'] }), []));
    assert(!fitsTaste(item({ keywords: ['sports drama'] }), []));
    assert(!fitsTaste(item({ language: 'ta' }), ['ta', 'ml']));
    assert(fitsTaste(item({ genres: ['Sci-Fi & Fantasy'], keywords: ['time travel'] }), []));
    assert(!fitsTaste(item({ genres: ['Sci-Fi & Fantasy'], keywords: ['dragon'] }), []));
  },
  'cinema-only films are not available'() {
    const film = (date, releases = []) => ({ type: 'movie', date, releases });
    assert(!isAvailable(film('2026-12-20', [{ kind: 3, date: '2026-12-20' }]), NOW));
    assert(isAvailable(film('2026-11-01', [{ kind: 4, date: '2026-12-20' }]), NOW));
    assert(!isAvailable(film('2026-11-01', [{ kind: 4, date: '2027-01-20' }]), NOW));
    assert(isAvailable(film('2015-01-01'), NOW));
    assert.strictEqual(digitalDate(film('x', [{ kind: 4, date: '2026-12-20' }, { kind: 4, date: '2026-12-01' }])), '2026-12-01');
  },
  'daily order is stable today and changes tomorrow'() {
    const items = Array.from({ length: 30 }, (_, i) => i);
    assert.deepStrictEqual(dailyShuffle(items, '2027-01-01', 'a'), dailyShuffle(items, '2027-01-01', 'a'));
    assert.notDeepStrictEqual(dailyShuffle(items, '2027-01-01', 'a'), dailyShuffle(items, '2027-01-02', 'a'));
    assert.deepStrictEqual([...dailyShuffle(items, 'x', 'a')].sort((a, b) => a - b), items);
  },
  'TMDB list keeps IMDb dates, and puts titles added later first'() {
    const live = [{ tmdbId: 9, type: 'movie' }, { tmdbId: 1, type: 'movie' }, { tmdbId: 2, type: 'movie' }, { tmdbId: 1, type: 'series' }];
    const old = [{ id: 'tt1', tmdbId: 1, type: 'movie', added: '2020-01-01' }, { id: 'tt2', tmdbId: 2, type: 'movie', added: '2024-01-01' }, { id: 'tt3', tmdbId: null, type: 'movie', added: '2025-01-01' }];
    assert.deepStrictEqual(withDates(live, old, 'added').map((e) => `${e.type}${e.tmdbId}`), ['movie9', 'series1', 'movie2', 'movie1']);
    const late = withDates([{ tmdbId: 9, type: 'movie' }, { tmdbId: 5, type: 'movie', imdbId: 'tt3' }], old, 'added');
    assert.deepStrictEqual(late.map((e) => e.added), ['9999', '2025-01-01']);
  },
  async 'rows: watched titles hidden, except in followed shows'() {
    const base = { releases: [], genres: ['Thriller'], keywords: [], language: 'en', overview: 'x', poster: '/p', backdrop: '/b', episodes: 6, seasons: 1, runtime: 90, date: '2015-01-01' };
    const ids = { tt10: 10, tt11: 11, tt12: 12, tt20: 20 };
    const items = {
      10: { ...base, type: 'movie', imdbId: 'tt10', title: 'Seen' },
      11: { ...base, type: 'movie', imdbId: 'tt11', title: 'Wanted' },
      12: { ...base, type: 'movie', imdbId: 'tt12', title: 'Just out', date: '2026-10-01', releases: [{ kind: 4, date: '2026-12-15' }] },
      20: { ...base, type: 'series', imdbId: 'tt20', title: 'Followed',
        lastEpisode: { air_date: '2026-12-28', season_number: 2, episode_number: 3 },
        nextEpisode: { air_date: '2027-02-01', season_number: 3, episode_number: 1 } },
    };
    const tmdb = {
      fromImdb: async (id) => ids[id] || null, search: async () => null, get: async () => ({ results: [] }),
      details: async (type, id) => (items[id] && items[id].type === type ? items[id] : null),
      discover: async (kind) => (kind === 'movie' ? [10, 11, 12] : [20]),
    };
    const warn = console.warn;
    console.warn = () => {};
    const rows = await buildRows({
      tmdb, now: NOW, config: require('../config.json'),
      imdb: new Map(Object.keys(ids).map((id) => [id, [id === 'tt11' ? 9 : 8.5, 9000]])),
      priv: {
        ratings: [{ id: 'tt10', type: 'movie', rating: 8, date: '2026-01-01' }, { id: 'tt20', type: 'series', rating: 9, date: '2026-01-01' }],
        watchlist: [{ id: 'tt11', type: 'movie', added: '2026-01-01' }, { id: 'tt12', type: 'movie', added: '2026-02-01' }],
      },
    }).finally(() => { console.warn = warn; });
    const titles = Object.fromEntries(rows.map((r) => [r.id, r.items.map((i) => i.title)]));
    assert.deepStrictEqual(titles.watchlist, ['Just out', 'Wanted']); // by date added
    assert.deepStrictEqual(titles['watchlist-top'], ['Wanted', 'Just out']); // by rating
    assert.deepStrictEqual(titles['new-digital'], ['Just out']);
    assert.deepStrictEqual(titles['new-episodes'], ['Followed']);
    assert.deepStrictEqual(titles.returning, ['Followed']);
    assert.strictEqual(rows.find((r) => r.id === 'returning').items[0].badge, 'الموسم ٣، ١ فبراير');
    for (const row of rows) if (!['new-episodes', 'returning'].includes(row.id)) assert(!row.items.some((i) => i.title === 'Seen' || i.title === 'Followed'), row.id);
  },
  async 'title art keeps clear of every edge'() {
    for (const [title, arabic] of [['Gypsy', 'ي ي ي'], ['Once Upon a Time in the Middle East and Somewhere Far Away', 'حدث ذات مرة في الشرق الأوسط ومكان بعيد جدا جدا عن هنا'], ['No Arabic', null]]) {
      const img = await loadImage(await art.logo({ title, arabic }));
      const ctx = createCanvas(img.width, img.height).getContext('2d');
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, img.width, img.height);
      let ink = 0;
      for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
        if (data[(y * img.width + x) * 4 + 3] < 200) continue;
        ink++;
        assert(x > 0 && x < img.width - 1 && y > 0 && y < img.height - 1, `"${title}" touches the edge at ${x},${y}`);
      }
      assert(ink > 500);
    }
  },
};

(async () => {
  let failed = 0;
  await Promise.all(Object.entries(tests).map(async ([name, fn]) => {
    try { await fn(); console.log(`ok   ${name}`); } catch (error) { failed++; console.error(`FAIL ${name}\n     ${error.stack}`); }
  }));
  process.exitCode = failed ? 1 : 0;
})();
