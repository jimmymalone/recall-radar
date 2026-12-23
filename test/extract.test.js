import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extract, normalizeProduct } from '../src/pipeline/extract.js';
import { ingest } from '../src/pipeline/ingest.js';
import { createMockClient } from '../src/nebius/mock.js';
import { heuristicExtract } from '../src/nebius/heuristic-extract.js';
import { config } from '../config.js';
import { MODELS } from './helpers.js';

const ctx = (client = createMockClient()) => ({ client, models: MODELS, roles: config.roles });
const order = readFileSync(new URL('../data/sample/order-email.sample.txt', import.meta.url), 'utf8');

test('extracts products from sample order text (via JSON-mode extract call)', async () => {
  const c = createMockClient();
  const r = await extract(ingest({ text: order }), ctx(c));
  assert.equal(r.products.length, 4);
  const bn = r.products.find((p) => /Brightnest/.test(p.name));
  assert.equal(bn.model, 'BN-IS210');
  assert.equal(bn.category, 'baby');
  assert.equal(r.products.find((p) => /Peanut/.test(p.name)).lot, 'SA2611B');
  assert.deepEqual(r.calls.map((x) => [x.stage, x.role, x.model]), [['extract', 'extract', 'mock/extract']]);
  assert.equal(c.stats.byTask.extract, 1);
});

test('receipt photo goes through the vision model first, then extraction', async () => {
  const c = createMockClient();
  const r = await extract(ingest({ image: 'data:image/png;base64,iVBORw0KGgo=' }), ctx(c));
  assert.match(r.transcript, /SAMPLE RECEIPT/);
  assert.deepEqual(r.calls.map((x) => x.role), ['vision', 'extract']);
  assert.ok(r.products.some((p) => p.lot === 'LS24C07'));
  assert.ok(!r.products.some((p) => /total|visa|thank/i.test(p.name)), 'totals/payment lines skipped');
});

test('identifiers the model invented are dropped (anti-hallucination guard)', async () => {
  const liar = {
    mode: 'mock',
    chat: async () => ({ content: JSON.stringify({ products: [{ name: 'Kettlewise kettle', brand: 'Kettlewise', model: 'KW-1700', lot: 'L1' }] }) }),
  };
  const r = await extract(ingest({ text: 'Kettlewise kettle' }), ctx(liar));
  assert.equal(r.products[0].model, null);
  assert.deepEqual(r.products[0].droppedFields, ['model', 'lot']);
});

test('malformed model output yields no products and a parse flag, not a crash', async () => {
  const bad = { mode: 'mock', chat: async () => ({ content: 'sorry I cannot' }) };
  const r = await extract(ingest({ text: 'anything' }), ctx(bad));
  assert.deepEqual(r.products, []);
  assert.equal(r.parseError, true);
});

test('saved watchlist items skip the model entirely', async () => {
  const c = createMockClient();
  const r = await extract(ingest({ items: [{ name: 'X', model: 'M-1', category: 'weird' }, { name: 'X', model: 'M-1' }] }), ctx(c));
  assert.equal(r.products.length, 1, 'deduplicated');
  assert.equal(r.products[0].category, 'other');
  assert.equal(c.stats.calls, 0);
});

test('normalizeProduct sanitises types and lengths', () => {
  const p = normalizeProduct({ name: '  A  ', upc: '0-12345-67890-5', quantity: -3, brand: '' });
  assert.deepEqual([p.name, p.upc, p.quantity, p.brand], ['A', '012345678905', 1, null]);
  assert.equal(normalizeProduct({ brand: 'x' }), null);
});

test('heuristic extractor (mock stand-in) handles quantities, sizes and noise', () => {
  const r = heuristicExtract('2 x GreenLeaf Organic Baby Spinach 5 oz $3.99\nSubtotal $7.98\n12/19/2026 10:00\nShipping: FREE');
  assert.equal(r.length, 1);
  assert.equal(r[0].quantity, 2);
  assert.equal(r[0].size, '5 oz');
  assert.equal(r[0].name, 'GreenLeaf Organic Baby Spinach 5 oz');
});
