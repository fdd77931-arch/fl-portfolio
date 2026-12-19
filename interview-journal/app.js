/* 面谈之间 · encrypted client-side interview journal */
(() => {
  'use strict';

  const state = {
    data: null,
    archiveQuery: '',
    archiveTheme: 'all',
    libraryCategory: '全部',
    digestMode: 'summary',
    frameworkTab: 'self',
    projectTab: 'notes',
    bankSection: 'all',
    checked: new Set(),
    toastTimer: null,
    lastPath: null
  };

  const PRIORITY = { P0: '优先改', P1: '下一场前', P2: '有空再练' };
  const NAV = [
    { id: 'overview', no: '01', label: '总览', en: 'Overview', href: '#/overview' },
    { id: 'archive', no: '02', label: '面试导图', en: 'Maps', href: '#/archive' },
    { id: 'frameworks', no: '03', label: '共通框架', en: 'Frameworks', href: '#/frameworks' },
    { id: 'gaps', no: '04', label: '问题补强', en: 'Drills', href: '#/gaps' },
    { id: 'projects', no: '05', label: '项目深挖', en: 'Projects', href: '#/projects' }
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
              <span>CONTINUOUSLY UPDATED</span>
              <strong>持续更新</strong>
              <small>更新于 ${esc(meta.updated.replaceAll('-', '.'))}</small>
            </div>
            <a class="rail-digest" href="#/summary"><span>文字总结</span><span aria-hidden="true">↗</span></a>
            <button type="button" class="rail-lock" data-action="lock" aria-label="立即锁定档案">
              <span class="lock-label">立即锁定</span><span aria-hidden="true">↗</span>
            </button>
            <p class="rail-secure"><i></i>仅在此浏览器内解密</p>
          </div>
        </aside>
        <div class="workspace">
          <header class="topbar">
            <div class="topbar-path"><span>PRIVATE INTERVIEW NOTES</span><i>/</i><span id="topbar-current">总览</span></div>
            <div class="topbar-right"><a class="topbar-digest" href="#/summary">文字总结 ↗</a><span class="topbar-live"><i></i>已解锁</span></div>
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
    // Keep older links working after the information architecture changed.
    if (route.path === 'library') { location.hash = '#/gaps'; return; }
    if (route.path === 'practice') { location.hash = '#/frameworks?tab=practice'; return; }

    const validPaths = ['overview', 'summary', 'archive', 'interview', 'frameworks', 'gaps', 'projects'];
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
    if (route.path === 'frameworks') {
      const requested = route.params.get('tab') || 'self';
      state.frameworkTab = ['self', 'cases', 'common', 'salary', 'practice'].includes(requested) ? requested : 'self';
    }
    if (route.path === 'projects') {
      const requested = route.params.get('tab') || 'notes';
      state.projectTab = ['notes', 'bank'].includes(requested) ? requested : 'notes';
      const requestedSection = route.params.get('section') || 'all';
      state.bankSection = requestedSection === 'all' || state.data.questionBank.some(item => item.sectionId === requestedSection) ? requestedSection : 'all';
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
    } else if (route.path === 'summary') {
      view.innerHTML = renderDigestView();
      title = '文字总结 · 面谈之间';
      topbar = '文字总结';
    } else if (route.path === 'archive') {
      view.innerHTML = renderArchiveView();
      updateArchiveResults();
      title = '面试导图 · 面谈之间';
      topbar = '面试导图';
    } else if (route.path === 'interview') {
      view.innerHTML = renderDetailView(route.id);
      const current = interviewById(route.id);
      title = `${current.company} · ${current.role} · 面谈之间`;
      topbar = `${current.dateLabel} / ${current.company}`;
    } else if (route.path === 'frameworks') {
      view.innerHTML = renderFrameworksView();
      title = '共通框架 · 面谈之间';
      topbar = '共通框架';
    } else if (route.path === 'gaps') {
      view.innerHTML = renderGapsView();
      title = '问题补强 · 面谈之间';
      topbar = '问题补强';
    } else if (route.path === 'projects') {
      view.innerHTML = renderProjectsView();
      if (state.projectTab === 'bank') updateBankResults();
      title = '项目深挖 · 面谈之间';
      topbar = '项目深挖';
    }

    document.title = title;
    const topbarCurrent = $('#topbar-current');
    if (topbarCurrent) topbarCurrent.textContent = topbar;

    const isDifferent = state.lastPath !== route.path || route.path === 'interview';
    state.lastPath = route.path;
    if (isDifferent) {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      const toast = $('#toast');
      if (toast) toast.classList.remove('show');
    }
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
    const asc = sortAsc(state.data.interviews);
    const desc = sortDesc(state.data.interviews);
    const latest = desc[0];
    const ringText = 'QUESTION · ANSWER · REFLECT · RETRY · ';
    const entries = [
      { href: '#/archive', no: '02', title: '面试导图', en: 'INTERVIEW MAPS', desc: '每一场都有一张问答框架图：对方问了什么、我当时怎么答、问题在哪、下一次怎么说。', note: '按场看' },
      { href: '#/frameworks', no: '03', title: '共通框架', en: 'SHARED FRAMEWORKS', desc: '自我介绍、案例素材、高频问答、谈薪与反问：同一骨架，按公司换素材。', note: '跨场复用' },
      { href: '#/gaps', no: '04', title: '问题补强', en: 'WEAK-SPOT DRILLS', desc: '把没答好、答浅了的问题集中起来，每题给一个能直接练的标准回答。', note: '补不会的' },
      { href: '#/projects', no: '05', title: '项目深挖', en: 'PROJECT DEEP-DIVE', desc: '项目口述卡、技术链路与真实边界，以及按项目整理的追问库。', note: '经得起追问' }
    ];

    const routeCards = entries.map(entry => `
      <a class="route-card" href="${entry.href}">
        <span class="route-no">${entry.no}</span>
        <span class="route-en">${esc(entry.en)}</span>
        <h3>${esc(entry.title)}</h3>
        <p>${esc(entry.desc)}</p>
        <span class="route-foot"><span>${esc(entry.note)}</span><span class="route-arrow" aria-hidden="true">→</span></span>
      </a>`).join('');

    const timeline = asc.map(interview => `
      <a class="timeline-item${interview.id === latest?.id ? ' is-latest' : ''}" href="#/interview/${esc(interview.id)}">
        <span class="timeline-dot" aria-hidden="true"></span>
        <span class="timeline-date">${esc(shortDate(interview.dateLabel))}</span>
        <span class="timeline-co">${esc(interview.company)}</span>
        <span class="timeline-role">${esc(interview.role)}</span>
      </a>`).join('');

    return `
      <div class="overview-page">
        <header class="overview-hero">
          <div class="hero-copy">
            <p class="eyebrow"><span></span>A LIVING INTERVIEW NOTEBOOK</p>
            <h1 class="hero-title">${esc(state.data.meta.headline).replace(/\n/g, '<br>').replace('把回答说清楚', '<em>把回答说清楚</em>')}</h1>
            <p class="hero-lead">${esc(state.data.meta.intro)}</p>
            <div class="hero-actions">
              ${latest ? `<a class="btn btn-primary" href="#/interview/${esc(latest.id)}"><span>看最近一场的导图</span><span class="arrow" aria-hidden="true">→</span></a>` : ''}
              <a class="btn btn-quiet" href="#/frameworks">打开共通框架</a>
              <a class="btn btn-quiet" href="#/summary">文字总结</a>
            </div>
          </div>
          <div class="hero-seal" aria-hidden="true">
            <svg class="seal-ring" viewBox="0 0 220 220">
              <defs><path id="seal-circle" d="M110,110 m-88,0 a88,88 0 1,1 176,0 a88,88 0 1,1 -176,0"></path></defs>
              <text><textPath href="#seal-circle" startOffset="0">${esc(ringText + ringText)}</textPath></text>
            </svg>
            <div class="seal-core"><span>ASK · ANSWER</span><b>问答</b><span>AND A BETTER VERSION</span><small>再看一遍，换一种说法</small></div>
          </div>
        </header>

        <section class="route-grid" aria-label="四个入口">
          ${routeCards}
        </section>

        <section class="chapter logic-chapter">
          <div class="section-head">
            <div><p class="eyebrow"><span></span>HOW THIS NOTEBOOK WORKS</p><h2>这份档案的整理逻辑</h2></div>
            <p>不是把总结越写越多，而是让每一段内容都有固定位置。</p>
          </div>
          <div class="logic-grid">
            <article class="logic-card">
              <span class="logic-no">01</span>
              <p class="logic-kicker">先按场拆</p>
              <h3>对方问了什么，我当时怎么答？</h3>
              <p>每个回合只拆四层：问题、我的回答、问题在哪、推荐表达。先把事实摆清楚，再谈怎么说得更好。</p>
              <small>落到：面试导图</small>
            </article>
            <article class="logic-card">
              <span class="logic-no">02</span>
              <p class="logic-kicker">再跨场抽</p>
              <h3>哪些东西可以带走，换公司还能用？</h3>
              <p>把自我介绍、案例素材、项目口述、高频问答和谈薪表达抽成通用骨架；只在“换公司”时换变量和动机。</p>
              <small>落到：共通框架</small>
            </article>
            <article class="logic-card">
              <span class="logic-no">03</span>
              <p class="logic-kicker">最后补洞</p>
              <h3>哪些问题，我上次其实没答上来？</h3>
              <p>把卡住的追问收进补强题库。每题不只给结论，还给因果链、步骤和追问，让你下次能自己讲出来。</p>
              <small>落到：问题补强</small>
            </article>
          </div>
        </section>

        <section class="growth-note">
          <div>
            <p class="eyebrow plain">THIS NOTEBOOK GROWS</p>
            <h2>以后加新面试，只加信息，不重做结构。</h2>
          </div>
          <p>新面试来了：先在「面试导图」追加一场，把问题、当时回答和推荐表达拆开；再把共通的做法归到「共通框架」，把没答好的问题归到「问题补强」。页面里的入口和内容由档案实时生成，不再写死场次、时长或“主线”。</p>
        </section>

        <section class="chapter timeline-chapter">
          <div class="section-head">
            <div><p class="eyebrow"><span></span>BY CONVERSATION</p><h2>按时间回看每一场</h2></div>
            <p>点任意一场，回到当时的问答框架。新场次继续往后排。</p>
          </div>
          <div class="timeline-wrap"><div class="timeline">${timeline}</div></div>
        </section>

        <section class="summary-callout">
          <div>
            <p class="eyebrow"><span></span>PLAIN-TEXT DIGEST</p>
            <h2>想从头读到尾？</h2>
            <p>把已解密的整份档案生成一份文字总结，可切换精简/完整版、复制或下载 Markdown。</p>
          </div>
          <a class="btn btn-primary" href="#/summary"><span>打开文字总结</span><span class="arrow" aria-hidden="true">→</span></a>
        </section>
      </div>`;
  }

  /* ── archive ────────────────────────────────────────────── */
  function archiveMatches(interview, query) {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return true;
    const qaItems = (state.data.qaMaps[interview.id]?.branches || []).flatMap(branch => branch.questions);
    const haystack = [
      interview.company, interview.track, interview.role, interview.stage,
      interview.dateLabel, interview.summary, ...interview.strengths,
      interview.feedback || '',
      ...qaItems.flatMap(item => [item.q, item.answer, item.diagnosis, item.template, ...(item.points || [])]),
      ...interview.improvements.flatMap(item => [item.title, item.ask, item.excerpt, item.analysis, item.rewrite, item.why, item.category]),
      ...interview.qmap.flatMap(item => [item.q, item.a, item.note]),
      ...interview.factChecks.flatMap(item => [item.label, item.detail]),
      ...(interview.prep?.sections || []).flatMap(section => [
        section.heading || '', section.text || '',
        ...(section.bullets || []),
        ...(section.qa || []).flatMap(item => [item.no || '', item.q || '', item.a || ''])
      ]),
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
          <p class="eyebrow"><span></span>02 / INTERVIEW MAPS</p>
          <h1>每一场面试，<br><em>一张问答导图。</em></h1>
          <p class="page-lead">先看对方问了什么，再看我当时怎么答、问题出在哪，以及下一次可以直接改用哪种表达。按时间回看，也可以搜公司、问题或原话。</p>
        </header>
        <div class="archive-controls" role="search">
          <div class="search-row">
            <label class="search-field" for="archive-search">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.5"></circle><path d="m16 16 5 5"></path></svg>
              <span class="sr-only">搜索面试档案</span>
              <input id="archive-search" type="search" autocomplete="off" placeholder="搜索公司、问题、回答或模板，例如「影像」" value="${esc(state.archiveQuery)}">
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
            <span class="archive-cta">打开本场导图 <span aria-hidden="true">→</span></span>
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

  function renderQaNode(qa, open = false) {
    const verdictLabel = { keep: '可保留', polish: '再顺一遍', fix: '重点重练' }[qa.verdict] || qa.verdict;
    const copyId = `copy-qa-${qa.id}`;
    return `
      <details class="qa-node qa-${esc(qa.verdict)}"${open ? ' open' : ''}>
        <summary>
          <span class="qa-qmark" aria-hidden="true">Q</span>
          <span class="qa-qbody">
            <span class="qa-qtext">${esc(qa.q)}</span>
            <span class="qa-qmeta"><span class="qa-verdict">${esc(verdictLabel)}</span><span class="qa-time">${esc(qa.asked)}</span></span>
          </span>
          <span class="qa-toggle" aria-hidden="true">+</span>
        </summary>
        <div class="qa-answer">
          <div class="qa-row">
            <span class="qa-label">我当时回答</span>
            <p>${esc(qa.answer)}</p>
          </div>
          <div class="qa-row qa-diagnosis">
            <span class="qa-label">复盘判断</span>
            <p>${esc(qa.diagnosis)}</p>
          </div>
          <div class="qa-row">
            <span class="qa-label">下次按这个框架</span>
            <ol class="qa-points">${qa.points.map(point => `<li>${esc(point)}</li>`).join('')}</ol>
          </div>
          <div class="qa-template">
            <div class="qa-template-head"><span>推荐表达模板</span><button type="button" class="copy-btn" data-copy="${esc(copyId)}">复制</button></div>
            <blockquote id="${esc(copyId)}">${nl2br(qa.template)}</blockquote>
          </div>
        </div>
      </details>`;
  }

  function renderQaMap(interview) {
    const qaMap = state.data.qaMaps[interview.id];
    if (!qaMap) return '<p class="detail-source">这一场尚未补充问答导图。</p>';
    const branches = qaMap.branches.map((branch, branchIndex) => `
      <section class="qa-branch">
        <div class="qa-stage">
          <span class="qa-stage-no">${String(branchIndex + 1).padStart(2, '0')}</span>
          <div><h3>${esc(branch.label)}</h3><small>${esc(branch.en)}</small></div>
          <span class="qa-stage-count">${branch.questions.length} 个问题</span>
        </div>
        <div class="qa-nodes">
          ${branch.questions.map((qa, index) => renderQaNode(qa, branchIndex === 0 && index === 0)).join('')}
        </div>
      </section>`).join('');

    return `
      <div class="qa-map">
        <details class="qa-context" open>
          <summary class="qa-context-summary">
            <span class="qa-context-kicker">本场问题</span>
            <span class="qa-context-title"><strong>${esc(interview.company)}</strong><em>${esc(interview.role)}</em></span>
            <span class="qa-context-action"><span class="qa-when-closed">展开背景</span><span class="qa-when-open">收拢背景</span><span class="qa-toggle" aria-hidden="true">+</span></span>
          </summary>
          <div class="qa-context-body"><p>${esc(qaMap.rootNote)}</p></div>
        </details>
        <div class="qa-branches">${branches}</div>
      </div>`;
  }

  function renderPrepBlock(interview) {
    const prep = interview.prep;
    if (!prep || !Array.isArray(prep.sections) || !prep.sections.length) return '';
    const sections = prep.sections.map(section => {
      let inner = '';
      if (section.text) inner += `<p>${nl2br(section.text)}</p>`;
      if (Array.isArray(section.bullets) && section.bullets.length) {
        inner += `<ul class="dot-list">${section.bullets.map(item => `<li>${esc(item)}</li>`).join('')}</ul>`;
      }
      if (Array.isArray(section.qa) && section.qa.length) {
        inner += section.qa.map(item => `
          <details class="prep-qa">
            <summary>
              <span class="prep-qa-no">${esc(item.no || 'Q')}</span>
              <strong>${esc(item.q)}</strong>
              <span class="qa-toggle" aria-hidden="true">+</span>
            </summary>
            <div class="prep-qa-answer">${nl2br(item.a)}</div>
          </details>`).join('');
      }
      return `<section class="prep-section"><h3>${esc(section.heading)}</h3>${inner}</section>`;
    }).join('');

    return `
      <section class="detail-block prep-block" id="prep-notes">
        <div class="block-head"><h2>面试前准备稿</h2><span class="block-count">${prep.sections.length} 个准备模块</span></div>
        <p class="block-lead">${esc(prep.note)}</p>
        <details class="prep-details">
          <summary>
            <span class="prep-summary-label">展开当时的准备稿</span>
            <span class="prep-summary-text">${esc(prep.summary)}</span>
            <span class="qa-toggle" aria-hidden="true">+</span>
          </summary>
          <div class="prep-body">${sections}</div>
        </details>
        <p class="detail-source prep-source"><b>准备稿来源 · ${esc(prep.sourceFile)}</b>　${esc(prep.sourceNote || '')}</p>
      </section>`;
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
    const qaCount = (state.data.qaMaps[interview.id]?.branches || []).reduce((sum, branch) => sum + branch.questions.length, 0);

    const factChecks = (interview.factChecks || []).map(item => `<li><b>${esc(item.label)}</b>${esc(item.detail)}</li>`).join('');
    const prepHtml = renderPrepBlock(interview);

    const prevHtml = prev
      ? `<a href="#/interview/${esc(prev.id)}"><small>← 上一场 · ${esc(prev.dateLabel)}</small><strong>${esc(prev.company)} · ${esc(prev.role)}</strong></a>`
      : `<span class="nav-placeholder"><small>← 已经是第一场</small></span>`;
    const nextHtml = next
      ? `<a href="#/interview/${esc(next.id)}"><small>下一场 · ${esc(next.dateLabel)} →</small><strong>${esc(next.company)} · ${esc(next.role)}</strong></a>`
      : `<span class="nav-placeholder next"><small>已经是最近一场 →</small></span>`;

    return `
      <div class="detail-page">
        <a class="back-link" href="#/archive">← 返回全部导图</a>
        <header class="detail-hero">
          <div>
            <p class="eyebrow"><span></span>02.1 / INTERVIEW MAP · ${esc(interview.dateLabel)} · ${esc(interview.time)}</p>
            <h1>${esc(interview.company)}</h1>
            <p class="detail-role">${esc(interview.role)}</p>
            <p class="detail-track">${esc(interview.track)} <span>·</span> ${esc(interview.stage)}</p>
            <div class="detail-tags">${tags}</div>
          </div>
          <aside class="detail-outcome ${esc(interview.outcomeKind)}">
            <span class="label">OUTCOME / 这一场</span>
            <strong>${esc(interview.outcome)}</strong>
            ${interview.feedback ? `<p>${esc(interview.feedback)}</p>` : ''}
          </aside>
        </header>

        <div class="detail-main detail-main-wide">
          <section class="editor-note" aria-label="本场摘要">
            <span class="label">EDITOR'S NOTE / 这场发生了什么</span>
            <p>${esc(interview.summary)}</p>
          </section>

          <section class="detail-block" id="qa-map">
            <div class="block-head"><h2>本场问答导图</h2><span class="block-count">${qaCount} 个问题节点</span></div>
            <p class="block-lead">沿分支往下看：面试官问了什么 → 我当时怎么答 → 问题在哪 → 推荐表达。点问题节点展开，也可以复制模板。</p>
            <div class="qa-toolbar">
              <div class="qa-legend"><span><i class="legend-dot keep"></i>可保留</span><span><i class="legend-dot polish"></i>再顺一遍</span><span><i class="legend-dot fix"></i>重点重练</span></div>
              <button type="button" class="qa-expand" data-action="toggle-qa">展开全部问题</button>
            </div>
            ${renderQaMap(interview)}
          </section>

          <div class="detail-bottom-grid">
            <section class="detail-block">
              <div class="block-head"><h2>值得保留</h2><span class="block-count">${interview.strengths.length} 个信号</span></div>
              <ul class="good-list">${interview.strengths.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
            </section>
            <section class="detail-block">
              <div class="block-head"><h2>用之前，先核对</h2></div>
              <ul class="check-list">${factChecks || '<li>这一场没有额外待核项。</li>'}</ul>
            </section>
          </div>

          ${prepHtml}

          <section class="detail-block">
            <div class="block-head"><h2>接下来</h2></div>
            <ol class="aside-next detail-next">${interview.next.map(item => `<li>${esc(item)}</li>`).join('')}</ol>
          </section>

          <p class="detail-source"><b>来源 · ${esc(interview.sourceFile)}</b>　${esc(interview.sourceNote)}</p>
          <p class="detail-source">逐字稿由语音转写，公司名、产品名和数字可能有错字；节点中的“我当时回答”是复盘摘要，“推荐表达模板”是改写，不是逐字原话。</p>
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

  function renderSelfIntroTab() {
    const fw = state.data.frameworks.selfIntro;
    const formula = fw.formula.map(item => `
      <article class="formula-card">
        <div class="formula-top"><span>${esc(item.no)}</span><em>${esc(item.time)}</em></div>
        <h3>${esc(item.title)}</h3>
        <span class="formula-fixed">${esc(item.fixed)}</span>
        <p>${esc(item.what)}</p>
        <small>${esc(item.example)}</small>
      </article>`).join('');
    const templates = fw.templates.map((item, index) => `
      <details class="framework-template"${index === 0 ? ' open' : ''}>
        <summary>
          <span class="template-no">${String(index + 1).padStart(2, '0')}</span>
          <span class="template-title"><h3>${esc(item.title)}</h3><small>${esc(item.useWhen)}</small></span>
          <span class="qa-toggle" aria-hidden="true">+</span>
        </summary>
        <div class="framework-template-body">
          <div class="quote-copy-head"><span>可直接改成你的话</span><button type="button" class="copy-btn copy-btn-dark" data-copy="copy-self-${esc(item.id)}">复制</button></div>
          <blockquote id="copy-self-${esc(item.id)}">${nl2br(item.script)}</blockquote>
        </div>
      </details>`).join('');

    return `
      <div class="fw-tab">
        <section class="fw-hero">
          <div>
            <p class="eyebrow"><span></span>01 / SELF INTRODUCTION</p>
            <h2>${esc(fw.headline)}</h2>
            <p>${esc(fw.lead)}</p>
          </div>
          <div class="fw-rule"><span>固定骨架</span><i>→</i><span>按岗位换证据</span><i>→</i><span>按公司换动机</span></div>
        </section>

        <section class="fw-section">
          <div class="block-head"><h2>五段骨架</h2><span class="block-count">从开场到收尾</span></div>
          <div class="formula-grid">${formula}</div>
        </section>

        <div class="two-col fw-split">
          <section class="fw-panel">
            <span class="fw-panel-label">FIXED / 通用</span>
            <h3>这几件事，不随公司变</h3>
            <ul class="dot-list">${fw.constants.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
          </section>
          <section class="fw-panel fw-panel-accent">
            <span class="fw-panel-label">SWAP / 按企业换</span>
            <h3>这几处，一定要针对公司和岗位改</h3>
            <ul class="dot-list">${fw.variables.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
          </section>
        </div>

        <section class="fw-section">
          <div class="block-head"><h2>四版可改写的自我介绍</h2><span class="block-count">不是背稿</span></div>
          <p class="block-lead">先读一遍，标出属于你的真实经历；把公司名和动机换成目标岗位的版本。没有的不要再往里加。</p>
          <div class="framework-template-list">${templates}</div>
        </section>

        <div class="two-col fw-split">
          <section class="fw-panel">
            <h3>换岗位时，改哪、不改哪</h3>
            <div class="swap-guide">${fw.swapGuide.map(item => `<div><b>${esc(item.when)}</b><p><strong>保留</strong>${esc(item.keep)}</p><p><strong>替换</strong>${esc(item.change)}</p></div>`).join('')}</div>
          </section>
          <section class="fw-panel fw-panel-warn">
            <h3>不要这样写</h3>
            <ul class="check-list">${fw.pitfalls.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
          </section>
        </div>
      </div>`;
  }

  function renderCasesTab() {
    const cases = state.data.frameworks.cases;
    const caseCards = cases.map((item, index) => `
      <details class="case-card"${index === 0 ? ' open' : ''}>
        <summary>
          <span class="case-no">${String(index + 1).padStart(2, '0')}</span>
          <span class="case-summary">
            <span class="case-kicker">${esc(item.kicker)} · ${esc(item.stage)}</span>
            <h3>${esc(item.title)}</h3>
            <p>${esc(item.oneLine)}</p>
          </span>
          <span class="qa-toggle" aria-hidden="true">+</span>
        </summary>
        <div class="case-body">
          <div class="case-star-grid">
            <div><span>S / 情景</span><p>${esc(item.situation)}</p></div>
            <div><span>T / 任务</span><p>${esc(item.task)}</p></div>
          </div>
          <div class="case-action">
            <span>A / 我做了什么</span>
            <ol>${item.actions.map(action => `<li>${esc(action)}</li>`).join('')}</ol>
          </div>
          <div class="case-result">
            <span>R / 结果与证据</span>
            <ul>${item.results.map(result => `<li>${esc(result)}</li>`).join('')}</ul>
          </div>
          <div class="case-transfer">
            <span>迁移到下一份工作，要补这一句</span>
            <ul>${item.reuse.map(line => `<li>${esc(line)}</li>`).join('')}</ul>
          </div>
          ${item.caution ? `<div class="case-caution"><span>口径提醒</span><p>${esc(item.caution)}</p></div>` : ''}
          <a class="inline-link" href="#/projects">去「项目深挖」看这个项目的技术链路 →</a>
        </div>
      </details>`).join('');

    return `
      <div class="fw-tab">
        <div class="fw-callout">
          <div><p class="eyebrow plain">CASE BANK / 先搭结构，再换素材</p><h2>每个案例，只回答四件事。</h2></div>
          <p>情景里有什么矛盾，我的任务是什么，我具体做了什么取舍，结果和证据是什么。最后再加一句：这段能力能迁移到目标岗位的哪一步。素材可以继续给我；案例按同一张卡片往里加。</p>
        </div>
        <div class="case-list">${caseCards}</div>
        <div class="fw-addnote"><span>＋</span><div><h3>素材库还可以继续加</h3><p>把新的项目材料或一段真实经历发来，我按「S 情景 / T 任务 / A 行动 / R 结果 / 迁移句 / 口径提醒」拆成同样的一张卡。无数字也可写，不硬造。</p></div></div>
      </div>`;
  }

  function renderCommonQuestionsTab() {
    const items = state.data.frameworks.commonQuestions;
    const groups = Array.from(new Set(items.map(item => item.group)));
    const html = groups.map(group => `
      <section class="faq-group">
        <h2 class="group-title">${esc(group)} <small>${items.filter(item => item.group === group).length} 个问法</small></h2>
        <div class="faq-list">
          ${items.filter(item => item.group === group).map((item, index) => `
            <details class="faq-card"${index === 0 && group === groups[0] ? ' open' : ''}>
              <summary><span class="qa-qmark" aria-hidden="true">Q</span><span class="faq-question">${esc(item.question)}</span><span class="qa-toggle" aria-hidden="true">+</span></summary>
              <div class="faq-body">
                <span class="qa-label">回答框架</span>
                <ol class="qa-points">${item.framework.map(point => `<li>${esc(point)}</li>`).join('')}</ol>
                <div class="quote-copy-head"><span>可以这样开口</span><button type="button" class="copy-btn copy-btn-dark" data-copy="copy-faq-${esc(item.id)}">复制</button></div>
                <blockquote id="copy-faq-${esc(item.id)}">${nl2br(item.template)}</blockquote>
              </div>
            </details>`).join('')}
        </div>
      </section>`).join('');
    return `
      <div class="fw-tab">
        <div class="fw-callout">
          <div><p class="eyebrow plain">COMMON QUESTIONS / 跨岗位复用</p><h2>先给回答框架，再给一句可改写的开头。</h2></div>
          <p>这些不是标准答案，而是不会跑偏的答题顺序。面试时听完问题，先判断它属于哪一类，再把你的证据放进去。</p>
        </div>
        ${html}
      </div>`;
  }

  function renderSalaryTab() {
    const s = state.data.frameworks.salary;
    return `
      <div class="fw-tab">
        <div class="fw-callout">
          <div><p class="eyebrow plain">SALARY & REVERSE QUESTIONS</p><h2>${esc(s.mainIdea)}</h2></div>
          <p>“你们看着给”和“随口报一个裸数字”都不是好策略。先确认口径，再说范围、依据和弹性。</p>
        </div>
        <ol class="salary-steps">
          ${s.steps.map(step => `<li><span>${esc(step.no)}</span><div><h3>${esc(step.title)}</h3><p>${esc(step.detail)}</p></div></li>`).join('')}
        </ol>
        <section class="fw-section">
          <div class="block-head"><h2>五个常见场景，直接改用</h2><span class="block-count">把【】换成你的数字</span></div>
          <div class="salary-script-list">
            ${s.scripts.map((script, index) => `
              <article class="salary-script">
                <span class="script-scene">${esc(script.scene)}</span>
                <div class="quote-copy-head"><span>建议说法</span><button type="button" class="copy-btn copy-btn-dark" data-copy="copy-salary-${index}">复制</button></div>
                <blockquote id="copy-salary-${index}">${nl2br(script.say)}</blockquote>
              </article>`).join('')}
          </div>
        </section>
        <div class="two-col fw-split">
          <section class="fw-panel fw-panel-warn">
            <h3>不要这样说</h3>
            <ul class="check-list">${s.donts.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
          </section>
          <section class="fw-panel">
            <h3>反问对方的 6 个问题</h3>
            <ul class="dot-list">${s.reverseQuestions.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
          </section>
        </div>
        <div class="fw-callout fw-callout-small"><p><strong>收尾：</strong>${esc(s.closing)}</p></div>
      </div>`;
  }

  function renderFrameworksView() {
    const tabs = [
      { id: 'self', label: '自我介绍', en: 'Self-intro' },
      { id: 'cases', label: '案例素材', en: 'Cases' },
      { id: 'common', label: '高频问答', en: 'Q&A' },
      { id: 'salary', label: '谈薪与反问', en: 'Salary' },
      { id: 'practice', label: '练习清单', en: 'Practice' }
    ];
    const active = state.frameworkTab;
    const body = active === 'cases' ? renderCasesTab()
      : active === 'common' ? renderCommonQuestionsTab()
      : active === 'salary' ? renderSalaryTab()
      : active === 'practice' ? renderPracticeContent()
      : renderSelfIntroTab();
    return `
      <div class="frameworks-page">
        <header class="page-head">
          <p class="eyebrow"><span></span>03 / SHARED FRAMEWORKS</p>
          <h1>不背一套答案，<br><em>搭一套能换岗位的表达。</em></h1>
          <p class="page-lead">面试会换公司、换追问，但有些结构不变。把固定的骨架、可替换的变量和你的真实案例分开，才是真正能带走的准备。</p>
        </header>
        <nav class="subnav" aria-label="共通框架分类">
          ${tabs.map(tab => `<a href="#/frameworks?tab=${tab.id}"${active === tab.id ? ' aria-current="page"' : ''}><span>${esc(tab.label)}</span><small>${esc(tab.en)}</small></a>`).join('')}
        </nav>
        <div class="fw-content">${body}</div>
      </div>`;
  }


  function renderGapsView() {
    const gaps = state.data.gaps;
    const groups = Array.from(new Set(gaps.map(item => item.group)));
    let cardNo = 0;
    const groupHtml = groups.map((group, groupIndex) => `
      <section class="gap-group">
        <div class="section-head">
          <div><p class="eyebrow"><span></span>${String(groupIndex + 1).padStart(2, '0')} / ${esc(group)}</p><h2>${esc(group)}</h2></div>
          <p>${groups.length ? '' : ''}</p>
        </div>
        <div class="gap-list">
          ${gaps.filter(item => item.group === group).map(item => {
            cardNo += 1;
            const isFirst = groupIndex === 0 && cardNo === 1;
            return `
              <details class="gap-card"${isFirst ? ' open' : ''}>
                <summary>
                  <span class="gap-no">${String(cardNo).padStart(2, '0')}</span>
                  <span class="gap-summary"><span class="gap-title">${esc(item.title)}</span><span class="gap-question">${esc(item.question)}</span><span class="gap-source">${esc(item.source)}</span></span>
                  <span class="qa-toggle" aria-hidden="true">+</span>
                </summary>
                <div class="gap-body">
                  <div class="gap-why"><span>当时卡在哪</span><p>${esc(item.why)}</p></div>
                  <div class="gap-answer">
                    <div class="quote-copy-head"><span>下次可以这样答</span><button type="button" class="copy-btn copy-btn-dark" data-copy="copy-gap-${esc(item.id)}">复制</button></div>
                    <blockquote id="copy-gap-${esc(item.id)}">${nl2br(item.answer)}</blockquote>
                  </div>
                  <div class="gap-points"><span>记住这几步</span><ul>${item.points.map(point => `<li>${esc(point)}</li>`).join('')}</ul></div>
                  ${item.followUp ? `<div class="gap-follow"><span>如果继续追问</span><p>${esc(item.followUp)}</p></div>` : ''}
                </div>
              </details>`;
          }).join('')}
        </div>
      </section>`).join('');

    return `
      <div class="gaps-page">
        <header class="page-head">
          <p class="eyebrow"><span></span>04 / WEAK-SPOT DRILLS</p>
          <h1>没答好的问题，<br><em>集中补到会。</em></h1>
          <p class="page-lead">从面试逐字稿和项目材料里，把当时没答上来、答浅了、被追问就散掉的问题挑出来。每题给：当时为什么卡住、下次怎么答、记忆点，以及可能的继续追问。</p>
        </header>
        <div class="gaps-summary">
          <span>适合这样用</span>
          <p>先读“当时卡在哪”，只看一分钟；合上页面，用自己的话说一遍“下次可以这样答”；说不顺的地方，再回来读记忆点。不要一次背完。</p>
        </div>
        ${groupHtml}
        <div class="growth-note">
          <div><p class="eyebrow plain">KEEP ADDING</p><h2>再有答不上来的题，就继续往这里放。</h2></div>
          <p>把面试官的原问题、你当时的卡点和想到的答案发来，我按同一张卡补进对应分组：RAG 与知识库、数据治理、模型评测、项目证据、岗位动机与选择。</p>
        </div>
      </div>`;
  }

  function renderProjectNotesTab() {
    const projects = state.data.projects;
    const cards = projects.map((project, index) => {
      const numbers = project.currentNumbers.map(item => `
        <div class="number-card">
          <strong>${esc(item.value)}</strong>
          <span>${esc(item.label)}</span>
          <p>${esc(item.note)}</p>
        </div>`).join('');
      const bankLinks = (project.bankSections || []).length
        ? `<a class="inline-link" href="#/projects?tab=bank&section=${encodeURIComponent(project.bankSections[0])}">看这个项目的追问题 →</a>` : '';
      return `
        <details class="project-card"${index === 0 ? ' open' : ''}>
          <summary>
            <span class="project-no">${String(index + 1).padStart(2, '0')}</span>
            <span class="project-summary"><span class="project-kicker">${esc(project.kicker)} · ${esc(project.stage)}</span><h3>${esc(project.title)}</h3><p>${esc(project.oneLine)}</p></span>
            <span class="qa-toggle" aria-hidden="true">+</span>
          </summary>
          <div class="project-body">
            <div class="project-ownership"><span>我的角色与边界</span><p>${esc(project.ownership)}</p></div>
            <div class="quote-copy-head"><span>30–60 秒口述版</span><button type="button" class="copy-btn copy-btn-dark" data-copy="copy-project-${esc(project.id)}">复制</button></div>
            <blockquote class="project-short" id="copy-project-${esc(project.id)}">${nl2br(project.shortAnswer)}</blockquote>
            <h4>把链路讲清楚</h4>
            <ol class="project-flow">${project.flow.map(step => `
              <li><span class="flow-step">${esc(step.step)}</span><div><h5>${esc(step.title)}</h5><p>${esc(step.what)}</p><small>${esc(step.tech)}</small></div></li>`).join('')}
            </ol>
            <h4>当前口径 / 数字</h4>
            <div class="number-grid">${numbers}</div>
            <h4>说到哪里必须停</h4>
            <ul class="boundary-list">${project.boundaries.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
            <div class="project-stack"><span>技术栈</span>${project.techStack.map(item => `<em>${esc(item)}</em>`).join('')}</div>
            <div class="project-links"><span>材料来源：${esc(project.source)}</span>${bankLinks}</div>
          </div>
        </details>`;
    }).join('');
    return `
      <div class="fw-tab">
        <div class="fw-callout">
          <div><p class="eyebrow plain">PROJECT STORIES / 先讲判断，再讲技术栈</p><h2>项目不是功能清单，是一条“我做了什么判断”的链。</h2></div>
          <p>每个项目先看清自己的角色和项目阶段，再讲一条从问题到验收的链路。数字要回到当前能核实的记录；已经证伪或过期的口径，不写进答案。</p>
        </div>
        <div class="project-list">${cards}</div>
        <div class="fw-addnote"><span>＋</span><div><h3>项目素材可以继续加</h3><p>把项目的背景、你做的环节、技术栈、结果和失败案例发来，我按同样结构补一张口述卡，并把对应追问归到「项目深挖题库」。</p></div></div>
      </div>`;
  }

  function renderBankResultsHtml() {
    const selected = state.bankSection;
    const list = selected === 'all' ? state.data.questionBank : state.data.questionBank.filter(item => item.sectionId === selected);
    const sections = [];
    list.forEach(item => { if (!sections.includes(item.sectionId)) sections.push(item.sectionId); });
    if (!list.length) return '<p class="detail-source">这一分区暂时没有题目。</p>';
    return sections.map(sectionId => {
      const items = list.filter(item => item.sectionId === sectionId);
      return `
        <section class="bank-section">
          <div class="block-head"><h2>${esc(items[0].section)}</h2><span class="block-count">${items.length} 题</span></div>
          <div class="bank-list">
            ${items.map(item => `
              <details class="bank-card${item.priority ? ' is-priority' : ''}">
                <summary>
                  <span class="bank-no">${String(item.number).padStart(2, '0')}</span>
                  <span class="bank-q">${item.priority ? '<span class="bank-star" aria-label="高频">★</span>' : ''}${esc(item.question)}</span>
                  <span class="qa-toggle" aria-hidden="true">+</span>
                </summary>
                <div class="bank-answer"><p>${nl2br(item.answer)}</p></div>
              </details>`).join('')}
          </div>
        </section>`;
    }).join('');
  }

  function syncBankChips() {
    $$('[data-bank-section]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.bankSection === state.bankSection));
    });
  }

  function updateBankResults() {
    const holder = $('#bank-results');
    if (!holder) return;
    const count = state.bankSection === 'all'
      ? state.data.questionBank.length
      : state.data.questionBank.filter(item => item.sectionId === state.bankSection).length;
    const label = $('#bank-count');
    if (label) label.textContent = `${state.bankSection === 'all' ? '全部项目' : state.data.questionBank.find(item => item.sectionId === state.bankSection)?.section || ''} · ${count} 题`;
    holder.innerHTML = renderBankResultsHtml();
    syncBankChips();
  }

  function renderQuestionBankTab() {
    const sections = [];
    state.data.questionBank.forEach(item => {
      if (!sections.some(section => section.id === item.sectionId)) sections.push({ id: item.sectionId, label: item.section });
    });
    return `
      <div class="fw-tab">
        <div class="fw-callout">
          <div><p class="eyebrow plain">PROJECT DEEP-DIVE / 60 个追问</p><h2>面试官往下追，通常只关心三件事。</h2></div>
          <p>你是不是亲自做过？结果有没有证据？如果换个条件，你还能不能讲清取舍？题库按项目分组，带 ★ 的是优先准备的高频问题。</p>
        </div>
        <div class="bank-note"><strong>口径提醒</strong><span>题目和回答来自你提供的《PPT拷打》材料。当中涉及旧数字、版本或已更新的项目结果，以「项目深挖」和「问题补强」里的边界提醒为准。不要照背未经核实的百分比。</span></div>
        <div class="filter-row bank-filters" role="group" aria-label="按项目筛选题库">
          <button type="button" class="filter-chip" data-bank-section="all" aria-pressed="${state.bankSection === 'all'}">全部<small>${state.data.questionBank.length}</small></button>
          ${sections.map(section => {
            const count = state.data.questionBank.filter(item => item.sectionId === section.id).length;
            return `<button type="button" class="filter-chip" data-bank-section="${esc(section.id)}" aria-pressed="${state.bankSection === section.id}">${esc(section.label)}<small>${count}</small></button>`;
          }).join('')}
        </div>
        <p class="library-count" id="bank-count"></p>
        <div id="bank-results">${renderBankResultsHtml()}</div>
      </div>`;
  }

  function renderProjectsView() {
    const tabs = [
      { id: 'notes', label: '项目口述卡', en: 'Stories' },
      { id: 'bank', label: '项目深挖题库', en: '60 questions' }
    ];
    const active = state.projectTab;
    return `
      <div class="projects-page">
        <header class="page-head">
          <p class="eyebrow"><span></span>05 / PROJECT DEEP-DIVE</p>
          <h1>项目要讲清判断，<br><em>不是复述技术栈。</em></h1>
          <p class="page-lead">先把每个项目讲成一条“问题—判断—动作—证据”的链，再用追问检查自己有没有真正做过、能不能换个条件还讲清楚。</p>
        </header>
        <nav class="subnav" aria-label="项目深挖分类">
          ${tabs.map(tab => `<a href="#/projects?tab=${tab.id}"${active === tab.id ? ' aria-current="page"' : ''}><span>${esc(tab.label)}</span><small>${esc(tab.en)}</small></a>`).join('')}
        </nav>
        <div class="fw-content">${active === 'bank' ? renderQuestionBankTab() : renderProjectNotesTab()}</div>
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

  function renderPracticeContent() {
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
      <div class="practice-content">
        <div class="fw-callout">
          <div><p class="eyebrow plain">PRACTICE / 把共通短板拆成动作</p><h2>别急着背稿，先练会反复失分的地方。</h2></div>
          <p>这些不是为某一场面试准备的临时答案，而是跨岗位都要用的能力：把事实讲准、把案例讲成结构、把不会的题讲成可信边界。</p>
        </div>
        <section id="practice-progress" class="practice-summary" aria-label="练习进度">${renderProgressHtml()}</section>
        <p class="practice-intro-note">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2"></rect><path d="M8 10V7a4 4 0 018 0v3"></path></svg>
          <span>练习进度只保存在你这台设备的浏览器里，不会上传，也不会同步。换一台设备打开时，勾选不会跟过去。</span>
        </p>
        ${groupHtml}
      </div>`;
  }

  function renderPracticeView() {
    return `
      <div class="practice-page">
        <header class="page-head">
          <p class="eyebrow"><span></span>PRACTICE LIST</p>
          <h1>别急着背稿。<br><em>先练最常失分处。</em></h1>
          <p class="page-lead">把面试里反复出现的问题，拆成可以马上动手的小练习。做完一件，勾一件。</p>
        </header>
        ${renderPracticeContent()}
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

  /* ── text digest ────────────────────────────────────────── */
  function inlineMarkdown(text) {
    return esc(text)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }

  function renderMarkdown(markdown) {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const html = [];
    let paragraph = [];
    let quote = [];
    let list = null;

    const closeList = () => {
      if (list) { html.push(`</${list}>`); list = null; }
    };
    const flushParagraph = () => {
      if (paragraph.length) {
        html.push(`<p>${paragraph.map(inlineMarkdown).join('<br>')}</p>`);
        paragraph = [];
      }
    };
    const flushQuote = () => {
      if (quote.length) {
        html.push(`<blockquote>${quote.map(line => `<p>${inlineMarkdown(line)}</p>`).join('')}</blockquote>`);
        quote = [];
      }
    };

    for (const raw of lines) {
      const line = raw.trimEnd();
      if (!line.trim()) {
        flushParagraph(); flushQuote(); closeList();
        continue;
      }
      const heading = /^(#{1,4})\s+(.*)$/.exec(line);
      if (heading) {
        flushParagraph(); flushQuote(); closeList();
        const level = heading[1].length;
        html.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
        continue;
      }
      if (/^---+\s*$/.test(line)) {
        flushParagraph(); flushQuote(); closeList();
        html.push('<hr>');
        continue;
      }
      if (line.startsWith('>')) {
        flushParagraph(); closeList();
        quote.push(line.replace(/^> ?/, ''));
        continue;
      }
      flushQuote();

      if (line.startsWith('- ')) {
        flushParagraph();
        if (list !== 'ul') { closeList(); html.push('<ul>'); list = 'ul'; }
        let content = line.slice(2);
        let task = '';
        if (content.startsWith('[ ] ')) { task = 'open'; content = content.slice(4); }
        else if (content.toLowerCase().startsWith('[x] ')) { task = 'done'; content = content.slice(4); }
        const box = task ? `<span class="digest-check" aria-hidden="true">${task === 'done' ? '✓' : '□'}</span>` : '';
        html.push(`<li${task ? ' class="digest-task"' : ''}>${box}${inlineMarkdown(content)}</li>`);
        continue;
      }
      if (/^\d+\.\s+/.test(line)) {
        flushParagraph();
        if (list !== 'ol') { closeList(); html.push('<ol>'); list = 'ol'; }
        html.push(`<li>${inlineMarkdown(line.replace(/^\d+\.\s+/, ''))}</li>`);
        continue;
      }
      closeList();
      paragraph.push(line);
    }
    flushParagraph(); flushQuote(); closeList();
    return html.join('\n');
  }

  function buildDigestMarkdown(mode = state.digestMode) {
    const { meta } = state.data;
    const interviews = sortDesc(state.data.interviews);
    const improvements = allImprovements();
    const fw = state.data.frameworks;
    const isFull = mode === 'full';
    const out = [];
    const blank = () => out.push('');
    const quoteLines = text => String(text).split('\n').forEach(line => out.push(`> ${line}`));

    out.push('# 面谈之间 · 面试复盘文字总结'); blank();
    out.push(`${meta.owner}｜${meta.season}｜更新于 ${meta.updated.replaceAll('-', '.')}`); blank();
    out.push(`> 当前已整理 ${interviews.length} 场面试，共 ${improvements.length} 处可练的表达、${state.data.practice.length} 件练习。另有 ${(meta.excluded || []).length} 份聊天 / 课程记录未计入。`);
    out.push('>');
    out.push(`> 当前版本：${isFull ? '完整逐条版（含每处分析、建议说法与追问地图）' : '精简总结（每场结论、重点改写与行动清单）'}`); blank();
    out.push('## 写在前面'); blank();
    out.push('这份总结把已经整理的面试放在一起看。真正需要改的，不只是“答案不够漂亮”，而是更前面的三件事：事实是否准确、贡献是否说清、结论是否越界。'); blank();
    out.push('### 四句话，先记这里'); blank();
    out.push('- 先保证事实准确，再谈表达漂亮。论文作者顺序、项目数字、个人贡献，只讲核实过的一版。');
    out.push('- 每个项目准备一个能追到第二层的真实细节：一条坏数据、一次返工、一次用户反馈。');
    out.push('- 被问动机，不只说“我适合”，要说这份工作解决什么问题、我愿意承担哪些基础工作。');
    out.push('- 不会的部分，先划边界，再给相邻证据和学习验证；不要用“我只是小 demo”把自己说小。'); blank();
    out.push(`## 一、反复出现的问题模式（${state.data.themes.length} 个）`); blank();
    state.data.themes.forEach(theme => {
      out.push(`### ${theme.index} ${theme.name}（${theme.sources.length} 场）`); blank();
      out.push(`**${theme.short}**`); blank();
      out.push(theme.summary); blank();
      out.push(`- 出现信号：${theme.signals.join('；')}`);
      out.push(`- 怎么练：${theme.practice}`); blank();
    });

    out.push('## 二、共通框架速记'); blank();
    out.push('### 自我介绍：五段骨架'); blank();
    fw.selfIntro.formula.forEach(item => out.push(`- **${item.title}（${item.time}，${item.fixed}）**：${item.what}`));
    blank();
    out.push(`- ${fw.selfIntro.templates.length} 版可直接改写的模板：${fw.selfIntro.templates.map(item => item.title).join('、')}。模板全文在站内「共通框架 → 自我介绍」。`); blank();
    out.push(`### ${fw.cases.length} 个可迁移案例`); blank();
    fw.cases.forEach(item => out.push(`- **${item.title}**：${item.oneLine}`)); blank();
    out.push('### 高频问答：先说回答框架'); blank();
    fw.commonQuestions.forEach(item => out.push(`- **${item.question}** ${item.framework[0]}`)); blank();
    out.push('### 谈薪：先口径，再范围，再依据'); blank();
    fw.salary.steps.forEach(item => out.push(`- **${item.title}**：${item.detail}`)); blank();
    out.push(`### ${state.data.gaps.length} 个补强问题`); blank();
    state.data.gaps.forEach(item => out.push(`- **${item.title}**（${item.group}）`)); blank();

    out.push('## 三、逐场复盘'); blank();
    interviews.forEach((interview, index) => {
      out.push(`### ${index + 1}. ${interview.dateLabel}｜${interview.company}｜${interview.role}`); blank();
      out.push(`- **结果**：${interview.outcome}`);
      out.push(`- **场次**：${interview.stage}｜${interview.track}${interview.duration ? `｜录音 ${interview.duration}` : ''}`);
      out.push(`- **关键词**：${interview.tags.map(tagName).join('、')}`); blank();
      out.push('**本场结论**'); blank();
      out.push(interview.summary); blank();

      if (isFull) {
        out.push('**做得好的，继续保留**'); blank();
        interview.strengths.forEach(item => out.push(`- ${item}`)); blank();
        out.push('**每一处可以怎么改**'); blank();
        interview.improvements.forEach((imp, i) => {
          out.push(`#### ${String(i + 1).padStart(2, '0')}｜${imp.title}（${imp.category} / ${PRIORITY[imp.priority]}）`); blank();
          out.push(`- 场景：${imp.moment}`);
          out.push(`- 面试官在问：${imp.ask}`);
          out.push(`- 逐字稿摘录：${imp.excerpt}`); blank();
          out.push(`分析：${imp.analysis}`); blank();
          out.push('建议说法：'); blank();
          quoteLines(imp.rewrite); blank();
          out.push(`为什么：${imp.why}`); blank();
        });
        if (interview.qmap.length) {
          out.push('**追问地图**'); blank();
          interview.qmap.forEach(item => out.push(`- ${item.t}｜${item.q} → ${item.a}（${item.note}）`)); blank();
        }
      } else {
        out.push('**做得好的（留两点）**'); blank();
        interview.strengths.slice(0, 2).forEach(item => out.push(`- ${item}`)); blank();
        out.push(`**值得重练的 ${interview.improvements.length} 件事**`); blank();
        interview.improvements.forEach(imp => out.push(`- [${PRIORITY[imp.priority]} · ${imp.category}] ${imp.title}`)); blank();
        const top = interview.improvements.find(imp => imp.priority === 'P0') || interview.improvements[0];
        out.push(`**最值得先练的一版**（${top.title}）`); blank();
        quoteLines(top.rewrite); blank();
        out.push(`为什么：${top.why}`); blank();
      }

      if (interview.factChecks?.length) {
        out.push('**用之前先核对**'); blank();
        interview.factChecks.forEach(item => out.push(`- **${item.label}**：${item.detail}`)); blank();
      }
      out.push('**接下来**'); blank();
      interview.next.forEach(item => out.push(`- ${item}`)); blank();
    });

    out.push('## 四、练习清单'); blank();
    const groups = Array.from(new Set(state.data.practice.map(item => item.group)));
    groups.forEach(group => {
      out.push(`### ${group}`); blank();
      state.data.practice.filter(item => item.group === group).forEach(item => {
        out.push(`- [ ] **${item.title}**（${item.time}）：${item.detail} 今天就做：${item.action}`);
      });
      blank();
    });

    out.push('---'); blank();
    out.push('主入口：https://fl-interview-journal.pages.dev/'); blank();
    out.push('备用入口：https://fdd77931-arch.github.io/fl-portfolio/interview-journal/'); blank();
    out.push(`> ${meta.disclaimer}`); blank();
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  function renderDigestView() {
    const markdown = buildDigestMarkdown(state.digestMode);
    const body = markdown.replace(/^# .*\n+/, '');
    const chars = markdown.replace(/\s+/g, '').length;
    const isFull = state.digestMode === 'full';
    return `
      <div class="digest-page">
        <header class="page-head digest-head">
          <p class="eyebrow"><span></span>02 / TEXT DIGEST</p>
          <h1>把每场面试，<br><em>读成一份文字总结。</em></h1>
          <p class="page-lead">适合从头读到尾，也适合复制给未来的自己。默认是精简总结；需要逐条查原话、建议说法与追问地图时，切到完整逐条版。</p>
          <div class="digest-actions">
            <button type="button" class="btn btn-primary" data-action="copy-digest"><span>复制当前文字总结</span><span class="arrow" aria-hidden="true">⧉</span></button>
            <button type="button" class="btn btn-quiet" data-action="download-digest">下载 Markdown</button>
            <div class="digest-modes" role="group" aria-label="文字总结版本">
              <button type="button" class="digest-mode" data-digest-mode="summary" aria-pressed="${!isFull}">精简总结</button>
              <button type="button" class="digest-mode" data-digest-mode="full" aria-pressed="${isFull}">完整逐条版</button>
            </div>
          </div>
          <p class="digest-note" id="digest-note">当前：${isFull ? '完整逐条版' : '精简总结'} · 约 ${chars.toLocaleString('en-US')} 字 · 内容从已解密的档案实时生成，下载后请自己保管好。</p>
        </header>
        <article class="digest-article" id="digest-article">${renderMarkdown(body)}</article>
        <textarea id="digest-markdown" hidden readonly>${esc(markdown)}</textarea>
      </div>`;
  }

  function downloadDigest() {
    const markdown = buildDigestMarkdown(state.digestMode);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `面谈之间_面试复盘_${state.digestMode === 'full' ? '完整逐条版' : '精简总结'}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('已开始下载文字总结');
  }

  /* ── event wiring ───────────────────────────────────────── */
  function bindEvents() {
    document.addEventListener('click', event => {
      const lockButton = event.target.closest('[data-action="lock"]');
      if (lockButton) {
        lockArchive();
        return;
      }

      const digestModeButton = event.target.closest('[data-digest-mode]');
      if (digestModeButton) {
        state.digestMode = digestModeButton.dataset.digestMode === 'full' ? 'full' : 'summary';
        const view = $('#view');
        if (view) view.innerHTML = renderDigestView();
        return;
      }

      if (event.target.closest('[data-action="copy-digest"]')) {
        copyText(buildDigestMarkdown(), `已复制${state.digestMode === 'full' ? '完整逐条版' : '精简总结'}`);
        return;
      }

      if (event.target.closest('[data-action="download-digest"]')) {
        downloadDigest();
        return;
      }

      const expandQaButton = event.target.closest('[data-action="toggle-qa"]');
      if (expandQaButton) {
        const qaNodes = $$('.qa-node');
        const shouldOpen = qaNodes.some(node => !node.open);
        qaNodes.forEach(node => { node.open = shouldOpen; });
        expandQaButton.textContent = shouldOpen ? '收起全部问题' : '展开全部问题';
        return;
      }

      const bankChip = event.target.closest('[data-bank-section]');
      if (bankChip) {
        state.bankSection = bankChip.dataset.bankSection;
        updateBankResults();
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

  async function copyText(text, successMessage = '已复制建议说法') {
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
      showToast(successMessage);
    } else {
      showToast('复制失败，请手动选中文字');
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
