import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLiveClient, NebiusError } from '../src/nebius/client.js';
import { createMockClient, mockEmbedding, EMBED_DIM } from '../src/nebius/mock.js';
import { fakeFetch } from './helpers.js';

const BASE = 'https://api.tokenfactory.eu-south1.nebius.com/v1/';
const KEY = 'test-key-not-real';

test('live client calls Token Factory directly with Bearer auth', async () => {
  const f = fakeFetch([{ body: { choices: [{ message: { content: '{"ok":1}' } }], usage: { total_tokens: 5 } } }]);
  const c = createLiveClient({ apiKey: KEY, baseUrl: BASE, fetchImpl: f, maxRetries: 0 });
  const r = await c.chat({ model: 'm', messages: [{ role: 'user', content: 'hi' }], jsonMode: true, task: 'extract' });
  assert.equal(r.content, '{"ok":1}');
  assert.equal(f.calls[0].url, BASE + 'chat/completions');
  assert.equal(f.calls[0].opts.headers.Authorization, `Bearer ${KEY}`);
  assert.deepEqual(f.calls[0].body.response_format, { type: 'json_object' });
  assert.equal(f.calls[0].body.task, undefined, 'internal task hint is not sent to the API');
});

test('live client lists models and sorts embeddings by index', async () => {
  const f = fakeFetch([
    { body: { data: [{ id: 'a' }, { id: 'b' }] } },
    { body: { data: [{ index: 1, embedding: [0, 1] }, { index: 0, embedding: [1, 0] }] } },
  ]);
  const c = createLiveClient({ apiKey: KEY, baseUrl: BASE.slice(0, -1), fetchImpl: f, maxRetries: 0 });
  assert.deepEqual(await c.listModels(), ['a', 'b']);
  assert.equal(f.calls[0].url, BASE + 'models');
  const e = await c.embed({ model: 'emb', input: ['x', 'y'] });
  assert.deepEqual(e.vectors, [[1, 0], [0, 1]]);
  assert.equal(f.calls[1].url, BASE + 'embeddings');
});

test('live client retries 429 then succeeds; 401 fails fast without leaking the key', async () => {
  const f = fakeFetch([{ status: 429, body: 'slow down' }, { body: { data: [] } }]);
  const c = createLiveClient({ apiKey: KEY, baseUrl: BASE, fetchImpl: f, maxRetries: 1 });
  assert.deepEqual(await c.listModels(), []);
  assert.equal(f.calls.length, 2);

  const f2 = fakeFetch([{ status: 401, body: 'bad key' }]);
  const c2 = createLiveClient({ apiKey: KEY, baseUrl: BASE, fetchImpl: f2, maxRetries: 2 });
  await assert.rejects(c2.listModels(), (e) => e instanceof NebiusError && e.status === 401 && !e.message.includes(KEY));
  assert.equal(f2.calls.length, 1);
});

test('live client requires a key', () => {
  assert.throws(() => createLiveClient({ baseUrl: BASE }), /apiKey is required/);
});

test('mock client is deterministic and covers every role', async () => {
  const m = createMockClient();
  assert.ok((await m.listModels()).some((x) => /nemotron/i.test(x)));
  const a = mockEmbedding('Kettlewise ProBoil kettle');
  assert.equal(a.length, EMBED_DIM);
  assert.deepEqual(a, mockEmbedding('Kettlewise ProBoil kettle'));
  const v = await m.chat({ task: 'vision', model: 'v', messages: [{ role: 'user', content: [{ type: 'text', text: 'x' }] }] });
  assert.match(v.content, /SAMPLE RECEIPT/);
  const x = await m.chat({ task: 'extract', model: 'e', messages: [{ role: 'user', content: '<input>Acme Widget, Model AC-100</input>' }] });
  assert.equal(JSON.parse(x.content).products[0].model, 'AC-100');
  assert.equal(m.stats.calls, 3);
});
