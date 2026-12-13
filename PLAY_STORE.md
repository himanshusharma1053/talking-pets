# Publishing Talking Pets on Google Play

The Android app is the same web app, packaged with [Capacitor](https://capacitorjs.com) so every file ships inside the app. It works fully offline and does not have the internet permission, so it cannot send anything anywhere.

Steps marked **(you)** need your accounts, money, identity or secret keys and can't be done for you.

## 1. Build and try it on a phone

Every push to GitHub builds a test APK: open the repository's **Actions** tab, pick the latest **Android** run and download `talking-pets-debug-apk`. Copy it to an Android phone and open it (allow "install unknown apps" when asked).

To build on your own computer instead, you need Node.js 24 and [Android Studio](https://developer.android.com/studio):

```bash
npm install
npm run android        # copies the app into android/ 
npm run android:open   # opens Android Studio; press Run
```

After changing any file in `js/`, `styles.css` or `index.html`, run `npm run android` again.

Check on at least two real phones (one cheap, one recent): talk-back, sounds, spoken lines, every game, and the Grown-ups settings.

## 2. Choose the app ID (do this before the first upload)

The app ID is `io.github.himanshusharma1053.talkingpets`. Google Play never lets it change after the first upload. If you want a different one (for example `com.yourstudio.talkingpets`), change it now in `capacitor.config.json` and `android/app/build.gradle` (`namespace` and `applicationId`), and move the Java file under `android/app/src/main/java/` to match.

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

The next **Android** run then also produces `talking-pets-play-bundle` (an `.aab`), which is what you upload to Play. To build it locally instead, set the same four names as environment variables, with `TP_KEYSTORE` pointing at the `.jks` file, and run `./gradlew bundleRelease` in `android/`.

Raise `versionCode` in `android/app/build.gradle` by one for every upload.

## 4. Play Console (you)

You already have a Play Console account (Still Launcher is published from it), so there is no sign-up or fee.

1. **Create app** → name "Talking Pets", type **Game**, **Free**. Choosing Free cannot be changed to paid later, which suits a no-purchases app.
2. Personal accounts created after 13 November 2023 must run a **closed test with at least 12 testers for 14 days in a row** for each app before it can go to production. Reuse Still Launcher's tester list or Google Group so the same people opt in to this app as well; they need to keep it installed for the 14 days.
3. Use the closed test to try the app on the testers' phones too.

## 5. Host the privacy policy (you)

Play needs a public web address for it. The text is in `privacy.html`; first replace `[CONTACT EMAIL]` with an address parents can write to. Then turn on GitHub Pages for this repository (**Settings → Pages → Deploy from branch → main**) and the policy will be at `https://himanshusharma1053.github.io/talking-pets/privacy.html`. The same page is inside the app under Grown-ups.

## 6. Store forms for a children's app (you, using these answers)

- **Target audience and content:** pick the age groups you are aiming at (for example 5 and under, 6–8). Including under-13s puts the app under the **Families policy**. The app is built to meet it: no ads, no tracking or analytics SDKs, no accounts, no purchases, no links out, a grown-up question in front of the settings, and the microphone can be switched off.
- **Data safety:** "No data collected" and "No data shared". The microphone is used on the device only and nothing leaves it, which Google's form does not count as collection.
- **Permissions declaration:** the app uses `RECORD_AUDIO` only to play the child's voice back in the pet's voice; audio stays in memory and is discarded.
- **Ads:** "No, my app does not contain ads".
- **Content rating (IARC questionnaire):** no violence beyond cartoon boxing pads, no user communication, no sharing, no purchases. Expect an "Everyone / PEGI 3" rating.
- **Teacher Approved** (optional): apps that meet Families get considered automatically for the Kids tab.

## 7. Store listing (you)

- **Name:** check it isn't someone's trademark. "Talking Pets" is generic and similar names already exist; a more distinctive name ranks and protects better.
- **Icon** 512×512 (`icons/icon-512.png`), **feature graphic** 1024×500, at least 4 phone **screenshots**, ideally tablet screenshots and a short video.
- Short and full description. Say "No ads. No in-app purchases. Nothing leaves the device." early: it's the main thing parents look for.

## 8. Release

Upload the `.aab` to the closed testing track, invite the 12+ testers, wait the 14 days, then apply for production access and promote the release. Google's review of children's apps usually takes a few days.

## Requirements already handled in the code

- Targets Android API 37, above Play's current minimum (API 36 from 31 August 2026).
- Internet permission removed; microphone permission asked only when a pet is chosen, and can be turned off by a grown-up.
- No third-party SDKs at all; the only library is three.js, bundled.
- Release builds are minified and signed with the upload key.
