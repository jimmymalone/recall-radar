// Renders the SAMPLE receipt (data/sample/receipt-transcription.sample.txt) to a PNG for demos
// and for testing the vision model in LIVE mode. Output: public/samples/receipt-sample.png
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from './playwright.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const text = readFileSync(root + 'data/sample/receipt-transcription.sample.txt', 'utf8').trimEnd();
const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const html = `<!doctype html><html><body style="margin:0;background:#cfc8bb;display:flex;justify-content:center;padding:30px">
<pre style="background:#fbfaf6;padding:28px 26px;font:15px/1.55 'DejaVu Sans Mono',Consolas,monospace;color:#222;
box-shadow:0 4px 14px rgba(0,0,0,.25);transform:rotate(-1.2deg);margin:0">${esc(text)}</pre></body></html>`;

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 620, height: 360 }, deviceScaleFactor: 1.5 });
await page.setContent(html);
mkdirSync(root + 'public/samples', { recursive: true });
await page.screenshot({ path: root + 'public/samples/receipt-sample.png', fullPage: true });
await browser.close();
console.log('wrote public/samples/receipt-sample.png');
