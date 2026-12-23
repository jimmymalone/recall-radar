import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rerank, decideStatus } from '../src/pipeline/rerank.js';
import { retrieve } from '../src/pipeline/retrieve.js';
import { makeCtx, MODELS } from './helpers.js';
import { config } from '../config.js';

async function prep(products, client) {
  const ctx = await makeCtx();
  const { results } = await retrieve(products, ctx.index, { client: ctx.client, model: MODELS.embed, topK: 5 });
  const opts = { client: client || ctx.client, model: MODELS.rerank, role: config.roles.rerank, scoring: config.scoring };
  return { results, opts, ctx };
}

test('re-ranker (mock Nemotron) confirms a model-number match as recalled', async () => {
  const { results, opts, ctx } = await prep([{ name: 'Brightnest CloudRest Inclined Sleeper', brand: 'Brightnest', model: 'BN-IS210' }]);
  const r = await rerank(results, opts);
  const m = r.results[0].matches[0];
  assert.equal(m.recall.id, 'cpsc:SAMPLE-27-001');
  assert.equal(m.status, 'recalled');
  assert.equal(m.llmVerdict, 'match');
  assert.equal(m.explanationSource, 'model');
  assert.ok(m.confidence >= 0.75);
  assert.equal(r.calls[0].model, 'nvidia/mock-nemotron');
  assert.equal(ctx.client.stats.byTask.rerank, 1);
});

test('the Nemotron system switch is appended to the prompt', async () => {
  let sys;
  const spy = { chat: async ({ messages }) => { sys = messages[0].content; return { content: '{"decisions":[]}' }; } };
  const { results, opts } = await prep([{ name: 'Kettlewise ProBoil kettle', brand: 'Kettlewise' }], spy);
  await rerank(results, opts);
  assert.match(sys, /\/no_think$/);
});

test('references to records that were not retrieved are discarded', async () => {
  const liar = {
    chat: async () => ({ content: JSON.stringify({ decisions: [{ id: 'cpsc:MADE-UP', verdict: 'match' }, { id: 'cpsc:SAMPLE-27-002', verdict: 'maybe' }] }) }),
  };
  const { results, opts } = await prep([{ name: 'Kettlewise ProBoil Electric Kettle', brand: 'Kettlewise' }], liar);
  const r = (await rerank(results, opts)).results[0];
  assert.deepEqual(r.rejectedIds, ['cpsc:MADE-UP']);
  assert.ok(r.matches.every((m) => m.recall.id !== 'cpsc:MADE-UP'));
  assert.equal(r.matches[0].llmVerdict, null, 'invalid verdict ignored');
});

test('the model cannot turn a weak match into "recalled" without a hard identifier', async () => {
  const yes = { chat: async ({ messages }) => {
    const ids = JSON.parse(messages[1].content).candidates.map((c) => c.id);
    return { content: JSON.stringify({ decisions: ids.map((id) => ({ id, verdict: 'match', why_it_matters: 'w', what_to_do: 'd' })) }) };
  } };
  const { results, opts } = await prep([{ name: 'Kettlewise ProBoil Electric Kettle 1.7 L', brand: 'Kettlewise' }], yes);
  const m = (await rerank(results, opts)).results[0].matches[0];
  assert.equal(m.status, 'possible');
  assert.equal(m.whyItMatters, 'w');
});

test('model failure falls back to evidence and the official record text', async () => {
  const down = { chat: async () => { throw new Error('HTTP 503'); } };
  const { results, opts } = await prep([{ name: 'Brightnest CloudRest Inclined Sleeper', brand: 'Brightnest', model: 'BN-IS210' }], down);
  const r = (await rerank(results, opts)).results[0];
  assert.equal(r.llmError, 'HTTP 503');
  assert.equal(r.matches[0].status, 'recalled');
  assert.equal(r.matches[0].explanationSource, 'record');
  assert.match(r.matches[0].whatToDo, /refund/i);
});

test('no plausible candidates means no reasoning call', async () => {
  const never = { chat: async () => assert.fail('should not be called') };
  const { results, opts } = await prep([{ name: 'Paper towels 6 ct', brand: 'Paper' }], never);
  const r = await rerank(results, opts);
  assert.equal(r.results[0].matches.length, 0);
  assert.equal(r.calls[0].skipped, true);
});

test('decideStatus thresholds', () => {
  const s = config.scoring;
  assert.equal(decideStatus(0.9, { strongId: true }, s), 'recalled');
  assert.equal(decideStatus(0.9, { strongId: false }, s), 'possible');
  assert.equal(decideStatus(0.2, { brandMatch: true, nameScore: 1, identifierMismatch: true }, s), 'not_affected');
  assert.equal(decideStatus(0.2, { brandMatch: true, nameScore: 0.2 }, s), null);
});
