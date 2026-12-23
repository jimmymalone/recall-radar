// Stage 4 — RE-RANK / EXPLAIN: a Nebius-hosted reasoning model (NVIDIA Nemotron preferred)
// judges each candidate and writes the plain-English explanation.
// Guard-rails:
//   * the model can only refer to candidate ids it was given; anything else is discarded,
//   * confidence = deterministic field evidence (weighted) + the model's verdict (weighted),
//   * "recalled" additionally requires a hard identifier match (model, UPC or lot),
//   * if the model fails, we fall back to evidence + the official record's own text.

import { compareFields } from './evidence.js';
import { RERANK_SYSTEM, rerankUserMessage } from './prompts.js';
import { parseJsonLoose, mapLimit, clamp01 } from '../util.js';

const VERDICT_SCORE = { match: 1, possible: 0.5, no_match: 0 };

export function decideStatus(confidence, ev, scoring) {
  if (confidence >= scoring.recalledAt && ev.strongId) return 'recalled';
  if (confidence >= scoring.possibleAt) return 'possible';
  if (ev.brandMatch && ev.nameScore >= 0.5 && ev.identifierMismatch) return 'not_affected';
  return null;
}

async function rerankOne(entry, { client, model, role, scoring }) {
  const scored = entry.candidates.map((c) => ({ ...c, evidence: compareFields(entry.product, c.recall) }));
  // Only spend reasoning tokens on plausible candidates.
  const plausible = scored.filter((c) => c.evidence.brandMatch || c.evidence.strongId || c.evidence.nameScore >= 0.5);
  const call = { stage: 'rerank', role: 'rerank', model, ms: 0, skipped: !plausible.length };
  let decisions = new Map();
  let rejectedIds = [];
  let llmError = null;

  if (plausible.length) {
    const t = Date.now();
    try {
      const r = await client.chat({
        task: 'rerank',
        model,
        temperature: role.temperature,
        maxTokens: role.maxTokens,
        jsonMode: role.jsonMode,
        messages: [
          { role: 'system', content: RERANK_SYSTEM + (role.systemSuffix ? `\n${role.systemSuffix}` : '') },
          { role: 'user', content: rerankUserMessage(entry.product, plausible) },
        ],
      });
      const parsed = parseJsonLoose(r.content);
      const valid = new Set(plausible.map((c) => c.recall.id));
      for (const d of parsed?.decisions || []) {
        if (!d || !valid.has(d.id)) {
          if (d?.id) rejectedIds.push(String(d.id));
          continue;
        }
        if (!(d.verdict in VERDICT_SCORE)) continue;
        decisions.set(d.id, d);
      }
      if (!parsed) llmError = 'unparseable reply';
    } catch (e) {
      llmError = e.message;
    }
    call.ms = Date.now() - t;
  }

  const matches = [];
  const related = [];
  for (const c of scored) {
    const d = decisions.get(c.recall.id);
    const llm = d ? VERDICT_SCORE[d.verdict] : null;
    const confidence = clamp01(
      llm == null ? c.evidence.score : (1 - scoring.llmWeight) * c.evidence.score + scoring.llmWeight * llm
    );
    const status = decideStatus(confidence, c.evidence, scoring);
    const item = {
      recall: c.recall,
      status,
      confidence: Math.round(confidence * 100) / 100,
      evidence: c.evidence.fields,
      similarity: c.similarity,
      retrievedVia: c.via,
      llmVerdict: d?.verdict ?? null,
      whyItMatters: (d?.why_it_matters && String(d.why_it_matters).slice(0, 600)) || c.recall.hazard,
      whatToDo: (d?.what_to_do && String(d.what_to_do).slice(0, 600)) || c.recall.remedy,
      explanationSource: d ? 'model' : 'record',
    };
    if (status) matches.push(item);
    else if (c.evidence.brandMatch) related.push({ id: c.recall.id, title: c.recall.title, url: c.recall.url, sample: c.recall.sample });
  }
  const order = { recalled: 0, possible: 1, not_affected: 2 };
  matches.sort((a, b) => order[a.status] - order[b.status] || b.confidence - a.confidence);
  return { product: entry.product, matches, related, rejectedIds, llmError, call };
}

export async function rerank(retrieved, { client, model, role, scoring, concurrency = 3 }) {
  const out = await mapLimit(retrieved, concurrency, (e) => rerankOne(e, { client, model, role, scoring }));
  return { results: out, calls: out.map((o) => o.call) };
}
