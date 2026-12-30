# Sculpt pets — spec system + PO acceptance (Team C: other pets)

Procedural, articulated 3D versions of Miso (cat), Clover (bunny), Dumpling
(panda), Rusty (fox) and Tangelo (kitten), matching the hero artwork in
`assets/pets/*-idle.webp`. All six hero pets (Biscuit included) now have
prim specs and open as sculpts; this doc and
[`js/sculpt-specs.js`](../js/sculpt-specs.js) cover the other five as
design specs.

**Canonical spec/budget (one of each):** `js/sculpt-specs.js` owns
`SCULPT_SPECS` (the five design specs below) and `SCULPT_BUDGET` (the one
perf budget, imported and enforced by `js/sculpt.js`). `js/sculpt.js`
owns `PRIM_SPECS`, the buildable signed-distance primitive specs
(Biscuit inline; panda/bunny in `js/sculpt-prims-a.js`, tangelo/cat/fox
in `js/sculpt-prims-b.js`). There is no second `SCULPT_SPECS` or second
budget. A design spec is not buildable on its own, and adding an id to
`SCULPT_PETS` in `js/app.js` alone is not sufficient either: a pet opens
as a sculpt only after it has a prim spec in `PRIM_SPECS`, and only then
its id in `SCULPT_PETS`. Until then it keeps its hero picture.

## How the system works

One frozen design-spec object per planned pet in `SCULPT_SPECS`, keyed by
the `js/pets.js` id. Units: **1.0 = feet-to-crown height excluding ears/tail**, `+x` = pet's
left, `+z` = toward camera; every size/position is a fraction of that height
(`cy` = centre height). Each spec carries: hero reference + aspect, palette
(`pets.js` colour keys + `accent` blush), proportions (head/body/belly/
arms/legs/cheeks), ears (shape/size/tilt/inner), face (eye size, spacing,
iris/pupil ratios, highlights, nose, omega mouth, muzzle, blush, whiskers),
markings (type/zone/palette-key/coverage/softness), fur (length class,
roughness, sheen, clump notes), tail (shape/length/rest pose), joint
overrides + signature motion, paint regions, outfit anchors, and a perf
share. Shared fences live beside the data: `SCULPT_BUDGET`, `JOINT_LIMITS`,
`CUTE_RULES`, `PAINT_REGIONS`, and `validateSculptSpec()` (pure; builder and
tests both call it, so a spec edit cannot silently break the fences).

Builder contract: author a prim spec in `js/sculpt.js` `PRIM_SPECS`
from the design spec, returning a pet honouring the existing view
interface (`setState`, `setMouth`, paint `zone:fur` regions, outfit slots
head/eyes/neck at `outfitAnchors`). Markings are vertex-colour / material
zones with soft edges (`softness`), **not image textures** (the one
allowed texture is the shared canvas iris, `SCULPT_BUDGET.maxTextures`).
Whiskers, where specced, are thin tapered geometry or lines, never
alpha cards.

## Per-pet identity (what must read at thumbnail size)

| Pet | Silhouette | Face | Markings | Tail |
|---|---|---|---|---|
| **Miso** cat | Big round head (0.42 of height), triangle ears, stubby arms | Huge blue eyes, pink nose, white muzzle/chin, whiskers | Grey tabby: 5 forehead stripes, arm stripes, tail rings, cream belly | Medium curved, sweeps to pet-left, tip up |
| **Clover** bunny | Narrow body, **0.36-high long-oval ears** carry the silhouette, long feet | Blue eyes, tiny pink nose, strong pink blush | Cream/white only; pink inner ears, toe lines | Round white puff peeking at pet-left hip (visible/pokeable from front) |
| **Dumpling** panda | Widest head (0.58 wide) + body, round black ears | Brown eyes inside **tilted black eye-patches**, wide black nose, pink blush | Black ears/arms/legs/shoulder band, white belly; crisp B/W boundary | White puff peeking at pet-left hip (visible/pokeable from front) |
| **Rusty** fox | Triangle ears, widest cheek ruff, tall cream chest bib | Amber eyes, black nose, cream cheeks/muzzle, blush | Dark-brown socks/paws/ear-tips, cream tail tip | **Bushy, 0.62 long**, rises behind pet-left to shoulder, cream tip up — visible from front |
| **Tangelo** kitten | Like Miso but rounder/wider, ears more splayed | Biggest eyes of cast (0.125), amber-brown, pink nose, whiskers | Orange tabby stripes + rings, cream muzzle/belly/**paws** | Curved along floor, tip curls up |

Palettes match `js/pets.js` exactly for all five (test-enforced). Miso
is the plush grey kitten the owner chose: grey tabby with blue eyes in
the hero image, the spec, the prim palette and `pets.js` — no mix.

## PO acceptance criteria

### 1. Cute, not scary (hard gate)
The owner judged earlier code-built characters horrible/scary. A sculpt pet
passes only if **all** hold, checked on screenshots, not in code review:
- Numeric fences in `CUTE_RULES` pass (`validateSculptSpec` = `[]`): head
  0.34–0.50 of height, each eye 0.16–0.30 of head width, ≥2 catchlights per
  eye, muzzle protrusion ≤0.10 (plush, never snout), ear-tip radius ≥0.012
  (no sharp points anywhere, incl. cheek ruff — scallops, not spikes),
  limb radius ≥0.035, blush present, **zero teeth/fangs/claws/tongue**.
- Eyes sit low and wide on the head, pupils centred at idle, lids fully
  cover the eye when blinking/sleeping (no half-lidded stare, no white
  sclera ring showing at rest beyond the hero look).
- Silhouette reads as the species at picker-thumbnail size with colour
  removed (greyscale check): bunny ears, panda patches, fox tail, cat ears.
- Side-by-side with the hero idle image: same proportions, palette and
  markings; differences are "3D plush of the same character", not a
  different animal. Owner sign-off on this comparison is the gate — unit
  tests cannot pass it.

### 2. Articulation checklist (every pet, exercised in Chromium)
- [ ] Idle: breathing (belly/chest), blink 2.2–4.8s cadence, occasional ear
      twitch / signature motion from the spec, gentle sway; no frozen pose.
- [ ] Talk/sing: jaw opens with mouth level (0→32°), closes fully at rest,
      mouth interior is a soft dark oval — no teeth, no see-through head.
- [ ] Look-at: pupils + slight head yaw/pitch follow touch/look target
      within `JOINT_LIMITS`; eyes never cross or roll back.
- [ ] Head: tilt (roll), nod, shake (dizzy), sleep droop; ears lag/droop
      with mood and motion (Clover: independent flop on hops).
- [ ] Arms: wave, feed/milk raise, cheer, dance, belly-pat; paws never
      clip through belly/face at joint extremes.
- [ ] Legs/body: hop + squash-and-stretch, trampoline, feet stay planted
      at idle, no floor clipping in landscape.
- [ ] Tail: wag/sway with tip lag (Rusty: big sway, tip stays visible;
      cats: tip flicks; Clover/Dumpling: puff only glimpsed in 3/4 turns).
- [ ] Paint: every `paintRegions` entry paints and restores; eyes/nose/
      inner-ear unpaintable; painted colour survives state changes.
- [ ] Outfits: head/eyes/neck items sit on `outfitAnchors` at all three
      screenshot sizes (glasses on the eyes, hat between — not through —
      the ears; Clover's hat sits at ear base, ears stay up).
- [ ] Reduced-motion + sleep states honoured; disposing a pet frees its
      geometry/materials (switch pets 10×, no growth, console clean).

### 3. Screenshot gates (per AGENTS.md — run the app, don't just read code)
For **each** pet, in real Chromium, before it replaces its hero sprite:
- Sizes **390×844, 360×640, 844×390 landscape**; pet large on stage,
  features panel behind the "More fun" sheet, nothing clipped (incl.
  Clover's ears, Rusty's tail) and arena/pet measurements recorded.
- States per size: idle, blink, sing (mouth open), sleep, one action
  (wave or dance), painted, one outfit. Console clean throughout.
- Greyscale thumbnail + hero side-by-side (criterion 1) attached to the PR.
- Reviewer states what was actually run; anything not done is listed as
  not done. A pet that fails any size stays on its hero sprite.

### 4. Performance budget
Per pet (`SCULPT_BUDGET` in `js/sculpt-specs.js` — the one canonical
budget — and each spec's `perf` must fit inside it), counted as drawn:
every fur shell redraws the whole skin, so **drawn triangles = skin
triangles × (shells + 1)**. Limits: ≤45k skin triangles, ≤270k drawn
triangles, ≤60 draw calls, ≤32 materials, ≤1 texture (shared canvas
iris; no image/model files), fur shells 2 (low) / 4 (default) / 6 (high
tier only), 30fps on a mid-range Android profile, three.js still
lazy-loaded only when a 3D pet is picked, first-load budget (launch
invariants) unchanged. Biscuit as shipped measures ~27k skin × 3 layers
(low), ~38k × 5 (default), ~38k × 7 (high) — inside the budget, and
test-enforced per tier. (The earlier "≤45k triangles, ≤3 shells" wording
counted the skin once and was not true of the shipped sculpt.) Rusty is
the planned ceiling case (tail + ruff: 42k skin / 52 draw calls / 12
materials, ~210k drawn at default shells); if Rusty fits, the cast fits.

### 5. Rights
These specs describe procedural characters in code — proportions,
colours and markings authored here, geometry generated at runtime, with
no hero-image pixels, image textures, models or third-party assets
embedded or shipped. That is a materially lower-risk position than the
gated hero artwork, but it is **not a clearance**: the hero images were
used as visual reference, so whether a sculpt that closely tracks a
gated hero image is a derivative work, and the provenance of code
ported from PR #4, have not been independently verified (record in
`ASSETS.md`). Do not claim sculpt pets are outside the hero-artwork
publish gate, and do not use sculpt renders in store screenshots, until
the owner confirms the position (written advice if needed) and records
it in `ASSETS.md`. Honestly stated: all six sculpts were deliberately
modelled to copy their hero pictures (proportions, palette, markings,
face), not merely inspired by generic species traits, so **Play rights
for the sculpt cast are unresolved** and the sculpts are not, on
current evidence, an exit from the publish gate. Cautions: (a) do not
strip watermarks/Content Seals from the hero files themselves; (b) only
a written confirmation of the derivative-work position (or redesigning
the characters without copying the gated pictures) clears a sculpt for
Play — record whichever happens in `ASSETS.md`. Trademark check for
"Talking Pets" remains a separate open item.

## Rollout order

`SCULPT_ROLLOUT = ['panda', 'bunny', 'tangelo', 'cat', 'fox']` (test-enforced):

1. **Dumpling (panda)** — simplest: no stripes, side tail puff, round ears,
   bold markings. Proves the builder, blink/jaw/paint/outfit plumbing.
2. **Clover (bunny)** — proves ear articulation/flop and tall-silhouette
   framing at 360×640 (the clipping risk) while markings stay trivial.
3. **Tangelo (kitten)** — proves tabby stripes, whiskers and curved tail on
   the shared cat base, with no palette dispute.
4. **Miso (cat)** — same base as Tangelo; ships once the PO palette decision
   above is made. Near-zero new builder work by this point.
5. **Rusty (fox)** — hardest silhouette (bushy tail, cheek ruff, socks,
   ear-tips) and the perf ceiling; last, on a proven builder.

Each pet replaces its hero sprite only after passing criteria 1–4; pets
not yet rolled out keep their current hero/3D rendering, so the picker
never regresses mid-rollout. Monkey/penguin/unicorn (Coco/Pebble/Sparkle)
are out of scope here — same spec system applies when PO schedules them.

## Risks / open questions for PO

- Miso palette decision (above) — blocks step 4 only.
- Fur: smooth plush shading vs shells. Biscuit ships shell fur at
  2/4/6 shells by device tier (`SCULPT_BUDGET`); each new pet must
  re-pass the perf (drawn triangles) + screenshot gates at those tiers.
- Whiskers (Miso/Tangelo/Rusty): thin geometry can alias/shimmer on
  low-DPI Android; if screenshots show it, drop to 3/side or remove —
  whiskers are identity garnish, not a gate.
