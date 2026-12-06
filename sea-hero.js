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

async function start() {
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
    hero.classList.add('is-live');
    syncMotion();

    // 指针划过：把经过的水面连成细涟漪
    let prev = null;
    let down = null;
    const interactive = () => coast && !paused && !reducedMotion.matches;
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || !interactive()) return;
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
    hero.classList.add('is-static');
  }
}

function enablePreviewRipples() {
  let lastRipple = -Infinity;
  function ripple(event) {
    if (hero.classList.contains('is-live') || reducedMotion.matches) return;
    if (event.type === 'pointermove' && (event.pointerType === 'touch' || event.buttons)) return;
    const now = performance.now();
    if (event.type === 'pointermove' && now - lastRipple < 110) return;
    lastRipple = now;
    const rect = hero.getBoundingClientRect();
    const ring = document.createElement('span');
    ring.className = 'preview-ripple';
    ring.setAttribute('aria-hidden', 'true');
    ring.style.left = (event.clientX - rect.left) + 'px';
    ring.style.top = (event.clientY - rect.top) + 'px';
    hero.append(ring);
    ring.animate([
      { transform: 'translate(-50%, -50%) scale(.18)', opacity: .8 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 0 }
    ], { duration: 850, easing: 'ease-out' }).finished.then(() => ring.remove());
  }
  canvas.addEventListener('pointermove', ripple, { passive: true });
  canvas.addEventListener('pointerdown', ripple, { passive: true });
}

if (canvas && hero && pauseBtn) {
  enablePreviewRipples();
  start();
}
