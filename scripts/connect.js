'use strict';
// Run once: npm run connect. You approve access on themoviedb.org; the session is saved in .env and,
// with the key, as GitHub Actions secrets. Neither value is printed.
const fs = require('fs');
const path = require('path');
const https = require('https');
const readline = require('readline');
const { spawnSync } = require('child_process');

const ENV = path.join(__dirname, '..', '.env');
const REPO = 'HMubaireek/nuvio-ui';
const GH = [process.env.GH_PATH, 'C:\\Program Files\\GitHub CLI\\gh.exe', 'C:\\Program Files (x86)\\GitHub CLI\\gh.exe'].find((p) => p && fs.existsSync(p)) || 'gh';

function api(method, route, key, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(`https://api.themoviedb.org/3${route}?api_key=${key}`, { method, headers: { 'Content-Type': 'application/json' } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => { try { resolve(JSON.parse(text)); } catch { reject(new Error(`TMDB answered HTTP ${res.statusCode}`)); } });
    });
    req.on('error', () => reject(new Error('Could not reach TMDB')));
    req.end(body && JSON.stringify(body));
  });
}
const ask = (question) => new Promise((resolve) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question(question, (answer) => { rl.close(); resolve(answer); });
});
function gh(args, input) {
  const run = spawnSync(GH, args, { input, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`GitHub: ${(run.stderr || 'gh could not run').trim()}`);
}

async function main() {
  const text = fs.readFileSync(ENV, 'utf8');
  const key = (text.match(/^\s*TMDB_API_KEY\s*=\s*(\S+)/m) || [])[1];
  if (!key) throw new Error('TMDB_API_KEY is missing from .env');
  const token = await api('GET', '/authentication/token/new', key);
  if (!token.success) throw new Error(token.status_message);
  const link = `https://www.themoviedb.org/authenticate/${token.request_token}`;
  console.log(`\nOpen this page, sign in to TMDB and press Approve:\n\n  ${link}\n`);
  if (process.platform === 'win32') spawnSync('rundll32', ['url.dll,FileProtocolHandler', link]);
  await ask('Then press Enter here. ');
  const session = await api('POST', '/authentication/session/new', key, { request_token: token.request_token });
  if (!session.success) throw new Error(`TMDB: ${session.status_message}`);
  const kept = text.split(/\r?\n/).filter((l) => l.trim() && !/^\s*TMDB_SESSION_ID\s*=/.test(l));
  fs.writeFileSync(ENV, `${[...kept, `TMDB_SESSION_ID=${session.session_id}`].join('\n')}\n`);
  console.log('Connected. Saving the secrets on GitHub...');
  gh(['secret', 'set', 'TMDB_API_KEY', '--repo', REPO], key);
  gh(['secret', 'set', 'TMDB_SESSION_ID', '--repo', REPO], session.session_id);
  gh(['workflow', 'run', 'refresh.yml', '--repo', REPO, '--ref', 'main']);
  console.log('Done. GitHub is building your rows now; it takes a few minutes.');
}

main().catch((error) => { console.error(`\n${error.message}`); process.exit(1); });
