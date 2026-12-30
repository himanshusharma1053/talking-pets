// Disconnected: the Muse-generated pet pictures (layered idle/sing/
// blink sprites, garden background and picker thumbnails) are under a
// publish gate — commercial-use rights are unverified (see ASSETS.md)
// — so nothing in the app may import, precache or fall back to them.
//
// Every pet now opens as its real 3D sculpt (js/sculpt.js via
// js/pet3d.js) or its plain code-built 3D model, starting on the
// emoji-free neutral placeholder in js/app.js (placeholderView) while
// that loads and keeping it if the load fails. Picker thumbnails are
// rendered from each pet's own sculpt/3D canvas in idle time
// (pet3d.renderThumbnails), with the same neutral silhouette until
// one renders.
//
// This file is kept, empty of artwork, only because it cannot be
// deleted through the current push route yet. The orphaned artwork
// files it used to load — js/hero-art/*.js and assets/pets/** — are
// likewise disconnected (no imports, no service-worker precache) and
// are to be deleted, not reconnected, unless written commercial-use
// rights land in ASSETS.md first. scripts/build-web.js excludes
// js/hero-art/**, assets/pets/** and this stub from www/ (and fails
// the build if any of them land there), so a store build does not
// ship them even while they remain on disk awaiting deletion.
export const PET_ARTWORK_DISCONNECTED = true;
