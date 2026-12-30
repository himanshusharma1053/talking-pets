// Offline support: use the network when there is one, the saved copy when there isn't.
// The precache is the picker shell (scripts, styles, thumbnails, sounds)
// plus every hero pet's layers and the garden, downloaded in the
// background at install: a hero picked for the first time while offline
// must be the real pet, not its picker thumbnail stretched over a missing
// background. The static first load stays light — hero art is still a
// lazy dynamic import, it is only the offline copy that is fetched ahead.
// The lazy 3D chain — js/pet3d.js, js/sculpt.js, js/sculpt-specs.js,
// js/sculpt-prims-a.js, js/sculpt-prims-b.js and
// vendor/three.module.js + three.core.js (~2.1MB) — is NOT precached:
// precaching the sculpt code without three.js would be dead weight that
// still could not open Biscuit offline, and precaching all of three.js
// for every hero-only visit is not sane. The fetch handler runtime-caches
// the whole chain on the first online 3D/sculpt pick, so later offline
// picks work; before that first online pick, a sculpt/3D pet falls back
// to its hero picture / emoji offline (app.js upgradeTo3d).
//
// Fetch strategy: network-first for code/markup/styles (a new release
// is never mixed with last release's modules), stale-while-revalidate
// only for the two large, rarely-changing trees — vendor/ (three.js,
// ~2.1MB) and js/hero-art/ (embedded pictures) — so a repeat pet pick
// does not wait on revalidating megabytes before the pet can load.
// SWR can serve one stale copy after those trees change; the background
// revalidation fixes the next visit, and bumping CACHE below (required
// whenever vendor/ or hero-art changes) fixes it immediately.

const CACHE = 'talking-pets-v26';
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
  'js/hero-pet.js',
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
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await cache.addAll(SHELL);
      // Sequential, not parallel: ~2.3MB of hero art fetched seven-wide
      // competes with the child's first pet pick for bandwidth and
      // main-thread time. One at a time, best-effort, shell first.
      for (const url of HERO_ART) {
        try {
          await cache.add(url);
        } catch (error) {
          console.warn(`Talking Pets: could not precache ${url} for offline use.`, error);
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

const isStaleWhileRevalidate = (url) =>
  url.pathname.includes('/vendor/') || url.pathname.includes('/js/hero-art/');

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const revalidate = fetch(event.request)
    .then((response) => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    });
  if (isStaleWhileRevalidate(new URL(event.request.url))) {
    // Serve the saved copy at once; refresh it in the background. With
    // no saved copy (first pick) this is just the network fetch, and
    // offline with no copy the fetch rejection stands — app.js keeps
    // the hero/emoji fallback for exactly that case.
    event.waitUntil(revalidate.catch(() => null));
    event.respondWith(
      caches.match(event.request, { ignoreSearch: true })
        .then((cached) => cached ?? revalidate),
    );
    return;
  }
  event.respondWith(
    revalidate.catch(() => caches.match(event.request, { ignoreSearch: true })),
  );
});
