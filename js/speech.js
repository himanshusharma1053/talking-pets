// The pet speaking its own lines out loud, using the device's built-in speech voice.
// Clarity comes first: a warm voice, spoken a little slowly, with only a gentle
// change of pitch between pets so young children can follow every word.
//
// Privacy: a voice that runs on the device (localService) is always
// preferred, so the pet's lines are not sent to a speech server when a
// local voice exists. The child's own voice is never involved here at all.

const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;

export const canSpeak = Boolean(synth);

// Clear, friendly voices found on common devices, best first.
const PREFERRED = [/Samantha/i, /Google US English/i, /Microsoft (Aria|Jenny|Ava)/i, /Karen/i, /Moira/i, /Google UK English Female/i, /Microsoft (Zira|Hazel|Susan|Sonia|Libby)/i];

let voice = null;
let enabled = true;
let volume = 1;
let current = null; // the utterance we most recently asked for

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// Keep every pet intelligible: pitch/rate/volume are clamped to gentle
// ranges whatever a pet definition or a setting contains. Pure/testable.
export function clampSpeech({ pitch = 1, rate = 0.92, volume: level = 1 } = {}) {
  return {
    pitch: Number.isFinite(pitch) ? clamp(pitch, 0.7, 1.6) : 1,
    rate: Number.isFinite(rate) ? clamp(rate, 0.7, 1.3) : 0.92,
    volume: Number.isFinite(level) ? clamp(level, 0, 1) : 1,
  };
}

// Choose a voice from a getVoices() list: preferred English voices first,
// but an on-device voice always beats a network one of similar quality.
// Returns null when there is no English voice, leaving the browser default.
// Pure/testable.
export function pickVoice(voices) {
  const english = (voices ?? []).filter((v) => v?.lang?.toLowerCase().startsWith('en'));
  if (!english.length) return null;
  const score = (candidate) => {
    const rank = PREFERRED.findIndex((name) => name.test(candidate.name ?? ''));
    const preferred = rank === -1 ? 0 : (PREFERRED.length - rank) * 10;
    // Local voices keep speech on the device, so any on-device English
    // voice beats any network one; preference order decides among locals.
    const local = candidate.localService ? 100 : 0;
    return preferred + local;
  };
  return [...english].sort((a, b) => score(b) - score(a))[0];
}

// A grown-up can turn the spoken lines off, or turn them down. Partial
// updates are fine: omitted fields keep their current value.
export function setSpeech(options = {}) {
  if (options.enabled !== undefined) enabled = Boolean(options.enabled);
  if (options.volume !== undefined) volume = clampSpeech({ volume: options.volume }).volume;
  if (!enabled) hush();
}

function chooseVoice() {
  voice = pickVoice(synth.getVoices());
}
if (synth) {
  chooseVoice();
  // Many browsers only have their list of voices ready a moment after the page loads.
  synth.addEventListener?.('voiceschanged', chooseVoice);
}

// Say a line in this pet's voice, replacing anything it was already saying.
// Optional onEnd/onError report how *this* line finished; being replaced or
// hushed is not reported as an error. Returns whether speech was started.
export function say(text, pet, { onEnd, onError } = {}) {
  if (!synth || !enabled || !text) return false;
  synth.cancel();
  // Some browsers leave the synthesiser paused after a cancel or a tab
  // switch; without this the next line can silently never play.
  if (synth.paused) synth.resume();

  const settings = clampSpeech({ pitch: pet?.speech?.pitch, rate: pet?.speech?.rate, volume });
  const line = new SpeechSynthesisUtterance(text);
  line.volume = settings.volume;
  if (voice) line.voice = voice;
  line.lang = voice?.lang ?? 'en-US';
  line.pitch = settings.pitch;
  line.rate = settings.rate;

  current = line;
  line.onend = () => {
    if (current !== line) return;
    current = null;
    onEnd?.();
  };
  line.onerror = (event) => {
    if (current !== line) return;
    current = null;
    // 'interrupted'/'canceled' just mean a newer line (or hush) replaced
    // this one; only genuine failures are worth surfacing.
    if (event?.error && !['interrupted', 'canceled', 'cancelled'].includes(event.error)) {
      onError?.(event.error);
    }
  };
  synth.speak(line);
  return true;
}

// Duck music/effects only if speech actually started. Android WebView has
// no speechSynthesis and grown-ups can turn spoken lines off; in both cases
// say() returns false and neither callback fires, so ducking first would
// leave the sound down indefinitely. Returns whether speech started.
export function sayWithDucking(text, pet, sounds) {
  const unduck = () => { try { sounds?.setDucked(false); } catch { /* sound is optional */ } };
  let speaking = false;
  try { speaking = say(text, pet, { onEnd: unduck, onError: unduck }); } catch { speaking = false; }
  if (speaking) { try { sounds?.setDucked(true); } catch { /* sound is optional */ } }
  return speaking;
}

export function hush() {
  current = null;
  synth?.cancel();
}

export function isSpeaking() {
  return Boolean(synth?.speaking || synth?.pending);
}
