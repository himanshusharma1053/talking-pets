// Pets made from video clips: the same view interface as hero-pet.js, but the
// pet itself is a short looping film of the owner's own character, drawn on a
// canvas with its background removed. One clip plays at a time. The mouth is a
// separate small picture pinned to the head, so it can follow any voice.
//
// If a clip can't play here (no VP9, no WebGL, a missing file), the view hands
// over to the picture version of the same pet from hero-pet.js and says so in
// the console: the child always has a pet, and a broken clip is never silent.
import {
  createHeroPetView, heroPose, heroGamePose, heroProps, loadHeroArt, loadHeroBg,
  worldToStage, stageToWorld, copyPickZone, pickBubble, PAD_SLOTS, HIDE_SPOT_X, OUTFIT_ICON,
} from './hero-pet.js';
import { CUES } from './actions.js';

const LOADERS = { tangelo: () => import('./clips/tangelo.js') };
export const hasClips = (pet) => Boolean(pet && Object.hasOwn(LOADERS, pet.id));

const cache = new Map();
export function loadClips(id) {
  if (!Object.hasOwn(LOADERS, id)) return Promise.reject(new Error(`no clips for ${id}`));
  if (!cache.has(id)) {
    cache.set(id, LOADERS[id]().then((m) => m.default).catch((error) => {
      cache.delete(id); // a failed load may be retried
      throw error;
    }));
  }
  return cache.get(id);
}

// Can this device play the clips at all? Asked once, before a view is made.
let playable = null;
export function clipsPlayable(doc = globalThis.document) {
  if (playable !== null) return playable;
  const video = doc?.createElement?.('video');
  playable = Boolean(video?.canPlayType?.('video/webm; codecs="vp9"') && globalThis.WebGLRenderingContext);
  return playable;
}

// Which clip shows a moment. Anything without its own clip uses the closest
// one, moved as a whole by clipPose, so no state is ever left without a pet.
export function clipFor(state, detail = null) {
  if (state === 'sleeping') return 'sleep';
  if (state === 'acting') {
    if (detail === 'feed' || detail === 'milk') return 'eat';
    if (detail === 'pie' || detail === 'toot') return 'surprise';
    return 'dance'; // dance, ball, trampoline
  }
  if (state === 'reacting') {
    if (detail === 'belly') return 'giggle';
    if (detail === 'feet' || detail === 'cheer') return 'dance';
    return 'surprise'; // head, tail, dizzy
  }
  return 'idle';
}

// The clips already breathe and sway, so the whole-body motion that brings a
// still picture to life is mostly turned down, and only hops keep their height.
// The surprised clip jumps by itself, so it gets no extra height.
export function clipPose(input = {}) {
  const p = heroPose(input);
  const { state = 'idle', detail = null } = input;
  const hop = (state === 'acting' && ['dance', 'ball', 'trampoline', 'toot'].includes(detail))
    || (state === 'reacting' && detail !== 'belly');
  const k = hop ? 0.55 : 0;
  const y = hop && clipFor(state, detail) !== 'surprise' ? 0.7 : 0;
  // `+ 0` turns -0 into 0.
  return { x: p.x * k + 0, y: p.y * y + 0, rot: p.rot * k + 0, sx: 1 + (p.sx - 1) * k, sy: 1 + (p.sy - 1) * k };
}

// Mouth level 0..1 -> which mouth picture (0 = the clip's own closed mouth).
export function mouthStep(level, levels = 5) {
  const v = Number(level) || 0;
  if (v < 0.05) return 0;
  return Math.min(levels - 1, 1 + Math.floor((v - 0.05) / 0.17));
}
// These clips move the mouth themselves.
const OWN_MOUTH = new Set(['eat', 'surprise', 'giggle']);

// Where a point given in mouth-picture pixels is on the clip, for one frame.
export const headPoint = (m, x, y) => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];
export const headAngle = (m) => Math.atan2(m[3], m[0]) * 180 / Math.PI;
// How far [neck, feet] have moved in this frame, for clips that leave the ground.
export const liftAt = (clip, frame) => clip.lift?.[frame] ?? [0, 0];
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);

// What a tap on the pet touches, in fractions of the clip.
export function clipZone(rx, ry) {
  if (rx < 0.03 || rx > 0.97 || ry < 0.02 || ry > 0.99) return null;
  if (ry < 0.48) return rx > 0.1 && rx < 0.9 ? 'head' : null;
  if (ry > 0.87) return rx > 0.2 && rx < 0.8 ? 'feet' : null;
  if (rx > 0.72 && ry > 0.62) return 'tail';
  return 'belly';
}

// Saved paint ({'head:fur': '#rrggbb', ...}) -> [r, g, b, on] for each part.
// The tail moves behind the body, so it shares the body's colour.
export function paintTints(painted = {}) {
  const tints = { head: [0, 0, 0, 0], belly: [0, 0, 0, 0], feet: [0, 0, 0, 0] };
  for (const [region, color] of Object.entries(painted ?? {})) {
    const part = region.split(':')[0];
    const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
    if (!hex || !Object.hasOwn(tints, part)) continue;
    tints[part] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).concat(1);
  }
  return tints;
}

// The food's path: up from the paws to the mouth, smaller with every bite.
export function foodAt(detail, t) {
  if (detail !== 'feed' && detail !== 'milk') return null;
  const last = detail === 'milk' ? CUES.gulp : CUES.bites.at(-1);
  if (!(t >= 0) || t >= last) return null;
  const up = Math.min(1, t / 0.55);
  const eaten = detail === 'milk' ? 0 : CUES.bites.filter((at) => t >= at).length;
  return { up: 1 - (1 - up) ** 3, size: 1 - eaten * 0.28, tilt: detail === 'milk' ? -18 * up : Math.sin(t * 7) * 6 };
}

const TINT = `
uniform vec4 uHead,uBelly,uFeet;
vec3 dye(vec3 c,vec4 t,float w){
  float l=dot(c,vec3(.299,.587,.114));
  float pink=smoothstep(.12,.25,c.r-c.g)*smoothstep(-.1,-.02,c.b-c.g);
  float k=t.a*w*.78*smoothstep(.16,.32,l)*(1.-pink);
  return mix(c,min(t.rgb*l*1.45,1.),k);
}`;
const BODY_VS = 'attribute vec2 q;varying vec2 u;void main(){u=q;gl_Position=vec4(q.x*2.-1.,1.-q.y*2.,0.,1.);}';
const BODY_FS = `precision highp float;varying vec2 u;uniform sampler2D t;uniform vec2 uSize;uniform vec3 uA,uB;
uniform vec4 uEyes,uChin;uniform vec2 uParts;${TINT}
void main(){
  float y=clamp(u.y,.0015,.9985)*.5;
  float a=smoothstep(.03,.97,texture2D(t,vec2(u.x,y+.5)).g);
  vec3 c=texture2D(t,vec2(u.x,y)).rgb;
  if(uHead.a+uBelly.a+uFeet.a>0.){
    vec3 p=vec3(u*uSize,1.);vec2 h=vec2(dot(uA,p),dot(uB,p));
    float d=(h.x-uChin.x)/uChin.w;
    float chin=uChin.y+uChin.z*sqrt(max(0.,1.-d*d));
    float head=max(1.-smoothstep(uChin.y-8.,uChin.y+8.,h.y),(1.-smoothstep(chin-7.,chin+7.,h.y))*step(abs(d),1.));
    float feet=smoothstep(uParts.x-9.,uParts.x+9.,p.y);
    float eye=max(1.-smoothstep(uParts.y-6.,uParts.y,distance(h,uEyes.xy)),1.-smoothstep(uParts.y-6.,uParts.y,distance(h,uEyes.zw)));
    c=dye(c,uHead,head*(1.-eye));
    c=dye(c,uFeet,feet);
    c=dye(c,uBelly,(1.-head)*(1.-feet));
  }
  gl_FragColor=vec4(c*a,a);
}`;
const MOUTH_VS = 'attribute vec2 q;varying vec2 u;uniform vec3 uA,uB;uniform vec2 uSize,uSprite,uStep;void main(){vec3 p=vec3(q*uSprite,1.);vec2 o=vec2(dot(uA,p),dot(uB,p))/uSize;u=vec2(q.x,(uStep.x+mix(.01,.99,q.y))/uStep.y);gl_Position=vec4(o.x*2.-1.,1.-o.y*2.,0.,1.);}';
const MOUTH_FS = `precision highp float;varying vec2 u;uniform sampler2D t;${TINT}
void main(){vec4 c=texture2D(t,u);gl_FragColor=vec4(dye(c.rgb,uHead,1.)*c.a,c.a);}`;
const FADE_FS = 'precision mediump float;varying vec2 u;uniform sampler2D t;uniform float uK;void main(){gl_FragColor=texture2D(t,vec2(u.x,1.-u.y))*uK;}';

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`clip shader: ${gl.getShaderInfoLog(shader)}`);
    gl.attachShader(p, shader);
  }
  gl.bindAttribLocation(p, 0, 'q');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`clip program: ${gl.getProgramInfoLog(p)}`);
  const at = {};
  return { use: () => gl.useProgram(p), at: (name) => (at[name] ??= gl.getUniformLocation(p, name)) };
}
function texture(gl) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return t;
}

const FADE = 0.16; // seconds to blend from one clip into the next
const SIZING_ASPECT = 0.73; // the pet's own width; the clip is wider, for raised paws

function createClipStage(container, pet, onFail) {
  container.innerHTML = `<div class="hero-stage" data-pet="${pet.id}" data-clips>
    <img class="hero-bg" alt="" draggable="false">
    <div class="hero-shadow"></div>
    <div class="hero-pet clip-pet">
      <img class="hero-layer hero-idle clip-still" alt="${pet.name}" draggable="false">
      <canvas class="hero-layer clip-canvas" aria-hidden="true"></canvas>
      <span class="clip-wear clip-head"></span><span class="clip-wear clip-eyes"></span><span class="clip-wear clip-neck"></span>
      <span class="clip-wear clip-food"></span>
      <span class="hero-zzz" hidden>💤</span>
    </div><div class="hero-props"></div><div class="hero-burst"></div></div>`;
  const root = container.querySelector('.hero-stage');
  const petEl = root.querySelector('.hero-pet');
  const still = root.querySelector('.clip-still');
  const canvas = root.querySelector('.clip-canvas');
  const shadow = root.querySelector('.hero-shadow');
  const propsEl = root.querySelector('.hero-props');
  const zzz = root.querySelector('.hero-zzz');
  const wear = Object.fromEntries(['head', 'eyes', 'neck', 'food'].map((k) => [k, root.querySelector(`.clip-${k}`)]));
  petEl.style.setProperty('--hero-aspect', String(SIZING_ASPECT));

  let disposed = false, failed = false, raf = 0;
  let state = 'idle', detail = null, t = 0, time = 0, mouth = 0, mouthSmooth = 0, step = 0, look = { x: 0, y: 0 };
  let game = null, ticker = null, outfit = {}, painted = {}, tints = paintTints(), propsKey = '';
  let reduced = matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let data = null, gl = null, gpu = null, snapshotSrc = null;
  let current = null; // { name, video, pose } on screen
  let wanted = 'idle', coming = null, fade = 0, heldPose = null;
  const urls = new Map(); // clip name -> promise of a blob: URL

  const fail = (error) => {
    if (disposed || failed) return;
    failed = true;
    console.error(`[talking-pets] ${pet.name}'s clips can't play here; using the pictures instead`, error);
    onFail();
  };

  const clipUrl = (name) => {
    if (!urls.has(name)) {
      urls.set(name, fetch(data.clips[name].src).then((r) => {
        if (!r.ok) throw new Error(`${data.clips[name].src}: ${r.status}`);
        return r.blob();
      }).then((blob) => URL.createObjectURL(blob)).catch((error) => { urls.delete(name); throw error; }));
    }
    return urls.get(name);
  };
  const letGo = (clip) => {
    if (!clip) return;
    clip.gone = true;
    clip.video.pause();
    clip.video.removeAttribute('src');
    clip.video.load(); // frees the phone's video decoder now, not at some later clean-up
  };
  const play = (clip) => clip.video.play().catch((error) => {
    // Paused by a newer clip, or held back until the first touch (battery
    // saver): both are normal, and `wake` tries again. Anything else is real.
    if (!clip.gone && error.name !== 'AbortError' && error.name !== 'NotAllowedError') fail(error);
  });
  const wake = () => { for (const c of [current, coming]) if (c && !document.hidden && c.video.paused && !c.video.ended) play(c); };

  function upload(clip, at) {
    gl.bindTexture(gl.TEXTURE_2D, gpu.video);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, clip.video);
    clip.frame = Math.max(0, Math.min(clip.pose.length - 1, Math.round(at * data.fps)));
  }
  function arrive(clip, at) { // a decoded frame of `clip` is ready
    if (disposed || failed || clip.gone) return;
    if (clip === coming) {
      if (current) {
        // Keep the last picture of the old clip and fade it out over the new one.
        paintPet();
        gl.bindTexture(gl.TEXTURE_2D, gpu.held);
        gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, canvas.width, canvas.height, 0);
        heldPose = current.pose[current.frame];
        fade = 1;
        letGo(current);
      }
      current = clip;
      coming = null;
      root.dataset.clip = clip.name;
    }
    if (clip === current) upload(clip, at);
  }
  function show(name) {
    wanted = name;
    if (!data) return;
    if (coming?.name === name || (!coming && current?.name === name && !current.video.ended)) return;
    letGo(coming);
    const spec = data.clips[name];
    const video = document.createElement('video');
    const clip = { name, video, pose: spec.pose, lift: spec.lift, frame: 0, gone: false };
    coming = clip;
    video.muted = true;
    video.playsInline = true;
    video.loop = spec.loop;
    video.preload = 'auto';
    video.onerror = () => { if (!clip.gone) fail(video.error ?? new Error(`clip ${name}`)); };
    video.onended = () => { if (clip === current && !coming) show('idle'); };
    if (video.requestVideoFrameCallback) {
      const next = (_, info) => {
        if (clip.gone || disposed) return;
        arrive(clip, info.mediaTime);
        video.requestVideoFrameCallback(next);
      };
      video.requestVideoFrameCallback(next);
    } else clip.poll = true;
    clipUrl(name).then((url) => {
      if (clip.gone || disposed) return;
      video.src = url;
      video.defaultPlaybackRate = video.playbackRate = spec.rate * (reduced ? 0.75 : 1);
      if (!document.hidden) play(clip);
    }).catch((error) => {
      // The pet is already here: stay on the clip we have, and say why.
      if (current && !clip.gone) {
        console.error(`[talking-pets] clip "${name}" didn't load; staying on "${current.name}"`, error);
        if (coming === clip) { letGo(clip); coming = null; }
      } else fail(error);
    });
  }

  function paintPet() {
    const pose = current.pose[current.frame];
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const b = gpu.body;
    b.use();
    gl.bindTexture(gl.TEXTURE_2D, gpu.video);
    gl.uniform2f(b.at('uSize'), data.w, data.h);
    const det = pose[0] * pose[4] - pose[1] * pose[3];
    const [a0, a1, b0, b1] = [pose[4] / det, -pose[1] / det, -pose[3] / det, pose[0] / det];
    gl.uniform3f(b.at('uA'), a0, a1, -(a0 * pose[2] + a1 * pose[5]));
    gl.uniform3f(b.at('uB'), b0, b1, -(b0 * pose[2] + b1 * pose[5]));
    const { x, chinTop, chinDrop, half, eyes, eyeR } = data.head;
    gl.uniform4f(b.at('uEyes'), ...eyes[0], ...eyes[1]);
    gl.uniform4f(b.at('uChin'), x, chinTop, chinDrop, half);
    gl.uniform2f(b.at('uParts'), data.body.feetY + liftAt(current, current.frame)[1], eyeR);
    gl.uniform4f(b.at('uHead'), ...tints.head);
    gl.uniform4f(b.at('uBelly'), ...tints.belly);
    gl.uniform4f(b.at('uFeet'), ...tints.feet);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (step > 0 && !OWN_MOUTH.has(current.name)) {
      const m = gpu.mouth;
      m.use();
      gl.bindTexture(gl.TEXTURE_2D, gpu.lips);
      gl.uniform3f(m.at('uA'), pose[0], pose[1], pose[2]);
      gl.uniform3f(m.at('uB'), pose[3], pose[4], pose[5]);
      gl.uniform2f(m.at('uSize'), data.w, data.h);
      gl.uniform2f(m.at('uSprite'), data.mouth.w, data.mouth.h);
      gl.uniform2f(m.at('uStep'), step, data.mouth.levels);
      gl.uniform4f(m.at('uHead'), ...tints.head);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (fade > 0) {
      gpu.fade.use();
      gl.bindTexture(gl.TEXTURE_2D, gpu.held);
      gl.uniform1f(gpu.fade.at('uK'), fade);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  function dress() {
    const k = petEl.clientWidth / data.w;
    const now = current.pose[current.frame];
    const pose = fade > 0 && heldPose ? mix(now, heldPose, fade) : now;
    const angle = headAngle(pose);
    const put = (el, [x, y], size, rot) => {
      el.style.fontSize = `${(size * k).toFixed(1)}px`;
      el.style.transform = `translate(${(x * k).toFixed(1)}px,${(y * k).toFixed(1)}px) translate(-50%,-50%) rotate(${rot.toFixed(1)}deg)`;
    };
    if (outfit.head) put(wear.head, headPoint(pose, ...data.head.hat), 190, angle);
    if (outfit.eyes) put(wear.eyes, headPoint(pose, ...data.head.glasses), outfit.eyes === 'rosy' ? 120 : 300, angle);
    if (outfit.neck) put(wear.neck, [data.body.neck[0], data.body.neck[1] + liftAt(current, current.frame)[0]], 130, 0);
    const food = state === 'acting' ? foodAt(detail, t) : null;
    const icon = food ? (detail === 'milk' ? '🍼' : pet.food) : '';
    if (wear.food.textContent !== icon) wear.food.textContent = icon;
    if (food) {
      const [mx, my] = headPoint(pose, ...data.head.food);
      put(wear.food, [mx + (1 - food.up) * 150, my + (1 - food.up) * 260], 125 * food.size, food.tilt);
    }
  }

  let last = performance.now();
  function frame(now) {
    if (disposed || failed) return;
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now; t += dt; time += dt;
    try { ticker?.(dt); } catch { /* app ticker guards itself */ }
    mouthSmooth += (mouth - mouthSmooth) * Math.min(1, dt * (mouth > mouthSmooth ? 26 : 14));
    step = mouthStep(mouthSmooth, data?.mouth.levels);
    fade = Math.max(0, fade - dt / FADE);
    for (const c of [coming, current]) if (c?.poll && c.video.readyState >= 2) arrive(c, c.video.currentTime);
    const p = clipPose({ state, detail, t, time, look, reduced });
    const stageW = root.clientWidth || 390, stageH = root.clientHeight || 520;
    const gp = heroGamePose(game, time, stageW, stageH, SIZING_ASPECT);
    petEl.style.transform = `translate(calc(-50% + ${p.x + gp.gx}px), ${p.y + gp.gy}px) rotate(${p.rot + gp.rot}deg) scale(${p.sx * gp.sx},${p.sy * gp.sy})`;
    petEl.style.opacity = String(gp.opacity);
    petEl.style.zIndex = gp.z;
    // The shadow shrinks with the height of the feet, also when the clip does the jumping.
    const height = Math.abs(p.y + gp.gy) + (current ? Math.max(0, -liftAt(current, current.frame)[1]) * petEl.clientWidth / data.w : 0);
    shadow.style.transform = `translateX(calc(-50% + ${p.x + gp.gx}px)) scale(${1 - Math.min(0.35, height / 220)})`;
    shadow.style.opacity = String((0.42 - Math.min(0.2, height / 500)) * gp.shadow);
    root.style.setProperty('--hero-look-x', String(look.x));
    const props = heroProps(game, time, stageW, stageH, SIZING_ASPECT);
    if (props !== propsKey) { propsKey = props; propsEl.innerHTML = props; }
    if (current) {
      paintPet();
      dress();
      if (!still.classList.contains('is-gone')) still.classList.add('is-gone');
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  loadHeroBg().then((src) => { if (!disposed) root.querySelector('.hero-bg').src = src; })
    .catch((error) => console.error('garden background failed to load', error));
  loadHeroArt(pet.id).then((art) => { snapshotSrc = art.idle; if (!disposed) still.src = art.idle; })
    .catch((error) => console.error('hero art failed to load', error));

  (async () => {
    const clips = await loadClips(pet.id);
    if (disposed) return;
    gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) throw new Error('no WebGL');
    canvas.width = clips.w;
    canvas.height = clips.h;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail(new Error('WebGL context lost')); });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gpu = {
      body: program(gl, BODY_VS, BODY_FS), mouth: program(gl, MOUTH_VS, MOUTH_FS), fade: program(gl, BODY_VS, FADE_FS),
      video: texture(gl), lips: texture(gl), held: texture(gl),
    };
    const lips = new Image();
    lips.src = clips.mouth.src;
    await lips.decode();
    if (disposed) return;
    gl.bindTexture(gl.TEXTURE_2D, gpu.lips);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, lips);
    data = clips;
    show(wanted);
    // Fetch the rest one by one, so the first poke or dance starts at once.
    for (const name of Object.keys(clips.clips)) {
      if (disposed || failed) return;
      await clipUrl(name).catch((error) => console.error(`[talking-pets] clip "${name}" will be tried again when needed`, error));
    }
  })().catch(fail);

  document.addEventListener('visibilitychange', wake);
  document.addEventListener('pointerdown', wake, { passive: true });

  const rel = (cx, cy) => { const r = petEl.getBoundingClientRect(); return [(cx - r.left) / r.width, (cy - r.top) / r.height]; };
  const stageRel = (cx, cy) => { const r = container.getBoundingClientRect(); return [(cx - r.left) / r.width, (cy - r.top) / r.height, r]; };

  return {
    setState(s, d = null) {
      state = s; detail = d; t = 0;
      zzz.hidden = s !== 'sleeping';
      show(clipFor(s, d));
    },
    setMouth(v) { mouth = Math.max(0, Math.min(1, Number(v) || 0)); },
    setLook(x, y) { look = { x: Math.max(-1, Math.min(1, x || 0)), y: Math.max(-1, Math.min(1, y || 0)) }; },
    setMood() {}, setSurprise() {}, setRoom() {}, setSceneLighting() {}, setSeason() {},
    burst(kind = 'mixed') {
      const b = root.querySelector('.hero-burst');
      const icons = kind === 'hearts' ? ['💗', '💖', '✨'] : ['⭐', '✨', '🎉'];
      b.innerHTML = Array.from({ length: 12 }, (_, i) => `<i style="--a:${i * 30}deg;--d:${46 + Math.random() * 42}px">${icons[i % 3]}</i>`).join('');
      setTimeout(() => { b.innerHTML = ''; }, 950);
    },
    popIn() { petEl.animate?.([{ transform: 'translate(-50%,40px) scale(.7)' }, { transform: 'translate(-50%,-18px) scale(1.05)' }, { transform: 'translate(-50%,0) scale(1)' }], { duration: 620, easing: 'cubic-bezier(.2,1.6,.4,1)' }); },
    setReducedMotion(v) { reduced = v === null ? (matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false) : Boolean(v); },
    setGame(g) { game = g; root.dataset.game = g?.kind || ''; },
    setTicker(fn) { ticker = fn; },
    paint(cx, cy, color) {
      const zone = clipZone(...rel(cx, cy));
      if (!zone) return null;
      const region = `${zone === 'tail' ? 'belly' : zone}:fur`;
      painted[region] = color;
      tints = paintTints(painted);
      return region;
    },
    getPaint() { return { ...painted }; },
    setPaint(colors) { painted = { ...colors }; tints = paintTints(painted); },
    clearPaint() { painted = {}; tints = paintTints(); },
    setOutfit(next = {}) {
      outfit = { ...next };
      for (const slot of ['head', 'eyes', 'neck']) wear[slot].textContent = OUTFIT_ICON[outfit[slot]] || '';
    },
    aim(cx, cy) { const [rx, ry] = stageRel(cx, cy); return stageToWorld(rx, ry); },
    worldX(cx) { const [rx] = stageRel(cx, 0); return stageToWorld(rx, 0).x; },
    pick(cx, cy) {
      const [rx, ry, r] = stageRel(cx, cy);
      if (game?.kind === 'boxing') {
        const near = PAD_SLOTS.map(([x, y], slot) => {
          const s = worldToStage(x, y);
          return [Math.hypot((rx * 100 - s.left) / 100 * r.width, (ry * 100 - s.top) / 100 * r.height), slot];
        }).sort((a, b) => a[0] - b[0])[0];
        return near[0] <= Math.max(48, r.width * 0.16) ? `pad${near[1]}` : null;
      }
      if (game?.kind === 'hide') {
        if (ry < 0.4) return null; // taps in the sky guess nothing
        const near = HIDE_SPOT_X.map((x, i) => [Math.abs(rx * 100 - worldToStage(x, 0).left), i]).sort((a, b) => a[0] - b[0])[0];
        return `spot${near[1]}`;
      }
      if (game?.kind === 'pop') {
        const bubble = pickBubble(game.bubbles, rx, ry, r.width, r.height);
        return bubble ? `bubble${bubble.id % 16}` : null;
      }
      if (game?.kind === 'copy-me') return copyPickZone(rx, ry);
      return clipZone(...rel(cx, cy));
    },
    snapshot() { return snapshotSrc; },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', wake);
      document.removeEventListener('pointerdown', wake);
      letGo(current); letGo(coming);
      for (const url of urls.values()) url.then((u) => URL.revokeObjectURL(u), () => {});
      if (!failed) gl?.getExtension('WEBGL_lose_context')?.loseContext();
      container.innerHTML = '';
    },
  };
}

// The view the app uses. It remembers the last thing it was told, so that the
// picture pet can take over mid-play without losing the outfit or the game.
export function createClipPetView(container, pet) {
  const told = new Map();
  let view = null;
  let gone = false;
  const useStills = () => {
    if (gone) return;
    view?.dispose();
    view = createHeroPetView(container, pet);
    for (const [method, args] of told) view[method](...args);
  };
  view = createClipStage(container, pet, useStills);
  const sticky = ['setState', 'setMouth', 'setLook', 'setReducedMotion', 'setGame', 'setTicker', 'setPaint', 'setOutfit'];
  const plain = ['setMood', 'setSurprise', 'setRoom', 'setSceneLighting', 'setSeason', 'burst', 'popIn', 'getPaint', 'aim', 'worldX', 'pick', 'snapshot'];
  const api = {};
  for (const name of plain) api[name] = (...args) => view[name](...args);
  for (const name of sticky) api[name] = (...args) => { told.set(name, args); return view[name](...args); };
  api.paint = (...args) => { const region = view.paint(...args); told.set('setPaint', [view.getPaint()]); return region; };
  api.clearPaint = () => { told.set('setPaint', [{}]); view.clearPaint(); };
  api.dispose = () => { gone = true; view.dispose(); };
  return api;
}
