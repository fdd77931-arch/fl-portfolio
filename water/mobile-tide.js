// The phone uses frames rendered by the portfolio's Kimi scene. Touches deform
// those frames through a damped wave field, independently of video autoplay.
(() => {
  const hero = document.querySelector('.sea-hero');
  const canvas = hero.querySelector('#sea');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const button = document.querySelector('.sea-pause');
  const poster = hero.querySelector('picture img');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const sheets = new Map();
  const cell = 5;
  let width, height, cols, rows, wave, old;
  let previous = null, disturbedUntil = 0, frame = 0;
  let paused = motion.matches, visible = true, request = 0, last = 0, frameClock = 0;
  let paintedFrame = -1, hadWaves = false, scratch = null;

  function sheet(number) {
    if (!sheets.has(number)) {
      const image = new Image();
      image.src = './media/mobile-tide-' + (number + 1) + '.jpg';
      sheets.set(number, image);
    }
    return sheets.get(number);
  }
  function paintImage(image, x, y, w, h) {
    const scale = Math.max(width / w, height / h);
    const sw = width / scale, sh = height / scale;
    ctx.drawImage(image, x+(w-sw)/2, y+(h-sh)/2, sw, sh, 0, 0, width, height);
  }
  function paint(now) {
    const disturbed = now < disturbedUntil;
    // The source is 16 fps: drawing the same tile at 30 fps wastes bandwidth.
    // Redraw once after a ripple settles to remove the final deformation.
    if (frame === paintedFrame && !disturbed && !hadWaves) return;
    const number = Math.floor(frame / 16);
    const image = sheet(number);
    const next = (number + 1) % 6;
    sheet(next);
    for (const key of sheets.keys()) if (key !== number && key !== next) sheets.delete(key);
    if (image.complete && image.naturalWidth) {
      const w = image.naturalWidth/4, h = image.naturalHeight/4;
      const tile = frame % 16;
      paintImage(image, (tile%4)*w, Math.floor(tile/4)*h, w, h);
    } else if (poster.complete && poster.naturalWidth) {
      paintImage(poster, 0, 0, poster.naturalWidth, poster.naturalHeight);
    } else return;
    hero.classList.add('phone-water-ready');
    paintedFrame = frame;
    hadWaves = disturbed;
    if (!disturbed) return;
    // Four-neighbour wave propagation. The surface slope refracts the image.
    for (let y=1; y<rows-1; y++) for (let x=1; x<cols-1; x++) {
      const k=y*cols+x;
      old[k]=((wave[k-1]+wave[k+1]+wave[k-cols]+wave[k+cols])*.5-old[k])*.974;
    }
    [old,wave]=[wave,old];
    const pixels=ctx.getImageData(0,0,width,height);
    const data=new Uint32Array(pixels.data.buffer);
    if (!scratch || scratch.length !== data.length) scratch = new Uint32Array(data.length);
    scratch.set(data);
    const source=scratch;
    for (let y=1; y<rows-1; y++) for (let x=1; x<cols-1; x++) {
      const k=y*cols+x;
      const dx=Math.round((wave[k-1]-wave[k+1])*1.3);
      const dy=Math.round((wave[k-cols]-wave[k+cols])*1.3);
      if (!dx && !dy) continue;
      for (let py=y*cell; py<Math.min(height,(y+1)*cell); py++) {
        const sy=Math.max(0,Math.min(height-1,py+dy))*width;
        for(let px=x*cell;px<Math.min(width,(x+1)*cell);px++)
          data[py*width+px]=source[sy+Math.max(0,Math.min(width-1,px+dx))];
      }
    }
    ctx.putImageData(pixels,0,0);
  }
  function tick(now) {
    request=0;
    if (document.hidden || !visible) { last=0; return; }
    if (!last || now-last>=32) {
      if (!paused && last) frameClock+=Math.min(now-last,100);
      const nextFrame=Math.floor(frameClock*16/1000)%96;
      const image=sheet(Math.floor(nextFrame/16));
      if (image.complete && image.naturalWidth) frame=nextFrame;
      else frameClock=frame*1000/16;
      last=now;
      paint(now);
    }
    if (!paused || now<disturbedUntil) wake();
  }
  function wake() { if (!request) request=requestAnimationFrame(tick); }
  function resize() {
    const scale=Math.min(1.25,500/hero.clientWidth,940/hero.clientHeight);
    const nextWidth=Math.max(1,Math.round(hero.clientWidth*scale));
    const nextHeight=Math.max(1,Math.round(hero.clientHeight*scale));
    if (width===nextWidth && height===nextHeight) return;
    width=canvas.width=nextWidth;
    height=canvas.height=nextHeight;
    paintedFrame=-1; scratch=null;
    cols=Math.ceil(width/cell); rows=Math.ceil(height/cell);
    wave=new Float32Array(cols*rows); old=new Float32Array(cols*rows);
    last=0; wake();
  }
  function disturb(point) {
    if (!visible || document.hidden) return;
    const rect=canvas.getBoundingClientRect();
    if (point.clientX<rect.left || point.clientX>rect.right || point.clientY<rect.top || point.clientY>rect.bottom) { previous=null; return; }
    const x=(point.clientX-rect.left)*width/rect.width/cell;
    const y=(point.clientY-rect.top)*height/rect.height/cell;
    const from=previous || {x,y};
    const steps=Math.max(1,Math.ceil(Math.hypot(x-from.x,y-from.y)));
    if(performance.now()>disturbedUntil){ wave.fill(0);old.fill(0); }
    for(let i=1;i<=steps;i++){
      const cx=Math.round(from.x+(x-from.x)*i/steps), cy=Math.round(from.y+(y-from.y)*i/steps);
      for(let j=-2;j<=2;j++)for(let k=-2;k<=2;k++){
        if(cx+k<=0 || cx+k>=cols-1 || cy+j<=0 || cy+j>=rows-1) continue;
        wave[(cy+j)*cols+cx+k]=Math.min(25,wave[(cy+j)*cols+cx+k]+7*Math.exp(-(k*k+j*j)*.45));
      }
    }
    previous={x,y};disturbedUntil=performance.now()+1700;wake();
  }
  function respond(event) {
    if (paused || !event.isPrimary || event.target.closest?.('a,button,summary,input,textarea,select')) {
      previous = null;
      return;
    }
    disturb(event);
  }
  function touch(event) {
    if (paused || event.touches.length !== 1 || event.target.closest?.('a,button,summary,input,textarea,select')) return;
    disturb(event.touches[0]);
  }
  document.addEventListener('touchstart', event => { previous = null; touch(event); }, {passive:true});
  document.addEventListener('touchmove', touch, {passive:true});
  document.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch') { previous=null; respond(event); }
  }, {passive:true});
  document.addEventListener('pointermove', event => {
    if (event.pointerType !== 'touch') respond(event);
  }, {passive:true});
  for (const type of ['pointerup','pointercancel','pointerleave']) {
    document.addEventListener(type, () => { previous=null; }, {passive:true});
  }
  function controls(){
    if (paused) disturbedUntil=0;
    button.hidden=false;
    button.classList.toggle('is-paused',paused);
    button.setAttribute('aria-pressed',String(paused));
    button.title=paused?button.dataset.playLabel:button.dataset.pauseLabel;
    button.setAttribute('aria-label',button.title);
    last=0;wake();
  }
  button.addEventListener('click',()=>{paused=!paused;controls();});
  function reflectMotionPreference() { paused=motion.matches;controls(); }
  if (motion.addEventListener) motion.addEventListener('change',reflectMotionPreference);
  else motion.addListener(reflectMotionPreference);
  window.addEventListener('resize',resize);
  document.addEventListener('visibilitychange',()=>{last=0;wake();});
  if ('IntersectionObserver' in window) new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;last=0;wake();
  }).observe(hero);
  hero.classList.add('phone-water');
  sheet(0).addEventListener('load',()=>{last=0;wake();});
  resize();controls();
})();
