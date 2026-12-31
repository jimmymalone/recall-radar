// Headless test of the static GitHub Pages demo. Builds docs/ into a temp folder, serves it
// under /recall-radar/ (the sub-path GitHub Pages uses for a project site) with a plain static
// server, drives every input flow in Chromium, and checks that the page makes no request
// outside its own origin. Screenshots go to screens/04-06-static-demo-*.png.
// Exit code 1 on any failed check.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './playwright.mjs';
import { buildStatic } from './build-static.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const outDir = root + 'screens/';
mkdirSync(outDir, { recursive: true });

const site = mkdtempSync(path.join(os.tmpdir(), 'rr-static-'));
await buildStatic(site);

const PREFIX = '/recall-radar/';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith(PREFIX)) return res.writeHead(404).end();
  const rel = decodeURIComponent(url.pathname.slice(PREFIX.length)) || 'index.html';
  const file = path.resolve(site, rel);
  if (!file.startsWith(site + path.sep)) return res.writeHead(403).end();
  try {
    const body = readFileSync(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
const base = origin + PREFIX;

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const failures = [];
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`);
  if (!ok) failures.push(msg);
};
function watch(page) {
  const errors = [];
  const foreign = [];
  const notFound = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => !r.url().startsWith(origin) && !r.url().startsWith('data:') && !r.url().startsWith('blob:') && foreign.push(r.url()));
  page.on('response', (r) => r.status() >= 400 && notFound.push(`${r.status()} ${r.url()}`));
  return { errors, foreign, notFound };
}
const badges = (page) => page.$$eval('.item .badge', (b) => b.map((x) => x.textContent));

try {
  // ---- Mobile: paste-text flow ----
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const w = watch(page);
  await page.goto(base);
  const banner = await page.textContent('#demo-banner');
  check(await page.isVisible('#demo-banner'), 'demo banner is visible');
  check(banner.includes('Demo mode: sample data, AI steps replayed from recorded mock output'), 'banner states demo mode, sample data and recorded mock output');
  await page.click('#sample-text');
  await page.waitForFunction(() => document.querySelector('#order-text').value.includes('Brightnest'));
  await page.screenshot({ path: outDir + '04-static-demo-home-mobile.png' });
  await page.click('#check-btn');
  await page.waitForSelector('#results:not([hidden]) .item');
  const s1 = await badges(page);
  check(s1.length === 4, `order text: 4 products checked (got ${s1.length})`);
  check(s1.filter((s) => s === 'Recalled').length === 2, 'order text: 2 flagged as Recalled');
  check(s1.includes('Check needed'), 'order text: one needs a label check');
  check((await page.locator('.sample-tag').count()) > 0, 'matches are labelled as SAMPLE records');
  check((await page.locator('table.evidence').count()) >= 3, 'evidence tables rendered');
  await page.evaluate(() => document.querySelector('#results').scrollIntoView());
  await page.screenshot({ path: outDir + '05-static-demo-results-mobile.png' });
  await page.click('#save-all');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('recallRadar.watchlist.v1') || '[]').length);
  check(saved === 4, `watchlist saved 4 items (got ${saved})`);

  // ---- Photo flow (recorded transcription) ----
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('#tab-photo');
  check((await page.textContent('#photo-hint')).includes('recorded mock output'), 'photo hint explains the recorded transcription');
  await page.click('#sample-photo');
  await page.waitForSelector('#photo-preview:not([hidden])');
  await page.click('#check-btn');
  await page.waitForFunction(() => document.querySelector('#data-note').textContent.includes('read from your photo'));
  const s3 = await badges(page);
  check(s3.length >= 1 && s3.includes('Recalled'), `photo flow finds a recalled item (${s3.join(', ')})`);
  await page.click('#how summary');
  check((await page.textContent('#how-body')).includes('Nemotron'), '"How this was checked" lists the Nemotron re-rank model');

  // ---- Bad input gets the server's error message ----
  await page.click('#tab-list');
  await page.fill('#list-text', ' ');
  await page.click('#check-btn');
  check(await page.isVisible('#form-error'), 'empty list shows a form error');

  check(w.errors.length === 0, `no console errors${w.errors.length ? ': ' + w.errors.join(' | ') : ''}`);
  check(w.foreign.length === 0, `no requests outside the page origin${w.foreign.length ? ': ' + w.foreign.join(' ') : ''}`);
  check(w.notFound.length === 0, `no failed requests${w.notFound.length ? ': ' + w.notFound.join(' ') : ''}`);
  await ctx.close();

  // ---- Desktop: list flow + watchlist re-check ----
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  const p2 = await ctx2.newPage();
  const w2 = watch(p2);
  await p2.goto(base);
  await p2.click('#tab-list');
  await p2.click('#sample-list');
  await p2.waitForFunction(() => document.querySelector('#list-text').value.includes('TinyTrek'));
  await p2.click('#check-btn');
  await p2.waitForSelector('#results:not([hidden]) .item');
  const s2 = await badges(p2);
  check(s2.length === 5 && s2.includes('Not affected'), `list flow: 5 products incl. "Not affected" (${s2.join(', ')})`);
  await p2.click('#save-all');
  await p2.click('#recheck');
  await p2.waitForSelector('#busy', { state: 'hidden' });
  check((await p2.locator('#watchlist .watch-item').count()) === 5, 'watchlist re-check lists 5 items');
  const [dl] = await Promise.all([p2.waitForEvent('download'), p2.click('#remind-weekly')]);
  const icsText = readFileSync(await dl.path(), 'utf8');
  check(dl.suggestedFilename().endsWith('.ics') && icsText.includes('RRULE:FREQ=WEEKLY') && icsText.includes('URL:' + base),
    `"Remind me to recheck weekly" downloads a weekly .ics linking back to the app (${dl.suggestedFilename()})`);
  await p2.click('#how summary');
  await p2.screenshot({ path: outDir + '06-static-demo-desktop.png', fullPage: true });
  check(w2.errors.length === 0 && w2.foreign.length === 0, 'desktop: no console errors or foreign requests');
  await ctx2.close();
} catch (e) {
  failures.push(e.message);
  console.error(e);
} finally {
  await browser.close();
  server.close();
  rmSync(site, { recursive: true, force: true });
}

console.log(failures.length ? `\nSTATIC SMOKE FAILED (${failures.length})` : '\nSTATIC SMOKE PASSED — screenshots in screens/');
process.exit(failures.length ? 1 : 0);
