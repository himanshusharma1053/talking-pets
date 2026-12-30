# Talking Pets roadmap

The goal: a pet app kids come back to, shipped first as an installable web app (PWA) and then on Google Play. No ads, no accounts, nothing recorded leaves the device.

## Where it is now

- Eight pets: cat, dog, bunny, panda, fox, monkey, penguin, unicorn.
- Talk-back: the pet repeats what you say in its own voice.
- Pokes: head, belly, tail, feet, and a dizzy spell after three head pokes.
- Nine games with scores: boxing, the swing, catch the food, bubble pop, football penalties, piano, hide and seek, Simon says and memory match.
- Free play with no clock: painting the pet, a dress-up wardrobe and bath time.
- Eight buttons: feed, milk, ball, pie, trampoline, dance, toot, sleep.
- The pet speaks its reactions aloud; there are no captions to read.
- Installable, works offline.

## Order of work to reach the quality of the top talking-pet apps

1. **Store-ready shell (done in this round):** Android package, grown-up settings (microphone, spoken lines, volume), privacy policy, no internet permission, app icon and splash.
2. **Care loop:** hunger, energy, cleanliness and fun that slowly fall, with feeding, bath, sleep and play raising them. This is the main reason kids open these apps every day.
3. **Rooms:** kitchen, bathroom, bedroom and playground, swiped between, each with its own activities.
4. **Stars and rewards:** stars from games unlock outfits, room decorations and stickers. Never sold for money.
5. **Art upgrade:** commissioned or licensed rigged `.glb` characters in place of the shape-built pets (see "The look"). This is the biggest visual gap.
6. **Recorded voice lines and cartoon sound pack** in place of the device speech voice.
7. **More mini-games** and difficulty by age.

## Next: make each visit a game (4 to 6 weeks of evenings)

These turn "press a button and watch" into things kids actually play.

1. **Boxing and the swing are built.** Still to add: streak bonuses in boxing, and swiping (not just tapping) to push the swing.
2. **Difficulty by age.** An easy mode with slower pads and a gentler swing for the youngest.
3. **Catch the food and bubble pop are built.** Still to add: surprises inside some bubbles.
5. **Football penalties and piano are built.** Still to add: swiping to shoot, drums, and more tunes.
7. **Hide and seek and Simon says are built.** Still to add: more hiding places as it gets harder, and more moves (wave, spin, clap).

## Then: reasons to come back tomorrow

1. **Looking after the pet.** Hunger, sleep, cleanliness and fun meters that fall slowly. Bath time (soap, shower, towel), tooth brushing, potty.
2. **Stars and a sticker book.** Every game earns stars; stars unlock stickers, outfits and room items. Never bought with money.
3. **Wardrobe.** Hats, glasses, outfits and shoes, chosen from a picture grid instead of cycling one button.
4. **Rooms.** Bedroom, kitchen, bathroom, garden and playground. The swing and trampoline live in the playground.
5. **Day and night.** The room follows the real clock; the pet yawns at bedtime.
6. **Daily surprise.** One wrapped present a day.
7. **Friends.** Two pets on screen who talk to each other and repeat what the other said.
8. **Record and share.** Save a short clip of the pet saying your message. Needs a grown-up gate (see below).

## The look

The pets are built in code from simple shapes. That gets to "nice plush toy" and no further. Characters like the ones in Talking Tom or an animated film are sculpted, textured and rigged by a 3D artist. To get there:

- **Commission** a character artist for one hero pet first (roughly 300 to 1,500 USD for a rigged, animated game character), then the rest once the style is right.
- **Or license** a ready-made animated animal pack from an asset store, checking the licence allows a published app.
- **Being tried:** Biscuit now has a sculpted, furry body made by a script (`tools/build_biscuit.py`), with a real jaw, eyelids and joints. If it runs well on phones, the other pets can follow the same way at no cost.
- The app can load these as standard `.glb` files in place of the built-in models; the animation and game code stays.

Sound: taps, pops, punches, bells and jingles are now recordings (Kenney, CC0). Still generated in the app: the burp, toot, boing, munching, slurping and snoring, which need a cartoon sound pack. Also worth doing: a recorded child-friendly voice actor for the pet's lines in place of the device's speech voice. Any audio added needs a licence that allows publishing it in an app.

## Launching on Android

The app is packaged with Capacitor (in `android/`) rather than as a Trusted Web Activity. Everything ships inside the app, so it needs no website or domain, works offline from the first launch, and drops the internet permission entirely, which is the strongest privacy promise a children's app can make. The steps to publish, and which ones need you, are in [PLAY_STORE.md](PLAY_STORE.md).

iPhone and iPad can use the same Capacitor project later (`npx cap add ios`), which needs a Mac and a paid Apple developer account.

## Known gaps to close before any launch

- Talk-back, sounds and spoken lines have not been tested on real phones across brands.
- Play launch admin still needs the owner: upload keystore + GitHub secrets, a contact email in `privacy.html` and its public hosting, store screenshots/feature graphic, and (if Play Console asks for it) the 12-tester/14-day closed test. Checklist and draft listing copy: [PLAY_STORE.md](PLAY_STORE.md).
- On the web version, the 3D library is large and the first load on a slow connection is slow. The Android app has everything on the phone already.
- No tests yet for the 3D code or the audio path.
