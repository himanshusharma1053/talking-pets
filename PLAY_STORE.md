# Publishing Talking Pets on Google Play

## ⛔ Publish gate — read this first

**Do not publish yet.** The realistic hero-pet artwork (`assets/pets/*.webp`
and the six hero picker thumbnails) is AI-generated imagery whose
commercial rights are **not yet verified** — no commercial licence is
claimed, because none has been found. Before any Play Store upload,
public web release or other commercial use, one of these must happen
(full detail, provenance and terms position in
[`ASSETS.md`](ASSETS.md) ("Publish gate" section)):

1. Confirm commercial rights in writing for Muse-app-generated images
   (from Meta, or a written legal opinion the owner accepts) and record
   the confirmation, terms version and any AI-generated-content
   disclosure in `ASSETS.md`; **or**
2. Regenerate the artwork through the Meta Model API under its
   commercial/output-ownership terms, recording date, model, prompts,
   terms URL/version and receipts in `ASSETS.md`; **or**
3. Replace the artwork with commissioned art (written assignment/licence),
   a licensed pack whose licence allows a published app, or the in-code
   3D pets in `js/pet3d.js`.

Until the gate is cleared: do not upload a bundle containing the gated
art to Play (even to a testing track intended as a release candidate),
do not use gated art in store screenshots or listing graphics, do not
describe the images as "licensed", "owned outright" or "cleared" in any
Play declaration, and do not strip any watermark/Content Seal marking.
Everything below is the route to take **once the gate is cleared**;
building and trying the app locally or on your own phones is unaffected.

The Android app is the same web app, packaged with [Capacitor](https://capacitorjs.com) so every file ships inside the app. It works fully offline and does not have the internet permission, so it cannot send anything anywhere.

Steps marked **(you)** need your accounts, money, identity or secret keys and can't be done for you.

## 1. Build and try it on a phone

Every push to GitHub builds a test APK: open the repository's **Actions** tab, pick the latest **Android** run and download the `talking-pets-debug-apk` artifact. Copy it to an Android phone and open it (allow "install unknown apps" when asked).

To build on your own computer instead, you need Node.js 24 and [Android Studio](https://developer.android.com/studio):

```bash
npm install
npm run android        # copies the app into android/ 
npm run android:open   # opens Android Studio; press Run
```

After changing any file in `js/`, `styles.css` or `index.html`, run `npm run android` again.

Check on at least two real phones (one cheap, one recent): talk-back, sounds, spoken lines, every game, and the Grown-ups settings.

## 2. The app ID

The app ID is `app.talkingpets.kids`, in the same style as Still Launcher's `app.stilllauncher.launcher`. Google Play never lets it change after the first upload, so leave it as it is from now on.

## 3. The upload key (you)

Google signs the final app for the store; you sign uploads with your own "upload key". You already have one: Still Launcher's upload key (alias `upload`, certificate `CN=Still Launcher`, made 8 December 2026). There are two options:

- **Reuse it.** Play allows the same upload key for several apps, so there is nothing new to back up. The only downside is cosmetic: the certificate says "Still Launcher".
- **Make a new one for this app** (recommended, so losing or resetting one key never affects the other app). Keep it backed up with its passwords:

```bash
keytool -genkeypair -v -keystore talking-pets-upload.jks -alias upload \
  -dname "CN=Talking Pets" -keyalg RSA -keysize 2048 -validity 10000
```

Never commit this file. To let GitHub build the store bundle for you, add four repository secrets (**Settings → Secrets and variables → Actions**):

| Secret | Value |
| --- | --- |
| `TP_KEYSTORE_BASE64` | output of `base64 -w0 talking-pets-upload.jks` (on Mac: `base64 -i talking-pets-upload.jks`) |
| `TP_KEYSTORE_PASSWORD` | the keystore password |
| `TP_KEY_ALIAS` | `upload` |
| `TP_KEY_PASSWORD` | the key password |

The next **Android** run then also produces a signed `talking-pets-play-bundle` artifact (an `.aab`), which is what you upload to Play. Before the secrets exist, CI builds only the debug APK and skips the bundle. To build it locally instead, set the same four names as environment variables, with `TP_KEYSTORE` pointing at the `.jks` file, and run `./gradlew bundleRelease` in `android/`.

Raise `versionCode` in `android/app/build.gradle` by one for every upload.

## 4. Play Console (you)

You already have a Play Console account (Still Launcher is published from it), so there is no sign-up or fee.

1. **Create app** → name "Talking Pets", type **Game**, **Free**. Choosing Free cannot be changed to paid later, which suits a no-purchases app.
2. **Closed testing gate:** new personal developer accounts (created after 13 November 2023) must run a closed test with **at least 12 testers opted in for 14 continuous days** before applying for production access. Because Still Launcher is already published from this account, check the Play Console dashboard first — it will say whether the requirement still applies to this app or has already been satisfied. If it applies, reuse Still Launcher's tester list or Google Group so the same people opt in to this app too, and recruit a few spares (13–15) in case someone drops out; testers must stay opted in for the full 14 days.
3. Use the closed test to try the app on the testers' phones too.

## 5. Host the privacy policy (you)

Play needs a public web address for it. The text is in `privacy.html`; it directs parents to the developer contact details on the Play listing (no email address is printed in the policy). Then turn on GitHub Pages for this repository (**Settings → Pages → Deploy from branch → main**) and the policy will be at `https://himanshusharma1053.github.io/talking-pets/privacy.html`. The same page is inside the app under Grown-ups.

## 6. Store forms for a children's app (you, using these answers)

- **Category:** Game → Educational (or Casual). **Tags:** kids, animals, voice.
- **Target audience and content:** pick the age groups you are aiming at (for example 5 and under, 6–8). Including under-13s puts the app under the **Families policy**. The app is built to meet it: no ads, no tracking or analytics SDKs, no accounts, no purchases, no links out, a grown-up question in front of the settings, and the microphone can be switched off. Answer "appeals to children: yes", and that the store listing is aimed at parents.
- **Data safety:** "Does your app collect or share any of the required user data types?" → **No**. Nothing is collected, shared, or transmitted: microphone audio is processed in memory on the device and discarded (Google does not count on-device-only processing that never leaves the device as collection), scores/outfits/settings stay in local storage, and the app has no internet permission at all. Security practices: data is not encrypted in transit because no data is transmitted; there is no account, so no account-deletion URL is needed.
- **Permissions declaration:** the only sensitive permission is `RECORD_AUDIO`, used solely so the pet can repeat the child's voice back; audio stays in memory and is discarded. (`MODIFY_AUDIO_SETTINGS` is a normal, no-prompt permission for audio routing.)
- **Ads:** "No, my app does not contain ads". **In-app purchases:** none. **App access:** all functionality is available without login or special access — say so, no test credentials needed.
- **Content rating (IARC questionnaire):** category Game; no violence beyond cartoon boxing pads (answer the mild/cartoon-violence question honestly if asked), no sexual content, no language, no controlled substances, no gambling, no user communication, no sharing of location or personal info, no purchases. Expect "Everyone / PEGI 3".
- **Other declarations:** not a news, health, finance, government or COVID app; no foreground-service, exact-alarm, photo/video or notification permissions are requested.
- **Teacher Approved** (optional): apps that meet Families get considered automatically for the Kids tab.

## 7. Store listing (you)

- **Name:** check it isn't someone's trademark. "Talking Pets" is generic and similar names already exist; a more distinctive name ranks and protects better. Title limit is 30 characters.
- **Icon:** 512×512 PNG, 32-bit with alpha, max 1 MB (`icons/icon-512.png`).
- **Feature graphic:** 1024×500 PNG/JPEG, no alpha, max 15 MB — keep text/pets away from the edges (it gets cropped on some surfaces).
- **Phone screenshots:** 2–8, PNG/JPEG, 16:9 or 9:16, each side 320–3840 px (use real-device shots at e.g. 1080×1920; at least 4, ideally 6: pet picker, talk-back, two games, dress-up, bath). **Tablet screenshots** (7" and 10") are strongly recommended for a kids' app and help featuring; same aspect rules. A short preview video (YouTube link) is optional.
- **Contact details:** a support email parents can write to (same address as the privacy policy) and optionally a website. This email is shown publicly on the listing.

### Draft listing copy

**Title (30 chars max):** `Talking Pets: Funny Voice` (25) — or plain `Talking Pets`.

**Short description (80 chars max):**
`A friendly pet repeats what you say in a funny voice. No ads, no tracking.` (74)

**Full description (4000 chars max):**

> Meet your new talking pet! Pick a cat, dog, bunny, panda, fox, monkey,
> penguin or unicorn, say something, and your pet repeats it back in a silly
> voice.
>
> No ads. No in-app purchases. No accounts. Nothing your child says ever
> leaves the device — the app cannot even connect to the internet.
>
> PLAY TOGETHER
> • Talk back: your pet listens and repeats you in its own funny voice
> • Poke its head, belly, tail and feet — each one does something different
> • Nine mini-games: boxing, the swing, catch the food, bubbles, football
>   penalties, piano, hide and seek, pair match and copy-me
> • Paint your pet any colour, dress it up in hats and glasses, and give it
>   a bath when it gets muddy
> • Feed it, bounce it on a trampoline, make it dance — or put it to sleep
>
> MADE FOR YOUNG CHILDREN
> • Big, simple buttons and a pet that speaks aloud, so there is nothing to read
> • Works completely offline — perfect for car journeys and flights
> • A grown-up question guards the settings, where the microphone, spoken
>   lines and volume can be turned off
>
> PRIVATE BY DESIGN
> The microphone is used only so the pet can repeat what it hears. Only the
> most recent phrase is held in memory, so it can be replayed in silly
> voices; it is forgotten two minutes after it was heard (replaying does
> not extend that), and sooner if the microphone is switched off, the pet
> is changed, or the app goes to the background. It is
> never saved, never sent anywhere, and never shared. Best scores, outfits
> and paint colours stay on the device.

## 8. Release

Upload the signed `.aab` to the closed testing track, invite the 12+ testers,
wait the 14 days (if the gate applies — §4), then apply for production access
and promote the release, ideally as a staged rollout (e.g. 20% → 50% → 100%).
Google's review of children's apps usually takes a few days. Enrol in **Play
App Signing** when prompted (default for new apps): Google holds the app
signing key, your keystore is only the upload key, and a lost upload key can
be reset through Play Console support — but still back it up, with its
passwords, somewhere that is not this repository.

### Release checklist

- [ ] ⛔ Publish gate at the top of this file cleared and recorded in `ASSETS.md` (hero-art commercial rights confirmed in writing, regenerated via a cleared route, or replaced) — no upload before this
- [ ] `versionCode` bumped, `versionName` matches `package.json`
- [ ] CI run green; `talking-pets-play-bundle` artifact present (built only when key secrets are set)
- [ ] Debug APK tried on two real phones (talk-back, mic deny path, games, Grown-ups gate, rotation, tablet if available)
- [ ] Policy hosted at a public URL and that URL entered in Play Console; developer contact details on the Play listing are current (the policy points parents there)
- [ ] Upload keystore created/reused, backed up, four GitHub secrets set
- [ ] Listing: title, short/full description, icon, feature graphic, phone (+ tablet) screenshots, category, contact email
- [ ] Forms: target audience/Families, data safety (no collection/sharing), ads (none), content rating, app access (no login)
- [ ] Closed test: 12+ testers opted in for 14 continuous days, if the dashboard requires it
- [ ] Production release notes written; staged rollout chosen

## Requirements already handled in the code

- Targets Android API 37, above Play's current minimum (API 36 from 31 August 2026); minimum Android 8 (API 26).
- Internet permission removed and cleartext traffic disabled; microphone permission asked only when a pet is chosen, can be turned off by a grown-up, and is not required hardware (`uses-feature` not required), so mic-less devices are not excluded.
- Backups disabled (`allowBackup=false`), so nothing is copied to cloud backup or device transfer; the unused Capacitor FileProvider is not declared in the manifest.
- No third-party SDKs at all; the only library is three.js, bundled.
- Release builds are minified/resource-shrunk and signed with the upload key when the secrets are present; without them CI skips the bundle.
