# Assets, licences and rights inventory

Copyright / trademark audit for publishing Talking Pets as the owner's own
app, carried out 30 December 2026 over the whole working tree (code, assets,
sounds, songs, fonts, names), excluding `www/` (build output, git-ignored)
and `.git/` history. This is a practical inventory, not legal advice.

## The six 3D pets: picture sheets and rights (30 December 2026)

- Biscuit, Miso, Clover, Dumpling, Rusty and Tangelo are built from six
  AI-generated front/side/back sheets that the owner supplied on 30 December
  2026, made in Gemini: files 93230 (Biscuit), 93231 (Miso), 93232 (Clover),
  93233 (Dumpling), 93234 (Rusty) and 93235 (Tangelo). They replace the
  earlier sheets and every earlier pet design.
- What ships: `models/<id>/` holds a 3D body shaped from the sheet's outlines
  and a fur picture (`coat.webp`, `lid.webp`, `mouth.webp`) **cut from the
  sheet itself**, so the app does contain AI-generated imagery.
  `icons/pets/*.webp` are renders of the finished 3D pets. Made by
  `tools/pets3d/`. The sheets are not in this repository.
- The Muse-made pet pictures (`js/hero-art/`, `assets/pets/`) and the 3D pets
  modelled on them have been removed. They remain in the git history, so
  their record stays: generated on 30 December 2026 in the Muse app via
  Muse Image (Meta) from original prompts; no commercial licence is claimed,
  because none was found in the terms (<https://muse.ai/terms-eu-uk>). Do
  not bring them back.
- Not yet confirmed by the owner: the prompts used for these six sheets, and
  that they were made from words alone and not from the earlier Muse-made
  pictures or anyone else's character.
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
- ⛔ Before a Play release: confirm the point above, record the subscription
  receipt and terms version, make the Play AI-generated content declaration,
  and get written clarification or a legal opinion before claiming
  unrestricted rights. The re-encoded fur pictures may no longer carry the
  sheets' SynthID/C2PA marking, which is one more reason to declare it.

## Code

| Item | Origin | Licence / status |
| --- | --- | --- |
| App code: `js/*.js`, `index.html`, `styles.css`, `sw.js`, `privacy.html`, `serve.js`, `scripts/*.js`, `tests/*.js`, `manifest.webmanifest`, `capacitor.config.json` | Written for this project. Audit found no copied snippets, no attribution/"based on" comments, and no imports beyond relative project files, Node built-ins and the vendored three.js below | Owner's own code; no third-party licence. (No `LICENSE` file for the project itself — add one only if open-sourcing is intended; publishing the app does not require it) |
| `vendor/three.module.js`, `vendor/three.core.js`, `vendor/RoomEnvironment.js` (three.js r186) | Vendored copy of three.js | **MIT**, © 2010–2026 three.js authors. Full text in `vendor/LICENSE`, `@license` header retained in each file; `scripts/build-web.js` copies `vendor/` (including `LICENSE`) into `www/`, so the notice ships in the web build and the Android app. `RoomEnvironment.js` notes it is based on the model-viewer project's environment scene; it is distributed as part of three.js under the same MIT licence |
| `@capacitor/core`, `@capacitor/android`, `@capacitor/cli` 9.2.0 (`package.json` / `package-lock.json`) | npm dependencies; Capacitor runtime is bundled into the Android app, CLI is build-only | **MIT** (per `package-lock.json`). This file is copied into `www/` by `scripts/build-web.js` so the notices travel with the build |
| AndroidX libraries (`appcompat`, `coordinatorlayout`, `core-splashscreen`) and the Android Gradle plugin / google-services plugin (`android/**/*.gradle`) | Fetched at build time, not stored in the repo | **Apache-2.0** (AndroidX / Android tools). Not redistributed as source in this repo |
| `android/gradlew`, `android/gradlew.bat`, `android/gradle/wrapper/gradle-wrapper.jar` | Gradle wrapper | **Apache-2.0**; licence header retained in both scripts |
| `android/` scaffold (manifest, layouts, `MainActivity.java`, example tests, resource XML) | Generated by Capacitor / Android Studio templates, then edited for this app | Template code under the Capacitor **MIT** licence / Apache-2.0 Android templates; the app-specific edits are the owner's. The two leftover default-template launcher vectors (the stock Android robot foreground and teal-grid background, unreferenced by the adaptive icon) were **removed** in this audit so no stock Android artwork ships |
| Other `package-lock.json` entries (Ionic utils, fs-extra, tar, etc.) | Transitive build-time dependencies of the Capacitor CLI; not shipped in the app | MIT / ISC / BlueOak-1.0.0 / Unlicense / 0BSD / Apache-2.0 per `package-lock.json`; build-only, no app redistribution |
| Python packages and the ISNet cut-out model used by `tools/pets3d/` | Used locally to make `models/`; not shipped | Build-only, not redistributed |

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
| Picture-sheet pets — all six (`models/`, `js/sculpt.js`, `icons/pets/`) | Bodies and fur pictures made from the owner's Gemini sheets by `tools/pets3d/`; drawing code written for this project, building on the fur-layer approach of PR #4 | ⛔ See the section at the top: AI-generated imagery, rights not yet confirmed for a Play release |
| 2D scenes, cards, stickers, photo-booth frames (`styles.css`, `js/studio.js`, `js/progress.js`) | CSS shapes, gradients and system emoji | Owner's own; see emoji note above |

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

- [ ] Clear the ⛔ line in the section at the top of this file and record
      it there. Do not claim a licence we do not have.
- [ ] Trademark check for the store name "Talking Pets" (see Names).
- [ ] Store listing, screenshots and feature graphic use only cleared
      artwork and no third-party names, logos or emoji artwork. Pictures
      of the six pets count as cleared only after the first box.
- [ ] Keep `vendor/LICENSE`, `sounds/LICENSE.txt` and this file shipping
      with the build (they do, via `scripts/build-web.js`).
- [ ] Any new asset, song, sound, font or game name gets a row in this
      file with its licence/provenance before it is added. If provenance
      cannot be shown, it does not go in.
