// Recall Radar — the ONE place to configure models and endpoints.
//
// Every model name can be overridden with an environment variable (see .env.example).
// At startup (LIVE mode) the server calls GET {baseUrl}models on Nebius Token Factory and
// resolves each role to the first model that is actually in the catalogue:
//   1. the env override (if set and listed),
//   2. the first listed `candidates` entry,
//   3. any catalogue model matching `prefer` (e.g. NVIDIA Nemotron for re-ranking),
//   4. any catalogue model matching `match`,
//   5. otherwise the first candidate, with a warning.
// The candidate names below are best guesses at the Token Factory catalogue and MUST be
// confirmed with `npm run models` on a machine that can reach the API.

// `globalThis.process` guard: this file is also loaded by the static browser demo (docs/).
const env = globalThis.process?.env ?? {};

export const config = {
  nebius: {
    baseUrl: env.NEBIUS_BASE_URL || 'https://api.tokenfactory.eu-south1.nebius.com/v1/',
    // Key is read from the environment only. Never hard-code it.
    apiKeyEnv: 'NEBIUS_API_KEY',
    timeoutMs: Number(env.NEBIUS_TIMEOUT_MS || 60000),
    maxRetries: 2,
  },

  // Model roles. Each role is one Nebius Token Factory call type in the pipeline.
  roles: {
    // (1) Receipt photo -> plain text transcription (vision-language model).
    vision: {
      env: 'RR_MODEL_VISION',
      candidates: [
        'Qwen/Qwen2.5-VL-72B-Instruct',
        'google/gemma-3-27b-it',
        'nvidia/Nemotron-Nano-VL-12B-V2',
      ],
      prefer: null,
      match: /(vl\b|-vl-|vision|gemma-3|pixtral|llava)/i,
      temperature: 0,
      maxTokens: 1500,
    },
    // (2) Text -> structured product list (JSON mode).
    extract: {
      env: 'RR_MODEL_EXTRACT',
      candidates: [
        'meta-llama/Llama-3.3-70B-Instruct',
        'Qwen/Qwen3-235B-A22B-Instruct-2507',
        'nvidia/Llama-3_3-Nemotron-Super-49B-v1_5',
      ],
      prefer: null,
      match: /instruct/i,
      jsonMode: true,
      temperature: 0,
      maxTokens: 2000,
    },
    // (3) Embeddings for candidate retrieval over recall records.
    embed: {
      env: 'RR_MODEL_EMBED',
      candidates: ['Qwen/Qwen3-Embedding-8B', 'BAAI/bge-en-icl', 'BAAI/bge-multilingual-gemma2'],
      prefer: null,
      match: /(embed|bge|e5-)/i,
      batchSize: 64,
    },
    // (4) Reasoning model: re-rank candidates + write the plain-English explanation.
    //     NVIDIA Nemotron is preferred (Best Use of NVIDIA prize).
    rerank: {
      env: 'RR_MODEL_RERANK',
      candidates: [
        'nvidia/Llama-3_3-Nemotron-Super-49B-v1_5',
        'nvidia/Llama-3_1-Nemotron-Ultra-253B-v1',
        'nvidia/NVIDIA-Nemotron-Nano-9B-v2',
      ],
      prefer: /nemotron/i,
      match: /(instruct|thinking|r1|gpt-oss)/i,
      // Nemotron "reasoning on/off" is controlled by a system-prompt switch.
      systemSuffix: env.RR_RERANK_THINKING === 'on' ? '/think' : '/no_think',
      jsonMode: false, // reasoning models may not support response_format; we parse robustly
      temperature: 0.1,
      maxTokens: 1500,
    },
  },

  retrieval: {
    topK: Number(env.RR_TOP_K || 5),
    minSimilarity: 0.15,
  },

  // Deterministic match thresholds (confidence is computed from field evidence, not by the LLM alone).
  scoring: {
    recalledAt: 0.75,
    possibleAt: 0.4,
    llmWeight: 0.3,
  },

  data: {
    // 'sample' = hand-made SAMPLE records (default); 'live' = cache built by `npm run fetch:live`.
    mode: env.RECALL_DATA || 'sample',
    liveCachePath: 'data/cache/recalls.live.json',
    // Optional, raises openFDA rate limits. Read from env only.
    openFdaKeyEnv: 'OPENFDA_API_KEY',
  },

  server: {
    port: Number(env.PORT || 8787),
    host: env.HOST || '0.0.0.0',
    maxBodyBytes: 8 * 1024 * 1024,
  },
};

export default config;
