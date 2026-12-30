# Asset provenance

The canonical record is [`../ASSETS.md`](../ASSETS.md) — one inventory, kept
in one place so it cannot drift. This file exists only so the provenance
record is findable from `docs/`; do not maintain a second copy here.

Summary of the hero-artwork position (full detail and gate in `ASSETS.md`):

- The hero pet pictures (`assets/pets/*.webp`, shipped as
  separate per-pet files) were generated on **30 December 2026 in the Muse
  app via Muse Image (Meta)**, at the owner's request, from original
  prompts for original characters. No third-party or copyrighted
  character input was used — no Talking Tom / Outfit7 assets or
  reference images.
- The Muse Supplemental Terms (EU/UK, effective 1 December 2026,
  <https://muse.ai/terms-eu-uk>) say the user retains ownership of
  any IP rights they have in content they create or share with Muse.
  **No explicit commercial grant was found**, so no commercial licence
  is claimed. The Meta Model API terms (a different route) do provide
  output ownership / commercial use, but do not cover Muse-app images.
- Do not remove or tamper with any watermark, Content Seal or other
  AI-generated-content marking embedded in the outputs.
- ⛔ **Play release gate:** before publishing, either confirm commercial
  rights in writing, regenerate via the Meta Model API, or replace the
  artwork (commission / licensed pack / in-code 3D pets). The owner
  confirms the Play declarations match whichever route is taken. See
  `ASSETS.md` for the exact gate wording.
- Sculpted pets — all six (`js/sculpt.js` + prim files): geometry
  generated in code, no model/image files, and the PR #4
  `models/biscuit.glb` binary was not used or shipped — but fur/eye/
  tap/paint code was ported from PR #4 (branch
  `claude/project-thread-vqfcpi`), and **each sculpt deliberately
  copies its gated hero picture** (proportions, palette, markings,
  face) with that picture as visual reference. PR #4 authorship/
  licence and whether the sculpts are derivative works of the gated
  images are unverified, so the sculpts are lower-risk, **not
  cleared, and inside the Play publish gate** — they are not a route
  around it, and sculpt renders stay out of store screenshots until
  the owner confirms the position in writing and records it in
  `ASSETS.md` (canonical record there). Play rights are unresolved.
