// Headless smoke test: boots the server in MOCK + SAMPLE mode, drives the text-paste flow in
// Chromium and writes screenshots to screens/. Exit code 1 on any failed check.
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './playwright.mjs';
import { createEngine } from '../src/engine.js';
import { createServer } from '../src/server.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const outDir = root + 'screens/';
mkdirSync(outDir, { recursive: true });

const engine = await createEngine({ env: {} }); // force MOCK client regardless of NEBIUS_API_KEY
const server = createServer(engine, { log: () => {}, rateMax: 1000 });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) failures.push(msg);
};

try {
  // ---- Mobile: paste-text flow ----
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(base + '/');
  await page.waitForSelector('#demo-banner:not([hidden])');
  check(await page.isVisible('#demo-banner'), 'demo-mode banner is visible');
  await page.click('#sample-text');
  await page.waitForFunction(() => document.querySelector('#order-text').value.includes('Brightnest'));
  await page.screenshot({ path: outDir + '01-home-mobile.png' });

  await page.click('#check-btn');
  await page.waitForSelector('#results:not([hidden]) .item');
  const statuses = await page.$$eval('.item .badge', (b) => b.map((x) => x.textContent));
  check(statuses.length === 4, `4 products checked (got ${statuses.length})`);
  check(statuses.filter((s) => s === 'Recalled').length === 2, '2 flagged as Recalled');
  check(statuses.includes('Check needed'), 'one needs a label check');
  check((await page.locator('.sample-tag').count()) > 0, 'matches are labelled as SAMPLE records');
  check((await page.locator('table.evidence').count()) >= 3, 'evidence tables rendered');
  check((await page.locator('meter').count()) >= 3, 'confidence meters rendered');
  await page.locator('.item').first().scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector('#results').scrollIntoView());
  await page.screenshot({ path: outDir + '02-results-mobile.png' });

  await page.click('#save-all');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('recallRadar.watchlist.v1') || '[]').length);
  check(saved === 4, `watchlist saved 4 items to localStorage (got ${saved})`);
  check(!(await page.locator('.match').first().innerText()).includes('null'), 'no stray "null" text in match cards');
  check(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
  await ctx.close();

  // ---- Desktop: list flow + watchlist re-check ----
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
  const p2 = await ctx2.newPage();
  await p2.goto(base + '/');
  await p2.click('#tab-list');
  await p2.click('#sample-list');
  await p2.waitForFunction(() => document.querySelector('#list-text').value.includes('TinyTrek'));
  await p2.click('#check-btn');
  await p2.waitForSelector('#results:not([hidden]) .item');
  const s2 = await p2.$$eval('.item .badge', (b) => b.map((x) => x.textContent));
  check(s2.includes('Not affected'), `list flow shows a "Not affected" item (${s2.join(', ')})`);
  await p2.click('#save-all');
  await p2.click('#recheck');
  await p2.waitForSelector('#busy', { state: 'hidden' });
  await p2.waitForSelector('#watchlist .watch-item');
  check((await p2.locator('#watchlist .watch-item').count()) === 5, 'watchlist lists 5 saved items after re-check');
  const [dl] = await Promise.all([p2.waitForEvent('download'), p2.click('#remind-weekly')]);
  const icsText = readFileSync(await dl.path(), 'utf8');
  check(dl.suggestedFilename().endsWith('.ics') && icsText.includes('RRULE:FREQ=WEEKLY') && icsText.includes('URL:' + base + '/'),
    `"Remind me to recheck weekly" downloads a weekly .ics linking back to the app (${dl.suggestedFilename()})`);
  await p2.click('#how summary');
  await p2.screenshot({ path: outDir + '03-desktop-list-watchlist.png', fullPage: true });
  await ctx2.close();
} catch (e) {
  failures.push(e.message);
  console.error(e);
} finally {
  await browser.close();
  server.close();
}

console.log(failures.length ? `\nSMOKE FAILED (${failures.length})` : '\nSMOKE PASSED — screenshots in screens/');
process.exit(failures.length ? 1 : 0);
