// Stage 3 — RETRIEVE: hybrid candidate retrieval over recall records.
//   * dense: Nebius embeddings of each recall's searchText vs. each product query (cosine)
//   * exact: any record sharing a model number, UPC or lot code is always included
// The index is built once at startup (and cached by the engine).

import { cosine, normCode } from '../util.js';

/**
 * @param cache optional Map<string, number[]> keyed by `${model}|${searchText}`; only misses are embedded.
 */
export async function buildIndex(records, { client, model, batchSize = 64, cache = null }) {
  const key = (r) => `${model}|${r.searchText}`;
  const missing = cache ? records.filter((r) => !cache.has(key(r))) : records;
  const fresh = new Map();
  for (let i = 0; i < missing.length; i += batchSize) {
    const slice = missing.slice(i, i + batchSize);
    const { vectors: v } = await client.embed({ model, input: slice.map((r) => r.searchText) });
    if (!v || v.length !== slice.length) throw new Error('Embedding response size mismatch');
    slice.forEach((r, j) => fresh.set(key(r), v[j]));
  }
  if (cache) for (const [k, v] of fresh) cache.set(k, v);
  const vectors = records.map((r) => fresh.get(key(r)) || cache.get(key(r)));
  return { records, vectors, model, embedded: missing.length, builtAt: new Date().toISOString() };
}

export function productQuery(p) {
  return [p.brand, p.name, p.model && `model ${p.model}`, p.size].filter(Boolean).join(' ');
}

function identifierHits(p, records) {
  const ids = new Set();
  const pm = normCode(p.model);
  const pu = normCode(p.upc).replace(/^0+/, '');
  const pl = normCode(p.lot);
  records.forEach((r, i) => {
    if (pm && pm.length >= 3 && r.models.some((m) => normCode(m) === pm)) ids.add(i);
    if (pu && r.upcs.some((u) => normCode(u).replace(/^0+/, '') === pu)) ids.add(i);
    if (pl && r.lots.some((l) => normCode(l) === pl)) ids.add(i);
  });
  return ids;
}

export async function retrieve(products, index, { client, model, topK = 5, minSimilarity = 0.15, extraRecords = [] }) {
  if (!products.length) return { results: [], calls: [] };
  const t = Date.now();
  const { vectors: qv } = await client.embed({ model, input: products.map(productQuery) });
  const calls = [{ stage: 'retrieve', role: 'embed', model, ms: Date.now() - t }];

  const results = products.map((p, pi) => {
    const sims = index.vectors.map((v, i) => ({ i, s: cosine(qv[pi], v) }));
    sims.sort((a, b) => b.s - a.s);
    const chosen = new Map();
    for (const { i, s } of sims.slice(0, topK)) if (s >= minSimilarity) chosen.set(i, { s, via: ['embedding'] });
    for (const i of identifierHits(p, index.records)) {
      const sim = sims.find((x) => x.i === i)?.s ?? 0;
      if (chosen.has(i)) chosen.get(i).via.push('identifier');
      else chosen.set(i, { s: sim, via: ['identifier'] });
    }
    const candidates = [...chosen.entries()].map(([i, { s, via }]) => ({
      recall: index.records[i],
      similarity: Math.round(s * 1000) / 1000,
      via,
    }));
    for (const r of extraRecords[pi] || []) candidates.push({ recall: r, similarity: null, via: ['query-time'] });
    return { product: p, candidates };
  });
  return { results, calls };
}
