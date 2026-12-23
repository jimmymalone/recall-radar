import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareFields } from '../src/pipeline/evidence.js';
import { loadSampleRecords } from '../src/data/store.js';

const recs = Object.fromEntries(loadSampleRecords().map((r) => [r.id, r]));
const field = (ev, f) => ev.fields.find((x) => x.field === f)?.status;

test('brand + name + model match is strong evidence', () => {
  const ev = compareFields({ name: 'Brightnest CloudRest Inclined Sleeper', brand: 'Brightnest', model: 'bn-is210' }, recs['cpsc:SAMPLE-27-001']);
  assert.equal(field(ev, 'brand'), 'match');
  assert.equal(field(ev, 'model'), 'match');
  assert.ok(ev.strongId);
  assert.ok(ev.score >= 0.8);
});

test('missing identifier is "unknown", not a match', () => {
  const ev = compareFields({ name: 'Kettlewise ProBoil Electric Kettle', brand: 'Kettlewise' }, recs['cpsc:SAMPLE-27-002']);
  assert.equal(field(ev, 'model'), 'unknown');
  assert.equal(ev.strongId, false);
});

test('a lot code outside the recalled lots is a mismatch', () => {
  const ev = compareFields({ name: 'Sunny Acres Creamy Peanut Butter', brand: 'Sunny Acres', lot: 'SA9999Z' }, recs['openfda-food:F-SAMPLE-0101-2027']);
  assert.equal(field(ev, 'lot'), 'mismatch');
  assert.equal(ev.identifierMismatch, true);
  assert.ok(ev.score < 0.4);
});

test('UPC match works with or without leading zeros; other brands are capped', () => {
  const r = recs['cpsc:SAMPLE-27-004'];
  const ev = compareFields({ name: 'night light', brand: 'Other', upc: '0999990000208' }, r);
  assert.equal(field(ev, 'upc'), 'match');
  const ev2 = compareFields({ name: 'Glow Buddy Night Light', brand: 'Othercorp' }, r);
  assert.equal(field(ev2, 'brand'), 'mismatch');
  assert.ok(ev2.score <= 0.25);
});

test('"all lots" recalls count as a lot match; size mismatch lowers the score', () => {
  const ev = compareFields({ name: 'ClearView Lubricant Eye Drops', brand: 'ClearView', size: '30 mL' }, recs['openfda-drug:D-SAMPLE-0202-2027']);
  assert.equal(field(ev, 'lot'), 'match');
  assert.equal(field(ev, 'size'), 'mismatch');
});

test('partial model prefix is reported as partial', () => {
  const ev = compareFields({ name: 'Kettlewise kettle', brand: 'Kettlewise', model: 'KW-1700BX' }, recs['cpsc:SAMPLE-27-002']);
  assert.equal(field(ev, 'model'), 'partial');
});
