# Assets, licences and rights inventory

Copyright / trademark audit for publishing Talking Pets as the owner's own
app, carried out 30 December 2026 over the whole working tree (code, assets,
sounds, songs, fonts, names), excluding `www/` (build output, git-ignored)
and `.git/` history. This is a practical inventory, not legal advice.

## Gemini turnaround provenance (30 December 2026)

- Owner generated six original turnaround sheets (front/side/back) in
  Gemini Nano Banana Pro under paid Google AI Pro, from the original
  prompt recorded in chat (original cute 3D character, no existing
  cartoon likeness, no text/watermark request): Biscuit cream puppy,
  Miso grey kitten, Clover white bunny, Dumpling panda, Rusty fox,
  Tangelo orange kitten. Local-only sources:
  `assets-src/gemini-turnarounds-2026-12-30/{biscuit,miso,clover,dumpling,rusty,tangelo}.jpg`
  (git-ignored, not shipped). Sculpts are being redesigned from these
  references; Muse hero thumbs/fallback are being disconnected.
- Owner-reported Gemini terms answer (30 Dec 2026): commercial use
  permitted, Google claims no ownership, no attribution / revenue /
  territory limits, SynthID provenance marking, Play AI-generated
  content declaration required.
- Independent clause check (30 Dec 2026, official sources): Google
  Terms of Service state Google will not claim ownership of generated
  original content and users retain any IP rights they have; no express
  commercial/derivative-3D grant, exclusivity or indemnity was found,
  and no express commercial prohibition in the generated-content
  clauses. Gemini app images carry invisible SynthID + C2PA metadata;
  do not strip provenance or market as solely human-created. Sources:
  https://www.gstatic.com/policies/terms/pdf/20260730/4te5pybt/google_terms_of_service_en-GB_gb.pdf
  https://policies.google.com/terms/generative-ai/use-policy
  https://support.google.com/gemini/answer/17405358?hl=en-GB
  https://ai.google.dev/gemini-api/terms?hl=en (API paid route is
  distinct from consumer subscription)
- Play gate remains: record subscription receipt/terms version, make
  Play AI-generated-content declaration, and obtain written Google
  clarification or legal opinion before claiming unrestricted rights.

## ⛔ Publish gate — generated hero images (read first)

The realistic pet artwork is **AI-generated imagery** and its commercial
rights are **not yet verified**. Do not publish (Play Store, public web
release, or any commercial use) until this gate is cleared:

- Files: `assets/pets/*.webp` (19 files: idle/sing/blink for puppy, kitten,
  bunny, panda, fox, tangelo, plus `garden.webp`) are the local sources;
  they ship embedded as base64 data URLs in `js/hero-art/*.js` (generated
  by `scripts/build-hero-art.mjs`, byte-identical, lazy-loaded per picked
  pet; picker thumbnails in `js/hero-art/thumbs.js`, the six hero ones
  downscaled from the same gated idle artwork) because the GitHub
  connector pushes UTF-8 text only. The raw generated
  sources and generation receipts are in `assets-src/` (local-only, see
  below).
- Provenance (recorded 30 December 2026, from the owner): the hero
  pictures were generated on **30 December 2026 in the Muse app via
  Muse Image (Meta)**, at the owner's request, from **original prompts**
  asking for original characters. **No third-party or copyrighted
  character, logo, likeness, stock photo or downloaded artwork was used
  as an input** — in particular no Talking Tom / Outfit7 assets or
  reference images. The raw generated sources and `image_gen` receipts
  are kept locally in `assets-src/` as evidence; the shipped cutouts
  were then cut out / recoloured / repaired locally by
  `scripts/build-hero-assets.py`.
- Terms position — **no commercial licence is claimed, because none has
  been found**: the Muse Supplemental Terms of Service
  (EU/UK/Australia/New Zealand), effective 1 December 2026
  (<https://muse.ai/terms-eu-uk>), say the user retains ownership of
  any intellectual-property rights they have in content they create or
  share with Muse, and grant Meta a licence to operate Muse. They do
  **not** contain an explicit grant of commercial rights in generated
  outputs, and "retaining rights you have" does not by itself establish
  that copyright subsists in an AI-generated image or that publishing it
  in a commercial app is licensed. Do not describe these images as
  "licensed", "owned outright" or "cleared" anywhere (store listing,
  README, Play declarations) unless the gate below is cleared.
- Different route, not applicable to these files: the **Meta Model API**
  terms (a separate developer service, not the Muse app) state that the
  services are intended for commercial use and that, as between Meta and
  the user, the user owns their inputs and outputs. That does not
  retroactively cover images generated in the Muse app. (No official
  Model API terms URL is recorded here because none was verified when
  this was written; record the exact URL/version relied on if this
  route is used.)
- Watermark / provenance marking: the Muse Supplemental Terms prohibit
  removing, disabling, altering or tampering with any machine-readable
  marking, watermark or metadata Meta embeds in Muse outputs to identify
  them as AI-generated (including any Content Seal). **Do not strip
  such markings** from the source images or derivatives. Note honestly:
  the local cutout/recolour pipeline re-encodes the images, so whether
  any embedded marking survives into `assets/pets/*.webp` is unverified
  — check this as part of clearing the gate, and if a marking was
  embedded and lost in processing, treat that as a further reason to
  regenerate through a cleared route rather than ship these files.
- Play release gate — one of these must happen before publishing:
  1. **Confirm commercial rights in writing** for Muse-app-generated
     images (from Meta, or a written legal opinion the owner accepts),
     and record the confirmation, terms version and any required
     AI-generated-content disclosure here; the owner then confirms the
     Play Console declarations (including any AI-generated-content
     declaration) match it; **or**
  2. **Regenerate the artwork through the Meta Model API** under its
     commercial/output-ownership terms (record date, model, prompts,
     terms URL/version and receipts here, replacing the files above);
     **or**
  3. **Replace the artwork** with commissioned art (with a written
     assignment/licence), a licensed pack whose licence allows a
     published app, or the in-code 3D pets in `js/pet3d.js`.
- Until cleared, `assets-src/` and the `preview-heroes*.jpg` composites stay
  out of the repository (git-ignored), and the hero images should be treated
  as development-only.
- **The six sculpt pets are inside this gate, not an escape from it.**
  Biscuit, Miso, Clover, Dumpling, Rusty and Tangelo (`js/sculpt.js` +
  `js/sculpt-prims-a.js` / `js/sculpt-prims-b.js`) were each deliberately
  modelled to copy their hero picture — proportions, palette, markings,
  face — using the gated images as visual reference. No hero pixels ship
  in the sculpts, but whether a 3D character that closely tracks a gated
  image is a derivative work of it is unresolved (see the sculpt row
  below), so swapping the hero pictures for sculpts does **not** by
  itself clear a Play release, and sculpt renders stay out of store
  screenshots until the derivative-work position is confirmed in
  writing and recorded here. Route 3 above ("in-code 3D pets") means
  characters designed without copying the gated pictures, unless that
  confirmation says otherwise.

Everything else in the shipped app is cleared in the tables below,
except the sculpt row, which is lower-risk but **not cleared**.

## Code

| Item | Origin | Licence / status |
| --- | --- | --- |
| App code: `js/*.js`, `index.html`, `styles.css`, `sw.js`, `privacy.html`, `serve.js`, `scripts/*.js`, `scripts/build-hero-assets.py`, `tests/*.js`, `manifest.webmanifest`, `capacitor.config.json` | Written for this project. Audit found no copied snippets, no attribution/"based on" comments, and no imports beyond relative project files, Node built-ins and the vendored three.js below | Owner's own code; no third-party licence. (No `LICENSE` file for the project itself — add one only if open-sourcing is intended; publishing the app does not require it) |
| `vendor/three.module.js`, `vendor/three.core.js`, `vendor/RoomEnvironment.js` (three.js r186) | Vendored copy of three.js | **MIT**, © 2010–2026 three.js authors. Full text in `vendor/LICENSE`, `@license` header retained in each file; `scripts/build-web.js` copies `vendor/` (including `LICENSE`) into `www/`, so the notice ships in the web build and the Android app. `RoomEnvironment.js` notes it is based on the model-viewer project's environment scene; it is distributed as part of three.js under the same MIT licence |
| `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` 9.2.0 (`package.json` / `package-lock.json`) | npm dependencies; Capacitor runtime is bundled into the Android app, CLI is build-only | **MIT** (per `package-lock.json`). This file is copied into `www/` by `scripts/build-web.js` so the notices travel with the build |
| AndroidX libraries (`appcompat`, `coordinatorlayout`, `core-splashscreen`) and the Android Gradle plugin / google-services plugin (`android/**/*.gradle`) | Fetched at build time, not stored in the repo | **Apache-2.0** (AndroidX / Android tools). Not redistributed as source in this repo |
| `android/gradlew`, `android/gradlew.bat`, `android/gradle/wrapper/gradle-wrapper.jar` | Gradle wrapper | **Apache-2.0**; licence header retained in both scripts |
| `android/` scaffold (manifest, layouts, `MainActivity.java`, example tests, resource XML) | Generated by Capacitor / Android Studio templates, then edited for this app | Template code under the Capacitor **MIT** licence / Apache-2.0 Android templates; the app-specific edits are the owner's. The two leftover default-template launcher vectors (the stock Android robot foreground and teal-grid background, unreferenced by the adaptive icon) were **removed** in this audit so no stock Android artwork ships |
| Other `package-lock.json` entries (Ionic utils, fs-extra, tar, etc.) | Transitive build-time dependencies of the Capacitor CLI; not shipped in the app | MIT / ISC / BlueOak-1.0.0 / Unlicense / 0BSD / Apache-2.0 per `package-lock.json`; build-only, no app redistribution |
| Python build script dependencies (Pillow, numpy, scipy) | Used locally by `scripts/build-hero-assets.py`; not shipped | Their own permissive licences; build-only |

## Sounds

| Item | Origin | Licence / status |
| --- | --- | --- |
| `sounds/*.wav` — 18 recordings: `appear1–2`, `bell1`, `catch1–2`, `goal1`, `kick1–2`, `miss1`, `pop1–3`, `punch1–3`, `star1`, `tune1`, `win1` | Kenney asset packs: Interface Sounds, Impact Sounds, Music Jingles (kenney.nl); converted OGG→WAV, trimmed and levelled | **CC0 1.0** (public domain dedication) — personal, educational and commercial use, no attribution required. Notice in `sounds/LICENSE.txt`, which ships with the app (`sounds/` is copied into `www/`). Credit to Kenney is given voluntarily in the README. Do not use the Kenney logo/name as branding |
| All other audio: piano, dance tune, fanfares, chimes, pet calls, burp/toot/boing/munch/slurp/snore, sing-along voices (`js/sounds.js`, `js/features-ui.js`, `js/voice.js`) | Synthesised at runtime with WebAudio oscillators/noise from numbers in the code; no samples | Owner's own code; nothing to licence. The dance tune (`TUNE`/`BASS` in `js/sounds.js`) is an original 8-note loop written for the app |
| Pet speech (`js/speech.js`) | The device's built-in text-to-speech voice at runtime | No voice recording ships; nothing to licence |
| Child's voice playback (`js/voice.js`) | Recorded on-device, pitch-shifted, never saved or sent | No third-party content |

## Songs and tunes

All sing-along songs (`js/songs.js`) are traditional public-domain rhymes:
words and tune both in print long before 1930, short traditional verses
only, and the arrangement (rhythms, octave, tempo, cues, karaoke data) is
original to this project. No recordings are used; the voice is synthesised
from the note data. Each song also carries a `rights` record in code.

| Song | Words | Tune | Status |
| --- | --- | --- | --- |
| Twinkle Twinkle Little Star | Jane Taylor, "The Star", 1806 | French folk tune "Ah! vous dirai-je maman", in print 1761 | Public domain |
| Baa Baa Black Sheep | Traditional, first printed c.1744 | Same French folk tune, 1761 | Public domain |
| Row, Row, Row Your Boat | Traditional, first published 1852 | Traditional, 1852 | Public domain |
| Mary Had a Little Lamb | Sarah Josepha Hale, 1830 | Attributed to Lowell Mason (d. 1872), 1830s | Public domain |
| Old MacDonald Had a Farm | Traditional; this title/form in print by 1917 from older versions | Traditional, in print by 1917 | Public domain; one traditional verse (cow) |
| Itsy Bitsy Spider | Traditional, no known author; version in print 1910 | Traditional children's tune, sung with the words since the early 1900s | Public domain; one traditional verse |
| Head, Shoulders, Knees and Toes | Traditional, documented by 1912 | "There Is a Tavern in the Town", in print 1883 | Public domain |
| Piano game tunes (`TUNES` in `js/games.js`): Twinkle, Mary Had a Little Lamb, Ode to Joy | — (melody only, as key numbers) | As above; Ode to Joy: Beethoven (d. 1827), 1824 | Public domain melodies; original key-number arrangement |
| "The Wheels on the Bus" | Credited to Verna Hills (1898–1990), first printed 1937/1939 | — | **Deliberately excluded** (`EXCLUDED_FOR_RIGHTS` in `js/songs.js`): sources disagree on public-domain status, so it stays out until cleared. Apply the same rule to any new song |
| "Happy birthday! Love, {name}" card text (`js/studio.js`) | Short original greeting text | No melody used | Owner's own text; the Happy Birthday melody is not used anywhere |

## Fonts and emoji

| Item | Status |
| --- | --- |
| Fonts | **No font files ship.** No `@font-face`, no webfont downloads, no `.woff/.ttf/.otf` anywhere in the repo. `styles.css` uses a system stack only (`ui-rounded`, "Segoe UI Rounded", "Arial Rounded MT Bold", "Segoe UI", `system-ui`, sans-serif) — naming system fonts for fallback rendering, not redistributing them |
| Emoji | **No emoji artwork ships.** Emoji appear as Unicode characters in code/markup and are rendered by the device's own emoji font at runtime (canvas textures in `js/pet3d.js` name "Segoe UI Emoji" / "Apple Color Emoji" / "Noto Color Emoji" as system fallbacks). No Twemoji/Noto/Apple emoji images are bundled, so no emoji-set licence is needed. Do not export screenshots of emoji rendering as standalone artwork/logo |

## Images and artwork

| Item | Origin | Licence / status |
| --- | --- | --- |
| `icon.svg` | Hand-written SVG (simple shapes) for this project | Owner's own artwork |
| `icons/icon-180/192/512.png`, `assets/icon-only.png`, `assets/icon-foreground.png`, `assets/icon-background.png`, `assets/splash.png`, `assets/splash-dark.png` | Raster renders/composites of the same original cat-face artwork as `icon.svg` (identical geometry/colours) | Owner's own artwork; safe as app/store icon |
| `android/app/src/main/res/mipmap-*/ic_launcher*.png` (24), `drawable*/splash.png` (26) | Generated from `assets/` by `@capacitor/assets` | Derivatives of the owner's artwork above |
| 3D pets, rooms, props, wardrobe (`js/pet3d.js`) | Built in code from three.js primitives and canvas-drawn textures; no model/texture files | Owner's own code/artwork |
| Sculpted pets — all six (`js/sculpt.js` `PRIM_SPECS`; Biscuit inline, Dumpling/Clover in `js/sculpt-prims-a.js`, Tangelo/Miso/Rusty in `js/sculpt-prims-b.js`; design specs/budget in `js/sculpt-specs.js`; QA in `tools/sculpt-preview.html`, `tools/sculpt-render.mjs`) | Seamless skinned meshes generated at runtime in code from signed-distance prim specs authored for this project (ellipsoids/capsules, fur-shell shader, one shared canvas iris texture); no model/image files ship. **Each sculpt deliberately copies its gated hero picture** (proportions, palette, markings, face) — the hero images were the visual reference for all six, not just Biscuit. Provenance record: an earlier Biscuit sculpt existed on PR #4 (branch `claude/project-thread-vqfcpi`) as a ~757KB `models/biscuit.glb` binary plus code; the GLB binary and its loader were **not** used or shipped, and the geometry was re-authored procedurally — but the fur-shell shader, glossy layered eyes/lids/glints, proxy-layer tap trick, paint-region raycast and coat thinning were **ported/adapted from that PR #4 code**. Who authored the PR #4 code/GLB and under what licence, and whether sculpts closely tracking the gated hero images are derivative works, are **not independently verified** in this inventory | Project code, lower-risk than the gated hero art (no generated-image pixels embedded or traced), but **not cleared and inside the publish gate above**: do not claim the sculpts sit outside it, do not treat them as a Play-release route around it, and do not use sculpt renders in store screenshots, until the owner confirms the PR #4 authorship/licence and the derivative-work position in writing and records that confirmation here |
| 2D scenes, cards, stickers, photo-booth frames (`styles.css`, `js/studio.js`, `js/progress.js`, `js/hero-pet.js` props) | CSS shapes, gradients and system emoji | Owner's own; see emoji note above |
| `assets/pets/*.webp` (19) + hero picker thumbs `assets/pets/thumbs/{cat,dog,bunny,panda,fox,tangelo}.webp` | AI-generated, locally cut out/repaired/downscaled | ⛔ **Gate above — commercial rights unverified; do not publish until cleared** |
| 3D picker thumbs `assets/pets/thumbs/{monkey,penguin,unicorn}.webp` | Renders of the code-built 3D pets (`js/pet3d.js` renderThumbnails, headless Chromium, 30 Dec 2026) | Owner's own code/artwork |

## Names: app, pets and games

No third-party character, brand or franchise name is used in the app UI,
store copy drafts, or code identifiers. In particular there are **no**
references to Talking Tom / Outfit7 anywhere in the shipped app or docs
(audit grep, 30 Dec 2026), and no assets, likenesses, names or sounds from
any existing talking-pet app. The concept (a pet that repeats your voice)
is implemented with original characters, artwork, lines and code.

Renamed in this audit (UI, logic, IDs, tests and docs, consistently):

| Was | Now | Why |
| --- | --- | --- |
| Connect 4 (`connect-four`, `createConnectFour`, …) | **Four in a Row** (`four-in-a-row`, `createFourInARow`, …) | "Connect 4 / Connect Four" is a Hasbro trademark for this game; the descriptive name is generic. Board is also a different size (6×5) |
| Snakes & Ladders (`snakes-and-ladders`, snake events/emoji) | **Ladders & Slides** (`ladders-and-slides`, slide events, 🛝) | Avoids the traditional game's commercial title and trade dress; mechanics are the generic ancient dice-race idea with an original 30-square board, positions and wording |
| Memory Match (`memory-match`, `createMemoryMatch`, …) | **Pair Match** (`pair-match`, `createPairMatch`, …) | "memory®" is Ravensburger's registered trademark for matching-pairs games in several markets; "Pair Match" is descriptive. The older solo game is just "Match" |
| Simon says (`simon`, `createSimon`, …) | **Copy me** (`copy-me`, `createCopyMe`, …) | Avoids the "Simon" electronic-game trademark association; the UI already said "Copy me". Note: the saved best score for this game resets, as its storage key changed with the ID |

Kept, as generic/descriptive names for long-standing traditional or
mechanical game ideas (original implementations, names, numbers and art):
Tic-Tac-Toe, Rock, Paper, Scissors, Reaction Race, Pet Race, Boxing, Swing,
Catch, Bubbles, Football, Piano, Hide and seek, Paint, Dress up, Bath, and
the playtime set (Stack the Tower, Pet Run, Fruit Slice, Maze Wander, Treat
Match, Fishing Pond, Tap Race, Bowling, Hoop Toss, Ring Toss, Balloon Pop).
No branded variants (no fruit-ninja/candy/match-brand names, art or sounds)
are used.

Pet names (Miso, Biscuit, Clover, Dumpling, Rusty, Tangelo, Coco, Pebble,
Sparkle) and all spoken/written lines, quest, routine, sticker and card
text are original generic words written for this app.

App name: "Talking Pets" is descriptive. This audit did not run a
trademark clearance search for the store name — before publishing, check
the UK IPO / EUIPO / USPTO registers and the Play Store for conflicting
"Talking Pets" apps in the same category, and keep the listing free of any
reference to other talking-pet brands (no comparative claims, no keyword
use of their names).

Platform/tool names in docs and build files (Android, Google Play,
Capacitor, Gradle, GitHub, three.js, Kenney) are nominative references to
the tools/licences actually used, not branding, and do not appear as app
branding in the UI.

## Excluded from the repository / push set

These stay on the local machine only (git-ignored since this audit) and
must not be pushed or published. They are not referenced by the app, the
build, or the tests:

| Path | What it is | Why excluded |
| --- | --- | --- |
| `prototype-hero/` | Hand-crafted SVG hero-cat prototype and previews | Superseded experiment; not part of the app |
| `prototype-hero-3d/` | 3D prototype using a Kenney "Cube Pets" cat model, a rejected Quaternius cat model, vendor three.js examples (GLTFLoader etc.), and third-party preview/source renders | Third-party models/renders kept only for comparison. (The models were documented in that folder as CC0, but they are not used by the app and the source renders are other people's images, so the whole folder stays out) |
| `assets-src/` | Raw AI-generated sprite sheets/sources (19 WebP) and generation receipts (11 JSON) | Raw generated material; local-only until the publish gate above is cleared. Keep it locally as provenance evidence — do not delete |
| `preview-heroes.jpg`, `preview-heroes2.jpg` | Contact-sheet composites of the generated hero pets | Derivatives of the gated artwork; development previews only |

`www/` (build output) and `node_modules/` remain git-ignored as before.

## Before publishing — checklist

- [ ] Clear the generated-image gate at the top of this file: written
      commercial-rights confirmation, regeneration via the Meta Model
      API, or replacement artwork — recorded here. This includes the
      six sculpt pets, which copy the hero pictures: Play rights for
      them are unresolved until the derivative-work position is
      confirmed in writing. Owner confirms the Play declarations
      match. Do not claim a licence we do not have.
- [ ] Trademark check for the store name "Talking Pets" (see Names).
- [ ] Store listing, screenshots and feature graphic use only cleared
      artwork (icon/3D pets, or hero art once the gate clears) and no
      third-party names, logos or emoji artwork. Sculpt renders count as
      cleared only once the PR #4 provenance / derivative-work
      confirmation in the sculpted-pets row above is recorded.
- [ ] Keep `vendor/LICENSE`, `sounds/LICENSE.txt` and this file shipping
      with the build (they do, via `scripts/build-web.js`).
- [ ] Any new asset, song, sound, font or game name gets a row in this
      file with its licence/provenance before it is added. If provenance
      cannot be shown, it does not go in.
