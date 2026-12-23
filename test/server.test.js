import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../src/server.js';
import { createEngine } from '../src/engine.js';

let server, base;
before(async () => {
  const engine = await createEngine({ env: {} });
  server = createServer(engine, { log: () => {}, rateMax: 5 });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('serves the app with security headers', async () => {
  const r = await fetch(base + '/');
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Recall Radar/);
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal((await fetch(base + '/styles.css')).headers.get('content-type'), 'text/css; charset=utf-8');
  assert.equal((await fetch(base + '/nope.js')).status, 404);
  assert.equal((await fetch(base + '/..%2fpackage.json')).status, 403);
});

test('status reports demo mode and models without secrets', async () => {
  const st = await (await fetch(base + '/api/status')).json();
  assert.equal(st.demo, true);
  assert.equal(st.data.mode, 'sample');
  assert.ok(st.models.rerank.model);
  assert.doesNotMatch(JSON.stringify(st), /api[_-]?key|Bearer/i);
});

test('POST /api/check runs the pipeline; bad input gets a 400', async () => {
  const ok = await fetch(base + '/api/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Brightnest CloudRest sleeper model BN-IS200' }) });
  assert.equal(ok.status, 200);
  const rep = await ok.json();
  assert.equal(rep.items[0].status, 'recalled');
  const bad = await fetch(base + '/api/check', { method: 'POST', body: '{}' });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /Paste some text/);
  assert.equal((await fetch(base + '/api/check', { method: 'POST', body: 'not json' })).status, 400);
  assert.equal((await fetch(base + '/api/check')).status, 405);
  const samples = await (await fetch(base + '/api/samples')).json();
  assert.match(samples.orderText, /SAMPLE/);
});

test('rate limiter returns 429 after the limit', async () => {
  let last;
  for (let i = 0; i < 6; i++) last = await fetch(base + '/api/check', { method: 'POST', body: '{}' });
  assert.equal(last.status, 429);
});
