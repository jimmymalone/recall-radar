// Static demo engine: the same pipeline as the server, run entirely in the browser.
// No Node built-ins and no network: the deterministic MOCK Token Factory client replays the
// recorded mock output (the vision step returns the recorded receipt transcription; extract,
// embed and re-rank use the mock's fixed rules), over the bundled SAMPLE recall records.
// Built into docs/ by `npm run build:static`.

import { config } from '../../config.js';
import { createMockClient } from '../nebius/mock-core.js';
import { resolveModels } from '../nebius/models.js';
import { buildIndex } from '../pipeline/retrieve.js';
import { runPipeline } from '../pipeline/run.js';

export const DEMO_BANNER = {
  title: 'Demo mode: sample data, AI steps replayed from recorded mock output.',
  detail:
    'This page runs entirely in your browser and makes no Nebius Token Factory calls. ' +
    'The recall records use fictional brands and are not real recalls.',
};

/**
 * @param bundle  {records, receiptText, samples} as written to docs/demo-data.json
 * @returns {{check(input), status(), samples}}
 */
export async function createDemoEngine(bundle, { cfg = config } = {}) {
  if (!bundle || !Array.isArray(bundle.records) || !bundle.records.length) {
    throw new Error('Demo bundle has no recall records.');
  }
  const client = createMockClient({ receiptText: bundle.receiptText || '' });
  const resolution = await resolveModels(client, cfg.roles, { env: {} });
  const models = Object.fromEntries(Object.entries(resolution.resolved).map(([k, v]) => [k, v.model]));
  const records = bundle.records;
  const index = await buildIndex(records, { client, model: models.embed, batchSize: cfg.roles.embed.batchSize });
  const dataInfo = {
    mode: 'sample',
    count: records.length,
    fetchedAt: null,
    sources: [...new Set(records.map((r) => r.source))],
  };
  const ctx = { client, models, roles: cfg.roles, retrieval: cfg.retrieval, scoring: cfg.scoring, index, dataInfo };

  return {
    ctx,
    samples: bundle.samples,
    check: (input) => runPipeline(input, ctx),
    status: () => ({
      clientMode: client.mode,
      demo: true,
      staticDemo: true,
      banner: DEMO_BANNER,
      baseUrl: null,
      models: resolution.resolved,
      nvidiaRerank: resolution.nvidiaRerank,
      catalogueSize: resolution.catalogueSize,
      catalogueError: null,
      data: dataInfo,
    }),
  };
}

/**
 * Route the frontend's API calls (same paths and JSON shapes as src/server.js) to the engine.
 * Errors carry the same messages the server would send.
 */
export function createDemoApi(enginePromise) {
  return async function demoApi(path, body) {
    const engine = await enginePromise;
    if (path.endsWith('/api/status')) return engine.status();
    if (path.endsWith('/api/samples')) return engine.samples;
    if (path.endsWith('/api/check')) {
      try {
        // Round-trip through JSON so the UI gets exactly what the server would send.
        return JSON.parse(JSON.stringify(await engine.check(body || {})));
      } catch (e) {
        throw new Error(e.status && e.status < 500 ? e.message : 'The check failed. Please try again.');
      }
    }
    throw new Error('Not found');
  };
}
