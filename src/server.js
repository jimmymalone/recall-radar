// Recall Radar HTTP server (Node built-ins only).
// Serves the static frontend and a small JSON API. All Nebius Token Factory calls happen here,
// so the API key never reaches the browser.

import './load-env.js';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { createEngine } from './engine.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicDir = path.join(root, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
};

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': isJson ? 'application/json; charset=utf-8' : headers['Content-Type'] || 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Request too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Tiny per-IP rate limiter for /api/check (protects the Nebius quota on a public demo).
function rateLimiter({ windowMs = 60000, max = 20 } = {}) {
  const hits = new Map();
  return (ip) => {
    const now = Date.now();
    const arr = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    arr.push(now);
    hits.set(ip, arr);
    return arr.length <= max;
  };
}

function loadSamples() {
  const read = (f) => readFileSync(path.join(root, 'data/sample', f), 'utf8');
  return {
    orderText: read('order-email.sample.txt'),
    listText: 'TinyTrek Fold&Go stroller, model TT-FG3\nSafeHold SH-CV100 convertible car seat\nPlayPal MagnaBuild 64-piece magnet set\nHearthCo ceramic space heater model HC-1600\nGreenLeaf organic baby spinach 5 oz',
    receiptImage: '/samples/receipt-sample.png',
  };
}

export function createServer(engine, { log = console.log, rateMax = Number(process.env.RR_RATE_LIMIT || 20) } = {}) {
  const allow = rateLimiter({ max: rateMax });
  const samples = loadSamples();

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/healthz') return send(res, 200, { ok: true });
      if (url.pathname === '/api/status' && req.method === 'GET') return send(res, 200, engine.status());
      if (url.pathname === '/api/samples' && req.method === 'GET') return send(res, 200, samples);

      if (url.pathname === '/api/check') {
        if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
        const ip = req.socket.remoteAddress || 'unknown';
        if (!allow(ip)) return send(res, 429, { error: 'Too many checks. Please wait a minute.' });
        const raw = await readBody(req, config.server.maxBodyBytes);
        let input;
        try {
          input = JSON.parse(raw || '{}');
        } catch {
          return send(res, 400, { error: 'Body must be JSON.' });
        }
        const report = await engine.check(input);
        return send(res, 200, report);
      }

      if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');

      // Static files
      const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const file = path.resolve(publicDir, rel);
      if (!file.startsWith(publicDir + path.sep)) return send(res, 403, 'Forbidden');
      try {
        const body = await readFile(file);
        return send(res, 200, body, {
          'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'public, max-age=300',
        });
      } catch {
        return send(res, 404, 'Not found');
      }
    } catch (e) {
      const status = e.status && e.status < 500 ? e.status : 500;
      if (status === 500) log(`[server] ${req.method} ${url.pathname} failed: ${e.message}`);
      return send(res, status, { error: status === 500 ? 'The check failed. Please try again.' : e.message });
    }
  });
}

async function main() {
  const log = (m) => console.log(m);
  const engine = await createEngine({ log });
  const st = engine.status();
  if (st.demo) {
    log('[server] DEMO MODE: NEBIUS_API_KEY is not set, using the deterministic mock Token Factory client.');
  }
  if (st.data.mode === 'sample') log('[server] Using SAMPLE recall records (not real recalls).');
  const server = createServer(engine, { log });
  server.listen(config.server.port, config.server.host, () => {
    log(`[server] Recall Radar on http://localhost:${config.server.port}`);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((e) => {
    console.error(`[server] failed to start: ${e.message}`);
    process.exit(1);
  });
}
