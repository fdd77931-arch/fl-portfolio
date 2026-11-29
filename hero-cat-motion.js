(() => {
  const video = document.querySelector('.cat-motion');
  const scene = video.closest('.hero-visual');
  const control = document.querySelector('.cat-motion-control');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = false;
  let userPaused = false;
  let playRequest = 0;

  function showControl() {
    const label = userPaused ? '播放小猫动画' : '暂停小猫动画';
    control.classList.toggle('is-paused', userPaused);
    control.setAttribute('aria-label', label);
    control.title = label;
    control.hidden = reducedMotion.matches || !visible || !!video.error;
  }

  function sync() {
    const request = ++playRequest;
    showControl();
    if (control.hidden || document.hidden || userPaused) {
      video.pause();
      if (reducedMotion.matches || video.error) video.hidden = true;
      return;
    }
    video.hidden = false;
    video.muted = true;
    if (!video.hasAttribute('src')) video.src = video.dataset.src;
    video.play().catch(() => {
      if (request !== playRequest) return;
      // Browsers with restrictive autoplay policies can start from the button.
      if (!video.readyState) video.hidden = true;
      userPaused = true;
      showControl();
    });
  }

  video.addEventListener('error', sync);
  control.addEventListener('click', () => {
    userPaused = !userPaused;
    sync();
  });
  reducedMotion.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  new IntersectionObserver(([entry]) => {
    visible = entry.intersectionRatio >= 0.05;
    sync();
  }, { threshold: 0.05 }).observe(scene);
})();
