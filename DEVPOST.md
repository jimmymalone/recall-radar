# Devpost submission draft: Recall Radar

Fill every `[[LIVE: …]]` placeholder from the live run before submitting. Delete this line and
the notes in *italics* when done.

---

**Project name:** Recall Radar

**Tagline:** Paste an order email, snap a receipt or type a list. Find out if anything you own has been recalled, and what to do about it.

**Links**
- Demo video: `[[VIDEO URL]]`
- Code (MIT): https://github.com/jimmymalone/recall-radar
- Try it (static demo, sample data, no key needed): `[[PAGES URL, e.g. https://jimmymalone.github.io/recall-radar/]]`
- Live app (if hosted): `[[LIVE APP URL or remove]]`

---

## Inspiration

Products get recalled every week: infant sleepers, space heaters, peanut butter, eye drops.
Many are never returned, often because their owners never hear about the recall, or can't tell
whether *their* one is affected. In CPSC's own analysis of 865 closed recalls (FY2013–FY2016),
recalls announced by press release had a consumer-level correction rate of just 6%
([CPSC Recall Effectiveness Workshop, recall data](https://www.slideshare.net/slideshow/cpsc-recall-effectiveness-workshop-recall-data/78744492)).
Recall notices are written for regulators. They list model
numbers, UPCs and lot codes that nobody remembers, and they are spread across several agencies
(CPSC, FDA, NHTSA). We wanted to start from what people do have, such as a receipt, an order
confirmation or a rough list, and let AI do the matching, without ever overclaiming.

## What it does

- **Three ways in:** paste order or receipt text, take a photo of a receipt or label, or type a list.
- **Extracts each product:** brand, name, model, size, UPC, lot/batch code and date.
- **Checks it against official recall data:** US CPSC, openFDA food, drug and device
  enforcement reports, and NHTSA vehicle recalls.
- **Explains every result in plain English:** *Recalled / Check needed / Not affected / No
  recall found*, why it matters, what to do (refund, repair, replace, stop using), what to check
  next ("look for lot GL4471 on the bag"), and a link to the official source.
- **Shows its evidence:** a confidence score and a field-by-field table (brand ✓, model ✓,
  lot ?). A match is never claimed without a source record.
- **Household watchlist:** save products in the browser (nothing stored on the server) and
  re-check them all with one tap, plus a weekly calendar reminder (`.ics`) that links back to
  the app.
- **Static demo:** the whole pipeline also runs client-side on sample data, so judges can try it
  without a key. It is clearly labelled "Demo mode: sample data, AI steps replayed from recorded
  mock output".

## How we built it

A Node.js server with **no runtime dependencies** and a vanilla-JS, mobile-first, accessible
frontend. Every AI step runs on **Nebius Token Factory**, called directly through its
OpenAI-compatible REST API (no SDK, router or proxy). The pipeline is five stages:

1. **Ingest:** validate text, photo or saved items.
2. **Extract:** a vision-language model transcribes photos; an instruct model in JSON mode
   turns text into structured products.
3. **Retrieve:** Token Factory embeddings find the nearest recall records, combined with exact
   lookup on model number, UPC and lot code, so an identifier match is never missed.
4. **Re-rank and explain:** an **NVIDIA Nemotron** reasoning model judges each candidate
   (match / possible / no match) and writes the explanation.
5. **Report:** confidence = 70 % deterministic field evidence + 30 % model verdict.

At startup the app calls `GET /v1/models` and resolves each role to a model that is actually in
the catalogue (env override → configured candidates → preferred pattern such as `/nemotron/i`
→ fallback pattern).

### Nebius Token Factory usage, per model

| Role | Endpoint | Model used | What it does | Live latency (median) |
|---|---|---|---|---|
| Vision | `POST /v1/chat/completions` with `image_url` | `[[LIVE: vision model, e.g. Qwen/Qwen2.5-VL-72B-Instruct]]` | Transcribes receipt and label photos, keeping codes exact | `[[LIVE: ms]]` |
| Extract | `POST /v1/chat/completions`, `response_format: json_object` | `[[LIVE: extract model, e.g. meta-llama/Llama-3.3-70B-Instruct]]` | Text → product JSON (brand, model, UPC, lot, …) | `[[LIVE: ms]]` |
| Embed | `POST /v1/embeddings` | `[[LIVE: embed model, e.g. Qwen/Qwen3-Embedding-8B]]` | Dense retrieval over `[[LIVE: N]]` recall records (cached on disk, embedded once) | `[[LIVE: ms per query]]` |
| Re-rank / explain | `POST /v1/chat/completions` (reasoning) | **NVIDIA Nemotron**: `[[LIVE: rerank model, e.g. nvidia/Llama-3_3-Nemotron-Super-49B-v1_5]]` | Decides match / possible / no match per candidate and writes "why it matters" and "what to do" | `[[LIVE: ms]]` |
| Model check | `GET /v1/models` | – | Resolves every role to a model that exists | `[[LIVE: ms]]` |

End-to-end check (paste text, 4 products): `[[LIVE: total ms]]`. Receipt photo: `[[LIVE: total ms]]`.
Tokens per check: `[[LIVE: prompt / completion tokens]]`.

### NVIDIA Nemotron

The core safety decision, "is this the recalled product?", is made by a Nemotron reasoning
model. Nemotron models are the first re-rank candidates, and `/nemotron/i` is also the
preferred fallback pattern, so one is picked whenever the catalogue has it. Reasoning is toggled
with Nemotron's system-prompt switch (`/no_think` by default, `/think` with
`RR_RERANK_THINKING=on`), and `<think>` blocks are stripped before the JSON is parsed.
On a labelled set of `[[LIVE: N]]` product/recall pairs: reasoning off `[[LIVE: accuracy, ms]]`,
reasoning on `[[LIVE: accuracy, ms]]`. `[[LIVE: one sentence on which we chose and why]]`

### Guard-rails

- **No invented identifiers:** any model, UPC or lot the extractor returns that is not in the
  source text is dropped, and the user is told.
- **Closed world:** the re-ranker can only cite candidate ids it was shown.
- **Evidence-anchored confidence:** "Recalled" needs a hard identifier match (model, UPC, lot,
  or an "all lots" recall). The model alone cannot raise a result to "Recalled".

### Built with AI

To be clear: Recall Radar was built with substantial help from an AI coding assistant,
**Claude** (by Anthropic), which wrote much of the code, tests and documentation under my
direction. `[[Edit: describe your own part, e.g. the idea, design decisions, review, live testing]]`
Claude is a build tool only: all of the app's own AI inference runs on Nebius Token Factory.

## Challenges we ran into

- **Not overclaiming.** A false "Recalled" is scary and a false "safe" is dangerous. We moved
  the final call from the model to deterministic field evidence, with the model as a 30 %
  signal and the explainer.
- **Messy recall data.** Lot ranges, "all lots", date windows and free-text `code_info` fields
  in openFDA. The parsers are heuristics. `[[LIVE: what broke on real data and how we fixed it]]`
- **Model names change.** Hard-coding model ids is fragile, so the app checks `/v1/models` at
  startup and falls back by pattern.
- **A demo judges can run without a key.** The pipeline modules were split so they also run in
  the browser, and the static build fails if any of them needs Node.
- `[[LIVE: anything else from live testing, e.g. JSON-mode support, rate limits]]`

## Accomplishments that we're proud of

- An end-to-end pipeline where every match comes with its evidence and an official source.
- 81 offline tests covering every stage, plus two headless-browser tests (server app and
  static demo).
- Zero runtime dependencies, and an accessible, mobile-first UI.

## What we learned

`[[LIVE: model choices, latency, Nemotron reasoning on vs off, JSON mode behaviour]]`

## What's next

- Australia's ACCC Product Safety recalls and NHTSA car-seat (equipment) recalls.
- Automatic scheduled re-checks (today it is a weekly calendar reminder), and watchlist sharing across a household.
- "This isn't my product" feedback to tune the thresholds.
- Streaming progress so each stage shows as it finishes.
- Hosting the app on Nebius, next to the models.

## Built with

`nebius-token-factory` · `nvidia-nemotron` · `qwen` · `llama` · `embeddings` · `node.js` ·
`javascript` · `html5` · `css3` · `openfda` · `cpsc-recall-api` · `nhtsa-api` · `playwright` ·
`github-pages`

*(Adjust the model tags to the models actually used, from `npm run models`.)*
