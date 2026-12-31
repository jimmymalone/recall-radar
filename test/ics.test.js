import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildRecheckIcs, icsEscape, icsFold, appUrlFrom, icsUtc, ICS_FILENAME } from '../public/ics.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const unfold = (s) => s.replace(/\r\n /g, '');
const APP = 'https://jimmymalone.github.io/recall-radar/';
const items = [{ product: { name: 'TinyTrek Stroller, model TT-200' } }, { product: { name: 'Glow; Heater' } }];

test('weekly recheck .ics is a valid calendar with one weekly event linking back to the app', () => {
  const now = new Date(2027, 0, 5, 14, 30);
  const ics = buildRecheckIcs({ appUrl: APP, items, now, uid: 'fixed@recall-radar' });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.doesNotMatch(ics.replace(/\r\n/g, ''), /\n/, 'every line ends in CRLF');
  const lines = unfold(ics).split('\r\n');
  assert.equal(lines.filter((l) => l === 'BEGIN:VEVENT').length, 1);
  assert.ok(lines.includes('RRULE:FREQ=WEEKLY;INTERVAL=1'));
  assert.ok(lines.includes(`URL:${APP}`));
  assert.ok(lines.includes('UID:fixed@recall-radar'));
  assert.ok(lines.includes('DTSTART:20270106T090000'), 'first reminder is the next day at 09:00 local');
  assert.ok(lines.includes('DTEND:20270106T091500'));
  assert.ok(lines.includes(`DTSTAMP:${icsUtc(now)}`));
  const desc = lines.find((l) => l.startsWith('DESCRIPTION:Recalls'));
  assert.ok(desc.includes('TinyTrek Stroller\\, model TT-200'));
  assert.ok(desc.includes('Glow\\; Heater'));
  assert.ok(desc.includes('Saved products (2):'));
  assert.ok(desc.endsWith(APP), 'description also carries the link');
  assert.ok(lines.includes('BEGIN:VALARM') && lines.includes('END:VALARM'));
});

test('.ics content lines are folded to 75 octets, including multi-byte text', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ product: { name: `Product ${i} — “ünïcode” name that is quite long` } }));
  const ics = buildRecheckIcs({ appUrl: APP, items: many, now: new Date(2027, 0, 1) });
  const enc = new TextEncoder();
  for (const l of ics.split('\r\n')) assert.ok(enc.encode(l).length <= 75, l);
  assert.ok(unfold(ics).includes('- and 10 more'), 'long watchlists are capped at 20 names');
  const long = 'X:' + 'é'.repeat(100);
  assert.equal(unfold(icsFold(long)), long);
});

test('.ics helpers: escaping, app URL and empty watchlist', () => {
  assert.equal(icsEscape('a\\b;c,d\ne'), 'a\\\\b\\;c\\,d\\ne');
  assert.equal(appUrlFrom('http://localhost:8787/?x=1#results'), 'http://localhost:8787/');
  assert.equal(appUrlFrom(`${APP}index.html#w`), `${APP}index.html`);
  const ics = buildRecheckIcs({ appUrl: APP, now: new Date(2027, 11, 31, 23) });
  assert.ok(unfold(ics).includes('DTSTART:20280101T090000'), 'rolls over the year');
  assert.ok(!unfold(ics).includes('Saved products'));
  assert.throws(() => buildRecheckIcs({}), /appUrl/);
  assert.match(ICS_FILENAME, /\.ics$/);
});

test('watchlist has the reminder button, wired to the .ics module (server UI and static demo share public/)', () => {
  const html = readFileSync(root + 'public/index.html', 'utf8');
  const app = readFileSync(root + 'public/app.js', 'utf8');
  assert.match(html, /id="remind-weekly"[^>]*>Remind me to recheck weekly</);
  assert.match(app, /from '\.\/ics\.js'/);
  assert.match(readFileSync(root + 'public/ics.js', 'utf8'), /^(?!.*\bimport\b)/s, 'ics.js has no imports');
});
