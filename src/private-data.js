'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { parseCsv } = require('./csv');

const DIR = path.join(__dirname, '..', 'imdb-data');
const kind = (titleType) => (/Series/.test(titleType) ? 'series' : /Movie|Video$|TV Special/.test(titleType) ? 'movie' : null);

function fromCsv(ratingsText, watchlistText) {
  const ratings = parseCsv(ratingsText)
    .map((r) => ({ id: r.Const, type: kind(r['Title Type']), rating: Number(r['Your Rating']), date: r['Date Rated'] }))
    .filter((r) => r.type && /^tt\d+$/.test(r.id));
  const watchlist = parseCsv(watchlistText)
    .map((r) => ({ id: r.Const, type: kind(r['Title Type']), added: r.Created }))
    .filter((r) => r.type && /^tt\d+$/.test(r.id));
  return { ratings, watchlist };
}

const pack = (data) => zlib.gzipSync(JSON.stringify(data), { level: 9 }).toString('base64');
const unpack = (text) => JSON.parse(zlib.gunzipSync(Buffer.from(text.trim(), 'base64')).toString('utf8'));

/** Local CSV files win. GitHub Actions has none, so it reads the PRIVATE_DATA secret. */
function loadPrivate() {
  const ratings = path.join(DIR, 'ratings.csv');
  const watchlist = path.join(DIR, 'watchlist.csv');
  if (fs.existsSync(ratings) && fs.existsSync(watchlist)) {
    return fromCsv(fs.readFileSync(ratings, 'utf8'), fs.readFileSync(watchlist, 'utf8'));
  }
  if (process.env.PRIVATE_DATA) return unpack(process.env.PRIVATE_DATA);
  throw new Error('No IMDb data: put ratings.csv and watchlist.csv in imdb-data, or set PRIVATE_DATA.');
}

module.exports = { fromCsv, pack, unpack, loadPrivate };
