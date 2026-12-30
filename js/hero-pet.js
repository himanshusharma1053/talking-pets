// Realistic hero pets: layered sprite rig (idle / sing / blink variants of the
// same original character) over a photographic garden. Same view interface as
// pet3d.js createPetView, so app.js, games and actions work unchanged.
import { HERO_DATA } from './hero-assets.js';
const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
export const HERO_ASSETS = {
  dog: { idle: HERO_DATA['puppy-idle'], sing: HERO_DATA['puppy-sing'], blink: HERO_DATA['puppy-blink'] },
  cat: { idle: HERO_DATA['kitten-idle'], sing: HERO_DATA['kitten-sing'], blink: HERO_DATA['kitten-blink'] },
};
export const HERO_BG = HERO_DATA.garden;
export const isHeroPet = (pet) => Boolean(pet && HERO_ASSETS[pet.id]);
const OUTFIT_ICON = { partyhat:'🎉', crown:'👑', tophat:'🎩', cap:'🧢', wizard:'🧙', flower:'🌸', shades:'🕶️', round:'👓', rosy:'💗', bow:'🎀', scarf:'🧣', beads:'📿', cape:'🦸', medal:'🏅' };
// Pure pose maths (unit-tested): returns transform numbers for a moment.
export function heroPose({ state='idle', detail=null, t=0, time=0, mouth=0, look={x:0,y:0}, reduced=false } = {}) {
  const m = reduced ? 0.25 : 1;
  let x=0, y=0, rot=0, sx=1, sy=1;
  const breathe = Math.sin(time*2.1)*0.008*m;
  sy += breathe; sx -= breathe*0.6;
  x += look.x*10*m; y += -look.y*6*m; rot += look.x*2.2*m;
  const bounce = (amp, hz) => Math.abs(Math.sin(t*Math.PI*hz))*amp*m;
  if (state==='talking' || state==='singing') { y -= bounce(7,3.2); rot += Math.sin(t*10)*1.6*m; }
  else if (state==='listening') { rot += Math.sin(time*1.7)*2.4*m; sy += 0.01*m; }
  else if (state==='sleeping') { rot += 4; y += 8; sy -= 0.02; }
  else if (state==='reacting') {
    if (detail==='head'||detail==='dizzy') rot += Math.sin(t*22)*5*Math.exp(-t*2.2)*m;
    else if (detail==='belly') { const s=Math.sin(Math.min(1,t*2.4)*Math.PI); sx+=0.07*s*m; sy-=0.06*s*m; y-=bounce(10,2.5); }
    else if (detail==='feet'||detail==='cheer') y -= bounce(34,2.6);
    else if (detail==='tail') { rot += Math.sin(t*16)*4*m; x += Math.sin(t*8)*8*m; }
  } else if (state==='acting') {
    if (detail==='dance') { y-=bounce(30,2.4); rot+=Math.sin(t*Math.PI*2.4)*7*m; x+=Math.sin(t*Math.PI*1.2)*16*m; }
    else if (detail==='trampoline') y-=bounce(70,1.6);
    else if (detail==='feed'||detail==='milk') { rot+=Math.sin(t*7)*3*m; y+=Math.abs(Math.sin(t*7))*6*m; }
    else if (detail==='ball'||detail==='pie') { y-=bounce(22,2); rot+=Math.sin(t*12)*3*m; }
    else if (detail==='toot') { x+=Math.sin(t*30)*3*m; y-=bounce(12,3); }
  } else if (state==='playing') { y-=bounce(6,2); rot+=Math.sin(time*3)*1.5*m; }
  else { rot += Math.sin(time*0.9)*1.1*m; y += Math.sin(time*2.1)*2*m; }
  const sing = clamp01(mouth*1.5);
  return { x, y, rot, sx, sy, sing, tail: Math.sin(time*(state==='acting'&&detail==='dance'?11:5.2))*22*m,
           ear: Math.sin(time*2.1+0.6)*2.5*m + (state==='listening'?-3:0) };
}
export function pickZone(rx, ry) {
  if (rx<0.08||rx>0.94||ry<0.02||ry>0.99) return null;
  if (ry<0.40) return 'head';
  if (ry>0.86) return 'feet';
  if (rx>0.80 && ry>0.52) return 'tail';
  return 'belly';
}
export function createHeroPetView(container, pet) {
  const a = HERO_ASSETS[pet.id];
  if (!a) throw new Error('not a hero pet');
  container.innerHTML = `<div class="hero-stage" data-pet="${pet.id}">
    <img class="hero-bg" src="${HERO_BG}" alt="" draggable="false">
    <div class="hero-shadow"></div><div class="hero-tail"></div>
    <div class="hero-pet">
      <img class="hero-layer hero-idle" src="${a.idle}" alt="${pet.name}" draggable="false">
      <img class="hero-layer hero-sing" src="${a.sing}" alt="" draggable="false">
      <img class="hero-layer hero-blink" src="${a.blink}" alt="" draggable="false">
      <div class="hero-paint"></div>
      <span class="hero-outfit hero-outfit-head"></span><span class="hero-outfit hero-outfit-eyes"></span><span class="hero-outfit hero-outfit-neck"></span>
      <span class="hero-zzz" hidden>💤</span>
    </div><div class="hero-props"></div><div class="hero-burst"></div></div>`;
  const root = container.querySelector('.hero-stage');
  const petEl = root.querySelector('.hero-pet');
  const idle = root.querySelector('.hero-idle'), sing = root.querySelector('.hero-sing'), blink = root.querySelector('.hero-blink');
  const tail = root.querySelector('.hero-tail'), shadow = root.querySelector('.hero-shadow');
  const paintEl = root.querySelector('.hero-paint'); const propsEl = root.querySelector('.hero-props'); let propsKey='';
  let state='idle', detail=null, t=0, time=0, mouth=0, mouthSmooth=0, look={x:0,y:0}, game=null, ticker=null;
  let blinkUntil=0, nextBlink=2.4, raf=0, last=performance.now(), disposed=false, painted={};
  let reduced = matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  function frame(now) {
    if (disposed) return;
    const dt = Math.max(0, Math.min(0.05,(now-last)/1000)); last=now; t+=dt; time+=dt;
    try { ticker?.(dt); } catch { /* app ticker guards itself */ }
    mouthSmooth += (mouth-mouthSmooth)*Math.min(1,dt*(mouth>mouthSmooth?22:10));
    if (time>nextBlink) { blinkUntil=time+0.16; nextBlink=time+2.2+Math.random()*2.6; }
    const blinking = state==='sleeping' || time<blinkUntil;
    const p = heroPose({state,detail,t,time,mouth:mouthSmooth,look,reduced});
    let gx=0; if (game?.kind==='catch') gx=(game.petX||0)*46;
    if (game?.kind==='hide' && game.phase==='hidden') gx=[-120,0,120][game.spot]||0;
    petEl.style.transform=`translate(calc(-50% + ${p.x+gx}px), ${p.y}px) rotate(${p.rot}deg) scale(${p.sx},${p.sy})`;
    sing.style.opacity = blinking?0:p.sing; idle.style.opacity = blinking?0:1-p.sing*0.92;
    blink.style.opacity = blinking?1:0;
    tail.style.transform=`rotate(${p.tail}deg)`;
    shadow.style.transform=`translateX(calc(-50% + ${p.x+gx}px)) scale(${1-Math.min(0.35,Math.abs(p.y)/220)})`;
    shadow.style.opacity = String(0.42-Math.min(0.2,Math.abs(p.y)/500));
    root.style.setProperty('--hero-look-x', String(look.x));
    // Visible game props so hero pets can actually play every game.
    let props='';
    if (game?.kind==='boxing' && game.target) { const slot=game.target.slot??0; props=`<span class="hero-prop" style="left:${18+(slot%3)*32}%;top:${slot<3?28:58}%">🥊</span>`; }
    else if (game?.kind==='pop') props=(game.bubbles||[]).map(b=>`<span class="hero-prop" style="left:${50+b.x*18}%;top:${62-b.y*12}%">${b.golden?'🌟':'🫧'}</span>`).join('');
    else if (game?.kind==='catch') props=(game.items||[]).map(i=>`<span class="hero-prop" style="left:${50+(i.x||0)*20}%;top:${82-(i.y||0)*16}%">${i.icon||'🍎'}</span>`).join('')+'<span class="hero-prop" style="left:50%;top:78%">🧺</span>';
    else if (game?.kind==='penalty') props='<span class="hero-prop hero-goal" style="left:50%;top:16%">🥅</span><span class="hero-prop" style="left:50%;top:76%">⚽</span>';
    else if (game?.kind==='hide') props=[18,50,82].map(x=>`<span class="hero-prop" style="left:${x}%;top:66%">🌳</span>`).join('');
    else if (game?.kind==='bath') props='<span class="hero-prop" style="left:24%;top:30%">🫧</span><span class="hero-prop" style="left:72%;top:24%">🫧</span><span class="hero-prop" style="left:50%;top:82%">🛁</span>';
    else if (game?.kind==='swing') props='<span class="hero-prop" style="left:50%;top:10%">🎠</span>';
    else if (game?.kind==='simon') props=`<span class="hero-prop" style="left:50%;top:12%">${game.showing==='head'?'👆':game.showing==='belly'?'🙌':'🦶'}</span>`;
    if (props!==propsKey) { propsKey=props; propsEl.innerHTML=props; }
    raf=requestAnimationFrame(frame);
  }
  raf=requestAnimationFrame(frame);
  const rel=(cx,cy)=>{const r=petEl.getBoundingClientRect();return [(cx-r.left)/r.width,(cy-r.top)/r.height];};
  return {
    setState(s,d=null){state=s;detail=d;t=0;root.querySelector('.hero-zzz').hidden=s!=='sleeping';},
    setMouth(v){mouth=clamp01(v);},
    setLook(x,y){look={x:Math.max(-1,Math.min(1,x||0)),y:Math.max(-1,Math.min(1,y||0))};},
    setMood(){}, setSurprise(){}, setRoom(){}, setSceneLighting(){}, setSeason(){},
    burst(kind='mixed'){const b=root.querySelector('.hero-burst');const icons=kind==='hearts'?['💗','💖','✨']:['⭐','✨','🎉'];
      b.innerHTML=Array.from({length:12},(_,i)=>`<i style="--a:${i*30}deg;--d:${70+Math.random()*60}px">${icons[i%3]}</i>`).join('');
      setTimeout(()=>{b.innerHTML='';},950);},
    popIn(){petEl.animate?.([{transform:'translate(-50%,40px) scale(.7)'},{transform:'translate(-50%,-18px) scale(1.05)'},{transform:'translate(-50%,0) scale(1)'}],{duration:620,easing:'cubic-bezier(.2,1.6,.4,1)'});},
    setReducedMotion(v){reduced=v===null?(matchMedia?.('(prefers-reduced-motion: reduce)').matches??false):Boolean(v);},
    setGame(g){game=g;root.dataset.game=g?.kind||'';},
    setTicker(fn){ticker=fn;},
    paint(cx,cy,color){const [rx,ry]=rel(cx,cy);const z=pickZone(rx,ry);if(!z)return null;
      const region=`${z}:fur`;painted[region]=color;paintEl.style.background=color;paintEl.style.opacity=.28;return region;},
    getPaint(){return {...painted};},
    setPaint(colors){painted={...colors};const c=Object.values(colors)[0];if(c){paintEl.style.background=c;paintEl.style.opacity=.28;}},
    clearPaint(){painted={};paintEl.style.opacity=0;},
    setOutfit(outfit={}){for(const slot of ['head','eyes','neck']){const el=root.querySelector(`.hero-outfit-${slot}`);el.textContent=OUTFIT_ICON[outfit[slot]]||'';}},
    aim(cx,cy){const r=container.getBoundingClientRect();return{x:((cx-r.left)/r.width)*4-2,y:2-((cy-r.top)/r.height)*4};},
    worldX(cx){const r=container.getBoundingClientRect();return ((cx-r.left)/r.width)*4-2;},
    pick(cx,cy){
      if(game?.kind==='boxing'){const r=container.getBoundingClientRect();const rx=(cx-r.left)/r.width,ry=(cy-r.top)/r.height;
        return `pad${Math.min(5,Math.max(0,Math.floor(rx*3)+ (ry>0.5?3:0)))}`;}
      if(game?.kind==='hide'){const r=container.getBoundingClientRect();const rx=(cx-r.left)/r.width;
        return `spot${Math.min(2,Math.max(0,Math.floor(rx*3)))}`;}
      if(game?.kind==='pop'){const r=container.getBoundingClientRect();const rx=(cx-r.left)/r.width;
        const bubbles=game.bubbles||[];if(!bubbles.length)return null;
        let best=bubbles[0],bd=1e9;for(const b of bubbles){const d=Math.abs((b.x/4+0.5)-rx);if(d<bd){bd=d;best=b;}}
        return `bubble${best.id%16}`;}
      const [rx,ry]=rel(cx,cy);return pickZone(rx,ry);
    },
    snapshot(){return a.idle;},
    dispose(){disposed=true;cancelAnimationFrame(raf);container.innerHTML='';},
  };
}
