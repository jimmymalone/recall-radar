// Downloads recent recalls from the official public APIs (CPSC, openFDA food/drug/device) into
// data/cache/recalls.live.json. Then start the app with RECALL_DATA=live.
// Usage: npm run fetch:live -- [days]   (default 730 days)
import '../src/load-env.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from '../config.js';
import { buildLiveRecords } from '../src/data/live.js';

const days = Number(process.argv[2] || 730);
const since = new Date(Date.now() - days * 86400000);
const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, config.data.liveCachePath);

console.log(`Fetching recalls since ${since.toISOString().slice(0, 10)} ...`);
const { records, errors } = await buildLiveRecords({ since, apiKey: process.env[config.data.openFdaKeyEnv] });
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ fetchedAt: new Date().toISOString(), since: since.toISOString(), errors, records }));
console.log(`Wrote ${records.length} records to ${config.data.liveCachePath}${errors.length ? ` (${errors.length} source errors)` : ''}`);
if (!records.length) process.exit(1);
