/* 格物手记 · private internship field notes
 * Plaintext exists only in this tab's memory after a successful local decrypt.
 */
(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ESC_MAP[char]);

  const state = {
    blob: null,
    data: null,
    busy: false,
    activeId: 'overview',
    scrollQueued: false,
    toastTimer: null
  };

  const TONE_COLORS = {
    origin: '#1b746e',
    delivery: '#9a5e2c',
    corpus: '#3c6392',
    trust: '#ad513c',
    sourcing: '#756529',
    role: '#77506c'
  };

  const bytesToB64 = bytes => {
    let binary = '';
    bytes.forEach(byte => { binary += String.fromCharCode(byte); });
    return btoa(binary);
  };

  const b64ToBytes = value => {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  };

  const concatBytes = (a, b) => {
    const out = new Uint8Array(a.length + b.length);
    out.set(a, 0);
    out.set(b, a.length);
    return out;
  };

  /* ─────────────────────────────── lock screen */

  function init() {
    bindLockScreen();
    window.addEventListener('scroll', queueScrollUpdate, { passive: true });
    window.addEventListener('resize', queueScrollUpdate);
    window.addEventListener('keydown', event => {
      if (event.key === 'Escape' && document.body.classList.contains('menu-open')) closeMenu();
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted && state.data) lockArchive();
    });
    const input = $('#lock-passphrase');
    // Do not pull small touch screens straight down to the form; keep the editorial intro in view.
    if (input && window.matchMedia('(min-width: 761px) and (pointer: fine)').matches) {
      window.setTimeout(() => input.focus({ preventScroll: true }), 280);
    }
  }

  function bindLockScreen() {
    const form = $('#unlock-form');
    const input = $('#lock-passphrase');
    const button = $('#unlock-button');
    const message = $('#unlock-message');
    const toggle = $('#toggle-passphrase');
    if (!form || !input || !button) return;

    input.addEventListener('input', () => {
      message.textContent = '';
      message.classList.remove('ok');
      input.removeAttribute('aria-invalid');
    });

    toggle?.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.textContent = show ? '隐藏' : '显示';
      toggle.setAttribute('aria-pressed', String(show));
      toggle.setAttribute('aria-label', show ? '隐藏口令' : '显示口令');
      input.focus();
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (state.busy) return;
      const passphrase = input.value.trim();
      if (!passphrase) {
        message.textContent = '请先输入访问口令。';
        message.classList.remove('ok');
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }

      if (!window.crypto?.subtle) {
        message.textContent = '当前浏览器不支持 Web Crypto，请换用较新的浏览器并通过 HTTPS 打开。';
        return;
      }

      state.busy = true;
      button.disabled = true;
      input.disabled = true;
      button.setAttribute('aria-busy', 'true');
      $('.submit-label', button).textContent = '正在本机解密…';
      message.textContent = '正在校验口令并解开档案，请稍候。';
      message.classList.remove('ok');

      try {
        if (!state.blob) {
          const response = await fetch('./data.enc.json', { cache: 'no-store' });
          if (!response.ok) throw new Error(`encrypted data unavailable (${response.status})`);
          state.blob = await response.json();
        }
        const data = await decryptArchive(passphrase, state.blob);
        if (!data || !Array.isArray(data.chapters) || !data.meta || !data.overview) throw new Error('unexpected archive payload');
        state.data = data;
        input.value = '';
        message.textContent = '口令正确。';
        message.classList.add('ok');
        revealArchive();
      } catch (error) {
        const isCryptoFailure = error && (error.name === 'OperationError' || error.name === 'DataError');
        message.textContent = isCryptoFailure
          ? '口令不正确，或密文包已损坏。请检查后重试。'
          : '暂时无法读取密文包。请确认网络正常，并通过 HTTPS 或 localhost 打开。';
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        input.select();
      } finally {
        state.busy = false;
        button.disabled = false;
        input.disabled = false;
        button.removeAttribute('aria-busy');
        $('.submit-label', button).textContent = '解密并进入';
      }
    });
  }

  async function decryptArchive(passphrase, payload) {
    if (payload.format !== 'fl-internship-journal' || payload.version !== 1) throw new Error('unsupported archive envelope');
    if (payload.kdf !== 'PBKDF2-HMAC-SHA256' || payload.cipher !== 'AES-256-GCM') throw new Error('unsupported cryptography');
    const encoder = new TextEncoder();
    const rawKey = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: b64ToBytes(payload.salt), iterations: payload.iterations, hash: 'SHA-256' },
      rawKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const encrypted = concatBytes(b64ToBytes(payload.ciphertext), b64ToBytes(payload.tag));
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(payload.iv), additionalData: encoder.encode(payload.aad), tagLength: 128 },
      key,
      encrypted
    );
    return JSON.parse(new TextDecoder().decode(plain));
  }

  function revealArchive() {
    const lockScreen = $('#lock-screen');
    const app = $('#app');
    renderArchive();
    lockScreen.hidden = true;
    app.hidden = false;
    document.body.classList.remove('is-locked', 'menu-open');
    document.body.classList.add('is-unlocked');
    document.title = `${state.data.meta.name} · 私密档案`;
    app.classList.remove('is-revealed');
    void app.offsetWidth;
    app.classList.add('is-revealed');
    const menuButton = $('#menu-toggle');
    if (menuButton) menuButton.setAttribute('aria-expanded', 'false');
    state.activeId = null;
    bindArchiveChrome();
    updateActiveNav('overview');
    requestAnimationFrame(() => {
      queueScrollUpdate();
      const hash = decodeURIComponent(location.hash.replace(/^#/, ''));
      const target = hash && document.getElementById(hash);
      if (target) target.scrollIntoView({ block: 'start' });
      else {
        window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
        $('#content')?.focus({ preventScroll: true });
      }
    });
  }

  function lockArchive() {
    const content = $('#content');
    if (content) content.replaceChildren();
    state.data = null;
    state.activeId = 'overview';
    const app = $('#app');
    const lockScreen = $('#lock-screen');
    if (app) {
      app.hidden = true;
      app.classList.remove('is-revealed');
    }
    if (lockScreen) lockScreen.hidden = false;
    document.body.classList.remove('is-unlocked', 'menu-open');
    document.body.classList.add('is-locked');
    document.title = '格物手记 · 私密档案';
    try { history.replaceState(null, '', location.pathname + location.search); } catch { /* ignore */ }
    const input = $('#lock-passphrase');
    if (input) {
      input.value = '';
      input.type = 'password';
      input.removeAttribute('aria-invalid');
      input.disabled = false;
    }
    const message = $('#unlock-message');
    if (message) { message.textContent = ''; message.classList.remove('ok'); }
    const button = $('#unlock-button');
    if (button) { button.disabled = false; $('.submit-label', button).textContent = '解密并进入'; }
    const toggle = $('#toggle-passphrase');
    if (toggle) { toggle.textContent = '显示'; toggle.setAttribute('aria-pressed', 'false'); }
    const bar = $('#reading-bar');
    if (bar) bar.style.width = '0%';
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    if (window.matchMedia('(min-width: 761px) and (pointer: fine)').matches) {
      window.setTimeout(() => $('#lock-passphrase')?.focus({ preventScroll: true }), 80);
    }
  }

  /* ─────────────────────────────── archive chrome */

  let archiveChromeBound = false;

  function bindArchiveChrome() {
    if (archiveChromeBound) return;
    archiveChromeBound = true;
    $('#lock-now')?.addEventListener('click', lockArchive);
    $('#home-button')?.addEventListener('click', () => {
      closeMenu();
      $('#overview')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('#menu-toggle')?.addEventListener('click', () => {
      document.body.classList.contains('menu-open') ? closeMenu() : openMenu();
    });
    $('#menu-scrim')?.addEventListener('click', closeMenu);
    window.addEventListener('hashchange', () => {
      if (!state.data) return;
      const id = decodeURIComponent(location.hash.replace(/^#/, ''));
      if (!id) return;
      const target = document.getElementById(id);
      if (target) target.scrollIntoView({ block: 'start' });
      closeMenu();
    });
  }

  function openMenu() {
    document.body.classList.add('menu-open');
    $('#menu-toggle')?.setAttribute('aria-expanded', 'true');
  }

  function closeMenu() {
    document.body.classList.remove('menu-open');
    $('#menu-toggle')?.setAttribute('aria-expanded', 'false');
  }

  function updateActiveNav(id) {
    if (state.activeId === id) return;
    state.activeId = id;
    $$('.side-link').forEach(link => {
      const active = link.dataset.target === id;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    const entry = state.data ? [...state.data.chapters, { id: 'overview', title: '总览' }].find(item => item.id === id) : null;
    const label = $('#current-chapter');
    if (label) label.textContent = entry ? entry.title : (id === 'closing' ? '留档说明' : '总览');
  }

  function queueScrollUpdate() {
    if (state.scrollQueued || !state.data) return;
    state.scrollQueued = true;
    requestAnimationFrame(() => {
      state.scrollQueued = false;
      updateOnScroll();
    });
  }

  function updateOnScroll() {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    const bar = $('#reading-bar');
    if (bar) bar.style.width = `${Math.round(ratio * 1000) / 10}%`;

    const sections = [$('#overview'), ...state.data.chapters.map(chapter => document.getElementById(chapter.id)), $('#closing')].filter(Boolean);
    const threshold = Math.min(window.innerHeight * 0.32, 230);
    let current = sections[0];
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= threshold) current = section;
      else break;
    }
    updateActiveNav(current.id || 'overview');
  }

  function showToast(text) {
    const toast = $('#toast');
    if (!toast) return;
    toast.textContent = text;
    toast.classList.add('is-visible');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 2600);
  }

  /* ─────────────────────────────── rendering */

  function renderArchive() {
    const data = state.data;
    const sideNav = $('#side-nav');
    const sideDate = $('#side-date');
    if (sideDate) sideDate.textContent = `ARCHIVED ${data.meta.archived.replaceAll('-', '.')}`;
    if (sideNav) {
      sideNav.innerHTML = [
        `<a class="side-link is-active" href="#overview" data-target="overview" aria-current="location"><span class="n">00</span><span class="t">总览 · 阅读地图</span></a>`,
        ...data.chapters.map(chapter => `<a class="side-link" href="#${esc(chapter.id)}" data-target="${esc(chapter.id)}"><span class="n">${esc(chapter.no)}</span><span class="t">${esc(chapter.title)}</span></a>`)
      ].join('');
    }
    const content = $('#content');
    content.innerHTML = `<div class="page-inner">${renderOverview(data)}${data.chapters.map((chapter, index) => renderChapter(chapter, index, data)).join('')}${renderClosing(data)}</div>`;
    $$('a[href^="#"]', content).forEach(link => link.addEventListener('click', closeMenu));
  }

  function renderOverview(data) {
    const { meta, overview } = data;
    return `
      <section class="overview-page" id="overview" aria-labelledby="overview-title">
        <div class="overview-hero">
          <div>
            <p class="eyebrow"><span></span>${esc(overview.eyebrow)}</p>
            <h1 class="overview-title" id="overview-title">${esc(overview.title)}</h1>
            <p class="overview-lede">${esc(overview.lede)}</p>
            <p class="overview-note">${esc(overview.note)}</p>
          </div>
          <div class="orbit-art" aria-hidden="true">${orbitArt()}</div>
        </div>
        <div class="overview-stats" aria-label="档案速览">
          ${overview.stats.map(stat => `<div class="stat-item"><span class="stat-value">${esc(stat.value)}</span><span class="stat-label">${esc(stat.label)}</span><span class="stat-note">${esc(stat.note)}</span></div>`).join('')}
        </div>
        <div class="overview-toc">
          <div class="overview-toc-head"><h2>六条线索，一册手记</h2><span>CONTENTS / 01—06</span></div>
          <div class="toc-grid">
            ${overview.chapters.map(chapter => `<a class="toc-card" href="#${esc(chapter.id)}" style="--accent:${TONE_COLORS[chapter.id] || '#1e6f69'};"><span class="toc-no">${esc(chapter.no)}</span><span><strong class="toc-title">${esc(chapter.title)}</strong><span class="toc-summary">${esc(chapter.summary)}</span></span><span class="toc-arrow" aria-hidden="true">↗</span></a>`).join('')}
          </div>
        </div>
        <div class="overview-timeline">
          <p class="section-label">看点时间轴 · 按录屏浏览顺序</p>
          <div class="timeline-list">
            ${overview.timeline.map(item => `<div class="timeline-row"><span class="timeline-time">${esc(item.time)}</span><strong class="timeline-title">${esc(item.title)}</strong><span class="timeline-text">${esc(item.text)}</span></div>`).join('')}
          </div>
          <div class="reading-legend" aria-label="阅读标记说明">
            <div class="legend-item"><span class="legend-code">SOURCE / 录屏口径</span><strong>材料当时怎么写</strong><span>只复述画面里出现的信息，不把它自动升级为已核实事实。</span></div>
            <div class="legend-item"><span class="legend-code">EDITOR'S NOTE / 整理者按</span><strong>我如何理解它</strong><span>从材料抽出的产品方法，与原文事实分开放。</span></div>
            <div class="legend-item"><span class="legend-code">BOUNDARY / 边界</span><strong>哪里还不能下结论</strong><span>遮挡、过时、OCR 不稳或未展示的部分，保持未知。</span></div>
          </div>
        </div>
      </section>`;
  }

  function orbitArt() {
    return `
      <svg viewBox="0 0 240 240" fill="none" role="img" aria-label="科研观察轨道图">
        <defs><radialGradient id="orbitGlow" cx="50%" cy="48%" r="58%"><stop offset="0" stop-color="#e4d6b8" stop-opacity=".5"/><stop offset="1" stop-color="#e4d6b8" stop-opacity="0"/></radialGradient></defs>
        <circle cx="120" cy="120" r="105" stroke="#a88957" stroke-opacity=".42"/>
        <circle cx="120" cy="120" r="84" stroke="#285f59" stroke-opacity=".38" stroke-dasharray="2 6"/>
        <circle cx="120" cy="120" r="65" fill="url(#orbitGlow)" stroke="#9d7c49" stroke-opacity=".38"/>
        <path d="M120 15 C76 57 73 178 120 225" stroke="#356e66" stroke-opacity=".48"/>
        <path d="M20 120 C65 82 180 76 222 120" stroke="#9d7c49" stroke-opacity=".5"/>
        <circle cx="120" cy="120" r="29" fill="#183e3b"/>
        <text x="120" y="125" text-anchor="middle" fill="#f2e4c1" font-family="Georgia, serif" font-size="15" letter-spacing="1">AI4S</text>
        <circle cx="120" cy="15" r="4" fill="#b48445"/><circle cx="222" cy="120" r="4" fill="#b48445"/><circle cx="120" cy="225" r="4" fill="#b48445"/><circle cx="20" cy="120" r="4" fill="#b48445"/>
        <text x="120" y="8" text-anchor="middle" fill="#765c35" font-size="7.5" font-family="Arial, sans-serif" letter-spacing="1.8">WORKFLOW</text>
        <text x="231" y="123" fill="#765c35" font-size="7.5" font-family="Arial, sans-serif" letter-spacing="1.4" transform="rotate(90 231 123)">EVIDENCE</text>
        <text x="120" y="238" text-anchor="middle" fill="#765c35" font-size="7.5" font-family="Arial, sans-serif" letter-spacing="1.8">DELIVERY</text>
        <text x="10" y="123" fill="#765c35" font-size="7.5" font-family="Arial, sans-serif" letter-spacing="1.4" transform="rotate(-90 10 123)">SCALE</text>
      </svg>`;
  }

  function renderChapter(chapter, index, data) {
    const next = data.chapters[index + 1];
    const nextLabel = next ? next.title : data.closing.title;
    const nextHash = next ? next.id : 'closing';
    const nextKicker = next ? 'NEXT / 下一章' : 'CLOSING / 合上这册';
    return `
      <article class="chapter" id="${esc(chapter.id)}" data-tone="${esc(chapter.id)}" aria-labelledby="${esc(chapter.id)}-title">
        <header class="chapter-head">
          <span class="chapter-no" aria-hidden="true">${esc(chapter.no)}</span>
          <p class="chapter-kicker">${esc(chapter.no)} / ${esc(chapter.kicker)}</p>
          <h2 class="chapter-title" id="${esc(chapter.id)}-title">${esc(chapter.title)}</h2>
          <p class="chapter-deck">${esc(chapter.deck)}</p>
        </header>
        <div class="chapter-body">${chapter.blocks.map(renderBlock).join('')}</div>
        <footer class="chapter-foot">
          <a class="next-link" href="#${esc(nextHash)}"><span><small>${esc(nextKicker)}</small><strong>${esc(nextLabel)}</strong></span><span class="arr" aria-hidden="true">→</span></a>
        </footer>
      </article>`;
  }

  function renderBlock(block) {
    switch (block.type) {
      case 'p':
        return `<p>${esc(block.text)}</p>`;
      case 'heading':
        return `<div class="block-heading"><h3>${esc(block.text)}</h3></div>`;
      case 'quote':
        return `<div class="quote-block"><blockquote>${esc(block.text)}</blockquote>${block.cite ? `<cite>${esc(block.cite)}</cite>` : ''}</div>`;
      case 'callout': {
        const labels = { source: '录屏材料口径', warn: '局限与边界', insight: '整理者按', note: '补充说明' };
        return `<aside class="callout ${esc(block.tone || 'source')}" role="note"><span class="callout-label">${esc(labels[block.tone] || '补充说明')}</span><strong class="callout-title">${esc(block.title)}</strong><p>${esc(block.text)}</p></aside>`;
      }
      case 'cards':
        return `<div class="info-grid">${block.items.map(item => `<section class="info-card">${item.tag ? `<span class="info-tag">${esc(item.tag)}</span>` : ''}<h4>${esc(item.title)}</h4><p>${esc(item.text)}</p></section>`).join('')}</div>`;
      case 'stats':
        return `<div class="stats-grid">${block.items.map(stat => `<div class="stat-item"><span class="stat-value">${esc(stat.value)}</span><span class="stat-label">${esc(stat.label)}</span><span class="stat-note">${esc(stat.note || '')}</span></div>`).join('')}</div>`;
      case 'steps':
        return `<ol class="steps">${block.items.map((item, i) => `<li class="step"><span class="step-no" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span><div class="step-content"><span class="step-title">${esc(item.title)}</span><span class="step-text">${esc(item.text)}</span></div></li>`).join('')}</ol>`;
      case 'table':
        return `<div class="table-wrap"><div class="table-scroll" role="region" aria-label="资料表格" tabindex="0"><table class="doc-table"><thead><tr>${block.columns.map(col => `<th scope="col">${esc(col)}</th>`).join('')}</tr></thead><tbody>${block.rows.map(row => `<tr>${row.map(cell => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${block.note ? `<p class="table-note">${esc(block.note)}</p>` : ''}</div>`;
      case 'chips':
        return `<div class="chips-block">${block.title ? `<span class="chips-title">${esc(block.title)}</span>` : ''}<div class="chips">${block.items.map(item => `<span class="chip">${esc(item)}</span>`).join('')}</div></div>`;
      case 'framework':
        return `<div class="framework">${block.items.map(item => `<div class="trust-row"><span class="trust-code" aria-hidden="true">${esc(item.code)}</span><div class="trust-who"><small>${esc(item.dimension)}</small><h4>${esc(item.product)}</h4></div><span class="trust-arrow" aria-hidden="true">→</span><div class="trust-record"><small>留下的记录</small><strong>${esc(item.record)}</strong></div></div>`).join('')}</div>${block.note ? `<p class="framework-note">${esc(block.note)}</p>` : ''}`;
      case 'details':
        return `<div class="details">${block.items.map(item => `<section class="detail-card"><span class="detail-tag">${esc(item.tag)}</span><h4>${esc(item.title)}</h4><p class="detail-lead">${esc(item.lead)}</p><ul>${item.bullets.map(bullet => `<li>${esc(bullet)}</li>`).join('')}</ul></section>`).join('')}</div>`;
      default:
        return '';
    }
  }

  function renderClosing(data) {
    const closing = data.closing;
    const meta = data.meta;
    return `
      <section class="closing" id="closing" aria-labelledby="closing-title">
        <div class="closing-card">
          <p class="closing-eyebrow">${esc(closing.eyebrow)}</p>
          <h2 class="closing-title" id="closing-title">${esc(closing.title)}</h2>
          <div class="closing-copy">${closing.paragraphs.map(text => `<p>${esc(text)}</p>`).join('')}</div>
          <ul class="takeaway-list">${closing.takeaways.map((text, i) => `<li><span class="quote-index">${String(i + 1).padStart(2, '0')}</span><span>${esc(text)}</span></li>`).join('')}</ul>
        </div>
        <div class="boundary">
          <h3>留档边界 · 方法与限制</h3>
          <ul>${closing.boundary.map(text => `<li>${esc(text)}</li>`).join('')}</ul>
        </div>
        <p style="margin:0;color:#76847b;font-size:10px;line-height:1.8;letter-spacing:.03em;">源文件：${esc(meta.source.file)} · ${esc(meta.source.duration)} · ${esc(meta.source.resolution)}<br>${esc(meta.legal)}</p>
        <a class="return-top" href="#overview">↑ 回到档案总览</a>
      </section>`;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
