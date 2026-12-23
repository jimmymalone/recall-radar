// Thin client for Nebius Token Factory (OpenAI-compatible REST API).
// Calls the Nebius endpoint directly with Bearer auth — no third-party routers or SDKs.
// The API key is held in a closure and never logged or returned.

export class NebiusError extends Error {
  constructor(message, { status, body } = {}) {
    super(message);
    this.name = 'NebiusError';
    this.status = status;
    this.body = body;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createLiveClient({ apiKey, baseUrl, timeoutMs = 60000, maxRetries = 2, fetchImpl = globalThis.fetch }) {
  if (!apiKey) throw new Error('createLiveClient: apiKey is required (read it from NEBIUS_API_KEY)');
  const base = baseUrl.endsWith('/') ? baseUrl : baseUrl + '/';
  const stats = { calls: 0, byPath: {} };

  async function request(method, path, body) {
    const url = base + path.replace(/^\//, '');
    let lastErr;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        stats.calls++;
        stats.byPath[path] = (stats.byPath[path] || 0) + 1;
        const res = await fetchImpl(url, {
          method,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: body ? JSON.stringify(body) : undefined,
          signal: ctrl.signal,
        });
        const text = await res.text();
        if (!res.ok) {
          const err = new NebiusError(`Nebius ${method} ${path} failed: HTTP ${res.status}`, {
            status: res.status,
            body: text.slice(0, 500),
          });
          // Retry on rate limit / transient server errors only.
          if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
            lastErr = err;
            await sleep(500 * 2 ** attempt);
            continue;
          }
          throw err;
        }
        return text ? JSON.parse(text) : {};
      } catch (e) {
        if (e instanceof NebiusError) throw e;
        lastErr = new NebiusError(`Nebius ${method} ${path} error: ${e.name === 'AbortError' ? 'timeout' : e.message}`);
        if (attempt < maxRetries) {
          await sleep(500 * 2 ** attempt);
          continue;
        }
        throw lastErr;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr;
  }

  return {
    mode: 'live',
    stats,
    async listModels() {
      const r = await request('GET', 'models');
      return (r.data || []).map((m) => m.id);
    },
    async chat({ model, messages, temperature = 0, maxTokens = 1500, jsonMode = false }) {
      const body = { model, messages, temperature, max_tokens: maxTokens };
      if (jsonMode) body.response_format = { type: 'json_object' };
      const r = await request('POST', 'chat/completions', body);
      const content = r.choices?.[0]?.message?.content ?? '';
      return { content, usage: r.usage || null, model: r.model || model };
    },
    async embed({ model, input }) {
      const r = await request('POST', 'embeddings', { model, input });
      const data = (r.data || []).slice().sort((a, b) => a.index - b.index);
      return { vectors: data.map((d) => d.embedding), usage: r.usage || null, model: r.model || model };
    },
  };
}
