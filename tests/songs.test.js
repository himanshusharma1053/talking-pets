// Sing-along songs: pure catalogue/schedule logic from songs.js. No
// browser APIs and no network; every rhyme is public domain (see the
// rights metadata asserted below) and the pet voice is synthesised from
// note events by the integrator, never from a recording.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SONGS,
  SONG_IDS,
  EXCLUDED_FOR_RIGHTS,
  SAFE_MIDI_RANGE,
  TEMPO_BPM_RANGE,
  isSongId,
  getSong,
  sanitiseSongSelection,
  midiToFreq,
  singingVoiceForPet,
  transposeForPet,
  songDurationSec,
  scheduleSong,
  activeWordAt,
  activeLineAt,
} from '../js/songs.js';
import { PETS } from '../js/pets.js';

const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// --- Catalogue and rights ---------------------------------------------------

test('songs: seven public-domain rhymes in picker order, all frozen', () => {
  assert.deepEqual(SONG_IDS, [
    'twinkle-twinkle',
    'baa-baa-black-sheep',
    'row-row-row-your-boat',
    'mary-had-a-little-lamb',
    'old-macdonald',
    'itsy-bitsy-spider',
    'head-shoulders-knees-and-toes',
  ]);
  assert.equal(new Set(SONG_IDS).size, SONGS.length);
  for (const song of SONGS) {
    assert.ok(song.title.length > 0, song.id);
    assert.ok(song.emoji.length > 0, song.id);
    assert.ok(song.blurb.length > 0, song.id);
    assert.ok(Object.isFrozen(song), song.id);
    assert.ok(Object.isFrozen(song.notes), song.id);
    assert.ok(Object.isFrozen(song.lines), song.id);
    assert.ok(song.tempoBpm >= TEMPO_BPM_RANGE[0] && song.tempoBpm <= TEMPO_BPM_RANGE[1], song.id);
    assert.ok(song.beatsPerBar >= 2 && song.beatsPerBar <= 6, song.id);
    assert.ok(song.danceCues.length > 0, song.id);
    // Toddler-length: long enough to join in, never a marathon.
    const seconds = songDurationSec(song);
    assert.ok(seconds >= 15 && seconds <= 45, `${song.id} lasts ${seconds}s`);
  }
});

test('songs: rights metadata shows traditional public-domain words and tunes', () => {
  for (const song of SONGS) {
    assert.equal(song.rights.status, 'public-domain', song.id);
    assert.ok(song.rights.lyrics.length > 10, song.id);
    assert.ok(song.rights.tune.length > 10, song.id);
    assert.ok(song.rights.basis.length > 10, song.id);
    // Every rhyme was in print well before 1930; anything newer needs a
    // rights check before it can join the catalogue.
    assert.ok(song.rights.firstPublished < 1930, `${song.id} first published ${song.rights.firstPublished}`);
  }
});

test('songs: Wheels on the Bus is excluded until its rights are cleared', () => {
  assert.equal(isSongId('wheels-on-the-bus'), false);
  assert.equal(getSong('wheels-on-the-bus'), null);
  assert.equal(scheduleSong('wheels-on-the-bus', 'cat', 0), null);
  const excluded = EXCLUDED_FOR_RIGHTS.find((entry) => entry.id === 'wheels-on-the-bus');
  assert.ok(excluded, 'exclusion is recorded, not silent');
  assert.match(excluded.reason, /Verna Hills/);
  // A stored selection naming it heals to a real song, never to the bus.
  assert.notEqual(sanitiseSongSelection('wheels-on-the-bus'), 'wheels-on-the-bus');
});

// --- Notes and lyrics -------------------------------------------------------

test('songs: every note is valid and syllables spell the lyric lines', () => {
  for (const song of SONGS) {
    let beats = 0;
    for (const note of song.notes) {
      assert.ok(note.beats > 0 && note.beats <= 4, `${song.id} beat length ${note.beats}`);
      beats += note.beats;
      if (note.rest) {
        assert.equal(note.midi, null, song.id);
        assert.equal(note.syllable, null, song.id);
        assert.equal(note.cue, 'breath', song.id);
      } else {
        assert.ok(Number.isInteger(note.midi), `${song.id} midi ${note.midi}`);
        assert.ok(note.midi >= 48 && note.midi <= 79, `${song.id} midi ${note.midi}`);
        assert.ok(note.syllable.length > 0 && !note.syllable.includes('-'), `${song.id} "${note.syllable}"`);
        assert.ok(note.line >= 0 && note.line < song.lines.length, song.id);
        assert.equal(song.lines[note.line].words[note.wordIndex], note.word, song.id);
      }
    }
    assert.ok(near(beats, song.durationBeats), `${song.id} durationBeats`);
    // The syllables of each line join up to exactly the displayed words
    // (hyphenated display words like moo-moo / E-I-E-I-O split apart).
    song.lines.forEach((line, index) => {
      const sung = song.notes.filter((note) => !note.rest && note.line === index);
      assert.ok(sung.length > 0, `${song.id} line ${index} is sung`);
      assert.deepEqual(
        sung.map((note) => note.syllableIndex),
        sung.map((_, i) => i),
        `${song.id} line ${index} syllable order`,
      );
      const wordsFromSyllables = [];
      for (const note of sung) {
        if (wordsFromSyllables[note.wordIndex] === undefined) wordsFromSyllables[note.wordIndex] = '';
        wordsFromSyllables[note.wordIndex] += note.syllable;
      }
      assert.deepEqual(wordsFromSyllables, line.words, `${song.id} line ${index}`);
      const displayWords = line.text.replace(/[^A-Za-z' -]/g, '').split(/[\s-]+/).filter(Boolean);
      assert.deepEqual(line.words.flatMap((word) => word.split('-')), displayWords, `${song.id} line ${index} text`);
    });
  }
});

test('songs: familiar opening contours are recognisable', () => {
  const opening = (id, count) => getSong(id).notes.filter((n) => !n.rest).slice(0, count).map((n) => n.midi);
  // Twinkle/Baa Baa: do do sol sol la la sol.
  assert.deepEqual(opening('twinkle-twinkle', 7), [60, 60, 67, 67, 69, 69, 67]);
  assert.deepEqual(opening('baa-baa-black-sheep', 4), [60, 60, 67, 67]);
  // Mary: mi re do re mi mi mi.
  assert.deepEqual(opening('mary-had-a-little-lamb', 7), [64, 62, 60, 62, 64, 64, 64]);
  // Old MacDonald ends its first line on sol, E-I-E-I-O resolves to do.
  const mac = getSong('old-macdonald').notes.filter((n) => !n.rest);
  assert.equal(mac[11].syllable, 'O');
  assert.equal(mac[11].midi, 60);
});

// --- Selection sanitising ---------------------------------------------------

test('songs: lookup and selection sanitising heal junk to a real song', () => {
  assert.equal(getSong('twinkle-twinkle').title, 'Twinkle Twinkle Little Star');
  assert.equal(getSong(getSong('row-row-row-your-boat')).id, 'row-row-row-your-boat');
  assert.equal(getSong('bogus'), null);
  assert.equal(getSong(null), null);
  assert.equal(getSong(undefined), null);
  assert.equal(isSongId('old-macdonald'), true);
  assert.equal(isSongId(42), false);

  assert.equal(sanitiseSongSelection('itsy-bitsy-spider'), 'itsy-bitsy-spider');
  assert.equal(sanitiseSongSelection({ songId: 'mary-had-a-little-lamb' }), 'mary-had-a-little-lamb');
  assert.equal(sanitiseSongSelection({ id: 'baa-baa-black-sheep' }), 'baa-baa-black-sheep');
  assert.equal(sanitiseSongSelection(['bogus', 'row-row-row-your-boat']), 'row-row-row-your-boat');
  assert.equal(sanitiseSongSelection('bogus', 'itsy-bitsy-spider'), 'itsy-bitsy-spider');
  assert.equal(sanitiseSongSelection(null), SONG_IDS[0]);
  assert.equal(sanitiseSongSelection(undefined, 'also-bogus'), SONG_IDS[0]);
  assert.equal(sanitiseSongSelection({ songId: 42 }), SONG_IDS[0]);
});

// --- Pet voices and transposition -------------------------------------------

test('songs: each pet gets a singing voice from its pets.js character', () => {
  for (const pet of PETS) {
    const voice = singingVoiceForPet(pet);
    assert.equal(voice.petId, pet.id);
    assert.equal(voice.wave, pet.voice.wave, pet.id);
    assert.equal(voice.petPitch, pet.pitch, pet.id);
    assert.ok(voice.vibrato.rateHz >= 4 && voice.vibrato.rateHz <= 6.5, pet.id);
    assert.ok(voice.vibrato.depthRatio > 0 && voice.vibrato.depthRatio <= 0.02, pet.id);
    assert.equal(voice.formant.type, 'bandpass', pet.id);
    assert.ok(voice.formant.frequency >= 400 && voice.formant.frequency <= 2000, pet.id);
    assert.ok(voice.formant.q > 0 && voice.formant.q <= 8, pet.id);
    assert.ok(voice.lowpassHz >= 800 && voice.lowpassHz <= 4000, pet.id);
    assert.ok(voice.gain > 0 && voice.gain <= 0.3, pet.id);
    assert.ok(near(voice.pitchMultiplier, 2 ** (voice.transposeSemitones / 12)), pet.id);
    // Id, bare { id } and the pet object all agree.
    assert.deepEqual(singingVoiceForPet(pet.id), voice, pet.id);
    assert.deepEqual(singingVoiceForPet({ id: pet.id }), voice, pet.id);
  }
  // Deep panda below the dog below the squeaky bunny.
  assert.ok(singingVoiceForPet('panda').transposeSemitones < singingVoiceForPet('dog').transposeSemitones);
  assert.ok(singingVoiceForPet('dog').transposeSemitones < singingVoiceForPet('bunny').transposeSemitones);
  assert.ok(singingVoiceForPet('panda').formant.frequency < singingVoiceForPet('bunny').formant.frequency);
});

test('songs: corrupt pet data is clamped, never trusted', () => {
  const wild = singingVoiceForPet({ id: 'x', pitch: 99, voice: { wave: 'kazoo', pitch: 1e9 } });
  assert.equal(wild.petPitch, 2);
  assert.equal(wild.wave, 'sine');
  assert.ok(wild.formant.frequency <= 1800);
  assert.ok(wild.lowpassHz <= 3600);
  const empty = singingVoiceForPet(null);
  assert.equal(empty.petId, PETS[0].id);
  assert.equal(singingVoiceForPet('no-such-pet').petId, PETS[0].id);
});

test('songs: transposition keeps every pet inside the safe singing range', () => {
  const [low, high] = SAFE_MIDI_RANGE;
  for (const song of SONGS) {
    for (const pet of PETS) {
      const schedule = scheduleSong(song, pet, 0);
      for (const event of schedule.events) {
        if (event.rest) continue;
        assert.ok(event.midi >= low && event.midi <= high,
          `${song.id}/${pet.id} midi ${event.midi}`);
        assert.ok(near(event.freq, midiToFreq(event.midi)), `${song.id}/${pet.id} freq`);
        assert.ok(event.freq >= 150 && event.freq <= 750, `${song.id}/${pet.id} ${event.freq}Hz`);
      }
      assert.equal(schedule.transposeSemitones, transposeForPet(song, pet));
      assert.ok(near(schedule.voice.pitchMultiplier, 2 ** (schedule.transposeSemitones / 12)));
    }
  }
  // The bunny keeps its full squeak on a narrow song but is capped on a
  // wide one; the panda always sings below the bunny.
  assert.equal(transposeForPet('twinkle-twinkle', 'bunny'), 7);
  assert.ok(transposeForPet('old-macdonald', 'bunny') < 7);
  for (const song of SONGS) {
    assert.ok(transposeForPet(song, 'panda') < transposeForPet(song, 'bunny'), song.id);
  }
  assert.ok(near(midiToFreq(69), 440));
  assert.ok(near(midiToFreq(60), 261.6255653005986, 1e-6));
});

// --- Scheduling -------------------------------------------------------------

test('songs: schedule timing is monotonic and lands on the tempo grid', () => {
  for (const song of SONGS) {
    const start = 12.5;
    const schedule = scheduleSong(song.id, 'cat', start);
    assert.equal(schedule.songId, song.id);
    assert.equal(schedule.petId, 'cat');
    assert.equal(schedule.startTime, start);
    assert.equal(schedule.songStartTime, start);
    assert.ok(near(schedule.secPerBeat, 60 / song.tempoBpm), song.id);
    assert.ok(near(schedule.durationSec, songDurationSec(song)), song.id);
    assert.ok(near(schedule.endTime, start + schedule.durationSec), song.id);
    assert.equal(schedule.events.length, song.notes.length, song.id);

    let previousEnd = start;
    for (const event of schedule.events) {
      assert.ok(near(event.t, previousEnd), `${song.id} gap/overlap at beat ${event.beat}`);
      assert.ok(event.dur > 0, song.id);
      assert.ok(near(event.t, start + event.beat * schedule.secPerBeat), song.id);
      if (event.rest) {
        assert.equal(event.freq, null, song.id);
        assert.equal(event.cue, 'breath', song.id);
      } else {
        assert.ok(event.syllable.length > 0, song.id);
        assert.equal(song.lines[event.line].words[event.wordIndex], event.word, song.id);
      }
      previousEnd = event.t + event.dur;
    }
    assert.ok(near(previousEnd, schedule.endTime), song.id);
  }
});

test('songs: karaoke words and lines cover the sung words in order', () => {
  for (const song of SONGS) {
    const schedule = scheduleSong(song, 'dog', 3);
    const expectedWords = song.lines.flatMap((line, lineIndex) =>
      line.words.map((word, wordIndex) => ({ line: lineIndex, wordIndex, word })));
    assert.deepEqual(
      schedule.words.map(({ line, wordIndex, word }) => ({ line, wordIndex, word })),
      expectedWords,
      song.id,
    );
    let previousT = -Infinity;
    for (const word of schedule.words) {
      assert.ok(word.t > previousT, `${song.id} word order`);
      assert.ok(word.dur > 0, song.id);
      // The word is highlighted for exactly its syllables' span.
      const syllables = schedule.events.filter(
        (e) => !e.rest && e.line === word.line && e.wordIndex === word.wordIndex,
      );
      assert.ok(near(word.t, syllables[0].t), song.id);
      assert.ok(near(word.t + word.dur, syllables.at(-1).t + syllables.at(-1).dur), song.id);
      previousT = word.t;
    }
    assert.equal(schedule.lines.length, song.lines.length, song.id);
    schedule.lines.forEach((line, index) => {
      assert.equal(line.text, song.lines[index].text, song.id);
      assert.deepEqual(line.words, song.lines[index].words, song.id);
      const firstWord = schedule.words.find((word) => word.line === index);
      assert.ok(near(line.t, firstWord.t), song.id);
      assert.ok(line.dur >= firstWord.dur, song.id);
    });
    // Active-word/line helpers agree with the schedule and go quiet in gaps.
    const mid = schedule.words[2];
    assert.equal(activeWordAt(schedule, mid.t + mid.dur / 2), mid, song.id);
    assert.equal(activeLineAt(schedule, mid.t + mid.dur / 2).line, mid.line, song.id);
    assert.equal(activeWordAt(schedule, schedule.startTime - 1), null, song.id);
    assert.equal(activeWordAt(schedule, schedule.endTime + 1), null, song.id);
    assert.equal(activeLineAt(null, 0), null);
    assert.equal(activeWordAt(schedule, Number.NaN), null);
  }
});

test('songs: tap-along beats and per-bar dance cues follow the bars', () => {
  for (const song of SONGS) {
    const schedule = scheduleSong(song, 'fox', 5);
    assert.equal(schedule.beats.length, Math.ceil(song.durationBeats - 1e-9), song.id);
    schedule.beats.forEach((beat, index) => {
      assert.equal(beat.beat, index, song.id);
      assert.ok(near(beat.t, 5 + index * schedule.secPerBeat), song.id);
      assert.equal(beat.bar, Math.floor(index / song.beatsPerBar), song.id);
      assert.equal(beat.beatInBar, index % song.beatsPerBar, song.id);
      assert.equal(beat.accent, beat.beatInBar === 0, song.id);
      assert.equal(beat.cue, beat.accent ? song.danceCues[beat.bar % song.danceCues.length] : 'tap', song.id);
    });
    assert.ok(schedule.cues.length >= 4, song.id);
    schedule.cues.forEach((cue, bar) => {
      assert.equal(cue.bar, bar, song.id);
      assert.ok(near(cue.t, 5 + bar * song.beatsPerBar * schedule.secPerBeat), song.id);
      assert.ok(song.danceCues.includes(cue.cue), `${song.id} cue ${cue.cue}`);
    });
    // Bar-start notes carry a cue (their own action cue or the dance cue).
    for (const event of schedule.events) {
      if (event.beat % song.beatsPerBar === 0 && !event.rest) {
        assert.ok(event.cue, `${song.id} bar-start note at beat ${event.beat} has a cue`);
      }
    }
  }
});

test('songs: action cues land on their words (touch, moo, row, climb)', () => {
  const head = scheduleSong('head-shoulders-knees-and-toes', 'cat', 0);
  const touches = head.events.filter((e) => e.cue?.startsWith('touch-')).map((e) => e.cue);
  assert.deepEqual(touches.slice(0, 6), [
    'touch-head', 'touch-shoulders', 'touch-knees',
    'touch-toes', 'touch-knees', 'touch-toes',
  ]);
  assert.ok(touches.includes('touch-eyes') && touches.includes('touch-nose'));

  const mac = scheduleSong('old-macdonald', 'dog', 0);
  assert.ok(mac.events.some((e) => e.cue === 'moo' && e.word === 'moo'));
  assert.ok(mac.events.some((e) => e.cue === 'moo' && e.word === 'cow'));

  const row = scheduleSong('row-row-row-your-boat', 'panda', 0);
  assert.ok(row.events.filter((e) => e.cue === 'row').length >= 6);

  const spider = scheduleSong('itsy-bitsy-spider', 'bunny', 0);
  assert.ok(spider.events.some((e) => e.cue === 'climb'));
  assert.ok(spider.events.some((e) => e.cue === 'rain-hands'));
  assert.ok(spider.events.some((e) => e.cue === 'sun-hands'));
});

test('songs: count-in, tempo override and junk inputs are sanitised', () => {
  const schedule = scheduleSong('twinkle-twinkle', 'cat', 10, { countInBeats: 4 });
  assert.equal(schedule.startTime, 10);
  assert.ok(near(schedule.songStartTime, 10 + 4 * schedule.secPerBeat));
  assert.ok(near(schedule.events[0].t, schedule.songStartTime));
  const countIn = schedule.beats.filter((beat) => beat.cue === 'count-in');
  assert.equal(countIn.length, 4);
  assert.deepEqual(countIn.map((beat) => beat.beat), [-4, -3, -2, -1]);
  assert.ok(countIn.every((beat) => beat.t >= 10 && beat.t < schedule.songStartTime));
  assert.equal(schedule.beats[4].beat, 0);

  // Tempo is clamped; a slower tempo stretches every event proportionally.
  const slow = scheduleSong('twinkle-twinkle', 'cat', 0, { tempoBpm: 1 });
  assert.equal(slow.tempoBpm, TEMPO_BPM_RANGE[0]);
  const fast = scheduleSong('twinkle-twinkle', 'cat', 0, { tempoBpm: 9999 });
  assert.equal(fast.tempoBpm, TEMPO_BPM_RANGE[1]);
  assert.ok(slow.durationSec > fast.durationSec);
  assert.equal(scheduleSong('twinkle-twinkle', 'cat', 0, { tempoBpm: Number.NaN }).tempoBpm, 96);

  // Junk start times and count-ins cannot produce negative or NaN times.
  for (const junk of [Number.NaN, -5, 'soon', null, undefined]) {
    const healed = scheduleSong('mary-had-a-little-lamb', 'cat', junk, { countInBeats: 99 });
    assert.ok(healed.startTime >= 0, String(junk));
    assert.ok(healed.events.every((e) => Number.isFinite(e.t) && e.t >= healed.startTime), String(junk));
    assert.equal(healed.beats.filter((b) => b.cue === 'count-in').length, 8, String(junk));
  }
  assert.equal(scheduleSong('bogus', 'cat', 0), null);
  assert.equal(songDurationSec('bogus'), 0);
});
