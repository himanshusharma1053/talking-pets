// Features UI: the child-facing panel that wires the pure feature modules
// (effects.js, progress.js, needs.js, songs.js) into one mountable DOM
// subtree. Child-safe by construction: no ads, no tracking, no network,
// no personal questions — everything is stored on-device in the injected
// storage, and every line the pet says is an invitation, never a nag.
//
// The module builds its own DOM (createElement/textContent only, never
// innerHTML) inside a container the caller passes to mount(). Styling is
// the caller's job: every element carries a `features-*` class hook (see
// CLASS HOOKS below); the only inline style set here is a needs-meter
// fill width. Sections, top to bottom:
//
//   * mood + stars header, return-greeting line, needs/mood HUD (4 meters)
//   * daily present button + sticker album (collapsed grid, n/24)
//   * today's 3 picture-prompt cards (tap: pet says the line, +2 stars once)
//   * today's 3 gentle quests with progress
//   * voice FX picker (Normal + the 6 effects) and a "Say it again"
//     replay button that replays the last phrase in the chosen voice;
//     picking a voice while a phrase is held replays it straight away
//   * My day / Board games / Playtime games entry points: panels whose
//     mount points are handed to onRoutineMount/onBoardMount/
//     onPlaytimeMount (called on every open; the caller mounts/disposes
//     the sub-UIs and hears '<panel>-open'/'<panel>-close' events)
//   * nursery-rhyme sing-along: scheduleSong() drives WebAudio pet-voice
//     oscillators (the pet's wave/vibrato/formant from songs.js), karaoke
//     word highlighting, view.setMouth() lip-sync and dance cues
//
// API
// ---
//   const ui = createFeaturesUI({
//     document,          // required-ish; defaults to globalThis.document
//     storage,           // localStorage-like { getItem, setItem }; may throw
//                        // or be omitted (falls back to in-memory)
//     pet,               // a pets.js pet object (or { id }); see setPet
//     sounds,            // createSounds() result, or a () => sounds getter
//     ctx,               // AudioContext, or a () => ctx getter (app.js
//                        // creates audio after the pet is picked, so a
//                        // getter is the easy integration)
//     output,            // node songs/replay connect to (default
//                        // ctx.destination), or a getter
//     sayLine,           // (text) => void — pet speaks a line
//     view,              // pet view with setMouth(level), or a getter
//     onAction,          // (event) => void — see EVENTS below
//     now,               // optional () => ms clock (tests / date rollover)
//     timers,            // optional { setInterval, clearInterval,
//                        //   setTimeout, clearTimeout }
//     greet,             // optional; false = no return greeting on mount
//     replayOnSelect,    // optional; false = picking a voice doesn't replay
//     snapshot,          // () => data:/blob: URL or drawable for the
//                        //   photo booth (see resolveSnapshot)
//     allowCardSaveShare,// optional; false hides Save/Share (the Android
//                        //   app ships no filesystem/share plugin, so an
//                        //   <a download> there would silently do
//                        //   nothing while claiming "saved")
//   });
//   ui.mount(container);            // build + attach; greets once
//   ui.setPet(pet);                 // new pet (stops any song, and forgets
//                                   //   the retained phrase: voice changes)
//   ui.record(action);              // feed app actions in: 'feed', 'milk',
//                                   // 'bath', 'dress', 'dance', 'talk',
//                                   // 'poke', game names, ... — updates
//                                   // needs, quests and prompt cards,
//                                   // returns a summary (see below)
//   ui.setLastPhrase(samples, playFn);
//                                   // samples: Float32Array (or
//                                   // { samples, sampleRate }, or null);
//                                   // playFn(effectId, preset,
//                                   //   { onLevel, onDone }) => handle?
//                                   // With no playFn, samples are replayed
//                                   // here via voice.js playSamples at the
//                                   // pet's pitch with the chosen effect.
//                                   // Forgotten 2 minutes after it was
//                                   // heard (replay does not extend it),
//                                   // on pet change, dispose, and
//                                   // setLastPhrase(null)/clearLastPhrase()
//                                   // — which also drop voice.js's copy.
//   ui.dispose();                   // stop song/replay, remove DOM
//   // Extras, all safe to call any time:
//   ui.sing(songId) / ui.stopSong() / ui.claimPresent()
//   ui.selectEffect(effectId) / ui.replay() / ui.refresh() / ui.greet()
//   ui.getState()  // { petId, effectId, stars, presentClaimed, prompts,
//                  //   quests, stickersOwned, stickersTotal, needs, mood,
//                  //   singing, hasLastPhrase }
//   ui.root        // the mounted <section>, or null before mount
//
// record(action) returns { action, mood, needs, questsCompleted,
// starsAwarded, promptCompleted } — ids/counts, so the caller can
// celebrate without re-reading storage.
//
// EVENTS (onAction) — the caller maps these onto its state machine:
//   { type: 'greeting', kind, text, mood }
//   { type: 'voice-effect', effectId }
//   { type: 'replay', effectId }
//   { type: 'present', reward }            // reward from progress.js
//   { type: 'prompt', promptId, category, awarded }
//   { type: 'quest-complete', questId, starsAwarded }
//   { type: 'record', action, summary }
//   { type: 'song-start', songId, title }  // enter a dance/acting state
//   { type: 'dance', songId, cue, bar }    // one per bar: bounce/sway/...
//   { type: 'song-end', songId }           // finished naturally
//   { type: 'song-stop', songId, reason }  // stopped early; back to idle
//   { type: 'song', songId, needsAudio: true }
//        // a song was tapped but there is no AudioContext yet: start
//        // audio, then call ui.sing(songId)
//
// CLASS HOOKS for styles.css: .features-ui, .features-head,
// .features-mood, .features-stars, .features-greeting, .features-needs,
// .features-need (.is-low/.is-great) > .features-need-icon/-label/-track >
// .features-need-fill, .features-row, .features-present (.is-claimed),
// .features-stickers-toggle, .features-stickers, .features-sticker
// (.is-owned/.is-locked), .features-prompts, .features-prompt (.is-done),
// .features-quests, .features-quest (.is-done), .features-fx,
// .features-fx-chip (.is-selected), .features-replay, .features-songs,
// .features-song (.is-singing), .features-karaoke, .features-lyric-word
// (.is-active), .features-stop-song, .features-status. Headings use
// .features-heading. The root also gets data-singing="<songId>" while a
// song plays and data-mood="<mood>" for the current mood.

import {
  NO_VOICE_EFFECT, VOICE_EFFECTS, getVoiceEffect, isVoiceEffectId,
} from './effects.js';
import {
  STORAGE_KEY as PROGRESS_KEY, parseProfile, serializeProfile,
  claimDailyPresent, presentClaimed, stickerAlbum,
  completePrompt, promptStatus, questStatus, recordQuestEvent, earnStars,
} from './progress.js';
import {
  greetOnLoad, writeNeeds, readNeeds, restoreNeeds, applyDecay,
  hudNeeds, moodInfo,
} from './needs.js';
import { SONGS, sanitiseSongSelection, scheduleSong, activeWordAt, activeLineAt } from './songs.js';
import {
  playSamples, LAST_PHRASE_TTL_MS, clearLastPhrase as clearVoiceLastPhrase,
} from './voice.js';
import {
  FRAMES, BACKGROUNDS, STICKERS, CARD_TEXTS, CARD_WIDTH, CARD_HEIGHT,
  sanitiseSelection, toggleSticker, cardFilename, drawCard, cardLayout,
  LULLABY_SONG_ID, BEDTIME_TIMERS, sanitiseBedtimeMinutes,
  breathingAt, bedtimeState, formatCountdown,
  A11Y_STORAGE_KEY, parseA11y, serializeA11y, a11yClasses,
} from './studio.js';

const EFFECT_KEY = 'talking-pets:voice-effect';
const STUDIO_KEY = 'talking-pets:studio-card';
const ALL_EFFECTS = [NO_VOICE_EFFECT, ...VOICE_EFFECTS];

// App action -> what it feeds. Anything unmapped is a gentle no-op.
const QUEST_FOR = {
  feed: 'feed', milk: 'feed', pie: 'feed',
  bath: 'bath', dress: 'dress',
  talk: 'talk', heard: 'talk', chat: 'talk', voice: 'talk',
  play: 'play', game: 'play', ball: 'play', dance: 'play', sing: 'play',
  song: 'play', trampoline: 'play', boxing: 'play', swing: 'play',
  catch: 'play', pop: 'play', penalty: 'play', piano: 'play', hide: 'play',
  'copy-me': 'play', match: 'play',
};
const NEED_FOR = {
  feed: 'feed', milk: 'milk', pie: 'feed', bath: 'bath', sleep: 'sleep',
  wake: 'sleep', clean: 'bath', wash: 'bath', talk: 'talk', heard: 'talk',
  chat: 'talk', poke: 'poke', tap: 'poke', play: 'play', game: 'play',
  ball: 'play', dance: 'play', sing: 'play', song: 'play',
  trampoline: 'play', dress: 'play', paint: 'play',
};
const PROMPT_CATEGORY_FOR = {
  talk: 'talk', heard: 'talk', chat: 'talk', voice: 'talk',
  poke: 'poke', tap: 'poke', head: 'poke', belly: 'poke', feet: 'poke',
  nose: 'poke', tail: 'poke',
  dance: 'dance', sing: 'dance', song: 'dance',
  feed: 'care', milk: 'care', pie: 'care', bath: 'care', dress: 'care',
  sleep: 'care', paint: 'care',
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Photo-booth snapshot source. A hero view's snapshot() returns its
// source-file path (assets/pets/…-idle.webp), but that file does not
// ship — the artwork is embedded as data URLs in js/hero-art/*.js — so
// using the path 404s and the card falls back to the emoji portrait.
// Only data:/blob: strings are usable as-is; anything else (a path, a
// failed render) falls back to the live hero <img> element the caller
// passes, whose src is the shipped artwork. Drawable objects (canvas,
// img) pass through untouched.
export function resolveSnapshot(shot, fallback = null) {
  if (typeof shot === 'string') {
    return shot.startsWith('data:') || shot.startsWith('blob:') ? shot : fallback;
  }
  return shot ?? fallback;
}

// How long a caption stays up. Toddler/Calm promise words on screen
// while the pet talks — not for ever: a caption that never clears
// covers the hint pill and the top of the stage for the rest of the
// visit. Each new line resets the clock.
export const CAPTION_TIMEOUT_MS = 5000;

// The card's photo window is near-square and drawCard cover-fits the
// snapshot into it, so a tall hero cutout (576x900) was scaled to the
// window's width and its head cropped off the top. Pad the snapshot
// first: contain-fit the whole pet, with breathing room, onto a
// transparent canvas of exactly the photo window's aspect — the
// cover-fit then has nothing to crop, the card background shows
// around the pet, and the head stays in frame. Falls back to the
// original drawable where no canvas can be made (tests' fake DOM).
export function padSnapshotForCard(image, createCanvas) {
  const iw = image?.naturalWidth || image?.width || 0;
  const ih = image?.naturalHeight || image?.height || 0;
  if (!image || !iw || !ih || typeof createCanvas !== 'function') return image ?? null;
  let canvas;
  try { canvas = createCanvas(); } catch { return image; }
  if (!canvas) return image;
  const { photo } = cardLayout(CARD_WIDTH, CARD_HEIGHT);
  const height = 1200;
  const width = Math.round(height * photo.w / photo.h);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext?.('2d');
  if (!ctx?.drawImage) return image;
  const padX = width * 0.06;
  const padY = height * 0.06;
  const scale = Math.min((width - padX * 2) / iw, (height - padY * 2) / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(image, (width - dw) / 2, (height - dh) / 2, dw, dh);
  return canvas;
}

// Toddler and Calm both promise "words on screen": captions are part of
// those modes, not a separate toggle that can silently drop them (a
// saved toddler/calm profile with captions:false lost its captions).
function normaliseA11y(next) {
  const parsed = parseA11y(next);
  if (parsed.ageMode === 'toddler' || parsed.ageMode === 'calm') parsed.captions = true;
  return parsed;
}

export function createFeaturesUI(options = {}) {
  const doc = options.document ?? globalThis.document;
  const sayLine = typeof options.sayLine === 'function' ? options.sayLine : () => {};
  const onAction = typeof options.onAction === 'function' ? options.onAction : () => {};
  const nowMs = typeof options.now === 'function' ? options.now : () => Date.now();
  const setIntervalFn = options.timers?.setInterval ?? globalThis.setInterval;
  const clearIntervalFn = options.timers?.clearInterval ?? globalThis.clearInterval;
  const setTimeoutFn = options.timers?.setTimeout ?? globalThis.setTimeout;
  const clearTimeoutFn = options.timers?.clearTimeout ?? globalThis.clearTimeout;
  // ctx/output/sounds/view may be values or getters (audio and the 3D view
  // are created after the pet is picked in app.js).
  const resolve = (value) => {
    try { return typeof value === 'function' ? value() : value; } catch { return null; }
  };
  const getCtx = () => resolve(options.ctx) ?? null;
  const getSounds = () => resolve(options.sounds) ?? null;
  const getView = () => resolve(options.view) ?? null;
  const getOutput = (ctx) => resolve(options.output) ?? ctx?.destination ?? null;

  // Storage that cannot throw, with an in-memory fallback.
  const memory = new Map();
  const storage = {
    getItem(key) {
      try { return options.storage?.getItem(key) ?? memory.get(key) ?? null; }
      catch { return memory.get(key) ?? null; }
    },
    setItem(key, value) {
      memory.set(key, String(value));
      try { options.storage?.setItem(key, String(value)); } catch { /* visit-only */ }
    },
  };

  let pet = options.pet ?? null;
  let profile = parseProfile(storage.getItem(PROGRESS_KEY));
  let needs = readNeeds(storage, nowMs());
  let effectId = (() => {
    const saved = storage.getItem(EFFECT_KEY);
    return saved === 'none' || isVoiceEffectId(saved) ? saved : 'none';
  })();
  let lastPhrase = null; // { samples, sampleRate, playFn, at } — in memory only
  let lastPhraseTimer = null; // forgets it LAST_PHRASE_TTL_MS after it was heard
  let replayHandle = null;
  let replayActive = false; // a replay is sounding: app keeps the mic shut
  let replaySeq = 0; // invalidates a stopped replay's late onDone
  let root = null;
  let els = {};
  let listeners = [];
  let greeted = false;
  let stickersOpen = false;
  let presentReward = null; // reward claimed this visit, for the button label
  let song = null; // live sing-along state, see sing()
  let a11y = normaliseA11y(options.accessibility ?? storage.getItem(A11Y_STORAGE_KEY));
  const allowCardSaveShare = options.allowCardSaveShare !== false;
  let sheetListener = null; // More-fun sheet close -> close panels
  let studioOpen = false;
  let selection = sanitiseSelection((() => { try { return JSON.parse(storage.getItem(STUDIO_KEY)); } catch { return null; } })());
  let snapshotImage = null; // drawable of the current pet, or null = emoji portrait
  const snapshotHooked = new WeakSet(); // hero <img>s with a load redraw hook
  let bedtime = null; // { startedAt, minutes, timer, finished }
  let panelOpen = null; // 'routine' | 'board' | 'playtime' | null (one at a time)
  let captionTimer = null; // hides the caption CAPTION_TIMEOUT_MS after its line
  let paddedSnapshot = null; // { image, iw, ih, src, padded } cache for drawStudio

  const today = () => new Date(nowMs());
  const emit = (event) => { try { onAction(event); } catch { /* caller's problem */ } };
  const say = (text) => { if (text) { showCaption(text); try { sayLine(text); } catch { /* speech is a flourish */ } } };
  function hideCaption() {
    if (captionTimer !== null) clearTimeoutFn(captionTimer);
    captionTimer = null;
    if (els.caption) els.caption.hidden = true;
  }
  function showCaption(text) {
    if (!els.caption || !a11y.captions || !text) return;
    els.caption.textContent = `💬 ${text}`;
    els.caption.hidden = false;
    // Reset per line: a new line gets its own full ~5s, and the last
    // line clears itself instead of covering the stage for good.
    if (captionTimer !== null) clearTimeoutFn(captionTimer);
    captionTimer = setTimeoutFn(hideCaption, CAPTION_TIMEOUT_MS);
    captionTimer?.unref?.(); // Node/tests: never hold the process open
  }
  const sound = (name) => { try { getSounds()?.[name]?.(); } catch { /* ditto */ } };
  const saveProfile = () => storage.setItem(PROGRESS_KEY, serializeProfile(profile));
  const saveNeeds = () => writeNeeds(storage, needs);

  // ---------- DOM helpers (createElement/textContent only) ----------
  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(className, label, ariaLabel) {
    const node = el('button', className, label);
    node.type = 'button';
    if (ariaLabel) node.setAttribute('aria-label', ariaLabel);
    return node;
  }
  function listen(node, type, fn) {
    node.addEventListener(type, fn);
    listeners.push([node, type, fn]);
  }
  function heading(text) {
    return el('h3', 'features-heading', text);
  }

  // ---------- Rendering ----------
  function renderHead() {
    const info = moodInfo(applyDecay(needs, nowMs()), Math.floor(nowMs() / 86400000));
    els.mood.textContent = `${info.icon} ${info.label}`;
    els.moodLine.textContent = info.line;
    els.stars.textContent = `⭐ ${profile.stars}`;
    els.stars.setAttribute('aria-label', `${profile.stars} stars`);
    if (root) root.dataset.mood = info.mood;
    return info;
  }

  function renderNeeds() {
    const rows = hudNeeds(needs, nowMs());
    els.needs.replaceChildren(...rows.map((row) => {
      const item = el('li', `features-need${row.isLow ? ' is-low' : row.status === 'great' ? ' is-great' : ''}`);
      item.dataset.need = row.key;
      const track = el('span', 'features-need-track');
      track.setAttribute('role', 'meter');
      track.setAttribute('aria-label', `${row.label}: ${row.value} out of 100`);
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', '100');
      track.setAttribute('aria-valuenow', String(row.value));
      const fill = el('span', 'features-need-fill');
      fill.style.width = `${row.value}%`;
      track.append(fill);
      item.append(
        el('span', 'features-need-icon', row.icon),
        el('span', 'features-need-label', row.label),
        track,
      );
      return item;
    }));
  }

  function renderPresent() {
    const claimed = presentClaimed(profile, today());
    els.present.disabled = claimed;
    els.present.classList.toggle('is-claimed', claimed);
    els.present.textContent = !claimed
      ? "🎁 Open today's present"
      : presentReward
        ? `${presentReward.icon} ${prettyName(presentReward)} — come back tomorrow for another!`
        : '🎁 Present opened — come back tomorrow for another!';
  }

  function prettyName(reward) {
    if (reward.kind !== 'outfit') return reward.name;
    const spaced = reward.id.replace(/([a-z])([A-Z])/g, '$1 $2');
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  }

  function renderStickers() {
    const album = stickerAlbum(profile);
    const owned = album.filter((s) => s.owned).length;
    els.stickersToggle.textContent = `📖 Stickers ${owned}/${album.length}`;
    els.stickersToggle.setAttribute('aria-expanded', String(stickersOpen));
    els.stickers.hidden = !stickersOpen;
    els.stickers.replaceChildren(...album.map((sticker) => {
      const slot = el('li', `features-sticker ${sticker.owned ? 'is-owned' : 'is-locked'}`);
      slot.dataset.sticker = sticker.id;
      slot.setAttribute('aria-label', sticker.owned
        ? sticker.name
        : `Not found yet. Hint: ${sticker.hint}`);
      slot.append(
        el('span', 'features-sticker-icon', sticker.displayIcon),
        el('span', 'features-sticker-name', sticker.owned ? sticker.name : '?'),
      );
      return slot;
    }));
  }

  function renderPrompts() {
    els.prompts.replaceChildren(...promptStatus(profile, today()).map((prompt) => {
      const card = button(
        `features-prompt${prompt.done ? ' is-done' : ''}`,
        `${prompt.icon} ${prompt.text}${prompt.done ? ' ✓' : ''}`,
        prompt.done ? `${prompt.text} (done)` : prompt.text,
      );
      card.dataset.prompt = prompt.id;
      card.dataset.category = prompt.category;
      card._prompt = prompt; // read by the delegated click handler in build()
      return card;
    }));
  }

  function renderQuests() {
    els.quests.replaceChildren(...questStatus(profile, today()).map((quest) => {
      const item = el('li', `features-quest${quest.done ? ' is-done' : ''}`);
      item.dataset.quest = quest.id;
      const pips = '●'.repeat(quest.progress) + '○'.repeat(Math.max(0, quest.target - quest.progress));
      item.append(
        el('span', 'features-quest-icon', quest.icon),
        el('span', 'features-quest-text', quest.text),
        el('span', 'features-quest-progress', quest.done ? '✓' : pips),
      );
      item.setAttribute('aria-label',
        `${quest.text}: ${quest.progress} of ${quest.target}${quest.done ? ', done' : ''}`);
      return item;
    }));
  }

  function renderFx() {
    expireLastPhraseIfDue();
    for (const chip of els.fxChips) {
      const selected = chip.dataset.effect === effectId;
      chip.classList.toggle('is-selected', selected);
      chip.setAttribute('aria-pressed', String(selected));
    }
    // Never disabled: a disabled button swallows the tap and the child
    // gets no feedback at all (QA 30 Dec). With no phrase held it stays
    // tappable (aria-disabled + faded) and explains itself instead.
    els.replay.disabled = false;
    els.replay.classList.toggle('is-empty', !lastPhrase);
    els.replay.setAttribute('aria-disabled', String(!lastPhrase));
    els.replay.setAttribute('aria-label', lastPhrase
      ? 'Say it again in the chosen voice'
      : 'Say it again — talk to your pet first');
    els.replay.textContent = lastPhrase
      ? `🔁 Say it again (${getVoiceEffect(effectId)?.label ?? 'Normal'})`
      : '🔁 Say it again';
  }

  function renderSongs() {
    for (const chip of els.songChips) {
      const singing = song?.schedule.songId === chip.dataset.song;
      chip.classList.toggle('is-singing', singing);
      chip.setAttribute('aria-pressed', String(singing));
    }
    els.stopSong.hidden = !song;
    if (els.bedtimeLullaby) {
      const lullabyOn = song?.schedule.songId === LULLABY_SONG_ID;
      els.bedtimeLullaby.textContent = lullabyOn ? '⏹ Stop lullaby' : '🎵 Lullaby';
      els.bedtimeLullaby.setAttribute('aria-pressed', String(lullabyOn));
      els.bedtimeLullaby.classList.toggle('is-singing', lullabyOn);
    }
    if (root) {
      if (song) root.dataset.singing = song.schedule.songId;
      else delete root.dataset.singing;
    }
  }

  function setStatus(text) {
    if (els.status) els.status.textContent = text;
  }

  function renderAll() {
    if (!root) return;
    renderHead();
    renderNeeds();
    renderPresent();
    renderStickers();
    renderPrompts();
    renderQuests();
    renderFx();
    renderSongs();
    renderStudio();
    renderBedtime();
  }

  // ---------- Progress actions ----------
  function claimPresent() {
    const result = claimDailyPresent(profile, today());
    profile = result.profile;
    saveProfile();
    if (!result.alreadyClaimed && result.reward) {
      presentReward = result.reward;
      sound('fanfare');
      say(result.reward.duplicate
        ? `You already have the ${prettyName(result.reward).toLowerCase()}, so it turned into ${result.reward.starsAwarded} stars!`
        : `Wow! Your present is a ${prettyName(result.reward).toLowerCase()}!`);
      emit({ type: 'present', reward: result.reward });
    }
    renderAll();
    return result;
  }

  function tapPrompt(prompt) {
    const result = completePrompt(profile, prompt.id, today());
    profile = result.profile;
    saveProfile();
    say(prompt.say);
    if (result.awarded > 0) {
      sound('twinkle');
      setStatus(`⭐ +${result.awarded} stars!`);
    }
    // Doing the card counts (once): a little fun, and quest credit where
    // the category maps unambiguously (talk/dance). Re-tapping a done
    // card just says the line again.
    if (result.awarded > 0) {
      needs = restoreNeeds(needs, prompt.category === 'talk' ? 'talk' : 'play', nowMs(), { scale: 0.5 });
      saveNeeds();
      if (prompt.category === 'talk' || prompt.category === 'dance') {
        applyQuest(prompt.category === 'talk' ? 'talk' : 'play', { quiet: true });
      }
    }
    emit({ type: 'prompt', promptId: prompt.id, category: prompt.category, awarded: result.awarded });
    renderAll();
  }

  // Feed one quest action; returns { completedIds, starsAwarded }.
  function applyQuest(questAction, { quiet = false } = {}) {
    const result = recordQuestEvent(profile, questAction, today());
    profile = result.profile;
    saveProfile();
    for (const questId of result.completedIds) {
      const quest = result.quests.find((q) => q.id === questId);
      sound('fanfare');
      if (!quiet && quest) say(quest.say);
      setStatus(`⭐ Quest done! +${quest?.stars ?? result.starsAwarded} stars`);
      emit({ type: 'quest-complete', questId, starsAwarded: quest?.stars ?? 0 });
    }
    return result;
  }

  function record(action) {
    const key = String(action ?? '').toLowerCase();
    let starsAwarded = 0;
    let questsCompleted = [];
    let promptCompleted = null;

    const needAction = NEED_FOR[key];
    if (needAction) {
      needs = restoreNeeds(needs, needAction, nowMs());
      saveNeeds();
    }
    const questAction = QUEST_FOR[key];
    if (questAction) {
      const result = applyQuest(questAction);
      questsCompleted = result.completedIds;
      starsAwarded += result.starsAwarded;
    }
    const category = PROMPT_CATEGORY_FOR[key];
    if (category) {
      const open = promptStatus(profile, today()).find((p) => p.category === category && !p.done);
      if (open) {
        const result = completePrompt(profile, open.id, today());
        profile = result.profile;
        saveProfile();
        if (result.awarded > 0) {
          promptCompleted = open.id;
          starsAwarded += result.awarded;
          sound('twinkle');
          emit({ type: 'prompt', promptId: open.id, category, awarded: result.awarded });
        }
      }
    }
    renderAll();
    const summary = {
      action: key,
      mood: moodInfo(needs).mood,
      needs: hudNeeds(needs, nowMs()),
      questsCompleted,
      starsAwarded,
      promptCompleted,
    };
    emit({ type: 'record', action: key, summary });
    return summary;
  }

  // Stars from outside this panel (board/playtime wins, routine days):
  // profile lives here, so award through here or a later save would
  // overwrite a balance written straight to storage by the caller.
  function awardStars(amount, reason = '') {
    const result = earnStars(profile, amount);
    profile = result.profile;
    saveProfile();
    if (result.earned > 0) {
      setStatus(`⭐ +${result.earned} stars!`);
      emit({ type: 'stars', amount: result.earned, balance: result.balance, reason });
    }
    renderAll();
    return result;
  }

  // Routine needsEffects ({ hunger, clean, sleepy, fun } points, only
  // ever added) applied to the live needs state, clamped 0..100.
  function applyNeedsEffects(effects) {
    if (!effects || typeof effects !== 'object') return hudNeeds(needs, nowMs());
    const next = { ...needs };
    for (const key of ['hunger', 'clean', 'sleepy', 'fun']) {
      const delta = Number(effects[key]);
      if (Number.isFinite(delta) && delta > 0) next[key] = clamp(next[key] + delta, 0, 100);
    }
    needs = next;
    saveNeeds();
    renderAll();
    return hudNeeds(needs, nowMs());
  }

  // ---------- Voice FX + replay ----------
  function selectEffect(id, { replay = options.replayOnSelect !== false } = {}) {
    effectId = id === 'none' || isVoiceEffectId(id) ? id : 'none';
    storage.setItem(EFFECT_KEY, effectId);
    const preset = getVoiceEffect(effectId);
    setStatus(`${preset.emoji} ${preset.label} voice — ${preset.blurb.toLowerCase()}`);
    // Picking a voice stops whatever is currently talking: the caller
    // hears 'voice-effect' first and stops the pet's own playback/TTS,
    // then the replay below (or stopReplay here) stops a replay that
    // was already sounding instead of talking over it.
    emit({ type: 'voice-effect', effectId });
    renderFx();
    if (replay && lastPhrase) replayPhrase();
    else stopReplay();
    return effectId;
  }

  // Drop BOTH retained copies of the heard phrase: this module's and
  // voice.js's (playSamples remember). They are the same phrase in the
  // app, so forgetting one while keeping the other would break the
  // privacy promise. Cancels the expiry timer so it cannot later drop
  // a newer phrase.
  function forgetLastPhrase() {
    if (lastPhraseTimer !== null) clearTimeoutFn(lastPhraseTimer);
    lastPhraseTimer = null;
    const had = lastPhrase !== null;
    lastPhrase = null;
    clearVoiceLastPhrase();
    stopReplay();
    if (els.replay) renderFx();
    return had;
  }

  // Background timers can be throttled, so expiry is also checked lazily
  // wherever the phrase is observed (render, state, replay).
  function expireLastPhraseIfDue() {
    if (lastPhrase && nowMs() - (lastPhrase.at || 0) >= LAST_PHRASE_TTL_MS) {
      forgetLastPhrase();
      return true;
    }
    return false;
  }

  function setLastPhrase(samples, playFn) {
    if (!samples && typeof playFn !== 'function') {
      forgetLastPhrase();
      return false;
    }
    // Own a copy: the caller's recording buffer must not be kept alive
    // (or mutated) through this reference.
    const copySamples = (value) => (ArrayBuffer.isView(value) || Array.isArray(value)
      ? Float32Array.from(value)
      : value ?? null);
    if (samples && typeof samples === 'object' && !ArrayBuffer.isView(samples)
      && !Array.isArray(samples) && 'samples' in samples) {
      lastPhrase = {
        samples: copySamples(samples.samples), sampleRate: samples.sampleRate, playFn, at: nowMs(),
      };
    } else {
      lastPhrase = { samples: copySamples(samples), sampleRate: undefined, playFn, at: nowMs() };
    }
    // (Re)arm the two-minute forgetting timer; a new phrase replaces the
    // old timer rather than inheriting its deadline.
    if (lastPhraseTimer !== null) clearTimeoutFn(lastPhraseTimer);
    lastPhraseTimer = setTimeoutFn(forgetLastPhrase, LAST_PHRASE_TTL_MS);
    lastPhraseTimer?.unref?.(); // Node/tests: never hold the process open
    if (els.replay) renderFx();
    return true;
  }

  function replayPhrase() {
    const hadPhrase = Boolean(lastPhrase);
    expireLastPhraseIfDue(); // forgotten after 2 minutes, replay or not
    if (!lastPhrase) {
      // Visible + spoken feedback, whether there never was a phrase or
      // it expired: silence here read as a broken button (QA 30 Dec).
      const line = hadPhrase
        ? '🎤 I have forgotten that one! Talk to me again, then tap Say it again!'
        : '🎤 Talk to your pet first, then say it again in a silly voice!';
      setStatus(line);
      say(line.replace(/^🎤 /, ''));
      emit({ type: 'replay-empty', expired: hadPhrase });
      return false;
    }
    stopReplay(); // emits replay-end for the previous replay, if any
    const preset = getVoiceEffect(effectId);
    const seq = ++replaySeq;
    replayActive = true;
    const onLevel = (level) => { try { getView()?.setMouth(clamp(level, 0, 1)); } catch { /* no view */ } };
    const onDone = () => {
      if (seq !== replaySeq || !replayActive) return; // stopped already
      replayActive = false;
      replayHandle = null;
      onLevel(0);
      emit({ type: 'replay-end', effectId });
    };
    try {
      if (typeof lastPhrase.playFn === 'function') {
        const handle = lastPhrase.playFn(effectId, preset, { onLevel, onDone }) ?? null;
        if (handle === false) { replayActive = false; replayHandle = null; return false; }
        // onDone may have fired synchronously inside playFn.
        replayHandle = replayActive ? handle : null;
      } else {
        const ctx = getCtx();
        if (!ctx || !lastPhrase.samples?.length) {
          replayActive = false;
          setStatus('🎤 Tap your pet first so the sound can start!');
          emit({ type: 'replay', effectId, needsAudio: true });
          return false;
        }
        replayHandle = playSamples(ctx, lastPhrase.samples, pet?.pitch ?? 1, {
          effect: effectId,
          output: getOutput(ctx),
          sampleRate: lastPhrase.sampleRate ?? ctx.sampleRate,
          remember: false, // replaying must not extend the 2-minute retention
          onLevel,
          onDone,
          onEffectError: (error) => emit({
            type: 'voice-effect-error', effectId, message: String(error?.message ?? error),
          }),
        });
        if (!replayActive) replayHandle = null; // finished synchronously
      }
    } catch (error) {
      // Never mask a broken replay/effect as success.
      console.error('[talking-pets] replay failed', error);
      replayActive = false;
      replayHandle = null;
      emit({ type: 'replay-error', effectId, message: String(error?.message ?? error) });
      return false;
    }
    emit({ type: 'replay', effectId });
    return true;
  }

  // Stopping a sounding replay ALWAYS emits replay-end (exactly once):
  // the caller shut the mic on 'replay', so a silent stop — the
  // two-minute phrase expiry forgetting mid-replay, a voice pick, a
  // background stopAll — left the pet deaf for good.
  function stopReplay() {
    if (!replayActive) { replayHandle = null; return false; }
    replaySeq += 1; // the handle's own onDone must not emit a second end
    replayActive = false;
    try { replayHandle?.stop?.(); } catch { /* already stopped */ }
    replayHandle = null;
    try { getView()?.setMouth(0); } catch { /* no view */ }
    emit({ type: 'replay-end', effectId });
    return true;
  }

  // ---------- Sing-along ----------
  function sing(songId, { quiet = false } = {}) {
    const id = sanitiseSongSelection(songId);
    const ctx = getCtx();
    if (!ctx) {
      setStatus('🎵 Tap your pet first so the music can start!');
      if (bedtime) setBedtimeStatus('🎵 Tap Wake up gently, then tap your pet so the music can start!');
      emit({ type: 'song', songId: id, needsAudio: true, quiet });
      return false;
    }
    // A suspended context schedules notes that never sound and the song
    // state still looks alive — resume inside this tap (QA: bedtime
    // lullaby tapped, nothing sang). Report a refusal, never swallow it.
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        const resumed = ctx.resume();
        resumed?.catch?.((error) => {
          console.error('[talking-pets] audio resume failed', error);
          setStatus('🎵 The music could not start on this device.');
          if (bedtime) setBedtimeStatus('🎵 The music could not start on this device.');
          emit({ type: 'song-resume-error', songId: id, message: String(error?.message ?? error) });
        });
      } catch (error) {
        console.error('[talking-pets] audio resume failed', error);
        emit({ type: 'song-resume-error', songId: id, message: String(error?.message ?? error) });
      }
    }
    stopSong('restart');
    const startTime = ctx.currentTime + 0.15;
    const schedule = scheduleSong(id, pet ?? undefined, startTime, { countInBeats: 2 });
    if (!schedule) return false;

    // Shared voice chain: notes -> formant -> lowpass -> output. Gains are
    // the gentle per-pet values from songs.js, hard-capped here too.
    const voice = schedule.voice;
    const chain = [];
    const track = (node) => { chain.push(node); return node; };
    const master = track(ctx.createGain());
    master.gain.value = clamp(voice.gain, 0.05, 0.25);
    const formant = track(ctx.createBiquadFilter());
    formant.type = voice.formant.type;
    formant.frequency.value = voice.formant.frequency;
    formant.Q.value = voice.formant.q;
    const lowpass = track(ctx.createBiquadFilter());
    lowpass.type = 'lowpass';
    lowpass.frequency.value = voice.lowpassHz;
    master.connect(formant);
    formant.connect(lowpass);
    lowpass.connect(getOutput(ctx));

    const oscillators = [];
    const note = (freq, t, dur, peak = 1) => {
      const osc = ctx.createOscillator();
      osc.type = voice.wave;
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      const attack = Math.min(0.04, dur * 0.3);
      const release = Math.min(0.08, dur * 0.4);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + attack);
      gain.gain.setValueAtTime(peak, Math.max(t + attack, t + dur - release));
      gain.gain.linearRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(master);
      // Gentle vibrato that blooms on longer notes.
      if (dur > 0.35) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = voice.vibrato.rateHz;
        const depth = ctx.createGain();
        depth.gain.setValueAtTime(0, t);
        depth.gain.linearRampToValueAtTime(freq * voice.vibrato.depthRatio, t + 0.3);
        lfo.connect(depth);
        depth.connect(osc.frequency);
        lfo.start(t);
        lfo.stop(t + dur + 0.05);
        oscillators.push(lfo);
      }
      osc.start(t);
      osc.stop(t + dur + 0.05);
      oscillators.push(osc);
    };

    // Count-in ticks, then every sung note (rests are breaths: no note,
    // mouth closes in the tick loop).
    for (const beat of schedule.beats) {
      if (beat.cue === 'count-in') note(beat.accent ? 880 : 660, beat.t, 0.09, 0.35);
    }
    for (const event of schedule.events) {
      if (!event.rest && event.freq) note(event.freq, event.t, event.dur);
    }

    song = {
      schedule, ctx, oscillators, chain,
      cueIndex: 0, lineIndex: -1, wordKey: '',
      timer: setIntervalFn(tickSong, 50), quiet,
    };
    setStatus(quiet ? `🎵 ${schedule.title} — sleepy singing…` : `🎵 ${schedule.title} — sing along!`);
    if (bedtime) setBedtimeStatus(`🎵 Singing ${schedule.title}… tap Lullaby again to stop.`);
    renderKaraoke(null, null);
    // Lyrics must be on screen while singing, not below the sheet fold:
    // karaoke sits above the song list and sticks (styles.css); bring it
    // into view for the tap that started the song.
    try { els.karaoke?.scrollIntoView?.({ block: 'nearest' }); } catch { /* fake DOM */ }
    renderSongs();
    emit({ type: 'song-start', songId: id, title: schedule.title });
    tickSong();
    return true;
  }

  function renderKaraoke(line, activeWord) {
    if (!els.karaoke) return;
    if (!line) {
      els.karaoke.replaceChildren(el('span', 'features-lyric-hint',
        song ? '🎵 Ready…' : '🎵 Pick a song to sing together!'));
      return;
    }
    // Real spaces between word spans: without them the line reads (and
    // is announced) as one long word, "Twinkletwinklelittlestar".
    const nodes = [];
    line.words.forEach((word, i) => {
      if (i > 0) nodes.push(el('span', 'features-lyric-space', ' '));
      const span = el('span',
        `features-lyric-word${activeWord && activeWord.line === line.line && activeWord.wordIndex === i ? ' is-active' : ''}`,
        word);
      span.dataset.wordIndex = String(i);
      nodes.push(span);
    });
    els.karaoke.replaceChildren(...nodes);
  }

  function tickSong() {
    if (!song) return;
    const { schedule, ctx } = song;
    const t = ctx.currentTime;

    while (song.cueIndex < schedule.cues.length && schedule.cues[song.cueIndex].t <= t) {
      const cue = schedule.cues[song.cueIndex];
      song.cueIndex += 1;
      emit({ type: 'dance', songId: schedule.songId, cue: cue.cue, bar: cue.bar });
    }

    const line = activeLineAt(schedule, t);
    const word = activeWordAt(schedule, t);
    const wordKey = word ? `${word.line}:${word.wordIndex}` : '';
    if ((line?.line ?? -1) !== song.lineIndex || wordKey !== song.wordKey) {
      song.lineIndex = line?.line ?? -1;
      song.wordKey = wordKey;
      renderKaraoke(line, word);
    }

    // Lip-sync: flap while a note sounds, close on rests and count-in.
    const event = schedule.events.find((e) => !e.rest && t >= e.t && t < e.t + e.dur);
    const level = event ? 0.35 + 0.55 * Math.abs(Math.sin((t - event.t) * 16)) : 0;
    try { getView()?.setMouth(clamp(level, 0, 1)); } catch { /* no view */ }

    if (t >= schedule.endTime + 0.05) finishSong();
  }

  function teardownSong() {
    if (!song) return null;
    const done = song;
    song = null;
    clearIntervalFn(done.timer);
    for (const osc of done.oscillators) {
      try { osc.stop(); } catch { /* already stopped */ }
      try { osc.disconnect?.(); } catch { /* ditto */ }
    }
    for (const node of done.chain) {
      try { node.disconnect?.(); } catch { /* ditto */ }
    }
    try { getView()?.setMouth(0); } catch { /* no view */ }
    renderSongs();
    return done.schedule;
  }

  function finishSong() {
    const doneQuiet = Boolean(song?.quiet);
    const schedule = teardownSong();
    if (!schedule) return;
    renderKaraoke(null, null);
    emit({ type: 'song-end', songId: schedule.songId });
    if (doneQuiet) { setStatus('🌙 Sleep tight…'); if (bedtime) setBedtimeStatus('🌙 Sleep tight…'); return; }
    setStatus('🎉 Lovely singing!');
    sound('cheer');
    say('Lovely singing! I loved that song!');
    record('sing'); // fun + play quest + dance prompt card
  }

  function stopSong(reason = 'stop') {
    const schedule = teardownSong();
    if (!schedule) return false;
    if (bedtime && reason !== 'bedtime-exit') setBedtimeStatus('🌙 Quiet now. Breathe slowly…');
    renderKaraoke(null, null);
    emit({ type: 'song-stop', songId: schedule.songId, reason });
    return true;
  }


  // ---------- Photo booth / greeting-card studio ----------
  // Drawn entirely on-device. Download saves a PNG locally; sharing is
  // NEVER done here — the blob goes to options.requestShare (or a
  // 'share-request' event) and app.js puts it behind the parental gate.
  function saveSelection() { storage.setItem(STUDIO_KEY, JSON.stringify(selection)); }

  function refreshSnapshot() {
    snapshotImage = null;
    let source = null;
    try { source = typeof options.snapshot === 'function' ? options.snapshot() : options.snapshot; }
    catch (error) {
      console.error('[talking-pets] photo snapshot failed', error);
      source = null;
    }
    if (typeof source === 'string' && source) {
      const img = doc.createElement('img');
      img.addEventListener?.('load', () => { snapshotImage = img; drawStudio(); });
      img.addEventListener?.('error', () => {
        // Never silently keep the emoji portrait: say the photo failed.
        console.error('[talking-pets] photo snapshot image failed to load');
        snapshotImage = null;
        setStatus('📸 The photo could not be taken on this device.');
        drawStudio();
      });
      img.src = source;
      if (img.complete && img.naturalWidth) snapshotImage = img;
    } else if (source && typeof source === 'object') {
      // A live element (the hero <img> with shipped data-URL artwork):
      // use it once it has pixels, and redraw when the full-size art
      // swaps in over the thumbnail it started as.
      if (source.complete !== false && source.naturalWidth) snapshotImage = source;
      if (typeof source.addEventListener === 'function' && !snapshotHooked.has(source)) {
        snapshotHooked.add(source);
        source.addEventListener('load', () => {
          if (source.isConnected === false) return; // pet changed since
          snapshotImage = source;
          if (studioOpen) drawStudio();
        });
      }
    }
    drawStudio();
  }

  // The snapshot padded to the photo window's aspect (see
  // padSnapshotForCard), cached until the snapshot or its pixels
  // change — the hero <img> swaps thumbnail -> full art in place.
  function cardImage() {
    if (!snapshotImage) return null;
    const iw = snapshotImage.naturalWidth || snapshotImage.width || 0;
    const ih = snapshotImage.naturalHeight || snapshotImage.height || 0;
    const src = snapshotImage.src ?? null;
    if (paddedSnapshot?.image === snapshotImage && paddedSnapshot.iw === iw
      && paddedSnapshot.ih === ih && paddedSnapshot.src === src) {
      return paddedSnapshot.padded;
    }
    const padded = padSnapshotForCard(snapshotImage, () => doc.createElement('canvas'));
    paddedSnapshot = { image: snapshotImage, iw, ih, src, padded };
    return padded;
  }

  function drawStudio() {
    const canvas = els.studioCanvas;
    const ctx = canvas?.getContext?.('2d');
    if (!ctx) return false;
    drawCard(ctx, {
      width: CARD_WIDTH, height: CARD_HEIGHT, selection,
      petName: pet?.name, petEmoji: pet?.emoji, image: cardImage(),
    });
    return true;
  }

  function renderStudio() {
    if (!els.studioPanel) return;
    els.studioPanel.hidden = !studioOpen;
    els.studioToggle.setAttribute('aria-expanded', String(studioOpen));
    const mark = (chips, key, isOn) => chips.forEach((chip) => {
      const on = isOn(chip.dataset[key]);
      chip.classList.toggle('is-selected', on);
      chip.setAttribute('aria-pressed', String(on));
    });
    mark(els.frameChips, 'frame', (id) => id === selection.frame);
    mark(els.backgroundChips, 'background', (id) => id === selection.background);
    mark(els.textChips, 'text', (id) => id === selection.text);
    mark(els.stickerChips, 'sticker', (id) => selection.stickers.includes(id));
    if (studioOpen) drawStudio();
  }

  function setSelection(next) {
    selection = sanitiseSelection(next);
    saveSelection();
    renderStudio();
    return selection;
  }

  function cardBlob(done) {
    drawStudio();
    const canvas = els.studioCanvas;
    if (canvas?.toBlob) canvas.toBlob((blob) => done(blob ?? null), 'image/png');
    else done(null);
  }

  function downloadCard() {
    if (!allowCardSaveShare) {
      setStatus('📸 Saving pictures is not available in this app yet.');
      return false;
    }
    const filename = cardFilename(pet?.name);
    cardBlob((blob) => {
      const url = blob && globalThis.URL?.createObjectURL ? URL.createObjectURL(blob)
        : els.studioCanvas?.toDataURL?.('image/png');
      if (!url) { setStatus('📸 The picture could not be made on this device.'); return; }
      const link = doc.createElement('a');
      link.href = url;
      link.download = filename;
      doc.body?.append?.(link);
      link.click?.();
      link.remove?.();
      if (blob && url.startsWith?.('blob:')) setTimeout(() => URL.revokeObjectURL(url), 4000);
      // A download click cannot confirm the file landed; do not claim
      // "saved" for a save we cannot see complete.
      setStatus('📸 Saving your picture…');
      sound('twinkle');
      emit({ type: 'card-download', filename });
    });
    return filename;
  }

  function shareCard() {
    if (!allowCardSaveShare) {
      setStatus('📸 Sharing pictures is not available in this app yet.');
      return false;
    }
    const filename = cardFilename(pet?.name);
    cardBlob((blob) => {
      if (!blob) { setStatus('📸 The picture could not be made on this device.'); return; }
      setStatus('🔒 Ask a grown-up to share your card!');
      // Hand-off only: the caller must pass the parental gate before
      // any share sheet opens. No upload happens in this module.
      if (typeof options.requestShare === 'function') options.requestShare(blob, filename);
      else emit({ type: 'share-request', blob, filename });
    });
    return filename;
  }

  // ---------- Bedtime mode ----------
  // Feedback inside the overlay itself: the sheet status line is hidden
  // behind it, so lullaby start/stop/failure must speak here.
  function setBedtimeStatus(text) {
    if (els.bedtimeStatus) els.bedtimeStatus.textContent = text;
  }

  function renderBedtime() {
    if (!els.bedtime) return;
    els.bedtime.hidden = !bedtime;
    if (!bedtime) return;
    els.bedtime.classList.toggle('is-sleepy', bedtime.finished);
    els.bedtimeTitle.textContent = bedtime.finished
      ? `🌙 Sleep tight, ${pet?.name ?? 'friend'}…`
      : `🌙 Bedtime with ${pet?.name ?? 'your pet'}`;
    for (const chip of els.bedtimeChips) {
      const on = Number(chip.dataset.minutes) === bedtime.minutes;
      chip.classList.toggle('is-selected', on);
      chip.setAttribute('aria-pressed', String(on));
    }
    const state = bedtimeState(bedtime.startedAt, bedtime.minutes, nowMs());
    els.bedtimeTimer.textContent = bedtime.finished
      ? '💤 Time for sleep.'
      : bedtime.minutes ? `⏳ ${formatCountdown(state.remainingSec)}` : '';
    const breath = breathingAt(nowMs() - bedtime.startedAt);
    els.bedtimeBreath.textContent = bedtime.finished ? '💤' : breath.label;
    if (els.bedtimeMoon.style) {
      els.bedtimeMoon.style.transform = a11y.reducedMotion || bedtime.finished
        ? '' : `scale(${breath.scale.toFixed(3)})`;
    }
  }

  function tickBedtime() {
    if (!bedtime) return;
    if (!bedtime.finished && bedtimeState(bedtime.startedAt, bedtime.minutes, nowMs()).done) {
      bedtime.finished = true;
      stopSong('bedtime-timer');
      emit({ type: 'bedtime-timer-done', minutes: bedtime.minutes });
    }
    renderBedtime();
  }

  function openBedtime(minutes = 0) {
    if (bedtime) return true;
    bedtime = { startedAt: nowMs(), minutes: sanitiseBedtimeMinutes(minutes), finished: false, timer: null };
    closePanels();
    bedtime.timer = setIntervalFn(tickBedtime, 250);
    if (root) root.dataset.bedtime = 'true';
    setBedtimeStatus('');
    renderBedtime();
    // Dialog focus: move into the overlay (Wake up gently is the safe
    // landing spot), return to the Bedtime button on close.
    try { els.bedtimeExit?.focus?.(); } catch { /* fake DOM */ }
    // Announce first, greet second: the caller hushes current speech
    // and shuts the mic on 'bedtime-start', which used to cut this
    // greeting off in the same tick it started.
    emit({ type: 'bedtime-start', minutes: bedtime.minutes });
    say(`Time to wind down. Breathe slowly with ${pet?.name ?? 'me'}.`);
    // The lullaby auto-starts on open (verified in the 03:xx QA retest;
    // its absence later was a regression), shortly after the greeting
    // so speech and singing do not overlap. It is scheduled only after
    // 'bedtime-start', so the caller has already shut the mic and put
    // the pet to sleep; 'song-start'/'song-end'/'song-stop' during
    // bedtime keep the mic shut (app.js inBedtime guard). Wake up
    // gently or tapping Lullaby first cancels the pending start;
    // backgrounding skips it. With no AudioContext yet, sing() emits
    // the quiet needsAudio event and the caller starts audio, then
    // sings — still bedtime, still mic-shut.
    const session = bedtime;
    session.lullabyTimer = setTimeoutFn(() => {
      session.lullabyTimer = null;
      if (bedtime !== session || song || doc?.hidden) return;
      sing(LULLABY_SONG_ID, { quiet: true });
    }, 1200);
    return true;
  }

  function closeBedtime(reason = 'exit') {
    if (!bedtime) return false;
    clearIntervalFn(bedtime.timer);
    if (bedtime.lullabyTimer) clearTimeoutFn(bedtime.lullabyTimer);
    bedtime = null;
    stopSong('bedtime-exit');
    if (root) delete root.dataset.bedtime;
    renderBedtime();
    setStatus('☀️ Hello again!');
    try { els.bedtimeToggle?.focus?.(); } catch { /* fake DOM */ }
    emit({ type: 'bedtime-end', reason });
    return true;
  }

  // ---------- Accessibility ----------
  function setAccessibility(next) {
    a11y = normaliseA11y(next);
    storage.setItem(A11Y_STORAGE_KEY, serializeA11y(a11y));
    if (root) {
      for (const cls of ['a11y-big-buttons', 'a11y-high-contrast', 'a11y-reduced-motion', 'a11y-captions']) {
        root.classList.toggle(cls, a11yClasses(a11y).includes(cls));
      }
    }
    if (!a11y.captions) hideCaption();
    renderBedtime();
    return a11y;
  }

  // ---------- My day / Board games / Playtime games panels ----------
  // The sub-UIs (routine-ui.js, board-ui.js, playtime-ui.js) are mounted
  // by the caller into these mount points via the on*Mount options,
  // called on every open so the caller can dispose on '<panel>-close'
  // (stopping board/playtime timers) and remount fresh next time.
  // Only one big panel is open at a time.
  const PANELS = {
    routine: { panel: 'routinePanel', toggle: 'routineToggle', mount: 'routineMount', option: 'onRoutineMount' },
    board: { panel: 'boardPanel', toggle: 'boardToggle', mount: 'boardMount', option: 'onBoardMount' },
    playtime: { panel: 'playtimePanel', toggle: 'playtimeToggle', mount: 'playtimeMount', option: 'onPlaytimeMount' },
  };
  function setPanel(name, opening) {
    const spec = PANELS[name];
    if (!spec || !els[spec.panel]) return null;
    els[spec.panel].hidden = !opening;
    els[spec.toggle]?.setAttribute('aria-expanded', String(opening));
    if (opening) {
      panelOpen = name;
      emit({ type: `${name}-open` });
      try { options[spec.option]?.(els[spec.mount]); } catch { /* coordinator's panel */ }
    } else {
      if (panelOpen === name) panelOpen = null;
      emit({ type: `${name}-close` });
    }
    return els[spec.mount];
  }
  function togglePanel(name) {
    if (!PANELS[name] || !els[PANELS[name].panel]) return null;
    const opening = els[PANELS[name].panel].hidden;
    for (const other of Object.keys(PANELS)) {
      if (other !== name && els[PANELS[other].panel] && !els[PANELS[other].panel].hidden) setPanel(other, false);
    }
    return setPanel(name, opening);
  }
  // The photo booth is a panel too: opening it shuts the mic and
  // clears a listening pose (caller hears 'studio-open'), closing it
  // reopens the mic ('studio-close'). Closing the More fun sheet, an
  // action/game/sleep, backgrounding or bedtime all close it along
  // with the big panels — a hidden-but-open panel left the pet deaf.
  function setStudioOpen(open) {
    if (studioOpen === open) return studioOpen;
    studioOpen = open;
    renderStudio();
    if (open) {
      refreshSnapshot();
      // Bring the card into view: the panel sits below songs/quests in
      // the sheet, so opening it left only a sliver of the photo
      // visible and the child had to hunt by scrolling (QA P2, like
      // board/playtime which already scroll). The sheet's
      // scroll-padding-top (styles.css) lands it below the sticky
      // Close header, not underneath it.
      try { els.studioPanel?.scrollIntoView?.({ block: 'start', behavior: 'auto' }); } catch { /* fake DOM */ }
      emit({ type: 'studio-open' });
    } else {
      emit({ type: 'studio-close' });
    }
    return studioOpen;
  }
  function closePanels() {
    for (const name of Object.keys(PANELS)) {
      if (els[PANELS[name].panel] && !els[PANELS[name].panel].hidden) setPanel(name, false);
    }
    panelOpen = null;
    setStudioOpen(false);
  }
  const openRoutine = () => togglePanel('routine');
  const openBoard = () => togglePanel('board');
  const openPlaytime = () => togglePanel('playtime');

  // ---------- Greeting ----------
  function greet() {
    const greeting = greetOnLoad(storage, nowMs());
    needs = greeting.state;
    saveNeeds();
    greeted = true;
    if (els.greeting) els.greeting.textContent = greeting.text;
    say(greeting.text);
    emit({ type: 'greeting', kind: greeting.kind, text: greeting.text, mood: greeting.mood });
    renderAll();
    return greeting;
  }

  // ---------- Mount / dispose ----------
  function build() {
    root = el('section', 'features-ui');
    root.setAttribute('aria-label', 'Presents, quests, voices and songs');

    const head = el('div', 'features-head');
    els.mood = el('span', 'features-mood');
    els.stars = el('span', 'features-stars');
    head.append(els.mood, els.stars);
    els.moodLine = el('p', 'features-mood-line');
    els.greeting = el('p', 'features-greeting');
    els.greeting.setAttribute('aria-live', 'polite');
    els.needs = el('ul', 'features-needs');
    els.needs.setAttribute('aria-label', 'How your pet is feeling');

    const row = el('div', 'features-row');
    els.present = button('features-present', '');
    listen(els.present, 'click', () => claimPresent());
    els.stickersToggle = button('features-stickers-toggle', '');
    listen(els.stickersToggle, 'click', () => {
      stickersOpen = !stickersOpen;
      sound('pop');
      renderStickers();
    });
    row.append(els.present, els.stickersToggle);
    els.stickers = el('ul', 'features-stickers');
    els.stickers.setAttribute('aria-label', 'Sticker album');

    els.prompts = el('div', 'features-prompts');
    els.prompts.setAttribute('aria-label', "Today's picture cards");
    // One delegated handler: cards are rebuilt on every render.
    listen(els.prompts, 'click', (event) => {
      let node = event?.target;
      while (node && !node._prompt) node = node.parentNode ?? node.parent;
      if (node?._prompt) tapPrompt(node._prompt);
    });
    els.quests = el('ul', 'features-quests');
    els.quests.setAttribute('aria-label', "Today's quests");

    const fx = el('div', 'features-fx');
    fx.setAttribute('aria-label', 'Silly voices');
    els.fxChips = ALL_EFFECTS.map((preset) => {
      const chip = button('features-fx-chip', `${preset.emoji} ${preset.label}`,
        `${preset.label} voice: ${preset.blurb}`);
      chip.dataset.effect = preset.id;
      listen(chip, 'click', () => { sound('pop'); selectEffect(preset.id); });
      return chip;
    });
    els.replay = button('features-replay', '', 'Say it again in the chosen voice');
    listen(els.replay, 'click', () => replayPhrase());
    fx.append(...els.fxChips, els.replay);

    const songs = el('div', 'features-songs');
    songs.setAttribute('aria-label', 'Sing a song');
    els.songChips = SONGS.map((songDef) => {
      const chip = button('features-song', `${songDef.emoji} ${songDef.title}`,
        `Sing ${songDef.title}`);
      chip.dataset.song = songDef.id;
      listen(chip, 'click', () => {
        if (song?.schedule.songId === songDef.id) stopSong('tap');
        else sing(songDef.id);
      });
      return chip;
    });
    els.stopSong = button('features-stop-song', '⏹ Stop', 'Stop the song');
    listen(els.stopSong, 'click', () => stopSong('tap'));
    songs.append(...els.songChips, els.stopSong);
    els.karaoke = el('p', 'features-karaoke');
    els.karaoke.setAttribute('aria-live', 'off'); // words change too fast to announce


    // Caption bar: the pet's words, for captions mode.
    els.caption = el('p', 'features-caption');
    els.caption.setAttribute('aria-live', 'polite');
    els.caption.hidden = true;

    // Photo booth + bedtime + routine entry points.
    const more = el('div', 'features-more');
    els.studioToggle = button('features-studio-toggle', '📸 Photo booth', 'Open the photo booth');
    listen(els.studioToggle, 'click', () => {
      sound('pop');
      setStudioOpen(!studioOpen);
    });
    els.bedtimeToggle = button('features-bedtime-toggle', '🌙 Bedtime', 'Start bedtime mode');
    listen(els.bedtimeToggle, 'click', () => { sound('pop'); openBedtime(); });
    els.routineToggle = button('features-routine-toggle', '🗓️ My day', 'Open my day');
    els.routineToggle.setAttribute('aria-expanded', 'false');
    listen(els.routineToggle, 'click', () => { sound('pop'); openRoutine(); });
    els.boardToggle = button('features-board-toggle', '🎲 Board games', 'Open board games');
    els.boardToggle.setAttribute('aria-expanded', 'false');
    listen(els.boardToggle, 'click', () => { sound('pop'); openBoard(); });
    els.playtimeToggle = button('features-playtime-toggle', '🎮 Playtime games', 'Open playtime games');
    els.playtimeToggle.setAttribute('aria-expanded', 'false');
    listen(els.playtimeToggle, 'click', () => { sound('pop'); openPlaytime(); });
    more.append(els.studioToggle, els.bedtimeToggle, els.routineToggle, els.boardToggle, els.playtimeToggle);

    // Sub-UI mount points: routine-ui / board-ui / playtime-ui mount here.
    const panel = (panelClass, mountClass, note) => {
      const wrap = el('div', panelClass);
      wrap.hidden = true;
      const mountPoint = el('div', mountClass);
      mountPoint.append(el('p', 'features-routine-note', note));
      wrap.append(mountPoint);
      return [wrap, mountPoint];
    };
    [els.routinePanel, els.routineMount] = panel('features-routine', 'features-routine-mount', '🌅 Your day, one step at a time.');
    [els.boardPanel, els.boardMount] = panel('features-board', 'features-board-mount', '🎲 Board games for one, two, or you and your pet.');
    [els.playtimePanel, els.playtimeMount] = panel('features-playtime', 'features-playtime-mount', '🎮 Playtime games, just for fun.');

    // Studio panel: frame / background / stickers / words, live preview.
    els.studioPanel = el('div', 'features-studio');
    els.studioPanel.hidden = true;
    els.studioCanvas = doc.createElement('canvas');
    els.studioCanvas.className = 'features-studio-canvas';
    els.studioCanvas.width = CARD_WIDTH;
    els.studioCanvas.height = CARD_HEIGHT;
    els.studioCanvas.setAttribute('role', 'img');
    els.studioCanvas.setAttribute('aria-label', 'Your greeting card preview');
    const chipRow = (className, items, key, onPick) => {
      const rowEl = el('div', className);
      const chips = items.map((item) => {
        const chip = button('features-studio-chip', `${item.emoji ?? ''} ${item.label}`.trim(), item.label);
        chip.dataset[key] = item.id;
        listen(chip, 'click', () => { sound('pop'); onPick(item.id); });
        return chip;
      });
      rowEl.append(...chips);
      return { rowEl, chips };
    };
    const frames = chipRow('features-studio-row', FRAMES, 'frame', (id) => setSelection({ ...selection, frame: id }));
    const backgrounds = chipRow('features-studio-row', BACKGROUNDS, 'background', (id) => setSelection({ ...selection, background: id }));
    const stickers = chipRow('features-studio-row', STICKERS, 'sticker', (id) => setSelection(toggleSticker(selection, id)));
    const texts = chipRow('features-studio-row', CARD_TEXTS.map((t) => ({ ...t, emoji: '💌' })), 'text', (id) => setSelection({ ...selection, text: id }));
    els.frameChips = frames.chips;
    els.backgroundChips = backgrounds.chips;
    els.stickerChips = stickers.chips;
    els.textChips = texts.chips;
    const studioActions = el('div', 'features-studio-actions');
    els.studioRetake = button('features-studio-retake', '📷 New photo', 'Take a new photo of your pet');
    listen(els.studioRetake, 'click', () => { sound('pop'); refreshSnapshot(); });
    els.studioDownload = button('features-studio-download', '⬇️ Save picture', 'Save the card as a picture');
    listen(els.studioDownload, 'click', () => downloadCard());
    els.studioShare = button('features-studio-share', '🔒 Share…', 'Share the card (grown-ups only)');
    listen(els.studioShare, 'click', () => shareCard());
    els.studioNote = el('p', 'features-studio-note',
      '📸 Saving and sharing pictures is not available in this app yet.');
    els.studioNote.hidden = allowCardSaveShare;
    els.studioDownload.hidden = !allowCardSaveShare;
    els.studioShare.hidden = !allowCardSaveShare;
    studioActions.append(els.studioRetake, els.studioDownload, els.studioShare, els.studioNote);
    els.studioPanel.append(
      els.studioCanvas,
      heading('Frame'), frames.rowEl,
      heading('Background'), backgrounds.rowEl,
      heading('Stickers'), stickers.rowEl,
      heading('Words'), texts.rowEl,
      studioActions,
    );

    // Bedtime overlay: warm dim, breathing moon, lullaby, sleep timer.
    els.bedtime = el('div', 'features-bedtime');
    els.bedtime.hidden = true;
    els.bedtime.setAttribute('role', 'dialog');
    els.bedtime.setAttribute('aria-modal', 'true');
    els.bedtime.setAttribute('aria-label', 'Bedtime mode');
    els.bedtimeTitle = el('h3', 'features-bedtime-title');
    els.bedtimeMoon = el('div', 'features-bedtime-moon', '🌙');
    els.bedtimeMoon.setAttribute('aria-hidden', 'true');
    els.bedtimeBreath = el('p', 'features-bedtime-breath');
    els.bedtimeBreath.setAttribute('aria-live', 'off');
    els.bedtimeTimer = el('p', 'features-bedtime-timer');
    els.bedtimeStatus = el('p', 'features-bedtime-status');
    els.bedtimeStatus.setAttribute('aria-live', 'polite');
    const bedtimeTimers = el('div', 'features-bedtime-timers');
    bedtimeTimers.setAttribute('aria-label', 'Sleep timer');
    els.bedtimeChips = BEDTIME_TIMERS.map((timer) => {
      const chip = button('features-bedtime-chip', timer.label, `Sleep timer: ${timer.label}`);
      chip.dataset.minutes = String(timer.minutes);
      listen(chip, 'click', () => {
        if (!bedtime) return;
        bedtime.minutes = timer.minutes;
        bedtime.startedAt = nowMs();
        bedtime.finished = false;
        renderBedtime();
      });
      return chip;
    });
    bedtimeTimers.append(...els.bedtimeChips);
    const bedtimeActions = el('div', 'features-bedtime-actions');
    els.bedtimeLullaby = button('features-bedtime-lullaby', '🎵 Lullaby', 'Sing a quiet lullaby');
    els.bedtimeLullaby.setAttribute('aria-pressed', 'false');
    listen(els.bedtimeLullaby, 'click', () => {
      // A manual tap wins over the pending auto-start.
      if (bedtime?.lullabyTimer) { clearTimeoutFn(bedtime.lullabyTimer); bedtime.lullabyTimer = null; }
      if (song?.schedule.songId === LULLABY_SONG_ID) stopSong('lullaby-tap');
      else sing(LULLABY_SONG_ID, { quiet: true });
    });
    els.bedtimeExit = button('features-bedtime-exit', '☀️ Wake up gently', 'Leave bedtime mode');
    listen(els.bedtimeExit, 'click', () => closeBedtime('exit'));
    bedtimeActions.append(els.bedtimeLullaby, els.bedtimeExit);
    els.bedtime.append(
      els.bedtimeTitle, els.bedtimeMoon, els.bedtimeBreath, els.bedtimeTimer,
      els.bedtimeStatus, bedtimeTimers, bedtimeActions,
    );

    els.status = el('p', 'features-status');
    els.status.setAttribute('aria-live', 'polite');

    root.append(
      head, els.moodLine, els.greeting, els.needs,
      row, els.stickers,
      heading("Today's cards"), els.prompts,
      heading("Today's quests"), els.quests,
      heading('Silly voices'), fx,
      heading('Sing a song'), els.karaoke, songs,
      els.caption, more, els.routinePanel, els.boardPanel, els.playtimePanel, els.studioPanel, els.bedtime,
      els.status,
    );
    renderKaraoke(null, null);
    setAccessibility(a11y);
    // Closing the More fun sheet closes every panel inside it (see
    // features-sheet.js): otherwise the panel stays open behind the
    // closed sheet with the mic shut and the pet deaf.
    if (!sheetListener && typeof doc.addEventListener === 'function') {
      sheetListener = (event) => {
        if (event?.detail?.open === false) closePanels();
      };
      doc.addEventListener('talking-pets:features-sheet', sheetListener);
    }
    return root;
  }

  function mount(container) {
    if (!doc || !container) return null;
    if (!root) build();
    container.append(root);
    renderAll();
    if (!greeted && options.greet !== false) greet();
    return root;
  }

  function dispose() {
    if (sheetListener) {
      try { doc.removeEventListener?.('talking-pets:features-sheet', sheetListener); }
      catch { /* fake DOM */ }
      sheetListener = null;
    }
    forgetLastPhrase();
    hideCaption();
    closePanels();
    if (bedtime) {
      clearIntervalFn(bedtime.timer);
      if (bedtime.lullabyTimer) clearTimeoutFn(bedtime.lullabyTimer);
      bedtime = null;
    }
    stopSong('dispose');
    stopReplay();
    for (const [node, type, fn] of listeners) {
      try { node.removeEventListener?.(type, fn); } catch { /* fake DOM */ }
    }
    listeners = [];
    try { root?.remove?.(); } catch { /* already gone */ }
    root = null;
    els = {};
  }

  return {
    mount,
    dispose,
    setPet(nextPet) {
      const changed = pet !== (nextPet ?? null)
        && (pet?.id == null || nextPet?.id == null || pet.id !== nextPet.id);
      pet = nextPet ?? null;
      if (changed) forgetLastPhrase(); // a new pet does not keep the phrase
      snapshotImage = null;
      if (studioOpen) refreshSnapshot();
      if (song) stopSong('pet-change');
      renderAll();
      return pet;
    },
    record,
    setLastPhrase,
    sing,
    stopSong,
    stopAll() { stopSong('stop'); stopReplay(); },
    clearLastPhrase() { forgetLastPhrase(); },
    claimPresent,
    selectEffect,
    replay: replayPhrase,
    greet,
    refresh: renderAll,
    showCaption,
    setAccessibility,
    getAccessibility: () => ({ ...a11y }),
    openStudio() { setStudioOpen(true); return selection; },
    closeStudio() { return setStudioOpen(false); },
    setCardSelection: setSelection,
    downloadCard,
    shareCard,
    openBedtime,
    closeBedtime,
    openRoutine,
    openBoard,
    openPlaytime,
    closePanels,
    awardStars,
    applyNeedsEffects,
    get routineMount() { return els.routineMount ?? null; },
    get boardMount() { return els.boardMount ?? null; },
    get playtimeMount() { return els.playtimeMount ?? null; },
    getState() {
      expireLastPhraseIfDue();
      const album = stickerAlbum(profile);
      return {
        petId: pet?.id ?? null,
        effectId,
        stars: profile.stars,
        presentClaimed: presentClaimed(profile, today()),
        prompts: promptStatus(profile, today()),
        quests: questStatus(profile, today()),
        stickersOwned: album.filter((s) => s.owned).length,
        stickersTotal: album.length,
        needs: hudNeeds(needs, nowMs()),
        mood: moodInfo(applyDecay(needs, nowMs())).mood,
        singing: song?.schedule.songId ?? null,
        hasLastPhrase: Boolean(lastPhrase),
        accessibility: { ...a11y },
        bedtime: Boolean(bedtime),
        panelOpen,
        studioOpen,
        hasSnapshot: Boolean(snapshotImage),
        cardSelection: { ...selection, stickers: [...selection.stickers] },
      };
    },
    get root() { return root; },
  };
}

export default createFeaturesUI;
