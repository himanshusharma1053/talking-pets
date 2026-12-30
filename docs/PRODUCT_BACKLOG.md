# Talking Pets — Product Backlog

_Product Owner + Business Analyst review, 30 Dec 2026. Evidence: read README/ROADMAP/ASSETS/PLAY_STORE, `index.html`, pet/feature modules; served locally (HTTP 200); `npm test` = 463/463 pass. No code was changed for this review. Visual/device QA remains separate — unit tests do not prove the runtime experience (see AGENTS.md lesson)._

## 1. Feedback on progress: verdict

**Breadth is no longer the problem. Discoverability, first-minute magic, publish rights, and performance are.**

What exists already (well ahead of ROADMAP.md, which is now stale):

- **9 pets** (Miso, Biscuit, Clover, Dumpling, Rusty, Tangelo, Coco, Pebble, Sparkle), talk-back with pitch-shifted replay, 6 voice FX + replay, spoken reactions, pokes/dizzy, eye/head follow.
- **27 activities**: 9 scored games (Boxing, Swing, Catch, Bubbles, Football, Piano, Hide, Copy me, Match) + Paint/Dress/Bath + 7 board games (Tic-Tac-Toe, Pair Match, Ladders & Slides, Four in a Row, Rock Paper Scissors, Reaction Race, Pet Race) + 11 playtime games (Stack, Runner, Slice, Maze, Treat Match, Fishing, Tap Race, Bowling, Hoops, Rings, Balloon Pop).
- **Retention loop built**: needs/mood (hunger/clean/sleepy/fun, gentle floors, 12h decay cap — correctly non-punitive), stars, 24 stickers, wardrobe/props unlocks, daily present, 3 daily quests, 3 picture prompts, return greetings.
- **Family/adult hooks built**: 7 public-domain sing-alongs with karaoke, My Day routine, bedtime mode + lullaby + breathing, photo-booth cards with parent-gated share.
- **Trust position is genuinely strong**: no ads, no accounts, no tracking/analytics, no internet permission on Android, mic audio in-memory only (forgotten ≤2 min), parent gate, age modes (Toddler/Standard/Calm), big buttons/high contrast/reduced motion/captions. This is the differentiator vs incumbent talking-pet apps — protect it in every decision below.

Gaps that matter most:

1. **The best stuff is buried.** The stage shows 12 game buttons + 8 action buttons; songs, voice FX, present, quests, prompts, stickers, photo booth, bedtime, My Day, board and playtime games all hide behind one "⭐ More fun" sheet. A 4-year-old will not find them; a parent demoing the app won't either. We built a retention engine and hid it.
2. **No first-60-seconds design.** Picker offers 9 pets with no guidance, then the mic permission moment and "say hello" magic are left to chance. Talk-back is the viral hook; if the first session is poking buttons, we've lost the demo.
3. **⛔ Publish gate (ASSETS.md)**: 6 of 9 pets use AI-generated hero artwork (`assets/pets/*.webp`, shipped as separate per-pet files) with commercial rights unverified. Monkey/penguin/unicorn are still code-built 3D — so the picker also looks inconsistent. Nothing ships publicly until this clears or the art is replaced. Trademark check for "Talking Pets" is also open. (The `privacy.html` contact placeholder was resolved 30 Dec 2026: parents are directed to the developer contact details on the Play listing.)
4. **Performance**: ~~`js/hero-assets.js` is 2.3 MB of data-URL images parsed upfront for all pets, plus 2.1 MB vendored three.js~~ — fixed 30 Dec 2026 (QA3): hero art ships as per-pet WebP files, picker uses ~110KB of thumbnails for all 9 pets (3D pets pre-rendered, no WebGL at startup), three.js dynamic-imports only when a 3D pet is picked. First load 5.28MB → 0.81MB measured; 1MB budget enforced by launch-invariants test. Rights-safe build switch (item 3) still open.
5. **Viral loop is thin**: photo cards exist (parent-gated share — correct), but there's no occasion/reason to make one, no two-pet/sibling moment, and no parent-facing "look what we made" framing. Voice clips are rightly not exportable by default (child voice = sensitive); cards are the safe shareable.
6. **Monetisation decision is time-sensitive**: PLAY_STORE.md plans **Free**, which on Play **cannot later become paid**. IAP can be added later, but adding Play Billing means internet permission + Families-policy IAP rules, weakening the "cannot send anything anywhere" promise. Decide consciously before first upload (see §6).

## 2. Principles (non-negotiable)

- Child-safe: no ads, no tracking/analytics SDKs, no loot boxes/random paid rewards, no streak punishment, no nagging, no dark patterns, no external links in child UI, no chat/UGC, no personal questions.
- Stars/stickers are earned by playing, **never sold**. Any money is parent-gated, in the grown-ups area only, one-time, no consumables, no child-facing shop or prices.
- No copyrighted characters, songs, names, art or sounds. Every new asset/song/game name gets an ASSETS.md row before it lands (existing rule — keep it).
- Offline-first, on-device only. Any feature needing a server needs a fresh privacy review and explicit owner approval.
- One-thumb, pre-reader friendly: icons + spoken lines first, text as support. Test at 390×844, 360×640, 844×390 in a real browser (per AGENTS.md).

## 3. Prioritised backlog

Impact/Effort: H/M/L. Effort assumes one builder, existing modules reused.

### NOW (next 2–4 weeks; ship-blockers + activation)

| # | Item | Impact | Effort |
|---|------|--------|--------|
| N1 | **First-60-seconds**: guided "pick → say hello → hear it back → one poke → one game" onboarding; mic ask explained to parent first, graceful no-mic path | H | M |
| N2 | **Surface the retention engine**: "Today" card on stage (present, 1 quest, 1 prompt, song of the day); promote Songs/Voice FX/Photo/Board/Playtime to visible picture tiles; demote duplicate/low-use stage buttons | H | M |
| N3 | **Rights gate resolution path**: record provider/plan/terms in ASSETS.md *or* build hero-art kill-switch + 3D fallback so a rights-safe build is always shippable; trademark check for store name; real contact email | H (blocker) | S–M |
| N4 | **Performance budget + lazy loading**: per-pet hero images as files loaded on pick (not 2.3 MB data-URL JS), defer three.js until a 3D pet/game needs it, picker thumbnails small; budget: first interactive < 3s on mid Android, JS parsed before picker < 500 KB | H | M |
| N5 | **Shareable moment v2** (viral, safe): occasion cards (birthday/thank-you/well-done), two-pet co-star card, parent-gated share with pre-written caption; no voice export, no child photo | H | M |
| N6 | **Real-device + visual QA pass** on 2 phones (cheap + recent): talk-back latency, TTS, every game, sheet at 3 viewports; fix list before any store submission | H | M |

### NEXT (1–3 months; retention + family)

| # | Item | Impact | Effort |
|---|------|--------|--------|
| X1 | **Family pass-and-play hub**: explicit 2-player framing for board games, turn banner, adult difficulty (gentle/easy/challenge already in playtime), "play with a grown-up" prompts | H | M |
| X2 | **Collection completion**: sticker album goals ("3 to go!"), wardrobe try-on preview, place unlocked props in the room, gentle weekly theme (e.g. garden week) — no streaks, no expiry pressure | M–H | M |
| X3 | **Sibling profiles** (on-device only): 2–3 picture profiles, each keeps pet/stars/outfit; parent-gated add/remove; no names required (pick an icon/colour) | M–H | M |
| X4 | **Care depth**: tooth-brushing, potty, room scenes (kitchen/bath/bedroom/garden) with swipe, day/night from real clock, pet yawns at bedtime | M | L |
| X5 | **Parent corner value**: weekly on-device summary for grown-ups (favourite games, songs sung — counts only, never recordings/transcripts), screen-time gentle wind-down timer | M | M |
| X6 | **Accessibility round 2**: switch-access/keyboard order audit, colour-blind-safe palettes in Match/Treat Match, captions for songs by default in Calm mode | M | S–M |
| X7 | **Store launch kit**: screenshots/feature graphic from cleared art only, listing aimed at parents, closed-test recruitment (12 testers/14 days if required) | H | M |

### LATER (3+ months; only after retention is proven)

| # | Item | Impact | Effort |
|---|------|--------|--------|
| L1 | Parent-gated one-time unlock packs (extra pets/rooms/song pack) — see §6 guardrails | M | L |
| L2 | Commissioned/licensed rigged `.glb` hero characters replacing shape-built/hero-sprite pets (ROADMAP estimate $300–1,500/character) | H | L |
| L3 | Recorded voice lines + cartoon sound pack (licensed) replacing device TTS/synth burp/toot/etc. | M | L |
| L4 | Seasonal events (original art, public-domain-safe themes), birthday mode | M | M |
| L5 | iOS via Capacitor (needs Mac + Apple account), tablet-optimised layout | M | L |
| L6 | Localisation of UI/spoken lines (start with one language, parent-selected) | M | L |
| L7 | Two pets on screen talking to each other (repeat chain) — delightful but animation/perf heavy | M | L |

**Explicitly not building**: ads, analytics/tracking, accounts/cloud sync, chat, child-facing shop, purchasable currency/stars, loot/random rewards, streaks with loss, push notifications to children, voice-clip sharing, photo-of-child features, copyrighted songs/characters (incl. "Wheels on the Bus" until rights clear — already excluded in code).

## 4. Top 5 next enhancements — ready to build

### 1. First-60-seconds onboarding (N1)
- **Story**: As a parent handing over my phone, I want my child to hear the pet repeat them within a minute, so the magic lands before attention wanders.
- **Acceptance**: First launch only; ≤4 steps, each skippable by parent; mic rationale shown to grown-up before OS prompt; if mic denied/off, onboarding completes via poke+game and never re-nags that session; talk-back success = pet repeats + celebration; works in Toddler/Calm modes; state stored on-device; re-runnable from grown-ups settings; screenshots at 3 viewports + real-device check attached to PR.

### 2. "Today" card + discoverability rework (N2)
- **Story**: As a returning child, I want to see today's present/quest/song without digging, so I have a reason to play now and come back tomorrow.
- **Acceptance**: Stage shows one Today card (present state, next quest, song of day) tappable into existing features-ui flows; Songs, Voice FX, Photo booth, Board, Playtime reachable in ≤2 taps from stage with picture+label tiles; no stage control smaller than current tap targets; arena height on 360×640 not reduced vs today; quests/prompts/present logic unchanged (reuse progress.js/needs.js); reduced-motion respected.

### 3. Rights-safe build switch + lazy asset loading (N3+N4)
- **Story**: As the owner, I want a build I can legally publish and that loads fast on a cheap phone, so launch isn't blocked by art rights or jank.
- **Acceptance**: Single flag/config excludes hero artwork (3D pets for all 9) and build-web verifies no `assets/pets`/`hero-assets.js` in `www/` when off (test in rights.test.js style); hero images shipped as separate files, loaded only for picked pet + picker thumbs; three.js deferred for hero pets; measured before/after: bytes before picker, time-to-interactive on throttled profile recorded in PR; no visual regression (opaque idle layer rule preserved); ASSETS.md updated with whichever path is chosen.

### 4. Occasion photo cards + two-pet co-star (N5)
- **Story**: As a parent, I want to send a cute card my child made to family, so the app spreads by proud-parent sharing — safely.
- **Acceptance**: Card templates: Birthday, Thank you, Well done, Just because (original text/art only); optional second pet co-star with its outfit; child picks stickers/frame, share/save only after parent gate (existing rule); no child photo, no voice, no name/location metadata in exported PNG (strip EXIF, generic filename); works offline; card preview matches export at 900×1125.

### 5. Family pass-and-play hub (X1, pulled forward — cheapest adult appeal)
- **Story**: As a parent/sibling, I want obvious two-player games with clear turns, so we play together instead of me just supervising.
- **Acceptance**: "Play together" entry grouping the 7 board games + Reaction/Pet Race; player icons (pet vs pet, no names needed); turn banner + spoken turn cue (mutable); difficulty choice before start; win = celebration for both, no loser-shaming copy; mid-game quit returns cleanly; scores/best kept per game as today.

## 5. Risks

| Risk | Severity | Mitigation |
|------|----------|------------|
| Hero image rights unverified (ASSETS.md gate) — store rejection/takedown, unprotectable IP | **Blocker** | N3: document provider terms or replace art; kill-switch build; no store screenshots from gated art |
| "Talking Pets" name conflicts/trademark; generic name = weak search ranking | High | Trademark + Play search check before listing; consider distinctive subtitle/name while keeping descriptive keywords |
| Performance on low-end Android (2.3 MB data-URL JS + three.js) | High | N4 budgets, lazy load, test on cheap device; cap confetti/particles in Calm/reduced-motion |
| Mic/TTS variance across Android brands; echo/feedback, latency killing talk-back magic | High | N6 device matrix; VAD already adaptive — verify in noisy room; always offer no-mic play |
| Feature sprawl → confusing IA, maintenance load (20k lines JS, 27 activities) | Medium | N2 IA rework; freeze new games until activation/retention proven; delete/merge weakest duplicates if usage (parent summary) shows neglect |
| Families policy / COPPA / GDPR-K: any future IAP, sharing, or analytics changes declarations | Medium | §6 guardrails; re-run PLAY_STORE.md checklist per release; privacy.html updated before behaviour changes |
| Child voice sensitivity | Medium | Keep in-memory ≤2 min rule; never export/share voice; parent copy states this plainly |
| Solo-owner bus factor: keystore, Play account, contact email | Medium | Back up upload key + passwords; document in PLAY_STORE.md (already); use durable contact email |

## 6. Monetisation (child-safe, parent-gated only)

**Recommendation: launch free with no IAP; prove retention first; decide the Free-vs-paid Play lock-in consciously before first upload** (Free can never become paid; IAP can be added later but requires billing + internet permission + new Families declarations, diluting the privacy promise).

If/when monetising, only these shapes:
- **One-time parent unlock packs** bought inside the grown-ups area after the parent gate: e.g. "Extra pets pack", "Song pack 2 (public-domain)", "Rooms pack". Everything in the free app stays free; no child ever sees a price, a locked-pet tease, or a shop.
- **No** consumables, currency, stars-for-money, subscriptions aimed at children, ads, or sponsored content. A parent subscription is possible later only with clear cancel/restore and offline grace — not recommended at this scale.
- Restore purchases, family-library sharing where Play allows, prices shown only to parents, refund-friendly copy.
- Alternative worth pricing before launch: paid-upfront (e.g. £2.99–£4.99) with "no ads, no IAP, ever" as the pitch to parents — simpler trust story, but far lower install volume and no free trial funnel. This is an owner decision; the backlog works either way until N3/X7.

## 7. Privacy-safe metrics

No analytics SDK, no tracking, no server. Measure with aggregates and consent only:

- **Store aggregates (Play Console)**: installs, store-listing conversion, D1/D7/D28 retention, crash/ANR rate, rating + review themes, uninstall rate. North star: **weekly returning families** (retention × installs), guardrails: crash-free ≥99.5%, rating ≥4.5, zero privacy complaints.
- **On-device parent summary (X5)**: counts only (sessions, favourite games, songs, quests done) shown to grown-ups; leaves device only if a parent manually shares a screenshot. Never recordings, transcripts, or timestamps of a child's voice.
- **Qualitative**: closed-test parent diary (5 questions/week), moderated play sessions with 3–5 families per release, support-email themes.
- **Release gates**: talk-back success in device QA, time-to-interactive budget (N4), 463+ tests green, visual pass at 3 viewports, ASSETS.md row for every new asset.
- **What we will not collect**: child identifiers, voice, location, contacts, behavioural profiles, advertising IDs — even "anonymised".

## 8. Suggested sequence

1. N3 rights decision + N4 perf (unblocks everything) → 2. N1 onboarding + N2 Today/discoverability → 3. N6 device QA → 4. X7 store kit + closed test → 5. N5 cards + Top-5 #5 family hub for launch-week sharing → 6. NEXT items by closed-test parent feedback, not by adding more games.
