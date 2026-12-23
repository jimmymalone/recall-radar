import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseJsonLoose, cosine, tokens, mapLimit, normCode } from '../src/util.js';

test('parseJsonLoose handles think blocks, fences and prose', () => {
  assert.deepEqual(parseJsonLoose('<think>hmm {"x":2}</think>\n{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonLoose('Here:\n```json\n{"b":[1,2]}\n```'), { b: [1, 2] });
  assert.deepEqual(parseJsonLoose('Sure! {"c":true} hope that helps'), { c: true });
  assert.deepEqual(parseJsonLoose('[1,2]'), [1, 2]);
  assert.equal(parseJsonLoose('no json here'), null);
  assert.equal(parseJsonLoose(null), null);
});

test('cosine, tokens, normCode basics', () => {
  assert.equal(cosine([1, 0], [1, 0]), 1);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([0, 0], [1, 1]), 0);
  assert.deepEqual(tokens('The ProBoil 1.7 L Kettle!'), ['proboil', '1.7', 'l', 'kettle']);
  assert.equal(normCode(' bn-is 210 '), 'BNIS210');
});

test('mapLimit preserves order and bounds concurrency', async () => {
  let live = 0, peak = 0;
  const out = await mapLimit([5, 1, 3, 2], 2, async (x) => {
    live++; peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, x));
    live--;
    return x * 10;
  });
  assert.deepEqual(out, [50, 10, 30, 20]);
  assert.ok(peak <= 2);
});
