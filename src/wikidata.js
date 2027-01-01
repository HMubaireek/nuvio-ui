'use strict';
const { getCached } = require('./http');
const { cleanArabic, HAS_ARABIC } = require('./tmdb');

/** IMDb id -> Arabic label, for titles TMDB has no Arabic name for. Missing data is not an error. */
async function arabicLabels(ids) {
  const found = {};
  const chunks = [];
  const sorted = [...ids].sort();
  for (let i = 0; i < sorted.length; i += 80) chunks.push(sorted.slice(i, i + 80));
  await Promise.all(chunks.map(async (chunk) => {
    const query = `SELECT ?id ?label WHERE { VALUES ?id { ${chunk.map((id) => `"${id}"`).join(' ')} } ?item wdt:P345 ?id; rdfs:label ?label. FILTER(LANG(?label) = "ar") }`;
    const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`;
    try {
      const body = await getCached(url, { maxAgeHours: 24 * 7, label: 'Wikidata' });
      for (const row of JSON.parse(body.toString('utf8')).results.bindings) {
        const label = cleanArabic(row.label.value);
        if (HAS_ARABIC.test(label)) found[row.id.value] = label;
      }
    } catch (error) { console.warn(`  ! ${error.message}`); }
  }));
  return found;
}

module.exports = { arabicLabels };
