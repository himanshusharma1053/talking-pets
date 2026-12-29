# Talking Pets — Launch QA Report

Branch `feat/launch-polish-ui-animation`, audited 29 Dec 2026 (evening).
**Snapshot caveat:** other agents were editing source files throughout this
audit. Findings were re-verified against the tree at the end; anything fixed
in parallel is listed separately (§4) rather than as an open bug. Re-run
`node --test` once the branch settles before trusting the counts below.

## 1. Baseline

| Check | Result |
|---|---|
| `node --test` at audit start | **111 pass / 0 fail** (~2.1 s) |
| `node scripts/build-web.js` | OK — copies 10 entries to `www/` (gitignored, safe). `www/` ≈ 3.0 MB, of which `vendor/` (three.js) ≈ 2.1 MB |
| Mid-audit rerun | 110/111 — one transient failure (`every scene…` vs a half-rewritten `styles.css`), caused by parallel edits, gone on rerun |
| `node --test` at audit end | **162 pass / 0 fail** (111 existing + 51 new, §3) |
| Build at audit end | OK |

No commit, no push, no source files touched by this audit. New files only:
three test files (§3) and this report.

## 2. Audit findings

### Clean
- **No TODO/FIXME/XXX, `debugger`, or `console.log/debug` in shipped code**
  (only the dev server and build script log). Now pinned by a test.
- **No external URLs or network calls in the app.** The only `fetch` calls
  are same-origin: recorded sounds (`sounds/*.wav`) and the service
  worker. No analytics, ads, accounts, or third-party SDKs. Android
  manifest removes the `INTERNET` permission (`tools:node="remove"`),
  requests only `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS`, and
  `allowBackup="false"`. This matches the privacy claims.
- **`innerHTML` (8 sites in `js/app.js`) is not an XSS risk today:** every
  interpolation is app-owned data (pet names/emoji from `pets.js`,
  countdown words, card faces, wardrobe ids, palette colours, generated
  confetti styles, thumbnail data-URLs). No user text, saved data, or
  network data reaches it. Keep it that way — if pet names ever become
  editable, these sites need escaping or `textContent`.
- **localStorage keys** (all device-only, all read defensively):
  `talking-pets-settings`, `talking-pets:best:<game>`,
  `talking-pets:outfit:<pet>`, `talking-pets:paint:<pet>`,
  `talking-pets:onboarded`, `talking-pets:mic-primed`, plus a
  `talking-pets:probe` write/remove availability check with an in-memory
  fallback. No audio, names, or identifiers are stored.
- **Accessibility basics are mostly good:** `lang="en"`, title, 49
  `aria-label`s, every static button has an accessible name (now tested),
  dialogs labelled by real headings, `aria-live` on banner/results/pet
  name, `:focus-visible` ring (added during this audit), reduced-motion
  handling, safe-area insets, `100dvh`.

### Open issues, ranked

**P1 — launch blockers (not code defects)**
1. `privacy.html` still contains the literal placeholder
   `[CONTACT EMAIL]`. Play requires a working contact and a public URL
   (see `PLAY_STORE.md` §5). Must be replaced before submission.
2. Play Families/closed-testing requirements (12 testers × 14 days for
   newer personal accounts, data-safety form, target-audience declaration)
   are process, not code — start the clock early; it is the long pole.

**P2 — should fix before launch**
3. **Service worker is network-first for everything** (`sw.js` fetch
   handler). On flaky (not absent) connectivity every asset waits on the
   network before falling back to cache, so a poor connection makes the
   installed PWA slower than offline. It also caches responses without
   checking `response.ok`, so a 404/500 can be stored and served later.
   And `cache.addAll(SHELL)` is atomic: one missing file kills offline
   install entirely. `icons/icon-180.png` is referenced by the page but
   not in `SHELL` (harmless online, missing offline on iOS).
   Suggestion: cache-first for the shell, check `ok` before `put`, add
   the 180 icon.
4. **Zoom is disabled** (`maximum-scale=1, user-scalable=no` in
   `index.html`). Deliberate for a toddler game, but it also blocks
   low-vision grown-ups in the settings/privacy text and fails WCAG
   1.4.4. Consider allowing zoom and relying on `touch-action` to stop
   double-tap zoom in the play area.
5. **Dialogs declare `aria-modal="true"` but do not trap focus**, do not
   close on Escape, and do not return focus to the opener (gate, parents,
   results). Keyboard/switch users can tab into the page behind.
6. **The pet canvas has no keyboard or screen-reader equivalent.** Poking
   zones and most games (boxing, bubbles, hide, penalty, catch steering)
   are pointer-only; the canvas itself has no role/label. Acceptable for
   the target age, but say so in the store listing rather than implying
   full accessibility.
7. **Identical/ cryptic accessible names in generated controls:** every
   paint swatch is `aria-label="Colour"`; wardrobe items announce raw ids
   (`partyhat`, `shades`); memory cards announce `Card 3` without face or
   matched state. Cheap to improve with friendly names.

**P3 — minor / defensive**
8. Corrupt-but-valid settings JSON with `volume: null` or `""` reads as
   volume **0** (silent pet) instead of the 0.8 default, because
   `Number(null) === 0` (`js/settings.js`). Only reachable via hand-edited
   or legacy storage; one-line fix (`typeof saved.volume === 'number'`).
9. `gateQuestion(() => 1)` yields "undefined times undefined" / answer
   `100`, and `pickLine(lines, -0.1)` yields `undefined`. Both are
   unreachable with real `Math.random` (range [0,1)); noted for API
   robustness only.
10. The mic stream stays **open (but disabled) on the pet-picker screen**
    after choosing "another pet" — the OS mic indicator stays lit while
    no pet is on screen. Privacy-conscious parents may read that as
    "still listening". Consider `voice.stop()` on change-pet and
    reconnecting on the next pick (permission is already granted, so no
    new prompt).
11. If `speechSynthesis` ever wedges with `speaking === true`, the mic
    never reopens and a 200 ms poll runs forever (`openMic`). Add a
    timeout ceiling (e.g. force-reopen after ~10 s).
12. `serve.js` (dev only, not shipped): path check `file.startsWith(ROOT)`
    is prefix-based; a sibling directory sharing the prefix could be
    served. Localhost-only, low risk, but trivial to harden with a
    trailing separator.

### Performance hotspots (low-end Android is the risk)
- **Picker thumbnails render 8 full 3D scenes synchronously at startup**
  (`renderThumbnails` in `js/pet3d.js`, called at module load in
  `app.js`), each building the whole pet + props + wardrobe, then
  `toDataURL`. This blocks first paint behind the splash. Measure on a
  cheap phone; options: render lazily/idle, cache data-URLs, or ship
  pre-rendered PNGs.
- **Always-on render loop** at `devicePixelRatio` up to 2 with
  antialiasing and 1024px shadow maps. There is a good adaptive step
  (pixel ratio drops if frames average >22 ms) but it never drops below
  1.0 and never disables shadows/antialiasing — on a very weak GPU that
  floor may still miss 30 fps. Consider a second degradation step.
- **three.js is 2.1 MB of the 3.0 MB bundle** — parse/compile cost on
  first load is the main cold-start cost after thumbnails. It is bundled
  (no CDN), which is right for offline/privacy; just budget for it.
- Per-frame DOM work is modest but present: `renderHud` writes text and
  toggles classes every frame, match board rebuilds a signature string
  per frame, `pointermove` calls `getBoundingClientRect` per event.
  Fine on modern phones; watch for jank on the low-end device in §5.
- Sounds: 18 WAVs (~632 KB) fetched/decoded on first pet pick, with
  generated fallbacks until loaded — good pattern, no action.

## 3. Tests added (51, all passing)

| File | Tests | Covers |
|---|---|---|
| `tests/qa-pure-logic.test.js` | 28 | Edge cases for pets/state/settings/vad/actions/games/sounds: junk ids, unknown events, corrupt saved settings, gate-question arithmetic sweep, detector restart + noise-floor retention, cue timing, head-poke window boundary, `newRecord`/`cleanOutfit`/paint/dress refusals, tuning-constant invariants, piano scale/tunes |
| `tests/qa-animation-audio.test.js` | 14 | New pure helpers: clamp/envelope/easings/hop pose/blink/look target/seeded random/groove, `peakLevel`, `conditionSamples` (normalise, no clip, no mutation, junk input), level smoothing, `classifyMicError` codes |
| `tests/launch-invariants.test.js` | 9 | Shipped-file agreement: every `$('id')` exists in the page (or is app-created), game/action buttons ↔ `GAMES`/`ACTIONS`, dialog labelling, every button has an accessible name, no external URLs/`eval`, no debug leftovers, SW cache list names real files and covers every script, manifest icons exist, build copies only real files incl. runtime essentials |

One of my own invariants initially false-positived on `#mic-skip`
(created dynamically by the app); the test now accepts app-created ids.
No existing test was modified.

**Not covered by unit tests** (needs device/manual, §5–6): WebGL
rendering and picking, real mic/VAD against room noise, TTS voice
selection, AudioWorklet on Android WebView, Capacitor permission flow,
service-worker update cycle, rotation/resize, backgrounding, low-memory
kills.

## 4. Found during audit, fixed in parallel (verified gone at end)

- Dress-up `choose('toString')` passed the `in WARDROBE` check via the
  prototype chain and made `wear()` throw — now refused.
- Results card could survive a change of pet — `closeOverlays()` on
  change-pet now clears it.
- Double-tap on mic retry could open two mic streams — `micConnecting`
  guard added; mic primer/permission states handled.
- Snore loop could stack intervals — `startSnoring` now no-ops if
  already running; confetti timer tracked/cleared.
- No visible keyboard focus — `:focus-visible` ring added.
- VAD hardened against NaN/odd readings, threshold capped so a noisy
  room never demands a shout, hysteresis on utterance end.

## 5. Launch QA checklist

### Device matrix (minimum)
- [ ] Cheap Android (2–3 GB RAM, e.g. Galaxy A0x / Redmi A-series), current WebView
- [ ] Recent Android (Pixel 9 Pro — Himanshu's phone)
- [ ] Android tablet (large screen, landscape)
- [ ] iPhone (Safari PWA install + in-browser) — mic/TTS differ most here
- [ ] iPad if available; desktop Chrome/Edge/Firefox for the web version
- [ ] Foldable or split-screen if handy (resize stress)

### Microphone permission flows
- [ ] First run: primer explains before any OS prompt; "Not now" → games/taps work, no nagging loop
- [ ] Allow → pet repeats speech; mic indicator only while a pet is awake/idle
- [ ] Deny at OS prompt → friendly notice + retry path; app fully playable
- [ ] Deny permanently ("don't ask again") → retry explains where to re-enable
- [ ] Revoke permission in system settings mid-session → pet notices, no crash, notice shows
- [ ] Grown-ups mic toggle off → stream stops (indicator off); on → reconnects without re-prompt
- [ ] Bluetooth headset / wired mic connect + disconnect mid-session
- [ ] Phone call / alarm / another app grabs mic mid-utterance → recovers after
- [ ] Noisy room (TV, siblings): pet doesn't trigger on background; quiet child still heard
- [ ] Pet never repeats its own TTS lines or sound effects (echo check, speaker at max)

### Offline & lifecycle
- [ ] Airplane mode cold start (installed PWA and Android app): everything works incl. sounds
- [ ] Poor/flaky Wi-Fi (not off): startup not slower than offline (see P2-3)
- [ ] Background mid-game / mid-utterance / while sleeping → resume clean, no stuck state, snoring resumes only if still asleep
- [ ] Rotate portrait↔landscape on picker, stage, every game, gate, settings
- [ ] Split-screen / resize / fold-unfold
- [ ] Kill and relaunch: settings, best scores, outfits, paint persist; nothing else does
- [ ] Clear storage / reinstall: clean first-run, primer shows again
- [ ] Low battery / battery saver: frame rate degrades gracefully, audio intact
- [ ] Long session (30 min): no slowdown, heat, or memory growth (watch repeated pet changes)

### Low-end Android specifics
- [ ] Cold start to picker interactive: time it; splash never stuck (8 s failsafe exists)
- [ ] Thumbnail grid appears without multi-second freeze
- [ ] Each game at playable frame rate; bubbles/boxing taps register where aimed
- [ ] Rapid button mashing, multi-touch (two fingers) — no double actions, no zoom, no scroll
- [ ] Small screen (≤5.5"): all 12 game + 8 action buttons reachable, nothing clipped

### Play Families / store readiness
- [ ] `[CONTACT EMAIL]` replaced; privacy policy hosted at a public URL; in-app copy matches
- [ ] Data safety: "no data collected/shared"; `RECORD_AUDIO` declaration written
- [ ] Target audience declared; Families policy self-check (no ads/links/purchases — verify no external links anywhere, incl. privacy page)
- [ ] Grown-up gate cannot be bypassed by back button / rotation / rapid tapping
- [ ] Content rating questionnaire (cartoon boxing pads only)
- [ ] Store listing: icon 512, feature graphic, ≥4 screenshots, "no ads / nothing leaves the device" up front
- [ ] Closed test: 12+ testers opted in for 14 continuous days (start early)
- [ ] versionCode bumped; release bundle signed with upload key; test the **release** build, not just debug
- [ ] TalkBack pass on picker, gate, settings (canvas games are pointer-only — P2-6)

## 6. Manual test script for Himanshu (phone, ~15 min)

Do this on the Pixel first, then repeat steps 1–6 on the cheapest Android
you can borrow. Note anything that feels slow, silent, or stuck.

1. **Fresh install, first run.** Open the app. Picker shows 8 pets with
   pictures (not emoji). Tap the lock (top right): a sums question in
   words appears. Answer wrong → new question. Answer right → settings
   open. Close them.
2. **Mic primer.** Pick Miso the cat. Before any system prompt, a
   grown-ups note explains the microphone. Tap **Allow microphone**,
   allow the system prompt. Say "hello Miso" at normal volume from arm's
   length: she repeats it back squeakier, mouth moving. Try a whisper,
   then a shout — neither should crackle or be inaudible.
3. **No self-echo.** Turn volume to max, stay silent for 20 seconds
   after she speaks. She must not repeat herself or trigger on her own
   sounds. Tap Feed/Milk/Dance and stay silent — same check.
4. **Pokes and buttons.** Tap head three times fast → dizzy. Tap belly,
   tail, feet. Press every action button once (Feed, Milk, Ball, Pie,
   Jump, Dance, Toot). Sleep → snoring, buttons greyed; tap pet → wakes.
5. **Every game, briefly.** Boxing, Swing, Catch, Bubbles, Football,
   Piano, Hide, Copy me, Match, Paint, Dress up, Bath. In each: start,
   score at least once, then quit with ✖. Finish one timed game fully:
   stars count up, ribbon shows, Play again works, ✔ closes. Beat your
   score → "New best score!".
6. **Paint & dress persist.** Paint the cat, dress her up, change pet,
   come back — paint and outfit still there. Force-close the app,
   reopen — still there.
7. **Deny the mic.** System settings → app → microphone → Don't allow.
   Reopen, pick a pet: friendly notice, taps/games still work, no crash.
   Re-allow via the notice button.
8. **Grown-up settings.** Gate → turn **Microphone** off (mic indicator
   goes out), **Pet talks** off (reactions become sounds only), volume
   slider down/up. Kill and reopen the app: settings remembered.
9. **Rotation & background.** Mid-game, rotate the phone both ways;
   switch to another app for a minute and back; take/lock the screen
   while the pet sleeps, unlock — snoring and state make sense.
10. **Airplane mode.** Turn it on, force-close, reopen: pick a pet, talk
    to it, play a game with sound. Everything must work. Turn it off.
11. **Mashing.** Two thumbs, tap everything fast for 30 seconds,
    including changing pets repeatedly. No freeze, no stacked sounds, no
    zoom, no stuck overlays.
12. **Soak.** Leave a pet idle 5 minutes: occasional attention-seeking is
    fine; constant chatter, mic triggering on room noise, or battery/
    heat drain is not.
