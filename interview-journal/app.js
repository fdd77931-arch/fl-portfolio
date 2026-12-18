/* 面谈之间 · encrypted client-side interview journal */
(() => {
  'use strict';

  const state = {
    data: null,
    archiveQuery: '',
    archiveTheme: 'all',
    libraryCategory: '全部',
    checked: new Set(),
    toastTimer: null,
    lastPath: null
  };

  const PRIORITY = { P0: '优先改', P1: '下一场前', P2: '有空再练' };
  const NAV = [
    { id: 'overview', no: '01', label: '总览', en: 'Overview', href: '#/overview' },
    { id: 'archive', no: '02', label: '面试档案', en: 'Archive', href: '#/archive' },
    { id: 'library', no: '03', label: '表达改写', en: 'Phrase Book', href: '#/library' },
    { id: 'practice', no: '04', label: '练习清单', en: 'Practice', href: '#/practice' }
  ];

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ESC_MAP[char]);
  const nl2br = value => esc(value).replace(/\n/g, '<br>');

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

  function init() {
    loadProgress();
    bindLockScreen();
    bindEvents();
    window.addEventListener('hashchange', handleRoute);
    const input = $('#lock-passphrase');
    if (input) window.setTimeout(() => input.focus(), 250);
  }

  /* ── lock / decrypt ─────────────────────────────────────── */
  let encryptedBlob = null;

  function bindLockScreen() {
    const form = $('#unlock-form');
    const input = $('#lock-passphrase');
    const button = $('#unlock-button');
    const message = $('#unlock-message');
    const toggle = $('#toggle-passphrase');
    if (!form || !input || !button) return;

    input.addEventListener('input', () => {
      message.textContent = '';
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
      const passphrase = input.value.trim();
      if (!passphrase) {
        message.textContent = '请先输入访问口令。';
        message.classList.remove('ok');
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }

      button.disabled = true;
      input.disabled = true;
      const buttonLabel = button.firstElementChild;
      const oldLabel = buttonLabel.textContent;
      buttonLabel.textContent = '正在解密…';
      message.textContent = '';
      message.classList.remove('ok');

      try {
        if (!encryptedBlob) {
          const response = await fetch('data.enc.json', { cache: 'no-store' });
          if (!response.ok) throw new Error('无法读取加密数据。');
          encryptedBlob = await response.json();
        }
        const payload = await decryptArchive(passphrase, encryptedBlob);
        if (!payload || !Array.isArray(payload.interviews)) throw new Error('档案格式不正确。');
        state.data = payload;
        state.checked = new Set([...state.checked].filter(id => payload.practice.some(item => item.id === id)));

        message.classList.add('ok');
        message.textContent = '口令正确，正在打开档案。';
        await new Promise(resolve => window.setTimeout(resolve, 240));

        document.body.classList.remove('is-locked');
        $('#lock-screen').hidden = true;
        $('#app').hidden = false;
        renderShell();
        handleRoute({ initial: true });
        window.clearTimeout(window.__lockFocusTimer);
      } catch (error) {
        console.warn('Unlock failed', error);
        message.textContent = '口令不正确，或加密数据未完整加载。请检查后重试。';
        input.setAttribute('aria-invalid', 'true');
        input.disabled = false;
        button.disabled = false;
        buttonLabel.textContent = oldLabel;
        input.select();
        input.focus();
      }
    });
  }

  async function decryptArchive(passphrase, payload) {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']
    );
    const key = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: b64ToBytes(payload.salt),
        iterations: payload.iterations,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const ciphertext = b64ToBytes(payload.ciphertext);
    const tag = b64ToBytes(payload.tag);
    const encrypted = concatBytes(ciphertext, tag);
    const plain = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: b64ToBytes(payload.iv),
        additionalData: encoder.encode(payload.aad || '')
      },
      key,
      encrypted
    );
    return JSON.parse(new TextDecoder().decode(plain));
  }

  function lockArchive() {
    state.data = null;
    state.checked = new Set();
    const view = $('#view');
    if (view) view.innerHTML = '';
    const app = $('#app');
    if (app) app.innerHTML = '';
    if (history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    location.reload();
  }

  /* ── helpers ────────────────────────────────────────────── */
  const themeById = id => state.data.themes.find(theme => theme.id === id);
  const interviewById = id => state.data.interviews.find(interview => interview.id === id);
  const allImprovements = () => state.data.interviews.flatMap(interview =>
    interview.improvements.map(improvement => ({ ...improvement, interview }))
  );
  const sortAsc = list => [...list].sort((a, b) => a.date.localeCompare(b.date));
  const sortDesc = list => [...list].sort((a, b) => b.date.localeCompare(a.date));
  const shortDate = label => label.slice(5).replace('.', '.');

  function tagName(tagId) {
    return themeById(tagId)?.name || tagId;
  }

  function showToast(text) {
    const toast = $('#toast');
    if (!toast) return;
    toast.textContent = text;
    toast.classList.add('show');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => toast.classList.remove('show'), 1900);
  }

  /* ── app shell / routing ────────────────────────────────── */
  function renderShell() {
    const { meta } = state.data;
    $('#app').innerHTML = `
      <div class="app-shell">
        <aside class="rail" aria-label="档案侧栏">
          <div class="rail-inner">
            <a class="rail-brand" href="#/overview" aria-label="面谈之间 · 总览">
              <span class="rail-eyebrow">FL / PRIVATE ARCHIVE</span>
              <strong>面谈之间</strong>
              <span class="rail-en">AFTER THE INTERVIEW</span>
            </a>
            <nav class="rail-nav" aria-label="档案导航">
              ${NAV.map(item => `
                <a class="rail-link" data-nav="${item.id}" href="${item.href}">
                  <span class="rail-no">${item.no}</span>
                  <span class="rail-label"><b>${item.label}</b><small>${item.en}</small></span>
                </a>`).join('')}
            </nav>
          </div>
          <div class="rail-foot">
            <div class="rail-stamp">
              <span>${esc(meta.season)}</span>
              <strong>${String(meta.includedCount).padStart(2, '0')} 场面试</strong>
              <small>更新于 ${esc(meta.updated.replaceAll('-', '.'))}</small>
            </div>
            <button type="button" class="rail-lock" data-action="lock" aria-label="立即锁定档案">
              <span class="lock-label">立即锁定</span><span aria-hidden="true">↗</span>
            </button>
            <p class="rail-secure"><i></i>仅在此浏览器内解密</p>
          </div>
        </aside>
        <div class="workspace">
          <header class="topbar">
            <div class="topbar-path"><span>PRIVATE INTERVIEW NOTES</span><i>/</i><span id="topbar-current">总览</span></div>
            <div class="topbar-right"><span>VOL. 01</span><span class="topbar-live"><i></i>已解锁</span></div>
          </header>
          <main id="view" class="view" tabindex="-1"></main>
          <footer class="site-foot">
            <p>${esc(meta.disclaimer)}</p>
            <p>私人档案 · 内容加密 · 更新于 ${esc(meta.updated.replaceAll('-', '.'))}</p>
          </footer>
        </div>
      </div>`;
  }

  function parseRoute() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [pathPart, queryPart = ''] = raw.split('?');
    const segments = pathPart.split('/').filter(Boolean).map(segment => {
      try { return decodeURIComponent(segment); } catch { return segment; }
    });
    return { path: segments[0] || 'overview', id: segments[1] || '', params: new URLSearchParams(queryPart) };
  }

  function handleRoute() {
    if (!state.data) return;
    const route = parseRoute();
    const validPaths = ['overview', 'archive', 'interview', 'library', 'practice'];
    if (!validPaths.includes(route.path)) {
      location.hash = '#/overview';
      return;
    }
    if (route.path === 'interview' && !interviewById(route.id)) {
      location.hash = '#/overview';
      return;
    }

    if (route.path === 'archive') {
      const requestedTheme = route.params.get('theme') || 'all';
      state.archiveTheme = requestedTheme === 'all' || themeById(requestedTheme) ? requestedTheme : 'all';
      if (state.lastPath !== 'archive') state.archiveQuery = '';
    }
    if (route.path === 'library') {
      const requested = route.params.get('category') || '全部';
      state.libraryCategory = requested;
    }

    let active = route.path === 'interview' ? 'archive' : route.path;
    updateNav(active);

    const view = $('#view');
    if (!view) return;

    let title = '面谈之间';
    let topbar = '总览';
    if (route.path === 'overview') {
      view.innerHTML = renderOverview();
      title = '总览 · 面谈之间';
    } else if (route.path === 'archive') {
      view.innerHTML = renderArchiveView();
      updateArchiveResults();
      title = '面试档案 · 面谈之间';
      topbar = '面试档案';
    } else if (route.path === 'interview') {
      view.innerHTML = renderDetailView(route.id);
      const current = interviewById(route.id);
      title = `${current.company} · ${current.role} · 面谈之间`;
      topbar = `${current.dateLabel} / ${current.company}`;
    } else if (route.path === 'library') {
      view.innerHTML = renderLibraryView();
      title = '表达改写 · 面谈之间';
      topbar = '表达改写';
    } else if (route.path === 'practice') {
      view.innerHTML = renderPracticeView();
      title = '练习清单 · 面谈之间';
      topbar = '练习清单';
    }

    document.title = title;
    const topbarCurrent = $('#topbar-current');
    if (topbarCurrent) topbarCurrent.textContent = topbar;

    const isDifferent = state.lastPath !== route.path || route.path === 'interview';
    state.lastPath = route.path;
    if (isDifferent) window.scrollTo(0, 0);
    // Re-trigger the tiny page entrance only when switching routes.
    if (view && isDifferent) {
      view.style.animation = 'none';
      void view.offsetWidth;
      view.style.animation = '';
    }
  }

  function updateNav(active) {
    $$('.rail-link').forEach(link => {
      if (link.dataset.nav === active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  /* ── overview ───────────────────────────────────────────── */
  function renderOverview() {
    const { meta } = state.data;
    const asc = sortAsc(state.data.interviews);
    const desc = sortDesc(state.data.interviews);
    const latest = desc[0];
    const improvements = allImprovements().length;
    const practice = state.data.practice.length;
    const headline = esc(meta.headline).replace(/\n/g, '<br>').replace('更清楚的表达', '<em>更清楚的表达</em>');
    const ringText = 'INTERVIEWS · REFLECTIONS · NEXT STEPS · SINCE NOV 2026 · ';

    const themeCards = state.data.themes.map(theme => `
      <a class="theme-card" href="#/archive?theme=${encodeURIComponent(theme.id)}">
        <div class="theme-top"><span class="theme-index">${theme.index} / ${esc(theme.en)}</span><span class="theme-count">${theme.sources.length} 场出现</span></div>
        <h3>${esc(theme.name)}</h3>
        <p>${esc(theme.short)}</p>
        <span class="theme-foot">查看关联档案 <span class="theme-arrow" aria-hidden="true">→</span></span>
      </a>`).join('');

    const timeline = asc.map(interview => `
      <a class="timeline-item${interview.id === latest.id ? ' is-latest' : ''}" href="#/interview/${esc(interview.id)}">
        <span class="timeline-dot" aria-hidden="true"></span>
        <span class="timeline-date">${esc(shortDate(interview.dateLabel))}</span>
        <span class="timeline-co">${esc(interview.company)}</span>
        <span class="timeline-role">${esc(interview.role)}</span>
      </a>`).join('');

    const preview = state.data.practice.slice(0, 3).map((item, index) => `
      <a class="action-row" href="#/practice">
        <span class="action-no">${String(index + 1).padStart(2, '0')}</span>
        <div><h3>${esc(item.title)}</h3><p>${esc(item.detail.split('。')[0])}。</p></div>
        <span class="action-time">${esc(item.time)}</span>
      </a>`).join('');

    return `
      <div class="overview-page">
        <header class="overview-hero">
          <div class="hero-copy">
            <p class="eyebrow"><span></span>INTERVIEW FIELD NOTES · 2026 AUTUMN</p>
            <h1 class="hero-title">${headline}</h1>
            <p class="hero-lead">${esc(meta.intro)}</p>
            <div class="hero-actions">
              <a class="btn btn-primary" href="#/interview/${esc(latest.id)}"><span>从最近一场看起</span><span class="arrow" aria-hidden="true">→</span></a>
              <a class="btn btn-quiet" href="#/practice">打开练习清单</a>
            </div>
          </div>
          <div class="hero-seal" aria-hidden="true">
            <svg class="seal-ring" viewBox="0 0 220 220">
              <defs><path id="seal-circle" d="M110,110 m-88,0 a88,88 0 1,1 176,0 a88,88 0 1,1 -176,0"></path></defs>
              <text><textPath href="#seal-circle" startOffset="0">${esc(ringText + ringText)}</textPath></text>
            </svg>
            <div class="seal-core"><span>KEEP LOOKING</span><b>07</b><span>场面试</span><small>回看 · 重写 · 再练</small></div>
          </div>
        </header>

        <section class="metrics" aria-label="档案数据">
          <div class="metric"><b>${String(meta.includedCount).padStart(2, '0')}<small>场</small></b><span>真实面试，不是角色扮演</span></div>
          <div class="metric"><b>${esc(meta.durationLabel.replace(' ', ''))}</b><span>录音时长（时:分）</span></div>
          <div class="metric"><b>${String(improvements).padStart(2, '0')}<small>处</small></b><span>值得重练的表达</span></div>
          <div class="metric"><b>${String(practice).padStart(2, '0')}<small>件</small></b><span>可以立刻开始的小练习</span></div>
        </section>
        <p class="metric-note">从 ${meta.sourceCount} 份逐字稿中整理出 ${meta.includedCount} 场面试；另有 ${meta.excludedCount} 份聊天 / 课程记录未计入。“建议说法”均为复盘后的改写。</p>

        <section class="chapter">
          <div class="section-head">
            <div><p class="eyebrow"><span></span>WHAT KEEPS COMING BACK</p><h2>这一季，反复出现的 ${state.data.themes.length} 个模式</h2></div>
            <p>不是七份彼此无关的总结。把它们放在一起，才看得到真正需要练的东西。</p>
          </div>
          <div class="theme-grid">${themeCards}</div>
        </section>

        <section class="chapter timeline-chapter">
          <div class="section-head">
            <div><p class="eyebrow"><span></span>SEVEN CONVERSATIONS, ONE LINE</p><h2>七场，一条线</h2></div>
            <p>从 11 月 16 日到 12 月 18 日。点任意一场，回到当时的追问。</p>
          </div>
          <div class="timeline-wrap"><div class="timeline">${timeline}</div></div>
        </section>

        <section class="chapter preview-chapter">
          <div class="section-head">
            <div><p class="eyebrow"><span></span>START HERE</p><h2>下一步，先练这三件</h2></div>
            <a class="section-link" href="#/practice">查看全部 ${practice} 件练习 →</a>
          </div>
          <div class="practice-preview">${preview}</div>
        </section>
      </div>`;
  }

  /* ── archive ────────────────────────────────────────────── */
  function archiveMatches(interview, query) {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return true;
    const haystack = [
      interview.company, interview.track, interview.role, interview.stage,
      interview.dateLabel, interview.summary, ...interview.strengths,
      interview.feedback || '',
      ...interview.improvements.flatMap(item => [item.title, item.ask, item.excerpt, item.analysis, item.rewrite, item.why, item.category]),
      ...interview.qmap.flatMap(item => [item.q, item.a, item.note]),
      ...interview.factChecks.flatMap(item => [item.label, item.detail]),
      ...interview.next
    ].join(' ').toLowerCase();
    return tokens.every(token => haystack.includes(token));
  }

  function renderArchiveView() {
    const filters = [{ id: 'all', label: '全部', count: state.data.interviews.length }, ...state.data.themes.map(theme => ({
      id: theme.id, label: theme.name, count: theme.sources.length
    }))];
    return `
      <div class="archive-page">
        <header class="page-head">
          <p class="eyebrow"><span></span>02 / INTERVIEW ARCHIVE</p>
          <h1>七场面试，<br><em>七次校准。</em></h1>
          <p class="page-lead">按时间回看每一场：哪些表达留住了，哪些地方被追问，下一次可以怎样说。公司名、问题和改写都可以搜。</p>
        </header>
        <div class="archive-controls" role="search">
          <div class="search-row">
            <label class="search-field" for="archive-search">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.5"></circle><path d="m16 16 5 5"></path></svg>
              <span class="sr-only">搜索面试档案</span>
              <input id="archive-search" type="search" autocomplete="off" placeholder="搜索公司、问题、改写，例如「影像」" value="${esc(state.archiveQuery)}">
            </label>
            <button type="button" id="clear-search" class="clear-search" ${state.archiveQuery ? '' : 'hidden'}>清除</button>
          </div>
          <div class="filter-row" role="group" aria-label="按贯穿主题筛选">
            ${filters.map(filter => `
              <button type="button" class="filter-chip" data-filter-theme="${esc(filter.id)}" aria-pressed="${state.archiveTheme === filter.id}">${esc(filter.label)}<small>${filter.count}</small></button>`).join('')}
          </div>
        </div>
        <p id="archive-status" class="archive-status" role="status" aria-live="polite"></p>
        <div id="archive-results" class="archive-grid"></div>
      </div>`;
  }

  function syncArchiveChips() {
    $$('[data-filter-theme]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.filterTheme === state.archiveTheme));
    });
  }

  function updateArchiveResults() {
    const results = $('#archive-results');
    if (!results) return;
    const filtered = sortDesc(state.data.interviews).filter(interview => {
      const byTheme = state.archiveTheme === 'all' || interview.tags.includes(state.archiveTheme);
      return byTheme && archiveMatches(interview, state.archiveQuery);
    });
    const status = $('#archive-status');
    if (status) {
      const themeLabel = state.archiveTheme === 'all' ? '全部主题' : (themeById(state.archiveTheme)?.name || '');
      status.textContent = state.archiveQuery.trim()
        ? `找到 ${filtered.length} / ${state.data.interviews.length} 场 · 关键词「${state.archiveQuery.trim()}」`
        : `${themeLabel} · 共 ${filtered.length} 场`;
    }
    if (!filtered.length) {
      results.innerHTML = `
        <div class="empty-state">
          <strong>这组条件没有命中</strong>
          <p>试试公司名、岗位、面试官问过的话，或者换一个主题。</p>
          <button type="button" data-action="reset-archive">清除全部条件</button>
        </div>`;
      return;
    }
    results.innerHTML = filtered.map(archiveCard).join('');
  }

  function archiveCard(interview) {
    const tags = interview.tags.map(tagId => `<span class="tag">${esc(tagName(tagId))}</span>`).join('');
    return `
      <article class="archive-card">
        <a class="archive-card-link" href="#/interview/${esc(interview.id)}">
          <div class="archive-top">
            <span class="archive-date">${esc(interview.dateLabel)} · ${esc(interview.time)}</span>
            <span class="outcome-badge ${esc(interview.outcomeKind)}">${esc(interview.outcome)}</span>
          </div>
          <h2 class="archive-company">${esc(interview.company)}</h2>
          <p class="archive-role">${esc(interview.role)} <span>· ${esc(interview.track)}</span></p>
          <p class="archive-summary">${esc(interview.summary)}</p>
          <div class="archive-bottom">
            <div class="archive-tags">${tags}</div>
            <span class="archive-cta">查看复盘 <span aria-hidden="true">→</span></span>
          </div>
        </a>
      </article>`;
  }

  function resetArchive() {
    state.archiveTheme = 'all';
    state.archiveQuery = '';
    const input = $('#archive-search');
    if (input) input.value = '';
    const clear = $('#clear-search');
    if (clear) clear.hidden = true;
    syncArchiveChips();
    updateArchiveResults();
  }

  /* ── interview detail ───────────────────────────────────── */
  function renderImprovement(improvement, index) {
    const copyId = `copy-${improvement.id}`;
    const languageClass = improvement.category === '英文' ? ' lang-en' : '';
    return `
      <article class="improve-card" id="imp-${esc(improvement.id)}">
        <div class="improve-head">
          <span class="improve-no" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
          <div>
            <div class="improve-meta"><span class="chip">${esc(improvement.category)}</span><span class="priority">${esc(PRIORITY[improvement.priority] || improvement.priority)}</span></div>
            <h3>${esc(improvement.title)}</h3>
            <p class="improve-moment">${esc(improvement.moment)}</p>
          </div>
        </div>
        <div class="improve-body">
          <p class="improve-ask"><span>面试官在问</span>${esc(improvement.ask)}</p>
          <div class="quote-block"><span class="quote-label">逐字稿摘录</span><blockquote>${esc(improvement.excerpt)}</blockquote></div>
          <p class="analysis">${esc(improvement.analysis)}</p>
          <div class="rewrite-box">
            <div class="rewrite-box-head">
              <span class="rewrite-label">下次可以这样说</span>
              <button type="button" class="copy-btn" data-copy="${esc(copyId)}">复制这段</button>
            </div>
            <blockquote class="rewrite-text${languageClass}" id="${esc(copyId)}">${nl2br(improvement.rewrite)}</blockquote>
            <p class="rewrite-why"><b>WHY</b>${esc(improvement.why)}</p>
          </div>
        </div>
      </article>`;
  }

  function renderDetailView(id) {
    const interview = interviewById(id);
    const asc = sortAsc(state.data.interviews);
    const index = asc.findIndex(item => item.id === id);
    const prev = asc[index - 1];
    const next = asc[index + 1];
    const tags = interview.tags.map(tagId => {
      const theme = themeById(tagId);
      if (!theme) return '';
      return `<a class="theme-link-chip" href="#/archive?theme=${encodeURIComponent(tagId)}">${esc(theme.name)}</a>`;
    }).join('');

    const qmap = interview.qmap.map(item => `
      <details class="qitem">
        <summary>
          <span class="qtime">${esc(item.t)}</span>
          <span class="qq">${esc(item.q)}</span>
          <span class="qchev" aria-hidden="true">+</span>
        </summary>
        <div class="qbody">
          <p><b>你的回应</b>${esc(item.a)}</p>
          <p class="qnote"><b>复盘信号</b>${esc(item.note)}</p>
        </div>
      </details>`).join('');

    const factChecks = interview.factChecks?.length ? `
      <div class="fact-card aside-warning">
        <h3>用之前，先核对</h3>
        <ul class="check-list">
          ${interview.factChecks.map(item => `<li><b>${esc(item.label)}</b>${esc(item.detail)}</li>`).join('')}
        </ul>
      </div>` : '';

    const prevHtml = prev
      ? `<a href="#/interview/${esc(prev.id)}"><small>← 上一场 · ${esc(prev.dateLabel)}</small><strong>${esc(prev.company)} · ${esc(prev.role)}</strong></a>`
      : `<span class="nav-placeholder"><small>← 已经是第一场</small></span>`;
    const nextHtml = next
      ? `<a href="#/interview/${esc(next.id)}"><small>下一场 · ${esc(next.dateLabel)} →</small><strong>${esc(next.company)} · ${esc(next.role)}</strong></a>`
      : `<span class="nav-placeholder next"><small>已经是最近一场 →</small></span>`;

    return `
      <div class="detail-page">
        <a class="back-link" href="#/archive">← 返回全部档案</a>
        <header class="detail-hero">
          <div>
            <p class="eyebrow"><span></span>03 / FIELD NOTE · ${esc(interview.dateLabel)} · ${esc(interview.time)}</p>
            <h1>${esc(interview.company)}</h1>
            <p class="detail-role">${esc(interview.role)}</p>
            <p class="detail-track">${esc(interview.track)} <span>·</span> ${esc(interview.stage)} <span>·</span> 录音 ${esc(interview.duration)}</p>
            <div class="detail-tags">${tags}</div>
          </div>
          <aside class="detail-outcome ${esc(interview.outcomeKind)}">
            <span class="label">OUTCOME / 这一场</span>
            <strong>${esc(interview.outcome)}</strong>
            ${interview.feedback ? `<p>${esc(interview.feedback)}</p>` : ''}
          </aside>
        </header>

        <div class="detail-layout">
          <div class="detail-main">
            <section class="editor-note" aria-label="本场摘要">
              <span class="label">EDITOR'S NOTE / 这场发生了什么</span>
              <p>${esc(interview.summary)}</p>
            </section>

            <section class="detail-block">
              <div class="block-head"><h2>做得好的，继续保留</h2><span class="block-count">${interview.strengths.length} 个信号</span></div>
              <ul class="good-list">${interview.strengths.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
            </section>

            <section class="detail-block" id="improvements">
              <div class="block-head"><h2>下次这样改</h2><span class="block-count">${interview.improvements.length} 处可练</span></div>
              <p class="block-lead">“逐字稿摘录”只摘关键句；“建议说法”是复盘后的改写，不是当时原话。先挑一个最想改的，不要一次背完。</p>
              ${interview.improvements.map(renderImprovement).join('')}
            </section>

            <section class="detail-block">
              <div class="block-head"><h2>追问地图</h2><span class="block-count">${interview.qmap.length} 个回合</span></div>
              <p class="block-lead">点开任意一条，回看当时怎么答、哪里值得再看一眼。</p>
              <div class="qmap">${qmap}</div>
            </section>
            <p class="detail-source"><b>说明</b> 逐字稿由语音转写，公司名、产品名与数字可能有错字，摘录只为定位上下文；以原始录音和项目底稿为准。</p>
          </div>

          <aside class="detail-aside" aria-label="本场速览与下一步">
            <div class="fact-card">
              <h3>本场速览</h3>
              <dl class="fact-list">
                <div><dt>日期</dt><dd>${esc(interview.dateLabel)} ${esc(interview.time)}</dd></div>
                <div><dt>轮次</dt><dd>${esc(interview.stage)}</dd></div>
                <div><dt>录音</dt><dd>${esc(interview.duration)}</dd></div>
                <div><dt>关键词</dt><dd>${interview.tags.map(tagId => esc(tagName(tagId))).join(' · ')}</dd></div>
              </dl>
              <p class="fact-source"><b>来源 · ${esc(interview.sourceFile)}</b><br>${esc(interview.sourceNote)}</p>
            </div>
            ${factChecks}
            <div class="fact-card">
              <h3>接下来</h3>
              <ol class="aside-next">${interview.next.map(item => `<li>${esc(item)}</li>`).join('')}</ol>
            </div>
          </aside>
        </div>

        <nav class="detail-nav" aria-label="相邻场次">
          ${prevHtml}
          ${nextHtml}
        </nav>
      </div>`;
  }

  /* ── phrase library ─────────────────────────────────────── */
  function renderLibraryView() {
    const all = allImprovements().sort((a, b) => {
      const byDate = b.interview.date.localeCompare(a.interview.date);
      if (byDate) return byDate;
      return a.priority.localeCompare(b.priority);
    });
    const categories = ['全部', ...Array.from(new Set(all.map(item => item.category)))];
    if (!categories.includes(state.libraryCategory)) state.libraryCategory = '全部';
    const selectedItems = state.libraryCategory === '全部' ? all : all.filter(item => item.category === state.libraryCategory);
    const cards = selectedItems.map(item => {
      const copyId = `copy-${item.id}`;
      const languageClass = item.category === '英文' ? ' lang-en' : '';
      return `
        <article class="phrase-card">
          <div class="phrase-top">
            <span class="chip">${esc(item.category)}</span>
            <a class="phrase-from" href="#/interview/${esc(item.interview.id)}">${esc(item.interview.dateLabel)} · ${esc(item.interview.company)}</a>
          </div>
          <p class="phrase-ask"><span>如果被问</span>${esc(item.ask)}</p>
          <div class="phrase-old"><b>原话</b>${esc(item.excerpt)}</div>
          <div class="phrase-new">
            <div class="phrase-new-head"><span>建议说法 · ${esc(PRIORITY[item.priority] || item.priority)}</span><button type="button" class="copy-btn" data-copy="${esc(copyId)}">复制</button></div>
            <blockquote class="${languageClass.trim()}" id="${esc(copyId)}">${nl2br(item.rewrite)}</blockquote>
          </div>
          <a class="phrase-link" href="#/interview/${esc(item.interview.id)}">看这场完整复盘 →</a>
        </article>`;
    }).join('');

    return `
      <div class="library-page">
        <header class="page-head library-head">
          <div>
            <p class="eyebrow"><span></span>04 / PHRASE BOOK</p>
            <h1>把话说清楚，<br><em>不是把话说满。</em></h1>
            <p class="page-lead">按场景收好这些说法。不是让你背稿，而是在类似问题再出现时，有一套更稳、更准确的开头。</p>
          </div>
          <aside class="library-note"><b>用法 / HOW TO USE</b>先读“原话”，再看“建议说法”。读完合上页面，用自己的话再说一遍；如果卡住，回到对应场次看完整上下文。</aside>
        </header>
        <div class="library-controls">
          <div class="filter-row" role="group" aria-label="按表达场景筛选">
            ${categories.map(category => `<button type="button" class="filter-chip" data-library-filter="${esc(category)}" aria-pressed="${state.libraryCategory === category}">${esc(category)}<small>${category === '全部' ? all.length : all.filter(item => item.category === category).length}</small></button>`).join('')}
          </div>
          <p class="library-count">${state.libraryCategory === '全部' ? '全部场景' : '场景 · ' + esc(state.libraryCategory)} · ${selectedItems.length} 条建议说法</p>
        </div>
        <div class="library-grid">${cards}</div>
      </div>`;
  }

  /* ── practice checklist ─────────────────────────────────── */
  const STORAGE_KEY = 'fl-interview-journal-practice-v1';

  function loadProgress() {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      if (Array.isArray(stored)) state.checked = new Set(stored.filter(item => typeof item === 'string'));
    } catch {
      state.checked = new Set();
    }
  }

  function persistProgress() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...state.checked])); } catch { /* storage may be disabled */ }
  }

  function renderProgressHtml() {
    const total = state.data.practice.length;
    const done = state.data.practice.filter(item => state.checked.has(item.id)).length;
    const pct = total ? Math.round(done / total * 100) : 0;
    return `
      <div class="progress-ring" style="--p:${pct}" role="img" aria-label="练习进度：已完成 ${done} / ${total}">
        <strong>${done}</strong><span>/ ${total}</span>
      </div>
      <div class="progress-text">
        <p class="eyebrow plain">YOUR PRACTICE</p>
        <h2>已练 ${done} / ${total}</h2>
        <p>${done === 0 ? '从最想改的一件开始。勾选后，这个话题会留在你的练习记录里。' : done === total ? '全部练过一遍了。下次面试前，回来重练最不稳的三个。' : '保持一次只练一件事。勾选状态只保存在这个浏览器里，不会回写档案或同步到其他设备。'}</p>
      </div>
      <button type="button" class="reset-progress" data-action="reset-progress">重置进度</button>`;
  }

  function updateProgressUi() {
    const holder = $('#practice-progress');
    if (holder) holder.innerHTML = renderProgressHtml();
  }

  function renderPracticeView() {
    const groups = [];
    state.data.practice.forEach(item => {
      if (!groups.includes(item.group)) groups.push(item.group);
    });
    const groupHtml = groups.map(group => {
      const items = state.data.practice.filter(item => item.group === group);
      return `
        <section class="practice-group">
          <h2 class="group-title">${esc(group)} <small>${items.length} 件</small></h2>
          <div class="practice-list">
            ${items.map(item => {
              const done = state.checked.has(item.id);
              const sources = Array.from(new Set(item.sources)).map(id => interviewById(id)).filter(Boolean).slice(0, 4);
              return `
                <article class="practice-item${done ? ' done' : ''}" data-practice-item="${esc(item.id)}">
                  <input class="practice-check" type="checkbox" id="check-${esc(item.id)}" data-practice-id="${esc(item.id)}" ${done ? 'checked' : ''}>
                  <label class="practice-box" for="check-${esc(item.id)}" aria-label="${done ? '取消已练' : '标记已练'}：${esc(item.title)}"></label>
                  <div class="practice-main">
                    <div class="practice-meta"><span class="chip">${esc(item.tag)}</span><span class="meta-time">${esc(item.time)}</span></div>
                    <h4>${esc(item.title)}</h4>
                    <p>${esc(item.detail)}</p>
                    <p class="practice-action"><b>今天就做</b>${esc(item.action)}</p>
                    <div class="practice-links">${sources.map(interview => `<a href="#/interview/${esc(interview.id)}">来自 ${esc(interview.company)} ${esc(interview.dateLabel)}</a>`).join('')}</div>
                  </div>
                </article>`;
            }).join('')}
          </div>
        </section>`;
    }).join('');

    return `
      <div class="practice-page">
        <header class="page-head">
          <p class="eyebrow"><span></span>05 / PRACTICE LIST</p>
          <h1>别急着背稿。<br><em>先练最常失分处。</em></h1>
          <p class="page-lead">把七场面试里反复出现的问题，拆成可以马上动手的小练习。做完一件，勾一件。</p>
        </header>
        <section id="practice-progress" class="practice-summary" aria-label="练习进度">${renderProgressHtml()}</section>
        <p class="practice-intro-note">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2"></rect><path d="M8 10V7a4 4 0 018 0v3"></path></svg>
          <span>练习进度只保存在你这台设备的浏览器里，不会上传，也不会同步。换一台设备打开时，勾选不会跟过去。</span>
        </p>
        ${groupHtml}
      </div>`;
  }

  function resetPractice() {
    if (!window.confirm('确定要清除这台设备上的练习勾选吗？')) return;
    state.checked = new Set();
    persistProgress();
    $$('.practice-item').forEach(item => {
      item.classList.remove('done');
      const checkbox = $('.practice-check', item);
      if (checkbox) checkbox.checked = false;
      const label = $('.practice-box', item);
      if (label) label.setAttribute('aria-label', label.getAttribute('aria-label').replace(/^取消已练/, '标记已练'));
    });
    updateProgressUi();
    showToast('练习进度已重置');
  }

  /* ── event wiring ───────────────────────────────────────── */
  function bindEvents() {
    document.addEventListener('click', event => {
      const lockButton = event.target.closest('[data-action="lock"]');
      if (lockButton) {
        lockArchive();
        return;
      }

      const copyButton = event.target.closest('[data-copy]');
      if (copyButton) {
        const source = document.getElementById(copyButton.dataset.copy);
        if (source) copyText(source.innerText || source.textContent || '');
        return;
      }

      const archiveChip = event.target.closest('[data-filter-theme]');
      if (archiveChip && $('#archive-results')) {
        state.archiveTheme = archiveChip.dataset.filterTheme;
        syncArchiveChips();
        updateArchiveResults();
        return;
      }

      if (event.target.closest('#clear-search')) {
        const input = $('#archive-search');
        if (input) { input.value = ''; state.archiveQuery = ''; input.focus(); }
        const clear = $('#clear-search');
        if (clear) clear.hidden = true;
        updateArchiveResults();
        return;
      }

      if (event.target.closest('[data-action="reset-archive"]')) {
        resetArchive();
        return;
      }

      const libraryChip = event.target.closest('[data-library-filter]');
      if (libraryChip) {
        state.libraryCategory = libraryChip.dataset.libraryFilter;
        const view = $('#view');
        if (view) view.innerHTML = renderLibraryView();
        return;
      }

      if (event.target.closest('[data-action="reset-progress"]')) {
        resetPractice();
      }
    });

    document.addEventListener('input', event => {
      if (event.target && event.target.id === 'archive-search') {
        state.archiveQuery = event.target.value;
        const clear = $('#clear-search');
        if (clear) clear.hidden = !state.archiveQuery;
        updateArchiveResults();
      }
    });

    document.addEventListener('change', event => {
      const checkbox = event.target.closest('input[data-practice-id]');
      if (!checkbox) return;
      const id = checkbox.dataset.practiceId;
      if (checkbox.checked) state.checked.add(id);
      else state.checked.delete(id);
      persistProgress();
      const item = checkbox.closest('.practice-item');
      if (item) item.classList.toggle('done', checkbox.checked);
      const label = item ? $('.practice-box', item) : null;
      if (label && item) {
        const title = $('h4', item)?.textContent || '';
        label.setAttribute('aria-label', `${checkbox.checked ? '取消已练' : '标记已练'}：${title}`);
      }
      updateProgressUi();
    });
  }

  async function copyText(text) {
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      const helper = document.createElement('textarea');
      try {
        helper.value = text;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      } finally {
        helper.remove();
      }
    }
    if (copied) {
      showToast('已复制建议说法');
    } else {
      showToast('复制失败，请手动选中文字');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
