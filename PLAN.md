# Recall Radar: plan to v0.2 and submission

Deadline: **11 Mar 2027** (Devpost, Nebius AI Builder Hackathon).
v0.1 was a full pipeline in mock/sample mode: 62 offline tests and a Playwright smoke test.
v0.2 adds the static browser demo (`docs/`, GitHub Pages), [`VIDEO_SCRIPT.md`](VIDEO_SCRIPT.md)
and the Devpost draft [`DEVPOST.md`](DEVPOST.md), plus a weekly re-check reminder (`.ics`);
81 offline tests and two Playwright smoke tests.
Nothing has been run against the live services yet.

**When the key arrives (about a day):** work through section 1, fill the `[[LIVE: …]]`
placeholders in `DEVPOST.md` and `VIDEO_SCRIPT.md`, record the shots marked **LIVE KEY**, then
enable GitHub Pages on `/docs`.

## 1. Live testing checklist (owner's Windows PC)

Setup
- [ ] Install Node 20+ (`node -v`). Copy `.env.example` → `.env`, paste `NEBIUS_API_KEY`. **Do not commit `.env`.**
- [ ] `npm test` passes on Windows (81 tests).
- [ ] `npm run models`: save the output. Confirm a model exists for every role. Set `RR_MODEL_*` for any that are missing.
      Note which **Nemotron** models are listed and whether one supports vision (could replace the VLM for a fuller NVIDIA story).

Each Token Factory role
- [ ] **vision**: upload `public/samples/receipt-sample.png`, then a real phone photo of a receipt. Check that the transcript (under "How this was checked") keeps lot and model codes exactly.
- [ ] **extract**: paste a real order email. Check that `response_format: json_object` is accepted by the chosen model; if it is rejected (HTTP 400), set `jsonMode: false` in `config.js` (the parser copes).
- [ ] **embed**: confirm the vector length is consistent and startup indexing time is acceptable on the live dataset; check that `data/cache/embeddings.*.json` is written and reused.
- [ ] **rerank (Nemotron)**: check that the output parses with `/no_think`, then compare quality and latency with `RR_RERANK_THINKING=on`. Look for `<think>` leaking into the explanations.
- [ ] Error paths: wrong key → a clear startup log, not a crash; a forced 429 is retried.
- [ ] Record latency and token usage per stage for the README and the video.

Live data
- [ ] `npm run fetch:live` (CPSC + openFDA, 730 days). Check record counts and spot-check 10 normalised records against the agency websites (brands, models, UPCs, lots, URLs).
- [ ] Tune `extractLots` / `extractModels` on real `code_info` strings (lot ranges, "all lots", date windows).
- [ ] `RECALL_DATA=live npm start`. Test with real products **from a real recall notice** (copy the product name and lot from a current CPSC or FDA notice) and check that the match and source link are right.
- [ ] Test a near-miss (right brand, wrong lot) → "Not affected".
- [ ] NHTSA: test a real vehicle (make, model, year) and decide on the car-seat approach (NHTSA equipment flat file vs. `recallsByVehicle`).
- [ ] Decide the refresh schedule for the live cache (daily cron / GitHub Action).

## 2. Features for v0.2

- [ ] Car-seat recalls (NHTSA equipment) and Australia **ACCC Product Safety** recalls (normaliser + fetcher).
- [x] "Recheck everything weekly" reminder: the watchlist downloads a weekly `.ics` event linking back to the app. Optional email digest later.
- [ ] Watchlist import/export (JSON) so a household can share it.
- [ ] Per-match "This isn't my product" feedback (stored locally) to tune the thresholds.
- [ ] Streaming progress (server-sent events) so each stage shows as it finishes.
- [ ] Accessibility pass with axe (Playwright) and a screen-reader check.

## 3. Hosting options

| Option | Notes |
|---|---|
| **Nebius serverless / container hosting** | Best story for "how well Nebius is used": app and inference on the same cloud. The `Dockerfile` is ready (node:20-alpine, no dependencies). Check the current Nebius product name, free credits from the hackathon, and how secrets are injected (`NEBIUS_API_KEY` as a secret, never baked into the image). |
| Render / Koyeb / Fly.io / Railway free tiers | `npm start` or the Dockerfile; set the env vars in the dashboard. Free tiers change often. Check cold-start time and whether they need a card. |
| Static frontend + serverless function | Possible later. The server is small, but the embedding index needs warm memory or a stored cache. |

For any public demo: keep `RR_RATE_LIMIT` low, put a spend cap on the Nebius key, and keep the
SAMPLE banner unless live data is loaded.

## 4. Video script outline (≤ 3 min)

Superseded by the full shot list in [`VIDEO_SCRIPT.md`](VIDEO_SCRIPT.md).

1. **0:00–0:20 Hook.** "Millions of recalled products stay in homes because nobody connects the recall notice to the thing in the cupboard." Show a baby sleeper, a jar of peanut butter, a receipt.
2. **0:20–0:50 Demo 1: paste an order email.** Results appear: Recalled / Check needed / No recall. Open one card: why it matters, what to do, the evidence table, the source link.
3. **0:50–1:15 Demo 2: receipt photo on a phone.** Show the transcript the vision model read, then the matched lot code.
4. **1:15–1:30 Watchlist.** Save all, then re-check later with one tap. Say that the watchlist is stored in the browser only.
5. **1:30–2:30 How Nebius is used** (architecture diagram on screen). Four Token Factory roles: VLM → JSON-mode LLM → embeddings → **NVIDIA Nemotron** re-ranker. Mention the `GET /v1/models` startup check, the guard-rails (no invented identifiers, closed-world ids, evidence-anchored confidence, "Recalled" needs a hard identifier), and real latency and token numbers from the live run.
6. **2:30–2:50 Impact and next steps.** More agencies (ACCC), car seats, scheduled re-checks.
7. **2:50–3:00 Close.** Repo link, MIT licence, "built on Nebius Token Factory".

Record with live mode and live data if possible. If sample data is shown, keep the SAMPLE banner visible and say so.

## 5. Devpost story draft

Superseded by the full draft in [`DEVPOST.md`](DEVPOST.md).

**Inspiration.** Recall notices exist, but they are written for regulators, not parents. They
list model numbers and lot codes nobody remembers, spread across several agencies. We wanted to
start from what people do have, like a receipt, an order email or a rough list.

**What it does.** Recall Radar reads receipts, order emails and lists, extracts each product
(brand, model, size, UPC, lot), checks them against official US recall data (CPSC, FDA, NHTSA)
and explains every result in plain English: what's wrong, what to do, how sure we are, and
which details matched. A household watchlist lets you re-check later.

**How we built it.** Node with no dependencies, plus a vanilla-JS frontend. Every AI step runs on
Nebius Token Factory: a vision-language model transcribes receipts, a JSON-mode LLM extracts
products, Token Factory embeddings retrieve candidate recalls (combined with exact model, UPC and
lot lookup), and an NVIDIA Nemotron reasoning model re-ranks the candidates and writes the
explanation. A startup check calls `/v1/models` so every role resolves to a model that exists.

**Challenges.** Not overclaiming: a false "recalled" is scary, and a false "safe" is
dangerous. We anchor confidence in deterministic field evidence, stop the model from citing
records it wasn't shown, drop identifiers it invented, and require a hard identifier before
saying "Recalled".

**Accomplishments.** An end-to-end pipeline with evidence for every match; 81 offline tests
covering every stage plus two headless-browser tests; a mobile-first, accessible UI.

**What we learned.** *(fill in after live testing: model choices, latency, Nemotron reasoning on vs off)*

**What's next.** Australia's ACCC, car-seat recalls, scheduled re-checks, sharing a watchlist
across a household.

**Built with.** Nebius Token Factory, NVIDIA Nemotron, Qwen VL, Node.js, openFDA, CPSC Recall API, NHTSA API.

## 6. NVIDIA prize idea ("Best Use of NVIDIA")

- Use **Nemotron for the core decision**: the re-rank and explain step, which decides "match /
  possible / no match" for a safety product. This is already the default.
- Show **Nemotron reasoning on vs off** (`/think` vs `/no_think`): accuracy against latency
  on a small labelled set of 30–50 real product/recall pairs, built from live data. Publish the
  numbers in the README.
- If the catalogue has a **Nemotron VL** model (for example Nemotron Nano VL), use it for receipt
  transcription too, so the whole reasoning path runs on NVIDIA models. It is already the third
  `vision` candidate. Check whether Token Factory serves a Nemotron embedding or reranker model
  and add it to the candidate lists.
- Use Nemotron to write a **"what to check on the label"** guide per recall (where to find the lot code on a jar or the model number on a kettle base).

## 7. Open questions

- Which Token Factory models are in the catalogue, and which support `response_format`?
- Exact Nebius serverless product and free-tier limits for hosting.
- Whether the Devpost rules allow a demo that shows SAMPLE data if a live data source is down on judging day (keep the fallback, but label it clearly).
