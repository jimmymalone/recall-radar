# Recall Radar: demo video script (target 2:45, hard limit 3:00)

For the Nebius AI Builder Hackathon (Devpost). One take per shot; cut together afterwards.

**Legend**
- **LIVE KEY**: needs `NEBIUS_API_KEY` (and ideally `RECALL_DATA=live`). Record after the key arrives.
- **NO KEY**: can be recorded now from the static demo (`docs/`) or `npm start` in demo mode.
- `[[LIVE: …]]`: a number or name to fill in from the live run (`npm run models`, the "How this
  was checked" table). Never read out a number that was not measured.

**Honesty rules for the recording**
- If a shot shows SAMPLE data, the yellow banner and the "SAMPLE RECORD" tags stay on screen,
  and the narration says "sample data".
- Shots of the static demo are labelled on screen: *"Static demo: recorded mock output"*.
- Real recalls shown in LIVE shots must be on the agency website at recording time; show the
  source link opening.

**Setup:** Chrome at 1280×800 for desktop shots; phone (or Chrome device mode, 390×844) for the
receipt shot. Clear the watchlist first (localStorage). Font zoom 110 %.

---

## Shot list

| # | Time | Key? | Picture | Narration |
|---|---|---|---|---|
| 1 | 0:00–0:15 | NO KEY | Close-ups: a baby sleeper, a jar of peanut butter, a crumpled receipt. Title card "Recall Radar". | "Every week products get recalled: sleepers, heaters, food. Most of them stay in people's homes, because nobody connects the recall notice to the thing in the cupboard." |
| 2 | 0:15–0:25 | NO KEY | Agency recall page scrolling past model numbers and lot codes. | "Recall notices are written for regulators: model numbers, UPCs, lot codes, spread across different agencies. Recall Radar starts from what you actually have." |
| 3 | 0:25–0:55 | **LIVE KEY** | Desktop, live mode (no demo banner). Paste a real order email that includes a product from a current CPSC or FDA recall. Press **Check for recalls**. Results: chips "1 recalled · … no recall found". | "Paste an order confirmation. A Llama model on Nebius Token Factory pulls out each product in JSON mode: brand, model, size, lot. Then it's matched against official CPSC and FDA recall data." |
| 4 | 0:55–1:15 | **LIVE KEY** | Open the Recalled card: *Why it matters*, *What to do*, evidence table (Brand ✓, Model ✓), confidence meter. Click **Official source record**; the agency page opens. | "Every result says why it matters and what to do, and shows its evidence: which details matched the official record, and a link to the source. No source record, no match." |
| 5 | 1:15–1:40 | **LIVE KEY** | Phone: **Receipt photo** tab, photograph a real receipt (or the sample receipt printed). Results, then open "How this was checked" to show the transcript. | "Or just snap a receipt. A vision-language model on Token Factory, `[[LIVE: vision model]]`, reads it, keeping the lot codes exactly as printed, and the same pipeline runs." |
| 5-alt | 1:15–1:40 | NO KEY | Same flow in the static demo, banner visible. On-screen label: *"Static demo: recorded mock output"*. | "…here in the static demo, which replays recorded output from the mock on sample data." (Use only if the live shot fails.) |
| 6 | 1:40–1:55 | NO KEY | **Save all to watchlist**, then **Re-check all**; a status changes. | "Save everything to a household watchlist. It stays in your browser, and you re-check with one tap when new recalls come out." |
| 7 | 1:55–2:35 | **LIVE KEY** (numbers) | Architecture diagram from the README, with the four Token Factory roles highlighted one by one, then the "How this was checked" table with real per-stage times. | "Under the hood it's four Token Factory roles. One: a vision model transcribes photos. Two: an instruct model extracts products as JSON. Three: Token Factory embeddings, `[[LIVE: embed model]]`, find candidate recalls, combined with exact model, UPC and lot lookup. Four, the decision: **NVIDIA Nemotron**, `[[LIVE: rerank model]]`, reasons over each candidate and writes the plain-English explanation. At startup the app asks `/v1/models` which models exist, so every role resolves to a real one. A full check took `[[LIVE: total ms]]` milliseconds." |
| 8 | 2:35–2:50 | **LIVE KEY** (numbers) | Split screen: Nemotron `/no_think` vs `/think` on the labelled set, accuracy and latency. Then a "Not affected" card (right brand, wrong lot). | "We tested Nemotron with reasoning off and on: `[[LIVE: accuracy/latency off vs on]]`. And the model can't overclaim: confidence is anchored in field evidence, invented identifiers are dropped, and 'Recalled' needs a hard identifier, so the right brand with the wrong lot is 'Not affected'." |
| 9 | 2:50–3:00 | NO KEY | End card: GitHub URL, Pages demo URL, "Built on Nebius Token Factory · NVIDIA Nemotron · MIT". | "Recall Radar: open source, built on Nebius Token Factory. Try the demo at the link below." |

**Total:** 9 shots. **LIVE KEY:** 3, 4, 5, 7, 8. **NO KEY:** 1, 2, 5-alt, 6, 9.

## Recording checklist

- [ ] `npm run models` output saved; fill the model names above.
- [ ] Pick 1–2 real recalls (CPSC + FDA) that are in the live cache; write the order email around them.
- [ ] Per-stage times from "How this was checked" for one paste check and one photo check.
- [ ] Nemotron reasoning on/off numbers (PLAN.md section 6).
- [ ] Keep narration under 3:00: read it aloud with a timer before recording.
- [ ] Upload (unlisted YouTube or Vimeo), put the URL in `DEVPOST.md`.

## Backup plan (no key by recording day)

Record everything from the static demo with the banner visible, use 5-alt, and say plainly in
shot 7: "This recording uses sample data and recorded mock output; the live pipeline calls
these four Token Factory models." Do not show invented latency numbers.
