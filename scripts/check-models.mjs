// Startup check, standalone: lists the Nebius Token Factory catalogue (GET /v1/models) and
// shows which model each Recall Radar role resolves to. Needs NEBIUS_API_KEY (see .env.example).
import '../src/load-env.js';
import { config } from '../config.js';
import { createClientFromEnv } from '../src/engine.js';
import { resolveModels } from '../src/nebius/models.js';

const client = createClientFromEnv(config);
if (client.mode === 'mock') console.log('NEBIUS_API_KEY is not set: showing the MOCK catalogue.\n');
const catalogue = await client.listModels().catch((e) => {
  console.error(`Could not list models: ${e.message}`);
  process.exit(1);
});
console.log(`Catalogue (${catalogue.length} models):`);
for (const m of [...catalogue].sort()) console.log('  ' + m);
console.log('\nRole resolution:');
const res = await resolveModels(client, config.roles, { log: console.log });
console.log(`\nNVIDIA Nemotron re-ranker: ${res.nvidiaRerank ? 'YES' : 'no'}`);
const missing = Object.entries(res.resolved).filter(([, r]) => !r.available);
if (missing.length) {
  console.log(`\nWARNING: not in catalogue: ${missing.map(([k]) => k).join(', ')}. Set RR_MODEL_* in .env.`);
  process.exit(1);
}
