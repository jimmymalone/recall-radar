// Deterministic, rule-based product extractor.
// Used by the MOCK Token Factory client to stand in for the extraction LLM in tests/demo mode.
// It is intentionally simple: the real extraction in LIVE mode is done by a Nebius-hosted LLM.

const SKIP =
  /(sub\s*-?total|^\s*total|grand total|order total|\btax\b|shipping|delivery|deliver(ed|s)? to|arriving|payment|visa|mastercard|amex|debit|credit card|change due|balance|thank you|receipt|cashier|register|store\s*#|order\s*(#|number|placed|confirmation)|tracking|qty\s*:?\s*\d+\s*$|items? in this order|view or manage|^\s*sold by|^\s*hello|^\s*hi\b|^\s*dear|your order|^\s*sample\b|^\s*-+\s*$|returns?\b.*days|^\s*date\s*:)/i;

const CATS = [
  ['vehicle', /\b(car seat|booster seat|vehicle|tire|airbag)\b/i],
  ['baby', /\b(infant|baby|sleeper|bassinet|stroller|crib|teether|pacifier|high ?chair|bouncer|toddler)\b/i],
  ['drug', /\b(acetaminophen|ibuprofen|tablets?|capsules?|syrup|suspension|eye drops?|mg\b|ointment|cough|allergy)\b/i],
  ['device', /\b(oximeter|thermometer|blood pressure|monitor|glucose|nebulizer|hearing aid)\b/i],
  ['food', /\b(butter|spinach|formula|cereal|snack|cheese|milk|bread|chicken|salad|cookies?|chocolate|juice|sauce|oz\b)\b/i],
  ['appliance', /\b(kettle|heater|lamp|light|charger|battery|fan|blender|toaster|cooker|fryer|dryer|iron|power bank)\b/i],
  ['toy', /\b(toy|magnet|building set|blocks|doll|puzzle|game)\b/i],
];

const titleCase = (s) => s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());

export function guessCategory(s) {
  for (const [cat, re] of CATS) if (re.test(s)) return cat;
  return 'other';
}

export function extractLine(rawLine) {
  let line = rawLine.replace(/\t/g, ' ').trim();
  if (line.length < 4 || SKIP.test(line)) return null;
  if (/^[\s$€£\d.,:\-x*#]+$/i.test(line)) return null; // prices / numbers only
  if (/^\s*\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b/.test(line)) return null; // date/time header lines

  const out = { name: '', brand: null, model: null, size: null, upc: null, lot: null, date: null, quantity: 1 };

  const q = line.match(/^\s*(?:[-*•]\s*)?(\d{1,2})\s*[x×@]\s+/i);
  if (q) {
    out.quantity = Number(q[1]);
    line = line.slice(q[0].length);
  }
  line = line.replace(/^\s*[-*•]\s*/, '');

  const take = (re, key, group = 1) => {
    const m = line.match(re);
    if (m) {
      out[key] = m[group].trim();
      line = line.replace(m[0], ' ');
    }
  };
  take(/\b(?:upc|barcode|gtin)\s*[:#]?\s*(\d{8,14})\b/i, 'upc');
  if (!out.upc) take(/\b(\d{12,14})\b/, 'upc');
  take(/\b(?:lot|batch)\s*(?:#|no\.?|code|:)?\s*:?\s*([A-Z0-9][A-Z0-9\-]{2,})/i, 'lot');
  take(/\b(?:model|mdl|item model)\s*(?:#|no\.?|number|:)?\s*:?\s*([A-Z0-9][A-Z0-9\-./]{1,})/i, 'model');
  take(/\b(?:exp(?:iry|ires)?|best by|use by|bb|purchased)\s*:?\s*(\d{1,4}[\/\-.]\d{1,2}(?:[\/\-.]\d{2,4})?)/i, 'date');
  if (!out.model) take(/\b([A-Z]{2,5}-[A-Z0-9]*\d[A-Z0-9]*)\b/, 'model');

  const size = line.match(/\b(\d+(?:\.\d+)?)\s?(fl\.?\s?oz|oz|lbs?|kg|g|ml|l|ct|count|pk|in)\b\.?/i);
  if (size) out.size = `${size[1]} ${size[2].toLowerCase().replace(/\s+/g, ' ')}`;

  line = line
    .replace(/[$€£]\s?\d[\d,]*\.\d{2}\b/g, ' ')
    .replace(/\b\d[\d,]*\.\d{2}\s*[A-Z]?\s*$/g, ' ')
    .replace(/\s+[—–|]\s*$/g, ' ')
    .replace(/[,;:|—–]+\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+[,—–-]\s+(?=$)/, '')
    .trim()
    .replace(/[,—–\-]+$/, '')
    .trim();
  if (line.length < 3) return null;

  const words = line.split(/\s+/);
  out.brand = titleCase(words[0].replace(/[^\w&'-]/g, ''));
  out.name = line === line.toUpperCase() ? titleCase(line) : line;
  out.category = guessCategory(rawLine);
  return out;
}

export function heuristicExtract(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(extractLine)
    .filter(Boolean);
}
