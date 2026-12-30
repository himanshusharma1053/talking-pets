// Grown-up settings, and the question that keeps young children out of them.

const KEY = 'talking-pets-settings';

// Storage that cannot throw: private browsing, a full disk or a blocked
// origin falls back to memory, so settings and outfits still work for the
// visit even when they cannot be kept. `getReal` is a function (not the
// storage object itself) because merely reading window.localStorage can
// throw on a blocked origin. The fallback is reported once via
// `onFallback`, never silently: a save that only lives in memory is a
// real degradation a reviewer/parent should be able to see in the console.
export function createSafeStorage(getReal, onFallback = (error) => console.warn('Talking Pets: storage unavailable, keeping saves in memory for this visit.', error)) {
  const memory = new Map();
  let real = null;
  let broken = false;
  const fallBack = (error) => {
    if (!broken) { broken = true; onFallback(error); }
  };
  try {
    real = getReal();
    real.setItem('talking-pets:probe', '1');
    real.removeItem('talking-pets:probe');
  } catch (error) {
    fallBack(error);
  }
  return {
    getItem(key) {
      // A value saved after storage broke lives only in memory and wins.
      if (memory.has(key)) return memory.get(key);
      if (!broken) {
        try { return real.getItem(key); } catch (error) { fallBack(error); }
      }
      return memory.get(key) ?? null;
    },
    setItem(key, value) {
      if (!broken) {
        try { real.setItem(key, String(value)); return; } catch (error) { fallBack(error); }
      }
      memory.set(key, String(value));
    },
    removeItem(key) {
      memory.delete(key);
      if (!broken) {
        try { real.removeItem(key); } catch (error) { fallBack(error); }
      }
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

export function writeSettings(storage, settings) {
  try {
    storage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Storage full or blocked: the settings still apply until the app closes.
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
