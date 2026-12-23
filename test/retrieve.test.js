import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retrieve, productQuery, buildIndex } from '../src/pipeline/retrieve.js';
import { makeCtx, MODELS } from './helpers.js';
import { createMockClient } from '../src/nebius/mock.js';

test('index embeds every recall record in batches', async () => {
  const c = createMockClient();
  const ctx = await makeCtx({ client: c });
  assert.equal(ctx.index.vectors.length, ctx.index.records.length);
  const idx = await buildIndex(ctx.index.records, { client: c, model: MODELS.embed, batchSize: 4 });
  assert.equal(idx.vectors.length, 14);
  await assert.rejects(buildIndex(ctx.index.records, { client: { embed: async () => ({ vectors: [] }) }, model: 'x' }), /mismatch/);
});

test('dense retrieval ranks the right record first for a described product', async () => {
  const ctx = await makeCtx();
  const products = [
    { name: 'TinyTrek Fold&Go stroller', brand: 'TinyTrek' },
    { name: 'GreenLeaf organic baby spinach 5 oz', brand: 'GreenLeaf' },
  ];
  const { results, calls } = await retrieve(products, ctx.index, { client: ctx.client, model: MODELS.embed, topK: 3 });
  assert.equal(results[0].candidates[0].recall.id, 'cpsc:SAMPLE-27-003');
  assert.equal(results[1].candidates.sort((a, b) => b.similarity - a.similarity)[0].recall.id, 'openfda-food:F-SAMPLE-0102-2027');
  assert.equal(calls[0].role, 'embed');
});

test('exact identifier hits are always included even with topK=0', async () => {
  const ctx = await makeCtx();
  const { results } = await retrieve([{ name: 'thing', model: 'hc-1500x' }], ctx.index, { client: ctx.client, model: MODELS.embed, topK: 0 });
  assert.deepEqual(results[0].candidates.map((c) => [c.recall.id, c.via.join()]), [['cpsc:SAMPLE-27-005', 'identifier']]);
});

test('query-time records are appended; empty product list makes no calls', async () => {
  const ctx = await makeCtx();
  const extra = [[{ ...ctx.index.records[0], id: 'nhtsa:LIVE1' }]];
  const { results } = await retrieve([{ name: 'x' }], ctx.index, { client: ctx.client, model: MODELS.embed, extraRecords: extra });
  assert.ok(results[0].candidates.some((c) => c.recall.id === 'nhtsa:LIVE1' && c.via[0] === 'query-time'));
  const r = await retrieve([], ctx.index, { client: ctx.client, model: MODELS.embed });
  assert.deepEqual(r, { results: [], calls: [] });
  assert.equal(productQuery({ brand: 'B', name: 'N', model: 'M', size: '1 oz' }), 'B N model M 1 oz');
});

test('embedding cache: only missing records are embedded', async () => {
  const c = createMockClient();
  const ctx = await makeCtx({ client: c });
  const cache = new Map();
  const a = await buildIndex(ctx.index.records, { client: c, model: 'm', cache });
  assert.equal(a.embedded, 14);
  const before = c.stats.calls;
  const b = await buildIndex(ctx.index.records, { client: c, model: 'm', cache });
  assert.equal(b.embedded, 0);
  assert.equal(c.stats.calls, before);
  assert.deepEqual(b.vectors, a.vectors);
});
