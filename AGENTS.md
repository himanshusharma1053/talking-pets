# AGENTS.md — Talking Pets

Instructions for any agent (or human) working in this repository.

## Review rules (non-negotiable)

A previous review passed on unit tests + static reading and shipped
runtime/visual bugs: a Web Audio filter-Q error, see-through cross-fades,
game state computed but never rendered, and privacy copy that no longer
matched the code. Therefore, for every PR:

1. **Run the app in real Chromium.** A review agent must RUN the app, not
   just read code. Static review alone never approves a PR.
2. **Runtime-smoke every feature and every game** in that Chromium:
   pets, poke/talk, all games, all actions, the More fun sheet, songs,
   voice FX, photo booth, bedtime, grown-ups gate/settings, sleep/wake.
   Console must stay clean; audio paths must be exercised, not assumed.
3. **Visual screenshots at 390×844, 360×640 and 844×390 landscape**,
   with arena/pet measurements. The pet must stay large (features panel
   behind the "More fun" sheet, never back in flow shrinking the stage).
4. **No silent catch masking.** Every `catch` recovers visibly, reports,
   or rethrows; a fallback that hides a broken feature needs a test
   proving it is intended, and must be exercised in the browser.
5. **Privacy data-flow trace.** Follow child data (mic audio, replay
   buffer, photo cards, storage) through every copy and timer; confirm
   nothing leaves the device and that `privacy.html` / settings copy
   still matches the code exactly.
6. **Game state → render audit, every field.** Each state field must be
   rendered somewhere; each rendered value must trace to live state.
   Computed-but-unrendered state is a bug.

Full checklist: [`docs/REVIEW_CHECKLIST.md`](docs/REVIEW_CHECKLIST.md).
The reviewer states what was actually run; anything not done is listed
as not done.

## Assets and rights

- `ASSETS.md` is the canonical licence/provenance inventory (summary in
  `docs/ASSET_PROVENANCE.md`). Every new asset, song, sound, font or
  game name gets a row there before it lands.
- ⛔ The AI-generated hero artwork is under a publish gate (commercial
  rights for Muse-app-generated images unverified — see `ASSETS.md`).
  Do not claim a licence we do not have, do not strip watermarks/Content
  Seal markings, and do not use gated art in store screenshots.

## Working agreements

- Merge conflicts: **keep the branch version** of conflicted app files
  unless both versions were run and the reason to take the other side is
  recorded. Re-run the Chromium smoke + screenshots after resolving.
- GitHub pushes: single batch, one approval. No push without the
  owner's go-ahead.
- `npm test` must stay green, including launch invariants (offline
  cache covers every script; no external network references).
