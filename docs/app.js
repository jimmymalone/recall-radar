// Recall Radar frontend — vanilla JS, no build step, no external requests.

import { buildRecheckIcs, appUrlFrom, ICS_FILENAME } from './ics.js';

const $ = (sel, el = document) => el.querySelector(sel);
const WATCH_KEY = 'recallRadar.watchlist.v1';

const STATUS = {
  recalled: { label: 'Recalled', cls: 'st-recalled' },
  possible: { label: 'Check needed', cls: 'st-possible' },
  not_affected: { label: 'Not affected', cls: 'st-notaffected' },
  clear: { label: 'No recall found', cls: 'st-clear' },
};
const FIELD_LABEL = { brand: 'Brand', name: 'Product', model: 'Model', upc: 'UPC', lot: 'Lot / batch', size: 'Size' };
const FIELD_STATUS = {
  match: ['✓', 'Matches'],
  partial: ['≈', 'Partly matches'],
  mismatch: ['✗', 'Does not match'],
  unknown: ['?', 'Not known — check your product'],
};

let activeTab = 'text';
let photoDataUrl = null;
let lastReport = null;
let samples = null;

// ---------- helpers ----------
function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) n.append(c);
  return n;
}

async function api(path, body) {
  // Static demo (docs/): src/demo/browser.js installs RR_API, which runs the pipeline in the page.
  if (window.RR_API) return window.RR_API(path, body);
  const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const pct = (x) => `${Math.round(x * 100)}%`;
const fmtDate = (s) => (s ? new Date(s).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '');

// ---------- tabs ----------
function selectTab(name, focus = false) {
  activeTab = name;
  for (const t of document.querySelectorAll('[role="tab"]')) {
    const on = t.dataset.tab === name;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    if (on && focus) t.focus();
    $('#' + t.getAttribute('aria-controls')).hidden = !on;
  }
}
document.querySelectorAll('[role="tab"]').forEach((t, i, all) => {
  t.addEventListener('click', () => selectTab(t.dataset.tab));
  t.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (d) selectTab(all[(i + d + all.length) % all.length].dataset.tab, true);
  });
});

// ---------- photo ----------
async function fileToDataUrl(file, max = 1600) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}
function showPhoto(url) {
  photoDataUrl = url;
  const img = $('#photo-preview');
  img.src = url;
  img.hidden = false;
}
$('#photo').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (!f) return;
  try {
    showPhoto(await fileToDataUrl(f));
  } catch {
    showError('Could not read that image. Try a JPEG or PNG.');
  }
});

// ---------- samples ----------
async function getSamples() {
  samples ||= await api('/api/samples');
  return samples;
}
$('#sample-text').addEventListener('click', async () => ($('#order-text').value = (await getSamples()).orderText));
$('#sample-list').addEventListener('click', async () => ($('#list-text').value = (await getSamples()).listText));
$('#sample-photo').addEventListener('click', async () => {
  const blob = await (await fetch((await getSamples()).receiptImage)).blob();
  showPhoto(await fileToDataUrl(blob));
});

// ---------- check ----------
function showError(msg) {
  const e = $('#form-error');
  e.textContent = msg;
  e.hidden = !msg;
}
function setBusy(b) {
  $('#busy').hidden = !b;
  $('#check-btn').disabled = b;
  $('#recheck').disabled = b;
}

async function runCheck(input) {
  showError('');
  setBusy(true);
  try {
    const report = await api('/api/check', input);
    lastReport = report;
    renderReport(report);
    updateWatchFromReport(report);
    $('#results').hidden = false;
    $('#results-title').focus?.();
    $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    showError(e.message);
  } finally {
    setBusy(false);
  }
}

$('#check-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (activeTab === 'text') {
    const text = $('#order-text').value.trim();
    if (!text) return showError('Paste some order or receipt text first.');
    runCheck({ text });
  } else if (activeTab === 'list') {
    const text = $('#list-text').value.trim();
    if (!text) return showError('Type at least one product.');
    runCheck({ text });
  } else {
    if (!photoDataUrl) return showError('Choose a photo first.');
    runCheck({ image: photoDataUrl });
  }
});

// ---------- render ----------
function renderEvidence(evidence) {
  const rows = evidence.map((f) => {
    const [icon, text] = FIELD_STATUS[f.status] || ['', f.status];
    return el('tr', { class: `ev-${f.status}` },
      el('th', { scope: 'row', text: FIELD_LABEL[f.field] || f.field }),
      el('td', { text: f.productValue ?? '—' }),
      el('td', { text: f.recallValue ?? '—' }),
      el('td', {}, el('span', { 'aria-hidden': 'true', class: 'ev-icon', text: icon }), el('span', { class: 'ev-text', text })));
  });
  return el('div', { class: 'table-wrap' },
    el('table', { class: 'evidence' },
      el('caption', { text: 'Evidence: which details matched the official record' }),
      el('thead', {}, el('tr', {}, el('th', { scope: 'col', text: 'Field' }), el('th', { scope: 'col', text: 'Yours' }), el('th', { scope: 'col', text: 'Recall record' }), el('th', { scope: 'col', text: 'Result' }))),
      el('tbody', {}, rows)));
}

function renderMatch(m) {
  const box = el('article', { class: `match ${STATUS[m.status]?.cls || ''}` });
  const add = (...nodes) => box.append(...nodes.filter(Boolean));
  add(
    el('h4', { text: m.title }),
    el('p', { class: 'meta' },
      `${m.agency}${m.recallDate ? ' · ' + fmtDate(m.recallDate) : ''}${m.classification ? ' · ' + m.classification : ''}`),
    m.sample ? el('p', { class: 'sample-tag', text: 'SAMPLE RECORD — fictional, for demonstration only. Not a real recall.' }) : null,
    el('div', { class: 'conf' },
      el('label', { for: `conf-${m.id}`, text: `Match confidence ${pct(m.confidence)}` }),
      el('meter', { id: `conf-${m.id}`, min: '0', max: '1', low: '0.4', high: '0.75', optimum: '1', value: String(m.confidence) })),
  );
  if (m.status !== 'not_affected') {
    add(
      el('h5', { text: 'Why it matters' }), el('p', { text: m.whyItMatters || '—' }),
      el('h5', { text: 'What to do' }), el('p', { text: m.whatToDo || '—' }),
      m.remedyIsGeneric ? el('p', { class: 'muted small', text: 'General guidance: this agency does not publish a remedy field. Follow the firm’s notice.' }) : null,
    );
    if (m.checkNext?.length) box.append(el('h5', { text: 'Check next' }), el('ul', {}, m.checkNext.map((t) => el('li', { text: t }))));
  } else {
    box.append(el('p', { text: 'A recall exists for this product line, but an identifier you gave (such as the lot or model) is not on the recalled list. Double-check the label.' }));
  }
  box.append(renderEvidence(m.evidence));
  const link = el('a', { href: m.sourceUrl, target: '_blank', rel: 'noopener noreferrer', text: m.sourceUrlIsIndex ? 'Agency recall page' : 'Official source record' });
  box.append(el('p', { class: 'source' }, link,
    m.sourceUrlIsIndex ? el('span', { class: 'muted small', text: ' (sample records link to the agency index, not a record)' }) : null,
    el('span', { class: 'muted small', text: ` · ${m.explanationSource === 'model' ? 'Explained by the AI model from this record' : 'Text from the official record'}` })));
  return box;
}

function renderItem(it, idx) {
  const node = $('#item-tpl').content.firstElementChild.cloneNode(true);
  const st = STATUS[it.status];
  node.classList.add(st.cls);
  $('.badge', node).textContent = st.label;
  $('.badge', node).classList.add(st.cls);
  $('.headline', node).textContent = it.headline;
  const facts = $('.product-facts', node);
  for (const k of ['brand', 'model', 'size', 'lot', 'upc', 'date']) {
    if (it.product[k]) facts.append(el('div', {}, el('dt', { text: FIELD_LABEL[k] || 'Date' }), el('dd', { text: it.product[k] })));
  }
  const matches = $('.matches', node);
  it.matches.forEach((m) => matches.append(renderMatch(m)));
  if (!it.matches.length) {
    matches.append(el('p', { class: 'muted', text: 'No matching recall in the records searched. This is not a guarantee: recalls are added every week. Save it to your watchlist to re-check later.' }));
    if (it.related?.length) {
      matches.append(el('p', { class: 'small' }, 'Same brand, different product: ',
        ...it.related.map((r, i) => [i ? ', ' : '', el('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer', text: r.title })])));
    }
  }
  const warn = $('.warnings', node);
  it.warnings.forEach((w) => warn.append(el('li', { text: w })));
  const btn = $('.save-one', node);
  btn.addEventListener('click', () => {
    addToWatch([it]);
    btn.textContent = 'Saved ✓';
    btn.disabled = true;
  });
  node.dataset.index = idx;
  return node;
}

function renderReport(r) {
  const s = r.summary;
  const summary = $('#summary');
  summary.replaceChildren(
    el('li', { class: 'chip st-recalled' }, el('strong', { text: String(s.recalled) }), ' recalled'),
    el('li', { class: 'chip st-possible' }, el('strong', { text: String(s.possible) }), ' need a check'),
    el('li', { class: 'chip st-notaffected' }, el('strong', { text: String(s.notAffected) }), ' not affected'),
    el('li', { class: 'chip st-clear' }, el('strong', { text: String(s.clear) }), ' no recall found'),
  );
  $('#data-note').textContent =
    `Checked ${s.checked} product${s.checked === 1 ? '' : 's'} against ${s.recordsSearched} ${r.data.mode === 'sample' ? 'SAMPLE' : 'official'} recall records.` +
    (r.transcript ? ' Receipt text was read from your photo.' : '');
  $('#items').replaceChildren(...r.items.map(renderItem));
  if (!r.items.length) $('#items').append(el('li', { class: 'muted', text: 'No products were found in that input. Try one product per line.' }));
  $('#disclaimer').textContent = r.disclaimer;

  const how = $('#how-body');
  how.replaceChildren(
    el('p', { text: `Client: ${r.pipeline.clientMode === 'mock' ? 'MOCK (demo mode, no real model calls)' : 'Nebius Token Factory (live)'} · total ${r.pipeline.totalMs} ms` }),
    el('div', { class: 'table-wrap' }, el('table', { class: 'calls' },
      el('thead', {}, el('tr', {}, ['Stage', 'Role', 'Model', 'Time'].map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, r.pipeline.calls.map((c) => el('tr', {},
        el('td', { text: c.stage }), el('td', { text: c.role }), el('td', {}, el('code', { text: c.model })),
        el('td', { text: c.skipped ? 'skipped (no plausible candidates)' : `${c.ms} ms` })))))),
  );
  if (r.transcript) how.append(el('h5', { text: 'Text read from the photo' }), el('pre', { text: r.transcript }));
}

// ---------- watchlist ----------
const keyOf = (p) => [p.brand, p.name, p.model, p.lot].map((x) => (x || '').toLowerCase().trim()).join('|');
function loadWatch() {
  try {
    return JSON.parse(localStorage.getItem(WATCH_KEY)) || [];
  } catch {
    return [];
  }
}
function saveWatch(list) {
  localStorage.setItem(WATCH_KEY, JSON.stringify(list));
  renderWatch();
}
function addToWatch(items) {
  const list = loadWatch();
  const now = new Date().toISOString();
  for (const it of items) {
    const k = keyOf(it.product);
    const existing = list.find((w) => w.key === k);
    if (existing) Object.assign(existing, { lastStatus: it.status, lastCheckedAt: now });
    else list.push({ key: k, product: it.product, addedAt: now, lastCheckedAt: now, lastStatus: it.status });
  }
  saveWatch(list);
}
function updateWatchFromReport(r) {
  const list = loadWatch();
  if (!list.length) return;
  const now = new Date().toISOString();
  let changed = false;
  for (const it of r.items) {
    const w = list.find((x) => x.key === keyOf(it.product));
    if (w) {
      if (w.lastStatus !== it.status) w.changed = true;
      Object.assign(w, { lastStatus: it.status, lastCheckedAt: now });
      changed = true;
    }
  }
  if (changed) saveWatch(list);
}
function renderWatch() {
  const list = loadWatch();
  $('#watch-empty').hidden = list.length > 0;
  $('#recheck').disabled = !list.length;
  $('#remind-weekly').disabled = !list.length;
  $('#watchlist').replaceChildren(
    ...list.map((w, i) => {
      const st = STATUS[w.lastStatus] || STATUS.clear;
      const rm = el('button', { type: 'button', class: 'link-btn danger', 'aria-label': `Remove ${w.product.name}`, text: 'Remove' });
      rm.addEventListener('click', () => {
        const l = loadWatch();
        l.splice(i, 1);
        saveWatch(l);
      });
      return el('li', { class: 'watch-item' },
        el('span', { class: `badge ${st.cls}`, text: st.label }),
        el('span', { class: 'watch-name' }, el('strong', { text: w.product.name }),
          el('span', { class: 'muted small', text: ` · checked ${fmtDate(w.lastCheckedAt)}${w.changed ? ' · status changed' : ''}` })),
        rm);
    }));
}
$('#save-all').addEventListener('click', () => lastReport && addToWatch(lastReport.items));
$('#recheck').addEventListener('click', () => {
  const list = loadWatch();
  if (list.length) runCheck({ items: list.map((w) => w.product) });
});
$('#remind-weekly').addEventListener('click', () => {
  const ics = buildRecheckIcs({ appUrl: appUrlFrom(location.href), items: loadWatch() });
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = el('a', { href: url, download: ICS_FILENAME, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$('#clear-watch').addEventListener('click', () => {
  if (confirm('Remove all saved products from this browser?')) saveWatch([]);
});

// ---------- boot ----------
(async function boot() {
  renderWatch();
  try {
    const st = await api('/api/status');
    if (st.banner) {
      $('#demo-banner strong').textContent = st.banner.title;
      $('#demo-banner-text').textContent = ' ' + st.banner.detail;
      $('#demo-banner').hidden = false;
    }
    if (st.staticDemo) {
      $('#photo-hint').textContent =
        'Demo: your photo stays in this browser, and any photo is read as the sample receipt (recorded mock output).';
      return;
    }
    const parts = [];
    if (st.demo) parts.push('No Nebius API key is set, so the AI steps are simulated by a deterministic mock.');
    if (st.data.mode === 'sample') parts.push('Recall records are SAMPLE data with fictional brands — they are not real recalls.');
    if (parts.length) {
      $('#demo-banner-text').textContent = ' ' + parts.join(' ');
      $('#demo-banner').hidden = false;
    }
  } catch {
    /* status is informational only */
  }
})();
