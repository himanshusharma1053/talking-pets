# Talking Pets — feature, UI/UX & animation overhaul

Features first (Play publishing deferred per owner). Original characters only; no Talking Tom assets.

## Pets & animation (top priority)
- Fur-look procedural texture + sheen physical materials, glossy eyes/nose, wet-look tongue/pads
- Denser geometry, layered chest/cheeks/muzzle/jaw, paw pads/toe beans, whiskers, lashes, two-highlight eyes, mouth interior/tongue/teeth
- Per-pet detail: cat stripes/whiskers, dog tuft, bunny cotton tail, panda, fox brush tail, monkey pouches, penguin beak, unicorn mane/horn
- Three-point studio lighting, soft shadows, two-layer contact shadow
- Idle breathing/blink/ear twitch/glances, secondary motion (ears/cheeks/belly/tail lag), anticipation+overshoot pokes, pop-in pet switch
- Lip-sync mouth shapes (wide/open/round-O + jaw) for replay AND spoken lines, head/eye tracking
- Dance/feed/bath/sleep/dizzy/listening states, pooled heart/star particles, reduced-motion support, 60fps (no per-frame allocation)

## UI/UX & features
- Full kid-friendly design system: chunky tactile buttons, frosted HUD/dock, pet picker, safe-area, >=48px targets, landscape/tablet layouts
- Onboarding + mic-permission priming, pet-pick celebration, combo pokes, idle boredom quips, haptics, game juice (countdown guard, score pops, streaks, confetti)
- Voice: adaptive VAD hysteresis, pre-roll (no clipped starts), conditioned/compressed playback, classified mic errors, audio buses + ducking, local-voice TTS preference
- Robustness: corrupt-state self-heal, error boundaries, watchdogs (no stuck talking/listening), visibility pause/resume

## Android (build config only; publishing later)
- Fixed missing colors.xml (would have failed AAPT), backup/cleartext hardening, mic feature optional, FileProvider removed
- CI: tests + debug APK + release AAB artifacts (signed when TP_* secrets set, unsigned warning otherwise)

## Verification
- `node --test`: 162/162 pass (51 new tests)
- `node scripts/build-web.js`: OK, www ~3.1MB
- NOT visually verified: blind geometry placement needs screenshot pass per pet (parent live browser / phone) before merge; low-end fps check for physical materials + 1536px shadows

## Run
`npm start` -> http://localhost:5173 · `npm test` · `npm run build` · Android: `npm run android:debug` (needs JDK21/Android SDK) or GitHub Actions artifact
