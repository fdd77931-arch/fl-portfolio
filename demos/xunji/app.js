import { signals, urgentText } from './signals.js';
import { assessRisk } from './screening.js';

const $ = (id) => document.getElementById(id);
const form = $('ask');
const question = $('question');
const conversation = $('conversation');
const modelState = $('model-state');
const connectionNote = $('connection-note');
const send = $('send');
const api = new URL(document.documentElement.dataset.apiBase || location.origin);
let activeRequest;
const turns = [];
function contextualQuestion(text) {
  const history = turns.map(turn => '问：' + turn.question + (turn.answer ? '\n答：' + turn.answer : '')).join('\n');
  const prefix = '近期问答（仅作背景）：\n';
  const current = '\n请回答当前问题：' + text;
  const space = 1200 - prefix.length - current.length;
  return history && space >= 40 ? prefix + history.slice(-space) + current : text;
}
let statusProbe;

function setConnection(ready) {
  modelState.textContent = ready ? 'DeepSeek 可用' : '实时问答未连接';
  connectionNote.hidden = ready;
  return ready;
}

function checkConnection() {
  if (!statusProbe) {
    statusProbe = fetch(new URL('/api/status', api), { signal: AbortSignal.timeout(5000) })
      .then(async response => setConnection(response.ok && (await response.json()).configured === true))
      .catch(() => setConnection(false))
      .finally(() => { statusProbe = undefined; });
  }
  return statusProbe;
}

for (const signal of signals) {
  const item = document.createElement('li');
  item.textContent = signal;
  $('signals').append(item);
}

function message(text, kind) {
  const element = document.createElement('div');
  element.className = 'message ' + kind;
  element.textContent = text;
  conversation.append(element);
  conversation.scrollTop = conversation.scrollHeight;
  return element;
}

function appendText(parent, tag, text) {
  const child = document.createElement(tag);
  child.textContent = text;
  parent.append(child);
  return child;
}

function appendSource(parent, source, answered = '') {
  const item = document.createElement('article');
  const types = {guideline: '临床指南', 'guide-index': '指南目录', 'health-topic': '健康科普'};
  if (types[source.type]) appendText(item, 'small', types[source.type]);
  const context = answered ? source.fact.replace(answered, '').trim() : source.fact;
  if (context) appendText(item, 'p', context);
  const link = appendText(item, 'a', source.publisher + ' · ' + source.title + ' ↗');
  link.href = source.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  appendText(item, 'small', [source.version, source.credit || source.attribution, source.license, source.copyright].filter(Boolean).join(' · '));
  if (source.licenseUrl) {
    const license = appendText(item, 'a', '资料许可');
    license.href = source.licenseUrl;
    license.rel = 'noopener noreferrer';
    license.target = '_blank';
  }
  parent.append(item);
}

let library = [];
let libraryRequest;
function loadLibrary() {
  if (!libraryRequest) libraryRequest = fetch('./knowledge.json').then(response => {
    if (!response.ok) throw new Error('unavailable');
    return response.json();
  }).catch(error => { libraryRequest = undefined; throw error; });
  return libraryRequest;
}

async function showRelated(pending, text, reason, controller) {
  pending.textContent = reason;
  try {
    const records = await loadLibrary();
    if (controller.signal.aborted) return;
    const query = text.toLowerCase();
    const score = record => Math.max(0, ...record.terms.map(term =>
      term.length >= 2 && query.includes(term.toLowerCase()) ? term.length : 0));
    const hits = records.map(record => ({record, weight: score(record)}))
      .filter(hit => hit.weight).sort((a, b) => b.weight - a.weight).slice(0, 2);
    if (hits.length) {
      appendText(pending, 'h3', '知识库相关资料');
      for (const {record} of hits) appendSource(pending, record);
    } else appendText(pending, 'p', '知识库未找到直接匹配的资料，可稍后重试。');
  } catch { appendText(pending, 'p', '知识库暂时无法加载。'); }
}
let visibleCount = 12;
function renderLibrary() {
  const query = $('library-query').value.trim().toLowerCase();
  const type = $('library-type').value;
  const matches = library.filter(record => (!type || type === record.type) &&
    (!query || [record.title, record.publisher, ...record.terms].join(' ').toLowerCase().includes(query)));
  const shown = matches.slice(0, visibleCount);
  $('library-count').textContent = '匹配 ' + matches.length + ' 条 · 已显示 ' + shown.length + ' 条';
  const fragment = document.createDocumentFragment();
  for (const record of shown) appendSource(fragment, record);
  $('catalog').replaceChildren(fragment);
  $('more-records').hidden = shown.length >= matches.length;
}
for (const id of ['library-query', 'library-type']) {
  $(id).addEventListener('input', () => { visibleCount = 12; renderLibrary(); });
}
$('more-records').addEventListener('click', () => { visibleCount += 12; renderLibrary(); });

$('library').addEventListener('toggle', async () => {
  if (!$('library').open || $('catalog').dataset.loaded) return;
  const catalog = $('catalog');
  catalog.textContent = '正在读取来源…';
  try {
    library = await loadLibrary();
    renderLibrary();
    catalog.dataset.loaded = 'true';
  } catch {
    catalog.textContent = '暂时无法读取资料。收起后再次展开可重试。';
  }
});

function screenResult(mode) {
  const result = $('screen-result');
  result.replaceChildren();
  const text = document.createElement('div');
  text.textContent = mode === 'emergency'
    ? '出现任一危险信号时，请立即联系急救。'
    : mode === 'caution'
      ? '你提到了需要留意的健康信号。如果本人或身边人正在出现这些情况，请立即联系当地急救；如果只是在了解健康知识，可以继续查看回答。'
      : '请尽快联系医疗专业人员判断。若症状严重、突然出现或迅速加重，请立即拨打当地急救号码。';
  const link = document.createElement('a');
  link.href = 'tel:120';
  link.textContent = '中国大陆拨打 120 ↗';
  result.append(text, link);
  result.hidden = false;
  result.focus();
}

for (const button of document.querySelectorAll('[data-choice]')) {
  button.addEventListener('click', () => {
    activeRequest?.abort();
    if (button.dataset.choice === 'emergency') question.value = '';
    screenResult(button.dataset.choice);
  });
}

$('examples').addEventListener('click', (event) => {
  const example = event.target.closest('[data-example]');
  if (!example) return;
  question.value = example.dataset.example;
  question.focus();
});

$('clear').addEventListener('click', () => {
  activeRequest?.abort();
  activeRequest = undefined;
  send.disabled = false;
  turns.length = 0;
  conversation.replaceChildren();
  question.value = '';
  $('screen-result').hidden = true;
  question.focus();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (activeRequest) return;
  const text = question.value.trim();
  if (!text) return;
  const risk = assessRisk(text);
  $('screen-result').hidden = true;
  if (risk.level === 'emergency') {
    screenResult('emergency');
    return;
  }
  if (risk.level === 'caution') screenResult('caution');

  const controller = new AbortController();
  activeRequest = controller;
  send.disabled = true;
  message(text, 'user');
  const pending = message('正在处理…', 'assistant');
  try {
    const response = await fetch(new URL('/api/ask', api), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: contextualQuestion(text) }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(52000)]),
    });
    const result = await response.json();
    if (controller.signal.aborted) return;
    if (result.kind === 'emergency') {
      pending.remove();
      screenResult('emergency');
    } else if (result.kind === 'answer') {
      if (result.sources?.length) {
        pending.replaceChildren();
        appendText(pending, 'strong', result.answer);
        appendText(pending, 'h3', '依据与出处');
        for (const source of result.sources) appendSource(pending, source, result.answer);
        if (result.supplement) {
          appendText(pending, 'h3', 'DeepSeek 补充 · 一般就医与康复信息');
          appendText(pending, 'p', result.supplement);
        }
        appendText(pending, 'h3', '下一步建议');
        appendText(pending, 'p', result.suggestion);
      } else if (result.mode === 'model') {
        pending.replaceChildren();
        appendText(pending, 'strong', result.answer);
        appendText(pending, 'h3', 'DeepSeek 补充 · 未匹配到充分的知识库依据');
        appendText(pending, 'p', result.suggestion);
      } else {
        pending.textContent = result.answer;
      }
      setConnection(true);
      const summary = [result.answer, result.supplement].filter(Boolean).join(' ').slice(0, 350);
      turns.push({question: text.slice(0, 220), answer: urgentText.test(summary) ? '' : summary});
      if (turns.length > 3) turns.shift();
      if (question.value.trim() === text) question.value = '';
      pending.scrollIntoView({block: 'nearest'});
    } else {
      pending.classList.add('error');
      await showRelated(pending, text, result.message || '实时回答暂不可用。', controller);
    }
  } catch (error) {
    if (error.name === 'AbortError') pending.remove();
    else {
      setConnection(false);
      pending.classList.add('error');
      await showRelated(pending, text, '实时回答连接中断，可重新发送。', controller);
    }
  } finally {
    if (activeRequest === controller) {
      activeRequest = undefined;
      send.disabled = false;
    }
  }
});

checkConnection();
