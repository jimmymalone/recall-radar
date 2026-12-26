// Pipeline: ingest -> extract -> retrieve -> re-rank/explain -> report.
// The runner itself is in ./run.js (browser-safe); this entry adds the query-time recall
// sources from the data store (NHTSA per vehicle in LIVE mode).

import { ingest } from './ingest.js';
import { extract } from './extract.js';
import { retrieve } from './retrieve.js';
import { rerank } from './rerank.js';
import { buildReport } from './report.js';
import { runPipeline as run } from './run.js';
import { queryTimeRecords } from '../data/store.js';

export { ingest, extract, retrieve, rerank, buildReport };

export function runPipeline(input, ctx) {
  return run(input, { queryTimeRecords, ...ctx });
}
