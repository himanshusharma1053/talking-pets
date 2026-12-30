// Photo-booth / greeting-card studio, bedtime and accessibility: pure
// data and maths, no DOM, storage or network, so it is unit-testable in
// Node. features-ui.js owns the DOM/canvas element; app.js owns the
// parental gate that sharing must pass. Nothing here uploads anything:
// a card is drawn on-device and only leaves via a grown-up's share tap.

export const CARD_WIDTH = 900;
export const CARD_HEIGHT = 1125;
export const MAX_STICKERS = 4;

export const FRAMES = Object.freeze([
  { id: 'rainbow', label: 'Rainbow', emoji: '🌈', color: '#ff7ac3', accent: '#ffd93d', style: 'dots' },
  { id: 'sunshine', label: 'Sunshine', emoji: '☀️', color: '#ffb03a', accent: '#fff3c4', style: 'scallop' },
  { id: 'berry', label: 'Berry', emoji: '🍓', color: '#8e5bd6', accent: '#ffb3d9', style: 'stars' },
  { id: 'mint', label: 'Mint', emoji: '🌿', color: '#2fae72', accent: '#d8f7e3', style: 'plain' },
]);

export const BACKGROUNDS = Object.freeze([
  { id: 'sky', label: 'Sky', emoji: '☁️', top: '#aee3ff', bottom: '#e8f8ff', ground: '#b8e986' },
  { id: 'park', label: 'Park', emoji: '🌳', top: '#b7ecff', bottom: '#eaffea', ground: '#7ed957' },
  { id: 'sunset', label: 'Sunset', emoji: '🌇', top: '#ff9a8b', bottom: '#ffd9a0', ground: '#c97b5a' },
  { id: 'night', label: 'Night', emoji: '🌙', top: '#2b2a5e', bottom: '#565b9e', ground: '#383d68' },
  { id: 'party', label: 'Party', emoji: '🎉', top: '#ffe3f3', bottom: '#fff6d8', ground: '#ffc7e3' },
]);

export const STICKERS = Object.freeze([
  { id: 'star', label: 'Star', emoji: '⭐' },
  { id: 'heart', label: 'Heart', emoji: '💖' },
  { id: 'rainbow', label: 'Rainbow', emoji: '🌈' },
  { id: 'balloon', label: 'Balloon', emoji: '🎈' },
  { id: 'flower', label: 'Flower', emoji: '🌸' },
  { id: 'music', label: 'Music', emoji: '🎵' },
  { id: 'paw', label: 'Paw', emoji: '🐾' },
  { id: 'butterfly', label: 'Butterfly', emoji: '🦋' },
]);

export const CARD_TEXTS = Object.freeze([
  { id: 'hello', label: 'Hello!', text: 'Hello from {name}!' },
  { id: 'love', label: 'Love you', text: '{name} loves you!' },
  { id: 'birthday', label: 'Birthday', text: 'Happy birthday! Love, {name}' },
  { id: 'thankyou', label: 'Thank you', text: 'Thank you! Love, {name}' },
  { id: 'best', label: 'Best friends', text: '{name} is my best friend!' },
  { id: 'none', label: 'No words', text: '' },
]);

export const DEFAULT_SELECTION = Object.freeze({
  frame: 'rainbow', background: 'sky', stickers: Object.freeze(['star', 'heart']), text: 'hello',
});

const byId = (list, id, fallback) => list.find((item) => item.id === id) ?? fallback;

export function sanitiseSelection(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const stickers = Array.isArray(raw.stickers) ? raw.stickers : DEFAULT_SELECTION.stickers;
  return {
    frame: byId(FRAMES, raw.frame, FRAMES[0]).id,
    background: byId(BACKGROUNDS, raw.background, BACKGROUNDS[0]).id,
    stickers: [...new Set(stickers.filter((id) => STICKERS.some((s) => s.id === id)))].slice(0, MAX_STICKERS),
    text: byId(CARD_TEXTS, raw.text, CARD_TEXTS[0]).id,
  };
}

// Toggle one sticker, keeping the cap: adding past MAX_STICKERS drops the oldest.
export function toggleSticker(selection, stickerId) {
  const sel = sanitiseSelection(selection);
  if (!STICKERS.some((s) => s.id === stickerId)) return sel;
  sel.stickers = sel.stickers.includes(stickerId)
    ? sel.stickers.filter((id) => id !== stickerId)
    : [...sel.stickers, stickerId].slice(-MAX_STICKERS);
  return sel;
}

export function resolveCardText(textId, petName) {
  const name = String(petName ?? 'your pet').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 24) || 'your pet';
  return byId(CARD_TEXTS, textId, CARD_TEXTS[0]).text.replaceAll('{name}', name);
}

export function cardFilename(petName) {
  const slug = String(petName ?? 'pet').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pet';
  return `talking-pets-${slug}-card.png`;
}

// Geometry for a card of any size: photo window, words, sticker corners.
export function cardLayout(width = CARD_WIDTH, height = CARD_HEIGHT) {
  const w = Math.max(200, Number(width) || CARD_WIDTH);
  const h = Math.max(200, Number(height) || CARD_HEIGHT);
  const margin = Math.round(w * 0.07);
  const photo = { x: margin, y: Math.round(h * 0.06), w: w - margin * 2, h: Math.round(h * 0.68) };
  const slot = Math.round(w * 0.13);
  return {
    width: w, height: h, margin, photo,
    titleY: Math.round(h * 0.83),
    textY: Math.round(h * 0.915),
    stickerSlots: [
      { x: photo.x + slot * 0.6, y: photo.y + slot * 0.7, size: slot },
      { x: photo.x + photo.w - slot * 0.6, y: photo.y + slot * 0.7, size: slot },
      { x: photo.x + slot * 0.6, y: photo.y + photo.h - slot * 0.6, size: slot },
      { x: photo.x + photo.w - slot * 0.6, y: photo.y + photo.h - slot * 0.6, size: slot },
    ],
  };
}

function rounded(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function oval(ctx, cx, cy, rx, ry) {
  ctx.beginPath();
  if (typeof ctx.ellipse === 'function') ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  else ctx.arc(cx, cy, Math.min(rx, ry), 0, Math.PI * 2);
  ctx.fill();
}

// Draw the whole card. `image` is any drawable (canvas/img/bitmap) of the
// current pet, or null — then an emoji-free neutral silhouette (the same
// placeholder the stage shows while a pet loads) is the portrait, so a
// card always works even where a snapshot cannot be taken.
export function drawCard(ctx, { width = CARD_WIDTH, height = CARD_HEIGHT, selection, petName, image } = {}) {
  const sel = sanitiseSelection(selection);
  const frame = byId(FRAMES, sel.frame, FRAMES[0]);
  const bg = byId(BACKGROUNDS, sel.background, BACKGROUNDS[0]);
  const L = cardLayout(width, height);
  const { photo } = L;

  ctx.fillStyle = frame.color;
  ctx.fillRect(0, 0, L.width, L.height);
  // Deterministic frame decoration (no random: same card every redraw).
  ctx.fillStyle = frame.accent;
  const step = Math.round(L.width / 9);
  for (let i = 0; i < 9; i += 1) {
    const x = step * i + step / 2;
    for (const y of [L.margin / 2, L.height - L.margin / 2]) {
      ctx.beginPath();
      ctx.arc(x, y, frame.style === 'plain' ? 5 : 11, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const sky = typeof ctx.createLinearGradient === 'function'
    ? ctx.createLinearGradient(0, photo.y, 0, photo.y + photo.h) : null;
  if (sky) { sky.addColorStop(0, bg.top); sky.addColorStop(1, bg.bottom); }
  ctx.fillStyle = sky ?? bg.top;
  rounded(ctx, photo.x, photo.y, photo.w, photo.h, 36);
  ctx.fill();
  ctx.fillStyle = bg.ground;
  ctx.fillRect(photo.x, photo.y + photo.h * 0.82, photo.w, photo.h * 0.18);

  ctx.save();
  rounded(ctx, photo.x, photo.y, photo.w, photo.h, 36);
  ctx.clip();
  if (image) {
    // Cover-fit the snapshot into the photo window.
    const iw = image.naturalWidth || image.width || photo.w;
    const ih = image.naturalHeight || image.height || photo.h;
    const scale = Math.max(photo.w / iw, photo.h / ih);
    const dw = iw * scale; const dh = ih * scale;
    ctx.drawImage(image, photo.x + (photo.w - dw) / 2, photo.y + (photo.h - dh) / 2, dw, dh);
  } else {
    // Neutral head-and-body silhouette in the placeholder's fur tones
    // (styles.css .pet-silhouette), drawn with shapes, never an emoji.
    const h = Math.min(photo.h * 0.74, (photo.w * 0.72) / 0.78);
    const w = h * 0.78;
    const cx = photo.x + photo.w / 2;
    const top = photo.y + (photo.h - h) / 2;
    const fur = typeof ctx.createLinearGradient === 'function'
      ? ctx.createLinearGradient(0, top, 0, top + h) : null;
    if (fur) { fur.addColorStop(0, '#d8c9ab'); fur.addColorStop(1, '#b98a58'); }
    ctx.fillStyle = fur ?? '#c9b183';
    oval(ctx, cx, top + h * 0.69, w * 0.47, h * 0.31);
    oval(ctx, cx, top + h * 0.23, w * 0.31, h * 0.23);
  }
  ctx.restore();

  ctx.strokeStyle = frame.accent;
  ctx.lineWidth = 10;
  rounded(ctx, photo.x, photo.y, photo.w, photo.h, 36);
  ctx.stroke();

  sel.stickers.forEach((id, i) => {
    const sticker = byId(STICKERS, id, STICKERS[0]);
    const at = L.stickerSlots[i];
    ctx.font = `${at.size}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sticker.emoji, at.x, at.y);
  });

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${Math.round(L.width * 0.085)}px system-ui, sans-serif`;
  ctx.fillText(String(petName || 'My pet').slice(0, 24), L.width / 2, L.titleY);
  const words = resolveCardText(sel.text, petName);
  if (words) {
    ctx.font = `700 ${Math.round(L.width * 0.052)}px system-ui, sans-serif`;
    ctx.fillText(words, L.width / 2, L.textY);
  }
  return { selection: sel, layout: L, words };
}

// ---------- Bedtime ----------

export const LULLABY_SONG_ID = 'twinkle-twinkle'; // reuse songs.js
export const BEDTIME_TIMERS = Object.freeze([
  { minutes: 0, label: 'No timer' },
  { minutes: 1, label: '1 min' },
  { minutes: 3, label: '3 mins' },
  { minutes: 5, label: '5 mins' },
  { minutes: 10, label: '10 mins' },
]);

export function sanitiseBedtimeMinutes(value) {
  const n = Number(value);
  return BEDTIME_TIMERS.some((t) => t.minutes === n) ? n : 0;
}

// Slow breathing: 4s in, 4s out. scale drives the moon's gentle swell.
export function breathingAt(elapsedMs) {
  const cycle = 8000;
  const t = ((Number(elapsedMs) || 0) % cycle + cycle) % cycle;
  const half = cycle / 2;
  const progress = t < half ? t / half : 1 - (t - half) / half;
  const eased = 0.5 - 0.5 * Math.cos(progress * Math.PI);
  return {
    phase: t < half ? 'in' : 'out',
    label: t < half ? 'Breathe in…' : 'Breathe out…',
    scale: 1 + eased * 0.18,
  };
}

export function bedtimeState(startedAtMs, minutes, nowMs) {
  const mins = sanitiseBedtimeMinutes(minutes);
  if (!mins || !Number.isFinite(startedAtMs)) return { active: false, remainingSec: 0, done: false };
  const remainingSec = Math.max(0, Math.ceil((startedAtMs + mins * 60000 - nowMs) / 1000));
  return { active: remainingSec > 0, remainingSec, done: remainingSec === 0 };
}

export function formatCountdown(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---------- Accessibility / age modes ----------

export const A11Y_STORAGE_KEY = 'talking-pets:accessibility';
export const AGE_MODES = Object.freeze([
  { id: 'toddler', label: 'Toddler', blurb: 'Biggest buttons, words on screen' },
  { id: 'standard', label: 'Standard', blurb: 'The usual size and motion' },
  { id: 'calm', label: 'Calm', blurb: 'Gentle motion, words on screen' },
]);
export const DEFAULT_A11Y = Object.freeze({
  ageMode: 'standard', bigButtons: false, highContrast: false, reducedMotion: false, captions: false,
});

export function applyAgeMode(modeId) {
  const mode = byId(AGE_MODES, modeId, AGE_MODES[1]).id;
  if (mode === 'toddler') return { ageMode: mode, bigButtons: true, highContrast: false, reducedMotion: true, captions: true };
  if (mode === 'calm') return { ageMode: mode, bigButtons: false, highContrast: false, reducedMotion: true, captions: true };
  return { ...DEFAULT_A11Y };
}

export function parseA11y(raw) {
  let saved = {};
  try { saved = typeof raw === 'string' ? JSON.parse(raw) ?? {} : raw ?? {}; } catch { saved = {}; }
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) saved = {};
  const bool = (key) => (typeof saved[key] === 'boolean' ? saved[key] : DEFAULT_A11Y[key]);
  return {
    ageMode: byId(AGE_MODES, saved.ageMode, AGE_MODES[1]).id,
    bigButtons: bool('bigButtons'),
    highContrast: bool('highContrast'),
    reducedMotion: bool('reducedMotion'),
    captions: bool('captions'),
  };
}

export const serializeA11y = (a11y) => JSON.stringify(parseA11y(a11y));

export function a11yClasses(a11y) {
  const a = parseA11y(a11y);
  return [
    a.bigButtons && 'a11y-big-buttons',
    a.highContrast && 'a11y-high-contrast',
    a.reducedMotion && 'a11y-reduced-motion',
    a.captions && 'a11y-captions',
  ].filter(Boolean);
}
