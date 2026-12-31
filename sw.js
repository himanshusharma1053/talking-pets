// Offline support: use the network when there is one, the saved copy when there isn't.
// The precache is the picker shell (scripts, styles, thumbnails, sounds)
// plus every hero pet's layers and the garden, downloaded in the
// background at install: a hero picked for the first time while offline
// must be the real pet, not its picker thumbnail stretched over a missing
// background. The static first load stays light — hero art is still a
// lazy dynamic import, it is only the offline copy that is fetched ahead.
// three.js stays runtime-cached by the fetch handler the first time a 3D
// pet is actually picked, so a hero-only visit never downloads it.

const CACHE = 'talking-pets-v24';
const SHELL = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'icon.svg',
  'js/app.js',
  'js/pets.js',
  'js/state.js',
  'js/vad.js',
  'js/voice.js',
  'js/sounds.js',
  'js/actions.js',
  'js/games.js',
  'js/speech.js',
  'js/settings.js',
  'privacy.html',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'js/pet3d.js',
  'js/hero-pet.js',
  'js/clip-pet.js',
  'js/hero-art/thumbs.js',
  'js/effects.js',
  'js/progress.js',
  'js/needs.js',
  'js/songs.js',
  'js/features-ui.js',
  'js/features-sheet.js',
  'js/studio.js',
  'js/routine.js',
  'js/routine-ui.js',
  'js/board-games.js',
  'js/board-ui.js',
  'js/playtime-games.js',
  'js/playtime-ui.js',
  'js/recorder-worklet.js',
  'sounds/punch1.wav',
  'sounds/punch2.wav',
  'sounds/punch3.wav',
  'sounds/kick1.wav',
  'sounds/kick2.wav',
  'sounds/appear1.wav',
  'sounds/appear2.wav',
  'sounds/pop1.wav',
  'sounds/pop2.wav',
  'sounds/pop3.wav',
  'sounds/catch1.wav',
  'sounds/catch2.wav',
  'sounds/star1.wav',
  'sounds/bell1.wav',
  'sounds/miss1.wav',
  'sounds/tune1.wav',
  'sounds/win1.wav',
  'sounds/goal1.wav',
];

// Full hero layers + garden (embedded data URLs, one module per pet).
// Precached best-effort, file by file: if one fetch fails the shell still
// installs, that pet falls back to its thumbnail offline, and the fetch
// handler runtime-caches its art on the next online pick.
const HERO_ART = [
  'js/hero-art/dog.js',
  'js/hero-art/cat.js',
  'js/hero-art/bunny.js',
  'js/hero-art/panda.js',
  'js/hero-art/fox.js',
  'js/hero-art/tangelo.js',
  'js/hero-art/garden.js',
  // Pets made from video clips: the clips and where the head is in them.
  'js/clips/tangelo.js',
  'js/clips/tangelo-idle.webm',
  'js/clips/tangelo-sleep.webm',
  'js/clips/tangelo-dance.webm',
  'js/clips/tangelo-eat.webm',
  'js/clips/tangelo-surprise.webm',
  'js/clips/tangelo-giggle.webm',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await cache.addAll(SHELL);
      const results = await Promise.allSettled(HERO_ART.map((url) => cache.add(url)));
      for (const [i, result] of results.entries()) {
        if (result.status === 'rejected') {
          console.warn(`Talking Pets: could not precache ${HERO_ART[i]} for offline use.`, result.reason);
        }
      }
    }),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true })),
  );
});
