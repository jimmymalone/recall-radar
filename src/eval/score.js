// Accuracy scorer for the labelled eval set (eval/cases.json). Pure functions, no I/O.

export const LABELS = ['recalled', 'check', 'not_affected', 'no_recall'];
export const STAGES = ['vision', 'extract', 'retrieve', 'rerank'];

// Pipeline item status -> eval label.
const STATUS_TO_LABEL = { recalled: 'recalled', possible: 'check', not_affected: 'not_affected', clear: 'no_recall' };
const SEVERITY = ['recalled', 'possible', 'not_affected', 'clear'];

/**
 * One case line can yield 0..n extracted products. The verdict is the most severe item status
 * (a user reading the report would act on that one); no products at all counts as "no_recall".
 */
export function verdictFromReport(report) {
  const statuses = (report?.items || []).map((i) => i.status);
  const worst = SEVERITY.find((s) => statuses.includes(s)) || 'clear';
  return STATUS_TO_LABEL[worst];
}

/** Top match id for the item that produced the verdict (for "right record" checks). */
export function topMatchId(report) {
  const items = report?.items || [];
  for (const s of SEVERITY) {
    const it = items.find((i) => i.status === s);
    if (it) return it.matches[0]?.id ?? null;
  }
  return null;
}

/** Sum call latency by stage for one report. */
export function stageLatency(report) {
  const out = {};
  for (const c of report?.pipeline?.calls || []) {
    if (c.skipped) continue;
    out[c.stage] = (out[c.stage] || 0) + (c.ms || 0);
  }
  return out;
}

const round = (x, d = 3) => (x == null || Number.isNaN(x) ? null : Math.round(x * 10 ** d) / 10 ** d);

/**
 * @param rows [{id, group, expected, predicted, expectedRecordId?, matchedRecordId?, latency:{stage:ms}, totalMs, error?}]
 */
export function score(rows) {
  const n = rows.length;
  const correct = rows.filter((r) => r.predicted === r.expected).length;
  const notRecalled = rows.filter((r) => r.expected !== 'recalled');
  const falseRecalled = notRecalled.filter((r) => r.predicted === 'recalled');
  const trueRecalls = rows.filter((r) => r.expected === 'recalled');
  // A missed recall tells the owner they are fine: "not affected" or "no recall" on a recalled item.
  const missed = trueRecalls.filter((r) => r.predicted === 'not_affected' || r.predicted === 'no_recall');
  const flaggedRecalled = rows.filter((r) => r.predicted === 'recalled');
  const wrongRecord = flaggedRecalled.filter((r) => r.expected === 'recalled' && r.expectedRecordId && r.matchedRecordId !== r.expectedRecordId);

  const confusion = Object.fromEntries(LABELS.map((e) => [e, Object.fromEntries(LABELS.map((p) => [p, 0]))]));
  for (const r of rows) if (confusion[r.expected] && r.predicted in confusion[r.expected]) confusion[r.expected][r.predicted]++;

  const byGroup = {};
  for (const r of rows) {
    const g = (byGroup[r.group] ||= { n: 0, correct: 0 });
    g.n++;
    if (r.predicted === r.expected) g.correct++;
  }
  for (const g of Object.values(byGroup)) g.accuracy = round(g.correct / g.n);

  const meanLatencyMs = {};
  for (const s of [...STAGES, 'total']) {
    const vals = rows.map((r) => (s === 'total' ? r.totalMs : r.latency?.[s])).filter((v) => typeof v === 'number');
    meanLatencyMs[s] = vals.length ? round(vals.reduce((a, b) => a + b, 0) / vals.length, 1) : null;
  }

  return {
    cases: n,
    correct,
    accuracy: n ? round(correct / n) : null,
    falseRecalled: falseRecalled.length,
    falseRecalledRate: notRecalled.length ? round(falseRecalled.length / notRecalled.length) : null,
    falseRecalledIds: falseRecalled.map((r) => r.id),
    trueRecalls: trueRecalls.length,
    missedRecalls: missed.length,
    missedRecallIds: missed.map((r) => r.id),
    recallsCaught: trueRecalls.filter((r) => r.predicted === 'recalled').length,
    recallsSentToCheck: trueRecalls.filter((r) => r.predicted === 'check').length,
    wrongRecordIds: wrongRecord.map((r) => r.id),
    errors: rows.filter((r) => r.error).map((r) => r.id),
    byGroup,
    confusion,
    meanLatencyMs,
  };
}

const pad = (s, w) => String(s).padEnd(w);
const pct = (x) => (x == null ? 'n/a' : `${(x * 100).toFixed(1)} %`);

/** Plain-text table for the terminal. */
export function formatSummary(s, { mode, thinking } = {}) {
  const lines = [];
  lines.push(`Recall Radar eval — mode: ${mode}${thinking ? `, rerank thinking: ${thinking}` : ''}${mode === 'mock' ? ' (MOCK: deterministic stand-in models, not Nebius)' : ''}`);
  lines.push('');
  lines.push(`${pad('Metric', 32)}Value`);
  lines.push(`${pad('-'.repeat(30), 32)}${'-'.repeat(20)}`);
  lines.push(`${pad('Accuracy (4-way)', 32)}${pct(s.accuracy)}  (${s.correct}/${s.cases})`);
  lines.push(`${pad('False "Recalled" rate', 32)}${pct(s.falseRecalledRate)}  (${s.falseRecalled}/${s.cases - s.trueRecalls} non-recalled cases)`);
  lines.push(`${pad('Missed recalls', 32)}${s.missedRecalls}/${s.trueRecalls}  (told "not affected" or "no recall")`);
  lines.push(`${pad('Recalls caught / sent to check', 32)}${s.recallsCaught} / ${s.recallsSentToCheck}`);
  for (const st of [...STAGES, 'total']) {
    const v = s.meanLatencyMs[st];
    lines.push(`${pad(`Mean latency: ${st}`, 32)}${v == null ? '–' : `${v} ms`}`);
  }
  lines.push('');
  lines.push(`${pad('Group', 14)}${pad('Correct', 10)}Accuracy`);
  for (const [g, v] of Object.entries(s.byGroup)) lines.push(`${pad(g, 14)}${pad(`${v.correct}/${v.n}`, 10)}${pct(v.accuracy)}`);
  lines.push('');
  lines.push(`Confusion (rows = expected, cols = predicted)`);
  lines.push(`${pad('', 14)}${LABELS.map((l) => pad(l, 14)).join('')}`);
  for (const e of LABELS) lines.push(`${pad(e, 14)}${LABELS.map((p) => pad(s.confusion[e][p], 14)).join('')}`);
  if (s.falseRecalledIds.length) lines.push(`\nFalse "Recalled": ${s.falseRecalledIds.join(', ')}`);
  if (s.missedRecallIds.length) lines.push(`Missed recalls: ${s.missedRecallIds.join(', ')}`);
  if (s.wrongRecordIds.length) lines.push(`Recalled but matched the wrong record: ${s.wrongRecordIds.join(', ')}`);
  if (s.errors.length) lines.push(`Pipeline errors: ${s.errors.join(', ')}`);
  return lines.join('\n');
}
