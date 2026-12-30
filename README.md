# Talking Pets

A 3D pet that listens and repeats what you say in a funny voice. Pick a cat, dog, bunny, panda, fox, monkey, penguin or unicorn. No ads, no tracking, and nothing you say leaves the device.

What comes next is in [ROADMAP.md](ROADMAP.md).

## What the pet does

- **Talks back:** say something and it repeats it in its own voice.
- **Reacts to pokes:** head, belly, tail and feet each do something different. Poke the head three times quickly and it gets dizzy.
- **Games:** nine short games, each with a star score and a best score kept on the device, plus painting.
  - Boxing: tap the pads as they pop up and the pet punches them.
  - Swing: tap to push, and swing high enough to ring the bell.
  - Catch: drag the pet left and right to catch falling food, and dodge the socks.
  - Bubbles: the pet blows bubbles; tap to pop them. Golden ones are worth three.
  - Football: take penalties against the pet in goal. Tap where you want to shoot.
  - Piano: eight coloured keys. The next key of a well-known tune lights up; press it for a star.
  - Hide and seek: the pet hides behind a crate, a bush or a present and peeks out now and then. Tap where it is.
  - Pair match: turn over two cards at a time to find the pairs. Each board has one pair more than the last.
  - Paint: pick a colour and tap any part of the pet to paint it. There is no clock or score, and the pet keeps its colours until you wash them off.
  - Copy me: the pet touches its head, tummy and feet in some order. Tap them back in the same order; each round is one move longer.
- **Dress up:** a wardrobe of six hats, three pairs of glasses and five things to wear round the neck. One of each can be worn at once, and each pet keeps its outfit.
- **Bath time:** the pet gets muddy and sits in a tub. Soap the mud off, shower the suds away and towel it dry.
- **Buttons:** feed, milk (with a burp), ball, pie in the face, trampoline, dance, toot and sleep.
- **Looks the part:** each game has its own scenery (park, football pitch, gym, stage), starts with a 3-2-1-Go countdown and ends with a results card and confetti.
- **Speaks:** it says its reactions aloud using the device's speech voice, so there is nothing to read. Voices are kept gentle and a little slow so young children can follow them.
- **Watches you:** its head and eyes follow your finger or mouse.

## Run it

```bash
npm start
```

Then open http://localhost:5173 and allow the microphone when asked.

The microphone only works on `localhost` or over HTTPS, so to use the app on a phone it needs to be hosted on an HTTPS site (GitHub Pages works). Once open there, it can be added to the home screen and used offline (the picker and any pet you have met are cached on the device; a pet you have never picked needs one online visit first, so the first load stays light).

## Android app

The `android/` folder packages the app for Google Play with Capacitor 9
(app ID `app.talkingpets.kids`, min Android 8 / API 26, target API 37).
It needs Node.js 24, and JDK 21 plus the Android SDK (via
[Android Studio](https://developer.android.com/studio)) to compile.

```bash
npm ci
npm run android          # build www/ and `cap sync android`
npm run android:open     # open it in Android Studio; press Run
npm run android:debug    # sync, then assembleDebug (installable test APK)
npm run android:release  # sync, then bundleRelease (Play .aab)
```

The release bundle is signed only when the upload-key environment variables
are set (`TP_KEYSTORE`, `TP_KEYSTORE_PASSWORD`, `TP_KEY_ALIAS`,
`TP_KEY_PASSWORD`); without them it builds unsigned and cannot be uploaded.
Bump `versionCode` in `android/app/build.gradle` for every Play upload and
keep `versionName` in step with `package.json`.

Every push and pull request also runs the tests and builds a debug APK
(`talking-pets-debug-apk` artifact) on GitHub Actions
(`.github/workflows/android.yml`); a signed release bundle
(`talking-pets-play-bundle`) is built only once the upload-key secrets are
configured. How to sign and publish is in [PLAY_STORE.md](PLAY_STORE.md).

## Grown-ups

The 🔒 on the pet picker asks a grown-up question (a times-table sum written in words), then opens settings for the microphone, the pet's spoken lines and the volume, and shows the privacy policy.

## Test it

```bash
npm test
```

## How we build it

Changes go through the software factory in
[docs/SOFTWARE_FACTORY.md](docs/SOFTWARE_FACTORY.md): PO/BA backlog,
builders in parallel file-owned slices, independent QA and review
that run the app, a copyright audit, then a single-batch PR that the
owner approves once and merges.

## Layout

- `js/pets.js` — the pets: name, voice pitch, colours.
- `js/pet3d.js` — builds each pet's 3D model and animates it.
- `js/actions.js` — the buttons and pokes: how long each lasts and what the pet says.
- `js/speech.js` — the pet speaking its lines.
- `js/games.js` — the rules of the mini-games.
- `js/state.js` — what the pet is doing and which events change it.
- `js/vad.js` — detects when you start and stop talking.
- `js/voice.js` — microphone capture and pitched playback.
- `js/sounds.js` — sound effects and instruments. Taps, pops, punches, bells and jingles are recordings; the piano, music and silly noises are made in the browser.
- `sounds/` — the recordings, from Kenney's free CC0 asset packs (see `sounds/LICENSE.txt`). Replace a file to change that sound.
- `js/settings.js` — grown-up settings and the question in front of them.
- `js/app.js` — wires the screen to everything above.
- `privacy.html` — the privacy policy, shown in the app and needed for the Play Store.
- `android/`, `capacitor.config.json`, `scripts/build-web.js` — the Android app.
- `assets/` — the source images for the Android icon and splash screen (`npx @capacitor/assets generate --android` rebuilds them).
- `vendor/` — a copy of [three.js](https://threejs.org) (MIT licence), so the app needs no build step and works offline.
- `ASSETS.md` — the licence/provenance inventory for every asset, sound, song and name, including what must be confirmed before the AI-generated pets go on Google Play.
