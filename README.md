# Recall Radar

**Is anything in your home recalled?** Paste an order email, snap a receipt, or type a list of
what you own. Recall Radar pulls out the products, checks them against official safety-recall
records, and tells you in plain English what is recalled, why it matters, and what to do,
with the evidence and a link to the source for every match.

Built for the **Nebius AI Builder Hackathon**. All AI inference runs on **Nebius Token Factory**.

> **Status: v0.2 prototype.** Out of the box it runs in **demo mode**: a deterministic mock of
> Token Factory and a small set of **SAMPLE recall records with fictional brands. They are
> not real recalls.** The UI says so in a banner and on every sample match. Live mode
> (real models and real agency data) is described below and still needs to be tested.
>
> **Try it in the browser:** a static demo (no server, no API key) is built into [`docs/`](docs/)
> for GitHub Pages. See [Static demo](#static-demo-github-pages).

![Results on mobile](screens/02-results-mobile.png)

## Why

Most recalled products are never returned, often because owners never hear about the recall.
Recall notices are spread across agencies (CPSC for consumer products, FDA for food, drugs and
devices, NHTSA for vehicles and car seats) and are written in terms like model numbers, UPCs and
lot codes that nobody remembers. Recall Radar starts from what people do have, such as receipts,
order emails and a rough list, and does the matching for them.

## What it does

- **Three ways in:** paste order or receipt text, take a receipt photo, or type a list.
- **Extracts products:** brand, model, size, UPC, lot/batch code and date, where present.
- **Matches against official recall data:** US CPSC, openFDA food, drug and device enforcement
  reports, and NHTSA vehicle and car-seat recalls. Australia's ACCC is planned.
- **Explains each result:** *Recalled / Check needed / Not affected / No recall found*, with
  *why it matters*, *what to do* (refund, repair, replace or stop using), what to check next
  ("look for lot GL4471 on the bag"), and a source link.
- **Shows its evidence:** every match comes with a confidence score and a field-by-field table
  (brand ✓, model ✓, lot ?, …). **A match is never claimed without a source record.**
- **Household watchlist:** results can be saved in the browser (localStorage, nothing stored on
  the server) and re-checked later with one click. **Remind me to recheck weekly** downloads an
  `.ics` calendar event that repeats weekly and links back to the app.

## How Nebius Token Factory is used

All model calls go **directly** to the Token Factory OpenAI-compatible REST API
(`https://api.tokenfactory.eu-south1.nebius.com/v1/`, Bearer auth with `NEBIUS_API_KEY`).
There is no SDK, router or third-party proxy. The client is about 100 lines in
[`src/nebius/client.js`](src/nebius/client.js).

| # | Role (`config.js`) | Token Factory API | Default model (first match in catalogue wins) | What it does |
|---|---|---|---|---|
| 1 | `vision` | `POST /v1/chat/completions` with `image_url` | `Qwen/Qwen2.5-VL-72B-Instruct` → `google/gemma-3-27b-it` → `nvidia/Nemotron-Nano-VL-12B-V2` | Transcribes a receipt or label photo |
| 2 | `extract` | `POST /v1/chat/completions` with `response_format: json_object` | `meta-llama/Llama-3.3-70B-Instruct` → `Qwen/Qwen3-235B-A22B-Instruct-2507` → Nemotron Super | Text → structured product JSON |
| 3 | `embed` | `POST /v1/embeddings` | `Qwen/Qwen3-Embedding-8B` → `BAAI/bge-en-icl` → `BAAI/bge-multilingual-gemma2` | Dense retrieval of candidate recall records |
| 4 | `rerank` | `POST /v1/chat/completions` (reasoning) | **NVIDIA Nemotron**: `nvidia/Llama-3_3-Nemotron-Super-49B-v1_5` → `nvidia/Llama-3_1-Nemotron-Ultra-253B-v1` → `nvidia/NVIDIA-Nemotron-Nano-9B-v2` | Judges each candidate and writes the plain-English explanation |
| – | startup | `GET /v1/models` | – | Checks the catalogue and resolves each role to a model that exists |

**Startup model check.** On boot the server calls `GET /v1/models` and resolves each role in
this order: the `RR_MODEL_*` env override (if it is listed), then the configured candidates,
then a preferred pattern (`/nemotron/i` for re-ranking), then a fallback pattern. Run
`npm run models` to see the catalogue and what each role resolves to. *The default names above
were not checked against the live catalogue from the build machine. The startup check exists
for this reason.*

**NVIDIA Nemotron.** The re-rank and explain step prefers **NVIDIA Nemotron** reasoning models.
They are the first candidates, and `/nemotron/i` is also the preferred fallback pattern, so a
Nemotron model is chosen whenever the catalogue has one. Nemotron's reasoning switch is set
through the system prompt (`/no_think` by default for speed, `RR_RERANK_THINKING=on` for
`/think`). `<think>` blocks are removed before the JSON is parsed. `/api/status` reports
`nvidiaRerank: true` when a Nemotron model was picked.

### Guard-rails (why you can trust a match)

1. **Hybrid retrieval.** Embedding similarity (top-K) is combined with exact identifier
   lookup, so a record with the same model number, UPC or lot code is always a candidate.
2. **No invented identifiers.** Any model, UPC or lot code that the extraction model returns
   but that does not appear in the source text is dropped, and the user is told.
3. **Closed world.** The re-ranker can only refer to candidate ids it was given. Any other id
   is discarded and counted.
4. **Evidence-anchored confidence.** Confidence = 70 % deterministic field evidence + 30 %
   model verdict. **"Recalled" also requires a hard identifier match** (model, UPC, lot, or an
   "all lots" recall). The model alone cannot raise a result to "Recalled".
5. **Graceful failure.** If the reasoning model errors, results fall back to the evidence and
   the official record's own hazard and remedy text, labelled as such.

## Architecture

```mermaid
flowchart LR
  U["Browser (vanilla JS)<br/>paste text · photo · list<br/>watchlist in localStorage"] -->|POST /api/check| S[Node server<br/>src/server.js]
  subgraph P[Pipeline src/pipeline]
    I[1 ingest<br/>validate input] --> E[2 extract]
    E --> R[3 retrieve<br/>dense + exact IDs]
    R --> K[4 re-rank / explain<br/>+ field evidence]
    K --> O[5 report]
  end
  S --> I
  E -- "VLM: receipt photo → text" --> NF
  E -- "LLM JSON mode: text → products" --> NF
  R -- "embeddings" --> NF
  K -- "NVIDIA Nemotron reasoning" --> NF
  NF[(Nebius Token Factory<br/>/v1/chat/completions<br/>/v1/embeddings<br/>/v1/models)]
  D[(Recall records<br/>SAMPLE fixtures or LIVE cache)] --> R
  L[scripts/fetch-live.mjs] -->|CPSC · openFDA| D
  K -. query-time .-> N[NHTSA recallsByVehicle]
  O -->|JSON report| U
```

| Stage | File | Unit tests |
|---|---|---|
| ingest | `src/pipeline/ingest.js` | `test/ingest.test.js` |
| extract | `src/pipeline/extract.js` | `test/extract.test.js` |
| retrieve | `src/pipeline/retrieve.js` | `test/retrieve.test.js` |
| re-rank / explain | `src/pipeline/rerank.js`, `evidence.js` | `test/rerank.test.js`, `test/evidence.test.js` |
| report | `src/pipeline/report.js` | `test/pipeline.test.js` |
| Token Factory client + model check | `src/nebius/*` | `test/nebius-client.test.js`, `test/models.test.js` |
| recall data (normalisers, live fetchers) | `src/data/*` | `test/data.test.js` |
| HTTP API | `src/server.js` | `test/server.test.js` |
| static browser demo | `src/demo/*`, `scripts/build-static.mjs` | `test/static-demo.test.js`, `scripts/static-smoke.mjs` |
| accuracy eval | `src/eval/score.js`, `scripts/eval.js`, `eval/*` | `test/eval.test.js` |

## Setup and run

Requires **Node.js 20+**. There are **no runtime dependencies** (no `npm install` needed to run).

```bash
npm start            # http://localhost:8787, demo mode if NEBIUS_API_KEY is unset
npm test             # 81 unit/integration tests (node --test), all offline
npm run smoke        # headless Chromium smoke test, writes screens/01-03*.png (needs Playwright)
npm run build:static # build the static browser demo into docs/ (GitHub Pages)
npm run smoke:static # build + serve the static demo under /recall-radar/ and test it in Chromium
npm run models       # list the Token Factory catalogue and show model-role resolution
npm run fetch:live   # download real CPSC + openFDA recalls into data/cache/ (default: last 730 days)
npm run eval         # accuracy eval: 30 labelled cases against real recall notices (see Accuracy)
```

On Windows (PowerShell), the same commands work. To set the key for one session:
`$env:NEBIUS_API_KEY="..."`, or put it in `.env` (copy `.env.example`).

The smoke test needs Playwright: `npm i -D playwright && npx playwright install chromium`
(or a global install on `NODE_PATH`).

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `NEBIUS_API_KEY` | *(unset → demo mode)* | Token Factory key. Read from the environment or `.env` only. It is never logged or sent to the browser |
| `NEBIUS_BASE_URL` | `https://api.tokenfactory.eu-south1.nebius.com/v1/` | Endpoint |
| `RR_MODEL_VISION` / `_EXTRACT` / `_EMBED` / `_RERANK` | see table above | Per-role model overrides |
| `RR_RERANK_THINKING` | `off` | `on` sends `/think` to Nemotron |
| `RECALL_DATA` | `sample` | `sample` or `live` |
| `OPENFDA_API_KEY` | – | Optional, higher openFDA rate limits |
| `PORT`, `HOST` | `8787`, `0.0.0.0` | Server |
| `RR_RATE_LIMIT` | `20` | `/api/check` requests per IP per minute |
| `RR_TOP_K` | `5` | Retrieval candidates per product |
| `RR_FORCE_MOCK` | – | `1` forces the mock client even with a key |

## Mock vs live

| | Demo / mock (default) | Live |
|---|---|---|
| Inference | `src/nebius/mock.js`: deterministic; rule-based extraction, hashed bag-of-words embeddings, a rule-based "re-ranker"; returns a fixed transcription for any photo | Nebius Token Factory (real models) |
| Recall data | `data/sample/*.sample.json`: **14 fictional SAMPLE records** in the shape of the CPSC Recall API, openFDA enforcement and NHTSA recalls API | `npm run fetch:live` → CPSC + openFDA (food, drug, device) into `data/cache/recalls.live.json`; NHTSA queried at check time for vehicles |
| Source links | Agency index pages (sample records have no real record page) | Record URLs (CPSC `URL`, openFDA query by `recall_number`, NHTSA campaign page) |
| UI | Yellow **Demo mode** banner + "SAMPLE RECORD" tag on every match | No banner when the key and live data are both set |

Embeddings for live data are cached in `data/cache/embeddings.<model>.json`, so each record is
embedded only once.

## Accuracy

`eval/` holds a labelled test set built from **real** recall notices on cpsc.gov, fda.gov and
nhtsa.gov (14 notices, every case cites its URL and identifiers):

- `eval/cases.json`: 30 receipt- or order-email-style lines with the expected verdict:
  12 **recalled** (exact model, UPC or lot in the notice), 6 near-misses that should be
  **not affected** (same brand, different model, flavour, lot or date), 6 ambiguous lines that
  need a **check** (no model, lot or serial given), and 6 unrelated products with **no recall**.
- `eval/recalls.json`: the same notices in the app's normalised `RecallRecord` shape, so the eval
  runs offline and closed-world (no agency API calls). Labels are relative to these notices.

```bash
npm run eval                      # mock mode without NEBIUS_API_KEY, live mode with it
npm run eval -- --mode live       # fail unless a key is set
npm run eval -- --thinking on     # Nemotron re-rank with /think (same as RR_RERANK_THINKING=on)
npm run eval -- --only c01,c15    # a subset
```

It prints accuracy (4-way), the false-"Recalled" rate (non-recalled cases shown as Recalled),
missed recalls (recalled items shown as "not affected" or "no recall"), a confusion matrix and
mean latency per stage, and writes `eval/results-<mode>.json` (`results-live-think-on.json` for a
live run with `--thinking on`).

**Mock-mode results (MOCK: rule-based stand-ins, not Nebius models):**

| Metric | Mock |
|---|---|
| Accuracy | 53.3 % (16/30) |
| False "Recalled" rate | 16.7 % (3/18): c15 Igloo made after the window, c18 Lay's with a different date, c23 Peloton Bike+ with unknown serial |
| Missed recalls | 1/12 (c09: the mock extractor cuts lot `09023:22` at the colon) |
| Recalls caught / sent to check | 6 / 5 (the mock extractor misses most model numbers) |
| Unrelated products flagged | 0/6 |
| Mean latency | < 1 ms per stage (no network) |

These numbers describe the offline fallback only. **Live results with Nebius Token Factory have
not been run yet.** The date- and serial-based cases (c15, c18, c23) need more than identifier
matching, so they are expected to stay hard in live mode too.

## Static demo (GitHub Pages)

`npm run build:static` writes a self-contained site to **`docs/`**. It is the same frontend as
`public/` plus the pipeline modules, run **entirely in the browser**:

- The pipeline (`src/pipeline/run.js`) and the deterministic mock client
  (`src/nebius/mock-core.js`) are loaded as plain ES modules. The build walks the import graph
  from `src/demo/browser.js` and fails if any module needs a Node built-in.
- `docs/demo-data.json` holds the 14 SAMPLE records and the recorded mock output (the receipt
  transcription the vision step replays for any photo).
- `public/app.js` calls `window.RR_API` instead of `fetch('/api/…')` when the demo shim is
  present, so the UI code is shared, not forked.
- A banner says **"Demo mode: sample data, AI steps replayed from recorded mock output."** It is
  in the HTML itself, so it shows even before the scripts run. Nothing leaves the browser: the
  Playwright test fails if the page requests anything outside its own origin.

To publish: GitHub → Settings → Pages → *Deploy from a branch* → `main` / **`/docs`**. All paths
are relative, so it works at `https://<user>.github.io/recall-radar/`. ES modules do not load
from `file://`, so to try it locally serve the folder (for example `npx serve docs`).
`test/static-demo.test.js` fails if `docs/` is out of date with the sources: rerun
`npm run build:static` and commit `docs/` after changing `public/` or the pipeline.

| Static demo, mobile | Static demo, desktop |
|---|---|
| ![](screens/05-static-demo-results-mobile.png) | ![](screens/06-static-demo-desktop.png) |

## API

- `GET /api/status`: client mode, resolved models, Nemotron flag, data mode and record count
- `POST /api/check`: body `{ "text": "..." }`, `{ "image": "data:image/jpeg;base64,..." }`
  or `{ "items": [{ "name": "...", "brand": "...", "model": "...", "lot": "..." }] }`.
  Returns the report JSON (items, matches, evidence, pipeline calls and timings).
- `GET /api/samples`: sample inputs for the demo buttons.

## Limitations (v0.2)

- **Not tested against the live services yet.** The build machine could not reach Token
  Factory or the agency APIs. The live code paths are unit-tested with fake HTTP responses only.
- Default model ids are best guesses. Run `npm run models` and set `RR_MODEL_*` if needed.
- Sample data is fictional and small (14 records). Real recall text is much messier (lot
  ranges, "all lots", date windows), and the openFDA lot and model parsers are heuristics.
- NHTSA has no bulk JSON feed. Vehicles are checked per make, model and year at query time.
  Car-seat equipment recalls need NHTSA's flat-file download (planned for v0.2).
- US agencies only. Australia (ACCC Product Safety) is planned.
- The demo-mode extractor is rule-based and much weaker than the real LLM (for example, it
  takes the first word as the brand).
- The static demo only ever runs the mock: it never calls Token Factory (the key must stay on
  a server).
- Recall Radar is a helper, **not an official notice**. Always confirm with the linked source
  or the manufacturer.

## Licence

[MIT](LICENSE) © 2026 James Malone
