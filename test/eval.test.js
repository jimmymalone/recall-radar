import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verdictFromReport, topMatchId, stageLatency, score, formatSummary, LABELS } from '../src/eval/score.js';
import { parseArgs, runEval } from '../scripts/eval.js';
import { createMockClient } from '../src/nebius/mock.js';

const readJson = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const item = (status, id = null) => ({ status, matches: id ? [{ id }] : [] });
const row = (id, expected, predicted, extra = {}) => ({ id, group: 'g', expected, predicted, latency: {}, totalMs: 0, ...extra });

test('verdictFromReport maps pipeline statuses and picks the most severe item', () => {
  assert.equal(verdictFromReport({ items: [item('clear'), item('recalled')] }), 'recalled');
  assert.equal(verdictFromReport({ items: [item('possible'), item('not_affected')] }), 'check');
  assert.equal(verdictFromReport({ items: [item('not_affected')] }), 'not_affected');
  assert.equal(verdictFromReport({ items: [item('clear')] }), 'no_recall');
  assert.equal(verdictFromReport({ items: [] }), 'no_recall');
  assert.equal(verdictFromReport(null), 'no_recall');
});

test('topMatchId follows the verdict item; stageLatency sums by stage and skips skipped calls', () => {
  assert.equal(topMatchId({ items: [item('possible', 'b'), item('recalled', 'a')] }), 'a');
  assert.equal(topMatchId({ items: [item('clear')] }), null);
  const calls = [
    { stage: 'extract', ms: 10 },
    { stage: 'retrieve', ms: 5 },
    { stage: 'rerank', ms: 7 },
    { stage: 'rerank', ms: 3 },
    { stage: 'rerank', ms: 99, skipped: true },
  ];
  assert.deepEqual(stageLatency({ pipeline: { calls } }), { extract: 10, retrieve: 5, rerank: 10 });
});

test('score: accuracy, false-"Recalled" rate, missed recalls, confusion and latency', () => {
  const rows = [
    row('a', 'recalled', 'recalled', { expectedRecordId: 'r1', matchedRecordId: 'r1', latency: { extract: 10, rerank: 20 }, totalMs: 40 }),
    row('b', 'recalled', 'check', { totalMs: 20 }),
    row('c', 'recalled', 'no_recall'),
    row('d', 'recalled', 'recalled', { expectedRecordId: 'r1', matchedRecordId: 'r2' }),
    row('e', 'not_affected', 'recalled'),
    row('f', 'no_recall', 'no_recall', { latency: { extract: 30 } }),
    row('g', 'check', 'check'),
    row('h', 'check', 'not_affected'),
  ];
  const s = score(rows);
  assert.equal(s.cases, 8);
  assert.equal(s.correct, 4);
  assert.equal(s.accuracy, 0.5);
  assert.equal(s.falseRecalled, 1);
  assert.equal(s.falseRecalledRate, 0.25); // 1 of 4 non-recalled cases
  assert.deepEqual(s.falseRecalledIds, ['e']);
  assert.equal(s.missedRecalls, 1); // "check" is not a miss, "no_recall" is
  assert.deepEqual(s.missedRecallIds, ['c']);
  assert.equal(s.recallsCaught, 2);
  assert.equal(s.recallsSentToCheck, 1);
  assert.deepEqual(s.wrongRecordIds, ['d']);
  assert.equal(s.confusion.recalled.check, 1);
  assert.equal(s.confusion.check.not_affected, 1);
  assert.equal(s.meanLatencyMs.extract, 20);
  assert.equal(s.meanLatencyMs.rerank, 20);
  assert.equal(s.meanLatencyMs.vision, null);
  assert.equal(s.meanLatencyMs.total, 7.5);
  assert.equal(s.byGroup.g.accuracy, 0.5);
});

test('score handles an empty run and formatSummary labels mock results', () => {
  const s = score([]);
  assert.equal(s.accuracy, null);
  assert.equal(s.falseRecalledRate, null);
  const text = formatSummary(score([row('a', 'recalled', 'recalled')]), { mode: 'mock', thinking: 'off' });
  assert.match(text, /MOCK/);
  assert.match(text, /Accuracy \(4-way\)\s+100\.0 %/);
  assert.match(text, /False "Recalled" rate\s+n\/a/);
});

test('parseArgs validates --mode and --thinking', () => {
  assert.deepEqual(parseArgs(['--thinking', 'on', '--mode', 'mock']).thinking, 'on');
  assert.deepEqual(parseArgs(['--only', 'c01,c02']).only, ['c01', 'c02']);
  assert.throws(() => parseArgs(['--thinking', 'maybe']), /on or off/);
  assert.throws(() => parseArgs(['--mode', 'prod']), /auto, mock or live/);
  assert.throws(() => parseArgs(['--bogus']), /Unknown/);
});

test('eval set: 30 labelled cases, the agreed mix, every case cites a real agency notice', () => {
  const { cases } = readJson('../eval/cases.json');
  const { records } = readJson('../eval/recalls.json');
  const ids = new Set(records.map((r) => r.id));
  assert.equal(cases.length, 30);
  assert.equal(new Set(cases.map((c) => c.id)).size, 30);
  const count = (k, v) => cases.filter((c) => c[k] === v).length;
  assert.deepEqual([count('group', 'recall'), count('group', 'near_miss'), count('group', 'unrelated'), count('group', 'ambiguous')], [12, 6, 6, 6]);
  for (const c of cases) {
    assert.ok(LABELS.includes(c.expected), c.id);
    assert.ok(c.input.length > 5, c.id);
    if (c.group === 'unrelated') {
      assert.equal(c.expected, 'no_recall');
      continue;
    }
    assert.ok(ids.has(c.expectedRecordId), `${c.id} -> ${c.expectedRecordId}`);
    assert.match(c.source.url, /^https:\/\/(www\.cpsc\.gov|www\.fda\.gov|static\.nhtsa\.gov)\//, c.id);
    assert.ok(Object.keys(c.source.identifiers).length, c.id);
  }
  for (const r of records) {
    assert.equal(r.sample, false);
    assert.equal(r.urlIsIndex, false);
    for (const k of ['brands', 'products', 'models', 'upcs', 'lots', 'sizes']) assert.ok(Array.isArray(r[k]), `${r.id}.${k}`);
    assert.ok(r.title && r.hazard && r.remedy && r.recallDate && r.searchText, r.id);
  }
});

test('runEval runs the whole set offline in mock mode', async () => {
  const r = await runEval({ mode: 'mock', env: {} });
  assert.equal(r.mode, 'mock');
  assert.equal(r.thinking, 'off');
  assert.equal(r.rows.length, 30);
  assert.equal(r.summary.errors.length, 0);
  assert.ok(r.summary.accuracy > 0 && r.summary.accuracy <= 1);
  // Unrelated products must never be flagged by the mock either.
  assert.equal(r.summary.byGroup.unrelated.correct, 6);
  // --thinking on reaches the Nemotron system prompt as /think.
  const client = createMockClient();
  const systems = [];
  const chat = client.chat.bind(client);
  client.chat = (req) => {
    if (req.task === 'rerank') systems.push(req.messages[0].content);
    return chat(req);
  };
  const on = await runEval({ mode: 'mock', thinking: 'on', env: {}, only: ['c01'], client });
  assert.equal(on.thinking, 'on');
  assert.equal(on.rows.length, 1);
  assert.ok(systems.length && systems.every((m) => m.endsWith('/think')));
});
