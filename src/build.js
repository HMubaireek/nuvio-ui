'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Tmdb } = require('./tmdb');
const { loadImdbRatings } = require('./imdb');
const { loadPrivate } = require('./private-data');
const { loadAccount } = require('./account');
const { buildRows } = require('./rows');
const { getCached, pruneCache, mapLimit } = require('./http');
const { arabicLabels } = require('./wikidata');
const { cleanText, pages } = require('./rules');
const art = require('./art');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const IMAGE = 'https://image.tmdb.org/t/p';
const ART_VERSION = 3; // bump when the artwork design changes, so Nuvio drops its cached images

function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const write = (file, data) => {
  const target = path.join(DIST, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.isBuffer(data) ? data : JSON.stringify(data, (key, value) => (typeof value === 'string' ? cleanText(value) : value)));
};
const hash = (value) => crypto.createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 10);

/** What Nuvio receives for one title. */
function toMeta(item, urls) {
  const meta = {
    id: item.imdbId,
    imdb_id: item.imdbId,
    type: item.type,
    name: item.title,
    poster: item.poster ? `${IMAGE}/w500${item.poster}` : undefined,
    posterShape: 'poster',
    landscapePoster: urls.card,
    background: item.backdrop ? `${IMAGE}/w1280${item.backdrop}` : undefined,
    logo: urls.logo,
    description: item.overviewArabic || item.overview || undefined,
    releaseInfo: item.date.slice(0, 4) || undefined,
    released: item.date ? `${item.date}T00:00:00.000Z` : undefined,
    runtime: item.runtime ? `${item.runtime} min` : undefined,
    genres: item.genres,
    links: [{ name: item.imdb[0] ? item.imdb[0].toFixed(1) : 'IMDb', category: 'imdb', url: `https://www.imdb.com/title/${item.imdbId}/` }],
  };
  if (item.imdb[0]) meta.imdbRating = item.imdb[0].toFixed(1);
  return meta;
}

/** Details page: Cinemeta's cast and episode list, with our title, art and rating on top. */
async function detailsMeta(item, meta) {
  const body = await getCached(`https://v3-cinemeta.strem.io/meta/${item.type}/${item.imdbId}.json`, { maxAgeHours: 20, label: 'Cinemeta' }).catch(() => null);
  let base = null;
  try { base = body && JSON.parse(body.toString('utf8')).meta; } catch { /* not JSON */ }
  // A series without episodes cannot be played, so leave it to the user's other add-ons.
  if (item.type === 'series' && !(base && base.videos && base.videos.length)) return null;
  return { ...base, ...JSON.parse(JSON.stringify(meta)), description: meta.description || (base && base.description) };
}

async function main() {
  loadEnv();
  const baseUrl = (process.env.BASE_URL || 'http://localhost:7000').replace(/\/$/, '');
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
  const arabicTitles = JSON.parse(fs.readFileSync(path.join(ROOT, 'lists', 'arabic-titles.json'), 'utf8'));
  const now = new Date();
  const tmdb = new Tmdb(process.env.TMDB_API_KEY);
  pruneCache();
  const exported = loadPrivate();
  const session = (process.env.TMDB_SESSION_ID || '').trim();
  const priv = session ? await loadAccount(tmdb, session, exported) : exported;
  if (!priv.watchlist.length || !priv.ratings.length) throw new Error('The watchlist or ratings came back empty; keeping the published version.');
  const imdb = await loadImdbRatings();
  const rows = (await buildRows({ tmdb, imdb, priv, config, now })).filter((row) => {
    console.log(`${String(row.items.length).padStart(3)}  ${row.name}`);
    return row.items.length > 0;
  });
  if (rows.length < 10) throw new Error(`Only ${rows.length} rows have titles; keeping the published version.`);

  fs.rmSync(DIST, { recursive: true, force: true });
  const missing = new Map();
  const logos = new Map();
  const details = new Map();
  const jobs = rows.flatMap((row) => row.items.map((item) => ({ row, item })));
  const labels = await arabicLabels(new Set(jobs.filter(({ item }) => !item.arabic).map(({ item }) => item.imdbId)));
  const metas = await mapLimit(jobs, 12, async ({ item }) => {
    const arabic = arabicTitles[item.imdbId] || item.arabic || labels[item.imdbId];
    if (!arabic) missing.set(item.imdbId, item.title);
    const text = { title: item.title, arabic, badge: item.badge };
    const source = item.backdrop ? `${IMAGE}/w780${item.backdrop}` : `${IMAGE}/w780${item.poster}`;
    const cardFile = `art/${item.imdbId}-${hash([ART_VERSION, text, source])}.jpg`;
    const logoFile = `art/${item.imdbId}-${hash([ART_VERSION, item.title, arabic])}.png`;
    if (!fs.existsSync(path.join(DIST, cardFile))) {
      const image = await getCached(source, { maxAgeHours: 24 * 60, label: 'TMDB image' }).catch(() => null);
      write(cardFile, await art.card({ ...text, image }));
    }
    if (!logos.has(logoFile)) { logos.set(logoFile, true); write(logoFile, await art.logo(text)); }
    const meta = toMeta(item, { card: `${baseUrl}/${cardFile}`, logo: `${baseUrl}/${logoFile}` });
    if (!details.has(item.imdbId)) details.set(item.imdbId, detailsMeta(item, meta));
    const full = await details.get(item.imdbId);
    if (full) write(`meta/${item.type}/${item.imdbId}.json`, { meta: full });
    return meta;
  });

  let next = 0;
  for (const row of rows) {
    for (const { skip, items } of pages(row.items.map(() => metas[next++]), config.pageSize)) {
      write(`catalog/${row.type}/${row.id}${skip ? `/skip=${skip}` : ''}.json`, { metas: items });
    }
  }
  write('manifest.json', {
    id: 'com.hmubaireek.nuvio-ui',
    version: '1.0.0',
    name: 'My Home',
    description: 'Personal home rows with English and Arabic title art',
    resources: ['catalog', { name: 'meta', types: ['movie', 'series'], idPrefixes: ['tt'] }],
    types: ['movie', 'series'],
    idPrefixes: ['tt'],
    catalogs: rows.map(({ id, type, name }) => ({ id, type, name, pageSize: config.pageSize, extra: [{ name: 'skip' }] })),
  });
  write('.nojekyll', Buffer.from(''));
  console.log(`\n${rows.length} rows, ${details.size} titles, ${missing.size} without an Arabic name, ${new Set(jobs.filter(({ item }) => !item.overviewArabic).map(({ item }) => item.imdbId)).size} without an Arabic description`);
  if (process.argv.includes('--list-missing')) for (const [id, title] of missing) console.log(`${id}\t${title}`);
  if (process.argv.includes('--list-rows')) {
    for (const row of rows) console.log(`\n${row.name}\n  ${row.items.map((i) => `${i.title} (${i.date.slice(0, 4)}, ${i.language}, ${i.imdb[0]}${i.badge ? `, ${i.badge}` : ''}) ${arabicTitles[i.imdbId] || i.arabic || labels[i.imdbId] || '-'}`).join('\n  ')}`);
  }
}

main().catch((error) => { console.error(error.message); process.exit(1); });
