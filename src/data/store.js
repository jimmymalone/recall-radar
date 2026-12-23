// Recall record store: loads SAMPLE fixtures (default) or the LIVE cache, normalised.

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { normalizeCpsc, normalizeOpenFda, normalizeNhtsa } from './normalize.js';
import { fetchNhtsaByVehicle } from './live.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const readJson = (p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));

export function loadSampleRecords() {
  const s = { sample: true };
  return [
    ...readJson('data/sample/cpsc.sample.json').results.map((r) => normalizeCpsc(r, s)),
    ...readJson('data/sample/openfda-food.sample.json').results.map((r) => normalizeOpenFda(r, 'food', s)),
    ...readJson('data/sample/openfda-drug.sample.json').results.map((r) => normalizeOpenFda(r, 'drug', s)),
    ...readJson('data/sample/openfda-device.sample.json').results.map((r) => normalizeOpenFda(r, 'device', s)),
    ...readJson('data/sample/nhtsa.sample.json').results.map((r) => normalizeNhtsa(r, s)),
  ];
}

export function loadRecords({ mode = 'sample', liveCachePath } = {}) {
  if (mode === 'sample') return { records: loadSampleRecords(), mode: 'sample', fetchedAt: null };
  const p = path.isAbsolute(liveCachePath) ? liveCachePath : path.join(root, liveCachePath);
  if (!existsSync(p)) {
    throw new Error(`RECALL_DATA=live but ${liveCachePath} does not exist. Run "npm run fetch:live" first.`);
  }
  const cache = JSON.parse(readFileSync(p, 'utf8'));
  return { records: cache.records, mode: 'live', fetchedAt: cache.fetchedAt };
}

/**
 * Query-time sources (LIVE only): NHTSA is searched per vehicle / car seat because it has no
 * bulk JSON feed. Needs brand (make), model and a 4-digit year in the product.
 */
export async function queryTimeRecords(product, { mode, fetchImpl } = {}) {
  if (mode !== 'live' || product.category !== 'vehicle') return [];
  const year = String(product.date || product.name || '').match(/\b(19|20)\d{2}\b/)?.[0];
  if (!product.brand || !product.model || !year) return [];
  try {
    return await fetchNhtsaByVehicle({ make: product.brand, model: product.model, modelYear: year, fetchImpl });
  } catch {
    return [];
  }
}
