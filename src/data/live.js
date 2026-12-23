// LIVE fetchers for the official public recall APIs. Not reachable from the build container;
// run `npm run fetch:live` on a normal machine. Every function takes an injectable fetchImpl
// so it can be unit-tested offline.

import { normalizeCpsc, normalizeOpenFda, normalizeNhtsa } from './normalize.js';

const UA = { 'User-Agent': 'RecallRadar/0.1 (hackathon prototype)', Accept: 'application/json' };

async function getJson(url, fetchImpl, { allow404 = false } = {}) {
  const res = await fetchImpl(url, { headers: UA });
  if (allow404 && res.status === 404) return null; // openFDA returns 404 for "no matches"
  if (!res.ok) throw new Error(`GET ${url.split('?')[0]} -> HTTP ${res.status}`);
  return res.json();
}

const isoDate = (d) => d.toISOString().slice(0, 10);
const fdaDate = (d) => isoDate(d).replace(/-/g, '');

export function cpscUrl(since) {
  return `https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=${isoDate(since)}`;
}

export async function fetchCpsc({ since, fetchImpl = fetch }) {
  const raw = await getJson(cpscUrl(since), fetchImpl);
  return (Array.isArray(raw) ? raw : []).map((r) => normalizeCpsc(r));
}

export function openFdaUrl(kind, { since, until = new Date(), limit = 1000, skip = 0, apiKey }) {
  // openFDA range syntax uses literal '+TO+'.
  const search = `report_date:[${fdaDate(since)}+TO+${fdaDate(until)}]`;
  const key = apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : '';
  return `https://api.fda.gov/${kind}/enforcement.json?search=${search}&limit=${limit}&skip=${skip}${key}`;
}

export async function fetchOpenFda(kind, { since, until, apiKey, maxRecords = 5000, fetchImpl = fetch }) {
  const out = [];
  for (let skip = 0; skip < maxRecords; skip += 1000) {
    const raw = await getJson(openFdaUrl(kind, { since, until, skip, apiKey }), fetchImpl, { allow404: true });
    const rows = raw?.results || [];
    out.push(...rows.map((r) => normalizeOpenFda(r, kind)));
    const total = raw?.meta?.results?.total ?? 0;
    if (rows.length < 1000 || skip + 1000 >= total) break;
  }
  return out;
}

export function nhtsaUrl({ make, model, modelYear }) {
  const q = new URLSearchParams({ make, model, modelYear: String(modelYear) });
  return `https://api.nhtsa.gov/recalls/recallsByVehicle?${q}`;
}

/** NHTSA has no bulk "recent recalls" JSON endpoint, so vehicles/car seats are queried per product. */
export async function fetchNhtsaByVehicle({ make, model, modelYear, fetchImpl = fetch }) {
  const raw = await getJson(nhtsaUrl({ make, model, modelYear }), fetchImpl, { allow404: true });
  return (raw?.results || []).map((r) => normalizeNhtsa(r));
}

/** Download the bulk sources and return normalised records (used by scripts/fetch-live.mjs). */
export async function buildLiveRecords({ since, apiKey, fetchImpl = fetch, log = console.log }) {
  const all = [];
  const errors = [];
  const jobs = [
    ['CPSC', () => fetchCpsc({ since, fetchImpl })],
    ['openFDA food', () => fetchOpenFda('food', { since, apiKey, fetchImpl })],
    ['openFDA drug', () => fetchOpenFda('drug', { since, apiKey, fetchImpl })],
    ['openFDA device', () => fetchOpenFda('device', { since, apiKey, fetchImpl })],
  ];
  for (const [name, job] of jobs) {
    try {
      const recs = await job();
      log(`[live] ${name}: ${recs.length} records`);
      all.push(...recs);
    } catch (e) {
      errors.push(`${name}: ${e.message}`);
      log(`[live] ${name}: FAILED ${e.message}`);
    }
  }
  return { records: all, errors };
}
