# Software factory

A reusable way to build software with several agents without losing
quality, rights, or privacy along the way. It was written for Talking
Pets after PR #5, where unit tests and a static code review passed but
runtime and visual bugs still shipped to review (see
[Lessons from the PR #5 review](#lessons-from-the-pr-5-review)). The
pipeline below is the fix: nobody marks their own homework, the app is
actually run before anyone calls it done, and everything lands in one
batch that the owner approves once and merges themselves.

Reuse it on another project by keeping the stages, roles, and gates,
and swapping in that project's file-ownership map, viewports, and
rights/privacy rules.

## The pipeline at a glance

```
 Owner brief
     │
     ▼
 ┌─────────────┐   backlog, acceptance criteria, slices,
 │  PO / BA    │   file-ownership map, risks flagged up front
 └──────┬──────┘
        │  Gate 0 — Ready
        ▼
 ┌─────────────┐   parallel slices, one owner per file,
 │  Builders   │   tests written with the code
 └──────┬──────┘
        │  Gate 1 — Build complete (tests green, handoff notes)
        ▼
 ┌─────────────┐   independent; runs the app in Chromium,
 │     QA      │   exercises every feature/game, screenshots
 └──────┬──────┘
        │  Gate 2 — QA pass        ◄── bug loop ──┐
        ▼                                          │
 ┌─────────────┐   independent; runs the app too,  │
 │   Review    │   then reads the diff             │
 └──────┬──────┘                                   │
        │  Gate 3 — Review pass                    │
        ▼                                          │
 ┌─────────────┐   assets, songs, names, licences, │
 │  Copyright  │   generated-media provenance      │
 │    audit    │                                   │
 └──────┬──────┘                                   │
        │  Gate 4 — Rights clear                   │
        ▼                                          │
   Gates 5–6 — Privacy and performance evidence     │
        │                                          │
        ▼                                          │
 ┌─────────────┐   one push, one PR, one approval  │
 │ Single-batch│   request with all the evidence   │
 │     PR      │                                   │
 └──────┬──────┘                                   │
        ▼                                          │
   Owner merges  ── agents never merge ────────────┘
        (any bug found at any gate goes back to the
         builder who owns the file; QA retests)
```

Rules that hold at every stage:

- **Independence.** QA and Review are never the builder of the slice
  they are checking, and they start from the brief and the running
  app — not from the builder's summary of what should happen.
- **Evidence, not assertions.** A gate passes on artefacts: test
  output, screenshots, a rights entry, a data-trace note. "Should
  work" passes nothing.
- **No silent waivers.** If a gate cannot be checked (no device, no
  licence terms found), that is recorded as an open risk in the PR,
  not quietly skipped.
- **One batch, one approval.** Work accumulates locally until every
  gate passes, then goes up as a single push and a single PR. The
  owner is asked once, with everything in front of them, and the
  owner merges.

## Roles

| Role | Owns | Must not |
| --- | --- | --- |
| **Owner (user)** | The brief, priorities, final approval, the merge. Decides trade-offs the factory surfaces. | Be asked to approve half-finished or unevidenced work; be asked twice for the same batch. |
| **Orchestrator** | Running the pipeline: slicing, assigning, tracking gates and budget, assembling the PR. | Build a slice and also QA/review it; push before the gates pass. |
| **PO / BA** | Turning the brief into a backlog: user stories, acceptance criteria, out-of-scope list, risk flags (rights, privacy, performance), slice plan with file ownership. | Write acceptance criteria so vague that QA cannot fail them. |
| **Builders** | One slice each, in parallel, inside their owned files. Code plus tests plus handoff notes. Fixing their own bugs when QA/Review sends them back. | Edit another builder's files; add assets/songs/names without a rights entry; swallow errors silently. |
| **QA (independent)** | Running the app, exercising every feature and game, screenshots at the agreed viewports, bug reports with reproduction steps, retesting fixes. | Fix the bugs it finds (that destroys independence); pass a build it has not run. |
| **Reviewer (independent)** | Running the app first, then reading the diff for correctness, state/rendering mismatches, error handling, timers/listeners, and copy that no longer matches behaviour. | Review from the diff alone; approve their own code. |
| **Copyright auditor** | The rights inventory ([ASSETS.md](../ASSETS.md)): provenance and licence of every asset, sound, song, font, name, and generated image; the publish gate. | Clear an asset whose licence terms have not actually been seen. |

One person/agent may hold several roles across different slices, but
never builder + QA or builder + reviewer on the *same* slice.

## Stage 1 — PO / BA backlog

Before any code, the brief becomes a backlog the rest of the factory
can execute and verify:

1. **Stories with testable acceptance criteria.** "Kids can sing
   along" is not testable; "tapping a song starts it, the current
   line is highlighted, tapping stop silences it within a second"
   is.
2. **Out of scope, written down.** Especially anything declined
   before — closed items stay closed unless the owner reopens them.
3. **Risk flags up front.** New artwork → rights gate. Anything
   touching the microphone, storage, or a child's data → privacy
   gate. New heavy assets or animation loops → performance gate.
   Flagging late is how PR #5's privacy copy went stale.
4. **Slices sized for parallel work.** Each slice is independently
   buildable and testable, with a named owner and an explicit file
   list (next stage). Shared contracts (state shape, event names,
   asset manifest format) are agreed *before* builders start, so
   parallel slices meet in the middle instead of colliding.
5. **Budget check.** The backlog is sized against the weekly token
   budget (below), with reserve held back for QA, review, and the
   bug loop. If it does not fit, cut scope — never cut the gates.

**Gate 0 — Ready:** every slice has acceptance criteria, an owner, a
file list, and its risk flags. No slice starts without all four.

## Stage 2 — Builders in parallel slices

Parallelism only works with strict file ownership:

- **One owner per file per batch.** The ownership map is written in
  the slice plan. If two slices need the same file, they are not
  parallel slices — merge them, sequence them, or split the file
  first.
- **Shared files have a single integrator.** Files everything touches
  (`index.html`, `styles.css`, `js/app.js`, `sw.js` in this repo)
  are edited by one named builder/integrator who applies the other
  slices' agreed hooks, so there is never a merge fight or a
  half-wired feature.
- **Contracts before code.** State fields, function signatures, and
  asset formats are fixed in the slice brief. A builder who needs to
  change a contract stops and renegotiates it through the
  orchestrator — they do not quietly change it and break a sibling
  slice.
- **Tests ship with the slice.** Pure logic gets unit tests in
  `tests/`; anything visual or audible gets a note in the handoff
  saying exactly how QA should exercise it, because unit tests
  cannot see it (the PR #5 lesson).
- **No silent fallbacks.** A `catch` that swallows an error and
  carries on must have a test proving the fallback path works and a
  comment saying why silence is safe. Otherwise the error surfaces —
  in the console, in a test, or in QA — where it can be fixed.
- **No drive-by changes.** A builder who spots an unrelated problem
  reports it to the backlog; they do not fix it inside their slice
  and blur the diff the reviewer has to read.

Example ownership map for this repo (adapt per batch):

| Slice | Owned files (examples) |
| --- | --- |
| Games logic | `js/games.js`, `js/board-games.js`, `js/playtime-games.js` + their tests |
| Games UI | `js/board-ui.js`, `js/playtime-ui.js` |
| Pet rendering | `js/pet3d.js`, `js/hero-pet.js`, `js/hero-assets.js` |
| Voice/audio | `js/voice.js`, `js/vad.js`, `js/sounds.js`, `js/speech.js`, `js/songs.js` |
| Care/progress | `js/needs.js`, `js/progress.js`, `js/routine.js`, `js/routine-ui.js` |
| Shell/integration | `index.html`, `styles.css`, `js/app.js`, `sw.js`, `scripts/build-web.js` |
| Rights/privacy docs | `ASSETS.md`, `privacy.html`, `PLAY_STORE.md` |

**Gate 1 — Build complete:** `npm test` green, every slice's handoff
notes written (what changed, how to exercise it, known limits), and
the integrated app starts without console errors.

## Stage 3 — Independent QA (runtime and visual)

QA is where PR #5 would have been caught. QA does not read the
builders' summaries first; QA runs the app.

1. **Run it in Chromium** (`npm start`, then the local URL) — the
   real app, not a test harness.
2. **Exercise every feature and every game**, not just the ones that
   changed. A slice that touches shared state can break a game
   nobody edited. Walk the full list: talk-back (including
   microphone denied), pokes, every game start → play → results,
   dress-up, bath, buttons, grown-up settings gate.
3. **Screenshots at three viewports:** `390x844` (typical phone),
   `360x640` (small phone), `844x390` (landscape). Look at them:
   clipped controls, see-through fades, overlapping HUD, text that
   overflows, a pet rendered at the wrong size or transparency.
   Screenshots nobody looked at are not evidence.
4. **Audit state against screen.** For each game/feature, list the
   state fields (score, stars, mood, timer, streak…) and confirm
   each one that should be visible is actually rendered, updates
   when it changes, and resets when it should. State that exists
   but is never drawn was a PR #5 bug class.
5. **Console and errors.** Any console error, unhandled rejection,
   or Web Audio warning during the walk is a bug report, even if
   the screen "looks fine" — an invalid audio parameter (the PR #5
   Web Audio `Q` bug) can silence a sound with no visual symptom.
6. **Edge paths:** microphone denied, app backgrounded and resumed,
   offline/PWA reload, rapid repeated taps, switching pets
   mid-game, grown-up gate with a wrong answer.

**Gate 2 — QA pass:** full walk done, screenshots reviewed at all
three viewports, zero open blocker/major bugs, console clean.

## Stage 4 — Independent review (run the app, then read)

The reviewer also runs the app first — a review that never launches
the product is how PR #5 passed static review with runtime bugs in
it. Then, reading the diff, the reviewer checks specifically:

- **State/rendering agreement:** every new state field is rendered,
  persisted, or deliberately neither (with the reason in a comment).
- **Error handling:** every new `catch` either recovers visibly, is
  covered by a test of the fallback, or is removed. Silent catch =
  finding.
- **Timers, listeners, audio nodes:** everything started is stopped;
  intervals and `AudioContext` nodes do not leak across games, pet
  switches, or backgrounding. Anything holding a child's voice or
  data has a traced lifetime (see privacy gate).
- **Copy vs behaviour:** privacy text, settings labels, and store
  copy still describe what the code now does. Stale privacy copy
  retained after a behaviour change was a PR #5 bug class.
- **Tests actually test:** new tests fail if the feature is broken
  (spot-check by reasoning or mutation), not just assert constants
  back at themselves.
- **Diff hygiene:** no unrelated changes, no generated build output
  (`www/`) committed by hand, service-worker cache version bumped
  when shipped files change.

**Gate 3 — Review pass:** reviewer has run the app, all findings
fixed or explicitly accepted by the owner as backlog items.

## Stage 5 — Copyright audit

Every batch that adds or changes content passes a rights check,
recorded in [ASSETS.md](../ASSETS.md):

- [ ] Every new image, sound, song, font, icon, and name has a
      provenance entry: where it came from, who made it, licence,
      and whether that licence allows publishing in a commercial
      app.
- [ ] Generated media: provider and plan recorded, the terms relied
      on for commercial use in a published app, any required
      disclosure, and confirmation no third-party character/likeness
      was used as a reference input. Until then it sits behind the
      publish gate in ASSETS.md as development-only.
- [ ] Songs/tunes: words *and* tune both public domain (or licensed),
      arrangement original, `rights` record present in code where
      the pattern exists (e.g. `js/songs.js`).
- [ ] Sounds: licence notice shipped with the files (e.g.
      `sounds/LICENSE.txt` for the CC0 Kenney recordings).
- [ ] Vendored code: licence file present and copied into the build
      (e.g. three.js MIT in `vendor/LICENSE`).
- [ ] Names and branding: no third-party character, show, or brand
      names in the app, store listing, or artwork; nothing that
      implies endorsement.
- [ ] `tests/rights.test.js` (or equivalent) still passes and covers
      any new content type.

**Gate 4 — Rights clear:** ASSETS.md updated in the same batch; no
asset ships with "licence unknown". Unknown means it does not ship,
or it ships only behind an explicit, owner-accepted publish gate.

## Gates 5 and 6 — Privacy and performance

### Privacy (children's app — treat as a hard gate)

- [ ] **Trace child data end to end.** For anything captured (voice
      above all): where copies live (buffers, variables, storage),
      every timer that retains or deletes it, and every path that
      clears it early (mic off, pet switch, backgrounding, leaving
      the app). A copy or timer nobody traced is a finding.
- [ ] Nothing recorded leaves the device; no new network calls, no
      analytics/ads/tracking SDKs, Android still requests no
      internet permission unless the owner explicitly changes that
      promise.
- [ ] `localStorage`/on-device keys inventoried: what is stored,
      why, and that uninstall/clear-storage deletes it.
- [ ] `privacy.html` and any store data-safety answers updated in
      the same batch if behaviour changed — copy and code never
      diverge across a release.
- [ ] Grown-up gate still guards settings, purchases (there are
      none), and any future record/share feature.
- [ ] Microphone denied/off: every other part of the app still
      works, and nothing nags the child.

### Performance

- [ ] First load and asset weight: new images/audio sized and
      compressed for phones; total shipped size change stated in
      the PR.
- [ ] Animation runs smoothly on a modest phone viewport — no
      per-frame allocations or layout thrash introduced; long tasks
      checked in Chromium during the QA walk.
- [ ] No leaked timers/listeners/audio nodes after repeated game
      starts, pet switches, and background/resume cycles.
- [ ] Offline still works: service worker caches the new files,
      cache version bumped, PWA reload tested offline.
- [ ] Battery/heat sanity: nothing polls or animates at full rate
      while hidden or idle.

**Gates 5–6 pass** on the checklists above, evidenced in the PR —
not on the builder's say-so.

## The bug loop

Bugs found at any gate follow the same loop, whoever found them:

1. **Report** with: severity (blocker / major / minor), exact
   reproduction steps, viewport/device, screenshot or console
   output, and expected vs actual. "Looks wrong" is not a report.
2. **Fix by the builder who owns the file.** QA and the reviewer do
   not fix — independence is worth more than speed. If the owner of
   the file is unavailable, the orchestrator reassigns ownership
   explicitly in the batch notes.
3. **Retest by QA** (the finder, where possible): the original
   reproduction now passes, plus a regression pass over the
   surrounding feature/game and anything sharing its state.
4. **Reviewer re-checks** the fix diff if the bug was a review
   finding or the fix touches contracts, privacy, or rights.
5. **Add the test that would have caught it** — unit, rights, or a
   QA checklist item — so the same class cannot silently return.
6. **Loop limit:** if the same bug survives two fix/retest rounds,
   stop and escalate to the owner with options (simplify, cut the
   feature, accept with a recorded risk). Do not burn the weekly
   budget on a third blind attempt.

Minor/cosmetic bugs may be deferred to the backlog only with the
owner's explicit say-so, recorded in the PR. Blockers and majors
never ride along silently.

## Token budget — weekly only

The factory is planned against the **weekly** token allowance only.
Additional/top-up tokens are not part of the plan and are touched
only if the owner explicitly authorises it for a named piece of
work.

- **Size the backlog to the week.** At Gate 0, estimate each stage's
  share and keep a reserve: as a starting split, roughly 40%
  building, 20% QA, 15% review + rights/privacy/performance, 25%
  bug loop and PR assembly. A plan that spends everything on
  building has already decided to skip the gates.
- **Value per token orders the backlog.** Highest child/owner value
  first, so if the week runs short, what slips is the nice-to-have —
  never QA, rights, or privacy.
- **Parallelism is not free.** More builders means more handoffs,
  integration, and retest. Run the fewest parallel slices that meet
  the deadline; two or three well-owned slices beat six colliding
  ones.
- **Reuse evidence.** Screenshots, QA walks, and rights entries are
  written once and referenced by every later stage — nobody re-runs
  or re-reads what a previous gate already evidenced.
- **Mid-week checkpoint.** Before the weekly reset, if a large share
  of the allowance remains, pull the next backlog items forward
  (bigger jobs first) rather than letting it expire; if little
  remains, freeze scope and protect the reserve for gates and the
  bug loop.
- **Stop rules.** When the reserve is the only budget left, no new
  slices start. When a bug hits the loop limit, escalate instead of
  spending. Unfinished work is parked in the backlog with its state
  written down, so next week resumes instead of restarting.

## Stage 6 — Single-batch PR, one approval, owner merges

1. **Accumulate locally** until Gates 0–6 pass. No incremental
   pushes, no "draft PR to see CI" unless the owner asks — each
   push costs the owner an approval and fragments the evidence.
2. **One push, one PR**, containing the whole batch: code, tests,
   ASSETS.md/privacy updates, and docs together.
3. **The PR description carries the evidence** (template below):
   what changed and why, test results, QA walk + viewports,
   screenshots, rights/privacy/performance gate outcomes, known
   risks and deferred items.
4. **One approval request** to the owner, summarising the batch and
   linking the PR. If review comments come back, collect *all* of
   them, fix through the bug loop, and push **one** follow-up batch
   with one re-approval — not a drip of single-fix pushes.
5. **The owner merges.** Agents never merge their own PR, never
   force-push over the owner's changes, and never treat "looks
   good" in chat as a merge instruction unless the owner says merge.
6. **After merge:** confirm CI green on the merged result, update
   the roadmap/backlog, and file any deferred items where next
   week's PO/BA pass will find them.

## Definition of done

A batch is done when **all** of these are true:

- [ ] Acceptance criteria from the backlog demonstrably met in the
      running app.
- [ ] `npm test` green, including new tests for new logic and for
      every bug fixed in the loop.
- [ ] QA walk complete: every feature/game exercised in Chromium,
      screenshots reviewed at 390x844, 360x640, and 844x390,
      console clean.
- [ ] Independent review done by someone who ran the app and was
      not a builder of the slices reviewed.
- [ ] Rights audit recorded in ASSETS.md; publish gate state
      explicit.
- [ ] Privacy trace done; `privacy.html` matches behaviour.
- [ ] Performance checklist done; shipped-size change stated.
- [ ] No open blocker/major bugs; deferred minors listed with owner
      agreement.
- [ ] Single-batch PR raised with evidence; owner approved once
      and merged it themselves.
- [ ] Roadmap/backlog updated; lessons from this batch added below
      if the factory itself needs to change.

## Checklists and templates

### Slice brief (PO/BA → builder)

```
Slice:            <name>
Owner:            <builder>
Owned files:      <explicit list — nothing outside this list>
Contract:         <state fields / signatures / formats agreed>
Acceptance:       <testable criteria>
Risk flags:       <rights / privacy / performance, or none>
Out of scope:     <explicitly not this slice>
How QA exercises: <steps, viewports, edge paths>
```

### Builder handoff (builder → QA/Review)

```
Changed:          <files + one line each>
Tests:            <added/updated, result of npm test>
Exercise it:      <exact steps to see the feature working>
Known limits:     <honest list — QA will find them anyway>
Rights/privacy:   <new assets or data flows, or "none">
```

### Bug report (QA/Review → builder)

```
Severity:         blocker | major | minor
Where:            <feature/game, viewport, build/commit>
Reproduce:        <numbered steps>
Expected:         <...>
Actual:           <...>  (+ screenshot / console output)
```

### PR description

```
## What and why
<batch summary, backlog items closed>

## Evidence
- Tests: <command + result>
- QA: full walk in Chromium; screenshots 390x844 / 360x640 / 844x390 attached
- Review: independent, app run before diff read; findings resolved
- Rights: ASSETS.md updated; publish gate: <clear | still gated, why>
- Privacy: data trace done; privacy.html <updated | unchanged because …>
- Performance: shipped size <before → after>; offline reload checked

## Risks and deferred
<known limits, deferred minors with owner agreement, open questions>
```

## Lessons from the PR #5 review

PR #5 ("Realistic hero pets + voice FX + nursery rhymes") passed its
unit tests and a static review, then drew review comments the owner
judged subpar — issues our own review and tests should have caught.
The bug classes, why they slipped through, and the countermeasure
now built into this factory:

| Bug class | Why it was missed | Factory countermeasure |
| --- | --- | --- |
| Web Audio parameter bug (invalid `Q`) silencing/mangling sound | Unit tests assert numbers, not audible output; nobody listened with the console open | QA exercises every sound path in Chromium; any console/audio warning is a bug report (Stage 3.5) |
| See-through fades / visual transparency errors | No screenshots were taken or looked at | Mandatory screenshots at 390x844, 360x640, 844x390, reviewed by QA (Stage 3.3) |
| Game state computed but not rendered | Tests verified the state; nobody compared state against screen | State-vs-screen audit for every game/feature (Stage 3.4); reviewer checks state/rendering agreement (Stage 4) |
| Privacy copy retained after behaviour changed | Copy and code changed in different heads at different times | Privacy gate requires copy/code in the same batch; reviewer checks copy vs behaviour (Gates 5, Stage 4) |
| Silent `catch` fallbacks hiding failures | Static review skimmed error handling; fallback paths had no tests | No silent catch without a fallback test + comment (Stage 2); reviewer flags every new `catch` (Stage 4) |
| Child-data copies/timers not fully traced | Retention logic reviewed as code, not as a data lifetime | End-to-end child-data trace: copies, timers, early-clear paths (Gate 5) |
| Review done from the diff alone | "Tests green + diff looks right" felt like enough | QA and reviewer must run the app; independence from builders (Stages 3–4) |
| Fragmented pushes/approvals | Work pushed as it was produced | Single-batch PR, one approval, owner merges (Stage 6) |

The general lesson: **unit tests prove the logic you thought of;
only running the app shows the product the child gets.** Every gate
above exists because one of those rows happened.

## Adapting this factory to another project

Keep: the stage order, role independence, evidence-based gates, bug
loop, weekly-only budgeting, single-batch PR with owner merge.
Replace: the ownership map, QA viewports/devices, the feature walk
list, and the rights/privacy/performance checklists with that
project's equivalents. If a project has no child data or no shipped
assets, its privacy/rights gates shrink — but they are answered
explicitly ("none, because…"), never deleted.
