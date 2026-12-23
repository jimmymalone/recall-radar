// MOCK Nebius Token Factory client: same interface as the live client, fully deterministic,
// no network. Used by the test-suite and by "demo mode" when NEBIUS_API_KEY is not set.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { heuristicExtract } from './heuristic-extract.js';
import { hash32, tokens, parseJsonLoose } from '../util.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

// A plausible catalogue so model resolution can be exercised offline. NOT a verified list.
export const MOCK_CATALOGUE = [
  'meta-llama/Llama-3.3-70B-Instruct',
  'Qwen/Qwen2.5-VL-72B-Instruct',
  'Qwen/Qwen3-Embedding-8B',
  'BAAI/bge-en-icl',
  'nvidia/Llama-3_3-Nemotron-Super-49B-v1_5',
  'nvidia/Llama-3_1-Nemotron-Ultra-253B-v1',
  'openai/gpt-oss-120b',
];

export const EMBED_DIM = 256;

/** Hashed bag-of-features embedding: word tokens, word bigrams and character trigrams. */
export function mockEmbedding(text) {
  const v = new Float64Array(EMBED_DIM);
  const toks = tokens(text);
  const feats = [];
  toks.forEach((t, i) => {
    feats.push(['w', t, 1.0]);
    if (i) feats.push(['b', toks[i - 1] + '_' + t, 0.5]);
    const padded = `#${t}#`;
    for (let j = 0; j + 3 <= padded.length; j++) feats.push(['c', padded.slice(j, j + 3), 0.3]);
  });
  for (const [k, f, w] of feats) {
    const h = hash32(k + ':' + f);
    v[h % EMBED_DIM] += (h & 0x80000000 ? -1 : 1) * w;
  }
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return Array.from(v, (x) => x / n);
}

function lastUserText(messages) {
  const m = [...messages].reverse().find((x) => x.role === 'user');
  if (!m) return '';
  if (typeof m.content === 'string') return m.content;
  return m.content.filter((p) => p.type === 'text').map((p) => p.text).join('\n');
}

function mockRerank(payload) {
  const decisions = (payload?.candidates || []).map((c) => {
    const f = Object.fromEntries((c.field_comparison || []).map((x) => [x.field, x.status]));
    const idMatch = ['model', 'upc', 'lot'].some((k) => f[k] === 'match');
    const idMismatch = ['model', 'upc', 'lot'].some((k) => f[k] === 'mismatch');
    const nameOk = f.name === 'match' || f.name === 'partial';
    let verdict = 'no_match';
    if (f.brand === 'match' && nameOk && idMatch && !idMismatch) verdict = 'match';
    else if (f.upc === 'match') verdict = 'match';
    else if (f.brand === 'match' && nameOk && !idMismatch) verdict = 'possible';
    return {
      id: c.id,
      verdict,
      matched_fields: Object.entries(f).filter(([, s]) => s === 'match').map(([k]) => k),
      why_it_matters: c.hazard,
      what_to_do: c.remedy,
    };
  });
  return { decisions };
}

export function createMockClient({ catalogue = MOCK_CATALOGUE, receiptText } = {}) {
  const stats = { calls: 0, byTask: {} };
  const transcription =
    receiptText ?? readFileSync(root + 'data/sample/receipt-transcription.sample.txt', 'utf8');
  const count = (t) => {
    stats.calls++;
    stats.byTask[t] = (stats.byTask[t] || 0) + 1;
  };

  return {
    mode: 'mock',
    stats,
    async listModels() {
      count('models');
      return [...catalogue];
    },
    async chat({ model, messages, task }) {
      count(task || 'chat');
      const text = lastUserText(messages);
      let content;
      if (task === 'vision') {
        content = transcription;
      } else if (task === 'extract') {
        const input = text.match(/<input>([\s\S]*)<\/input>/)?.[1] ?? text;
        content = JSON.stringify({ products: heuristicExtract(input) });
      } else if (task === 'rerank') {
        content = '<think>mock reasoning</think>\n' + JSON.stringify(mockRerank(parseJsonLoose(text)));
      } else {
        content = 'OK';
      }
      return { content, usage: { prompt_tokens: 0, completion_tokens: 0 }, model };
    },
    async embed({ model, input }) {
      count('embed');
      const arr = Array.isArray(input) ? input : [input];
      return { vectors: arr.map(mockEmbedding), usage: null, model };
    },
  };
}

