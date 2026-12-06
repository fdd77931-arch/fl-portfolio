/* 浅海首屏：基于 Nitor Maris 参考场景（潮汐浅海 + 沙床字样 + 鱼群）。
   固定在一个安静的午后潮位；指针划过泛起涟漪，轻点水面也有同样反馈；
   保留暂停开关；“减少动态效果”或 WebGL 不可用时给出静态画面。 */

const canvas = document.getElementById('sea');
const hero = document.querySelector('.sea-hero');
const pauseBtn = document.querySelector('.sea-pause');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let coast = null;
let world = null;          // 固定的潮汐世界（午后光、标准取景）
let ambient = 0;           // 场景环境时间（水光、鱼群）
let openT = 0;             // 开场取景推进 0→1
let paused = false;
let visible = true;
let raf = 0;
let last = 0;

const OPEN_FROM = 0.12;    // 开场从稍远的取景推近
const OPEN_TO = 0.5;       // 参考场景的标准取景
const OPEN_SECONDS = 1.8;

function frameWorld() {
  const t = Math.min(1, openT);
  const eased = t * t * (3 - 2 * t);
  return { ...world, progress: OPEN_FROM + (OPEN_TO - OPEN_FROM) * eased };
}

function paint(dt, animate) {
  coast.draw({ world: frameWorld(), ambientSeconds: ambient, dt, animate });
}

function loop() {
  if (raf) return;
  raf = requestAnimationFrame((now) => {
    raf = 0;
    const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 1 / 60;
    last = now;
    ambient += dt;
    if (openT < 1) openT = Math.min(1, openT + dt / OPEN_SECONDS);
    paint(dt, true);
    if (!paused && visible && !document.hidden) loop();
  });
}

function stillFrame() {
  paint(0, false); // 定格：水光与鱼群静止，涟漪不再扩散
}

function setPaused(value) {
  paused = value;
  last = 0;
  pauseBtn.classList.toggle('is-paused', paused);
  pauseBtn.setAttribute('aria-pressed', String(paused));
  const label = paused ? '播放海面动画' : '暂停海面动画';
  pauseBtn.setAttribute('aria-label', label);
  pauseBtn.title = label;
  if (paused) stillFrame();
  else loop();
}

function syncMotion() {
  if (!coast) return;
  if (reducedMotion.matches) {
    pauseBtn.hidden = true;
    openT = 1;
    stillFrame();
  } else {
    pauseBtn.hidden = false;
    if (!paused) loop(); else stillFrame();
  }
}

async function start(stopPreview) {
  try {
    const [{ createScene }, { worldAtHours }] = await Promise.all([
      import('./sea/water-object-study/coastal-scene.js'),
      import('./sea/tide.js'),
    ]);
    // 14:30 的午后光，潮位让浅沙与岸线都在画面里。
    world = worldAtHours(2.5, OPEN_TO);
    if (reducedMotion.matches) openT = 1;
    coast = await createScene(canvas);
    coast.resize();
    paint(0, false);
    stopPreview();
    hero.classList.add('is-live');
    syncMotion();

    // 指针划过：把经过的水面连成细涟漪
    let prev = null;
    let down = null;
    const interactive = () => coast && !paused && !reducedMotion.matches;
    canvas.addEventListener('pointermove', (e) => {
      if (!e.isPrimary || !interactive()) return;
      const hit = coast.hit(e.clientX, e.clientY, world);
      if (!hit) { prev = null; coast.endPointer(); return; }
      const now = performance.now();
      if (prev && now > prev.time) {
        coast.move({ from: prev.uv, to: hit.uv, duration: (now - prev.time) / 1000, radius: hit.brushRadius, gain: 1 });
      }
      prev = { uv: hit.uv, time: now };
    }, { passive: true });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      if (!interactive()) { down = null; return; }
      const hit = coast.hit(e.clientX, e.clientY, world);
      down = { x: e.clientX, y: e.clientY, time: performance.now(), type: e.pointerType, moved: false };
      prev = null;
      if (hit) prev = { uv: hit.uv, time: performance.now() };
      if (hit && e.pointerType === 'mouse') {
        coast.inject({ from: hit.uv, to: hit.uv, strength: 0.0036, radius: hit.brushRadius * 1.35 });
      }
    }, { passive: true });
    canvas.addEventListener('pointerup', (e) => {
      if (down && down.type !== 'mouse' && interactive()) {
        const distance = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        const duration = performance.now() - down.time;
        if (distance < 10 && duration < 500) {
          const hit = coast.hit(e.clientX, e.clientY, world);
          if (hit) coast.inject({ from: hit.uv, to: hit.uv, strength: 0.0036, radius: hit.brushRadius * 1.35 });
        }
      }
      down = null; prev = null; coast?.endPointer();
    }, { passive: true });
    canvas.addEventListener('pointercancel', () => { down = null; prev = null; coast?.endPointer(); }, { passive: true });
    canvas.addEventListener('pointerleave', () => { prev = null; coast?.endPointer(); }, { passive: true });

    pauseBtn.addEventListener('click', () => setPaused(!paused));

    new ResizeObserver(() => {
      if (!coast) return;
      coast.resize();
      if (paused || reducedMotion.matches) stillFrame();
    }).observe(hero);

    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      last = 0;
      if (visible) { if (!paused && !reducedMotion.matches) loop(); }
    }, { threshold: 0.02 }).observe(hero);

    document.addEventListener('visibilitychange', () => {
      last = 0;
      if (!document.hidden && visible && !paused && !reducedMotion.matches) loop();
    });

    reducedMotion.addEventListener('change', syncMotion);
  } catch (error) {
    // WebGL 不可用：保留 CSS 静态海面与全部文字、按钮
    console.warn('浅海场景不可用，显示静态海面。', error);
    // Keep the running lightweight surface if WebGL initialization fails.
  }
}


function startShallowWater() {
  // A separate surface also works after a failed WebGL context allocation.
  const surface = document.createElement('canvas');
  surface.className = 'shoal-surface';
  surface.setAttribute('aria-hidden', 'true');
  canvas.before(surface);
  const ctx = surface.getContext('2d');
  if (!ctx) return () => {};
  const lifecycle = new AbortController();
  const signal = lifecycle.signal;
  hero.classList.add('is-shallow');
  let width, height, time = 0, lastFrame = 0, timer = 0;
  let onScreen = true;
  let resting = reducedMotion.matches;
  let splash = null;
  const poster = hero.querySelector('picture img');
  const water = document.createElement('canvas');
  const waterCtx = water.getContext('2d');
  const waves = [];
  let previous = null;
  function disturb(event, point, moving) {
    if (event.target.closest('a,button')) return;
    const now = performance.now();
    const rect = hero.getBoundingClientRect();
    const current = { x: point.clientX - rect.left, y: point.clientY - rect.top, born: now };
    const from = moving && previous && now-previous.born < 180 ? previous : current;
    if (moving && from !== current && Math.hypot(current.x-from.x,current.y-from.y) < 3) return;
    waves.push({ from, to: current, born: now });
    if (waves.length > 64) waves.shift();
    previous = current;
    splash = { ...current, time };
    if (!timer) tick(now);
  }
  for (const type of ['touchend', 'touchcancel', 'pointerleave']) {
    hero.addEventListener(type, () => { previous = null; }, { signal });
  }
  // Receive native touches on the whole hero, including over transparent layers.
  for (const type of ['touchstart', 'touchmove']) {
    hero.addEventListener(type, event => {
      if (event.touches.length === 1) disturb(event, event.touches[0], type === 'touchmove');
    }, { passive: true, capture: true, signal });
  }
  for (const type of ['pointerdown', 'pointermove']) {
    hero.addEventListener(type, event => {
      if (event.pointerType !== 'touch') disturb(event, event, type === 'pointermove');
    }, { passive: true, signal });
  }

  function drawWater(now) {
    if (!poster.naturalWidth || !width || !height) return;
    const w = water.width, h = water.height;
    const cover = Math.max(w / poster.naturalWidth, h / poster.naturalHeight);
    const sw = w / cover, sh = h / cover;
    const left = (poster.naturalWidth - sw) / 2, top = (poster.naturalHeight - sh) / 2;
    // Refract the actual seabed and lettering in narrow horizontal bands.
    for (let y = 0; y < h; y += 3) {
      const offset = 3.8 * Math.sin(y * .043 + time * 1.8) + 2.4 * Math.sin(y * .021 - time * 1.3);
      const lift = 1.8 * Math.sin(y * .035 - time);
      waterCtx.drawImage(poster, left, top + (y + 3 + lift) * (sh - 7/cover) / h,
        sw, 3 / cover, offset - 8, y, w + 16, 3);
    }
    ctx.drawImage(water, 0, 0, width, height);
    const duration = reducedMotion.matches ? 360 : 1400;
    while (waves.length && now - waves[0].born >= duration) waves.shift();
    for (const wave of waves) {
      const progress = (now - wave.born) / duration;
      const {from, to} = wave;
      const dx = to.x-from.x, dy = to.y-from.y;
      const length = Math.hypot(dx, dy);
      const spread = 4 + 22 * progress;
      const angle = Math.atan2(dy, dx);
      // Re-sample the seabed on both banks of the connected stroke.
      for (const side of [-1, 1]) {
        const nx = -Math.sin(angle)*side, ny = Math.cos(angle)*side;
        ctx.save();
        ctx.translate(from.x+nx*spread, from.y+ny*spread);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(-4,0);
        ctx.bezierCurveTo(0,-spread*.52,length,-spread*.52,length+4,0);
        ctx.bezierCurveTo(length,spread*.48,0,spread*.48,-4,0);
        ctx.clip();
        ctx.rotate(-angle);
        ctx.globalAlpha = (1-progress)*.95;
        ctx.drawImage(water,-from.x-nx*(spread-6),-from.y-ny*(spread-6),width,height);
        ctx.restore();
      }
    }
  }
  const fish = [[.12,.23,17], [.19,.26,13], [.24,.20,16], [.46,.39,19], [.54,.36,14], [.73,.17,15]];

  function draw() {
    ctx.clearRect(0, 0, width, height);
    drawWater(performance.now());
    // Light travelling across the sand beneath the fish.
    const x = width * (.42 + .14 * Math.sin(time * .25));
    const light = ctx.createRadialGradient(x,height*.48,0,x,height*.48,width*.68);
    light.addColorStop(0, 'rgba(193,249,225,.14)');
    light.addColorStop(1, 'rgba(193,249,225,0)');
    ctx.fillStyle = light;
    ctx.fillRect(0,0,width,height);
    fish.forEach(([start, depth, size], i) => {
      const phase = time * 3 + i;
      const px = ((start * width + time * (12 + i % 3)) % (width + 60)) - 30;
      const py = height * depth + Math.sin(time * .55 + i) * 9;
      ctx.save();
      const distance = splash ? Math.hypot(px - splash.x, py - splash.y) : Infinity;
      const age = splash ? time - splash.time : Infinity;
      const dart = age < 1.6 ? Math.sin(Math.PI * age / 1.6) * Math.max(0,1-distance/150) : 0;
      ctx.translate(px + 24*dart, py + (splash && py < splash.y ? -1 : 1)*12*dart);
      ctx.rotate(Math.cos(time * .55 + i) * .23);
      ctx.scale(size / 18, size / 18);
      ctx.fillStyle = '#71b7bf';
      ctx.beginPath();
      ctx.moveTo(-5, 0);
      ctx.lineTo(-12, -3 + Math.sin(phase)*2);
      ctx.lineTo(-11, 3 + Math.sin(phase)*2);
      ctx.fill();
      const body = ctx.createLinearGradient(0,-3,0,3);
      body.addColorStop(0,'#bbded9'); body.addColorStop(.42,'#629ba9'); body.addColorStop(1,'#316e80');
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.ellipse(0,0,8,2.8,0,0,2*Math.PI); ctx.fill();
      ctx.restore();
    });
  }

  function tick(now) {
    timer = 0;
    if ((resting && !waves.length) || !onScreen || document.hidden) { lastFrame = 0; return; }
    if (!lastFrame || now - lastFrame >= 32) {
      if (lastFrame && !resting) time += Math.min((now-lastFrame)/1000,.1);
      lastFrame = now;
      draw();
    }
    timer = requestAnimationFrame(tick);
  }
  function sync() {
    pauseBtn.hidden = false;
    pauseBtn.classList.toggle('is-paused', resting);
    pauseBtn.setAttribute('aria-pressed', String(resting));
    pauseBtn.title = resting ? '播放海面动画' : '暂停海面动画';
    pauseBtn.setAttribute('aria-label', pauseBtn.title);
    if (!timer) tick(performance.now());
  }
  function resize() {
    width = hero.clientWidth; height = hero.clientHeight;
    water.width = Math.max(1, Math.min(960, width));
    water.height = Math.max(1, Math.round(height * water.width / width));
    const scale = Math.min(devicePixelRatio || 1, 1.5);
    surface.width = Math.round(width * scale); surface.height = Math.round(height * scale);
    ctx.setTransform(scale,0,0,scale,0,0);
    draw();
  }
  resize();
  window.addEventListener('resize', resize, { signal });
  pauseBtn.addEventListener('click', () => { resting = !resting; sync(); }, { signal });
  reducedMotion.addEventListener('change', () => { resting = reducedMotion.matches; sync(); }, { signal });
  document.addEventListener('visibilitychange', sync, { signal });
  const observer = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; sync(); });
  observer.observe(hero);
  sync();
  return () => {
    paused = resting && !reducedMotion.matches;
    lifecycle.abort();
    observer.disconnect();
    cancelAnimationFrame(timer);
    surface.remove();
    hero.classList.remove('is-shallow');
  };
}

if (canvas && hero && pauseBtn) {
  const stopPreview = startShallowWater();
  start(stopPreview);
}
