// Pipeline runner: ingest -> extract -> retrieve -> re-rank/explain -> report.
// No Node built-ins: shared by the server (via ./index.js) and the static browser demo.

import { ingest } from './ingest.js';
import { extract } from './extract.js';
import { retrieve } from './retrieve.js';
import { rerank } from './rerank.js';
import { buildReport } from './report.js';

/**
 * @param input  {text?|image?|items?}
 * @param ctx    {client, models, roles, retrieval, scoring, index, dataInfo, fetchImpl?,
 *                queryTimeRecords?}  queryTimeRecords(product, {mode, fetchImpl}) adds
 *                per-product records (NHTSA in LIVE mode); omitted = none.
 */
export async function runPipeline(input, ctx) {
  const startedAt = Date.now();
  const ingested = ingest(input);
  const ex = await extract(ingested, ctx);
  const extra = await Promise.all(
    ex.products.map((p) =>
      ctx.queryTimeRecords ? ctx.queryTimeRecords(p, { mode: ctx.dataInfo.mode, fetchImpl: ctx.fetchImpl }) : []
    )
  );
  const rt = await retrieve(ex.products, ctx.index, {
    client: ctx.client,
    model: ctx.models.embed,
    topK: ctx.retrieval.topK,
    minSimilarity: ctx.retrieval.minSimilarity,
    extraRecords: extra,
  });
  const rr = await rerank(rt.results, {
    client: ctx.client,
    model: ctx.models.rerank,
    role: ctx.roles.rerank,
    scoring: ctx.scoring,
  });
  return buildReport(rr.results, {
    products: ex.products,
    transcript: ex.transcript,
    dataInfo: ctx.dataInfo,
    models: ctx.models,
    calls: [...ex.calls, ...rt.calls, ...rr.calls],
    startedAt,
    clientMode: ctx.client.mode,
  });
}
