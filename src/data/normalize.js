// Normalisers: turn raw records from each official source into one common RecallRecord shape.
// The same functions are used for the SAMPLE fixtures and for LIVE API responses.
//
// RecallRecord = {
//   id, source, agency, country, title, brands[], products[{name, model}], models[], upcs[],
//   lots[], allLots, sizes[], hazard, remedy, remedyIsGeneric, classification, recallDate,
//   url, urlIsIndex, sample, searchText
// }

const SIZE_RE = /\b\d+(?:\.\d+)?\s?(?:fl\.?\s?oz|oz|lbs?|kg|g|ml|mL|L|ct|count)\b/g;
const CORP_RE = /\b(inc|llc|ltd|co|corp|corporation|company|gmbh|plc|pty|limited)\b\.?/gi;
// First words too common to stand alone as a brand ("Little" Sprout, "Sunny" Acres, ...).
const GENERIC_WORDS = new Set(('the baby home foods food products medical toys lighting appliances farms nutrition pharma care eye ' +
  'motors juvenile little sunny green first best great happy good pure natural fresh golden royal american national ' +
  'united global premier quality simply smart safe kids family organic').split(' '));

export const AGENCY_INDEX = {
  cpsc: 'https://www.cpsc.gov/Recalls',
  'openfda-food': 'https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts',
  'openfda-drug': 'https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts',
  'openfda-device': 'https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfRES/res.cfm',
  nhtsa: 'https://www.nhtsa.gov/recalls',
};

const uniq = (arr) => [...new Set(arr.filter(Boolean).map((s) => String(s).trim()).filter(Boolean))];

export function cleanCompany(name) {
  return String(name || '')
    .replace(/\(sample\)/gi, '')
    .replace(CORP_RE, '')
    .replace(/[.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Brand candidates from company names: full cleaned name + distinctive first word. */
function brandsFrom(...names) {
  const out = [];
  for (const n of names) {
    const c = cleanCompany(n);
    if (!c) continue;
    out.push(c);
    const words = c.split(' ');
    if (words.length > 2) out.push(words.slice(0, 2).join(' '));
    if (words[0].length >= 4 && !GENERIC_WORDS.has(words[0].toLowerCase())) out.push(words[0]);
  }
  return uniq(out);
}

function splitCodes(s) {
  return uniq(String(s || '').split(/[,;]|\s+and\s+|\s*\/\s*(?=[A-Z])/i).map((x) => x.trim()));
}

export function extractUpcs(text) {
  const out = [];
  const re = /\bUPC[s]?\s*(?:code)?\s*[:#]?\s*((?:\d[\s-]?){11,13}\d)/gi;
  let m;
  while ((m = re.exec(text))) out.push(m[1].replace(/\D/g, ''));
  return uniq(out);
}

export function extractLots(codeInfo) {
  const s = String(codeInfo || '');
  const out = [];
  const seg = s.match(/\b(?:lot|batch)(?:\s*(?:codes?|numbers?|nos?\.?|#))?\s*:?\s*([^;]+)/i);
  if (seg) {
    for (const t of seg[1].split(/[,\s]+/)) {
      if (/^(and|&|exp|best|use|by)$/i.test(t)) break;
      if (/^[A-Z0-9][A-Z0-9-]{2,}$/i.test(t) && /\d/.test(t) && !/^(19|20)\d\d$/.test(t)) out.push(t.toUpperCase());
    }
  }
  return uniq(out);
}

export function extractModels(text) {
  const out = [];
  const re = /\bmodel(?:s| numbers?| no\.?|#)?\s*:?\s*([A-Z0-9][A-Z0-9\-./]+(?:\s*(?:,|and)\s*[A-Z0-9][A-Z0-9\-./]+)*)/gi;
  let m;
  while ((m = re.exec(text))) out.push(...splitCodes(m[1]).map((x) => x.replace(/[.,]$/, '')).filter((x) => /\d/.test(x)));
  return uniq(out);
}

const sizesIn = (...texts) => uniq(texts.flatMap((t) => String(t || '').match(SIZE_RE) || []));

/** The text a record is embedded and searched by. Exported so hand-built records (eval/recalls.json) match. */
export function searchText(r) {
  return [r.title, r.brands.join(' '), r.products.map((p) => `${p.name} ${p.model || ''}`).join(' '), r.models.join(' '), r.hazard]
    .join(' | ')
    .replace(/\(sample\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function finish(r) {
  r.searchText = searchText(r);
  return r;
}

const ymd = (s) => (/^\d{8}$/.test(s || '') ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);

// ---------- CPSC (saferproducts.gov RestWebServices/Recall) ----------
export function normalizeCpsc(raw, { sample = false } = {}) {
  const titleBrand = (raw.Title || '').match(/^(.+?)\s+Recalls?\b/i)?.[1];
  const companies = [...(raw.Manufacturers || []), ...(raw.Importers || []), ...(raw.Distributors || [])].map((c) => c.Name);
  const products = (raw.Products || []).map((p) => ({ name: p.Name, model: p.Model || null }));
  const models = uniq((raw.Products || []).flatMap((p) => splitCodes(p.Model)));
  const url = raw.URL || null;
  return finish({
    id: `cpsc:${raw.RecallNumber || raw.RecallID}`,
    source: 'cpsc',
    agency: 'US Consumer Product Safety Commission (CPSC)',
    country: 'US',
    title: raw.Title,
    brands: uniq([...(titleBrand ? [cleanCompany(titleBrand)] : []), ...brandsFrom(...companies)]),
    products,
    models,
    upcs: uniq((raw.ProductUPCs || []).map((u) => String(u.UPC).replace(/\D/g, ''))),
    lots: [],
    allLots: false,
    sizes: sizesIn(...products.map((p) => p.name)),
    hazard: (raw.Hazards || []).map((h) => h.Name).join(' ') || raw.Description || '',
    remedy: (raw.Remedies || []).map((h) => h.Name).join(' ') || '',
    remedyType: (raw.RemedyOptions || []).map((o) => o.Option).join(', ') || null,
    remedyIsGeneric: false,
    classification: null,
    recallDate: raw.RecallDate ? raw.RecallDate.slice(0, 10) : null,
    url: url || AGENCY_INDEX.cpsc,
    urlIsIndex: sample || !url,
    sample,
  });
}

// ---------- openFDA enforcement (food / drug / device) ----------
const FDA_GENERIC_REMEDY = {
  food: 'Do not eat it. Throw it away or return it to the place of purchase for a refund.',
  drug: 'Stop using it and ask a pharmacist or doctor about a replacement. Return it to the place of purchase.',
  device: 'Stop relying on it and contact the manufacturer or your healthcare provider for instructions.',
};

export function normalizeOpenFda(raw, kind, { sample = false } = {}) {
  const desc = raw.product_description || '';
  const firstClause = desc.split(/[,;]/)[0].trim();
  const firstWord = firstClause.split(/\s+/)[0] || '';
  const brandNames = raw.openfda?.brand_name || [];
  const brands = uniq([
    ...brandsFrom(raw.recalling_firm),
    ...brandNames.map(cleanCompany),
    ...(/^[A-Z][A-Za-z'&-]{3,}$/.test(firstWord) ? [firstWord] : []),
  ]);
  const models = extractModels(desc);
  const codeInfo = `${raw.code_info || ''} ${raw.more_code_info || ''}`;
  const source = `openfda-${kind}`;
  const apiUrl = `https://api.fda.gov/${kind}/enforcement.json?search=recall_number:"${encodeURIComponent(raw.recall_number || '')}"`;
  return finish({
    id: `${source}:${raw.recall_number}`,
    source,
    agency: `US Food and Drug Administration (openFDA ${kind} enforcement)`,
    country: 'US',
    title: `${firstClause} — ${raw.reason_for_recall || 'recall'}`.slice(0, 200),
    brands,
    products: [{ name: firstClause, model: models[0] || null }],
    models,
    upcs: extractUpcs(`${desc} ${codeInfo}`),
    lots: extractLots(codeInfo),
    allLots: /\ball lots\b/i.test(codeInfo),
    sizes: sizesIn(desc),
    hazard: raw.reason_for_recall || '',
    remedy: FDA_GENERIC_REMEDY[kind] || '',
    remedyType: null,
    remedyIsGeneric: true,
    classification: raw.classification || null,
    status: raw.status || null,
    recallDate: ymd(raw.report_date) || ymd(raw.recall_initiation_date),
    url: sample ? AGENCY_INDEX[source] : apiUrl,
    urlIsIndex: sample,
    sample,
  });
}

// ---------- NHTSA recalls API ----------
function dmy(s) {
  const m = String(s || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

export function normalizeNhtsa(raw, { sample = false } = {}) {
  const titleCase = (s) => String(s || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  const isSeat = /child seat|booster/i.test(raw.Component || '');
  const name = `${titleCase(raw.Make)} ${raw.Model}${isSeat ? ' car seat' : ''}${raw.ModelYear && !isSeat ? ` (${raw.ModelYear})` : ''}`;
  const camp = raw.NHTSACampaignNumber;
  return finish({
    id: `nhtsa:${camp}`,
    source: 'nhtsa',
    agency: 'US National Highway Traffic Safety Administration (NHTSA)',
    country: 'US',
    title: `${name}: ${raw.Component}`,
    brands: uniq([titleCase(raw.Make), ...brandsFrom(raw.Manufacturer)]),
    products: [{ name, model: raw.Model }],
    models: uniq([raw.Model]),
    upcs: [],
    lots: [],
    allLots: false,
    sizes: [],
    hazard: [raw.Summary, raw.Consequence].filter(Boolean).join(' '),
    remedy: raw.Remedy || '',
    remedyType: null,
    remedyIsGeneric: false,
    classification: raw.Component || null,
    modelYear: raw.ModelYear || null,
    recallDate: dmy(raw.ReportReceivedDate),
    url: sample ? AGENCY_INDEX.nhtsa : `https://www.nhtsa.gov/recalls?nhtsaId=${encodeURIComponent(camp)}`,
    urlIsIndex: sample,
    sample,
  });
}
