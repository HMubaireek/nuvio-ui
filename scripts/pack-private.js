'use strict';
// Prints the IMDb exports reduced to ids, types, ratings and dates, for the PRIVATE_DATA secret.
const { loadPrivate, pack } = require('../src/private-data');

const text = pack(loadPrivate());
if (text.length > 48 * 1024) throw new Error(`Too big for a GitHub secret: ${text.length} bytes`);
process.stdout.write(text);
