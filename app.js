const menu=document.querySelector('.menu');const nav=document.querySelector('.nav nav');menu?.addEventListener('click',()=>{const open=menu.getAttribute('aria-expanded')!=='true';menu.setAttribute('aria-expanded',String(open));menu.textContent=open?'关闭':'菜单';nav.classList.toggle('open',open)});nav?.addEventListener('click',e=>{if(e.target.closest('a')){nav.classList.remove('open');menu?.setAttribute('aria-expanded','false');if(menu)menu.textContent='菜单'}});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&nav?.classList.contains('open')){nav.classList.remove('open');menu.setAttribute('aria-expanded','false');menu.textContent='菜单';menu.focus()}});document.querySelectorAll('[data-filter]').forEach(button=>button.addEventListener('click',()=>{const filter=button.dataset.filter;document.querySelectorAll('[data-filter]').forEach(b=>{const active=b===button;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))});let count=0;document.querySelectorAll('.work-group').forEach(group=>{group.hidden=filter!=='all'&&group.dataset.category!==filter;if(!group.hidden)count+=group.querySelectorAll('article').length});const status=document.querySelector('#filter-status');if(status)status.textContent=`显示 ${count} 个项目`}));

/* 从案例返回后恢复筛选条件与浏览位置 */
(() => {
  const KEY = 'fl-portfolio-browse';
  const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const write = (patch) => { try { sessionStorage.setItem(KEY, JSON.stringify({ ...read(), ...patch })); } catch {} };

  const saved = read();
  if (saved.filter && saved.filter !== 'all') {
    const btn = document.querySelector(`[data-filter="${saved.filter}"]`);
    if (btn && !btn.classList.contains('active')) btn.click();
  }
  if (typeof saved.y === 'number' && saved.y > 0 && !location.hash) {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    requestAnimationFrame(() => requestAnimationFrame(() => scrollTo(0, saved.y)));
  }

  document.querySelectorAll('[data-filter]').forEach(b =>
    b.addEventListener('click', () => write({ filter: b.dataset.filter })));
  document.querySelectorAll('.project a[href], .more-row a[href]').forEach(a =>
    a.addEventListener('click', () => write({
      y: scrollY,
      filter: document.querySelector('[data-filter].active')?.dataset.filter || 'all',
    })));
})();

/* 键盘模态：按 Tab 后保证焦点框可见（不依赖 :focus-visible 启发式） */
addEventListener('keydown', (e) => {
  if (e.key === 'Tab') document.body.classList.add('using-keyboard');
});
addEventListener('pointerdown', () => document.body.classList.remove('using-keyboard'));
