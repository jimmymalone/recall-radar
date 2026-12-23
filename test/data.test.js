import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSampleRecords, loadRecords, queryTimeRecords } from '../src/data/store.js';
import { extractLots, extractUpcs, extractModels, normalizeOpenFda, normalizeCpsc } from '../src/data/normalize.js';
import { cpscUrl, openFdaUrl, nhtsaUrl, fetchOpenFda, fetchCpsc, fetchNhtsaByVehicle, buildLiveRecords } from '../src/data/live.js';
import { fakeFetch } from './helpers.js';

test('sample records load from all three agencies and are flagged as samples', () => {
  const recs = loadSampleRecords();
  assert.equal(recs.length, 14);
  assert.ok(recs.every((r) => r.sample === true && r.urlIsIndex === true));
  assert.deepEqual([...new Set(recs.map((r) => r.source))].sort(),
    ['cpsc', 'nhtsa', 'openfda-device', 'openfda-drug', 'openfda-food']);
  assert.ok(recs.every((r) => r.id && r.title && r.url.startsWith('https://') && r.searchText));
});

test('CPSC normaliser splits models, UPCs and derives brands from title and firm', () => {
  const r = loadSampleRecords().find((x) => x.id === 'cpsc:SAMPLE-27-001');
  assert.deepEqual(r.models, ['BN-IS200', 'BN-IS210']);
  assert.deepEqual(r.upcs, ['999990000017', '999990000024']);
  assert.ok(r.brands.includes('Brightnest'));
  assert.equal(r.recallDate, '2026-10-08');
  assert.match(r.remedy, /refund/i);
});

test('openFDA normaliser extracts lots, UPCs, models and all-lots flags', () => {
  const recs = loadSampleRecords();
  const pb = recs.find((x) => x.id === 'openfda-food:F-SAMPLE-0101-2027');
  assert.deepEqual(pb.lots, ['SA2611A', 'SA2611B']);
  assert.deepEqual(pb.upcs, ['999990001012']);
  assert.equal(pb.recallDate, '2026-11-26');
  assert.equal(pb.remedyIsGeneric, true);
  assert.equal(recs.find((x) => x.id === 'openfda-drug:D-SAMPLE-0202-2027').allLots, true);
  assert.deepEqual(recs.find((x) => x.source === 'openfda-device').models, ['PC-60']);
});

test('code parsers on messy real-world-style strings', () => {
  assert.deepEqual(extractLots('Lot #: 21A345, 21A346 and Exp 2027'), ['21A345', '21A346']);
  assert.deepEqual(extractLots('Batch numbers 7781; best by 2027'), ['7781']);
  assert.deepEqual(extractLots('Sell by 12/12/2026'), []);
  assert.deepEqual(extractUpcs('UPC 0 12345 67890 5, UPC: 123456789012'), ['012345678905', '123456789012']);
  assert.deepEqual(extractModels('Model numbers AB-1, AB-2 and AB-3'), ['AB-1', 'AB-2', 'AB-3']);
});

test('live (non-sample) records link to the source record, not an index', () => {
  const r = normalizeOpenFda({ recall_number: 'F-0001-2026', product_description: 'Acme Beans, 15 oz', reason_for_recall: 'x', report_date: '20260101' }, 'food');
  assert.equal(r.sample, false);
  assert.match(r.url, /api\.fda\.gov\/food\/enforcement\.json\?search=recall_number/);
  const c = normalizeCpsc({ RecallNumber: '26001', Title: 'Acme Recalls Things', URL: 'https://www.cpsc.gov/Recalls/2026/x' });
  assert.equal(c.url, 'https://www.cpsc.gov/Recalls/2026/x');
  assert.equal(c.urlIsIndex, false);
});

test('live fetchers build the documented public API URLs', () => {
  const since = new Date('2026-01-01T00:00:00Z');
  assert.equal(cpscUrl(since), 'https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=2026-01-01');
  assert.equal(
    openFdaUrl('drug', { since, until: new Date('2026-12-31T00:00:00Z'), skip: 1000 }),
    'https://api.fda.gov/drug/enforcement.json?search=report_date:[20260101+TO+20261231]&limit=1000&skip=1000'
  );
  assert.equal(nhtsaUrl({ make: 'Zephyr', model: 'Aria', modelYear: 2025 }), 'https://api.nhtsa.gov/recalls/recallsByVehicle?make=Zephyr&model=Aria&modelYear=2025');
});

test('openFDA fetcher paginates and treats 404 as "no results"', async () => {
  const row = { recall_number: 'F-1', product_description: 'Acme Beans', reason_for_recall: 'x', report_date: '20260101' };
  const page1 = { meta: { results: { total: 1500 } }, results: Array(1000).fill(row) };
  const page2 = { meta: { results: { total: 1500 } }, results: Array(500).fill(row) };
  const f = fakeFetch([{ body: page1 }, { body: page2 }]);
  const out = await fetchOpenFda('food', { since: new Date('2026-01-01'), fetchImpl: f });
  assert.equal(out.length, 1500);
  assert.equal(f.calls.length, 2);
  const none = await fetchOpenFda('food', { since: new Date('2026-01-01'), fetchImpl: fakeFetch([{ status: 404, body: {} }]) });
  assert.deepEqual(none, []);
});

test('CPSC and NHTSA fetchers normalise responses; buildLiveRecords survives a failing source', async () => {
  const cp = await fetchCpsc({ since: new Date('2026-01-01'), fetchImpl: fakeFetch([{ body: [{ RecallNumber: '1', Title: 'Acme Recalls X' }] }]) });
  assert.equal(cp[0].id, 'cpsc:1');
  const nh = await fetchNhtsaByVehicle({ make: 'A', model: 'B', modelYear: 2025, fetchImpl: fakeFetch([{ body: { results: [{ NHTSACampaignNumber: '25V001000', Make: 'ACME', Model: 'B', ReportReceivedDate: '01/02/2025' }] } }]) });
  assert.equal(nh[0].recallDate, '2025-02-01');
  assert.match(nh[0].url, /nhtsaId=25V001000/);
  const f = fakeFetch([{ status: 500, body: 'down' }]);
  const res = await buildLiveRecords({ since: new Date('2026-01-01'), fetchImpl: f, log: () => {} });
  assert.equal(res.records.length, 0);
  assert.equal(res.errors.length, 4);
});

test('live mode without a cache explains how to build it; query-time NHTSA is live-only', async () => {
  assert.throws(() => loadRecords({ mode: 'live', liveCachePath: 'data/cache/does-not-exist.json' }), /npm run fetch:live/);
  const p = { name: 'Zephyr Aria 2025', brand: 'Zephyr', model: 'Aria', category: 'vehicle' };
  assert.deepEqual(await queryTimeRecords(p, { mode: 'sample' }), []);
  const f = fakeFetch([{ body: { results: [{ NHTSACampaignNumber: 'X1', Make: 'ZEPHYR', Model: 'ARIA' }] } }]);
  const got = await queryTimeRecords(p, { mode: 'live', fetchImpl: f });
  assert.equal(got[0].id, 'nhtsa:X1');
  assert.match(f.calls[0].url, /modelYear=2025/);
});
