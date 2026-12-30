# Review checklist

Why this exists: a previous review passed on unit tests and static code
reading alone, and shipped runtime/visual bugs those cannot see — a Web
Audio filter-Q mistake, see-through cross-fades, game state that was
computed but never rendered, and privacy copy that no longer matched the
code. Every PR is reviewed against this list. **A review that did not run
the app is not a review.**

## 1. Run the app in real Chromium (mandatory)

- [ ] Serve the app (`npm start`) and open it in a real Chromium/Chrome —
      not a DOM stub, not a screenshot of someone else's run.
- [ ] **Exercise every feature and every game** touched by the PR, plus a
      smoke pass over the rest: pick each pet type, poke the pet, talk
      (or simulate the mic path), every game button, every action button,
      the More fun sheet (songs, voice FX, stickers, quests, photo
      booth, bedtime, routine, board/playtime games), grown-ups gate and
      settings, sleep/wake, change pet.
- [ ] Watch the console the whole time: zero uncaught exceptions, zero
      failed module/asset loads. A console error is a finding even if the
      screen "looks fine".
- [ ] Audio paths actually heard/measured, not assumed: voice repeat,
      pitch/formant FX, songs, game sounds. Check filter parameters
      (e.g. biquad Q), gain staging and node cleanup on stop — these are
      inaudible in code review and in unit tests with stubbed contexts.
- [ ] Animations watched end to end: cross-fades are opaque (no
      see-through double-exposure), no layer left at partial opacity, no
      pose/colour jump between idle/sing/blink, timers cleaned up.

## 2. Visual screenshots at three viewports (mandatory)

- [ ] Screenshot the stage (and any screen the PR touches) at
      **390×844**, **360×640** and **844×390 landscape**, pet selected.
- [ ] Measure, don't eyeball: arena height and pet bounding box at each
      viewport; the pet must be the dominant element (the features panel
      once squeezed the 360×640 arena to 194px / pet 112×174 — the sheet
      layout restored arena 377px / pet 214×335; do not regress this).
- [ ] No clipped/overlapping controls, no horizontal scroll, every game
      and action button visible without side-scrolling, tap targets
      ≥48px, sheet open and closed states both checked, landscape sheet
      does not cover the pet.
- [ ] Attach the screenshots (or their measurements) to the PR/review.

## 3. Game state → render audit (every field)

- [ ] For each game/feature in the PR, list every state field and point
      at the render code that displays it. A field that is computed,
      scored or saved but never rendered is a bug (or dead code — delete
      it), not a detail.
- [ ] The reverse too: everything on screen (score, timer, stars, mood,
      needs bars, streak, captions, karaoke highlight) traces back to
      live state and updates when the state changes — no stale HUD.
- [ ] Win/lose/timeout/quit paths all reach a rendered end state and
      reset cleanly for the next round.

## 4. No silent catch masking

- [ ] Grep the diff for `catch`: every catch either recovers visibly,
      logs/reports, or rethrows. An empty/`return null` catch that turns
      a broken feature into a silently missing feature fails review
      unless a test proves the fallback behaviour is intended.
- [ ] Fallbacks (e.g. 3D → emoji pet, mic denied, storage unavailable)
      are exercised in the browser, not just present in code.

## 5. Privacy data-flow trace

- [ ] Trace child data end to end for anything the PR touches: mic audio
      (where buffered, how long kept, what deletes it — timer, mic off,
      leaving the stage), recordings/replay, photo-booth images, names,
      settings, progress/stickers in storage. Every copy and every timer
      accounted for.
- [ ] Nothing leaves the device: no network calls, no analytics, no
      external fonts/assets (the launch-invariants test helps, but verify
      in the browser's network panel too).
- [ ] Privacy copy (`privacy.html`, grown-ups settings text, store copy)
      still matches the traced behaviour word for word. If behaviour
      changed, copy changes in the same PR. Retained/stale copy that
      over- or under-states what happens to a child's voice is a blocker.
- [ ] Sharing/export paths (photo card share/download) stay behind the
      grown-ups gate.

## 6. Tests and invariants

- [ ] `npm test` green, including launch invariants (offline cache list
      covers every script, IDs exist, no external references).
- [ ] New behaviour has a test that would have failed before the change;
      layout/sheet behaviour has static invariants plus the Chromium
      measurements from §2 (unit tests cannot see layout).
- [ ] New assets/songs/names have an `ASSETS.md` row with
      licence/provenance before they land; the hero-artwork publish gate
      in `ASSETS.md` is respected (no store screenshots from gated art).

## 7. Merge conflicts

- [ ] When merging, **keep the branch version** of conflicted app files
      unless the reviewer has run both versions and recorded why the
      other side wins. Never resolve a conflict by picking a side
      untested — re-run §1–§2 after any conflict resolution.
- [ ] GitHub pushes go as a single batch with one approval; no push
      without the owner's go-ahead.

## 8. Real-phone speed and heat (release gate)

- [ ] Before any Play release: the device protocol in
      [`PERFORMANCE.md`](PERFORMANCE.md) §3 run on real mid/low-end
      Android phones — cold/warm/offline pet load, 15–20 min sustained
      play, frame rate, battery and heat/throttling recorded there.
      Desktop Chromium numbers do not substitute; until recorded, the
      check is **not done** and must be listed as such.

## Reviewer sign-off

The reviewer states explicitly: app run in Chromium (version/viewports),
features/games exercised, screenshots taken, console clean, state→render
audit done, catches checked, privacy trace done. Anything not done is
listed as not done — silence is not a pass.
