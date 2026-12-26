// Stage 1 — INGEST: validate and normalise the user's input (text, receipt photo, or saved items).

export class InputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InputError';
    this.status = 400;
  }
}

export const LIMITS = { textChars: 20000, imageBytes: 6 * 1024 * 1024, items: 100 };

const IMAGE_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/;

export function ingest(input = {}) {
  const { text, image, items } = input;

  if (Array.isArray(items) && items.length) {
    if (items.length > LIMITS.items) throw new InputError(`Too many items (max ${LIMITS.items}).`);
    const clean = items.filter((i) => i && typeof i.name === 'string' && i.name.trim());
    if (!clean.length) throw new InputError('Saved items need at least a name.');
    return { kind: 'items', items: clean, text: null, image: null };
  }

  if (typeof image === 'string' && image) {
    const m = image.match(IMAGE_RE);
    if (!m) throw new InputError('Photo must be a PNG, JPEG or WebP data URL.');
    const bytes = Math.floor((m[2].replace(/\s/g, '').length * 3) / 4);
    if (bytes > LIMITS.imageBytes) throw new InputError('Photo is too large (max 6 MB). Try a smaller photo.');
    return { kind: 'image', image: { dataUrl: image, mime: m[1], bytes }, text: null, items: null };
  }

  if (typeof text === 'string' && text.trim()) {
    const t = text.replace(/\r\n/g, '\n').trim();
    if (t.length > LIMITS.textChars) throw new InputError(`Text is too long (max ${LIMITS.textChars} characters).`);
    return { kind: 'text', text: t, image: null, items: null };
  }

  throw new InputError('Paste some text, add a receipt photo, or type a list of products.');
}
