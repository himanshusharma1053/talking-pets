// Grown-up settings, and the question that keeps young children out of them.

const KEY = 'talking-pets-settings';

// The copy-me game was once saved under the id 'simon'; a best score earned
// then must not vanish because the game was renamed. Merge the legacy key
// into the current one (keeping whichever best is higher) and remove the
// legacy key only once the merged value is safely written, so a failed
// write leaves the old score in place to migrate on a later visit.
// Returns true when there is nothing left to migrate.
const LEGACY_BEST_KEY = 'talking-pets:best:simon';
const COPY_ME_BEST_KEY = 'talking-pets:best:copy-me';
const cleanBest = (raw) => {
  if (raw === null || raw === undefined) return null;
  const best = Number(raw);
  return Number.isFinite(best) && best >= 0 ? Math.min(9999, Math.floor(best)) : null;
};
export function migrateLegacyBestScores(storage) {
  const rawLegacy = storage.getItem(LEGACY_BEST_KEY);
  if (rawLegacy === null || rawLegacy === undefined) return true;
  const legacy = cleanBest(rawLegacy);
  const current = cleanBest(storage.getItem(COPY_ME_BEST_KEY));
  if (legacy !== null && (current === null || legacy > current)) {
    storage.setItem(COPY_ME_BEST_KEY, String(legacy));
  }
  storage.removeItem(LEGACY_BEST_KEY);
  return true;
}

// Storage that cannot throw: private browsing, a full disk or a blocked
// origin falls back to memory, so settings and outfits still work for the
// visit even when they cannot be kept. `getReal` is a function (not the
// storage object itself) because merely reading window.localStorage can
// throw on a blocked origin. The fallback is reported once via
// `onFallback`, never silently: a save that only lives in memory is a
// real degradation a reviewer/parent should be able to see in the console.
//
// A failed save is not the end of it: writes that could not reach the real
// storage are kept as pending (a removal is a pending tombstone, so a
// deleted value cannot resurrect from the stale real copy), and every
// later operation first retries the real storage — quota freed, private
// mode left, origin unblocked — flushing the pending writes in order.
// Once the flush lands, saves go straight to the real storage again
// instead of being stranded in memory for the rest of the visit (and lost
// on reload even though storage had recovered).
export function createSafeStorage(getReal, onFallback = (error) => console.warn('Talking Pets: storage unavailable, keeping saves in memory for this visit.', error)) {
  const pending = new Map(); // key -> string value, or null for a removal
  let real = null;
  let broken = false;
  let reported = false;
  const fallBack = (error) => {
    broken = true;
    if (!reported) { reported = true; onFallback(error); }
  };
  const probe = () => {
    real.setItem('talking-pets:probe', '1');
    real.removeItem('talking-pets:probe');
  };
  // Try to get back onto the real storage: re-acquire it if even reading
  // it threw, flush pending writes/tombstones, then run the one-off
  // legacy best-score migration against the real values. True when the
  // real storage is usable again.
  const recover = () => {
    if (!broken && real) return true;
    try {
      real ??= getReal();
      if (!real) throw new Error('storage unavailable');
      if (pending.size === 0) probe();
      for (const [key, value] of pending) {
        if (value === null) real.removeItem(key);
        else real.setItem(key, value);
      }
      pending.clear();
      migrateLegacyBestScores(real);
      broken = false;
      return true;
    } catch (error) {
      fallBack(error);
      return false;
    }
  };
  recover();
  return {
    getItem(key) {
      // Storage may have recovered since it broke; retrying here means a
      // pending save lands (and real values become visible) on the next
      // read, not only on the next write.
      if (broken) recover();
      // A value saved after storage broke lives only in memory and wins
      // (a pending tombstone likewise hides the stale real copy).
      if (pending.has(key)) return pending.get(key);
      // Every other key is read from the real storage even while writes
      // are broken: a full disk / refused probe must not hide values
      // that were saved before it broke (settings, outfits, best
      // scores all vanished for the visit). Only a read that itself
      // throws falls back to "not there".
      if (real) {
        try { return real.getItem(key); } catch (error) { fallBack(error); }
      }
      return null;
    },
    setItem(key, value) {
      if (recover()) {
        try {
          real.setItem(key, String(value));
          pending.delete(key);
          return;
        } catch (error) { fallBack(error); }
      }
      pending.set(key, String(value));
    },
    removeItem(key) {
      if (recover()) {
        try {
          real.removeItem(key);
          pending.delete(key);
          return;
        } catch (error) { fallBack(error); }
      }
      pending.set(key, null); // tombstone: the stale real copy must not win
    },
  };
}

export const DEFAULTS = Object.freeze({
  mic: true, // the pet listens and repeats what it hears
  speech: true, // the pet says its reactions aloud
  volume: 0.8, // 0..1, for every sound the app makes
});

// Saved settings, with anything missing or broken replaced by the default.
export function readSettings(storage) {
  let saved = {};
  try {
    saved = JSON.parse(storage.getItem(KEY)) ?? {};
  } catch {
    // Unreadable: start again from the defaults.
  }
  const volume = Number(saved.volume);
  return {
    mic: typeof saved.mic === 'boolean' ? saved.mic : DEFAULTS.mic,
    speech: typeof saved.speech === 'boolean' ? saved.speech : DEFAULTS.speech,
    volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : DEFAULTS.volume,
  };
}

// True when the settings were handed to storage; false (reported, never
// silent) when storage itself refused them, so a caller can tell a kept
// save from one that only applies until the app closes. With
// createSafeStorage a refused save is kept pending and retried, above.
export function writeSettings(storage, settings) {
  try {
    storage.setItem(KEY, JSON.stringify(settings));
    return true;
  } catch (error) {
    console.warn('Talking Pets: settings could not be saved; they apply until the app closes.', error);
    return false;
  }
}

// Saved paint regions are named like "head:fur"; keep only believable
// region/colour pairs however the save got that way. Pure, so the
// save/reload round-trip is unit-tested.
export function parseSavedPaint(raw) {
  let saved;
  try { saved = JSON.parse(raw); } catch { return null; }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return null;
  const paint = {};
  for (const [region, color] of Object.entries(saved).slice(0, 40)) {
    if (/^[a-zA-Z][\w:-]{0,30}$/.test(region) && typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) {
      paint[region] = color;
    }
  }
  return paint;
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

// A sum written out in words, such as "seven times four", so a child who
// cannot yet read or multiply cannot get past it by guessing. The answer
// always has two digits, so pressing one key is never enough.
export function gateQuestion(random = Math.random) {
  const pick = () => 3 + Math.floor(random() * 7); // 3..9
  let a = pick();
  let b = pick();
  if (a * b < 10) b = 9;
  return { text: `${WORDS[a]} times ${WORDS[b]}`, answer: String(a * b) };
}
