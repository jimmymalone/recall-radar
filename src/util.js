// Small shared helpers (no dependencies).

const STOP = new Set(
  'the a an and or of for with to in on by at from new pack pcs ct count each item qty x'.split(' ')
);

export function normText(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9.\- ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokens(s) {
  return normText(s)
    .split(/[\s\-]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t && !STOP.has(t));
}

/** Normalise a model/lot/UPC code for comparison: uppercase alnum only. */
export function normCode(s) {
  return String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** FNV-1a 32-bit hash. */
export function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Parse JSON out of an LLM reply. Handles <think>…</think> blocks (Nemotron reasoning),
 * ```json fences, and leading/trailing prose. Returns null if nothing parses.
 */
export function parseJsonLoose(text) {
  if (text == null) return null;
  let s = String(text).replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  try {
    return JSON.parse(s);
  } catch {}
  for (const [open, close] of [['{', '}'], ['[', ']']]) {
    const i = s.indexOf(open);
    const j = s.lastIndexOf(close);
    if (i !== -1 && j > i) {
      try {
        return JSON.parse(s.slice(i, j + 1));
      } catch {}
    }
  }
  return null;
}

/** Run async fn over items with limited concurrency, preserving order. */
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

export const clamp01 = (x) => Math.max(0, Math.min(1, x));
