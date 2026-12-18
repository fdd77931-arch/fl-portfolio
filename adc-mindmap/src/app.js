(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // 0. Constants, references and small helpers
  // ---------------------------------------------------------------------------

  const RAW = JSON.parse(document.getElementById('adc-data').textContent);
  const TAU = Math.PI * 2;
  const FONT_STACK = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';
  const FONT_SERIF = 'Georgia, "Times New Roman", "Songti SC", serif';
  const CN_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

  const C = {
    rootW: 364,
    rootH: 174,
    chapterW: 342,
    chapterPadX: 22,
    chapterPadTop: 17,
    chapterPadBottom: 16,
    chapterMetaLine: 15,
    chapterMetaGap: 8,
    chapterTitleSize: 20.2,
    chapterTitleLine: 29,
    chapterNoteSize: 12.4,
    chapterNoteLine: 18.5,
    chapterNoteGap: 4,
    topicW: 256,
    topicPadX: 19,
    topicPadTop: 15,
    topicPadBottom: 15,
    topicEyebrowH: 14,
    topicEyebrowGap: 6,
    topicTitleSize: 16.8,
    topicTitleLine: 24,
    topicMetaGap: 8,
    topicMetaH: 16,
    leafW: 306,
    leafPadX: 16,
    leafPadTop: 16,
    leafPadBottom: 15,
    leafHeaderH: 22,
    leafGap: 10,
    leafChipFont: 12.5,
    leafChipLine: 18,
    leafChipPadX: 10,
    leafChipPadY: 5,
    leafChipGap: 6,
    leafRowGap: 6,
    gapRootChapter: 64,
    gapChapterTopic: 58,
    gapTopicLeaf: 44,
    gapRootSiblings: 26,
    gapChapterSiblings: 14,
    gapTopicSiblings: 11,
    minZoom: 0.035,
    maxZoom: 2.8,
    miniW: 174,
    miniH: 102
  };

  const dom = {
    canvas: document.getElementById('mapCanvas'),
    topbar: document.querySelector('.topbar'),
    brand: document.getElementById('brandHome'),
    searchWrap: document.getElementById('searchWrap'),
    searchInput: document.getElementById('searchInput'),
    searchClear: document.getElementById('searchClear'),
    searchPanel: document.getElementById('searchPanel'),
    zoomOut: document.getElementById('zoomOutBtn'),
    zoomIn: document.getElementById('zoomInBtn'),
    zoomPercent: document.getElementById('zoomPercentBtn'),
    fitBtn: document.getElementById('fitBtn'),
    exportWrap: document.getElementById('exportWrap'),
    exportBtn: document.getElementById('exportBtn'),
    exportMenu: document.getElementById('exportMenu'),
    detail: document.getElementById('detail'),
    detailScroll: document.getElementById('detailScroll'),
    detailClose: document.getElementById('detailClose'),
    minimap: document.getElementById('minimap'),
    minimapCanvas: document.getElementById('minimapCanvas'),
    toast: document.getElementById('toast'),
    levelButtons: Array.from(document.querySelectorAll('[data-level]'))
  };

  const ctx = dom.canvas.getContext('2d');
  const miniCtx = dom.minimapCanvas.getContext('2d');
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');

  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function esc(value) {
    return String(value).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function hexToRgb(hex) {
    let h = String(hex || '#000000').replace('#', '');
    if (h.length === 3) h = h.split('').map(ch => ch + ch).join('');
    const n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function mix(hexA, hexB, amount) {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    const t = clamp(amount, 0, 1);
    const r = Math.round(a.r + (b.r - a.r) * t);
    const g = Math.round(a.g + (b.g - a.g) * t);
    const bl = Math.round(a.b + (b.b - a.b) * t);
    return `rgb(${r}, ${g}, ${bl})`;
  }

  function alpha(hex, a) {
    const c = hexToRgb(hex);
    return `rgba(${c.r}, ${c.g}, ${c.b}, ${a})`;
  }

  function setFont(g, weight, size, family = FONT_STACK) {
    g.font = `${weight} ${size}px ${family}`;
  }

  function measure(text, weight, size, family = FONT_STACK) {
    setFont(mctx, weight, size, family);
    return mctx.measureText(String(text)).width;
  }

  function roundRectPath(g, x, y, w, h, r) {
    const radius = Array.isArray(r) ? r : [r, r, r, r];
    const [tl, tr, br, bl] = radius.map(v => Math.max(0, Math.min(v, Math.min(w, h) / 2)));
    g.beginPath();
    g.moveTo(x + tl, y);
    g.lineTo(x + w - tr, y);
    g.quadraticCurveTo(x + w, y, x + w, y + tr);
    g.lineTo(x + w, y + h - br);
    g.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
    g.lineTo(x + bl, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - bl);
    g.lineTo(x, y + tl);
    g.quadraticCurveTo(x, y, x + tl, y);
    g.closePath();
  }

  const TOKEN_RE = /\n|[ \t]+|[A-Za-z0-9][A-Za-z0-9._+\-/]*|[\u4e00-\u9fff]|[^\s]/gu;
  const SEGMENTER = typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;
  const CLOSING_MARK_RE = /^[、，。；：？！）】》」』”’%％®™｜]+$/u;

  function tokensForWrap(text) {
    let raw;
    if (SEGMENTER) {
      raw = [];
      for (const part of SEGMENTER.segment(String(text))) raw.push(part.segment);
    } else {
      raw = String(text).match(TOKEN_RE) || [];
    }
    const merged = [];
    for (const token of raw) {
      if (merged.length && CLOSING_MARK_RE.test(token)) {
        merged[merged.length - 1] += token;
      } else {
        merged.push(token);
      }
    }
    return merged;
  }

  function wrapLines(text, maxWidth, weight, size) {
    setFont(mctx, weight, size);
    const source = String(text ?? '').replace(/\r\n?/g, '\n');
    const tokens = tokensForWrap(source);
    const lines = [];
    let current = '';

    for (const token of tokens) {
      if (token === '\n') {
        lines.push(current.trimEnd());
        current = '';
        continue;
      }
      const trial = current + token;
      if (current.trim() && mctx.measureText(trial).width > maxWidth) {
        lines.push(current.trimEnd());
        current = token.trimStart();
      } else {
        current = trial;
      }
    }
    if (current.trim()) lines.push(current.trimEnd());
    if (!lines.length) lines.push('');

    // A long Latin token can still exceed the line width; split it by character.
    const hardWrapped = [];
    for (const line of lines) {
      if (mctx.measureText(line).width <= maxWidth + 0.5) {
        hardWrapped.push(line);
        continue;
      }
      let piece = '';
      for (const ch of Array.from(line)) {
        if (piece && mctx.measureText(piece + ch).width > maxWidth) {
          hardWrapped.push(piece);
          piece = ch;
        } else {
          piece += ch;
        }
      }
      if (piece) hardWrapped.push(piece);
    }
    return hardWrapped.length ? hardWrapped : [''];
  }

  function wrapLinesBalanced(text, maxWidth, weight, size) {
    const source = String(text ?? '').replace(/\r\n?/g, '\n');
    if (source.includes('\n')) {
      return source.split('\n').flatMap(part =>
        part.trim() ? wrapLinesBalanced(part, maxWidth, weight, size) : ['']
      );
    }
    const greedy = wrapLines(source, maxWidth, weight, size);
    if (greedy.length <= 1) return greedy;

    setFont(mctx, weight, size);
    const tokens = tokensForWrap(source);
    const n = tokens.length;
    if (!n || n > 240) return greedy;

    const widthCache = new Map();
    function lineWidth(start, end) {
      const key = `${start}:${end}`;
      if (widthCache.has(key)) return widthCache.get(key);
      const w = mctx.measureText(tokens.slice(start, end).join('').trim()).width;
      widthCache.set(key, w);
      return w;
    }

    const lineCount = greedy.length;
    const inf = Number.POSITIVE_INFINITY;
    const dp = Array.from({ length: lineCount + 1 }, () => Array(n + 1).fill(inf));
    const prev = Array.from({ length: lineCount + 1 }, () => Array(n + 1).fill(-1));
    dp[0][0] = 0;
    for (let k = 1; k <= lineCount; k += 1) {
      for (let end = 1; end <= n; end += 1) {
        for (let start = 0; start < end; start += 1) {
          if (!Number.isFinite(dp[k - 1][start])) continue;
          if (!tokens.slice(start, end).join('').trim()) continue;
          const w = lineWidth(start, end);
          if (w > maxWidth + 0.5) continue;
          const cost = dp[k - 1][start] + (maxWidth - w) ** 2;
          if (cost < dp[k][end] - 0.001) {
            dp[k][end] = cost;
            prev[k][end] = start;
          }
        }
      }
    }
    if (!Number.isFinite(dp[lineCount][n])) return greedy;

    const lines = [];
    let cursor = n;
    for (let k = lineCount; k >= 1; k -= 1) {
      const start = prev[k][cursor];
      lines.unshift(tokens.slice(start, cursor).join('').trim());
      cursor = start;
    }
    return lines;
  }

  function normalizeText(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase();
  }

  function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function highlight(text, query) {
    const tokens = String(query || '').split(/\s+/).filter(Boolean)
      .map(t => escapeRegExp(t.normalize('NFKC')))
      .sort((a, b) => b.length - a.length);
    if (!tokens.length) return esc(text);
    const re = new RegExp(`(${tokens.join('|')})`, 'gi');
    return String(text).split(re).map((part, index) =>
      index % 2 ? `<mark>${esc(part)}</mark>` : esc(part)
    ).join('');
  }

  // ---------------------------------------------------------------------------
  // 1. Model and measurement
  // ---------------------------------------------------------------------------

  const nodes = new Map();
  const model = {
    root: null,
    chapters: [],
    topics: [],
    leaves: [],
    searchIndex: [],
    stats: { chapters: 0, topics: 0, points: 0, role: 0, leaves: 0 }
  };

  let visibleNodes = [];
  let visibleSet = new Set();
  let connections = [];

  const state = {
    view: { x: 0, y: 0, k: 1 },
    expanded: new Set(),
    selectedId: null,
    hover: null,
    panelOpen: false,
    searchOpen: false,
    searchResults: [],
    searchActive: -1,
    query: ''
  };

  function sizeChapter(node) {
    node.titleLines = wrapLinesBalanced(node.displayTitle, C.chapterW - C.chapterPadX * 2, 700, C.chapterTitleSize);
    node.noteLines = node.note
      ? wrapLinesBalanced(node.note, C.chapterW - C.chapterPadX * 2, 500, C.chapterNoteSize)
      : [];
    const noteHeight = node.noteLines.length
      ? C.chapterNoteGap + node.noteLines.length * C.chapterNoteLine
      : 0;
    node.h = C.chapterPadTop + C.chapterMetaLine + C.chapterMetaGap
      + node.titleLines.length * C.chapterTitleLine + noteHeight + C.chapterPadBottom;
    node.w = C.chapterW;
  }

  function sizeTopic(node) {
    node.titleLines = wrapLinesBalanced(node.title, C.topicW - C.topicPadX * 2 - 2, 700, C.topicTitleSize);
    node.h = C.topicPadTop + C.topicEyebrowH + C.topicEyebrowGap
      + node.titleLines.length * C.topicTitleLine
      + C.topicMetaGap + C.topicMetaH + C.topicPadBottom;
    node.w = C.topicW;
    node.eyebrow = `主题 ${pad2(node.index + 1)}`;
  }

  function sizeLeaf(node) {
    const innerW = C.leafW - C.leafPadX * 2;
    const chips = [];
    let cursorX = 0;
    let cursorY = 0;
    let rowHeight = 0;

    for (const item of node.items) {
      const lines = wrapLines(item, innerW - C.leafChipPadX * 2, 500, C.leafChipFont);
      setFont(mctx, 500, C.leafChipFont);
      let widest = 0;
      for (const line of lines) widest = Math.max(widest, mctx.measureText(line).width);
      const w = Math.min(innerW, Math.ceil(widest) + C.leafChipPadX * 2);
      const h = lines.length * C.leafChipLine + C.leafChipPadY * 2;
      if (cursorX > 0 && cursorX + w > innerW) {
        cursorY += rowHeight + C.leafRowGap;
        cursorX = 0;
        rowHeight = 0;
      }
      chips.push({ text: item, lines, w, h, x: cursorX, y: cursorY });
      cursorX += w + C.leafChipGap;
      rowHeight = Math.max(rowHeight, h);
    }

    const bodyH = chips.length ? cursorY + rowHeight : 0;
    node.chips = chips;
    node.bodyH = bodyH;
    node.w = C.leafW;
    node.h = C.leafPadTop + C.leafHeaderH + C.leafGap + bodyH + C.leafPadBottom;
    node.countText = `${node.items.length} ${node.kind === 'role' ? '项' : '条'}`;
  }

  function addLeaf(topic, kind, label, items) {
    if (!items || !items.length) return null;
    const leafKind = kind === 'points' && label !== '要点' ? 'output' : kind;
    const leaf = {
      id: `${topic.id}__${kind}`,
      type: 'leaf',
      kind: leafKind,
      label,
      items: items.slice(),
      title: items.join('、'),
      children: [],
      parentId: topic.id,
      topicId: topic.id,
      chapterId: topic.chapterId,
      accent: topic.accent,
      side: topic.side,
      w: 0,
      h: 0
    };
    sizeLeaf(leaf);
    nodes.set(leaf.id, leaf);
    topic.children.push(leaf.id);
    model.leaves.push(leaf);
    return leaf;
  }

  function buildModel() {
    const root = {
      id: 'root',
      type: 'root',
      title: RAW.title,
      displayTitle: RAW.title.replace(/^ADC\s+/, ''),
      subtitle: RAW.subtitle,
      accent: '#0F6E63',
      children: [],
      w: C.rootW,
      h: C.rootH
    };
    nodes.set('root', root);
    model.root = root;

    RAW.chapters.forEach((chapterData, chapterIndex) => {
      const accent = chapterData.accent || '#0F6E63';
      const side = chapterIndex < 4 ? 'right' : 'left';
      const chapter = {
        id: chapterData.id,
        type: 'chapter',
        chapterId: chapterData.id,
        order: chapterData.order,
        title: chapterData.title,
        displayTitle: chapterData.displayTitle || chapterData.title,
        note: chapterData.note || '',
        flag: chapterData.flag || '',
        pointsLabel: chapterData.pointsLabel || '要点',
        accent,
        children: [],
        parentId: 'root',
        side,
        chapterIndex,
        w: 0,
        h: 0
      };
      sizeChapter(chapter);
      nodes.set(chapter.id, chapter);
      root.children.push(chapter.id);
      model.chapters.push(chapter);

      chapterData.topics.forEach((topicData, topicIndex) => {
        const topic = {
          id: topicData.id,
          type: 'topic',
          chapterId: chapter.id,
          title: topicData.title,
          index: topicIndex,
          points: (topicData.points || []).slice(),
          role: (topicData.role || []).slice(),
          leafLabel: chapter.pointsLabel,
          accent,
          children: [],
          parentId: chapter.id,
          side,
          w: 0,
          h: 0
        };
        sizeTopic(topic);
        nodes.set(topic.id, topic);
        chapter.children.push(topic.id);
        model.topics.push(topic);

        addLeaf(topic, 'points', chapter.pointsLabel, topic.points);
        addLeaf(topic, 'role', '你的作用', topic.role);

        const bits = [];
        if (topic.points.length) {
          bits.push(topic.leafLabel === '要点'
            ? `${topic.points.length} 条要点`
            : `${topic.points.length} 项${topic.leafLabel}`);
        }
        if (topic.role.length) bits.push(`${topic.role.length} 项作用`);
        topic.metaText = bits.join(' · ');
      });
    });

    model.stats.chapters = model.chapters.length;
    model.stats.topics = model.topics.length;
    model.stats.points = model.topics.reduce((sum, t) => sum + t.points.length, 0);
    model.stats.role = model.topics.reduce((sum, t) => sum + t.role.length, 0);
    model.stats.leaves = model.leaves.length;

    // Searchable records: chapters, topics and each item inside a leaf group.
    const searchRecords = [];
    searchRecords.push({
      nodeId: 'root',
      kindLabel: '全景',
      title: RAW.title,
      context: `${model.stats.chapters} 大章节 · ${model.stats.topics} 个主题`,
      accent: root.accent,
      typeRank: 0,
      hay: normalizeText(RAW.title)
    });
    model.chapters.forEach(chapter => {
      searchRecords.push({
        nodeId: chapter.id,
        kindLabel: '章节',
        title: chapter.title,
        context: `第 ${chapter.order} 章 · ${chapter.children.length} 个主题`,
        accent: chapter.accent,
        typeRank: 1,
        hay: normalizeText(chapter.title)
      });
    });
    model.topics.forEach(topic => {
      const chapter = nodes.get(topic.chapterId);
      searchRecords.push({
        nodeId: topic.id,
        kindLabel: '主题',
        title: topic.title,
        context: chapter.title,
        accent: topic.accent,
        typeRank: 2,
        hay: normalizeText(topic.title)
      });
    });
    model.leaves.forEach(leaf => {
      const topic = nodes.get(leaf.topicId);
      const chapter = nodes.get(leaf.chapterId);
      for (const item of leaf.items) {
        searchRecords.push({
          nodeId: leaf.id,
          kindLabel: leaf.label,
          title: item,
          context: `${chapter.title} › ${topic.title}`,
          accent: leaf.accent,
          typeRank: 3,
          hay: normalizeText(item)
        });
      }
    });
    searchRecords.forEach((record, index) => { record.index = index; });
    model.searchIndex = searchRecords;
  }

  buildModel();

  function getNode(id) {
    return nodes.get(id) || null;
  }

  function chapterOf(node) {
    if (!node || node.id === 'root') return null;
    return nodes.get(node.chapterId) || null;
  }

  function topicOf(node) {
    if (!node) return null;
    if (node.type === 'topic') return node;
    if (node.type === 'leaf') return nodes.get(node.topicId) || null;
    return null;
  }

  function nodeRadius(node) {
    if (node.type === 'root') return 27;
    if (node.type === 'chapter') return 22;
    if (node.type === 'topic') return 16;
    return 15;
  }

  function nodeBounds(node) {
    return { x: node.x - node.w / 2, y: node.y - node.h / 2, w: node.w, h: node.h };
  }

  function unionBounds(list) {
    if (!list.length) return { x: 0, y: 0, w: 1, h: 1 };
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const node of list) {
      const b = nodeBounds(node);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }

  // ---------------------------------------------------------------------------
  // 2. Visibility, tree layout and focus helpers
  // ---------------------------------------------------------------------------

  function visibleChildren(id) {
    const node = nodes.get(id);
    if (!node || !node.children.length) return [];
    if (id === 'root') return node.children;
    return state.expanded.has(id) ? node.children : [];
  }

  function gapFor(node) {
    if (node.type === 'root') return C.gapRootSiblings;
    if (node.type === 'chapter') return C.gapChapterSiblings;
    if (node.type === 'topic') return C.gapTopicSiblings;
    return 0;
  }

  function xForNode(node) {
    const sign = node.side === 'right' ? 1 : -1;
    if (node.type === 'chapter') {
      return sign * (C.rootW / 2 + C.gapRootChapter + C.chapterW / 2);
    }
    if (node.type === 'topic') {
      return sign * (C.rootW / 2 + C.gapRootChapter + C.chapterW
        + C.gapChapterTopic + C.topicW / 2);
    }
    return sign * (C.rootW / 2 + C.gapRootChapter + C.chapterW
      + C.gapChapterTopic + C.topicW + C.gapTopicLeaf + C.leafW / 2);
  }

  function relayout() {
    const heightMemo = new Map();

    function subtreeHeight(id) {
      if (heightMemo.has(id)) return heightMemo.get(id);
      const node = nodes.get(id);
      const kids = visibleChildren(id);
      if (!kids.length) {
        heightMemo.set(id, node.h);
        return node.h;
      }
      let total = 0;
      for (const kid of kids) total += subtreeHeight(kid);
      total += (kids.length - 1) * gapFor(node);
      const result = Math.max(node.h, total);
      heightMemo.set(id, result);
      return result;
    }

    function place(id, centerY) {
      const node = nodes.get(id);
      node.y = centerY;
      if (id === 'root') node.x = 0;
      else node.x = xForNode(node);

      const kids = visibleChildren(id);
      if (!kids.length) return;

      let total = 0;
      for (const kid of kids) total += subtreeHeight(kid);
      total += (kids.length - 1) * gapFor(node);

      let cursor = centerY - total / 2;
      for (const kid of kids) {
        const kidHeight = subtreeHeight(kid);
        place(kid, cursor + kidHeight / 2);
        cursor += kidHeight + gapFor(node);
      }
    }

    const root = model.root;
    root.x = 0;
    root.y = 0;
    subtreeHeight('root');

    for (const side of ['right', 'left']) {
      const chapters = model.chapters.filter(node => node.side === side);
      if (!chapters.length) continue;
      let total = 0;
      for (const chapter of chapters) total += subtreeHeight(chapter.id);
      total += (chapters.length - 1) * C.gapRootSiblings;

      let cursor = -total / 2;
      for (const chapter of chapters) {
        const h = subtreeHeight(chapter.id);
        place(chapter.id, cursor + h / 2);
        cursor += h + C.gapRootSiblings;
      }
    }

    const list = [];
    (function visit(id) {
      const node = nodes.get(id);
      list.push(node);
      for (const kid of visibleChildren(id)) visit(kid);
    })('root');

    visibleNodes = list;
    visibleSet = new Set(list.map(node => node.id));

    connections = [];
    for (const child of list) {
      if (!child.parentId) continue;
      const parent = nodes.get(child.parentId);
      if (parent && visibleSet.has(parent.id)) connections.push({ parent, child });
    }
  }

  function computeMode() {
    const chapters = model.chapters;
    const topics = model.topics;
    const openChapters = chapters.filter(node => state.expanded.has(node.id)).length;
    if (openChapters === 0) return 'chapters';
    if (openChapters !== chapters.length) return 'custom';
    const openTopics = topics.filter(node => state.expanded.has(node.id)).length;
    if (openTopics === 0) return 'topics';
    if (openTopics === topics.length) return 'all';
    return 'custom';
  }

  function updateModeButtons() {
    const mode = computeMode();
    for (const button of dom.levelButtons) {
      const active = button.dataset.level === mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function expandForNode(id) {
    let node = nodes.get(id);
    while (node && node.id !== 'root') {
      if (node.children.length) state.expanded.add(node.id);
      node = node.parentId ? nodes.get(node.parentId) : null;
    }
  }

  function subtreeBounds(id) {
    const list = [];
    (function visit(nodeId) {
      const node = nodes.get(nodeId);
      list.push(node);
      for (const kid of visibleChildren(nodeId)) visit(kid);
    })(id);
    return unionBounds(list);
  }

  function getFocusInfo(selectedId) {
    if (!selectedId) return null;
    const selected = nodes.get(selectedId);
    if (!selected) return null;

    const keep = new Set();
    const path = new Set();
    let current = selected;
    while (current) {
      keep.add(current.id);
      path.add(current.id);
      current = current.parentId ? nodes.get(current.parentId) : null;
    }

    const stack = selected.children ? selected.children.slice() : [];
    while (stack.length) {
      const id = stack.pop();
      if (keep.has(id)) continue;
      keep.add(id);
      const descendant = nodes.get(id);
      if (descendant && descendant.children) stack.push(...descendant.children);
    }

    // When a single leaf group is selected, keep its sibling readable too.
    if (selected.type === 'leaf') {
      const parent = nodes.get(selected.parentId);
      if (parent) {
        for (const sibling of parent.children) keep.add(sibling);
      }
    }

    return { selectedId, keep, path };
  }

  // ---------------------------------------------------------------------------
  // 3. Canvas sizing, camera and backdrop
  // ---------------------------------------------------------------------------

  let cssW = 1;
  let cssH = 1;
  let pixelRatio = 1;
  let animFrame = null;
  let animToken = 0;
  let renderQueued = false;

  function resizeCanvas() {
    const rect = dom.canvas.getBoundingClientRect();
    const nextW = Math.max(1, Math.round(rect.width));
    const nextH = Math.max(1, Math.round(rect.height));
    const ratio = clamp(window.devicePixelRatio || 1, 1, 2.5);
    const pixelW = Math.max(1, Math.round(nextW * ratio));
    const pixelH = Math.max(1, Math.round(nextH * ratio));
    if (dom.canvas.width !== pixelW || dom.canvas.height !== pixelH) {
      dom.canvas.width = pixelW;
      dom.canvas.height = pixelH;
    }
    cssW = nextW;
    cssH = nextH;
    pixelRatio = ratio;
  }

  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      render();
    });
  }

  function screenToWorld(x, y) {
    return { x: (x - state.view.x) / state.view.k, y: (y - state.view.y) / state.view.k };
  }

  function worldToScreen(x, y) {
    return { x: x * state.view.k + state.view.x, y: y * state.view.k + state.view.y };
  }

  function getSafeRect() {
    const width = cssW || window.innerWidth;
    const height = cssH || window.innerHeight;
    const topbarRect = dom.topbar.getBoundingClientRect();
    const mobile = width <= 760;
    let left = mobile ? 12 : 28;
    let right = width - (mobile ? 12 : 28);
    let top = mobile ? Math.max(120, topbarRect.bottom + 12)
      : Math.max(86, topbarRect.bottom + 14);
    let bottom = height - (mobile ? 78 : 76);

    if (state.panelOpen) {
      if (width > 760) {
        right = Math.min(right, width - 18 - dom.detail.offsetWidth - 20);
      } else {
        const sheetHeight = dom.detail.offsetHeight || Math.min(height * 0.6, 520);
        bottom = Math.min(bottom, height - sheetHeight - 18);
      }
    }

    return {
      x: left,
      y: top,
      w: Math.max(220, right - left),
      h: Math.max(180, bottom - top)
    };
  }

  function cancelAnimation() {
    if (animFrame) cancelAnimationFrame(animFrame);
    animFrame = null;
    animToken += 1;
  }

  function animateTo(target, duration = 440) {
    cancelAnimation();
    if (reduceMotion) {
      state.view = { ...target };
      render();
      return;
    }
    const start = { ...state.view };
    const startedAt = performance.now();
    const token = animToken;
    const ease = t => 1 - Math.pow(1 - t, 3);

    function step(now) {
      if (token !== animToken) return;
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = ease(progress);
      state.view.x = start.x + (target.x - start.x) * eased;
      state.view.y = start.y + (target.y - start.y) * eased;
      state.view.k = Math.exp(
        Math.log(start.k) + (Math.log(target.k) - Math.log(start.k)) * eased
      );
      render();
      if (progress < 1) animFrame = requestAnimationFrame(step);
      else animFrame = null;
    }

    animFrame = requestAnimationFrame(step);
  }

  function setView(target, animate = false) {
    if (animate) animateTo(target, 440);
    else {
      cancelAnimation();
      state.view = { ...target };
      render();
    }
  }

  function fitAll(animate = false) {
    const bounds = unionBounds(visibleNodes);
    const rect = getSafeRect();
    const zoom = clamp(
      Math.min(rect.w / (bounds.w + 60), rect.h / (bounds.h + 60)),
      C.minZoom,
      1.2
    );
    const target = {
      k: zoom,
      x: rect.x + rect.w / 2 - (bounds.x + bounds.w / 2) * zoom,
      y: rect.y + rect.h / 2 - (bounds.y + bounds.h / 2) * zoom
    };
    setView(target, animate);
  }

  function focusSubtree(id, animate = true) {
    if (id === 'root') {
      fitAll(animate);
      return;
    }
    const bounds = subtreeBounds(id);
    const rect = getSafeRect();
    const zoom = clamp(
      Math.min(rect.w / (bounds.w + 90), rect.h / (bounds.h + 90)),
      C.minZoom,
      1.18
    );
    const target = {
      k: zoom,
      x: rect.x + rect.w / 2 - (bounds.x + bounds.w / 2) * zoom,
      y: rect.y + rect.h / 2 - (bounds.y + bounds.h / 2) * zoom
    };
    setView(target, animate);
  }

  function zoomAround(screenX, screenY, nextZoom, animate = false) {
    const zoom = clamp(nextZoom, C.minZoom, C.maxZoom);
    const before = screenToWorld(screenX, screenY);
    const target = {
      k: zoom,
      x: screenX - before.x * zoom,
      y: screenY - before.y * zoom
    };
    setView(target, animate);
  }

  function zoomBy(factor) {
    const rect = getSafeRect();
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    zoomAround(cx, cy, state.view.k * factor, true);
  }

  function resetToHundred() {
    const rect = getSafeRect();
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    const before = screenToWorld(cx, cy);
    setView({
      k: 1,
      x: cx - before.x,
      y: cy - before.y
    }, true);
  }

  function paintBackdrop(g, width, height, view) {
    g.save();
    const base = g.createLinearGradient(0, 0, width, height);
    base.addColorStop(0, '#f7f3ea');
    base.addColorStop(0.52, '#f4f0e7');
    base.addColorStop(1, '#ede8dd');
    g.fillStyle = base;
    g.fillRect(0, 0, width, height);

    function glow(cx, cy, radius, rgb, maxAlpha) {
      const rg = g.createRadialGradient(cx, cy, 0, cx, cy, radius);
      rg.addColorStop(0, `rgba(${rgb}, ${maxAlpha})`);
      rg.addColorStop(0.52, `rgba(${rgb}, ${maxAlpha * 0.52})`);
      rg.addColorStop(1, `rgba(${rgb}, 0)`);
      g.fillStyle = rg;
      g.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    }

    glow(width * 0.82, height * 0.14, Math.max(width, height) * 0.38, '220, 148, 103', 0.075);
    glow(width * 0.1, height * 0.88, Math.max(width, height) * 0.32, '45, 137, 118', 0.06);
    glow(view.x, view.y, Math.max(160, 520 * view.k), '68, 152, 121', 0.065);

    const vignette = g.createRadialGradient(
      width * 0.5, height * 0.46, Math.min(width, height) * 0.22,
      width * 0.5, height * 0.5, Math.max(width, height) * 0.82
    );
    vignette.addColorStop(0, 'rgba(231, 222, 203, 0)');
    vignette.addColorStop(1, 'rgba(231, 222, 203, 0.28)');
    g.fillStyle = vignette;
    g.fillRect(0, 0, width, height);

    let step = 30;
    while (step * view.k < 22 && step < 4096) step *= 2;
    let stepPx = step * view.k;
    let dotCount = (width / stepPx) * (height / stepPx);
    while (dotCount > 42000) {
      step *= 2;
      stepPx = step * view.k;
      dotCount = (width / stepPx) * (height / stepPx);
    }

    if (stepPx > 1) {
      const startX = ((view.x % stepPx) + stepPx) % stepPx;
      const startY = ((view.y % stepPx) + stepPx) % stepPx;
      const dotRadius = clamp(0.84 * Math.sqrt(view.k), 0.72, 1.25);
      g.fillStyle = 'rgba(40, 57, 46, 0.078)';
      g.beginPath();
      for (let x = startX; x < width + stepPx; x += stepPx) {
        for (let y = startY; y < height + stepPx; y += stepPx) {
          g.moveTo(x + dotRadius, y);
          g.arc(x, y, dotRadius, 0, TAU);
        }
      }
      g.fill();
    }

    g.restore();
  }

  function traceConnector(g, parent, child) {
    const sign = child.side === 'right' ? 1 : -1;
    const startX = parent.x + sign * parent.w / 2;
    const startY = parent.y;
    const endX = child.x - sign * child.w / 2;
    const endY = child.y;
    const bend = Math.max(24, Math.abs(endX - startX) * 0.52);
    g.beginPath();
    g.moveTo(startX, startY);
    g.bezierCurveTo(startX + sign * bend, startY, endX - sign * bend, endY, endX, endY);
  }

  function drawConnectors(g, ui) {
    const focus = ui.focus;
    const focusActive = !!focus && focus.selectedId !== 'root';
    const dim = [];
    const strong = [];

    for (const connection of connections) {
      if (focusActive) {
        const isKept = focus.keep.has(connection.child.id) && focus.keep.has(connection.parent.id);
        (isKept ? strong : dim).push(connection);
      } else {
        strong.push(connection);
      }
    }

    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';

    for (const { parent, child } of dim) {
      g.globalAlpha = 0.3;
      g.strokeStyle = mix(child.accent, '#f4f0e7', 0.62);
      g.lineWidth = 1.65;
      traceConnector(g, parent, child);
      g.stroke();
    }

    for (const { parent, child } of strong) {
      if (focusActive) {
        g.globalAlpha = 0.96;
        g.strokeStyle = child.accent;
        g.lineWidth = parent.type === 'root' ? 2.8 : 2.35;
        g.shadowColor = alpha(child.accent, 0.22);
        g.shadowBlur = 9;
        g.shadowOffsetY = 0;
      } else {
        g.globalAlpha = 1;
        g.strokeStyle = mix(child.accent, '#f4f0e7', parent.type === 'root' ? 0.48 : 0.59);
        g.lineWidth = parent.type === 'root' ? 2.55 : 1.9;
        g.shadowColor = 'transparent';
        g.shadowBlur = 0;
      }
      traceConnector(g, parent, child);
      g.stroke();
    }

    g.restore();
  }

  // ---------------------------------------------------------------------------
  // 4. Node cards
  // ---------------------------------------------------------------------------

  function drawOutlineRing(g, node, selected) {
    const pad = selected ? 5 : 3;
    const radius = nodeRadius(node) + pad;
    g.save();
    if (selected) {
      g.globalAlpha *= 1;
      g.strokeStyle = node.accent;
      g.lineWidth = 2;
      g.shadowColor = alpha(node.accent, 0.36);
      g.shadowBlur = 20;
      g.shadowOffsetY = 0;
    } else {
      g.strokeStyle = alpha(node.accent, 0.55);
      g.lineWidth = 1.2;
      g.shadowColor = 'transparent';
      g.shadowBlur = 0;
    }
    roundRectPath(g, node.x - node.w / 2 - pad, node.y - node.h / 2 - pad,
      node.w + pad * 2, node.h + pad * 2, radius);
    g.stroke();
    g.restore();
  }

  function drawRootCard(g, node) {
    const x = node.x - node.w / 2;
    const y = node.y - node.h / 2;
    const w = node.w;
    const h = node.h;

    g.save();
    g.shadowColor = 'rgba(13, 33, 26, 0.30)';
    g.shadowBlur = 34;
    g.shadowOffsetY = 18;
    roundRectPath(g, x, y, w, h, 27);
    const fill = g.createLinearGradient(x, y, x + w, y + h);
    fill.addColorStop(0, '#193f35');
    fill.addColorStop(0.55, '#132c25');
    fill.addColorStop(1, '#0c211b');
    g.fillStyle = fill;
    g.fill();
    g.restore();

    roundRectPath(g, x, y, w, h, 27);
    g.strokeStyle = 'rgba(147, 234, 212, 0.25)';
    g.lineWidth = 1.15;
    g.stroke();

    // A small colour ring hints at the eight chapters.
    const ringX = x + w - 66;
    const ringY = y + 59;
    g.save();
    g.strokeStyle = 'rgba(200, 243, 229, 0.22)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(ringX, ringY, 30, 0, TAU);
    g.stroke();
    model.chapters.forEach((chapter, index) => {
      const angle = -Math.PI / 2 + index * (TAU / model.chapters.length);
      g.beginPath();
      g.arc(ringX + Math.cos(angle) * 30, ringY + Math.sin(angle) * 30, 3.8, 0, TAU);
      g.fillStyle = mix(chapter.accent, '#ffffff', 0.22);
      g.fill();
    });
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    setFont(g, 500, 17, FONT_SERIF);
    g.fillStyle = 'rgba(251, 247, 232, 0.88)';
    g.fillText(String(model.chapters.length), ringX, ringY + 0.5);
    g.restore();

    g.save();
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    if ('letterSpacing' in g) g.letterSpacing = '1.2px';
    setFont(g, 650, 10.4);
    g.fillStyle = '#8fe7d2';
    g.fillText('RESEARCH ATLAS', x + 24, y + 23);
    if ('letterSpacing' in g) g.letterSpacing = '0px';

    setFont(g, 700, 48, FONT_SERIF);
    g.fillStyle = '#fff8e9';
    g.fillText('ADC', x + 21, y + 59);

    setFont(g, 700, 21.4);
    g.fillStyle = '#fff9ee';
    g.fillText(node.displayTitle, x + 24, y + 107);

    g.beginPath();
    g.arc(x + 28, y + h - 23.5, 2.7, 0, TAU);
    g.fillStyle = '#8fe7d2';
    g.fill();
    setFont(g, 500, 11.1);
    g.fillStyle = 'rgba(224, 240, 231, 0.72)';
    g.fillText(`${model.stats.chapters} 大章节 · ${model.stats.topics} 个主题`, x + 37, y + h - 23);
    g.restore();
  }

  function drawChapterCard(g, node) {
    const x = node.x - node.w / 2;
    const y = node.y - node.h / 2;
    const w = node.w;
    const h = node.h;

    g.save();
    g.shadowColor = alpha(node.accent, 0.25);
    g.shadowBlur = 22;
    g.shadowOffsetY = 10;
    roundRectPath(g, x, y, w, h, 22);
    g.fillStyle = node.accent;
    g.fill();
    g.restore();

    const fill = g.createLinearGradient(x, y, x + w, y + h);
    fill.addColorStop(0, mix(node.accent, '#ffffff', 0.14));
    fill.addColorStop(0.5, node.accent);
    fill.addColorStop(1, mix(node.accent, '#000000', 0.16));
    roundRectPath(g, x, y, w, h, 22);
    g.fillStyle = fill;
    g.fill();

    g.save();
    roundRectPath(g, x, y, w, h, 22);
    g.clip();
    g.fillStyle = 'rgba(255, 255, 255, 0.06)';
    g.beginPath();
    g.arc(x + w - 2, y + 7, 90, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(255, 255, 255, 0.075)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(x + w - 2, y + 7, 58, 0, TAU);
    g.stroke();
    g.restore();

    roundRectPath(g, x, y, w, h, 22);
    g.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    g.lineWidth = 1;
    g.stroke();

    g.save();
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    if ('letterSpacing' in g) g.letterSpacing = '0.7px';
    setFont(g, 650, 10.2);
    g.fillStyle = 'rgba(255, 250, 236, 0.76)';
    const overline = `CHAPTER ${node.order}${node.flag ? ' · ' + node.flag : ''}`;
    g.fillText(overline, x + C.chapterPadX, y + C.chapterPadTop + 7.5);
    if ('letterSpacing' in g) g.letterSpacing = '0px';

    setFont(g, 600, 10.2);
    const countText = `${node.children.length} 个主题`;
    const countWidth = measure(countText, 600, 10.2) + 16;
    const pillX = x + w - C.chapterPadX - countWidth;
    const pillY = y + C.chapterPadTop - 2;
    roundRectPath(g, pillX, pillY, countWidth, 20, 10);
    g.fillStyle = 'rgba(255, 255, 255, 0.15)';
    g.fill();
    g.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    g.lineWidth = 1;
    g.stroke();
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255, 252, 242, 0.9)';
    g.fillText(countText, pillX + countWidth / 2, y + C.chapterPadTop + 8.1);

    g.textAlign = 'left';
    setFont(g, 700, C.chapterTitleSize);
    g.fillStyle = '#fffaf0';
    let titleY = y + C.chapterPadTop + C.chapterMetaLine + C.chapterMetaGap
      + C.chapterTitleLine / 2;
    for (const line of node.titleLines) {
      g.fillText(line, x + C.chapterPadX, titleY);
      titleY += C.chapterTitleLine;
    }
    if (node.noteLines.length) {
      setFont(g, 500, C.chapterNoteSize);
      g.fillStyle = 'rgba(255, 251, 238, 0.82)';
      let noteY = titleY - C.chapterTitleLine / 2 + C.chapterNoteGap + C.chapterNoteLine / 2;
      for (const line of node.noteLines) {
        g.fillText(line, x + C.chapterPadX, noteY);
        noteY += C.chapterNoteLine;
      }
    }
    g.restore();
  }

  function drawTopicCard(g, node) {
    const x = node.x - node.w / 2;
    const y = node.y - node.h / 2;
    const w = node.w;
    const h = node.h;

    g.save();
    g.shadowColor = 'rgba(27, 41, 31, 0.085)';
    g.shadowBlur = 15;
    g.shadowOffsetY = 7;
    roundRectPath(g, x, y, w, h, 16);
    g.fillStyle = '#fffcf6';
    g.fill();
    g.restore();

    g.save();
    roundRectPath(g, x, y, w, h, 16);
    g.clip();
    g.fillStyle = node.accent;
    g.fillRect(x, y, 3.6, h);
    g.restore();

    roundRectPath(g, x, y, w, h, 16);
    g.strokeStyle = mix(node.accent, '#fffcf6', 0.71);
    g.lineWidth = 1.15;
    g.stroke();

    g.save();
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    setFont(g, 700, 10.2);
    g.fillStyle = node.accent;
    if ('letterSpacing' in g) g.letterSpacing = '0.6px';
    g.fillText(node.eyebrow, x + C.topicPadX, y + C.topicPadTop + 6.6);
    if ('letterSpacing' in g) g.letterSpacing = '0px';

    setFont(g, 700, C.topicTitleSize);
    g.fillStyle = '#22332b';
    let titleY = y + C.topicPadTop + C.topicEyebrowH + C.topicEyebrowGap
      + C.topicTitleLine / 2;
    for (const line of node.titleLines) {
      g.fillText(line, x + C.topicPadX, titleY);
      titleY += C.topicTitleLine;
    }

    setFont(g, 500, 11.25);
    g.fillStyle = '#7d897f';
    g.fillText(node.metaText, x + C.topicPadX, y + h - C.topicPadBottom - C.topicMetaH / 2 + 0.8);
    g.restore();
  }

  function drawLeafCard(g, node) {
    const x = node.x - node.w / 2;
    const y = node.y - node.h / 2;
    const w = node.w;
    const h = node.h;
    const tinted = node.kind === 'role' || node.kind === 'output';

    g.save();
    g.shadowColor = 'rgba(27, 40, 31, 0.065)';
    g.shadowBlur = 12;
    g.shadowOffsetY = 6;
    roundRectPath(g, x, y, w, h, 15);
    g.fillStyle = tinted ? mix(node.accent, '#fffcf5', 0.925) : '#fffcf6';
    g.fill();
    g.restore();

    roundRectPath(g, x, y, w, h, 15);
    g.strokeStyle = tinted ? alpha(node.accent, 0.24) : 'rgba(30, 45, 36, 0.1)';
    g.lineWidth = 1.05;
    g.stroke();

    g.save();
    g.textAlign = 'left';
    g.textBaseline = 'middle';

    const labelX = x + C.leafPadX;
    const labelY = y + C.leafPadTop;
    const labelTextWidth = measure(node.label, 700, 11.6);
    const pillW = labelTextWidth + 18;
    const pillH = 22;
    roundRectPath(g, labelX, labelY, pillW, pillH, 8);
    g.fillStyle = alpha(node.accent, 0.105);
    g.fill();
    setFont(g, 700, 11.6);
    g.fillStyle = node.accent;
    g.fillText(node.label, labelX + 9, labelY + pillH / 2 + 0.4);

    g.textAlign = 'right';
    setFont(g, 500, 10.8);
    g.fillStyle = '#7d8a80';
    g.fillText(node.countText, x + w - C.leafPadX, labelY + pillH / 2 + 0.4);
    g.textAlign = 'left';

    const bodyTop = y + C.leafPadTop + C.leafHeaderH + C.leafGap;
    for (const chip of node.chips) {
      const cx = x + C.leafPadX + chip.x;
      const cy = bodyTop + chip.y;
      roundRectPath(g, cx, cy, chip.w, chip.h, 7.5);
      g.fillStyle = tinted ? 'rgba(255, 255, 255, 0.8)' : 'rgba(44, 58, 49, 0.052)';
      g.fill();
      if (tinted) {
        roundRectPath(g, cx, cy, chip.w, chip.h, 7.5);
        g.strokeStyle = alpha(node.accent, 0.16);
        g.lineWidth = 1;
        g.stroke();
      }

      setFont(g, 500, C.leafChipFont);
      g.fillStyle = tinted ? '#23392f' : '#28362e';
      chip.lines.forEach((line, lineIndex) => {
        const textY = cy + C.leafChipPadY + C.leafChipLine * (lineIndex + 0.5) + 0.2;
        g.fillText(line, cx + C.leafChipPadX, textY);
      });
    }
    g.restore();
  }

  function drawNodeCards(g, ui) {
    const focus = ui.focus;
    const sorted = visibleNodes.slice().sort((a, b) => {
      const aPriority = a.id === ui.selectedId ? 1 : 0;
      const bPriority = b.id === ui.selectedId ? 1 : 0;
      return aPriority - bPriority;
    });

    for (const node of sorted) {
      const isDim = focus && !focus.keep.has(node.id);
      const isHovered = ui.hover && ui.hover.id === node.id;
      let a = 1;
      if (isDim) a = isHovered ? 0.84 : 0.36;
      g.save();
      g.globalAlpha = a;

      if (node.type === 'root') drawRootCard(g, node);
      else if (node.type === 'chapter') drawChapterCard(g, node);
      else if (node.type === 'topic') drawTopicCard(g, node);
      else drawLeafCard(g, node);

      if (isHovered && !isDim && node.id !== ui.selectedId) drawOutlineRing(g, node, false);
      if (node.id === ui.selectedId) drawOutlineRing(g, node, true);
      g.restore();
    }
  }

  function drawToggles(g, ui) {
    const focus = ui.focus;
    const R = 11.5;
    const OFFSET = 17;

    for (const node of visibleNodes) {
      if (!node.children.length || node.id === 'root') continue;
      const sign = node.side === 'right' ? 1 : -1;
      const cx = node.x + sign * (node.w / 2 + OFFSET);
      const cy = node.y;
      const expanded = state.expanded.has(node.id);
      const hovered = !!ui.hover && ui.hover.kind === 'toggle' && ui.hover.id === node.id;
      const dim = focus && !focus.keep.has(node.id);

      g.save();
      g.globalAlpha = dim ? (hovered ? 0.95 : 0.46) : 1;
      g.shadowColor = 'rgba(28, 43, 33, 0.14)';
      g.shadowBlur = 7;
      g.shadowOffsetY = 3;
      g.beginPath();
      g.arc(cx, cy, R, 0, TAU);
      g.fillStyle = expanded
        ? (hovered ? node.accent : '#fffcf6')
        : (hovered ? '#1b2f25' : node.accent);
      g.fill();
      g.shadowColor = 'transparent';
      g.shadowBlur = 0;
      g.strokeStyle = expanded && !hovered ? alpha(node.accent, 0.72) : 'rgba(255, 255, 255, 0.12)';
      g.lineWidth = 1.15;
      g.stroke();

      g.strokeStyle = expanded && !hovered ? node.accent : '#ffffff';
      g.lineWidth = 1.8;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx - 4.1, cy);
      g.lineTo(cx + 4.1, cy);
      if (!expanded) {
        g.moveTo(cx, cy - 4.1);
        g.lineTo(cx, cy + 4.1);
      }
      g.stroke();
      g.restore();
    }
  }

  function drawMiniMap() {
    if (state.panelOpen) return;
    const g = miniCtx;
    const MW = C.miniW;
    const MH = C.miniH;
    const scaleFactor = 2;
    g.setTransform(scaleFactor, 0, 0, scaleFactor, 0, 0);
    g.clearRect(0, 0, MW, MH);

    const bounds = unionBounds(visibleNodes);
    const pad = 14;
    const scale = Math.min((MW - pad * 2) / bounds.w, (MH - pad * 2) / bounds.h);
    const ox = (MW - bounds.w * scale) / 2 - bounds.x * scale;
    const oy = (MH - bounds.h * scale) / 2 - bounds.y * scale;

    g.save();
    roundRectPath(g, 0, 0, MW, MH, 6);
    g.clip();

    g.strokeStyle = 'rgba(74, 92, 81, 0.2)';
    g.lineWidth = 0.65;
    for (const { parent, child } of connections) {
      const sign = child.side === 'right' ? 1 : -1;
      const sx = ox + (parent.x + sign * parent.w / 2) * scale;
      const sy = oy + parent.y * scale;
      const ex = ox + (child.x - sign * child.w / 2) * scale;
      const ey = oy + child.y * scale;
      const bend = Math.max(4, Math.abs(ex - sx) * 0.5);
      g.beginPath();
      g.moveTo(sx, sy);
      g.bezierCurveTo(sx + sign * bend, sy, ex - sign * bend, ey, ex, ey);
      g.stroke();
    }

    for (const node of visibleNodes) {
      const bx = ox + (node.x - node.w / 2) * scale;
      const by = oy + (node.y - node.h / 2) * scale;
      const bw = Math.max(1.2, node.w * scale);
      const bh = Math.max(1.1, node.h * scale);
      if (node.type === 'root') {
        g.beginPath();
        g.arc(bx + bw / 2, by + bh / 2, Math.max(3.2, Math.min(bw, bh) * 0.48), 0, TAU);
        g.fillStyle = '#163c32';
        g.fill();
      } else if (node.type === 'chapter') {
        roundRectPath(g, bx, by, bw, bh, Math.min(2.3, Math.max(0.8, bw * 0.12)));
        g.fillStyle = node.accent;
        g.fill();
      } else if (node.type === 'topic') {
        roundRectPath(g, bx, by, bw, bh, Math.min(1.6, Math.max(0.6, bw * 0.1)));
        g.fillStyle = 'rgba(255, 251, 243, 0.9)';
        g.fill();
        g.strokeStyle = alpha(node.accent, 0.55);
        g.lineWidth = 0.7;
        g.stroke();
      } else {
        roundRectPath(g, bx, by, bw, bh, Math.min(1.3, Math.max(0.5, bw * 0.08)));
        g.fillStyle = alpha(node.accent, 0.24);
        g.fill();
      }
    }

    const topLeft = screenToWorld(0, 0);
    const bottomRight = screenToWorld(cssW, cssH);
    const vx = ox + topLeft.x * scale;
    const vy = oy + topLeft.y * scale;
    const vw = (bottomRight.x - topLeft.x) * scale;
    const vh = (bottomRight.y - topLeft.y) * scale;
    g.fillStyle = 'rgba(15, 110, 99, 0.075)';
    g.fillRect(vx, vy, vw, vh);
    g.strokeStyle = 'rgba(15, 110, 99, 0.85)';
    g.lineWidth = 1.25;
    g.strokeRect(vx, vy, vw, vh);
    g.restore();
  }

  function updateZoomUI() {
    dom.zoomPercent.textContent = `${Math.round(state.view.k * 100)}%`;
  }

  function render() {
    resizeCanvas();
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    paintBackdrop(ctx, cssW, cssH, state.view);
    const focus = getFocusInfo(state.selectedId);
    const ui = { selectedId: state.selectedId, hover: state.hover, focus };

    ctx.save();
    ctx.translate(state.view.x, state.view.y);
    ctx.scale(state.view.k, state.view.k);
    drawConnectors(ctx, ui);
    drawNodeCards(ctx, ui);
    drawToggles(ctx, ui);
    ctx.restore();

    drawMiniMap();
    updateZoomUI();
  }

  // ---------------------------------------------------------------------------
  // 5. Detail panel
  // ---------------------------------------------------------------------------

  function detailChips(items) {
    return items.map(item => `<span class="d-chip">${esc(item)}</span>`).join('');
  }

  function detailSection(label, items, accentStyle) {
    return `
      <section class="d-section${accentStyle ? ' d-section--role' : ''}">
        <div class="d-section-head">
          <span class="d-label">${esc(label)}</span>
          <span class="d-num">${items.length}</span>
        </div>
        <div class="d-chip-list">${detailChips(items)}</div>
      </section>`;
  }

  function rootDetailHTML() {
    const s = model.stats;
    return `
      <div class="d-kicker">全景导览 <span class="d-kicker-sep">·</span> FIELD MAP</div>
      <h2 class="d-title">${esc(RAW.title)}</h2>
      <p class="d-lede">${esc(RAW.subtitle)}</p>
      <div class="d-stat-grid">
        <div class="d-stat"><b>${s.chapters}</b><span>大章节</span></div>
        <div class="d-stat"><b>${s.topics}</b><span>个主题</span></div>
        <div class="d-stat"><b>${s.points}</b><span>条要点</span></div>
        <div class="d-stat"><b>${s.role}</b><span>项你的作用</span></div>
      </div>
      <div class="d-section">
        <div class="d-section-head"><span class="d-label">阅读路径</span></div>
        <p class="d-lede" style="margin-bottom:0">点击章节，展开主题；继续点击主题，逐层看到「要点」与「你的作用」。顶部可切换 章节 / 主题 / 全部 视图。</p>
      </div>
      <p class="d-tip">浅色底的卡片代表「你的作用」——统计、数据与 AI 能力的切入点。按 <strong>/</strong> 可以搜索全图。</p>`;
  }

  function chapterDetailHTML(node) {
    const topics = node.children.map(id => nodes.get(id));
    const pointCount = topics.reduce((sum, topic) => sum + topic.points.length, 0);
    const roleCount = topics.reduce((sum, topic) => sum + topic.role.length, 0);
    let lead = `本章共 <strong>${topics.length}</strong> 个主题`;
    if (pointCount || roleCount) {
      const bits = [];
      if (pointCount) {
        bits.push(node.pointsLabel === '要点'
          ? `<strong>${pointCount}</strong> 条要点`
          : `<strong>${pointCount}</strong> 项${esc(node.pointsLabel)}`);
      }
      if (roleCount) bits.push(`<strong>${roleCount}</strong> 项你的作用`);
      lead += `，包含 ${bits.join('与')}。`;
    } else {
      lead += '。';
    }

    const links = topics.map(topic => `
      <button class="topic-link" type="button" data-jump="${esc(topic.id)}">
        <span class="idx">${pad2(topic.index + 1)}</span>
        <span>${esc(topic.title)}</span>
        <span class="arrow" aria-hidden="true">↗</span>
      </button>`).join('');

    return `
      <div class="d-kicker">
        <span>第 ${esc(node.order)} 章</span>
        <span class="d-kicker-sep">·</span>
        <span>${topics.length} 个主题</span>
        ${node.flag ? `<span class="d-flag">${esc(node.flag)}</span>` : ''}
      </div>
      <h2 class="d-title">${esc(node.displayTitle)}</h2>
      <p class="d-lede">${node.note ? `<strong>${esc(node.note)}</strong><br>` : ''}${lead}</p>
      <section class="d-section">
        <div class="d-section-head">
          <span class="d-label">本章主题</span>
          <span class="d-num">${topics.length}</span>
        </div>
        <div class="topic-links">${links}</div>
      </section>
      <p class="d-tip">点击任一主题，在画布上展开它的「${esc(node.pointsLabel)}」与「你的作用」，并在这里查看完整条目。</p>`;
  }

  function topicDetailHTML(node) {
    const chapter = nodes.get(node.chapterId);
    let sections = '';
    if (node.points.length) {
      sections += detailSection(node.leafLabel, node.points, node.leafLabel !== '要点');
    }
    if (node.role.length) sections += detailSection('你的作用', node.role, true);
    return `
      <div class="d-kicker">
        <span>第 ${esc(chapter.order)} 章</span>
        <span class="d-kicker-sep">·</span>
        <span>主题 ${pad2(node.index + 1)}</span>
      </div>
      <h2 class="d-title">${esc(node.title)}</h2>
      <p class="d-lede">${esc(chapter.title)}</p>
      ${sections}
      <p class="d-tip">点击节点旁的 − 按钮可收起这个主题；点击画布空白处可返回全图。</p>`;
  }

  function leafDetailHTML(node) {
    const topic = nodes.get(node.topicId);
    const chapter = nodes.get(node.chapterId);
    const accentStyle = node.kind === 'role' || node.kind === 'output';
    return `
      <div class="d-kicker">
        <span>第 ${esc(chapter.order)} 章</span>
        <span class="d-kicker-sep">·</span>
        <span>主题 ${pad2(topic.index + 1)}</span>
        <span class="d-flag">${esc(node.label)}</span>
      </div>
      <h2 class="d-title">${esc(topic.title)}</h2>
      <p class="d-lede">${esc(chapter.title)}</p>
      ${detailSection(node.label, node.items, accentStyle)}
      <p class="d-tip">这是主题「${esc(topic.title)}」下的${esc(node.label)}分组。点击画布空白处返回全图。</p>`;
  }

  function setDetailAccent(accent) {
    dom.detail.style.setProperty('--accent', accent);
    dom.detail.style.setProperty('--accent-soft', alpha(accent, 0.095));
    dom.detail.style.setProperty('--accent-border', alpha(accent, 0.2));
  }

  function renderDetail(nodeId) {
    const node = nodes.get(nodeId);
    if (!node) return;
    setDetailAccent(node.accent || '#0F6E63');
    if (node.type === 'root') dom.detailScroll.innerHTML = rootDetailHTML();
    else if (node.type === 'chapter') dom.detailScroll.innerHTML = chapterDetailHTML(node);
    else if (node.type === 'topic') dom.detailScroll.innerHTML = topicDetailHTML(node);
    else dom.detailScroll.innerHTML = leafDetailHTML(node);
    dom.detailScroll.scrollTop = 0;
  }

  function openDetail(nodeId) {
    if (!nodes.has(nodeId)) return;
    state.panelOpen = true;
    dom.detail.classList.add('open');
    dom.detail.setAttribute('aria-hidden', 'false');
    document.body.classList.add('panel-open');
    renderDetail(nodeId);
  }

  function closeDetailOnly() {
    state.panelOpen = false;
    dom.detail.classList.remove('open');
    dom.detail.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('panel-open');
  }

  function clearSelection() {
    if (!state.selectedId && !state.panelOpen) return;
    state.selectedId = null;
    closeDetailOnly();
    render();
  }

  function activateNode(id, options = {}) {
    const node = nodes.get(id);
    if (!node) return;
    if (options.expand !== false) expandForNode(id);
    state.selectedId = id;
    relayout();
    openDetail(id);
    updateModeButtons();
    const focusId = node.type === 'leaf' ? node.parentId : id;
    if (focusId === 'root') fitAll(options.animate !== false);
    else focusSubtree(focusId, options.animate !== false);
  }

  function toggleNode(id) {
    const node = nodes.get(id);
    if (!node || id === 'root' || !node.children.length) return;
    if (state.expanded.has(id)) state.expanded.delete(id);
    else state.expanded.add(id);
    state.selectedId = id;
    relayout();
    openDetail(id);
    updateModeButtons();
    focusSubtree(id, true);
  }

  function setLevel(level) {
    hideSearchPanel();
    state.expanded.clear();
    if (level === 'topics' || level === 'all') {
      for (const chapter of model.chapters) state.expanded.add(chapter.id);
    }
    if (level === 'all') {
      for (const topic of model.topics) state.expanded.add(topic.id);
    }
    state.selectedId = null;
    state.hover = null;
    closeDetailOnly();
    relayout();
    updateModeButtons();
    fitAll(true);
  }

  // ---------------------------------------------------------------------------
  // 6. Search
  // ---------------------------------------------------------------------------

  const QUICK_TERMS = ['DAR', '内化', '样本量', 'RAG', '临床风险', '生物标志物'];
  let searchTotal = 0;

  function runSearch(query) {
    const normalized = normalizeText(query).trim();
    if (!normalized) return [];
    const tokens = normalized.split(/\s+/).filter(Boolean);
    const found = [];

    for (const record of model.searchIndex) {
      if (!tokens.every(token => record.hay.includes(token))) continue;
      let base = 3;
      if (record.hay === normalized) base = 0;
      else if (record.hay.startsWith(normalized)) base = 1;
      else if (record.hay.includes(normalized)) base = 2;
      found.push({ ...record, base, score: base * 10 + record.typeRank });
    }

    found.sort((a, b) => a.score - b.score || a.index - b.index);
    return found;
  }

  function renderSearchPanel() {
    const query = state.query.trim();
    if (!query) {
      state.searchResults = [];
      state.searchActive = -1;
      searchTotal = 0;
      dom.searchPanel.innerHTML = `
        <div class="search-heading"><span>快速搜索</span><span>${model.stats.points + model.stats.role} 个知识节点</span></div>
        <div class="quick-searches">
          ${QUICK_TERMS.map(term => `<button class="quick-search" type="button" data-quick="${esc(term)}">${esc(term)}</button>`).join('')}
        </div>
        <p class="search-note">搜索章节、主题、要点与「你的作用」，支持多个关键词，例如：DAR 分布。</p>`;
      return;
    }

    const all = runSearch(query);
    searchTotal = all.length;
    state.searchResults = all.slice(0, 18);
    state.searchActive = state.searchResults.length ? 0 : -1;

    if (!state.searchResults.length) {
      dom.searchPanel.innerHTML = `
        <div class="search-heading"><span>搜索结果</span><span>0 条</span></div>
        <div class="search-empty">
          <strong>没有找到「${esc(query)}」</strong>
          <span>可以试试「DAR」「样本量」「临床风险」，或者换一个更短的关键词。</span>
        </div>`;
      return;
    }

    const resultsHTML = state.searchResults.map((result, index) => `
      <button class="search-result${index === state.searchActive ? ' is-active' : ''}" type="button"
        role="option" aria-selected="${index === state.searchActive}" data-result-index="${index}">
        <span class="search-result-top" style="--result-accent:${result.accent}">
          <span class="search-result-kind">${esc(result.kindLabel)}</span>
        </span>
        <span class="search-result-title">${highlight(result.title, query)}</span>
        <span class="search-result-meta">${esc(result.context)}</span>
      </button>`).join('');

    dom.searchPanel.innerHTML = `
      <div class="search-heading"><span>搜索结果</span><span>${searchTotal} 条匹配</span></div>
      ${resultsHTML}
      <div class="search-foot">${searchTotal > state.searchResults.length
        ? `还有 ${searchTotal - state.searchResults.length} 条，输入更精确的关键词。`
        : '按 ↑ ↓ 选择 · Enter 跳转 · Esc 关闭'}</div>`;
  }

  function refreshSearchActive() {
    const buttons = Array.from(dom.searchPanel.querySelectorAll('.search-result'));
    buttons.forEach((button, index) => {
      const active = index === state.searchActive;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const activeButton = buttons[state.searchActive];
    if (activeButton && activeButton.scrollIntoView) {
      activeButton.scrollIntoView({ block: 'nearest' });
    }
  }

  function showSearchPanel() {
    state.searchOpen = true;
    dom.searchPanel.hidden = false;
    dom.searchInput.setAttribute('aria-expanded', 'true');
  }

  function hideSearchPanel() {
    state.searchOpen = false;
    dom.searchPanel.hidden = true;
    dom.searchInput.setAttribute('aria-expanded', 'false');
    state.searchActive = -1;
  }

  function updateSearchInputState() {
    dom.searchWrap.classList.toggle('has-query', state.query.length > 0);
  }

  function setSearchQuery(value, focusInput = false, activeFirst = true) {
    state.query = value;
    dom.searchInput.value = value;
    updateSearchInputState();
    showSearchPanel();
    renderSearchPanel();
    if (activeFirst && state.searchResults.length) {
      state.searchActive = 0;
      refreshSearchActive();
    }
    if (focusInput) dom.searchInput.focus({ preventScroll: true });
  }

  function chooseSearchResult(index) {
    const result = state.searchResults[index];
    if (!result) return;
    hideSearchPanel();
    dom.searchInput.blur();
    activateNode(result.nodeId, { animate: true });
    dom.canvas.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------------------
  // 7. Pointer, wheel, keyboard and panel interactions
  // ---------------------------------------------------------------------------

  const TOGGLE_OFFSET = 17;
  const pointers = new Map();
  let gesture = null;

  function localPointFromEvent(event) {
    const rect = dom.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function hitTestAt(screenX, screenY) {
    const world = screenToWorld(screenX, screenY);
    const zoom = state.view.k;

    if (zoom >= 0.24) {
      for (let i = visibleNodes.length - 1; i >= 0; i -= 1) {
        const node = visibleNodes[i];
        if (!node.children.length || node.id === 'root') continue;
        const sign = node.side === 'right' ? 1 : -1;
        const cx = node.x + sign * (node.w / 2 + TOGGLE_OFFSET);
        const cy = node.y;
        const radiusWorld = Math.max(13, 11 / zoom);
        const dx = world.x - cx;
        const dy = world.y - cy;
        if (dx * dx + dy * dy <= radiusWorld * radiusWorld) {
          return { kind: 'toggle', id: node.id };
        }
      }
    }

    for (let i = visibleNodes.length - 1; i >= 0; i -= 1) {
      const node = visibleNodes[i];
      if (Math.abs(world.x - node.x) <= node.w / 2 &&
          Math.abs(world.y - node.y) <= node.h / 2) {
        return { kind: 'node', id: node.id };
      }
    }
    return null;
  }

  function updateCursor() {
    if (gesture && (gesture.moved || gesture.type === 'pinch')) {
      dom.canvas.style.cursor = 'grabbing';
    } else {
      dom.canvas.style.cursor = state.hover ? 'pointer' : 'grab';
    }
  }

  function setHoverFromPoint(point) {
    if (gesture && gesture.type === 'press' && gesture.moved) return;
    if (gesture && gesture.type === 'pinch') return;
    const hit = hitTestAt(point.x, point.y);
    const next = hit ? { kind: hit.kind, id: hit.id } : null;
    const same = (!next && !state.hover) ||
      (next && state.hover && next.kind === state.hover.kind && next.id === state.hover.id);
    if (same) return;
    state.hover = next;
    updateCursor();
    requestRender();
  }

  function handlePointerHit(hit) {
    if (!hit) {
      clearSelection();
      return;
    }
    if (hit.kind === 'toggle') toggleNode(hit.id);
    else activateNode(hit.id);
  }

  function onCanvasPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    dom.canvas.focus({ preventScroll: true });
    const point = localPointFromEvent(event);
    try {
      dom.canvas.setPointerCapture(event.pointerId);
    } catch (_) {
      // Pointer capture is a convenience; the gesture still works without it.
    }
    pointers.set(event.pointerId, {
      clientX: event.clientX,
      clientY: event.clientY,
      x: point.x,
      y: point.y
    });
    cancelAnimation();
    state.hover = null;

    if (pointers.size === 1) {
      gesture = {
        type: 'press',
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        startView: { ...state.view },
        moved: false
      };
      dom.canvas.style.cursor = 'grab';
    } else if (pointers.size === 2) {
      const values = Array.from(pointers.values());
      const midX = (values[0].x + values[1].x) / 2;
      const midY = (values[0].y + values[1].y) / 2;
      const distance = Math.hypot(
        values[0].clientX - values[1].clientX,
        values[0].clientY - values[1].clientY
      );
      gesture = {
        type: 'pinch',
        pointerId: event.pointerId,
        startDist: Math.max(distance, 1),
        startZoom: state.view.k,
        midWorld: screenToWorld(midX, midY)
      };
      dom.canvas.style.cursor = 'grabbing';
    }
  }

  function onCanvasPointerMove(event) {
    const stored = pointers.get(event.pointerId);
    if (!stored) {
      if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
        const point = localPointFromEvent(event);
        setHoverFromPoint(point);
      }
      return;
    }

    const point = localPointFromEvent(event);
    pointers.set(event.pointerId, {
      clientX: event.clientX,
      clientY: event.clientY,
      x: point.x,
      y: point.y
    });

    if (gesture && gesture.type === 'press' && gesture.pointerId === event.pointerId) {
      const dx = event.clientX - gesture.startClientX;
      const dy = event.clientY - gesture.startClientY;
      if (!gesture.moved && Math.hypot(dx, dy) > 4) {
        gesture.moved = true;
        state.hover = null;
        dom.canvas.style.cursor = 'grabbing';
      }
      if (gesture.moved) {
        state.view.x = gesture.startView.x + dx;
        state.view.y = gesture.startView.y + dy;
        state.view.k = gesture.startView.k;
        requestRender();
      }
    } else if (gesture && gesture.type === 'pinch' && pointers.size >= 2) {
      const values = Array.from(pointers.values());
      const distance = Math.hypot(
        values[0].clientX - values[1].clientX,
        values[0].clientY - values[1].clientY
      );
      const midX = (values[0].x + values[1].x) / 2;
      const midY = (values[0].y + values[1].y) / 2;
      const zoom = clamp(
        gesture.startZoom * (distance / gesture.startDist),
        C.minZoom,
        C.maxZoom
      );
      state.view.k = zoom;
      state.view.x = midX - gesture.midWorld.x * zoom;
      state.view.y = midY - gesture.midWorld.y * zoom;
      requestRender();
    }
  }

  function onCanvasPointerUp(event, cancelled = false) {
    const stored = pointers.get(event.pointerId);
    if (!stored) return;
    pointers.delete(event.pointerId);
    try {
      if (dom.canvas.hasPointerCapture(event.pointerId)) {
        dom.canvas.releasePointerCapture(event.pointerId);
      }
    } catch (_) {
      // Ignore pointer capture release errors.
    }

    let handledClick = false;
    if (gesture && gesture.type === 'press' && gesture.pointerId === event.pointerId) {
      const wasMoved = gesture.moved;
      gesture = null;
      if (!cancelled && !wasMoved) {
        const hit = hitTestAt(stored.x, stored.y);
        state.hover = null;
        handledClick = true;
        handlePointerHit(hit);
        dom.canvas.style.cursor = 'grab';
        requestRender();
      }
    } else if (gesture && gesture.type === 'pinch') {
      gesture = null;
    }

    if (handledClick) return;
    if (pointers.size === 0) {
      if (!cancelled) {
        setHoverFromPoint(localPointFromEvent(event));
      } else {
        state.hover = null;
        updateCursor();
        requestRender();
      }
    }
  }

  function resetPointerState() {
    pointers.clear();
    gesture = null;
    state.hover = null;
    updateCursor();
    requestRender();
  }

  function onCanvasWheel(event) {
    event.preventDefault();
    const point = localPointFromEvent(event);
    const unit = event.deltaMode === 1 ? 16 : (event.deltaMode === 2 ? cssH : 1);
    const delta = clamp(event.deltaY * unit, -520, 520);
    const factor = Math.exp(-delta * 0.00155);
    cancelAnimation();
    zoomAround(point.x, point.y, state.view.k * factor, false);
  }

  function isTypingTarget(target) {
    if (!target || !target.tagName) return false;
    return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
  }

  function toggleExportMenu(force) {
    const willOpen = typeof force === 'boolean' ? force : dom.exportMenu.hidden;
    dom.exportMenu.hidden = !willOpen;
    dom.exportBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
  }

  function closeExportMenu() {
    toggleExportMenu(false);
  }

  function handleGlobalKeyDown(event) {
    if (event.defaultPrevented) return;
    if (isTypingTarget(event.target)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    if (event.key === '/') {
      event.preventDefault();
      showSearchPanel();
      renderSearchPanel();
      dom.searchInput.focus();
      dom.searchInput.select();
      return;
    }

    if (event.key === 'Escape') {
      if (state.searchOpen) {
        hideSearchPanel();
        return;
      }
      if (!dom.exportMenu.hidden) {
        closeExportMenu();
        return;
      }
      if (state.selectedId || state.panelOpen) {
        clearSelection();
      }
      return;
    }

    if (event.key === 'f' || event.key === 'F') {
      event.preventDefault();
      fitAll(true);
      return;
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomBy(1.25);
      return;
    }
    if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomBy(1 / 1.25);
      return;
    }
    if (event.key === '0') {
      event.preventDefault();
      resetToHundred();
    }
  }

  // ---------------------------------------------------------------------------
  // 8. Toast, export and download
  // ---------------------------------------------------------------------------

  let toastTimer = 0;

  function showToast(message, duration = 2600) {
    dom.toast.textContent = message;
    dom.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.remove('show'), duration);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function buildMarkdown() {
    const s = model.stats;
    const lines = [
      `# ${RAW.title}`,
      '',
      `> ${RAW.subtitle}`,
      '',
      `> ${s.chapters} 大章节 · ${s.topics} 个主题 · ${s.points} 条要点 · ${s.role} 项你的作用`,
      ''
    ];

    RAW.chapters.forEach((chapter, index) => {
      lines.push(`## ${CN_NUMERALS[index]}、${chapter.title}`, '');
      chapter.topics.forEach((topic, topicIndex) => {
        lines.push(`### ${topicIndex + 1}. ${topic.title}`, '');
        const label = chapter.pointsLabel || '要点';
        if (topic.points && topic.points.length) {
          lines.push(`**${label}**`, '');
          for (const item of topic.points) lines.push(`- ${item}`);
          lines.push('');
        }
        if (topic.role && topic.role.length) {
          lines.push('**你的作用**', '');
          for (const item of topic.role) lines.push(`- ${item}`);
          lines.push('');
        }
      });
    });

    return lines.join('\n').trim() + '\n';
  }

  function drawPosterChrome(g, width, height, header, footer) {
    g.save();
    g.textBaseline = 'middle';
    g.textAlign = 'left';

    if ('letterSpacing' in g) g.letterSpacing = '2px';
    setFont(g, 650, 15.2);
    g.fillStyle = '#5d7467';
    g.fillText('ADC RESEARCH ATLAS  /  INTERACTIVE MIND MAP', 96, 42);
    if ('letterSpacing' in g) g.letterSpacing = '0px';

    setFont(g, 700, 54);
    g.fillStyle = '#17291f';
    g.fillText(RAW.title, 95, 103);

    setFont(g, 500, 20.5);
    g.fillStyle = '#617168';
    g.fillText(RAW.subtitle, 96, 157);

    g.textAlign = 'right';
    setFont(g, 700, 22);
    g.fillStyle = '#263e31';
    g.fillText(`${model.stats.chapters} 大章节 · ${model.stats.topics} 个主题`, width - 96, 97);
    setFont(g, 500, 16.5);
    g.fillStyle = '#65766b';
    g.fillText(`${model.stats.points} 条要点 · ${model.stats.role} 项你的作用`, width - 96, 130);

    model.chapters.forEach((chapter, index) => {
      g.beginPath();
      g.arc(width - 96 - (model.chapters.length - 1 - index) * 18, 169, 4.7, 0, TAU);
      g.fillStyle = chapter.accent;
      g.fill();
    });

    g.strokeStyle = 'rgba(24, 41, 34, 0.15)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(96, header - 24);
    g.lineTo(width - 96, header - 24);
    g.stroke();

    const footerTop = height - footer;
    g.beginPath();
    g.moveTo(96, footerTop + 15);
    g.lineTo(width - 96, footerTop + 15);
    g.stroke();

    g.textAlign = 'left';
    setFont(g, 500, 15);
    g.fillStyle = '#66776c';
    g.fillText('ADC 抗体偶联药物研究 · 全景思维导图', 96, footerTop + 50);

    g.textAlign = 'right';
    g.fillText('用浏览器打开 index.html 可缩放 · 折叠 · 搜索', width - 96, footerTop + 50);
    g.restore();
  }

  function buildExportCanvas() {
    const leftMargin = 96;
    const headerHeight = 212;
    const mapPadTop = 56;
    const mapPadBottom = 56;
    const footerHeight = 90;
    const maxWidth = 3400;
    const maxHeight = 14000;
    const bounds = unionBounds(visibleNodes);

    let scale = clamp((maxWidth - leftMargin * 2) / bounds.w, 0.25, 1.55);
    let width = Math.ceil(clamp(bounds.w * scale + leftMargin * 2, 1900, maxWidth));
    let height = Math.ceil(headerHeight + mapPadTop + bounds.h * scale + mapPadBottom + footerHeight);

    if (height > maxHeight) {
      const available = maxHeight - headerHeight - mapPadTop - mapPadBottom - footerHeight;
      scale = Math.max(0.05, available / bounds.h);
      width = Math.ceil(clamp(bounds.w * scale + leftMargin * 2, 1900, maxWidth));
      height = maxHeight;
    }

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = width;
    exportCanvas.height = height;
    const g = exportCanvas.getContext('2d');
    const view = {
      k: scale,
      x: width / 2 - (bounds.x + bounds.w / 2) * scale,
      y: headerHeight + mapPadTop + (bounds.h * scale) / 2 - (bounds.y + bounds.h / 2) * scale
    };

    paintBackdrop(g, width, height, view);
    g.save();
    g.translate(view.x, view.y);
    g.scale(view.k, view.k);
    drawConnectors(g, { selectedId: null, hover: null, focus: null });
    drawNodeCards(g, { selectedId: null, hover: null, focus: null });
    g.restore();
    drawPosterChrome(g, width, height, headerHeight, footerHeight);
    return exportCanvas;
  }

  let exportBusy = false;

  async function handleExport(kind) {
    if (exportBusy) return;

    if (kind === 'md') {
      const blob = new Blob([buildMarkdown()], { type: 'text/markdown;charset=utf-8' });
      downloadBlob(blob, 'ADC抗体偶联药物研究_大纲.md');
      showToast('已导出 Markdown 大纲');
      return;
    }

    if (kind === 'json') {
      const blob = new Blob([JSON.stringify(RAW, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
      downloadBlob(blob, 'ADC抗体偶联药物研究_数据.json');
      showToast('已导出 JSON 数据');
      return;
    }

    if (kind !== 'png') return;

    exportBusy = true;
    try {
      showToast('正在生成高清 PNG…', 8000);
      await new Promise(resolve => setTimeout(resolve, 60));
      const exportCanvas = buildExportCanvas();
      const blob = await new Promise((resolve, reject) => {
        exportCanvas.toBlob(result => {
          if (result) resolve(result);
          else reject(new Error('Canvas toBlob returned null'));
        }, 'image/png');
      });
      downloadBlob(blob, 'ADC抗体偶联药物研究_全景思维导图.png');
      showToast(`已导出 PNG · ${exportCanvas.width} × ${exportCanvas.height}`, 3200);
    } catch (error) {
      console.error(error);
      showToast('PNG 导出失败，请换用 Chrome 或 Edge 再试', 4200);
    } finally {
      exportBusy = false;
    }
  }

  // ---------------------------------------------------------------------------
  // 9. Event wiring and boot
  // ---------------------------------------------------------------------------

  let resizeTimer = 0;

  function onWindowResize() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeCanvas();
      if (state.selectedId) {
        if (state.selectedId === 'root') fitAll(false);
        else focusSubtree(state.selectedId, false);
      } else {
        fitAll(false);
      }
      if (state.searchOpen) renderSearchPanel();
    }, 120);
  }

  function onDocumentPointerDown(event) {
    if (state.searchOpen && !dom.searchWrap.contains(event.target)) {
      hideSearchPanel();
    }
    if (!dom.exportMenu.hidden && !dom.exportWrap.contains(event.target)) {
      closeExportMenu();
    }
  }

  function onSearchInputChanged() {
    state.query = dom.searchInput.value;
    updateSearchInputState();
    showSearchPanel();
    renderSearchPanel();
    refreshSearchActive();
  }

  function onSearchInputKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!state.searchResults.length) return;
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      state.searchActive = (state.searchActive + delta + state.searchResults.length)
        % state.searchResults.length;
      refreshSearchActive();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (state.searchActive >= 0) chooseSearchResult(state.searchActive);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      hideSearchPanel();
      dom.searchInput.blur();
    }
  }

  function onMinimapPointerDown(event) {
    event.preventDefault();
    const rect = dom.minimapCanvas.getBoundingClientRect();
    const mx = (event.clientX - rect.left) * (C.miniW / rect.width);
    const my = (event.clientY - rect.top) * (C.miniH / rect.height);
    const bounds = unionBounds(visibleNodes);
    const pad = 14;
    const mScale = Math.min((C.miniW - pad * 2) / bounds.w, (C.miniH - pad * 2) / bounds.h);
    const ox = (C.miniW - bounds.w * mScale) / 2 - bounds.x * mScale;
    const oy = (C.miniH - bounds.h * mScale) / 2 - bounds.y * mScale;
    const worldX = (mx - ox) / mScale;
    const worldY = (my - oy) / mScale;
    const safe = getSafeRect();
    state.hover = null;
    animateTo({
      k: state.view.k,
      x: safe.x + safe.w / 2 - worldX * state.view.k,
      y: safe.y + safe.h / 2 - worldY * state.view.k
    }, 260);
  }

  function bindEvents() {
    window.addEventListener('resize', onWindowResize, { passive: true });
    window.addEventListener('blur', resetPointerState);
    document.addEventListener('pointerdown', onDocumentPointerDown, true);
    document.addEventListener('keydown', handleGlobalKeyDown);

    dom.canvas.addEventListener('pointerdown', onCanvasPointerDown);
    dom.canvas.addEventListener('pointermove', onCanvasPointerMove);
    dom.canvas.addEventListener('pointerup', event => onCanvasPointerUp(event, false));
    dom.canvas.addEventListener('pointercancel', event => onCanvasPointerUp(event, true));
    dom.canvas.addEventListener('pointerleave', () => {
      if (pointers.size === 0) {
        state.hover = null;
        updateCursor();
        requestRender();
      }
    });
    dom.canvas.addEventListener('wheel', onCanvasWheel, { passive: false });

    dom.brand.addEventListener('click', () => {
      clearSelection();
      fitAll(true);
    });

    for (const button of dom.levelButtons) {
      button.addEventListener('click', () => {
        const level = button.dataset.level;
        setLevel(level);
        if (level === 'all') {
          showToast('已展开全部内容，可用滚轮放大，或按 / 搜索定位', 3000);
        }
      });
    }

    dom.zoomIn.addEventListener('click', () => zoomBy(1.25));
    dom.zoomOut.addEventListener('click', () => zoomBy(1 / 1.25));
    dom.fitBtn.addEventListener('click', () => fitAll(true));
    dom.zoomPercent.addEventListener('click', resetToHundred);

    dom.exportBtn.addEventListener('click', () => {
      const willOpen = dom.exportMenu.hidden;
      toggleExportMenu(willOpen);
      if (willOpen) hideSearchPanel();
    });
    dom.exportMenu.addEventListener('click', event => {
      const item = event.target.closest('[data-export]');
      if (!item) return;
      closeExportMenu();
      handleExport(item.dataset.export);
    });
    dom.detailClose.addEventListener('click', clearSelection);
    dom.detailScroll.addEventListener('click', event => {
      const jump = event.target.closest('[data-jump]');
      if (jump) activateNode(jump.dataset.jump, { animate: true });
    });

    dom.searchInput.addEventListener('focus', () => {
      showSearchPanel();
      renderSearchPanel();
      refreshSearchActive();
    });
    dom.searchInput.addEventListener('input', onSearchInputChanged);
    dom.searchInput.addEventListener('keydown', onSearchInputKeyDown);
    dom.searchClear.addEventListener('click', () => {
      setSearchQuery('', true, false);
      dom.searchInput.focus({ preventScroll: true });
    });
    dom.searchPanel.addEventListener('click', event => {
      const quick = event.target.closest('[data-quick]');
      if (quick) {
        setSearchQuery(quick.dataset.quick, true, true);
        return;
      }
      const result = event.target.closest('[data-result-index]');
      if (result) chooseSearchResult(Number(result.dataset.resultIndex));
    });

    dom.minimapCanvas.addEventListener('pointerdown', onMinimapPointerDown);
  }

  function init() {
    relayout();
    resizeCanvas();
    fitAll(false);
    updateModeButtons();
    render();
    bindEvents();

    window.ADC_ATLAS = {
      version: '1.0',
      getState() {
        return {
          view: { ...state.view },
          selectedId: state.selectedId,
          panelOpen: state.panelOpen,
          mode: computeMode(),
          expanded: Array.from(state.expanded),
          visibleCount: visibleNodes.length,
          visibleIds: visibleNodes.map(node => node.id),
          stats: { ...model.stats },
          query: state.query
        };
      },
      getNodeRects() {
        return visibleNodes.map(node => ({
          id: node.id,
          type: node.type,
          x: node.x,
          y: node.y,
          w: node.w,
          h: node.h,
          screenX: node.x * state.view.k + state.view.x,
          screenY: node.y * state.view.k + state.view.y,
          screenW: node.w * state.view.k,
          screenH: node.h * state.view.k
        }));
      },
      setLevel,
      activateNode,
      toggleNode,
      fitAll,
      clearSelection,
      buildMarkdown,
      buildExportCanvas,
      exportPNG: () => handleExport('png'),
      exportMarkdown: () => handleExport('md'),
      exportJSON: () => handleExport('json')
    };
  }

  init();
})();
