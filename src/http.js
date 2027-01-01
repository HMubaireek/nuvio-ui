'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const CACHE = path.join(__dirname, '..', '.cache');
const agent = new https.Agent({ keepAlive: true, maxSockets: 24 });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function request(url, redirects = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { agent, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; static-site-build)' } }, (res) => {
      const { statusCode, headers } = res;
      if (statusCode >= 300 && statusCode < 400 && headers.location && redirects) {
        res.resume();
        resolve(request(new URL(headers.location, url).href, redirects - 1));
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('error', reject);
      res.on('end', () => resolve({ status: statusCode, headers, body: Buffer.concat(chunks) }));
    });
    req.setTimeout(20000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

/** Drops responses nothing has refreshed for two months. */
function pruneCache() {
  if (!fs.existsSync(CACHE)) return;
  for (const name of fs.readdirSync(CACHE)) {
    const file = path.join(CACHE, name);
    if (Date.now() - fs.statSync(file).mtimeMs > 60 * 24 * 3600e3) fs.unlinkSync(file);
  }
}

/** GET with a disk cache; maxAgeHours 0 never touches the disk. Returns null on 404. Errors never include the URL, which may hold a key. */
async function getCached(url, { maxAgeHours, label }) {
  const file = path.join(CACHE, crypto.createHash('sha1').update(url).digest('hex'));
  try {
    if (Date.now() - fs.statSync(file).mtimeMs < maxAgeHours * 3600e3) return fs.readFileSync(file);
  } catch { /* not cached */ }
  let problem;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await request(url);
      if (res.status === 404) return null;
      if (res.status === 200) {
        if (maxAgeHours > 0) {
          fs.mkdirSync(CACHE, { recursive: true });
          fs.writeFileSync(file, res.body);
        }
        return res.body;
      }
      problem = `HTTP ${res.status}`;
      if (res.status !== 429 && res.status < 500) break;
      await sleep((Number(res.headers['retry-after']) || attempt + 1) * 1000);
    } catch (error) {
      problem = error.message;
      await sleep(500 * (attempt + 1));
    }
  }
  throw new Error(`${label}: ${problem}`);
}

/** Runs fn over items with limited concurrency, keeping order. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

module.exports = { getCached, pruneCache, mapLimit };
