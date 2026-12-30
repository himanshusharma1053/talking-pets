// Sing-along nursery rhymes: pure data and maths, no browser APIs, so this
// module can be unit-tested in Node and imported anywhere. app.js/sounds.js
// turn a schedule into oscillator voices, karaoke highlighting and dance
// cues; nothing here touches audio, the DOM, storage or the network.
//
// RIGHTS — read before adding a song.
// Every song below is a traditional public-domain rhyme: the words and the
// tune were both in print long before 1930 (see each song's `rights`), the
// verses are the short traditional ones, and the arrangement (exact rhythms,
// octave, tempo, cues) is original to this file. No recordings are used or
// needed: the pet's voice is synthesised from these note events.
// "The Wheels on the Bus" is deliberately NOT included: it is credited to
// Verna Hills (1898-1990) and first printed in 1937/1939, and sources
// disagree about whether it is public domain, so it stays out until that is
// cleared (see EXCLUDED_FOR_RIGHTS). Apply the same rule to any new song:
// if the words or tune cannot be shown to be traditional/pre-1930, leave it
// out rather than guessing.
//
// A song is plain frozen data:
//   id, title, emoji, blurb   for the song-picker UI
//   tempoBpm, beatsPerBar     the beat tap-along and dance cues follow
//   lineGapBeats              breath (rest) inserted between lyric lines
//   danceCues                 cue names cycled one per bar (bounce/sway/...)
//   lines                     [{ text, words }] — karaoke display lines
//   notes                     [{ midi, beats, syllable, word, line,
//                                wordIndex, syllableIndex, cue }]
//                             midi is null for a rest (syllable/word null);
//                             `line`/`wordIndex` index into lines/words, so
//                             a syllable always knows its karaoke word.
//   durationBeats             notes + line gaps
//   rights                    { status, lyrics, tune, firstPublished, basis }
//
// scheduleSong() turns a song + pet into timed events in seconds:
//   { songId, title, petId, startTime, endTime, durationSec, tempoBpm,
//     secPerBeat, transposeSemitones, voice, events, words, lines, beats,
//     cues }
//   events  one per note/rest: { t, dur, freq, midi, syllable, word, line,
//           wordIndex, syllableIndex, beat, cue, rest } — freq is null on a
//           rest (close the mouth, play nothing). `cue` is the note's own
//           action cue (touch-head, moo, row, ...) or, on a bar's first
//           note, that bar's dance cue; otherwise null.
//   words   karaoke schedule: { t, dur, line, wordIndex, word } — highlight
//           lines[line].words[wordIndex] while t <= now < t + dur.
//   lines   { line, text, t, dur, words } for showing one line at a time.
//   beats   tap-along schedule: { t, beat, bar, beatInBar, accent, cue } —
//           one per beat; accent marks beat 1 of a bar (bigger bounce/tap
//           target). Count-in beats (options.countInBeats) come first with
//           cue 'count-in' and negative beat/bar numbers.
//   cues    dance/bounce cue per bar: { t, bar, cue }.
//   voice   the pet's singing character (see singingVoiceForPet): feed
//           wave/vibrato/formant/lowpassHz/gain to the oscillator voice.

import { PETS, findPet } from './pets.js';

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const finite = (value, fallback) => (Number.isFinite(value) ? value : fallback);

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

// Singing stays inside this MIDI window whatever the pet: deep enough for
// the panda, never shrill for the bunny (MIDI 55 = G3, 76 = E5).
export const SAFE_MIDI_RANGE = Object.freeze([55, 76]);
export const TEMPO_BPM_RANGE = Object.freeze([60, 160]);

const WAVES = new Set(['sine', 'triangle', 'square', 'sawtooth']);

// --- Song authoring ---------------------------------------------------------
// Notes are written as [midi, beats, syllable] or [midi, beats, syllable,
// cue]. A trailing '-' on a syllable means the word continues on the next
// note ("Twin-", "kle" -> word "Twinkle"); the stored syllable drops the
// hyphen. Rests between lines are inserted by buildSong, not written here.
const A3 = 57;
const C4 = 60;
const D4 = 62;
const E4 = 64;
const F4 = 65;
const FS4 = 66;
const G4 = 67;
const A4 = 69;
const C5 = 72;

function buildSong({ lineGapBeats = 0.5, lines, ...song }) {
  const notes = [];
  const builtLines = [];
  let beat = 0;
  lines.forEach(({ text, notes: lineNotes }, line) => {
    if (line > 0 && lineGapBeats > 0) {
      notes.push({
        midi: null, beats: lineGapBeats, syllable: null, word: null,
        line: line - 1, wordIndex: -1, syllableIndex: -1, cue: 'breath', rest: true,
      });
      beat += lineGapBeats;
    }
    // First pass: group syllables into words so each note knows its word.
    const words = [];
    let pending = '';
    for (const [, , syllable] of lineNotes) {
      pending += syllable.replace(/-$/, '');
      if (!syllable.endsWith('-')) {
        words.push(pending);
        pending = '';
      }
    }
    let wordIndex = 0;
    let syllableIndex = 0;
    for (const [midi, beats, rawSyllable, cue = null] of lineNotes) {
      notes.push({
        midi, beats, syllable: rawSyllable.replace(/-$/, ''),
        word: words[wordIndex], line, wordIndex, syllableIndex, cue, rest: false,
      });
      beat += beats;
      syllableIndex += 1;
      if (!rawSyllable.endsWith('-')) wordIndex += 1;
    }
    builtLines.push({ text, words });
  });
  return deepFreeze({
    ...song,
    lineGapBeats,
    lines: builtLines,
    notes,
    durationBeats: beat,
  });
}

const ROW_LINES = [
  {
    text: 'Row, row, row your boat,',
    notes: [
      [C4, 1, 'Row', 'row'], [C4, 1, 'row', 'row'], [C4, 0.5, 'row', 'row'],
      [D4, 0.5, 'your'], [E4, 2, 'boat'],
    ],
  },
  {
    text: 'Gently down the stream.',
    notes: [
      [E4, 0.5, 'Gent-'], [D4, 0.5, 'ly'], [E4, 0.5, 'down'],
      [F4, 0.5, 'the'], [G4, 2, 'stream'],
    ],
  },
  {
    text: 'Merrily, merrily, merrily, merrily,',
    notes: [
      [C5, 1, 'Mer-'], [C5, 0.5, 'ri-'], [C5, 0.5, 'ly'],
      [G4, 1, 'mer-'], [G4, 0.5, 'ri-'], [G4, 0.5, 'ly'],
      [E4, 1, 'mer-'], [E4, 0.5, 'ri-'], [E4, 0.5, 'ly'],
      [C4, 1, 'mer-'], [C4, 0.5, 'ri-'], [C4, 0.5, 'ly'],
    ],
  },
  {
    text: 'Life is but a dream.',
    notes: [
      [G4, 1, 'Life'], [F4, 1, 'is'], [E4, 1, 'but'],
      [D4, 1, 'a'], [C4, 2, 'dream'],
    ],
  },
];

export const SONGS = deepFreeze([
  buildSong({
    id: 'twinkle-twinkle',
    title: 'Twinkle Twinkle Little Star',
    emoji: '⭐',
    blurb: 'A gentle starry sing-along',
    tempoBpm: 96,
    beatsPerBar: 4,
    lineGapBeats: 1,
    danceCues: ['twinkle-hands', 'sway', 'twinkle-hands', 'sway'],
    rights: {
      status: 'public-domain',
      lyrics: 'Jane Taylor, "The Star", published 1806',
      tune: 'French folk tune "Ah! vous dirai-je maman", in print 1761',
      firstPublished: 1806,
      basis: 'Words and tune both public domain for over two centuries; first verse only.',
    },
    lines: [
      {
        text: 'Twinkle, twinkle, little star,',
        notes: [
          [C4, 1, 'Twin-', 'twinkle-hands'], [C4, 1, 'kle'], [G4, 1, 'twin-'], [G4, 1, 'kle'],
          [A4, 1, 'lit-'], [A4, 1, 'tle'], [G4, 2, 'star'],
        ],
      },
      {
        text: 'How I wonder what you are!',
        notes: [
          [F4, 1, 'How'], [F4, 1, 'I'], [E4, 1, 'won-'], [E4, 1, 'der'],
          [D4, 1, 'what'], [D4, 1, 'you'], [C4, 2, 'are'],
        ],
      },
      {
        text: 'Up above the world so high,',
        notes: [
          [G4, 1, 'Up'], [G4, 1, 'a-'], [F4, 1, 'bove'], [F4, 1, 'the'],
          [E4, 1, 'world'], [E4, 1, 'so'], [D4, 2, 'high'],
        ],
      },
      {
        text: 'Like a diamond in the sky.',
        notes: [
          [G4, 1, 'Like'], [G4, 1, 'a'], [F4, 1, 'dia-'], [F4, 1, 'mond'],
          [E4, 1, 'in'], [E4, 1, 'the'], [D4, 2, 'sky'],
        ],
      },
      {
        text: 'Twinkle, twinkle, little star,',
        notes: [
          [C4, 1, 'Twin-', 'twinkle-hands'], [C4, 1, 'kle'], [G4, 1, 'twin-'], [G4, 1, 'kle'],
          [A4, 1, 'lit-'], [A4, 1, 'tle'], [G4, 2, 'star'],
        ],
      },
      {
        text: 'How I wonder what you are!',
        notes: [
          [F4, 1, 'How'], [F4, 1, 'I'], [E4, 1, 'won-'], [E4, 1, 'der'],
          [D4, 1, 'what'], [D4, 1, 'you'], [C4, 2, 'are'],
        ],
      },
    ],
  }),
  buildSong({
    id: 'baa-baa-black-sheep',
    title: 'Baa Baa Black Sheep',
    emoji: '🐑',
    blurb: 'Three bags full of wool',
    tempoBpm: 104,
    beatsPerBar: 4,
    danceCues: ['bounce', 'sway', 'bounce', 'clap'],
    rights: {
      status: 'public-domain',
      lyrics: 'Traditional; first printed c.1744 in Tommy Thumb\'s Pretty Song Book',
      tune: 'French folk tune "Ah! vous dirai-je maman", in print 1761',
      firstPublished: 1744,
      basis: 'Traditional words and tune, both public domain; one traditional verse.',
    },
    lines: [
      {
        text: 'Baa, baa, black sheep, have you any wool?',
        notes: [
          [C4, 1, 'Baa', 'baa'], [C4, 1, 'baa', 'baa'], [G4, 1, 'black'], [G4, 1, 'sheep'],
          [A4, 0.5, 'have'], [A4, 0.5, 'you'], [G4, 0.5, 'an-'], [G4, 0.5, 'y'], [G4, 2, 'wool'],
        ],
      },
      {
        text: 'Yes sir, yes sir, three bags full.',
        notes: [
          [F4, 1, 'Yes'], [F4, 1, 'sir'], [E4, 1, 'yes'], [E4, 1, 'sir'],
          [D4, 1, 'three'], [D4, 1, 'bags'], [C4, 2, 'full'],
        ],
      },
      {
        text: 'One for the master, one for the dame,',
        notes: [
          [G4, 1, 'One'], [G4, 1, 'for'], [F4, 0.5, 'the'], [F4, 0.5, 'mas-'], [E4, 1, 'ter'],
          [E4, 1, 'one'], [D4, 0.5, 'for'], [D4, 0.5, 'the'], [D4, 2, 'dame'],
        ],
      },
      {
        text: 'And one for the little boy who lives down the lane.',
        notes: [
          [C4, 0.5, 'And'], [C4, 0.5, 'one'], [G4, 1, 'for'], [G4, 1, 'the'],
          [A4, 0.5, 'lit-'], [A4, 0.5, 'tle'], [G4, 2, 'boy'],
          [F4, 0.5, 'who'], [F4, 0.5, 'lives'], [E4, 0.5, 'down'], [D4, 0.5, 'the'], [C4, 2, 'lane'],
        ],
      },
    ],
  }),
  buildSong({
    id: 'row-row-row-your-boat',
    title: 'Row, Row, Row Your Boat',
    emoji: '🚣',
    blurb: 'Row along, twice round',
    tempoBpm: 112,
    beatsPerBar: 4,
    danceCues: ['row', 'row', 'sway', 'row'],
    rights: {
      status: 'public-domain',
      lyrics: 'Traditional; first published 1852',
      tune: 'Traditional; first published with the words in 1852',
      firstPublished: 1852,
      basis: 'Traditional words and tune, both public domain; sung twice, as rounds are.',
    },
    // Sung twice through: it is a round, and once is over too quickly.
    lines: [...ROW_LINES, ...ROW_LINES],
  }),
  buildSong({
    id: 'mary-had-a-little-lamb',
    title: 'Mary Had a Little Lamb',
    emoji: '🐑',
    blurb: 'Its fleece was white as snow',
    tempoBpm: 112,
    beatsPerBar: 4,
    danceCues: ['bounce', 'bounce', 'sway', 'clap'],
    rights: {
      status: 'public-domain',
      lyrics: 'Sarah Josepha Hale, published 1830',
      tune: 'Attributed to Lowell Mason, published in the 1830s',
      firstPublished: 1830,
      basis: 'Words and tune both public domain; first verse only.',
    },
    lines: [
      {
        text: 'Mary had a little lamb,',
        notes: [
          [E4, 1, 'Ma-'], [D4, 1, 'ry'], [C4, 1, 'had'], [D4, 1, 'a'],
          [E4, 1, 'lit-'], [E4, 1, 'tle'], [E4, 2, 'lamb', 'baa'],
        ],
      },
      {
        text: 'Little lamb, little lamb,',
        notes: [
          [D4, 1, 'Lit-'], [D4, 1, 'tle'], [D4, 2, 'lamb'],
          [E4, 1, 'lit-'], [G4, 1, 'tle'], [G4, 2, 'lamb', 'baa'],
        ],
      },
      {
        text: 'Mary had a little lamb,',
        notes: [
          [E4, 1, 'Ma-'], [D4, 1, 'ry'], [C4, 1, 'had'], [D4, 1, 'a'],
          [E4, 1, 'lit-'], [E4, 1, 'tle'], [E4, 2, 'lamb', 'baa'],
        ],
      },
      {
        text: 'Its fleece was white as snow.',
        notes: [
          [E4, 1, 'Its'], [D4, 1, 'fleece'], [D4, 1, 'was'],
          [E4, 1, 'white'], [D4, 1, 'as'], [C4, 2, 'snow'],
        ],
      },
    ],
  }),
  buildSong({
    id: 'old-macdonald',
    title: 'Old MacDonald Had a Farm',
    emoji: '🚜',
    blurb: 'With a moo-moo here',
    tempoBpm: 116,
    beatsPerBar: 4,
    danceCues: ['bounce', 'clap', 'bounce', 'stomp'],
    rights: {
      status: 'public-domain',
      lyrics: 'Traditional; "Old MacDonald Had a Farm" in print by 1917 (Tommy\'s Tunes), from older traditional versions',
      tune: 'Traditional, in print with the words by 1917',
      firstPublished: 1917,
      basis: 'Traditional words and tune, both public domain; one traditional verse (the cow).',
    },
    lines: [
      {
        text: 'Old MacDonald had a farm,',
        notes: [
          [C4, 1, 'Old'], [C4, 1, 'Mac-'], [C4, 1, 'Don-'], [G4, 1, 'ald'],
          [A4, 1, 'had'], [A4, 1, 'a'], [G4, 2, 'farm'],
        ],
      },
      {
        text: 'E-I-E-I-O!',
        notes: [
          [E4, 1, 'E'], [E4, 1, 'I'], [D4, 1, 'E'], [D4, 1, 'I'], [C4, 2, 'O'],
        ],
      },
      {
        text: 'And on that farm he had a cow,',
        notes: [
          [C4, 1, 'And'], [C4, 1, 'on'], [C4, 1, 'that'], [G4, 1, 'farm'],
          [A4, 0.5, 'he'], [A4, 0.5, 'had'], [G4, 1, 'a'], [G4, 2, 'cow', 'moo'],
        ],
      },
      {
        text: 'E-I-E-I-O!',
        notes: [
          [E4, 1, 'E'], [E4, 1, 'I'], [D4, 1, 'E'], [D4, 1, 'I'], [C4, 2, 'O'],
        ],
      },
      {
        text: 'With a moo-moo here,',
        notes: [
          [G4, 1, 'With'], [G4, 1, 'a'], [C5, 1, 'moo', 'moo'],
          [C5, 1, 'moo', 'moo'], [C5, 2, 'here'],
        ],
      },
      {
        text: 'And a moo-moo there,',
        notes: [
          [G4, 1, 'And'], [G4, 1, 'a'], [C5, 1, 'moo', 'moo'],
          [C5, 1, 'moo', 'moo'], [C5, 2, 'there'],
        ],
      },
      {
        text: 'Here a moo, there a moo,',
        notes: [
          [C5, 1, 'Here'], [C5, 1, 'a'], [C5, 2, 'moo', 'moo'],
          [C5, 1, 'there'], [C5, 1, 'a'], [C5, 2, 'moo', 'moo'],
        ],
      },
      {
        text: 'Everywhere a moo-moo.',
        notes: [
          [C5, 0.5, 'Ev-'], [C5, 0.5, 'ery-'], [A4, 1, 'where'],
          [G4, 1, 'a'], [E4, 1, 'moo', 'moo'], [D4, 1, 'moo', 'moo'],
        ],
      },
      {
        text: 'Old MacDonald had a farm,',
        notes: [
          [C4, 1, 'Old'], [C4, 1, 'Mac-'], [C4, 1, 'Don-'], [G4, 1, 'ald'],
          [A4, 1, 'had'], [A4, 1, 'a'], [G4, 2, 'farm'],
        ],
      },
      {
        text: 'E-I-E-I-O!',
        notes: [
          [E4, 1, 'E'], [E4, 1, 'I'], [D4, 1, 'E'], [D4, 1, 'I'], [C4, 2, 'O'],
        ],
      },
    ],
  }),
  buildSong({
    id: 'itsy-bitsy-spider',
    title: 'Itsy Bitsy Spider',
    emoji: '🕷️',
    blurb: 'Up the waterspout again',
    tempoBpm: 104,
    beatsPerBar: 4,
    danceCues: ['climb', 'sway', 'climb', 'sway'],
    rights: {
      status: 'public-domain',
      lyrics: 'Traditional, no known author; a version in print by 1910 (Camp and Camino in Lower California)',
      tune: 'Traditional, sung with the words since the early 1900s',
      firstPublished: 1910,
      basis: 'Traditional words and tune, both public domain; the one traditional verse.',
    },
    lines: [
      {
        text: 'The itsy bitsy spider',
        notes: [
          [A3, 1, 'The'], [D4, 1, 'it-'], [D4, 1, 'sy'], [E4, 1, 'bit-'],
          [FS4, 1, 'sy'], [FS4, 1, 'spi-', 'climb'], [FS4, 2, 'der'],
        ],
      },
      {
        text: 'Climbed up the waterspout.',
        notes: [
          [G4, 1, 'Climbed', 'climb'], [FS4, 1, 'up'], [E4, 1, 'the'],
          [D4, 1, 'wa-'], [E4, 1, 'ter-'], [FS4, 2, 'spout'],
        ],
      },
      {
        text: 'Down came the rain and washed',
        notes: [
          [FS4, 1, 'Down', 'rain-hands'], [FS4, 1, 'came'], [G4, 1, 'the'],
          [A3 + 12, 1, 'rain'], [A3 + 12, 1, 'and'], [A3 + 12, 2, 'washed'],
        ],
      },
      {
        text: 'The spider out.',
        notes: [
          [G4, 1, 'The'], [FS4, 1, 'spi-'], [E4, 1, 'der'], [D4, 2, 'out'],
        ],
      },
      {
        text: 'Out came the sun and dried',
        notes: [
          [FS4, 1, 'Out', 'sun-hands'], [FS4, 1, 'came'], [G4, 1, 'the'],
          [A3 + 12, 1, 'sun'], [A3 + 12, 1, 'and'], [A3 + 12, 2, 'dried'],
        ],
      },
      {
        text: 'Up all the rain.',
        notes: [
          [G4, 1, 'Up'], [FS4, 1, 'all'], [E4, 1, 'the'], [D4, 2, 'rain'],
        ],
      },
      {
        text: 'And the itsy bitsy spider',
        notes: [
          [A3, 1, 'And'], [D4, 1, 'the'], [D4, 1, 'it-'], [E4, 1, 'sy'],
          [FS4, 1, 'bit-'], [FS4, 1, 'sy'], [FS4, 1, 'spi-', 'climb'], [FS4, 2, 'der'],
        ],
      },
      {
        text: 'Climbed up the spout again.',
        notes: [
          [G4, 1, 'Climbed', 'climb'], [FS4, 1, 'up'], [E4, 1, 'the'],
          [D4, 1, 'spout'], [E4, 1, 'a-'], [D4, 2, 'gain'],
        ],
      },
    ],
  }),
  buildSong({
    id: 'head-shoulders-knees-and-toes',
    title: 'Head, Shoulders, Knees and Toes',
    emoji: '🙆',
    blurb: 'Touch along as you sing',
    tempoBpm: 116,
    beatsPerBar: 4,
    danceCues: ['bounce', 'bounce', 'bounce', 'bounce'],
    rights: {
      status: 'public-domain',
      lyrics: 'Traditional, no known author; documented as early as 1912 (The Children\'s Friend)',
      tune: 'Traditional "There Is a Tavern in the Town", in print 1883',
      firstPublished: 1912,
      basis: 'Traditional words and tune, both public domain; the one traditional verse.',
    },
    lines: [
      {
        text: 'Head, shoulders, knees and toes, knees and toes,',
        notes: [
          [C4, 1, 'Head', 'touch-head'], [E4, 1, 'shoul-', 'touch-shoulders'], [G4, 1, 'ders'],
          [E4, 1, 'knees', 'touch-knees'], [C4, 1, 'and'], [E4, 1, 'toes', 'touch-toes'],
          [G4, 1, 'knees', 'touch-knees'], [E4, 1, 'and'], [C4, 2, 'toes', 'touch-toes'],
        ],
      },
      {
        text: 'Head, shoulders, knees and toes, knees and toes,',
        notes: [
          [C4, 1, 'Head', 'touch-head'], [E4, 1, 'shoul-', 'touch-shoulders'], [G4, 1, 'ders'],
          [E4, 1, 'knees', 'touch-knees'], [C4, 1, 'and'], [E4, 1, 'toes', 'touch-toes'],
          [G4, 1, 'knees', 'touch-knees'], [E4, 1, 'and'], [C4, 2, 'toes', 'touch-toes'],
        ],
      },
      {
        text: 'And eyes and ears and mouth and nose,',
        notes: [
          [C4, 1, 'And'], [D4, 1, 'eyes', 'touch-eyes'], [E4, 1, 'and'],
          [F4, 1, 'ears', 'touch-ears'], [G4, 1, 'and'], [A4, 1, 'mouth', 'touch-mouth'],
          [G4, 1, 'and'], [E4, 2, 'nose', 'touch-nose'],
        ],
      },
      {
        text: 'Head, shoulders, knees and toes, knees and toes.',
        notes: [
          [C4, 1, 'Head', 'touch-head'], [E4, 1, 'shoul-', 'touch-shoulders'], [G4, 1, 'ders'],
          [E4, 1, 'knees', 'touch-knees'], [C4, 1, 'and'], [E4, 1, 'toes', 'touch-toes'],
          [G4, 1, 'knees', 'touch-knees'], [E4, 1, 'and'], [C4, 2, 'toes', 'touch-toes'],
        ],
      },
    ],
  }),
]);

// Songs considered and kept out on rights grounds. The integrator must not
// add these to the picker; the list exists so the decision is visible and a
// future contributor does not re-add one by accident.
export const EXCLUDED_FOR_RIGHTS = deepFreeze([
  {
    id: 'wheels-on-the-bus',
    title: 'The Wheels on the Bus',
    reason: 'Credited to Verna Hills (1898-1990), first printed 1937/1939; '
      + 'sources disagree on whether it is public domain, so it is excluded '
      + 'until the rights position is cleared.',
  },
]);

export const SONG_IDS = deepFreeze(SONGS.map((song) => song.id));

export function isSongId(id) {
  return typeof id === 'string' && SONGS.some((song) => song.id === id);
}

// The song for an id, or null. Accepts a song object too (returned as the
// canonical frozen song if its id matches), so callers can pass either.
export function getSong(idOrSong) {
  const id = typeof idOrSong === 'string' ? idOrSong : idOrSong?.id;
  return SONGS.find((song) => song.id === id) ?? null;
}

// Heal a stored/UI song selection into a valid song id: a bare id, an
// object carrying id/songId, or a list whose first valid entry wins.
// Anything else falls back to `fallback` (itself healed), else the first
// song. Never returns an excluded or unknown id.
export function sanitiseSongSelection(input, fallback) {
  const candidates = Array.isArray(input) ? input : [input];
  for (const candidate of candidates) {
    const id = typeof candidate === 'string' ? candidate : candidate?.songId ?? candidate?.id;
    if (isSongId(id)) return id;
  }
  if (fallback !== undefined && fallback !== input) {
    return sanitiseSongSelection(fallback);
  }
  return SONGS[0].id;
}

export function midiToFreq(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

// --- Per-pet singing voice --------------------------------------------------
// Derived from pets.js: `pitch` (how the pet replays your voice) sets how
// far the song transposes, `voice.wave` is the oscillator shape, and
// `voice.pitch` (its wordless-call pitch) anchors the formant/lowpass so a
// deep pet sounds round and a squeaky pet sounds bright. Unknown or corrupt
// pet data is clamped to safe values rather than trusted.
function resolvePet(petOrId) {
  if (typeof petOrId === 'string') return findPet(petOrId);
  if (petOrId && typeof petOrId === 'object') {
    const known = PETS.find((pet) => pet.id === petOrId.id);
    // A real pet object (or a copy of one) wins; a bare { id } resolves to
    // the canonical pet so its voice data is complete.
    if (known && petOrId.pitch === undefined && petOrId.voice === undefined) return known;
    return petOrId;
  }
  return PETS[0];
}

export function singingVoiceForPet(petOrId) {
  const pet = resolvePet(petOrId);
  const petPitch = clamp(finite(pet.pitch, 1), 0.5, 2);
  const wave = WAVES.has(pet.voice?.wave) ? pet.voice.wave : 'sine';
  const callPitch = clamp(finite(pet.voice?.pitch, 440), 80, 2000);
  // Desired transposition from the pet's pitch, before fitting a song's
  // range into SAFE_MIDI_RANGE (transposeForPet does the fitting).
  const desiredSemitones = clamp(Math.round(12 * Math.log2(petPitch)), -5, 7);
  return deepFreeze({
    petId: typeof pet.id === 'string' ? pet.id : PETS[0].id,
    petPitch,
    pitchMultiplier: 2 ** (desiredSemitones / 12),
    transposeSemitones: desiredSemitones,
    wave,
    vibrato: {
      rateHz: clamp(4.6 + (petPitch - 1) * 2, 4.2, 6),
      // Depth as a fraction of the note frequency (0.01 ≈ ±17 cents):
      // gentle on long notes, applied by the integrator after ~0.15s.
      depthRatio: wave === 'sine' ? 0.012 : 0.008,
    },
    // Formant-ish bandpass the voice oscillator runs through, plus a
    // lowpass ceiling: together they give each pet its vowel colour.
    formant: {
      type: 'bandpass',
      frequency: clamp(callPitch * 1.6, 500, 1800),
      q: { sine: 6, triangle: 2.5, square: 3, sawtooth: 4 }[wave],
    },
    lowpassHz: clamp(callPitch * 3, 900, 3600),
    // Bright waves carry further, so they start quieter.
    gain: { sine: 0.22, triangle: 0.2, square: 0.15, sawtooth: 0.14 }[wave],
  });
}

// Semitones to shift `song` for `pet`: the pet's desired transposition,
// pulled back only as far as needed to keep every note inside
// SAFE_MIDI_RANGE. A high pet singing a wide song (Old MacDonald) is
// capped; the same pet singing Twinkle keeps its full squeak.
export function transposeForPet(songOrId, petOrId) {
  const song = getSong(songOrId);
  const desired = singingVoiceForPet(petOrId).transposeSemitones;
  if (!song) return desired;
  const midis = song.notes.filter((note) => !note.rest).map((note) => note.midi);
  const [low, high] = SAFE_MIDI_RANGE;
  return clamp(desired, low - Math.min(...midis), high - Math.max(...midis));
}

export function songDurationSec(songOrId, tempoBpm) {
  const song = getSong(songOrId);
  if (!song) return 0;
  const tempo = clamp(finite(tempoBpm, song.tempoBpm), ...TEMPO_BPM_RANGE);
  return song.durationBeats * (60 / tempo);
}

// --- Scheduling -------------------------------------------------------------
// Build the full timed schedule. `startTime` is in the caller's clock
// seconds (e.g. AudioContext.currentTime + 0.1); every t is absolute in
// that clock. Options: { tempoBpm, countInBeats } — tempo is clamped to
// TEMPO_BPM_RANGE, count-in (0-8 beats) shifts the song later and adds
// count-in tap beats before it. Returns null for an unknown song: use
// sanitiseSongSelection first if the id came from storage or the UI.
export function scheduleSong(songOrId, petOrId, startTime = 0, options = {}) {
  const song = getSong(songOrId);
  if (!song) return null;
  const voice = singingVoiceForPet(petOrId);
  const transposeSemitones = transposeForPet(song, petOrId);
  const tempoBpm = clamp(finite(options?.tempoBpm, song.tempoBpm), ...TEMPO_BPM_RANGE);
  const secPerBeat = 60 / tempoBpm;
  const countInBeats = clamp(Math.round(finite(options?.countInBeats, 0)), 0, 8);
  const start = Math.max(0, finite(startTime, 0));
  const songStart = start + countInBeats * secPerBeat;
  const barCue = (bar) => song.danceCues[bar % song.danceCues.length];

  const events = [];
  const words = [];
  const lines = song.lines.map(({ text, words: lineWords }, line) => ({
    line, text, t: null, dur: 0, words: lineWords,
  }));
  let beat = 0;
  for (const note of song.notes) {
    const t = songStart + beat * secPerBeat;
    const dur = note.beats * secPerBeat;
    const bar = Math.floor(beat / song.beatsPerBar);
    const onBarStart = Math.abs(beat - bar * song.beatsPerBar) < 1e-9;
    const midi = note.rest ? null : note.midi + transposeSemitones;
    events.push({
      t, dur,
      freq: midi === null ? null : midiToFreq(midi),
      midi,
      syllable: note.syllable,
      word: note.word,
      line: note.line,
      wordIndex: note.wordIndex,
      syllableIndex: note.syllableIndex,
      beat,
      cue: note.cue ?? (onBarStart ? barCue(bar) : null),
      rest: note.rest,
    });
    if (!note.rest) {
      const lineEntry = lines[note.line];
      if (lineEntry.t === null) lineEntry.t = t;
      lineEntry.dur = t + dur - lineEntry.t;
      const last = words[words.length - 1];
      if (last && last.line === note.line && last.wordIndex === note.wordIndex) {
        last.dur = t + dur - last.t;
      } else {
        words.push({ t, dur, line: note.line, wordIndex: note.wordIndex, word: note.word });
      }
    }
    beat += note.beats;
  }

  const beats = [];
  for (let countIn = countInBeats; countIn >= 1; countIn -= 1) {
    beats.push({
      t: songStart - countIn * secPerBeat,
      beat: -countIn,
      bar: -1,
      beatInBar: song.beatsPerBar - countIn,
      accent: countIn === countInBeats,
      cue: 'count-in',
    });
  }
  const totalBeats = Math.ceil(song.durationBeats - 1e-9);
  for (let b = 0; b < totalBeats; b += 1) {
    const bar = Math.floor(b / song.beatsPerBar);
    const beatInBar = b % song.beatsPerBar;
    beats.push({
      t: songStart + b * secPerBeat,
      beat: b,
      bar,
      beatInBar,
      accent: beatInBar === 0,
      cue: beatInBar === 0 ? barCue(bar) : 'tap',
    });
  }

  const cues = [];
  for (let bar = 0; bar * song.beatsPerBar < song.durationBeats - 1e-9; bar += 1) {
    cues.push({ t: songStart + bar * song.beatsPerBar * secPerBeat, bar, cue: barCue(bar) });
  }

  const durationSec = song.durationBeats * secPerBeat;
  return {
    songId: song.id,
    title: song.title,
    petId: voice.petId,
    startTime: start,
    songStartTime: songStart,
    endTime: songStart + durationSec,
    durationSec,
    tempoBpm,
    secPerBeat,
    transposeSemitones,
    // The voice with its pitch multiplier corrected to the transposition
    // actually used for this song.
    voice: { ...voice, pitchMultiplier: 2 ** (transposeSemitones / 12), transposeSemitones },
    events,
    words,
    lines,
    beats,
    cues,
  };
}

// Karaoke helpers for a rAF loop: the word/line sounding at time `t`
// (same clock as scheduleSong's startTime), or null before/after/between.
export function activeWordAt(schedule, t) {
  if (!schedule || !Number.isFinite(t)) return null;
  return schedule.words.find((word) => t >= word.t && t < word.t + word.dur) ?? null;
}

export function activeLineAt(schedule, t) {
  if (!schedule || !Number.isFinite(t)) return null;
  return schedule.lines.find(
    (line) => line.t !== null && t >= line.t && t < line.t + line.dur,
  ) ?? null;
}
