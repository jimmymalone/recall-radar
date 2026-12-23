// Stage 2 — EXTRACT: receipt photo -> text (Nebius VLM), text -> structured products (Nebius LLM, JSON mode).
// Includes an anti-hallucination guard: identifiers (model/UPC/lot) that do not appear in the
// source text are removed, because a recall match must never rest on an invented code.

import { VISION_SYSTEM, EXTRACT_SYSTEM } from './prompts.js';
import { parseJsonLoose, normCode } from '../util.js';
import { guessCategory } from '../nebius/heuristic-extract.js';

const CATEGORIES = new Set(['baby', 'food', 'drug', 'device', 'vehicle', 'appliance', 'toy', 'other']);
const str = (v, max = 200) => (v == null || v === '' ? null : String(v).trim().slice(0, max) || null);

export function normalizeProduct(p, sourceText = null) {
  if (!p || typeof p !== 'object') return null;
  const name = str(p.name, 200);
  if (!name) return null;
  const out = {
    name,
    brand: str(p.brand, 80),
    model: str(p.model, 60),
    size: str(p.size, 40),
    upc: p.upc ? String(p.upc).replace(/\D/g, '').slice(0, 14) || null : null,
    lot: str(p.lot, 40),
    date: str(p.date, 30),
    category: CATEGORIES.has(p.category) ? p.category : guessCategory(name),
    quantity: Number.isInteger(p.quantity) && p.quantity > 0 ? Math.min(p.quantity, 999) : 1,
  };
  const dropped = [];
  if (sourceText != null) {
    const hay = normCode(sourceText);
    for (const k of ['model', 'upc', 'lot']) {
      if (out[k] && !hay.includes(normCode(out[k]))) {
        dropped.push(k);
        out[k] = null;
      }
    }
  }
  if (dropped.length) out.droppedFields = dropped;
  return out;
}

function dedupe(products) {
  const seen = new Set();
  return products.filter((p) => {
    const k = `${normCode(p.name)}|${normCode(p.model)}|${normCode(p.lot)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export async function extract(ingested, { client, models, roles }) {
  const calls = [];
  const timed = async (stage, role, fn) => {
    const t = Date.now();
    const r = await fn();
    calls.push({ stage, role, model: models[role], ms: Date.now() - t });
    return r;
  };

  if (ingested.kind === 'items') {
    return { products: dedupe(ingested.items.map((p) => normalizeProduct(p)).filter(Boolean)), transcript: null, calls };
  }

  let text = ingested.text;
  let transcript = null;
  if (ingested.kind === 'image') {
    const r = await timed('extract', 'vision', () =>
      client.chat({
        task: 'vision',
        model: models.vision,
        temperature: roles.vision.temperature,
        maxTokens: roles.vision.maxTokens,
        messages: [
          { role: 'system', content: VISION_SYSTEM },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Transcribe the purchased items on this receipt or label.' },
              { type: 'image_url', image_url: { url: ingested.image.dataUrl } },
            ],
          },
        ],
      })
    );
    transcript = String(r.content || '').trim();
    text = transcript;
  }

  const r = await timed('extract', 'extract', () =>
    client.chat({
      task: 'extract',
      model: models.extract,
      jsonMode: roles.extract.jsonMode,
      temperature: roles.extract.temperature,
      maxTokens: roles.extract.maxTokens,
      messages: [
        { role: 'system', content: EXTRACT_SYSTEM },
        { role: 'user', content: `Extract the products from this ${ingested.kind === 'image' ? 'receipt transcription' : 'text'}:\n<input>${text}</input>` },
      ],
    })
  );
  const parsed = parseJsonLoose(r.content);
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.products) ? parsed.products : [];
  const products = dedupe(list.map((p) => normalizeProduct(p, text)).filter(Boolean));
  return { products, transcript, calls, parseError: parsed == null };
}
