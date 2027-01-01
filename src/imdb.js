'use strict';
const zlib = require('zlib');
const { getCached } = require('./http');

/** id -> [rating, votes] from IMDb's public daily dataset (personal, non-commercial use). */
async function loadImdbRatings() {
  const gz = await getCached('https://datasets.imdbws.com/title.ratings.tsv.gz', { maxAgeHours: 20, label: 'IMDb ratings' });
  const map = new Map();
  for (const line of zlib.gunzipSync(gz).toString('latin1').split('\n')) {
    const [id, rating, votes] = line.split('\t');
    if (votes && id !== 'tconst') map.set(id, [Number(rating), Number(votes)]);
  }
  return map;
}

module.exports = { loadImdbRatings };
