# Performance — pet load, build time, and the real-phone check

Honest status first: **no real-phone speed or heat check has been done
yet.** Everything below is desktop/VM measurement and code structure.
Chromium on a fast machine cannot tell us how a mid/low-end Android
phone feels after 15 minutes of fur shells, or whether it throttles.
That check is a release gate (§3), not a nice-to-have.

## 1. Pet load path (what a tap costs)

Picking a sculpt pet runs, in order:

1. A still picture of the pet shows at once — poke/talk/games already
   work on it. It is also the permanent fallback if anything later
   fails; it is never removed before the 3D view exists.
2. `js/pet3d.js` + `vendor/three.*.js` (~2.1MB) dynamic import —
   fetch + parse/evaluate is one main-thread block.
3. `js/sculpt.js` import, then `loadSculpts([id])` downloads that pet's
   `models/<id>/` files (~0.8MB) and unpacks them.
4. `createPetView` — geometry and picture upload + shader compile,
   synchronous.
5. The still crossfades (360ms) into the 3D living room;
   reduced-motion keeps the instant swap.

Mitigations in `js/app.js` / `sw.js`:

- **Intent warming**: hover or keyboard focus on a card warms that
  pet's code; touch-down additionally starts that pet's own files
  (hover-sweeping the grid must not download all six pets). Deduped per pet; a failed
  warm retries on pick. Nothing loads for pets nobody approached,
  and three.js is still never in the picker first load.
- **Yield to paint between blocks**: `upgradeTo3d` awaits a double-rAF
  (120ms timeout arm for hidden tabs) before unpacking the pet and again
  before WebGL setup, and starts module fetches before the first
  yield, so the placeholder paints/bounces instead of freezing for
  the sum of blocks 2–4. The blocks themselves are **not** chunked —
  that is the next lever if the phone check shows a freeze.
- **Crossfade** of a cloned, inert placeholder over the new canvas,
  removed on `transitionend` or after 500ms; pointer-events off.
- **Service worker**: network-first for code/markup/styles (no mixed
  releases); stale-while-revalidate only for `vendor/` and
  `models/` so repeat picks don't revalidate megabytes first. Bump
  `CACHE` in `sw.js` whenever either changes.
- **Timing marks**: each upgrade records
  `talking-pets:pet-load:<petId>` (placeholder → 3D ready) via the
  Performance API; read with
  `performance.getEntriesByType('measure')` in DevTools or
  `chrome://inspect` on the phone.

## 2. Build time (measured 30 December 2026)

`npm run build` is copy-only (`scripts/build-web.js` gathers files
into `www/`; there is no bundler/minifier step). Measured on the dev
VM (Linux x86_64, Node v24.22.1), three runs:

| Run | Wall time |
| --- | --- |
| 1 (cold) | 0.61s |
| 2 | 0.31s |
| 3 | 0.27s |

Re-run later the same day under parallel builder load: 2.29s / 1.20s /
1.28s — i.e. the copy itself is sub-second; wall time is mostly npm
startup and machine contention, not app size.

Not measured: the Android Gradle
build (`npm run android:debug` / `android:release`) — no Android SDK
timing has been recorded; do not quote the web copy time as an app
build time.

## 3. Real-phone speed/heat check — NOT DONE, required before Play

Run on at least one mid-range and one low-end Android phone (the
audience's likely hardware), release build, battery saver off, then
again at ~20% battery. Record device, Android/Chrome version, build,
and every number below in this file; silence is not a pass.

- [ ] Cold start → picker interactive; first pick of each of the six
      sculpt pets: tap → placeholder, placeholder → 3D ready
      (`talking-pets:pet-load:*` measures), any visible freeze
      (long-task >200ms) during the still → living-room swap.
- [ ] Warm pick (second visit, SW active) for the same pets; offline
      pick after one online pick, and offline first-ever pick
      (still picture, no dead stage).
- [ ] Sustained play 15–20 min: games + dance + songs; frame rate
      (target ≥30fps per `SCULPT_BUDGET`), jank when switching pets
      10×, memory growth across switches.
- [ ] Heat/battery: device skin temperature feel + battery % used
      over the session; any thermal throttling (fps drop, dimming,
      OS warning) and at what minute it starts. A kids' app that
      makes the phone hot in one session fails this gate even if
      every frame is fast.
- [ ] Mic/voice loop latency on the same devices (repeat-back delay
      a child will tolerate), with Bluetooth headphones if available.
- [ ] Pass/fail per device with the numbers, and the fix list if
      failed (first levers: fewer
      fur shells on low tier, lower pixel ratio cap).

Until this section is filled in with real devices, do not claim the
app is "fast" or "runs well on phones" in store copy or the PR.
