// Accuracy eval: run the full pipeline over eval/cases.json against the REAL recall notices in
// eval/recalls.json (offline, no agency API calls), then score the verdicts.
//
//   npm run eval                        # mock mode unless NEBIUS_API_KEY is set
//   npm run eval -- --mode live         # require NEBIUS_API_KEY (Nebius Token Factory)
//   npm run eval -- --thinking on       # Nemotron re-rank with /think (RR_RERANK_THINKING)
//
// Writes eval/results-<mode>.json (results-live-think-on.json when --thinking on in live mode).
import '../src/load-env.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { createMockClient } from '../src/nebius/mock.js';
import { createLiveClient } from '../src/nebius/client.js';
import { resolveModels } from '../src/nebius/models.js';
import { buildIndex } from '../src/pipeline/retrieve.js';
import { runPipeline } from '../src/pipeline/run.js';
import { searchText } from '../src/data/normalize.js';
import { verdictFromReport, topMatchId, stageLatency, score, formatSummary, LABELS } from '../src/eval/score.js';

const root = fileURLToPath(new URL('../', import.meta.url));

export function parseArgs(argv) {
  const a = { mode: 'auto', thinking: null, cases: 'eval/cases.json', recalls: 'eval/recalls.json', out: null, only: null, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => {
      const x = argv[++i];
      if (x == null) throw new Error(`${k} needs a value`);
      return x;
    };
    if (k === '--mode') a.mode = v();
    else if (k === '--thinking') a.thinking = v();
    else if (k === '--cases') a.cases = v();
    else if (k === '--recalls') a.recalls = v();
    else if (k === '--out') a.out = v();
    else if (k === '--only') a.only = v().split(',');
    else if (k === '--quiet') a.quiet = true;
    else if (k === '--help' || k === '-h') a.help = true;
    else throw new Error(`Unknown argument ${k}`);
  }
  if (!['auto', 'mock', 'live'].includes(a.mode)) throw new Error('--mode must be auto, mock or live');
  if (a.thinking != null && !['on', 'off'].includes(a.thinking)) throw new Error('--thinking must be on or off');
  return a;
}

const readJson = (p) => JSON.parse(readFileSync(p.startsWith('/') ? p : root + p, 'utf8'));

/** Run the pipeline over the cases. Returns {mode, thinking, models, summary, rows}. */
export async function runEval({ mode = 'auto', thinking = null, cases = 'eval/cases.json', recalls = 'eval/recalls.json', only = null, env = process.env, client = null, log = () => {} } = {}) {
  const key = env[config.nebius.apiKeyEnv];
  if (mode === 'auto') mode = key && env.RR_FORCE_MOCK !== '1' ? 'live' : 'mock';
  if (mode === 'live' && !key && !client) throw new Error(`--mode live needs ${config.nebius.apiKeyEnv} (environment or .env).`);

  // --thinking overrides RR_RERANK_THINKING for this run only (Nemotron /think vs /no_think).
  thinking = thinking ?? (env.RR_RERANK_THINKING === 'on' ? 'on' : 'off');
  const roles = { ...config.roles, rerank: { ...config.roles.rerank, systemSuffix: thinking === 'on' ? '/think' : '/no_think' } };

  client ||=
    mode === 'live'
      ? createLiveClient({ apiKey: key, baseUrl: config.nebius.baseUrl, timeoutMs: config.nebius.timeoutMs, maxRetries: config.nebius.maxRetries })
      : createMockClient();
  const resolution = await resolveModels(client, roles, { env, log });
  const models = Object.fromEntries(Object.entries(resolution.resolved).map(([k, v]) => [k, v.model]));

  const records = readJson(recalls).records.map((r) => ({ ...r, searchText: r.searchText || searchText(r) }));
  const all = readJson(cases).cases;
  const selected = only ? all.filter((c) => only.includes(c.id)) : all;
  for (const c of selected) if (!LABELS.includes(c.expected)) throw new Error(`${c.id}: bad label ${c.expected}`);

  const index = await buildIndex(records, { client, model: models.embed, batchSize: config.roles.embed.batchSize });
  const ctx = {
    client,
    models,
    roles,
    retrieval: config.retrieval,
    scoring: config.scoring,
    index,
    // mode 'eval' keeps query-time sources (NHTSA per vehicle) off: the eval is closed-world.
    dataInfo: { mode: 'eval', count: records.length, sources: [...new Set(records.map((r) => r.source))] },
  };

  const rows = [];
  for (const c of selected) {
    const t = Date.now();
    let report = null;
    let error = null;
    try {
      report = await runPipeline({ text: c.input }, ctx);
    } catch (e) {
      error = e.message;
    }
    const row = {
      id: c.id,
      group: c.group,
      input: c.input,
      expected: c.expected,
      predicted: report ? verdictFromReport(report) : 'no_recall',
      expectedRecordId: c.expectedRecordId,
      matchedRecordId: report ? topMatchId(report) : null,
      latency: report ? stageLatency(report) : {},
      totalMs: Date.now() - t,
      extracted: report ? report.items.map((i) => ({ ...i.product, status: i.status, confidence: i.matches[0]?.confidence ?? null })) : [],
      ...(error ? { error } : {}),
    };
    rows.push(row);
    log(`${row.predicted === row.expected ? 'ok  ' : 'MISS'} ${c.id} expected=${c.expected} predicted=${row.predicted}`);
  }
  return { mode, thinking, models, summary: score(rows), rows };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: npm run eval -- [--mode auto|mock|live] [--thinking on|off] [--only c01,c02] [--out file] [--quiet]');
    return;
  }
  const r = await runEval({ ...args, log: args.quiet ? () => {} : (m) => console.error(m) });
  console.log(formatSummary(r.summary, { mode: r.mode, thinking: r.thinking }));

  const out = args.out || `eval/results-${r.mode}${r.mode === 'live' && r.thinking === 'on' ? '-think-on' : ''}.json`;
  writeFileSync(out.startsWith('/') ? out : root + out, JSON.stringify({
    mode: r.mode,
    mock: r.mode === 'mock',
    notice: r.mode === 'mock'
      ? 'MOCK run: deterministic rule-based stand-ins for the Nebius models. These numbers describe the offline fallback, not Nebius Token Factory.'
      : 'LIVE run against Nebius Token Factory.',
    thinking: r.thinking,
    models: r.models,
    recordsFile: args.recalls,
    casesFile: args.cases,
    summary: r.summary,
    cases: r.rows,
  }, null, 2) + '\n');
  console.log(`\nWrote ${out}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(`eval failed: ${e.message}`);
    process.exit(1);
  });
}
