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
let pointer = null;
let handlePointer = () => {};

// Never render faster than 60 Hz on ProMotion displays. Keep elapsed time,
// rather than tying the speed of the fish/camera to the number of frames.
const FRAME_MS = 1000 / 60;
const running = () => coast && !paused && visible && !document.hidden && !reducedMotion.matches;
function stop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  last = 0;
  pointer = null;
  coast?.endPointer();
}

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
  if (raf || !running()) return;
  raf = requestAnimationFrame((now) => {
    raf = 0;
    if (!running()) return;
    if (last && now - last < FRAME_MS - 1) { loop(); return; }
    const dt = last ? Math.min(0.05, Math.max(0, (now - last) / 1000)) : 1 / 60;
    last = now;
    if (pointer) { handlePointer(pointer); pointer = null; }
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
  stop();
  pauseBtn.classList.toggle('is-paused', paused);
  pauseBtn.setAttribute('aria-pressed', String(paused));
  const label = paused ? pauseBtn.dataset.playLabel : pauseBtn.dataset.pauseLabel;
  pauseBtn.setAttribute('aria-label', label);
  pauseBtn.title = label;
  if (paused) stillFrame();
  else loop();
}

function syncMotion() {
  if (!coast) return;
  if (reducedMotion.matches) {
    stop();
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
    coast = await createScene(canvas, { prepareWorld: world });
    paint(0, false);
    hero.classList.add('is-live');
    syncMotion();

    // 指针划过：把经过的水面连成细涟漪
    let prev = null;
    let down = null;
    const interactive = running;
    handlePointer = (e) => {
      if (!e.isPrimary || !interactive()) return;
      if (e.target.closest?.('a,button,summary,input,textarea,select')) { prev = null; coast.endPointer(); return; }
      const hit = coast.hit(e.clientX, e.clientY, world);
      if (!hit) { prev = null; coast.endPointer(); return; }
      const now = performance.now();
      if (prev && now > prev.time) {
        coast.move({ from: prev.uv, to: hit.uv, duration: (now - prev.time) / 1000, radius: hit.brushRadius, gain: 1 });
      }
      prev = { uv: hit.uv, time: now };
    };
    document.addEventListener('pointermove', (e) => {
      // Raycast only the latest position once per rendered frame, not every
      // high-frequency mouse event (which may arrive at 125–1000 Hz).
      if (e.isPrimary && interactive()) pointer = e;
    }, { passive: true });
    document.addEventListener('pointerdown', (e) => {
      if (e.target.closest?.('a,button,summary,input,textarea,select')) return;
      if (e.button !== undefined && e.button !== 0) return;
      if (!interactive()) { down = null; return; }
      pointer = null;
      const hit = coast.hit(e.clientX, e.clientY, world);
      down = { x: e.clientX, y: e.clientY, time: performance.now(), type: e.pointerType, moved: false };
      prev = hit ? { uv: hit.uv, time: performance.now() } : null;
      if (hit && e.pointerType === 'mouse') {
        coast.inject({ from: hit.uv, to: hit.uv, strength: 0.0036, radius: hit.brushRadius * 1.35 });
      }
    }, { passive: true });
    document.addEventListener('pointerup', (e) => {
      if (down && down.type !== 'mouse' && interactive()) {
        const distance = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        const duration = performance.now() - down.time;
        if (distance < 10 && duration < 500) {
          const hit = coast.hit(e.clientX, e.clientY, world);
          if (hit) coast.inject({ from: hit.uv, to: hit.uv, strength: 0.0036, radius: hit.brushRadius * 1.35 });
        }
      }
      down = null; pointer = null; prev = null; coast?.endPointer();
    }, { passive: true });
    document.addEventListener('pointercancel', () => { down = null; pointer = null; prev = null; coast?.endPointer(); }, { passive: true });
    document.addEventListener('pointerleave', () => { pointer = null; prev = null; coast?.endPointer(); }, { passive: true });

    pauseBtn.addEventListener('click', () => setPaused(!paused));

    let size = `${hero.clientWidth}:${hero.clientHeight}:${devicePixelRatio}`;
    new ResizeObserver(([entry]) => {
      if (!coast) return;
      const next = `${entry.contentRect.width}:${entry.contentRect.height}:${devicePixelRatio}`;
      if (next === size) return;
      size = next;
      coast.resize();
      if (paused || reducedMotion.matches) stillFrame();
    }).observe(hero);

    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      stop();
      if (visible) { if (!paused && !reducedMotion.matches) loop(); }
    }, { threshold: 0.02 }).observe(hero);

    document.addEventListener('visibilitychange', () => {
      stop();
      if (!document.hidden && visible && !paused && !reducedMotion.matches) loop();
    });

    reducedMotion.addEventListener('change', syncMotion);
  } catch (error) {
    // WebGL 不可用：保留 CSS 静态海面与全部文字、按钮
    console.warn('浅海场景不可用，显示静态海面。', error);
    hero.classList.add('is-static');
    canvas.replaceWith(canvas.cloneNode(false));
    await import('./mobile-tide.js');
  }
}

// Let the poster, heading and navigation paint before the optional GPU scene
// creates textures and compiles shaders. Do not compete with first paint.
if (canvas && hero && pauseBtn) {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const boot = () => {
      if (document.hidden) {
        document.addEventListener('visibilitychange', boot, { once: true });
        return;
      }
      if (matchMedia('(pointer: coarse), (hover: none) and (max-width: 900px)').matches) {
        import('./mobile-tide.js');
      } else start();
    };
    if ('requestIdleCallback' in window) requestIdleCallback(boot, { timeout: 1200 });
    else setTimeout(boot, 100);
  }));
}
