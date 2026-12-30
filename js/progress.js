// Progress & prompts: picture-prompt cards, a daily present, a sticker
// album, a stars wallet, wardrobe unlocks and gentle daily quests.
//
// Pure logic, no browser APIs, no storage access: every function takes a
// plain profile object (and an injectable date / random source) and returns
// a NEW profile — inputs are never mutated. The app owns persistence: load
// with parseProfile(safeGet(STORAGE_KEY)), save serializeProfile(profile)
// under STORAGE_KEY after any change.
//
// Design rules baked in here:
//   * Everything daily is seeded by the LOCAL calendar date, so the same
//     day always offers the same cards, quests and present — no rerolling,
//     no server, works offline.
//   * The present is guaranteed and gentle: claim it whenever, a missed
//     day loses nothing, duplicates turn into stars. No streaks, no timers,
//     no "hurry" language anywhere in the copy.
//   * Prompts never ask for personal information (no names, ages, photos,
//     school, family, where anyone lives) — only talk, poke, dance, care.
//   * Corrupt saves heal: sanitizeProfile keeps whatever is believable and
//     quietly repairs the rest, mirroring cleanOutfit / readSettings.

export const STORAGE_KEY = 'talking-pets:progress:v1';
export const PROFILE_VERSION = 1;

// Stars handed out by this module. Quest stars live on each quest def.
export const STAR_AWARDS = Object.freeze({
  prompt: 2, // finishing one of today's picture-prompt cards
  duplicatePresent: 5, // today's present was something already owned
});

const MAX_STARS = 9999; // a sane ceiling so a corrupt save cannot mint stars
const MAX_EARN = 1000; // most a single earnStars call may add

// ---------- Dates & seeded randomness ----------

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Normalise a Date, a 'YYYY-MM-DD' string or a millisecond timestamp to a
// LOCAL calendar-date key 'YYYY-MM-DD'. Returns null for anything that is
// not a real date (including impossible ones like 2026-02-30).
export function dateKey(input = new Date()) {
  if (typeof input === 'string') {
    const m = DATE_RE.exec(input.trim());
    if (!m) return null;
    const [, y, mo, d] = m;
    // Round-trip through Date to reject overflow dates (Feb 30 -> Mar 2).
    const probe = new Date(Number(y), Number(mo) - 1, Number(d));
    return probe.getFullYear() === Number(y)
      && probe.getMonth() === Number(mo) - 1
      && probe.getDate() === Number(d)
      ? input.trim()
      : null;
  }
  if (!(input instanceof Date) && !(typeof input === 'number' && Number.isFinite(input))) {
    return null; // null, booleans, objects: not a date (new Date(null) is 1970!)
  }
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// A daily lookup with an unreadable date falls back to today rather than
// crashing the pet; valid dates are always honoured exactly.
const dayOrToday = (input) => dateKey(input) ?? dateKey(new Date());

// Deterministic PRNG (mulberry32) seeded from any string, so a date key
// always produces the same sequence on every device and every visit.
export function seededRandom(seed) {
  let h = 2166136261; // FNV-1a
  const text = String(seed);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pick `count` distinct items using `random` (a () => 0..1 function).
function pickDistinct(items, count, random) {
  const pool = [...items];
  const picked = [];
  while (picked.length < count && pool.length > 0) {
    const index = Math.min(pool.length - 1, Math.floor(random() * pool.length));
    picked.push(pool.splice(index, 1)[0]);
  }
  return picked;
}

const rngFor = (salt, key, random) =>
  (typeof random === 'function' ? random : seededRandom(`${salt}:${key}`));

// ---------- 1. Picture Prompt & Challenge Cards ----------

export const PROMPT_CATEGORIES = Object.freeze(['talk', 'poke', 'dance', 'care']);

// 36 original cards, nine per category. `text` is the short line on the
// card; `say` is what the pet speaks when the card is tapped. Nothing here
// asks a child anything about themselves — every card is something to do
// with the pet, right now, on this screen.
export const PROMPTS = Object.freeze([
  // Talk
  { id: 'talk-hello', category: 'talk', icon: '👋', text: 'Say hello!', say: 'Hello, hello! I love hearing your voice!' },
  { id: 'talk-count', category: 'talk', icon: '🔢', text: 'Count to five', say: 'One, two, three, four, five! Your turn!' },
  { id: 'talk-animal', category: 'talk', icon: '🦁', text: 'Make an animal sound', say: 'Roar! Can you make an animal sound too?' },
  { id: 'talk-colour', category: 'talk', icon: '🌈', text: 'Shout a colour', say: 'Red! Blue! Yellow! Shout a colour with me!' },
  { id: 'talk-sing', category: 'talk', icon: '🎵', text: 'Sing la la la', say: 'La la la! Sing along with me!' },
  { id: 'talk-whisper', category: 'talk', icon: '🤫', text: 'Whisper to me', say: 'Shhh... whisper something silly to me!' },
  { id: 'talk-roar', category: 'talk', icon: '🦖', text: 'Roar like a dinosaur', say: 'Rooaaar! What a mighty dinosaur!' },
  { id: 'talk-giggle', category: 'talk', icon: '😄', text: 'Do a big giggle', say: 'Hee hee hee! Giggling is my favourite!' },
  { id: 'talk-magic', category: 'talk', icon: '🪄', text: 'Say a magic word', say: 'Abracadabra! Say a magic word with me!' },
  // Poke
  { id: 'poke-belly', category: 'poke', icon: '🤭', text: 'Tickle my tummy', say: 'Hee hee! That tickles my tummy!' },
  { id: 'poke-feet', category: 'poke', icon: '🦶', text: 'Tickle my feet', say: 'Boing! My feet are so tickly!' },
  { id: 'poke-head', category: 'poke', icon: '🖐️', text: 'Pat my head', say: 'Pat pat pat! That feels lovely.' },
  { id: 'poke-tail', category: 'poke', icon: '🌀', text: 'Tap my tail', say: 'Wiggle wiggle! You found my tail!' },
  { id: 'poke-nose', category: 'poke', icon: '👃', text: 'Boop my nose', say: 'Boop! You booped my nose!' },
  { id: 'poke-twice', category: 'poke', icon: '✌️', text: 'Tap me two times', say: 'One tap, two taps! Well done!' },
  { id: 'poke-sides', category: 'poke', icon: '↔️', text: 'Tap left, then right', say: 'Left... right... you did it!' },
  { id: 'poke-toes', category: 'poke', icon: '🐾', text: 'Count my toes', say: 'Tap my toes and count them with me!' },
  { id: 'poke-gentle', category: 'poke', icon: '💛', text: 'Give me a gentle pat', say: 'Aww, thank you for the gentle pat.' },
  // Dance
  { id: 'dance-wiggle', category: 'dance', icon: '🪱', text: 'Do a wiggle dance', say: 'Wiggle wiggle wiggle! Dance with me!' },
  { id: 'dance-spin', category: 'dance', icon: '🌪️', text: 'Spin around', say: 'Wheee! Round and round we go!' },
  { id: 'dance-clap', category: 'dance', icon: '👏', text: 'Clap your hands', say: 'Clap clap clap! What a great beat!' },
  { id: 'dance-stomp', category: 'dance', icon: '🥾', text: 'Stomp your feet', say: 'Stomp stomp! Feel the rhythm!' },
  { id: 'dance-freeze', category: 'dance', icon: '🧊', text: 'Freeze like a statue', say: 'Freeze! Nobody move... great statue!' },
  { id: 'dance-wave', category: 'dance', icon: '🙌', text: 'Wave your arms', say: 'Wave them high, wave them low!' },
  { id: 'dance-jump', category: 'dance', icon: '🐸', text: 'Jump like a frog', say: 'Boing! Jump, jump, like a happy frog!' },
  { id: 'dance-sway', category: 'dance', icon: '🌴', text: 'Sway side to side', say: 'Sway with me, side to side, nice and slow.' },
  { id: 'dance-march', category: 'dance', icon: '🥁', text: 'March on the spot', say: 'Left, right, left, right! March with me!' },
  // Care
  { id: 'care-feed', category: 'care', icon: '🍽️', text: 'Feed me a snack', say: 'Yum yum! A snack would be lovely.' },
  { id: 'care-milk', category: 'care', icon: '🥛', text: 'Give me some milk', say: 'Glug glug! Milk makes me strong.' },
  { id: 'care-bath', category: 'care', icon: '🛁', text: 'Give me a bath', say: 'Splish splash! Bath time is bubble time!' },
  { id: 'care-dress', category: 'care', icon: '👗', text: 'Dress me up fancy', say: 'Ooh, dress me up! What shall I wear?' },
  { id: 'care-paint', category: 'care', icon: '🎨', text: 'Paint me a colour', say: 'Paint me any colour you like!' },
  { id: 'care-ball', category: 'care', icon: '⚽', text: 'Play ball with me', say: 'Bounce bounce! Let us play with the ball!' },
  { id: 'care-brush', category: 'care', icon: '🪮', text: 'Brush my fur', say: 'Brush brush brush! So soft and fluffy.' },
  { id: 'care-kiss', category: 'care', icon: '😘', text: 'Blow me a kiss', say: 'Mwah! Right back at you!' },
  { id: 'care-nap', category: 'care', icon: '💤', text: 'Tuck me in for a nap', say: 'Yawn... a little nap sounds cosy.' },
].map((p) => Object.freeze(p)));

const PROMPT_BY_ID = new Map(PROMPTS.map((p) => [p.id, p]));
export const promptById = (id) => PROMPT_BY_ID.get(id) ?? null;

// Today's three cards: three different categories (seeded order), one card
// from each. Same local date => same three cards, all day, every device.
export function dailyPrompts(date = new Date(), random) {
  const key = dayOrToday(date);
  const rng = rngFor('prompts', key, random);
  return pickDistinct(PROMPT_CATEGORIES, 3, rng).map((category) => {
    const inCategory = PROMPTS.filter((p) => p.category === category);
    return inCategory[Math.min(inCategory.length - 1, Math.floor(rng() * inCategory.length))];
  });
}

// ---------- 2. Sticker album, props & the daily present ----------

// 24 stickers for the album. `silhouette` is what an uncollected slot
// shows (render it blacked-out / greyed); `hint` is a gentle clue.
export const STICKERS = Object.freeze([
  { id: 'sticker-rocket', icon: '🚀', name: 'Rocket', hint: 'It zooms to the moon' },
  { id: 'sticker-rainbow', icon: '🌈', name: 'Rainbow', hint: 'It appears after rain' },
  { id: 'sticker-strawberry', icon: '🍓', name: 'Strawberry', hint: 'A sweet red berry' },
  { id: 'sticker-cupcake', icon: '🧁', name: 'Cupcake', hint: 'A tiny cake with a swirl' },
  { id: 'sticker-whale', icon: '🐳', name: 'Whale', hint: 'The biggest swimmer' },
  { id: 'sticker-owl', icon: '🦉', name: 'Owl', hint: 'It hoots at night' },
  { id: 'sticker-fox', icon: '🦊', name: 'Fox', hint: 'Orange with a bushy tail' },
  { id: 'sticker-panda', icon: '🐼', name: 'Panda', hint: 'Black and white and cuddly' },
  { id: 'sticker-penguin', icon: '🐧', name: 'Penguin', hint: 'It waddles on the ice' },
  { id: 'sticker-butterfly', icon: '🦋', name: 'Butterfly', hint: 'Wings like a painting' },
  { id: 'sticker-sunflower', icon: '🌻', name: 'Sunflower', hint: 'A flower taller than you' },
  { id: 'sticker-mushroom', icon: '🍄', name: 'Mushroom', hint: 'A tiny umbrella in the grass' },
  { id: 'sticker-castle', icon: '🏰', name: 'Castle', hint: 'Tall towers and flags' },
  { id: 'sticker-train', icon: '🚂', name: 'Train', hint: 'Choo choo, down the track' },
  { id: 'sticker-balloon', icon: '🎈', name: 'Balloon', hint: 'It floats up, up, up' },
  { id: 'sticker-kite', icon: '🪁', name: 'Kite', hint: 'It dances in the wind' },
  { id: 'sticker-guitar', icon: '🎸', name: 'Guitar', hint: 'Strum, strum, sing along' },
  { id: 'sticker-drum', icon: '🥁', name: 'Drum', hint: 'Boom boom, tap the beat' },
  { id: 'sticker-ball', icon: '⚽', name: 'Football', hint: 'Kick it into the goal' },
  { id: 'sticker-crown', icon: '👑', name: 'Crown', hint: 'Fit for royalty' },
  { id: 'sticker-gem', icon: '💎', name: 'Gem', hint: 'It sparkles in the light' },
  { id: 'sticker-star', icon: '⭐', name: 'Star', hint: 'It twinkles at night' },
  { id: 'sticker-moon', icon: '🌙', name: 'Moon', hint: 'It glows while you sleep' },
  { id: 'sticker-sun', icon: '☀️', name: 'Sun', hint: 'Warm and bright all day' },
].map((s) => Object.freeze({ ...s, silhouette: s.icon })));

const STICKER_BY_ID = new Map(STICKERS.map((s) => [s.id, s]));
export const stickerById = (id) => STICKER_BY_ID.get(id) ?? null;

// Props are collectable toys the present can give (the app may show them
// beside the pet; owning one is recorded either way).
export const PROPS = Object.freeze([
  { id: 'prop-teddy', icon: '🧸', name: 'Teddy bear' },
  { id: 'prop-umbrella', icon: '☂️', name: 'Umbrella' },
  { id: 'prop-plant', icon: '🪴', name: 'Little plant' },
  { id: 'prop-book', icon: '📖', name: 'Story book' },
  { id: 'prop-telescope', icon: '🔭', name: 'Telescope' },
  { id: 'prop-skateboard', icon: '🛹', name: 'Skateboard' },
  { id: 'prop-boat', icon: '⛵', name: 'Toy boat' },
  { id: 'prop-bubbles', icon: '🫧', name: 'Bubble wand' },
].map((p) => Object.freeze(p)));

const PROP_BY_ID = new Map(PROPS.map((p) => [p.id, p]));
export const propById = (id) => PROP_BY_ID.get(id) ?? null;

// ---------- 3. Stars wallet & wardrobe unlocks ----------

// Unlock price in stars for every wardrobe item id in games.js WARDROBE.
// Price 0 = a starter item every profile owns from the beginning, so
// dressing up is never fully locked. Prices stay small: a few days of
// prompts and quests buys anything.
export const WARDROBE_PRICES = Object.freeze({
  partyhat: 5,
  crown: 25,
  tophat: 15,
  cap: 0,
  wizard: 20,
  flower: 8,
  shades: 0,
  round: 10,
  rosy: 12,
  bow: 0,
  scarf: 8,
  beads: 12,
  cape: 20,
  medal: 15,
});

export const WARDROBE_IDS = Object.freeze(Object.keys(WARDROBE_PRICES));
export const FREE_WARDROBE_IDS = Object.freeze(
  WARDROBE_IDS.filter((id) => WARDROBE_PRICES[id] === 0),
);

// Everything the daily present can contain: every sticker, every wardrobe
// item and every prop, one flat pool, equally likely.
export const PRESENT_POOL = Object.freeze([
  ...STICKERS.map((s) => Object.freeze({ kind: 'sticker', id: s.id, icon: s.icon, name: s.name })),
  ...WARDROBE_IDS.map((id) => Object.freeze({ kind: 'outfit', id, icon: '👗', name: id })),
  ...PROPS.map((p) => Object.freeze({ kind: 'prop', id: p.id, icon: p.icon, name: p.name })),
]);

// What today's present holds (a preview — claiming is claimDailyPresent).
// Same local date => same present. Note the outfit entries carry the
// wardrobe id as `name`; the app already knows each item's icon/label.
export function dailyPresent(date = new Date(), random) {
  const key = dayOrToday(date);
  const rng = rngFor('present', key, random);
  const index = Math.min(PRESENT_POOL.length - 1, Math.floor(rng() * PRESENT_POOL.length));
  return { date: key, ...PRESENT_POOL[index] };
}

// ---------- 4. Gentle daily quests ----------

export const QUEST_ACTIONS = Object.freeze(['feed', 'play', 'talk', 'bath', 'dress']);

// Quest definitions. `action` is the event the app feeds in (see the
// integration notes); `target` is how many times; `stars` is the reward.
export const QUESTS = Object.freeze([
  { id: 'quest-feed-1', action: 'feed', target: 1, stars: 3, icon: '🍽️', text: 'Feed your pet', say: 'Yum! Thank you for feeding me!' },
  { id: 'quest-feed-2', action: 'feed', target: 2, stars: 5, icon: '🍎', text: 'Feed your pet 2 times', say: 'Two yummy snacks! I feel full and happy!' },
  { id: 'quest-play-1', action: 'play', target: 1, stars: 4, icon: '🎮', text: 'Play a game', say: 'That game was so much fun!' },
  { id: 'quest-play-2', action: 'play', target: 2, stars: 6, icon: '🏆', text: 'Play 2 games', say: 'Two games today! You are a star player!' },
  { id: 'quest-talk-2', action: 'talk', target: 2, stars: 3, icon: '💬', text: 'Talk to your pet 2 times', say: 'I love it when you talk to me!' },
  { id: 'quest-talk-3', action: 'talk', target: 3, stars: 5, icon: '🗣️', text: 'Talk to your pet 3 times', say: 'So much chatting! My ears are happy!' },
  { id: 'quest-bath-1', action: 'bath', target: 1, stars: 4, icon: '🛁', text: 'Give your pet a bath', say: 'Splish splash! I am squeaky clean!' },
  { id: 'quest-dress-1', action: 'dress', target: 1, stars: 3, icon: '👗', text: 'Dress up your pet', say: 'Ta-da! How do I look?' },
  { id: 'quest-dress-2', action: 'dress', target: 2, stars: 5, icon: '🎩', text: 'Try on 2 outfits', say: 'Two outfits! I feel so fancy!' },
].map((q) => Object.freeze(q)));

const QUEST_BY_ID = new Map(QUESTS.map((q) => [q.id, q]));
export const questById = (id) => QUEST_BY_ID.get(id) ?? null;

// Today's three quests: three different actions, one quest each, seeded
// by the local date. A new day simply offers a fresh three — yesterday's
// unfinished quests vanish quietly, with nothing lost.
export function dailyQuests(date = new Date(), random) {
  const key = dayOrToday(date);
  const rng = rngFor('quests', key, random);
  return pickDistinct(QUEST_ACTIONS, 3, rng).map((action) => {
    const forAction = QUESTS.filter((q) => q.action === action);
    return forAction[Math.min(forAction.length - 1, Math.floor(rng() * forAction.length))];
  });
}

// ---------- Profile shape, sanitising, parse/serialise ----------

export function createProfile() {
  return {
    version: PROFILE_VERSION,
    stars: 0,
    stickers: [],
    props: [],
    unlocked: [...FREE_WARDROBE_IDS],
    lastPresentDate: null,
    prompts: { date: null, done: [] },
    quests: { date: null, progress: {}, claimed: [] },
    totals: { presentsClaimed: 0, promptsDone: 0, questsDone: 0, starsEarned: 0, starsSpent: 0 },
  };
}

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const cleanCount = (v, max = MAX_STARS) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.floor(n))) : 0;
};
const cleanIds = (v, known) => {
  if (!Array.isArray(v)) return [];
  const seen = new Set();
  const out = [];
  for (const id of v) {
    if (typeof id === 'string' && known.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
};

// Heal any persisted value into a valid profile: unknown ids dropped,
// duplicates removed, counts clamped, free wardrobe items always owned,
// claimed quests made consistent with their progress. Never throws, and
// a profile from a newer/older version still salvages its known fields.
export function sanitizeProfile(raw) {
  const profile = createProfile();
  if (!isPlainObject(raw)) return profile;

  profile.stars = cleanCount(raw.stars);
  profile.stickers = cleanIds(raw.stickers, STICKER_BY_ID);
  profile.props = cleanIds(raw.props, PROP_BY_ID);
  profile.unlocked = cleanIds(raw.unlocked, new Set(WARDROBE_IDS));
  for (const id of FREE_WARDROBE_IDS) {
    if (!profile.unlocked.includes(id)) profile.unlocked.push(id);
  }
  profile.lastPresentDate = dateKey(raw.lastPresentDate);

  if (isPlainObject(raw.prompts)) {
    profile.prompts = {
      date: dateKey(raw.prompts.date),
      done: cleanIds(raw.prompts.done, PROMPT_BY_ID),
    };
    if (!profile.prompts.date) profile.prompts.done = [];
  }

  if (isPlainObject(raw.quests)) {
    const progress = {};
    if (isPlainObject(raw.quests.progress)) {
      for (const [id, count] of Object.entries(raw.quests.progress)) {
        const quest = QUEST_BY_ID.get(id);
        if (quest) progress[id] = cleanCount(count, quest.target);
      }
    }
    const claimed = cleanIds(raw.quests.claimed, QUEST_BY_ID);
    // A claimed quest must have been finished: repair its progress.
    for (const id of claimed) progress[id] = QUEST_BY_ID.get(id).target;
    profile.quests = {
      date: dateKey(raw.quests.date),
      progress: dateKey(raw.quests.date) ? progress : {},
      claimed: dateKey(raw.quests.date) ? claimed : [],
    };
  }

  if (isPlainObject(raw.totals)) {
    for (const key of Object.keys(profile.totals)) {
      profile.totals[key] = cleanCount(raw.totals[key], Number.MAX_SAFE_INTEGER);
    }
  }
  return profile;
}

// Parse a stored JSON string (or null/garbage) into a healed profile.
export function parseProfile(raw) {
  if (typeof raw !== 'string' || raw === '') return createProfile();
  try {
    return sanitizeProfile(JSON.parse(raw));
  } catch {
    return createProfile();
  }
}

// Serialise for storage; sanitises first so only valid state is ever saved.
export function serializeProfile(profile) {
  return JSON.stringify(sanitizeProfile(profile));
}

// Internal: a healed deep copy to mutate and return.
const clone = (profile) => sanitizeProfile(profile);

// ---------- Stars wallet ----------

const cleanAmount = (amount) => {
  const n = Number(amount);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

// Add stars. Invalid amounts (zero, negative, NaN, text) earn nothing.
// Returns { profile, earned, balance }; `earned` is what actually landed
// after the per-call and balance ceilings.
export function earnStars(profile, amount) {
  const next = clone(profile);
  const wanted = Math.min(cleanAmount(amount), MAX_EARN);
  const earned = Math.min(wanted, MAX_STARS - next.stars);
  next.stars += earned;
  next.totals.starsEarned += earned;
  return { profile: next, earned, balance: next.stars };
}

// Spend stars; never goes negative. If the balance cannot cover it (or the
// amount is invalid) nothing changes and `spent` is false.
export function spendStars(profile, amount) {
  const next = clone(profile);
  const cost = cleanAmount(amount);
  if (cost === 0 || cost > next.stars) {
    return { profile: next, spent: false, balance: next.stars };
  }
  next.stars -= cost;
  next.totals.starsSpent += cost;
  return { profile: next, spent: true, balance: next.stars };
}

export function isUnlocked(profile, wardrobeId) {
  return Object.hasOwn(WARDROBE_PRICES, wardrobeId)
    && (WARDROBE_PRICES[wardrobeId] === 0 || clone(profile).unlocked.includes(wardrobeId));
}

// Buy a wardrobe unlock with stars.
// reason: 'bought' | 'already-owned' | 'not-enough-stars' | 'unknown-item'
export function buyWardrobeItem(profile, wardrobeId) {
  const next = clone(profile);
  if (!Object.hasOwn(WARDROBE_PRICES, wardrobeId)) {
    return { profile: next, ok: false, reason: 'unknown-item', price: null, balance: next.stars };
  }
  const price = WARDROBE_PRICES[wardrobeId];
  if (next.unlocked.includes(wardrobeId)) {
    return { profile: next, ok: false, reason: 'already-owned', price, balance: next.stars };
  }
  if (price > next.stars) {
    return { profile: next, ok: false, reason: 'not-enough-stars', price, balance: next.stars };
  }
  next.stars -= price;
  next.totals.starsSpent += price;
  next.unlocked.push(wardrobeId);
  return { profile: next, ok: true, reason: 'bought', price, balance: next.stars };
}

// ---------- Daily present claiming & sticker album ----------

const ownsPresent = (profile, item) => (
  item.kind === 'sticker' ? profile.stickers.includes(item.id)
    : item.kind === 'prop' ? profile.props.includes(item.id)
      : profile.unlocked.includes(item.id)
);

// Claim today's present. Guaranteed: every day has one, it waits all day,
// and missing a day costs nothing (tomorrow simply has its own). Claiming
// twice in one day is a gentle no-op. A duplicate of something already
// owned turns into stars instead, so the present is never a dud.
// Returns { profile, reward, alreadyClaimed } where reward is
// { date, kind, id, icon, name, duplicate, starsAwarded } or null.
export function claimDailyPresent(profile, date = new Date(), random) {
  const next = clone(profile);
  const key = dayOrToday(date);
  if (next.lastPresentDate === key) {
    return { profile: next, reward: null, alreadyClaimed: true };
  }
  const item = dailyPresent(key, random);
  const duplicate = ownsPresent(next, item);
  let starsAwarded = 0;
  if (duplicate) {
    starsAwarded = Math.min(STAR_AWARDS.duplicatePresent, MAX_STARS - next.stars);
    next.stars += starsAwarded;
    next.totals.starsEarned += starsAwarded;
  } else if (item.kind === 'sticker') {
    next.stickers.push(item.id);
  } else if (item.kind === 'prop') {
    next.props.push(item.id);
  } else {
    next.unlocked.push(item.id);
  }
  next.lastPresentDate = key;
  next.totals.presentsClaimed += 1;
  return {
    profile: next,
    reward: { ...item, duplicate, starsAwarded },
    alreadyClaimed: false,
  };
}

// Has today's present been claimed already? (For showing/hiding the gift.)
export function presentClaimed(profile, date = new Date()) {
  return clone(profile).lastPresentDate === dayOrToday(date);
}

// The album as the UI should draw it: all 24 slots in order, collected
// ones showing their sticker, the rest their silhouette and hint.
export function stickerAlbum(profile) {
  const owned = new Set(clone(profile).stickers);
  return STICKERS.map((s) => ({
    ...s,
    owned: owned.has(s.id),
    displayIcon: owned.has(s.id) ? s.icon : s.silhouette,
  }));
}

// ---------- Prompt completion ----------

// Mark one of today's cards done, awarding stars once per card per day.
// Cards that are not in today's three, or already done, are a no-op.
// Returns { profile, awarded, doneIds } (doneIds = today's finished cards).
export function completePrompt(profile, promptId, date = new Date(), random) {
  const next = clone(profile);
  const key = dayOrToday(date);
  if (next.prompts.date !== key) next.prompts = { date: key, done: [] };
  const isTodays = dailyPrompts(key, random).some((p) => p.id === promptId);
  if (!isTodays || next.prompts.done.includes(promptId)) {
    return { profile: next, awarded: 0, doneIds: [...next.prompts.done] };
  }
  next.prompts.done.push(promptId);
  const awarded = Math.min(STAR_AWARDS.prompt, MAX_STARS - next.stars);
  next.stars += awarded;
  next.totals.starsEarned += awarded;
  next.totals.promptsDone += 1;
  return { profile: next, awarded, doneIds: [...next.prompts.done] };
}

// Today's cards with their done state, for rendering.
export function promptStatus(profile, date = new Date(), random) {
  const next = clone(profile);
  const key = dayOrToday(date);
  const done = next.prompts.date === key ? next.prompts.done : [];
  return dailyPrompts(key, random).map((p) => ({ ...p, done: done.includes(p.id) }));
}

// ---------- Quest progress ----------

// Today's quests with progress, for rendering. Pure view: a profile whose
// quest state is from another day simply shows a fresh three at zero.
export function questStatus(profile, date = new Date(), random) {
  const next = clone(profile);
  const key = dayOrToday(date);
  const fresh = next.quests.date !== key;
  return dailyQuests(key, random).map((quest) => {
    const progress = fresh ? 0 : Math.min(quest.target, next.quests.progress[quest.id] ?? 0);
    return {
      ...quest,
      progress,
      done: progress >= quest.target,
      claimed: !fresh && next.quests.claimed.includes(quest.id),
    };
  });
}

// Feed one app action into today's quests. `action` is one of
// QUEST_ACTIONS ('feed' | 'play' | 'talk' | 'bath' | 'dress'); anything
// else is ignored. Finishing a quest awards its stars immediately, once.
// Returns { profile, quests, completedIds, starsAwarded } where `quests`
// is the same view as questStatus after the event.
export function recordQuestEvent(profile, action, date = new Date(), amount = 1, random) {
  const next = clone(profile);
  const key = dayOrToday(date);
  if (next.quests.date !== key) next.quests = { date: key, progress: {}, claimed: [] };

  const completedIds = [];
  let starsAwarded = 0;
  const step = cleanAmount(amount);
  if (step > 0 && QUEST_ACTIONS.includes(action)) {
    for (const quest of dailyQuests(key, random)) {
      if (quest.action !== action || next.quests.claimed.includes(quest.id)) continue;
      const progress = Math.min(
        quest.target,
        (next.quests.progress[quest.id] ?? 0) + step,
      );
      next.quests.progress[quest.id] = progress;
      if (progress >= quest.target) {
        next.quests.claimed.push(quest.id);
        const awarded = Math.min(quest.stars, MAX_STARS - next.stars);
        next.stars += awarded;
        next.totals.starsEarned += awarded;
        next.totals.questsDone += 1;
        starsAwarded += awarded;
        completedIds.push(quest.id);
      }
    }
  }
  return { profile: next, quests: questStatus(next, key, random), completedIds, starsAwarded };
}
