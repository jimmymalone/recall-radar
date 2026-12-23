import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingest, InputError, LIMITS } from '../src/pipeline/ingest.js';

test('text input is trimmed and normalised', () => {
  const r = ingest({ text: '  a\r\nb  ' });
  assert.deepEqual([r.kind, r.text], ['text', 'a\nb']);
});

test('image input must be a supported data URL within size limits', () => {
  const r = ingest({ image: 'data:image/png;base64,iVBORw0KGgo=' });
  assert.equal(r.kind, 'image');
  assert.equal(r.image.mime, 'image/png');
  assert.throws(() => ingest({ image: 'data:image/gif;base64,AAAA' }), InputError);
  assert.throws(() => ingest({ image: 'https://example.com/x.png' }), InputError);
  const big = 'data:image/jpeg;base64,' + 'A'.repeat(Math.ceil((LIMITS.imageBytes + 10) * 4 / 3));
  assert.throws(() => ingest({ image: big }), /too large/);
});

test('saved items bypass text parsing; empty and oversize input rejected', () => {
  assert.equal(ingest({ items: [{ name: 'Kettle' }] }).kind, 'items');
  assert.throws(() => ingest({ items: [{ nope: 1 }] }), InputError);
  assert.throws(() => ingest({}), (e) => e instanceof InputError && e.status === 400);
  assert.throws(() => ingest({ text: '   ' }), InputError);
  assert.throws(() => ingest({ text: 'x'.repeat(LIMITS.textChars + 1) }), /too long/);
});
