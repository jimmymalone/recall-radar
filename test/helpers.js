import { config } from '../config.js';
import { createMockClient } from '../src/nebius/mock.js';
import { loadSampleRecords } from '../src/data/store.js';
import { buildIndex } from '../src/pipeline/retrieve.js';

export const MODELS = {
  vision: 'mock/vision',
  extract: 'mock/extract',
  embed: 'mock/embed',
  rerank: 'nvidia/mock-nemotron',
};

export async function makeCtx({ client = createMockClient() } = {}) {
  const records = loadSampleRecords();
  const index = await buildIndex(records, { client, model: MODELS.embed });
  return {
    client,
    models: MODELS,
    roles: config.roles,
    retrieval: config.retrieval,
    scoring: config.scoring,
    index,
    dataInfo: { mode: 'sample', count: records.length, sources: [] },
  };
}

/** A fake fetch that records calls and replays queued responses. */
export function fakeFetch(responses) {
  const calls = [];
  const queue = [...responses];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts, body: opts.body ? JSON.parse(opts.body) : undefined });
    const r = queue.length > 1 ? queue.shift() : queue[0];
    if (r instanceof Error) throw r;
    const body = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
    return {
      ok: (r.status ?? 200) < 400,
      status: r.status ?? 200,
      text: async () => body,
      json: async () => JSON.parse(body),
    };
  };
  fn.calls = calls;
  return fn;
}
