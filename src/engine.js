// Engine: wires config + Nebius client + recall data + embedding index into a ready pipeline.

import { config as defaultConfig } from '../config.js';
import { createLiveClient } from './nebius/client.js';
import { createMockClient } from './nebius/mock.js';
import { resolveModels } from './nebius/models.js';
import { loadRecords } from './data/store.js';
import { buildIndex } from './pipeline/retrieve.js';
import { runPipeline } from './pipeline/index.js';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cacheDir = fileURLToPath(new URL('../data/cache/', import.meta.url));

// On-disk embedding cache (LIVE client only) so thousands of recall records are embedded once.
function loadEmbeddingCache(model) {
  const file = cacheDir + `embeddings.${model.replace(/[^A-Za-z0-9._-]+/g, '_')}.json`;
  let map = new Map();
  if (existsSync(file)) {
    try {
      map = new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8'))));
    } catch {}
  }
  return {
    map,
    save() {
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(file, JSON.stringify(Object.fromEntries(map)));
    },
  };
}

export function createClientFromEnv(cfg = defaultConfig, env = process.env) {
  const apiKey = env[cfg.nebius.apiKeyEnv];
  if (!apiKey || env.RR_FORCE_MOCK === '1') return createMockClient();
  return createLiveClient({
    apiKey,
    baseUrl: cfg.nebius.baseUrl,
    timeoutMs: cfg.nebius.timeoutMs,
    maxRetries: cfg.nebius.maxRetries,
  });
}

export async function createEngine({ cfg = defaultConfig, client, env = process.env, log = () => {} } = {}) {
  client = client || createClientFromEnv(cfg, env);
  const resolution = await resolveModels(client, cfg.roles, { env, log });
  const models = Object.fromEntries(Object.entries(resolution.resolved).map(([k, v]) => [k, v.model]));

  const { records, mode, fetchedAt } = loadRecords({ mode: cfg.data.mode, liveCachePath: cfg.data.liveCachePath });
  const t = Date.now();
  const cache = client.mode === 'live' ? loadEmbeddingCache(models.embed) : null;
  const index = await buildIndex(records, { client, model: models.embed, batchSize: cfg.roles.embed.batchSize, cache: cache?.map });
  if (cache && index.embedded) cache.save();
  log(`[engine] ${client.mode} client, ${mode} data: indexed ${records.length} recall records (${index.embedded} newly embedded) in ${Date.now() - t} ms`);

  const dataInfo = {
    mode,
    count: records.length,
    fetchedAt,
    sources: [...new Set(records.map((r) => r.source))],
  };
  const ctx = { client, models, roles: cfg.roles, retrieval: cfg.retrieval, scoring: cfg.scoring, index, dataInfo };

  return {
    ctx,
    check: (input) => runPipeline(input, ctx),
    status: () => ({
      clientMode: client.mode,
      demo: client.mode === 'mock',
      baseUrl: cfg.nebius.baseUrl,
      models: resolution.resolved,
      nvidiaRerank: resolution.nvidiaRerank,
      catalogueSize: resolution.catalogueSize,
      catalogueError: resolution.catalogueError,
      data: dataInfo,
    }),
  };
}
