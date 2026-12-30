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
//     timers,            // optional { setInterval, clearInterval }
//     greet,             // optional; false = no return greeting on mount
//     replayOnSelect,    // optional; false = picking a voice doesn't replay
//   });
//   ui.mount(container);            // build + attach; greets once
//   ui.setPet(pet);                 // new pet (stops any song: voice changes)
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
//                                   // setLastPhrase(null) forgets it.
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
  completePrompt, promptStatus, questStatus, recordQuestEvent,
} from './progress.js';
import {
  greetOnLoad, writeNeeds, readNeeds, restoreNeeds, applyDecay,
  hudNeeds, moodInfo,
} from './needs.js';
import { SONGS, sanitiseSongSelection, scheduleSong, activeWordAt, activeLineAt } from './songs.js';
import { playSamples } from './voice.js';

const EFFECT_KEY = 'talking-pets:voice-effect';
const ALL_EFFECTS = [NO_VOICE_EFFECT, ...VOICE_EFFECTS];

// App action -> what it feeds. Anything unmapped is a gentle no-op.
const QUEST_FOR = {
  feed: 'feed', milk: 'feed', pie: 'feed',
  bath: 'bath', dress: 'dress',
  talk: 'talk', heard: 'talk', chat: 'talk', voice: 'talk',
  play: 'play', game: 'play', ball: 'play', dance: 'play', sing: 'play',
  song: 'play', trampoline: 'play', boxing: 'play', swing: 'play',
  catch: 'play', pop: 'play', penalty: 'play', piano: 'play', hide: 'play',
  simon: 'play', match: 'play',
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

export function createFeaturesUI(options = {}) {
  const doc = options.document ?? globalThis.document;
  const sayLine = typeof options.sayLine === 'function' ? options.sayLine : () => {};
  const onAction = typeof options.onAction === 'function' ? options.onAction : () => {};
  const nowMs = typeof options.now === 'function' ? options.now : () => Date.now();
  const setIntervalFn = options.timers?.setInterval ?? globalThis.setInterval;
  const clearIntervalFn = options.timers?.clearInterval ?? globalThis.clearInterval;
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
  let lastPhrase = null; // { samples, sampleRate, playFn }
  let replayHandle = null;
  let root = null;
  let els = {};
  let listeners = [];
  let greeted = false;
  let stickersOpen = false;
  let presentReward = null; // reward claimed this visit, for the button label
  let song = null; // live sing-along state, see sing()

  const today = () => new Date(nowMs());
  const emit = (event) => { try { onAction(event); } catch { /* caller's problem */ } };
  const say = (text) => { if (text) try { sayLine(text); } catch { /* speech is a flourish */ } };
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
    for (const chip of els.fxChips) {
      const selected = chip.dataset.effect === effectId;
      chip.classList.toggle('is-selected', selected);
      chip.setAttribute('aria-pressed', String(selected));
    }
    els.replay.disabled = !lastPhrase;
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

  // ---------- Voice FX + replay ----------
  function selectEffect(id, { replay = options.replayOnSelect !== false } = {}) {
    effectId = id === 'none' || isVoiceEffectId(id) ? id : 'none';
    storage.setItem(EFFECT_KEY, effectId);
    const preset = getVoiceEffect(effectId);
    setStatus(`${preset.emoji} ${preset.label} voice — ${preset.blurb.toLowerCase()}`);
    emit({ type: 'voice-effect', effectId });
    renderFx();
    if (replay && lastPhrase) replayPhrase();
    return effectId;
  }

  function setLastPhrase(samples, playFn) {
    if (!samples && typeof playFn !== 'function') {
      lastPhrase = null;
    } else if (samples && typeof samples === 'object' && !ArrayBuffer.isView(samples)
      && !Array.isArray(samples) && 'samples' in samples) {
      lastPhrase = { samples: samples.samples, sampleRate: samples.sampleRate, playFn, at: Date.now() };
    } else {
      lastPhrase = { samples: samples ?? null, sampleRate: undefined, playFn, at: Date.now() };
    }
    renderFx();
    return Boolean(lastPhrase);
  }

  function replayPhrase() {
    if (lastPhrase && Date.now() - (lastPhrase.at || 0) > 120000) lastPhrase = null; // forgotten after 2 minutes
    if (!lastPhrase) {
      setStatus('🎤 Talk to your pet first, then say it again in a silly voice!');
      return false;
    }
    stopReplay();
    const preset = getVoiceEffect(effectId);
    const onLevel = (level) => { try { getView()?.setMouth(clamp(level, 0, 1)); } catch { /* no view */ } };
    const onDone = () => { onLevel(0); replayHandle = null; emit({ type: 'replay-end', effectId }); };
    try {
      if (typeof lastPhrase.playFn === 'function') {
        replayHandle = lastPhrase.playFn(effectId, preset, { onLevel, onDone }) ?? null;
        if (replayHandle === false) { replayHandle = null; return false; }
      } else {
        const ctx = getCtx();
        if (!ctx || !lastPhrase.samples?.length) {
          emit({ type: 'replay', effectId, needsAudio: true });
          return false;
        }
        replayHandle = playSamples(ctx, lastPhrase.samples, pet?.pitch ?? 1, {
          effect: effectId,
          output: getOutput(ctx),
          sampleRate: lastPhrase.sampleRate ?? ctx.sampleRate,
          remember: false, // the caller owns the retained phrase
          onLevel,
          onDone,
        });
      }
    } catch {
      replayHandle = null;
      return false;
    }
    emit({ type: 'replay', effectId });
    return true;
  }

  function stopReplay() {
    try { replayHandle?.stop?.(); } catch { /* already stopped */ }
    replayHandle = null;
  }

  // ---------- Sing-along ----------
  function sing(songId) {
    const id = sanitiseSongSelection(songId);
    const ctx = getCtx();
    if (!ctx) {
      setStatus('🎵 Tap your pet first so the music can start!');
      emit({ type: 'song', songId: id, needsAudio: true });
      return false;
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
      timer: setIntervalFn(tickSong, 50),
    };
    setStatus(`🎵 ${schedule.title} — sing along!`);
    renderKaraoke(null, null);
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
    els.karaoke.replaceChildren(...line.words.map((word, i) => {
      const span = el('span',
        `features-lyric-word${activeWord && activeWord.line === line.line && activeWord.wordIndex === i ? ' is-active' : ''}`,
        word);
      span.dataset.wordIndex = String(i);
      return span;
    }));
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
    const schedule = teardownSong();
    if (!schedule) return;
    renderKaraoke(null, null);
    setStatus('🎉 Lovely singing!');
    sound('cheer');
    say('Lovely singing! I loved that song!');
    emit({ type: 'song-end', songId: schedule.songId });
    record('sing'); // fun + play quest + dance prompt card
  }

  function stopSong(reason = 'stop') {
    const schedule = teardownSong();
    if (!schedule) return false;
    renderKaraoke(null, null);
    emit({ type: 'song-stop', songId: schedule.songId, reason });
    return true;
  }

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

    els.status = el('p', 'features-status');
    els.status.setAttribute('aria-live', 'polite');

    root.append(
      head, els.moodLine, els.greeting, els.needs,
      row, els.stickers,
      heading("Today's cards"), els.prompts,
      heading("Today's quests"), els.quests,
      heading('Silly voices'), fx,
      heading('Sing a song'), songs, els.karaoke,
      els.status,
    );
    renderKaraoke(null, null);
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
      pet = nextPet ?? null;
      if (song) stopSong('pet-change');
      renderAll();
      return pet;
    },
    record,
    setLastPhrase,
    sing,
    stopSong,
    stopAll() { stopSong('stop'); stopReplay(); },
    clearLastPhrase() { lastPhrase = null; stopReplay(); renderFx(); },
    claimPresent,
    selectEffect,
    replay: replayPhrase,
    greet,
    refresh: renderAll,
    getState() {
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
      };
    },
    get root() { return root; },
  };
}

export default createFeaturesUI;
