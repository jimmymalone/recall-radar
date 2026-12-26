import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleGraph, demoIndexHtml, buildStatic, BROWSER_ENTRY } from '../scripts/build-static.mjs';
import { createDemoEngine, createDemoApi, DEMO_BANNER } from '../src/demo/engine.js';
import { createMockClient as createCoreClient } from '../src/nebius/mock-core.js';
import { createEngine } from '../src/engine.js';
import { loadSampleRecords } from '../src/data/store.js';
import { loadRecordedTranscription } from '../src/nebius/mock.js';
import { loadSamples } from '../src/server.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const bundle = () => ({ records: loadSampleRecords(), receiptText: loadRecordedTranscription(), samples: loadSamples() });
const statuses = (r) => r.items.map((i) => i.status);

test('browser module graph has no Node built-ins and leaves out the server-only modules', () => {
  const mods = moduleGraph([BROWSER_ENTRY]);
  for (const m of ['src/demo/engine.js', 'src/pipeline/run.js', 'src/nebius/mock-core.js', 'config.js']) assert.ok(mods.includes(m), m);
  for (const m of ['src/data/store.js', 'src/nebius/mock.js', 'src/server.js', 'src/nebius/client.js']) assert.ok(!mods.includes(m), m);
});

test('module graph rejects a Node built-in import', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'rr-graph-'));
  writeFileSync(path.join(dir, 'a.js'), "import { b } from './b.js';\n");
  writeFileSync(path.join(dir, 'b.js'), "import fs from 'node:fs';\nexport const b = 1;\n");
  assert.throws(() => moduleGraph(['a.js'], dir), /b\.js imports "node:fs"/);
  rmSync(dir, { recursive: true });
});

test('demo index.html shows the banner without JS and loads the demo shim before app.js', () => {
  const html = demoIndexHtml(readFileSync(root + 'public/index.html', 'utf8'), DEMO_BANNER);
  assert.match(html, /<div id="demo-banner" class="banner" role="status">/);
  assert.ok(html.includes('Demo mode: sample data, AI steps replayed from recorded mock output.'));
  assert.ok(html.indexOf(BROWSER_ENTRY) < html.indexOf('src="app.js"'));
  assert.doesNotMatch(html, /(href|src)="\//, 'all asset paths are relative (GitHub Pages sub-path)');
  assert.throws(() => demoIndexHtml('<html></html>', DEMO_BANNER), /no longer contains/);
});

test('demo engine gives the same results as the server pipeline in mock mode', async () => {
  const demo = await createDemoEngine(bundle());
  const server = await createEngine({ env: {} });
  const order = loadSamples().orderText;
  const [a, b] = [await demo.check({ text: order }), await server.check({ text: order })];
  assert.deepEqual(statuses(a), statuses(b));
  assert.deepEqual(statuses(a).filter((s) => s === 'recalled').length, 2);
  assert.deepEqual(a.items.map((i) => i.matches.map((m) => [m.id, m.confidence])), b.items.map((i) => i.matches.map((m) => [m.id, m.confidence])));
  const st = demo.status();
  assert.equal(st.demo, true);
  assert.equal(st.staticDemo, true);
  assert.equal(st.data.count, 14);
  assert.equal(st.nvidiaRerank, true);
  assert.deepEqual(st.banner, DEMO_BANNER);
});

test('demo engine replays the recorded receipt transcription for a photo', async () => {
  const demo = await createDemoEngine(bundle());
  const png = 'data:image/png;base64,' + readFileSync(root + 'public/samples/receipt-sample.png').toString('base64');
  const r = await demo.check({ image: png });
  assert.equal(r.transcript.trim(), loadRecordedTranscription().trim());
  assert.ok(statuses(r).includes('recalled'));
});

test('demo API mirrors the server routes and error messages', async () => {
  const api = createDemoApi(createDemoEngine(bundle()));
  assert.equal((await api('/api/status')).clientMode, 'mock');
  assert.match((await api('/api/samples')).orderText, /SAMPLE/);
  assert.equal((await api('/api/check', { text: 'Brightnest CloudRest sleeper model BN-IS200' })).items[0].status, 'recalled');
  await assert.rejects(api('/api/check', {}), /Paste some text/);
  await assert.rejects(api('/api/nope'), /Not found/);
  await assert.rejects(createDemoEngine({ records: [] }), /no recall records/);
});

test('mock core needs no file system: transcription is passed in', async () => {
  const c = createCoreClient();
  assert.equal((await c.chat({ task: 'vision', messages: [] })).content, '');
  const c2 = createCoreClient({ receiptText: 'RECEIPT' });
  assert.equal((await c2.chat({ task: 'vision', messages: [] })).content, 'RECEIPT');
});

function listFiles(dir, base = dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? listFiles(p, base) : [path.relative(base, p)];
  }).sort();
}

test('build:static writes a complete site, and docs/ is up to date with the sources', async () => {
  const out = mkdtempSync(path.join(os.tmpdir(), 'rr-site-'));
  const r = await buildStatic(out);
  assert.equal(r.records, 14);
  for (const f of ['index.html', 'app.js', 'styles.css', 'favicon.svg', 'samples/receipt-sample.png', 'demo-data.json', '.nojekyll', BROWSER_ENTRY]) {
    assert.ok(existsSync(path.join(out, f)), f);
  }
  const data = JSON.parse(readFileSync(path.join(out, 'demo-data.json'), 'utf8'));
  assert.equal(data.records.length, 14);
  assert.ok(data.records.every((x) => x.sample === true), 'every bundled record is flagged SAMPLE');
  assert.doesNotMatch(readFileSync(path.join(out, 'demo-data.json'), 'utf8'), /NEBIUS_API_KEY|Bearer/);
  if (existsSync(root + 'docs/index.html')) {
    const docs = root + 'docs/';
    assert.deepEqual(listFiles(docs), listFiles(out), 'docs/ file list is stale: run npm run build:static');
    for (const f of listFiles(out)) {
      assert.ok(readFileSync(path.join(docs, f)).equals(readFileSync(path.join(out, f))), `docs/${f} is stale: run npm run build:static`);
    }
  }
  rmSync(out, { recursive: true });
});
