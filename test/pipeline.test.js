import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runPipeline } from '../src/pipeline/index.js';
import { buildReport } from '../src/pipeline/report.js';
import { createEngine } from '../src/engine.js';
import { makeCtx } from './helpers.js';

const order = readFileSync(new URL('../data/sample/order-email.sample.txt', import.meta.url), 'utf8');
const byName = (r, re) => r.items.find((i) => re.test(i.product.name));

test('end-to-end: sample order text', async () => {
  const r = await runPipeline({ text: order }, await makeCtx());
  assert.deepEqual(r.summary, { checked: 4, recalled: 2, possible: 1, notAffected: 0, clear: 1, recordsSearched: 14 });
  const bn = byName(r, /Brightnest/);
  assert.equal(bn.status, 'recalled');
  assert.equal(bn.headline, 'Recalled: Brightnest CloudRest Inclined Sleeper');
  assert.ok(bn.matches[0].sample && bn.matches[0].sourceUrl.startsWith('https://'));
  const k = byName(r, /Kettlewise/);
  assert.equal(k.status, 'possible');
  assert.match(k.matches[0].checkNext[0], /model number.*KW-1700/i);
  const lamp = byName(r, /Lumora/);
  assert.equal(lamp.status, 'clear');
  assert.equal(lamp.related[0].id, 'cpsc:SAMPLE-27-004');
  assert.equal(r.demo, true);
  assert.match(r.disclaimer, /SAMPLE/);
  assert.deepEqual([...new Set(r.pipeline.calls.map((c) => c.role))], ['extract', 'embed', 'rerank']);
});

test('end-to-end: receipt photo (vision -> extract -> retrieve -> rerank)', async () => {
  const r = await runPipeline({ image: 'data:image/png;base64,iVBORw0KGgo=' }, await makeCtx());
  assert.equal(r.pipeline.calls[0].role, 'vision');
  assert.ok(r.transcript);
  assert.equal(byName(r, /Formula/i).status, 'recalled');
  assert.equal(byName(r, /Oximeter/i).status, 'recalled');
  assert.equal(byName(r, /Eye Drops/i).status, 'recalled');
  assert.equal(byName(r, /Paper Towels/i).status, 'clear');
});

test('end-to-end: watchlist re-check with a non-recalled lot is "not affected"', async () => {
  const r = await runPipeline({ items: [{ name: 'Sunny Acres Creamy Peanut Butter 16 oz', brand: 'Sunny Acres', lot: 'SA0101X', category: 'food' }] }, await makeCtx());
  assert.equal(r.items[0].status, 'not_affected');
  assert.equal(r.pipeline.calls.some((c) => c.role === 'extract'), false);
});

test('every flagged match carries a source record and field evidence', async () => {
  const r = await runPipeline({ text: order + '\nTinyTrek Fold&Go stroller TT-FG3\nSafeHold SH-CV100 car seat' }, await makeCtx());
  for (const it of r.items) for (const m of it.matches) {
    assert.ok(m.id && m.sourceUrl && m.agency, 'source present');
    assert.ok(m.evidence.length >= 2, 'evidence present');
    assert.ok(m.confidence >= 0 && m.confidence <= 1);
  }
  assert.equal(byName(r, /SafeHold/).status, 'recalled');
});

test('report warnings surface dropped fields and model errors', () => {
  const rep = buildReport(
    [{ product: { name: 'X', droppedFields: ['lot'] }, matches: [], related: [], rejectedIds: ['a'], llmError: 'x' }],
    { products: [{}], dataInfo: { mode: 'live', count: 1 }, models: {}, calls: [], startedAt: Date.now(), clientMode: 'live' }
  );
  assert.equal(rep.items[0].warnings.length, 3);
  assert.equal(rep.demo, false);
  assert.doesNotMatch(rep.disclaimer, /SAMPLE/);
});

test('engine defaults to MOCK mode when NEBIUS_API_KEY is absent', async () => {
  const e = await createEngine({ env: {} });
  const st = e.status();
  assert.equal(st.clientMode, 'mock');
  assert.equal(st.demo, true);
  assert.equal(st.nvidiaRerank, true);
  assert.equal(st.data.mode, 'sample');
});
