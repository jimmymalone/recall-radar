// Deterministic field-level evidence between an extracted product and a recall record.
// This is what makes a match explainable: the UI shows exactly which fields matched.
// Confidence is anchored on this evidence; the LLM verdict can only nudge it.

import { normCode, tokens, clamp01 } from '../util.js';

const stripZeros = (s) => normCode(s).replace(/^0+/, '');

function normSize(s) {
  const m = String(s || '').toLowerCase().match(/(\d+(?:\.\d+)?)\s*(fl\.?\s?oz|oz|lbs?|kg|g|ml|l|ct|count|pk|in)\b/);
  if (!m) return null;
  const unit = m[2].replace(/\s|\./g, '').replace(/^lbs$/, 'lb').replace(/^count$/, 'ct');
  return `${Number(m[1])}${unit}`;
}

function nameOverlap(productName, recall) {
  const brandToks = new Set(recall.brands.flatMap(tokens));
  const p = new Set(tokens(productName).filter((t) => !brandToks.has(t)));
  let best = 0;
  let bestName = null;
  for (const prod of recall.products) {
    const r = new Set(tokens(prod.name).filter((t) => !brandToks.has(t)));
    if (!p.size || !r.size) continue;
    let inter = 0;
    for (const t of p) if (r.has(t)) inter++;
    const score = inter / Math.min(p.size, r.size);
    if (score > best) {
      best = score;
      bestName = prod.name;
    }
  }
  return { score: best, recallName: bestName };
}

/**
 * @returns {{fields: Array<{field,status,productValue,recallValue}>, score:number, strongId:boolean, identifierMismatch:boolean}}
 */
export function compareFields(product, recall) {
  const fields = [];
  let score = 0;
  let strongId = false;
  let identifierMismatch = false;
  const add = (field, status, productValue, recallValue) =>
    fields.push({ field, status, productValue: productValue ?? null, recallValue: recallValue ?? null });

  // Brand
  const pBrand = normCode(product.brand);
  const nameCode = normCode(product.name);
  const brandHit = recall.brands.find((b) => {
    const nb = normCode(b);
    return nb && (nb === pBrand || (nb.length >= 4 && nameCode.includes(nb)));
  });
  let brandStatus = 'unknown';
  if (brandHit) {
    brandStatus = 'match';
    score += 0.2;
  } else if (pBrand && recall.brands.length) {
    brandStatus = 'mismatch';
  }
  add('brand', brandStatus, product.brand, recall.brands.join(', ') || null);

  // Product name
  const { score: ov, recallName } = nameOverlap(product.name, recall);
  score += 0.25 * ov;
  add('name', ov >= 0.5 ? 'match' : ov >= 0.25 ? 'partial' : 'mismatch', product.name, recallName || recall.title);

  // Model number
  if (product.model && recall.models.length) {
    const pm = normCode(product.model);
    const exact = recall.models.find((m) => normCode(m) === pm);
    const partial = !exact && recall.models.find((m) => {
      const rm = normCode(m);
      return Math.min(rm.length, pm.length) >= 4 && (rm.startsWith(pm) || pm.startsWith(rm));
    });
    if (exact) {
      score += 0.4;
      strongId = true;
      add('model', 'match', product.model, exact);
    } else if (partial) {
      score += 0.2;
      add('model', 'partial', product.model, partial);
    } else {
      score -= 0.4;
      identifierMismatch = true;
      add('model', 'mismatch', product.model, recall.models.join(', '));
    }
  } else if (recall.models.length) {
    add('model', 'unknown', null, recall.models.join(', '));
  }

  // UPC
  if (product.upc && recall.upcs.length) {
    const hit = recall.upcs.find((u) => stripZeros(u) === stripZeros(product.upc));
    if (hit) {
      score += 0.55;
      strongId = true;
      add('upc', 'match', product.upc, hit);
    } else {
      score -= 0.3;
      identifierMismatch = true;
      add('upc', 'mismatch', product.upc, recall.upcs.join(', '));
    }
  } else if (recall.upcs.length) {
    add('upc', 'unknown', null, recall.upcs.join(', '));
  }

  // Lot / batch code
  if (product.lot && recall.lots.length) {
    const pl = normCode(product.lot);
    const hit = recall.lots.find((l) => normCode(l) === pl);
    if (hit) {
      score += 0.3;
      strongId = true;
      add('lot', 'match', product.lot, hit);
    } else {
      score -= 0.35;
      identifierMismatch = true;
      add('lot', 'mismatch', product.lot, recall.lots.join(', '));
    }
  } else if (recall.allLots) {
    score += 0.25;
    strongId = true;
    add('lot', 'match', product.lot || '(any lot)', 'all lots');
  } else if (recall.lots.length) {
    add('lot', 'unknown', null, recall.lots.join(', '));
  }

  // Size
  const ps = normSize(product.size || product.name);
  const rs = recall.sizes.map(normSize).filter(Boolean);
  if (ps && rs.length) {
    if (rs.includes(ps)) {
      score += 0.05;
      add('size', 'match', product.size, recall.sizes.join(', '));
    } else {
      score -= 0.1;
      add('size', 'mismatch', product.size, recall.sizes.join(', '));
    }
  }

  // A different brand can only match on an exact UPC.
  if (brandStatus === 'mismatch' && !fields.some((f) => f.field === 'upc' && f.status === 'match')) {
    score = Math.min(score, 0.25);
  }

  return { fields, score: clamp01(score), strongId, identifierMismatch, brandMatch: brandStatus === 'match', nameScore: ov };
}
