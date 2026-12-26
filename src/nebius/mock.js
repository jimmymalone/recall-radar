// MOCK Nebius Token Factory client: same interface as the live client, fully deterministic,
// no network. Used by the test-suite and by "demo mode" when NEBIUS_API_KEY is not set.
// The logic lives in ./mock-core.js (browser-safe); this wrapper adds the recorded receipt
// transcription from data/sample/.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createMockClient as createCore } from './mock-core.js';

export { MOCK_CATALOGUE, EMBED_DIM, mockEmbedding } from './mock-core.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

export function loadRecordedTranscription() {
  return readFileSync(root + 'data/sample/receipt-transcription.sample.txt', 'utf8');
}

export function createMockClient({ receiptText, ...rest } = {}) {
  return createCore({ ...rest, receiptText: receiptText ?? loadRecordedTranscription() });
}
