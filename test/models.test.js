import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRole, resolveModels } from '../src/nebius/models.js';
import { config } from '../config.js';
import { createMockClient } from '../src/nebius/mock.js';

const role = { env: 'RR_MODEL_X', candidates: ['a/one', 'a/two'], prefer: /nemotron/i, match: /instruct/i };

test('env override wins when listed', () => {
  const r = resolveRole(role, ['a/two', 'x/override'], { RR_MODEL_X: 'x/override' });
  assert.equal(r.model, 'x/override');
  assert.equal(r.available, true);
});

test('falls back to first listed candidate, then preferred, then pattern', () => {
  assert.equal(resolveRole(role, ['a/two', 'a/one'], {}).model, 'a/one');
  assert.equal(resolveRole(role, ['z/llama-instruct', 'nvidia/Some-Nemotron'], {}).model, 'nvidia/Some-Nemotron');
  assert.equal(resolveRole(role, ['z/llama-instruct'], {}).model, 'z/llama-instruct');
});

test('unlisted env override is ignored in favour of the catalogue', () => {
  const r = resolveRole(role, ['a/two'], { RR_MODEL_X: 'not/listed' });
  assert.equal(r.model, 'a/two');
});

test('empty catalogue returns first candidate flagged unavailable', () => {
  const r = resolveRole(role, [], {});
  assert.deepEqual([r.model, r.available], ['a/one', false]);
});

test('startup resolution picks a Nemotron re-ranker from the mock catalogue', async () => {
  const res = await resolveModels(createMockClient(), config.roles, { env: {} });
  assert.equal(res.nvidiaRerank, true);
  assert.match(res.resolved.rerank.model, /nemotron/i);
  assert.ok(Object.values(res.resolved).every((r) => r.available));
});

test('catalogue errors are reported, not thrown', async () => {
  const broken = { listModels: async () => { throw new Error('403'); } };
  const res = await resolveModels(broken, config.roles, { env: {} });
  assert.equal(res.catalogueError, '403');
  assert.equal(res.resolved.rerank.available, false);
});
