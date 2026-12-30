import test from 'node:test';
import assert from 'node:assert/strict';
import { WARDROBE } from '../js/games.js';
import {
  STORAGE_KEY, PROFILE_VERSION, STAR_AWARDS,
  dateKey, seededRandom,
  PROMPT_CATEGORIES, PROMPTS, promptById, dailyPrompts,
  STICKERS, stickerById, PROPS, propById, PRESENT_POOL, dailyPresent,
  WARDROBE_PRICES, WARDROBE_IDS, FREE_WARDROBE_IDS,
  QUEST_ACTIONS, QUESTS, questById, dailyQuests,
  createProfile, sanitizeProfile, parseProfile, serializeProfile,
  earnStars, spendStars, isUnlocked, buyWardrobeItem,
  claimDailyPresent, presentClaimed, stickerAlbum,
  completePrompt, promptStatus, questStatus, recordQuestEvent,
} from '../js/progress.js';

const DAY = '2026-01-05';
const NEXT_DAY = '2026-01-06';

const deepFreeze = (v) => {
  if (v && typeof v === 'object') {
    for (const child of Object.values(v)) deepFreeze(child);
    Object.freeze(v);
  }
  return v;
};

// First date in 2026 whose present is of the wanted kind (deterministic).
function dateWithPresentKind(kind) {
  for (let i = 0; i < 365; i++) {
    const d = new Date(2026, 0, 1 + i);
    if (dailyPresent(d).kind === kind) return dateKey(d);
  }
  throw new Error(`no ${kind} present in 2026`);
}

function* daysOf2026() {
  for (let i = 0; i < 365; i++) yield dateKey(new Date(2026, 0, 1 + i));
}

// ---------- Dates & seeded randomness ----------

test('dateKey normalises Dates, strings and timestamps to the local day', () => {
  assert.equal(dateKey('2026-01-05'), '2026-01-05');
  assert.equal(dateKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(dateKey(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
  assert.equal(dateKey(new Date(2026, 11, 31, 12).getTime()), '2026-12-31');
  assert.equal(dateKey(' 2026-02-28 '), '2026-02-28');
});

test('dateKey rejects garbage and impossible dates instead of guessing', () => {
  assert.match(dateKey(), /^\d{4}-\d{2}-\d{2}$/, 'no argument means today');
  assert.match(dateKey(undefined), /^\d{4}-\d{2}-\d{2}$/);
  for (const bad of [null, true, {}, [], '', 'hello', '2026/01/05',
    '2026-13-01', '2026-02-30', '2026-00-10', '2026-01-32', NaN, Infinity,
    new Date('nonsense')]) {
    assert.equal(dateKey(bad), null, String(bad));
  }
});

test('seededRandom is deterministic, in range, and seed-sensitive', () => {
  const a = seededRandom('prompts:2026-01-05');
  const b = seededRandom('prompts:2026-01-05');
  const seqA = Array.from({ length: 20 }, () => a());
  assert.deepEqual(seqA, Array.from({ length: 20 }, () => b()));
  assert.ok(seqA.every((n) => n >= 0 && n < 1));
  const c = seededRandom('prompts:2026-01-06');
  assert.notDeepEqual(seqA, Array.from({ length: 20 }, () => c()));
});

// ---------- Picture prompts ----------

test('there are 30+ original prompts, balanced across the four categories', () => {
  assert.ok(PROMPTS.length >= 30, `${PROMPTS.length} prompts`);
  assert.deepEqual([...PROMPT_CATEGORIES], ['talk', 'poke', 'dance', 'care']);
  for (const category of PROMPT_CATEGORIES) {
    const inCategory = PROMPTS.filter((p) => p.category === category);
    assert.ok(inCategory.length >= 5, `${category}: ${inCategory.length}`);
  }
  assert.equal(new Set(PROMPTS.map((p) => p.id)).size, PROMPTS.length, 'unique ids');
});

test('every prompt has an icon, short card text and a spoken line', () => {
  for (const p of PROMPTS) {
    assert.ok(p.icon && typeof p.icon === 'string', p.id);
    assert.ok(p.text.length >= 3 && p.text.length <= 30, `${p.id} text: ${p.text}`);
    assert.ok(p.say.length >= 5 && p.say.length <= 80, `${p.id} say: ${p.say}`);
    assert.ok(PROMPT_CATEGORIES.includes(p.category), p.id);
    assert.equal(promptById(p.id), p);
  }
  assert.equal(promptById('nope'), null);
  assert.equal(promptById(null), null);
});

test('no prompt asks for personal information or dares a child', () => {
  const banned = /\b(name|age|how old|address|school|photo|selfie|where do you live|family|mum|mom|dad|parent|secret|password|stranger|dare)\b/i;
  for (const p of PROMPTS) {
    assert.doesNotMatch(`${p.text} ${p.say}`, banned, p.id);
  }
});

test('no copy anywhere uses FOMO, streaks or countdown pressure', () => {
  const banned = /hurry|miss out|don't miss|streak|only today|last chance|expires|running out|before it's gone/i;
  const copy = [
    ...PROMPTS.flatMap((p) => [p.text, p.say]),
    ...QUESTS.flatMap((q) => [q.text, q.say]),
    ...STICKERS.flatMap((s) => [s.name, s.hint]),
    ...PROPS.map((p) => p.name),
  ];
  for (const line of copy) assert.doesNotMatch(line, banned, line);
});

test('dailyPrompts gives three cards from three different categories', () => {
  for (const day of daysOf2026()) {
    const cards = dailyPrompts(day);
    assert.equal(cards.length, 3, day);
    assert.equal(new Set(cards.map((c) => c.id)).size, 3, day);
    assert.equal(new Set(cards.map((c) => c.category)).size, 3, day);
  }
});

test('dailyPrompts is deterministic per local date, however the date arrives', () => {
  const byString = dailyPrompts(DAY).map((p) => p.id);
  assert.deepEqual(dailyPrompts(DAY).map((p) => p.id), byString);
  assert.deepEqual(dailyPrompts(new Date(2026, 0, 5, 9, 30)).map((p) => p.id), byString);
  assert.deepEqual(dailyPrompts(new Date(2026, 0, 5, 23, 59)).map((p) => p.id), byString);
});

test('dailyPrompts varies across the year and uses most of the deck', () => {
  const seen = new Set();
  const days = new Set();
  for (const day of daysOf2026()) {
    const ids = dailyPrompts(day).map((p) => p.id);
    ids.forEach((id) => seen.add(id));
    days.add(ids.join(','));
  }
  assert.ok(seen.size >= 30, `only ${seen.size} prompts ever appear`);
  assert.ok(days.size > 100, `only ${days.size} distinct days`);
});

test('dailyPrompts honours an injected random source', () => {
  const stub = () => 0; // always pick the first remaining option
  const cards = dailyPrompts(DAY, stub);
  assert.deepEqual(cards.map((c) => c.category), ['talk', 'poke', 'dance']);
  assert.deepEqual(cards.map((c) => c.id), ['talk-hello', 'poke-belly', 'dance-wiggle']);
});

// ---------- Stickers, props, present pool ----------

test('the album has exactly 24 stickers, each with a silhouette and hint', () => {
  assert.equal(STICKERS.length, 24);
  assert.equal(new Set(STICKERS.map((s) => s.id)).size, 24);
  for (const s of STICKERS) {
    assert.ok(s.icon && s.name && s.hint, s.id);
    assert.ok(s.silhouette, `${s.id} silhouette`);
    assert.equal(stickerById(s.id), s);
  }
  assert.equal(stickerById('sticker-nope'), null);
});

test('props are defined and lookable-up', () => {
  assert.ok(PROPS.length >= 6);
  assert.equal(new Set(PROPS.map((p) => p.id)).size, PROPS.length);
  for (const p of PROPS) {
    assert.ok(p.icon && p.name, p.id);
    assert.equal(propById(p.id), p);
  }
  assert.equal(propById('prop-nope'), null);
});

test('the present pool covers every sticker, outfit and prop exactly once', () => {
  const keys = PRESENT_POOL.map((i) => `${i.kind}:${i.id}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(PRESENT_POOL.filter((i) => i.kind === 'sticker').length, STICKERS.length);
  assert.equal(PRESENT_POOL.filter((i) => i.kind === 'outfit').length, WARDROBE_IDS.length);
  assert.equal(PRESENT_POOL.filter((i) => i.kind === 'prop').length, PROPS.length);
});

test('dailyPresent is deterministic and reaches every kind over a year', () => {
  assert.deepEqual(dailyPresent(DAY), dailyPresent(new Date(2026, 0, 5, 18)));
  assert.equal(dailyPresent(DAY).date, DAY);
  const kinds = new Set();
  const ids = new Set();
  for (const day of daysOf2026()) {
    const present = dailyPresent(day);
    kinds.add(present.kind);
    ids.add(`${present.kind}:${present.id}`);
    assert.ok(PRESENT_POOL.some((i) => i.kind === present.kind && i.id === present.id));
  }
  assert.deepEqual([...kinds].sort(), ['outfit', 'prop', 'sticker']);
  assert.ok(ids.size >= 30, `only ${ids.size} distinct presents in a year`);
});

test('dailyPresent honours an injected random source', () => {
  assert.equal(dailyPresent(DAY, () => 0).id, PRESENT_POOL[0].id);
  assert.equal(dailyPresent(DAY, () => 0.999999).id, PRESENT_POOL.at(-1).id);
});

// ---------- Wardrobe prices ----------

test('every wardrobe item in games.js has a gentle star price', () => {
  const wardrobeIds = Object.values(WARDROBE).flat().map((item) => item.id);
  assert.deepEqual([...WARDROBE_IDS].sort(), [...wardrobeIds].sort());
  for (const id of wardrobeIds) {
    const price = WARDROBE_PRICES[id];
    assert.ok(Number.isInteger(price) && price >= 0 && price <= 30, `${id}: ${price}`);
  }
  assert.ok(FREE_WARDROBE_IDS.length >= 1, 'some starter items are free');
});

// ---------- Profile shape & sanitising ----------

test('a fresh profile has the versioned shape and free starter items', () => {
  const profile = createProfile();
  assert.equal(profile.version, PROFILE_VERSION);
  assert.equal(profile.stars, 0);
  assert.deepEqual(profile.stickers, []);
  assert.deepEqual(profile.props, []);
  assert.deepEqual([...profile.unlocked].sort(), [...FREE_WARDROBE_IDS].sort());
  assert.equal(profile.lastPresentDate, null);
  assert.deepEqual(profile.prompts, { date: null, done: [] });
  assert.deepEqual(profile.quests, { date: null, progress: {}, claimed: [] });
  assert.deepEqual(profile.totals, {
    presentsClaimed: 0, promptsDone: 0, questsDone: 0, starsEarned: 0, starsSpent: 0,
  });
  assert.match(STORAGE_KEY, /progress/);
});

test('sanitizeProfile heals non-objects into a fresh profile', () => {
  for (const raw of [null, undefined, 42, 'stars!', true, [], [1, 2]]) {
    assert.deepEqual(sanitizeProfile(raw), createProfile(), String(raw));
  }
});

test('sanitizeProfile clamps stars and drops unknown or duplicate ids', () => {
  const healed = sanitizeProfile({
    version: PROFILE_VERSION,
    stars: -50,
    stickers: ['sticker-owl', 'sticker-owl', 'sticker-hacked', 7, null],
    props: ['prop-teddy', 'prop-nope'],
    unlocked: ['crown', 'crown', 'jetpack'],
    lastPresentDate: 'not-a-date',
  });
  assert.equal(healed.stars, 0);
  assert.deepEqual(healed.stickers, ['sticker-owl']);
  assert.deepEqual(healed.props, ['prop-teddy']);
  assert.ok(healed.unlocked.includes('crown'));
  assert.ok(!healed.unlocked.includes('jetpack'));
  for (const id of FREE_WARDROBE_IDS) assert.ok(healed.unlocked.includes(id));
  assert.equal(healed.lastPresentDate, null);

  assert.equal(sanitizeProfile({ stars: 1e12 }).stars, 9999);
  assert.equal(sanitizeProfile({ stars: 12.9 }).stars, 12);
  assert.equal(sanitizeProfile({ stars: 'lots' }).stars, 0);
  assert.equal(sanitizeProfile({ stars: NaN }).stars, 0);
});

test('sanitizeProfile repairs prompt and quest state', () => {
  const healed = sanitizeProfile({
    prompts: { date: '2026-02-30', done: ['talk-hello'] },
    quests: {
      date: DAY,
      progress: { 'quest-feed-1': 99, 'quest-nope': 3, 'quest-play-1': -2 },
      claimed: ['quest-talk-2', 'quest-talk-2', 'quest-nope'],
    },
    totals: { presentsClaimed: 3, promptsDone: -1, questsDone: 'x', starsEarned: 40.7 },
  });
  assert.deepEqual(healed.prompts, { date: null, done: [] });
  assert.equal(healed.quests.progress['quest-feed-1'], 1, 'clamped to target');
  assert.equal(healed.quests.progress['quest-play-1'], 0);
  assert.ok(!('quest-nope' in healed.quests.progress));
  assert.deepEqual(healed.quests.claimed, ['quest-talk-2']);
  assert.equal(healed.quests.progress['quest-talk-2'], 2, 'claimed implies finished');
  assert.equal(healed.totals.presentsClaimed, 3);
  assert.equal(healed.totals.promptsDone, 0);
  assert.equal(healed.totals.questsDone, 0);
  assert.equal(healed.totals.starsEarned, 40);
});

test('sanitizeProfile drops dateless quest/prompt progress and salvages other versions', () => {
  const healed = sanitizeProfile({
    version: 99,
    stars: 17,
    stickers: ['sticker-moon'],
    quests: { date: null, progress: { 'quest-feed-1': 1 }, claimed: ['quest-feed-1'] },
  });
  assert.equal(healed.version, PROFILE_VERSION);
  assert.equal(healed.stars, 17);
  assert.deepEqual(healed.stickers, ['sticker-moon']);
  assert.deepEqual(healed.quests, { date: null, progress: {}, claimed: [] });
});

test('parse/serialise round-trips and never throws on garbage', () => {
  const { profile } = earnStars(createProfile(), 23);
  assert.deepEqual(parseProfile(serializeProfile(profile)), sanitizeProfile(profile));
  for (const raw of [null, undefined, '', 'not json', '{broken', '42', '"text"', '[1]']) {
    assert.deepEqual(parseProfile(raw), createProfile(), String(raw));
  }
  // Serialising sanitises: junk in, valid JSON profile out.
  const saved = JSON.parse(serializeProfile({ stars: -5, stickers: ['bogus'] }));
  assert.equal(saved.stars, 0);
  assert.deepEqual(saved.stickers, []);
  assert.equal(saved.version, PROFILE_VERSION);
});

// ---------- Stars wallet ----------

test('earnStars adds stars, tracks totals and caps sensibly', () => {
  const start = createProfile();
  const { profile, earned, balance } = earnStars(start, 10);
  assert.equal(earned, 10);
  assert.equal(balance, 10);
  assert.equal(profile.stars, 10);
  assert.equal(profile.totals.starsEarned, 10);
  assert.equal(start.stars, 0, 'input untouched');

  assert.equal(earnStars(start, 7.9).earned, 7, 'floors fractional stars');
  assert.equal(earnStars(start, 100000).earned, 1000, 'per-call cap');
  const rich = { ...createProfile(), stars: 9995 };
  assert.equal(earnStars(rich, 100).earned, 4, 'balance ceiling');
  assert.equal(earnStars(rich, 100).balance, 9999);
});

test('earnStars ignores invalid amounts', () => {
  for (const amount of [0, -5, NaN, Infinity, 'ten', null, undefined, {}]) {
    const { profile, earned } = earnStars(createProfile(), amount);
    assert.equal(earned, 0, String(amount));
    assert.equal(profile.stars, 0);
  }
});

test('spendStars spends exactly, and never goes negative', () => {
  const start = earnStars(createProfile(), 20).profile;
  const spent = spendStars(start, 8);
  assert.equal(spent.spent, true);
  assert.equal(spent.balance, 12);
  assert.equal(spent.profile.totals.starsSpent, 8);
  assert.equal(start.stars, 20, 'input untouched');

  const tooMuch = spendStars(start, 21);
  assert.equal(tooMuch.spent, false);
  assert.equal(tooMuch.balance, 20);
  assert.equal(tooMuch.profile.totals.starsSpent, 0);

  assert.equal(spendStars(start, 20).balance, 0, 'spending everything is fine');
  for (const amount of [0, -1, NaN, 'x', null]) {
    assert.equal(spendStars(start, amount).spent, false, String(amount));
  }
});

test('buyWardrobeItem covers bought, owned, too dear and unknown', () => {
  const poor = createProfile();
  const dear = buyWardrobeItem(poor, 'crown');
  assert.deepEqual(
    { ok: dear.ok, reason: dear.reason, price: dear.price, balance: dear.balance },
    { ok: false, reason: 'not-enough-stars', price: WARDROBE_PRICES.crown, balance: 0 },
  );
  assert.ok(!isUnlocked(dear.profile, 'crown'));

  const rich = earnStars(createProfile(), 100).profile;
  const bought = buyWardrobeItem(rich, 'crown');
  assert.equal(bought.ok, true);
  assert.equal(bought.reason, 'bought');
  assert.equal(bought.balance, 100 - WARDROBE_PRICES.crown);
  assert.equal(bought.profile.totals.starsSpent, WARDROBE_PRICES.crown);
  assert.ok(isUnlocked(bought.profile, 'crown'));
  assert.ok(!isUnlocked(rich, 'crown'), 'input untouched');

  const again = buyWardrobeItem(bought.profile, 'crown');
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'already-owned');
  assert.equal(again.balance, bought.balance, 'no double charge');

  const free = buyWardrobeItem(poor, FREE_WARDROBE_IDS[0]);
  assert.equal(free.reason, 'already-owned', 'starter items are already owned');
  assert.ok(isUnlocked(poor, FREE_WARDROBE_IDS[0]));

  const unknown = buyWardrobeItem(rich, 'jetpack');
  assert.deepEqual(
    { ok: unknown.ok, reason: unknown.reason, price: unknown.price },
    { ok: false, reason: 'unknown-item', price: null },
  );
  assert.equal(isUnlocked(rich, 'jetpack'), false);
  assert.equal(isUnlocked(rich, 'toString'), false, 'prototype keys are not items');
});

// ---------- Daily present ----------

test('claiming the present grants it once per day, then waits for tomorrow', () => {
  const first = claimDailyPresent(createProfile(), DAY);
  assert.equal(first.alreadyClaimed, false);
  assert.equal(first.reward.date, DAY);
  assert.equal(first.reward.id, dailyPresent(DAY).id);
  assert.equal(first.reward.duplicate, false);
  assert.equal(first.profile.lastPresentDate, DAY);
  assert.equal(first.profile.totals.presentsClaimed, 1);
  assert.ok(presentClaimed(first.profile, DAY));
  assert.ok(!presentClaimed(first.profile, NEXT_DAY));

  const second = claimDailyPresent(first.profile, DAY);
  assert.equal(second.alreadyClaimed, true);
  assert.equal(second.reward, null);
  assert.deepEqual(second.profile, first.profile, 'second claim changes nothing');

  const tomorrow = claimDailyPresent(first.profile, NEXT_DAY);
  assert.equal(tomorrow.alreadyClaimed, false);
  assert.equal(tomorrow.profile.totals.presentsClaimed, 2);
});

test('missing days costs nothing: a present is always waiting', () => {
  const january = claimDailyPresent(createProfile(), '2026-01-01').profile;
  const muchLater = claimDailyPresent(january, '2026-03-15');
  assert.equal(muchLater.alreadyClaimed, false);
  assert.ok(muchLater.reward);
});

test('a new sticker, outfit or prop from the present is kept', () => {
  const stickerDay = dateWithPresentKind('sticker');
  const sticker = claimDailyPresent(createProfile(), stickerDay);
  assert.deepEqual(sticker.profile.stickers, [sticker.reward.id]);
  assert.equal(sticker.reward.starsAwarded, 0);

  const outfitDay = dateWithPresentKind('outfit');
  const outfit = claimDailyPresent(createProfile(), outfitDay);
  assert.ok(outfit.profile.unlocked.includes(outfit.reward.id));
  assert.ok(isUnlocked(outfit.profile, outfit.reward.id));

  const propDay = dateWithPresentKind('prop');
  const prop = claimDailyPresent(createProfile(), propDay);
  assert.deepEqual(prop.profile.props, [prop.reward.id]);
});

test('a duplicate present turns into stars instead of a dud', () => {
  for (const kind of ['sticker', 'outfit', 'prop']) {
    const day = dateWithPresentKind(kind);
    const item = dailyPresent(day);
    const owned = createProfile();
    if (kind === 'sticker') owned.stickers = [item.id];
    if (kind === 'prop') owned.props = [item.id];
    if (kind === 'outfit') owned.unlocked = [...owned.unlocked, item.id];

    const { profile, reward } = claimDailyPresent(owned, day);
    assert.equal(reward.duplicate, true, kind);
    assert.equal(reward.starsAwarded, STAR_AWARDS.duplicatePresent, kind);
    assert.equal(profile.stars, STAR_AWARDS.duplicatePresent, kind);
    assert.equal(profile.totals.starsEarned, STAR_AWARDS.duplicatePresent, kind);
    // And the item is still owned exactly once.
    const list = kind === 'sticker' ? profile.stickers
      : kind === 'prop' ? profile.props : profile.unlocked;
    assert.equal(list.filter((id) => id === item.id).length, 1, kind);
  }
});

test('stickerAlbum shows all 24 slots, silhouettes for the uncollected', () => {
  const empty = stickerAlbum(createProfile());
  assert.equal(empty.length, 24);
  assert.ok(empty.every((s) => !s.owned && s.displayIcon === s.silhouette && s.hint));

  const withOwl = { ...createProfile(), stickers: ['sticker-owl'] };
  const album = stickerAlbum(withOwl);
  const owl = album.find((s) => s.id === 'sticker-owl');
  assert.equal(owl.owned, true);
  assert.equal(owl.displayIcon, owl.icon);
  assert.equal(album.filter((s) => s.owned).length, 1);
});

// ---------- Prompt completion ----------

test('completing a card awards stars once per card per day', () => {
  const [card] = dailyPrompts(DAY);
  const first = completePrompt(createProfile(), card.id, DAY);
  assert.equal(first.awarded, STAR_AWARDS.prompt);
  assert.equal(first.profile.stars, STAR_AWARDS.prompt);
  assert.deepEqual(first.doneIds, [card.id]);
  assert.equal(first.profile.totals.promptsDone, 1);

  const again = completePrompt(first.profile, card.id, DAY);
  assert.equal(again.awarded, 0);
  assert.equal(again.profile.stars, STAR_AWARDS.prompt);
  assert.equal(again.profile.totals.promptsDone, 1);
});

test('only today\'s three cards can be completed', () => {
  const todays = new Set(dailyPrompts(DAY).map((p) => p.id));
  const notToday = PROMPTS.find((p) => !todays.has(p.id));
  const result = completePrompt(createProfile(), notToday.id, DAY);
  assert.equal(result.awarded, 0);
  assert.deepEqual(result.doneIds, []);
  assert.equal(completePrompt(createProfile(), 'bogus', DAY).awarded, 0);
});

test('promptStatus reflects today only; a new day starts fresh', () => {
  const [card] = dailyPrompts(DAY);
  const { profile } = completePrompt(createProfile(), card.id, DAY);
  const status = promptStatus(profile, DAY);
  assert.equal(status.length, 3);
  assert.equal(status.find((p) => p.id === card.id).done, true);
  assert.equal(status.filter((p) => p.done).length, 1);

  const tomorrow = promptStatus(profile, NEXT_DAY);
  assert.ok(tomorrow.every((p) => !p.done));
  // ...and yesterday's card can earn again if it comes up another day,
  // while lifetime totals keep counting.
  const [tomorrowCard] = dailyPrompts(NEXT_DAY);
  const done = completePrompt(profile, tomorrowCard.id, NEXT_DAY);
  assert.equal(done.awarded, STAR_AWARDS.prompt);
  assert.equal(done.profile.totals.promptsDone, 2);
});

// ---------- Quests ----------

test('quest definitions cover the five actions with sane targets and rewards', () => {
  assert.deepEqual([...QUEST_ACTIONS], ['feed', 'play', 'talk', 'bath', 'dress']);
  for (const action of QUEST_ACTIONS) {
    assert.ok(QUESTS.some((q) => q.action === action), action);
  }
  assert.equal(new Set(QUESTS.map((q) => q.id)).size, QUESTS.length);
  for (const q of QUESTS) {
    assert.ok(QUEST_ACTIONS.includes(q.action), q.id);
    assert.ok(Number.isInteger(q.target) && q.target >= 1 && q.target <= 3, q.id);
    assert.ok(Number.isInteger(q.stars) && q.stars >= 1, q.id);
    assert.ok(q.icon && q.text && q.say, q.id);
    assert.equal(questById(q.id), q);
  }
  assert.equal(questById('quest-nope'), null);
});

test('dailyQuests gives three quests for three different actions, deterministically', () => {
  for (const day of daysOf2026()) {
    const quests = dailyQuests(day);
    assert.equal(quests.length, 3, day);
    assert.equal(new Set(quests.map((q) => q.action)).size, 3, day);
  }
  assert.deepEqual(dailyQuests(DAY).map((q) => q.id), dailyQuests(new Date(2026, 0, 5, 20)).map((q) => q.id));
  const actionsSeen = new Set();
  for (const day of daysOf2026()) dailyQuests(day).forEach((q) => actionsSeen.add(q.action));
  assert.deepEqual([...actionsSeen].sort(), [...QUEST_ACTIONS].sort());
  assert.deepEqual(dailyQuests(DAY, () => 0).map((q) => q.action), ['feed', 'play', 'talk']);
});

test('feeding quest events progresses, completes and pays out exactly once', () => {
  const [quest] = dailyQuests(DAY);
  let profile = createProfile();
  let result;
  for (let i = 0; i < quest.target; i++) {
    result = recordQuestEvent(profile, quest.action, DAY);
    profile = result.profile;
    const view = result.quests.find((q) => q.id === quest.id);
    assert.equal(view.progress, i + 1);
    assert.equal(view.done, i + 1 === quest.target);
  }
  assert.deepEqual(result.completedIds, [quest.id]);
  assert.equal(result.starsAwarded, quest.stars);
  assert.equal(profile.stars, quest.stars);
  assert.equal(profile.totals.questsDone, 1);
  assert.equal(result.quests.find((q) => q.id === quest.id).claimed, true);

  const extra = recordQuestEvent(profile, quest.action, DAY);
  assert.deepEqual(extra.completedIds, []);
  assert.equal(extra.starsAwarded, 0);
  assert.equal(extra.profile.stars, quest.stars, 'no farming a finished quest');
});

test('only the matching quest progresses; unknown actions are ignored', () => {
  const quests = dailyQuests(DAY);
  const other = QUEST_ACTIONS.find((a) => !quests.some((q) => q.action === a));
  const ignored = recordQuestEvent(createProfile(), other, DAY);
  assert.ok(ignored.quests.every((q) => q.progress === 0));
  assert.equal(ignored.starsAwarded, 0);

  for (const bogus of ['sleep', '', null, undefined, 42]) {
    const result = recordQuestEvent(createProfile(), bogus, DAY);
    assert.ok(result.quests.every((q) => q.progress === 0), String(bogus));
  }

  const one = recordQuestEvent(createProfile(), quests[0].action, DAY);
  assert.equal(one.quests.filter((q) => q.progress > 0).length, 1);
});

test('quest progress can jump by amount but never past the target', () => {
  const [quest] = dailyQuests(DAY);
  const result = recordQuestEvent(createProfile(), quest.action, DAY, 99);
  const view = result.quests.find((q) => q.id === quest.id);
  assert.equal(view.progress, quest.target);
  assert.equal(result.starsAwarded, quest.stars);
  // Invalid amounts do nothing.
  for (const amount of [0, -2, NaN, 'x']) {
    const noop = recordQuestEvent(createProfile(), quest.action, DAY, amount);
    assert.ok(noop.quests.every((q) => q.progress === 0), String(amount));
  }
});

test('all three quests can be finished in a day for the sum of their stars', () => {
  let profile = createProfile();
  let expected = 0;
  for (const quest of dailyQuests(DAY)) {
    expected += quest.stars;
    profile = recordQuestEvent(profile, quest.action, DAY, quest.target).profile;
  }
  assert.equal(profile.stars, expected);
  assert.equal(profile.totals.questsDone, 3);
  assert.ok(questStatus(profile, DAY).every((q) => q.done && q.claimed));
});

test('a new day resets quest progress quietly, keeping stars and totals', () => {
  const [quest] = dailyQuests(DAY);
  const finished = recordQuestEvent(createProfile(), quest.action, DAY, quest.target).profile;
  assert.ok(finished.stars > 0);

  const tomorrow = questStatus(finished, NEXT_DAY);
  assert.ok(tomorrow.every((q) => q.progress === 0 && !q.done && !q.claimed));

  const [tomorrowQuest] = dailyQuests(NEXT_DAY);
  const progressed = recordQuestEvent(finished, tomorrowQuest.action, NEXT_DAY);
  assert.equal(progressed.profile.quests.date, NEXT_DAY);
  assert.equal(progressed.profile.totals.questsDone,
    1 + (tomorrowQuest.target === 1 ? 1 : 0));
  assert.ok(progressed.profile.stars >= finished.stars);
});

// ---------- Purity ----------

test('no operation mutates its input profile', () => {
  const [card] = dailyPrompts(DAY);
  const [quest] = dailyQuests(DAY);
  const frozen = deepFreeze(earnStars(createProfile(), 50).profile);
  const snapshot = serializeProfile(frozen);

  earnStars(frozen, 5);
  spendStars(frozen, 5);
  buyWardrobeItem(frozen, 'crown');
  claimDailyPresent(frozen, DAY);
  completePrompt(frozen, card.id, DAY);
  recordQuestEvent(frozen, quest.action, DAY);
  stickerAlbum(frozen);
  promptStatus(frozen, DAY);
  questStatus(frozen, DAY);
  sanitizeProfile(frozen);

  assert.equal(serializeProfile(frozen), snapshot);
});

test('operations tolerate a corrupt or missing profile by healing it', () => {
  for (const junk of [null, undefined, 42, 'junk', { stars: 'lots' }]) {
    assert.equal(earnStars(junk, 3).balance, 3);
    assert.equal(spendStars(junk, 3).spent, false);
    assert.ok(claimDailyPresent(junk, DAY).reward);
    assert.equal(questStatus(junk, DAY).length, 3);
    assert.equal(promptStatus(junk, DAY).length, 3);
    assert.equal(stickerAlbum(junk).length, 24);
  }
});

test('a whole day of progress adds up and survives a save/load round-trip', () => {
  let profile = createProfile();
  profile = claimDailyPresent(profile, DAY).profile;
  for (const card of dailyPrompts(DAY)) {
    profile = completePrompt(profile, card.id, DAY).profile;
  }
  for (const quest of dailyQuests(DAY)) {
    profile = recordQuestEvent(profile, quest.action, DAY, quest.target).profile;
  }
  const expected = (profile.totals.starsEarned);
  assert.equal(profile.stars, expected);
  assert.ok(profile.stars >= 3 * STAR_AWARDS.prompt);
  assert.deepEqual(parseProfile(serializeProfile(profile)), profile);
});
