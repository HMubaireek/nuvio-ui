'use strict';
// Serves dist/ on the local network, for trying the add-on before publishing.
const fs = require('fs');
const path = require('path');
const http = require('http');

const DIST = path.join(__dirname, '..', 'dist');
const TYPES = { '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' };
http.createServer((req, res) => {
  const file = path.join(DIST, path.normalize(decodeURIComponent(req.url.split('?')[0])));
  if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Access-Control-Allow-Origin': '*' });
  fs.createReadStream(file).pipe(res);
}).listen(7000, () => console.log('http://localhost:7000/manifest.json'));
