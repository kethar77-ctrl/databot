const $ = (id) => document.getElementById(id);
const all = (sel) => document.querySelectorAll(sel);

const STORAGE_KEY = 'databot_v2_threads';
const LEGACY_KEY = 'databot';
const PREVIEW_PREF_KEY = 'databot_preview_mode';
const THEME_KEY = 'databot_minimal_theme';
const NAME_KEY = 'databot_display_name';
const PROVIDER_KEY = 'databot_provider';
const MODEL_KEY = 'databot_model';

const PROVIDER_MODELS = {
  gemini: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  openai: ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
  anthropic: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'],
};

const LANGUAGES = [
  ['en-IN', 'English'],
  ['ta-IN', 'Tamil'],
  ['hi-IN', 'Hindi'],
  ['es-ES', 'Spanish'],
  ['fr-FR', 'French'],
  ['de-DE', 'German'],
  ['ar-SA', 'Arabic'],
  ['zh-CN', 'Chinese'],
  ['ja-JP', 'Japanese'],
  ['ko-KR', 'Korean'],
  ['pt-BR', 'Portuguese'],
  ['ru-RU', 'Russian'],
];

const PERSONAS = {
  strategist: {
    name: 'General Strategist',
    prompt: 'You are DATA BOT, an insightful, accurate AI assistant like Gemini, ChatGPT, and Claude. Structure complex answers clearly, use tables or code blocks when helpful, and state clearly if anything is uncertain.',
  },
  architect: {
    name: 'Senior Code Architect',
    prompt: 'You are DATA BOT in Senior Architect mode. Write clean, modular, secure, production-ready code with concise explanations and runnable HTML/JS/Python examples.',
  },
  analyst: {
    name: 'Data & Math Analyst',
    prompt: 'You are DATA BOT in Data Analyst mode. Focus on exact numbers, trends, anomalies, Markdown tables, and actionable insights.',
  },
  creative: {
    name: 'Creative Director',
    prompt: 'You are DATA BOT in Creative Director mode. Write with clarity, vivid imagery, strong structure, and memorable phrasing.',
  },
  concise: {
    name: 'Concise Executive',
    prompt: 'You are DATA BOT in Executive Brief mode. Answer in crisp bullet points and short paragraphs with zero fluff.',
  },
};

const SLASH_COMMANDS = [
  { cmd: '/analyze', desc: 'Analyze loaded CSV/JSON dataset or numbers', insert: '/analyze ' },
  { cmd: '/chart', desc: 'Build an interactive HTML chart artifact', insert: '/chart ' },
  { cmd: '/table', desc: 'Format answer as a Markdown table', insert: '/table ' },
  { cmd: '/json', desc: 'Convert input into structured JSON', insert: '/json ' },
  { cmd: '/summarize', desc: 'Condense text, file, or fetched webpage', insert: '/summarize ' },
  { cmd: '/explain', desc: 'Break down code or concepts step by step', insert: '/explain ' },
  { cmd: '/fix', desc: 'Find bugs and provide a corrected version', insert: '/fix ' },
];

const MODE_LABELS = {
  chat: 'Assistant',
  image: 'Images',
  code: 'Coding',
  data: 'Data Lab',
  voice: 'Voice',
  translate: 'Translate',
};

const HERO_SUGGESTIONS = {
  chat: [
    'Build a sleek interactive calculator in HTML',
    'Calculate (18500 * 1.18) - 4250 + sqrt(14400)',
    '/chart Revenue: Jan 12000, Feb 15400, Mar 19200, Apr 23500',
    'Compare Gemini, ChatGPT, and Claude in a table',
  ],
  code: [
    'Build an interactive Kanban task board in HTML',
    'Write a Python fibonacci & memoization function',
    'Build a Pomodoro focus timer in HTML',
  ],
  data: [
    '/analyze Summarize metrics and averages',
    '/chart Visualize dataset values',
  ],
  image: [
    'Rainy neon Tokyo street, cinematic reflections',
    'Minimalist terracotta geometric logo mark',
  ],
  voice: [
    'Give me a sharp 2-sentence briefing',
    'Quiz me on 3 science facts',
  ],
  translate: [
    'Hello, welcome to DATA BOT!',
    'Thank you for your help today.',
  ],
};

const SAMPLE_CSV = `Region,Quarter,Revenue,Units,Satisfaction
North America,Q1,48200,310,4.6
Europe,Q1,39500,265,4.4
Asia Pacific,Q1,52800,410,4.8
North America,Q2,54100,355,4.7
Europe,Q2,43200,290,4.5
Asia Pacific,Q2,61900,475,4.9`;

let chats = [];
try {
  chats = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_KEY) || '[]');
} catch {
  chats = [];
}

let cur = null;
let mode = 'chat';
let ctl = null;
let rec = null;
let pendingFile = null;
let pendingImage = null;
let loadedDataset = null;
let loadedUrl = null;
let isTemporaryChat = false;
let deepThink = false;
let slashIndex = 0;
let currentArtifact = null;

let engineStatus = {
  ollama: { online: false, models: [] },
  comfy: { online: false, checkpoints: [] },
  envKeys: { gemini: false, openai: false, anthropic: false },
};

const smartEngineEnabled = () => {
  const v = localStorage.getItem(PREVIEW_PREF_KEY);
  return v === null ? true : v === '1';
};

function toast(msg) {
  const item = el('div', msg, 'toast');
  $('toasts').append(item);
  setTimeout(() => item.remove(), 3200);
}

function el(tag, text = '', cls = '') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

function makeBtn(text, fn, cls = '') {
  const b = el('button', text, cls);
  b.type = 'button';
  b.onclick = fn;
  return b;
}

function downloadFile(name, content, isUrl = false) {
  const a = document.createElement('a');
  a.href = isUrl ? content : URL.createObjectURL(new Blob([content]));
  a.download = name;
  a.click();
}

function save() {
  if (isTemporaryChat) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chats));
  } catch {
    toast('Browser storage full. Delete old notebooks.');
  }
}

function getGreeting() {
  const h = new Date().getHours();
  const part = h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening';
  const name = ($('displayNameInput').value || '').trim();
  return name ? `${part}, ${name}` : `Good ${part.toLowerCase()}`;
}

function getKeyFor(provider) {
  const map = {
    gemini: $('geminiKeyInput')?.value?.trim() || localStorage.getItem('databot_key_gemini') || '',
    openai: $('openaiKeyInput')?.value?.trim() || localStorage.getItem('databot_key_openai') || '',
    anthropic: $('anthropicKeyInput')?.value?.trim() || localStorage.getItem('databot_key_anthropic') || '',
  };
  return map[provider] || '';
}

function resolveActiveBrain() {
  const selected = $('providerSelect').value || 'auto';
  if (selected === 'gemini') return { provider: 'gemini', model: $('model').value || 'gemini-2.5-flash', label: `Gemini · ${$('model').value || '2.5 Flash'}`, ready: Boolean(getKeyFor('gemini') || engineStatus.envKeys.gemini) };
  if (selected === 'openai') return { provider: 'openai', model: $('model').value || 'gpt-4o', label: `ChatGPT · ${$('model').value || 'gpt-4o'}`, ready: Boolean(getKeyFor('openai') || engineStatus.envKeys.openai) };
  if (selected === 'anthropic') return { provider: 'anthropic', model: $('model').value || 'claude-sonnet-4-20250514', label: `Claude · ${($('model').value || 'Sonnet').replace('claude-', '').slice(0, 16)}`, ready: Boolean(getKeyFor('anthropic') || engineStatus.envKeys.anthropic) };
  if (selected === 'ollama') return { provider: 'ollama', model: $('model').value || 'qwen2.5:7b', label: `Ollama · ${$('model').value || 'Local'}`, ready: engineStatus.ollama.online && engineStatus.ollama.models.length > 0 };

  // Auto mode
  if (engineStatus.ollama.online && engineStatus.ollama.models.length) {
    const m = $('model').value || engineStatus.ollama.models[0];
    return { provider: 'ollama', model: m, label: `Ollama · ${m}`, ready: true };
  }
  return { provider: 'smart', model: 'Smart Engine', label: 'Smart Engine', ready: true };
}

function populateModelsForProvider() {
  const p = $('providerSelect').value;
  let opts = [];
  if (p === 'gemini' || p === 'openai' || p === 'anthropic') {
    opts = PROVIDER_MODELS[p];
  } else if (engineStatus.ollama.online && engineStatus.ollama.models.length) {
    opts = engineStatus.ollama.models;
  } else {
    opts = ['Smart Engine (Built-in)'];
  }
  const prev = localStorage.getItem(MODEL_KEY);
  $('model').replaceChildren(...opts.map((n) => el('option', n)));
  if (prev && opts.includes(prev)) $('model').value = prev;
  updateBrainUI();
}

function updateBrainUI() {
  const brain = resolveActiveBrain();
  $('brainLabel').textContent = brain.label + (deepThink ? ' · Deep' : '');
  if (cur && !cur.messages.length) renderHero();
}

function openBrainMenu() {
  const menu = $('brainMenu');
  if (!menu.hidden) {
    menu.hidden = true;
    return;
  }
  const items = [
    { id: 'auto', title: 'Auto / Smart Engine', sub: engineStatus.ollama.online ? 'Local Ollama ready' : 'Built-in offline tools' },
    { id: 'gemini', title: 'Google Gemini', sub: getKeyFor('gemini') || engineStatus.envKeys.gemini ? 'API Key ready' : 'Add API Key' },
    { id: 'openai', title: 'OpenAI (ChatGPT)', sub: getKeyFor('openai') || engineStatus.envKeys.openai ? 'API Key ready' : 'Add API Key' },
    { id: 'anthropic', title: 'Anthropic (Claude)', sub: getKeyFor('anthropic') || engineStatus.envKeys.anthropic ? 'API Key ready' : 'Add API Key' },
    { id: 'ollama', title: 'Local Ollama', sub: engineStatus.ollama.online ? `${engineStatus.ollama.models.length} models` : 'Offline' },
  ];
  const active = $('providerSelect').value;
  menu.replaceChildren(
    ...items.map((it) => {
      const b = el('button', '', `brain-option${active === it.id ? ' on' : ''}`);
      b.type = 'button';
      b.append(el('span', it.title), el('small', it.sub));
      b.onclick = () => {
        menu.hidden = true;
        $('providerSelect').value = it.id;
        localStorage.setItem(PROVIDER_KEY, it.id);
        populateModelsForProvider();
        const brain = resolveActiveBrain();
        if (it.id !== 'auto' && !brain.ready) {
          $('setupModal').showModal();
          toast(`Connect ${it.title} in Setup to stream live replies.`);
        }
      };
      return b;
    })
  );
  menu.hidden = false;
}

/** Claude-style Split Artifact Viewer */
function openArtifact(title, lang, code) {
  currentArtifact = { title, lang, code };
  $('artifactTitle').textContent = title || 'Live Artifact';
  $('artifactLang').textContent = lang.toUpperCase();
  $('artifactCode').textContent = code;
  $('artifactFrame').srcdoc = code;
  $('artifactPane').hidden = false;
  $('toggleArtifactBtn').hidden = false;
  setArtifactTab('preview');
}

function setArtifactTab(tab) {
  const isPrev = tab === 'preview';
  $('artTabPreview').classList.toggle('on', isPrev);
  $('artTabCode').classList.toggle('on', !isPrev);
  $('artifactPreviewWrap').hidden = !isPrev;
  $('artifactCode').hidden = isPrev;
}

function evaluateMathExpression(expr) {
  const cleaned = expr
    .replace(/\bsqrt\(/gi, 'S(')
    .replace(/\babs\(/gi, 'A(')
    .replace(/\bround\(/gi, 'R(')
    .replace(/\bpi\b/gi, String(Math.PI));
  if (!/^[0-9+\-*/%^().\sSAR]+$/.test(cleaned)) return null;
  let pos = 0;
  const peek = () => { while (cleaned[pos] === ' ') pos++; return cleaned[pos]; };
  const parseNumOrFn = () => {
    const ch = peek();
    if (ch === '+' || ch === '-') { pos++; return ch === '-' ? -parseNumOrFn() : parseNumOrFn(); }
    if (ch === 'S' || ch === 'A' || ch === 'R') {
      const fn = ch; pos++;
      if (peek() !== '(') throw Error('Expected (');
      pos++;
      const val = parseAddSub();
      if (peek() !== ')') throw Error('Expected )');
      pos++;
      return fn === 'S' ? Math.sqrt(val) : fn === 'A' ? Math.abs(val) : Math.round(val);
    }
    if (ch === '(') {
      pos++;
      const val = parseAddSub();
      if (peek() !== ')') throw Error('Unclosed (');
      pos++;
      return val;
    }
    const start = pos;
    while (pos < cleaned.length && /[0-9.]/.test(cleaned[pos])) pos++;
    if (start === pos) throw Error('Unexpected token');
    return Number(cleaned.slice(start, pos));
  };
  const parsePow = () => { let base = parseNumOrFn(); while (peek() === '^') { pos++; base = Math.pow(base, parseNumOrFn()); } return base; };
  const parseMulDiv = () => {
    let val = parsePow();
    while (true) {
      const op = peek();
      if (op === '*') { pos++; val *= parsePow(); }
      else if (op === '/') { pos++; val /= parsePow(); }
      else if (op === '%') { pos++; val %= parsePow(); }
      else break;
    }
    return val;
  };
  const parseAddSub = () => {
    let val = parseMulDiv();
    while (true) {
      const op = peek();
      if (op === '+') { pos++; val += parseMulDiv(); }
      else if (op === '-') { pos++; val -= parseMulDiv(); }
      else break;
    }
    return val;
  };
  try {
    const result = parseAddSub();
    return peek() === undefined && Number.isFinite(result) ? result : null;
  } catch {
    return null;
  }
}

function splitCsvLine(line, delim = ',') {
  const out = [];
  let curVal = '', inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuote && line[i + 1] === '"') { curVal += '"'; i++; }
      else inQuote = !inQuote;
    } else if (ch === delim && !inQuote) { out.push(curVal.trim()); curVal = ''; }
    else curVal += ch;
  }
  out.push(curVal.trim());
  return out;
}

function parseDataset(name, rawText) {
  const lower = name.toLowerCase();
  let headers = [], rows = [];
  if (lower.endsWith('.json')) {
    const parsed = JSON.parse(rawText);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    if (!arr.length || typeof arr[0] !== 'object') throw Error('JSON must contain object records');
    headers = [...new Set(arr.flatMap((o) => Object.keys(o || {})))];
    rows = arr.map((o) => headers.map((h) => (o?.[h] ?? '').toString()));
  } else {
    const delim = lower.endsWith('.tsv') ? '\t' : ',';
    const lines = rawText.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) throw Error('Dataset needs a header and at least one row');
    headers = splitCsvLine(lines[0], delim);
    rows = lines.slice(1).map((l) => splitCsvLine(l, delim));
  }
  const stats = headers.map((col, idx) => {
    const vals = rows.map((r) => r[idx] ?? '').filter((v) => v !== '');
    const nums = vals.map(Number).filter((n) => Number.isFinite(n));
    if (nums.length && nums.length === vals.length) {
      const sum = nums.reduce((a, b) => a + b, 0);
      return { col, type: 'number', count: vals.length, min: Math.min(...nums), max: Math.max(...nums), sum, mean: sum / nums.length };
    }
    const freq = new Map();
    vals.forEach((v) => freq.set(v, (freq.get(v) || 0) + 1));
    const top = [...freq.entries()].sort((a, b) => b[1] - a[1])[0];
    return { col, type: 'text', count: vals.length, unique: freq.size, top: top ? `${top[0]} (${top[1]})` : '—' };
  });
  return { name, headers, rows, stats };
}

function formatDatasetMarkdown(ds) {
  const statLines = ds.stats.map((s) =>
    s.type === 'number'
      ? `| ${s.col} | Number | ${s.count} | Min: ${s.min} • Max: ${s.max} • Avg: ${s.mean.toFixed(2)} • Sum: ${s.sum.toLocaleString()} |`
      : `| ${s.col} | Text | ${s.count} | ${s.unique} unique • Top: ${s.top} |`
  );
  const head = `| Column | Type | Non-Empty | Summary |\n| --- | --- | --- | --- |`;
  const previewRows = ds.rows.slice(0, 6).map((r) => `| ${r.join(' | ')} |`);
  const rawHead = `| ${ds.headers.join(' | ')} |\n| ${ds.headers.map(() => '---').join(' | ')} |`;
  return `### Dataset Analysis: \`${ds.name}\`\n- **Rows:** ${ds.rows.length} • **Columns:** ${ds.headers.length}\n\n${head}\n${statLines.join('\n')}\n\n#### Sample Rows\n${rawHead}\n${previewRows.join('\n')}`;
}

function updateContextBadges() {
  $('ctxTempMode').hidden = !isTemporaryChat;
  $('tempChatBtn').classList.toggle('active-ghost', isTemporaryChat);
  $('tempChatBtn').setAttribute('aria-pressed', String(isTemporaryChat));

  if (loadedDataset) {
    $('ctxDataset').hidden = false;
    $('ctxDataset').textContent = `📊 ${loadedDataset.name} (${loadedDataset.rows.length}×${loadedDataset.headers.length})`;
  } else {
    $('ctxDataset').hidden = true;
  }
  if (loadedUrl) {
    $('ctxUrl').hidden = false;
    $('ctxUrl').textContent = `🌐 ${loadedUrl.title.slice(0, 32)}`;
  } else {
    $('ctxUrl').hidden = true;
  }
  $('contextBadges').hidden = $('ctxTempMode').hidden && $('ctxDataset').hidden && $('ctxUrl').hidden;
}

function setDataset(ds) {
  loadedDataset = ds;
  $('clearDatasetBtn').hidden = !ds;
  $('datasetSummary').textContent = ds
    ? `${ds.name}: ${ds.rows.length} rows, ${ds.headers.length} columns.`
    : 'No dataset loaded.';
  updateContextBadges();
}

function setLoadedUrl(data) {
  loadedUrl = data;
  $('clearUrlBtn').hidden = !data;
  $('urlStatus').textContent = data ? `Loaded "${data.title}" (${data.length.toLocaleString()} chars)` : '';
  updateContextBadges();
}

function setDrawerOpen(open) {
  $('sidebar').classList.toggle('collapsed', !open);
  $('backdrop').hidden = !(open && window.innerWidth <= 820);
}

function fresh(title = 'Untitled notebook') {
  if (ctl) return;
  cur = { id: Date.now(), title, messages: [] };
  if (!isTemporaryChat) {
    chats.unshift(cur);
    save();
    list();
  }
  render();
  if (window.innerWidth <= 820) setDrawerOpen(false);
}

function list() {
  const q = $('search').value.trim().toLowerCase();
  const filtered = chats.filter((c) => JSON.stringify(c).toLowerCase().includes(q));
  if (!filtered.length) {
    $('history').replaceChildren(el('div', q ? 'No matching notebooks.' : 'No notebooks yet.', 'history-empty'));
    return;
  }
  const rows = filtered.map((c) => {
    const row = el('div', '', `history-row${c === cur ? ' active' : ''}`);
    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'history-open';
    openBtn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H18v15H6.5A2.5 2.5 0 0 0 4 20.5V5.5Z"/><path d="M8 21h11V6"/></svg>`;
    openBtn.append(el('span', c.title || 'Untitled notebook', 'history-title'));
    openBtn.onclick = () => {
      if (ctl) return;
      isTemporaryChat = false;
      updateContextBadges();
      cur = c;
      render();
      list();
      if (window.innerWidth <= 820) setDrawerOpen(false);
    };

    const renameBtn = makeBtn('✎', () => {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = c.title;
      inp.style.flex = '1';
      inp.style.borderRadius = '999px';
      inp.style.padding = '5px 10px';
      inp.style.border = '1px solid var(--line)';
      const commit = () => { if (inp.value.trim()) c.title = inp.value.trim(); save(); list(); };
      inp.onblur = commit;
      inp.onkeydown = (e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') list(); };
      row.replaceChildren(inp);
      inp.focus();
      inp.select();
    }, 'history-act');

    const delBtn = makeBtn('✕', () => {
      if (ctl) return;
      chats = chats.filter((x) => x !== c);
      save();
      if (c === cur) {
        if (chats.length) { cur = chats[0]; render(); list(); }
        else fresh();
      } else list();
    }, 'history-act');

    row.append(openBtn, renameBtn, delBtn);
    return row;
  });
  $('history').replaceChildren(...rows);
}

function appendInline(parent, text) {
  const tokenRe = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let last = 0;
  for (const match of text.matchAll(tokenRe)) {
    if (match.index > last) parent.append(document.createTextNode(text.slice(last, match.index)));
    const tok = match[0];
    if (tok.startsWith('**') && tok.endsWith('**')) parent.append(el('strong', tok.slice(2, -2)));
    else if (tok.startsWith('`') && tok.endsWith('`')) parent.append(el('code', tok.slice(1, -1), 'inline-code'));
    else parent.append(el('em', tok.slice(1, -1)));
    last = match.index + tok.length;
  }
  if (last < text.length) parent.append(document.createTextNode(text.slice(last)));
}

function appendMarkdownProse(container, text) {
  const lines = text.split('\n');
  let listEl = null, listTag = '', tableRows = [];
  const flushList = () => { if (listEl) { container.append(listEl); listEl = null; listTag = ''; } };
  const flushTable = () => {
    if (!tableRows.length) return;
    const wrap = el('div', '', 'md-table-wrap');
    const table = document.createElement('table');
    table.className = 'md-table';
    tableRows.forEach((rawRow, rIdx) => {
      if (rIdx === 1 && /^\|[\s:-]+\|/.test(rawRow.trim())) return;
      const cells = rawRow.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const tr = document.createElement('tr');
      cells.forEach((cell) => {
        const td = document.createElement(rIdx === 0 ? 'th' : 'td');
        appendInline(td, cell);
        tr.append(td);
      });
      table.append(tr);
    });
    wrap.append(table);
    container.append(wrap);
    tableRows = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('|') && trimmed.endsWith('|')) { flushList(); tableRows.push(trimmed); continue; }
    flushTable();
    if (!trimmed) { flushList(); continue; }
    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (heading) { flushList(); const h = el(heading[1].length === 1 ? 'h3' : 'h4'); appendInline(h, heading[2]); container.append(h); continue; }
    const quote = trimmed.match(/^>\s+(.+)$/);
    if (quote) { flushList(); const bq = document.createElement('blockquote'); appendInline(bq, quote[1]); container.append(bq); continue; }
    const ul = trimmed.match(/^[-*]\s+(.+)$/);
    if (ul) {
      if (listTag !== 'ul') { flushList(); listEl = document.createElement('ul'); listTag = 'ul'; }
      const li = document.createElement('li'); appendInline(li, ul[1]); listEl.append(li); continue;
    }
    const ol = trimmed.match(/^\d+\.\s+(.+)$/);
    if (ol) {
      if (listTag !== 'ol') { flushList(); listEl = document.createElement('ol'); listTag = 'ol'; }
      const li = document.createElement('li'); appendInline(li, ol[1]); listEl.append(li); continue;
    }
    flushList();
    const p = document.createElement('p'); appendInline(p, line); container.append(p);
  }
  flushList();
  flushTable();
}

const CODE_EXT = { python: 'py', javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', html: 'html', css: 'css', json: 'json', sql: 'sql', bash: 'sh' };

function getFollowups(m) {
  if (m.content.includes('```html')) return ['Make it responsive for mobile', 'Add dark mode support', 'Explain how this code works'];
  if (loadedDataset) return ['/chart Visualize dataset values', 'Which segment performed highest?', '/json Export stats as JSON'];
  return ['Summarize in 3 bullet points', 'Format as a comparison table', 'Give a practical example'];
}

function paint(box, m, msgIndex = -1, isLast = false) {
  box.replaceChildren();

  if (m.role === 'user') {
    if (m.imagePreview) {
      const img = document.createElement('img');
      img.src = m.imagePreview;
      img.className = 'msg-user-img';
      img.alt = 'Attached image';
      box.append(img);
    }
    box.append(el('div', m.content, 'user-text'));
    if (msgIndex >= 0) {
      const actions = el('div', '', 'user-actions');
      actions.append(
        makeBtn('Edit', () => {
          if (ctl) return;
          $('text').value = m.content;
          autoResize();
          updateActionButton();
          cur.messages = cur.messages.slice(0, msgIndex);
          save();
          render();
          $('text').focus();
        })
      );
      box.append(actions);
    }
    return;
  }

  const head = el('div', '', 'msg-head');
  const spark = document.createElement('span');
  spark.innerHTML = `<svg width="16" height="16" viewBox="0 0 64 64" fill="none"><g stroke="#d97757" stroke-width="5.5" stroke-linecap="round"><path d="M32 10v44M10 32h44M16.5 16.5l31 31M47.5 16.5l-31 31"/></g></svg>`;
  head.append(spark, el('strong', 'DATA BOT'));
  if (m.engine) head.append(el('span', m.engine, 'msg-tag'));
  box.append(head);

  if (m.image) {
    const wrap = el('div', '', 'image-card');
    if (m.content) wrap.append(el('p', m.content));
    const img = document.createElement('img');
    img.src = m.image;
    img.alt = m.prompt || 'Generated image';
    const actions = el('div', '', 'msg-actions');
    actions.append(makeBtn('⬇ Download PNG', () => downloadFile('databot.png', m.image, true)));
    wrap.append(img, actions);
    box.append(wrap);
    return;
  }

  const body = el('div', '', 'msg-body');
  const segments = m.content.split('```');

  segments.forEach((part, idx) => {
    if (idx % 2 === 0) {
      if (part.trim()) appendMarkdownProse(body, part);
      return;
    }

    const nl = part.indexOf('\n');
    const lang = (nl === -1 ? '' : part.slice(0, nl)).trim().toLowerCase();
    const code = nl === -1 ? part : part.slice(nl + 1);

    const card = el('div', '', 'code-card');
    const codeHead = el('div', '', 'code-head');
    codeHead.append(el('span', lang || 'code'));
    const actions = el('div', '', 'code-actions');

    actions.append(
      makeBtn('Copy', async () => { await navigator.clipboard.writeText(code); toast('Copied code'); }),
      makeBtn('Download', () => downloadFile(`snippet.${CODE_EXT[lang] || 'txt'}`, code))
    );

    let previewWrap = null, previewBar = null;
    if (lang === 'html' || lang === 'svg') {
      actions.append(makeBtn('◧ Artifact', () => openArtifact('Live Preview Artifact', lang, code)));
      const toggleBtn = makeBtn('Preview', () => {
        if (previewWrap) {
          previewWrap.remove(); previewBar.remove(); previewWrap = null; previewBar = null; toggleBtn.textContent = 'Preview';
        } else {
          previewBar = el('div', '', 'preview-bar');
          previewBar.append(el('span', 'Sandboxed Live Preview'));
          const frame = document.createElement('iframe');
          frame.className = 'preview-frame';
          frame.sandbox = 'allow-scripts';
          frame.srcdoc = code;
          const vp = el('div', '', 'code-actions');
          vp.append(makeBtn('Desktop', () => frame.classList.remove('mobile')), makeBtn('Mobile', () => frame.classList.add('mobile')));
          previewBar.append(vp);
          previewWrap = el('div', '', 'preview-wrap');
          previewWrap.append(frame);
          card.append(previewBar, previewWrap);
          toggleBtn.textContent = 'Hide Preview';
        }
      });
      actions.append(toggleBtn);
    }

    codeHead.append(actions);
    card.append(codeHead, el('pre', code));
    body.append(card);
  });

  box.append(body);

  if (m.content) {
    const footer = el('div', '', 'msg-actions');
    footer.append(
      makeBtn('Copy', async () => { await navigator.clipboard.writeText(m.content); toast('Copied response'); }),
      makeBtn('🔊 Speak', () => speak(m.content)),
      makeBtn('👍', () => toast('Feedback noted')),
      makeBtn('👎', () => { $('regen').click(); })
    );
    box.append(footer);

    if (isLast) {
      const fups = el('div', '', 'followups');
      getFollowups(m).forEach((q) => {
        fups.append(makeBtn(q, () => { $('text').value = q; updateActionButton(); submit(); }, 'followup-chip'));
      });
      box.append(fups);
    }
  }
}

function add(m, idx = -1, isLast = false) {
  const d = el('div', '', `msg ${m.role}`);
  paint(d, m, idx, isLast);
  $('log').append(d);
  $('log').scrollTop = $('log').scrollHeight;
  return d;
}

function renderHero() {
  const wrap = el('div', '', 'hero-empty');
  const spark = document.createElement('div');
  spark.className = 'hero-spark';
  spark.innerHTML = `<svg viewBox="0 0 64 64" fill="none"><g stroke="var(--terracotta)" stroke-width="4.4" stroke-linecap="round"><path d="M32 10v44M10 32h44M16.5 16.5l31 31M47.5 16.5l-31 31"/><path d="M23.5 12l17 40M52 23.5l-40 17"/></g><circle cx="32" cy="32" r="4.5" fill="var(--bg)"/></svg>`;

  const greeting = el('h1', getGreeting(), 'hero-greeting');
  const brain = resolveActiveBrain();
  const pill = document.createElement('button');
  pill.type = 'button';
  pill.className = 'plan-pill';
  pill.append(document.createTextNode(`${brain.label} · `), el('strong', brain.provider === 'smart' ? 'Connect AI' : 'Active'));
  pill.onclick = () => { refreshStatus(); $('setupModal').showModal(); };

  const suggestions = el('div', '', 'hero-suggestions');
  (HERO_SUGGESTIONS[mode] || HERO_SUGGESTIONS.chat).forEach((txt) => {
    suggestions.append(makeBtn(txt, () => { $('text').value = txt; autoResize(); updateActionButton(); submit(); }, 'suggestion-chip'));
  });

  wrap.append(spark, greeting, pill, suggestions);
  $('log').replaceChildren(wrap);
}

function render() {
  $('log').replaceChildren();
  $('regen').hidden = !cur.messages.some((m) => m.role === 'assistant');
  if (!cur.messages.length) { renderHero(); return; }
  cur.messages.forEach((m, i) => add(m, i, i === cur.messages.length - 1));
}

function setMode(nextMode) {
  mode = nextMode;
  all('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === nextMode));
  all('[data-for]').forEach((e) => { e.hidden = !e.dataset.for.split(' ').includes(nextMode); });
  $('activeModeTag').hidden = nextMode === 'chat';
  $('activeModeTag').textContent = MODE_LABELS[nextMode] || 'Assistant';
  $('text').placeholder = {
    chat: 'Ask DATA BOT',
    image: 'Describe an image to generate',
    code: 'Describe a program or UI widget',
    data: 'Ask about your CSV/JSON data or run /analyze',
    voice: 'Tap mic or ask DATA BOT',
    translate: 'Enter text to translate',
  }[nextMode] || 'Ask DATA BOT';

  if (nextMode !== 'voice' && rec) { delete $('mic').dataset.live; rec.stop(); }
  if (!cur.messages.length) renderHero();
  if (window.innerWidth <= 820) setDrawerOpen(false);
}

function buildSystemPrompt() {
  const base = $('systemPromptInput').value.trim() || PERSONAS.strategist.prompt;
  const deepNote = deepThink ? 'Think step by step, verify edge cases, and explain your reasoning clearly before giving the final answer.' : '';
  const modeGuidance = {
    code: `Focus on ${$('codeLang').value}. Provide complete runnable code in fenced code blocks.`,
    data: 'Analyze numbers, tables, trends, and statistics carefully.',
    translate: `Translate the user input into ${$('lang').selectedOptions[0]?.text || 'English'}. Output only the translation.`,
    voice: "Reply briefly in natural spoken sentences in the user's language.",
  }[mode] || '';

  const contextParts = [];
  if (loadedDataset) contextParts.push(`Loaded Dataset (${loadedDataset.name}):\n${formatDatasetMarkdown(loadedDataset)}`);
  if (loadedUrl) contextParts.push(`Grounded Webpage (${loadedUrl.title} — ${loadedUrl.url}):\n${loadedUrl.text.slice(0, 6000)}`);
  return [base, deepNote, modeGuidance, ...contextParts].filter(Boolean).join('\n\n');
}

function buildChartHtml(title, labels, values) {
  const pairs = labels.map((l, i) => ({ label: l, val: values[i] }));
  const max = Math.max(...values, 1);
  return '```html\n' + `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;font-family:-apple-system,sans-serif;background:#faf9f5;color:#1f1e1d;padding:18px}
.card{background:#fff;border:1px solid rgba(0,0,0,0.08);border-radius:16px;padding:18px}
h3{margin:0 0 14px;font-size:16px;color:#d97757}
.row{display:grid;grid-template-columns:125px 1fr 72px;align-items:center;gap:10px;margin:9px 0;font-size:13px}
.track{background:#efeee8;height:13px;border-radius:999px;overflow:hidden}
.fill{height:100%;border-radius:999px;background:linear-gradient(90deg,#d97757,#1a73e8)}
.num{text-align:right;font-variant-numeric:tabular-nums;color:#57534e}
</style></head><body><div class="card"><h3>${title.replace(/</g, '&lt;')}</h3>${pairs
    .map((p) => `<div class="row"><span>${String(p.label).replace(/</g, '&lt;')}</span><div class="track"><div class="fill" style="width:${Math.round((p.val / max) * 100)}%"></div></div><span class="num">${p.val.toLocaleString()}</span></div>`)
    .join('')}</div></body></html>\n` + '```';
}

function buildSmartEngineReply(rawPrompt) {
  const prompt = rawPrompt.trim();
  const lower = prompt.toLowerCase();

  const mathCandidate = prompt.replace(/^(calculate|compute|eval|solve|=)\s+/i, '').trim();
  const mathVal = evaluateMathExpression(mathCandidate);
  if (mathVal !== null && /[+\-*/%^()]/.test(mathCandidate)) {
    return `### Exact Calculation\n\n- **Expression:** \`${mathCandidate}\`\n- **Result:** **${Number.isInteger(mathVal) ? mathVal.toLocaleString() : mathVal.toFixed(6).replace(/\.?0+$/, '')}**`;
  }

  if (lower.startsWith('/chart') || /\b(chart|visualize|plot)\b/i.test(lower)) {
    const inlinePairs = [...prompt.matchAll(/([A-Za-z0-9 _-]{2,20})[:\s]+(-?\d+(?:\.\d+)?)/g)];
    if (inlinePairs.length >= 2) {
      return `Interactive chart artifact generated:\n\n${buildChartHtml('Custom Data Chart', inlinePairs.map((m) => m[1].trim()), inlinePairs.map((m) => Number(m[2])))}`;
    }
    if (loadedDataset) {
      const numStat = loadedDataset.stats.find((s) => s.type === 'number');
      const labelIdx = loadedDataset.stats.findIndex((s) => s.type === 'text');
      const valIdx = loadedDataset.headers.indexOf(numStat?.col || '');
      if (numStat && valIdx >= 0) {
        const labels = loadedDataset.rows.slice(0, 8).map((r, i) => (labelIdx >= 0 ? `${r[labelIdx]} (${r[0]})` : `Row ${i + 1}`));
        const values = loadedDataset.rows.slice(0, 8).map((r) => Number(r[valIdx]) || 0);
        return `Interactive chart for **${numStat.col}** from \`${loadedDataset.name}\`:\n\n${buildChartHtml(`${loadedDataset.name} — ${numStat.col}`, labels, values)}`;
      }
    }
  }

  if (loadedDataset && (mode === 'data' || lower.startsWith('/analyze') || /\b(dataset|csv|json|average|mean|sum|max|min|rows|columns|table)\b/i.test(lower))) {
    if (lower.startsWith('/json')) return `\`\`\`json\n${JSON.stringify({ dataset: loadedDataset.name, rowCount: loadedDataset.rows.length, stats: loadedDataset.stats }, null, 2)}\n\`\`\``;
    return formatDatasetMarkdown(loadedDataset);
  }

  if (loadedUrl && (lower.startsWith('/summarize') || /\b(page|url|article|website|summarize|summary)\b/i.test(lower))) {
    const sentences = loadedUrl.text.split(/(?<=[.!?])\s+/).filter((s) => s.length > 35).slice(0, 5);
    return `### Summary: ${loadedUrl.title}\n> ${loadedUrl.url}\n\n${sentences.map((s) => `- ${s}`).join('\n')}`;
  }

  if (/calculator/i.test(lower)) {
    return 'Interactive Calculator artifact ready:\n\n```html\n<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;display:grid;place-items:center;min-height:100vh;background:#faf9f5;font-family:-apple-system,sans-serif}.calc{background:#fff;padding:18px;border-radius:20px;box-shadow:0 8px 24px rgba(0,0,0,0.08);width:260px}.disp{background:#efeee8;padding:14px;border-radius:12px;text-align:right;font-size:26px;font-weight:600;margin-bottom:12px;overflow:hidden}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}button{padding:13px;border:0;border-radius:12px;background:#f5f4ef;font-size:16px;cursor:pointer}button.op{background:#d97757;color:#fff}button.eq{background:#141413;color:#fff;grid-column:span 2}</style></head><body><div class="calc"><div class="disp" id="d">0</div><div class="grid"><button onclick="clr()">C</button><button onclick="add(\'(\')">(</button><button onclick="add(\')\')">)</button><button class="op" onclick="add(\'/\')">÷</button><button onclick="add(\'7\')">7</button><button onclick="add(\'8\')">8</button><button onclick="add(\'9\')">9</button><button class="op" onclick="add(\'*\')">×</button><button onclick="add(\'4\')">4</button><button onclick="add(\'5\')">5</button><button onclick="add(\'6\')">6</button><button class="op" onclick="add(\'-\')">−</button><button onclick="add(\'1\')">1</button><button onclick="add(\'2\')">2</button><button onclick="add(\'3\')">3</button><button class="op" onclick="add(\'+\')">+</button><button onclick="add(\'0\')">0</button><button onclick="add(\'.\')">.</button><button class="eq" onclick="eq()">=</button></div></div><script>let s="";const d=document.getElementById("d");function add(c){s+=c;d.textContent=s}function clr(){s="";d.textContent="0"}function eq(){try{const r=Function("return ("+s+")")();s=String(r);d.textContent=s}catch{d.textContent="Error";s=""}}</script></body></html>\n```';
  }

  if (/fibonacci/i.test(lower)) {
    return 'Here is an efficient Python Fibonacci implementation with memoization:\n\n```python\nfrom functools import lru_cache\n\n@lru_cache(maxsize=None)\ndef fibonacci(n: int) -> int:\n    if n < 0:\n        raise ValueError("n must be non-negative")\n    if n < 2:\n        return n\n    return fibonacci(n - 1) + fibonacci(n - 2)\n\nfor i in range(10):\n    print(i, fibonacci(i))\n```';
  }

  if (mode === 'code' || /\b(kanban|pomodoro|timer|html|component|board)\b/i.test(lower)) {
    if (/kanban|board|task/i.test(lower)) {
      return 'Interactive Kanban board artifact:\n\n```html\n<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font-family:-apple-system,sans-serif;background:#faf9f5;color:#1f1e1d;padding:14px}.bar{display:flex;gap:8px;margin-bottom:12px}input{flex:1;padding:8px 12px;border-radius:999px;border:1px solid #d6d3cd}button{background:#1a73e8;color:#fff;border:0;padding:8px 16px;border-radius:999px;cursor:pointer}.cols{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}.col{background:#fff;border:1px solid #e7e5e0;border-radius:14px;padding:10px;min-height:170px}h4{margin:0 0 8px;font-size:13px;color:#d97757}.card{background:#f5f4ef;padding:8px 10px;border-radius:10px;margin-bottom:6px;font-size:13px;display:flex;justify-content:space-between;align-items:center}.card button{padding:2px 8px;font-size:11px;background:#141413}</style></head><body><div class="bar"><input id="inp" placeholder="Add a task..."><button id="add">Add</button></div><div class="cols"><div class="col" data-col="0"><h4>To Do</h4></div><div class="col" data-col="1"><h4>Doing</h4></div><div class="col" data-col="2"><h4>Done</h4></div></div><script>const tasks=[{t:"Design clean UI",c:2},{t:"Test Artifacts",c:1},{t:"Connect AI Key",c:0}];const draw=()=>{document.querySelectorAll(".col").forEach(col=>col.querySelectorAll(".card").forEach(n=>n.remove()));tasks.forEach(item=>{const d=document.createElement("div");d.className="card";d.innerHTML="<span></span><button>→</button>";d.querySelector("span").textContent=item.t;d.querySelector("button").onclick=()=>{item.c=(item.c+1)%3;draw();};document.querySelector("[data-col=\""+item.c+"\"]").append(d);});};add.onclick=()=>{if(inp.value.trim()){tasks.push({t:inp.value.trim(),c:0});inp.value="";draw();}};draw();</script></body></html>\n```';
    }
    return 'Interactive Focus Timer artifact:\n\n```html\n<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font-family:-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh;background:#faf9f5;color:#1f1e1d}.box{background:#fff;border:1px solid rgba(0,0,0,0.08);padding:26px 32px;border-radius:22px;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,0.06)}.time{font-size:46px;font-family:Georgia,serif;color:#d97757;margin:10px 0}button{background:#141413;color:#fff;border:0;padding:9px 18px;border-radius:999px;cursor:pointer;margin:4px}button.alt{background:#efeee8;color:#1f1e1d}</style></head><body><div class="box"><div>Focus Timer</div><div class="time" id="t">25:00</div><button id="go">Start</button><button class="alt" id="rst">Reset</button></div><script>let s=1500,id=null;const draw=()=>t.textContent=String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0");go.onclick=()=>{if(id){clearInterval(id);id=null;go.textContent="Start";return;}go.textContent="Pause";id=setInterval(()=>{if(s>0){s--;draw();}else clearInterval(id);},1000);};rst.onclick=()=>{clearInterval(id);id=null;s=1500;go.textContent="Start";draw();};</script></body></html>\n```';
  }

  if (lower.startsWith('/table') || /\b(compare|in a table)\b/i.test(lower)) {
    return `### AI Studio Comparison\n\n| Feature | Gemini | ChatGPT | Claude | DATA BOT |\n| --- | --- | --- | --- | --- |\n| Live Artifacts / Canvas | Canvas | Canvas | Artifacts | **Split Artifact Pane** |\n| Incognito Chat | — | Temporary Chat | Incognito | **Ghost Mode** |\n| Multi-Model Switching | Gemini family | GPT family | Claude family | **All 3 + Local Ollama** |\n| Offline CSV & Math | — | — | — | **Built-in Smart Engine** |\n\n> Connect your **Gemini**, **OpenAI**, **Claude**, or **Ollama** engine in **Settings (\`⚙\`)** to run live LLM queries on any topic!`;
  }

  if (lower.startsWith('/json')) {
    return `\`\`\`json\n${JSON.stringify({ prompt: prompt.replace(/^\/json\s*/i, ''), persona: $('personaSelect').value, mode, timestamp: new Date().toISOString() }, null, 2)}\n\`\`\``;
  }

  return `### DATA BOT — Smart Engine\n\nYou asked: **${prompt}**\n\nTo unlock full conversational intelligence like **Gemini, ChatGPT, and Claude**, click the **Smart Engine ▾** pill at the top-left (or **Settings ⚙**) and connect any one of:\n- **Google Gemini API key** (\`gemini-2.5-flash\` / \`gemini-2.5-pro\`)\n- **OpenAI API key** (\`gpt-4o\` / \`o3-mini\`)\n- **Anthropic API key** (\`claude-sonnet-4\`)\n- **Local Ollama** (100% free & offline)\n\nMeanwhile, **Smart Engine** can run exact math, CSV/JSON analytics, \`/chart\` visualizations, and interactive HTML **Artifacts** right away!`;
}

function renderSmartImage(prompt, width, height, style) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * 0.5);
  canvas.height = Math.round(height * 0.5);
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, '#faf9f5');
  grad.addColorStop(0.5, '#d97757');
  grad.addColorStop(1, '#1a73e8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.arc(canvas.width * 0.72, canvas.height * 0.3, canvas.width * 0.24, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(20,20,19,0.82)';
  ctx.fillRect(20, canvas.height - 116, canvas.width - 40, 96);
  ctx.fillStyle = '#f3a68a';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(`PREVIEW • ${style.toUpperCase()} • ${width}×${height}`, 32, canvas.height - 86);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 15px sans-serif';
  ctx.fillText(prompt.slice(0, 44) + (prompt.length > 44 ? '…' : ''), 32, canvas.height - 56);
  ctx.fillStyle = '#d4d4d8';
  ctx.font = '12px sans-serif';
  ctx.fillText('Start ComfyUI on port 8188 for live SDXL rendering', 32, canvas.height - 32);
  return canvas.toDataURL('image/png');
}

function updateActionButton() {
  const hasText = Boolean($('text').value.trim()) || Boolean(pendingFile) || Boolean(pendingImage);
  $('stopIcon').toggleAttribute('hidden', !ctl);
  $('sendIcon').toggleAttribute('hidden', Boolean(ctl) || !hasText);
  $('waveIcon').toggleAttribute('hidden', Boolean(ctl) || hasText);
}

function autoOpenArtifactIfHtml(content) {
  const match = content.match(/```(html|svg)\n([\s\S]*?)```/i);
  if (match && match[2].trim()) {
    openArtifact('Generated Artifact', match[1].toLowerCase(), match[2].trim());
  }
}

async function reply() {
  const msgs = cur.messages;
  const brain = resolveActiveBrain();
  const m = { role: 'assistant', content: '', engine: brain.label };
  const box = add(m);
  const body = box.querySelector('.msg-body');
  body.textContent = 'Thinking…';

  ctl = new AbortController();
  updateActionButton();

  try {
    if (brain.provider === 'smart') {
      if (!smartEngineEnabled()) throw Error('No AI brain connected. Enable Smart Engine or add an API key in Settings.');
      const full = buildSmartEngineReply(msgs.at(-1)?.content || '');
      for (const tok of full.split(/(\s+)/)) {
        if (ctl.signal.aborted) break;
        m.content += tok;
        body.textContent = m.content;
        $('log').scrollTop = $('log').scrollHeight;
        await new Promise((r) => setTimeout(r, 8));
      }
    } else {
      const r = await fetch('/api/chat', {
        method: 'POST',
        signal: ctl.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: brain.provider,
          model: brain.model,
          apiKey: getKeyFor(brain.provider),
          options: { temperature: Number($('tempRange').value), num_ctx: Number($('ctxSelect').value) },
          messages: [
            { role: 'system', content: buildSystemPrompt() },
            ...msgs.slice(-20).map(({ role, content, images }) => ({ role, content, ...(images ? { images } : {}) })),
          ],
        }),
      });
      if (!r.ok) throw Error((await r.json()).error);
      let buf = '';
      const dec = new TextDecoder();
      for await (const chunk of r.body) {
        buf += dec.decode(chunk, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const l of lines.filter(Boolean)) {
          const j = JSON.parse(l);
          if (j.error) throw Error(j.error);
          m.content += j.message?.content || '';
        }
        body.textContent = m.content;
        $('log').scrollTop = $('log').scrollHeight;
      }
    }
  } catch (e) {
    if (e.name !== 'AbortError') toast(e.message);
  }

  ctl = null;
  updateActionButton();

  if (m.content) {
    msgs.push(m);
    paint(box, m, msgs.length - 1, true);
    save();
    $('regen').hidden = false;
    autoOpenArtifactIfHtml(m.content);
    if (mode === 'voice') speak(m.content);
  } else {
    box.remove();
  }
}

async function makeImage(promptText) {
  const [width, height] = $('size').value.split('x').map(Number);
  const style = $('style').value;
  if (!cur.messages.length) { cur.title = promptText.slice(0, 32); list(); }
  const userMsg = { role: 'user', content: `${promptText} (${style}, ${width}×${height})` };
  cur.messages.push(userMsg);
  add(userMsg, cur.messages.length - 1);

  const pending = { role: 'assistant', content: 'Generating…', engine: engineStatus.comfy.online ? 'ComfyUI' : 'Smart Engine' };
  const box = add(pending);
  $('actionBtn').disabled = true;

  try {
    if (!engineStatus.comfy.online) {
      if (!smartEngineEnabled()) throw Error('ComfyUI is offline.');
      await new Promise((r) => setTimeout(r, 250));
      pending.content = `Preview for "${promptText}" (${style}, ${width}×${height}).`;
      pending.prompt = promptText;
      pending.image = renderSmartImage(promptText, width, height, style);
    } else {
      const r = await fetch('/api/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: `${promptText}, ${style} style`, width, height }),
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.error);
      pending.content = `${style} • ${width}×${height}`;
      pending.prompt = promptText;
      pending.image = j.image;
    }
    cur.messages.push(pending);
    paint(box, pending);
    save();
    $('regen').hidden = false;
  } catch (e) {
    box.remove();
    toast(`Image failed: ${e.message}`);
  } finally {
    $('actionBtn').disabled = false;
  }
}

function autoResize() {
  const ta = $('text');
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight, 170)}px`;
  ta.style.overflowY = ta.scrollHeight > 170 ? 'auto' : 'hidden';
}

function clearAttachment() {
  pendingFile = null;
  pendingImage = null;
  $('attachmentChip').hidden = true;
  $('attachmentThumb').hidden = true;
  $('analyzeNow').hidden = true;
  $('attachmentName').textContent = '';
  updateActionButton();
}

async function handleFileObject(f) {
  if (!f) return;
  if (f.type.startsWith('image/')) {
    if (f.size > 4e6) return toast('Images up to 4 MB supported.');
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const [header, data] = dataUrl.split(',');
      const mime = header.match(/data:(.*?);/)?.[1] || f.type;
      pendingImage = { mime, data, previewUrl: dataUrl };
      $('attachmentThumb').src = dataUrl;
      $('attachmentThumb').hidden = false;
      $('attachmentName').textContent = f.name;
      $('analyzeNow').hidden = true;
      $('attachmentChip').hidden = false;
      updateActionButton();
    };
    reader.readAsDataURL(f);
    return;
  }

  if (f.size > 500000) return toast('Text files up to 500 KB supported.');
  const text = await f.text();
  const lower = f.name.toLowerCase();
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.json')) {
    try {
      const ds = parseDataset(f.name, text);
      setDataset(ds);
      $('analyzeNow').hidden = false;
      toast(`Loaded ${f.name} (${ds.rows.length} rows)`);
    } catch (e) {
      toast(`Attached as text (${e.message})`);
    }
  } else {
    $('analyzeNow').hidden = true;
  }
  pendingFile = { name: f.name, text };
  $('attachmentThumb').hidden = true;
  $('attachmentName').textContent = `📎 ${f.name}`;
  $('attachmentChip').hidden = false;
  updateActionButton();
}

function submit() {
  if (ctl) { ctl.abort(); return; }
  const raw = $('text').value.trim();
  if (!raw && !pendingFile && !pendingImage) {
    setMode('voice');
    $('mic').click();
    return;
  }

  const fullText = pendingFile
    ? `${raw ? raw + '\n\n' : ''}Attached \`${pendingFile.name}\`:\n\`\`\`\n${pendingFile.text.slice(0, 8000)}\n\`\`\``
    : (raw || 'Describe this image.');

  const msgObj = {
    role: 'user',
    content: fullText,
    ...(pendingImage ? { images: [{ mime: pendingImage.mime, data: pendingImage.data }], imagePreview: pendingImage.previewUrl } : {}),
  };

  $('text').value = '';
  $('slashMenu').hidden = true;
  autoResize();
  clearAttachment();

  if (mode === 'image') { makeImage(raw || 'Creative scene'); return; }

  if (!cur.messages.length) {
    $('log').replaceChildren();
    cur.title = (raw || 'Untitled notebook').slice(0, 32);
    list();
  }

  cur.messages.push(msgObj);
  add(msgObj, cur.messages.length - 1);
  save();
  reply();
}

function speak(text) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/```[\s\S]*?```/g, ' code omitted. '));
  u.voice = speechSynthesis.getVoices().find((v) => v.name === $('voice').value) || null;
  u.lang = u.voice?.lang || $('lang').value;
  u.rate = +$('rate').value;
  u.onend = () => { if (mode === 'voice' && $('mic').dataset.live) listen(); };
  speechSynthesis.speak(u);
}

function listen() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return toast('Speech recognition needs Chrome or Edge.');
  rec?.abort();
  rec = new SR();
  rec.lang = $('lang').value;
  rec.onresult = (e) => { $('text').value = e.results[0][0].transcript; autoResize(); updateActionButton(); submit(); };
  rec.onerror = (e) => { if (e.error !== 'no-speech') { delete $('mic').dataset.live; toast(`Mic error: ${e.error}`); } };
  rec.onend = () => $('mic').classList.remove('mic-live');
  rec.start();
  $('mic').classList.add('mic-live');
}

function renderSlashMenu() {
  const val = $('text').value;
  if (!val.startsWith('/') || val.includes('\n') || val.includes(' ')) { $('slashMenu').hidden = true; return; }
  const matches = SLASH_COMMANDS.filter((c) => c.cmd.startsWith(val.toLowerCase()));
  if (!matches.length) { $('slashMenu').hidden = true; return; }
  slashIndex = Math.min(slashIndex, matches.length - 1);
  $('slashMenu').replaceChildren(
    ...matches.map((m, i) => {
      const b = el('button', '', `slash-item${i === slashIndex ? ' active' : ''}`);
      b.type = 'button';
      b.append(el('strong', m.cmd), el('small', m.desc));
      b.onclick = () => { $('text').value = m.insert; $('slashMenu').hidden = true; autoResize(); updateActionButton(); $('text').focus(); };
      return b;
    })
  );
  $('slashMenu').hidden = false;
}

function openCmdPalette() {
  const draw = (q = '') => {
    const items = [
      ...Object.entries(MODE_LABELS).map(([k, label]) => ({ label: `Mode: ${label}`, tag: 'Mode', fn: () => setMode(k) })),
      ...SLASH_COMMANDS.map((s) => ({ label: `${s.cmd} — ${s.desc}`, tag: 'Command', fn: () => { $('text').value = s.insert; updateActionButton(); $('text').focus(); } })),
      { label: 'New Notebook / Chat', tag: 'Action', fn: () => fresh() },
      { label: 'Toggle Temporary Chat (Ghost)', tag: 'Privacy', fn: () => $('tempChatBtn').click() },
      { label: 'Connect Gemini / ChatGPT / Claude', tag: 'AI Brains', fn: () => $('setupModal').showModal() },
      { label: 'Customise Persona & Name', tag: 'Settings', fn: () => $('customiseModal').showModal() },
      { label: 'Toggle Light / Dark Mode', tag: 'Theme', fn: toggleTheme },
      ...chats.slice(0, 8).map((c) => ({ label: `Open: ${c.title}`, tag: 'Notebook', fn: () => { cur = c; render(); list(); } })),
    ].filter((x) => x.label.toLowerCase().includes(q.toLowerCase()));

    $('cmdList').replaceChildren(...items.map((it) => {
      const b = el('button', '', 'cmd-item');
      b.type = 'button';
      b.append(el('span', it.label), el('small', it.tag));
      b.onclick = () => { $('cmdModal').close(); it.fn(); };
      return b;
    }));
  };
  $('cmdSearch').value = '';
  $('cmdSearch').oninput = () => draw($('cmdSearch').value);
  draw();
  $('cmdModal').showModal();
  $('cmdSearch').focus();
}

async function refreshStatus() {
  try {
    const r = await fetch('/api/status');
    const data = await r.json();
    engineStatus = {
      ollama: data.ollama || { online: false, models: [] },
      comfy: data.comfy || { online: false, checkpoints: [] },
      envKeys: data.envKeys || { gemini: false, openai: false, anthropic: false },
    };
  } catch {
    engineStatus = { ollama: { online: false, models: [] }, comfy: { online: false, checkpoints: [] }, envKeys: { gemini: false, openai: false, anthropic: false } };
  }

  $('modalOllamaBadge').textContent = engineStatus.ollama.online ? 'Online' : 'Offline';
  $('modalOllamaBadge').className = `badge ${engineStatus.ollama.online ? 'online' : 'offline'}`;
  $('modalOllamaInfo').textContent = engineStatus.ollama.online ? `Connected (${engineStatus.ollama.models.length} models)` : 'http://127.0.0.1:11434';

  $('modalComfyBadge').textContent = engineStatus.comfy.online ? 'Online' : 'Offline';
  $('modalComfyBadge').className = `badge ${engineStatus.comfy.online ? 'online' : 'offline'}`;
  $('modalComfyInfo').textContent = engineStatus.comfy.online ? `Connected (${engineStatus.comfy.checkpoints.length} checkpoints)` : 'http://127.0.0.1:8188';

  populateModelsForProvider();
}

function toggleTheme() {
  const dark = document.documentElement.classList.toggle('dark');
  localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
  $('theme').textContent = dark ? '☀ Light Mode' : '🌙 Dark Mode';
  $('themeSetupBtn').textContent = dark ? '☀ Light Mode' : '🌙 Dark Mode';
}

function init() {
  LANGUAGES.forEach(([val, name]) => $('lang').add(new Option(name, val)));
  if ('speechSynthesis' in window) {
    const loadVoices = () => $('voice').replaceChildren(...speechSynthesis.getVoices().map((v) => el('option', v.name)));
    speechSynthesis.onvoiceschanged = loadVoices;
    loadVoices();
  }

  const isDark = localStorage.getItem(THEME_KEY) === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  $('theme').textContent = isDark ? '☀ Light Mode' : '🌙 Dark Mode';
  $('themeSetupBtn').textContent = isDark ? '☀ Light Mode' : '🌙 Dark Mode';

  $('providerSelect').value = localStorage.getItem(PROVIDER_KEY) || 'auto';
  $('geminiKeyInput').value = localStorage.getItem('databot_key_gemini') || '';
  $('openaiKeyInput').value = localStorage.getItem('databot_key_openai') || '';
  $('anthropicKeyInput').value = localStorage.getItem('databot_key_anthropic') || '';

  $('providerSelect').onchange = () => {
    localStorage.setItem(PROVIDER_KEY, $('providerSelect').value);
    populateModelsForProvider();
  };
  $('model').onchange = () => {
    localStorage.setItem(MODEL_KEY, $('model').value);
    updateBrainUI();
  };
  $('geminiKeyInput').oninput = () => localStorage.setItem('databot_key_gemini', $('geminiKeyInput').value.trim());
  $('openaiKeyInput').oninput = () => localStorage.setItem('databot_key_openai', $('openaiKeyInput').value.trim());
  $('anthropicKeyInput').oninput = () => localStorage.setItem('databot_key_anthropic', $('anthropicKeyInput').value.trim());

  $('brainBtn').onclick = (e) => { e.stopPropagation(); openBrainMenu(); };

  $('tempChatBtn').onclick = () => {
    isTemporaryChat = !isTemporaryChat;
    updateContextBadges();
    fresh('Temporary chat');
    toast(isTemporaryChat ? 'Temporary chat active (not saved)' : 'Normal history saving resumed');
  };

  $('artTabPreview').onclick = () => setArtifactTab('preview');
  $('artTabCode').onclick = () => setArtifactTab('code');
  $('artVpBtn').onclick = () => $('artifactFrame').classList.toggle('mobile');
  $('artCopyBtn').onclick = async () => { if (currentArtifact) { await navigator.clipboard.writeText(currentArtifact.code); toast('Artifact copied'); } };
  $('artDownloadBtn').onclick = () => { if (currentArtifact) downloadFile(`artifact.${CODE_EXT[currentArtifact.lang] || 'html'}`, currentArtifact.code); };
  $('closeArtifact').onclick = () => { $('artifactPane').hidden = true; };
  $('toggleArtifactBtn').onclick = () => { $('artifactPane').hidden = !$('artifactPane').hidden; };

  $('displayNameInput').value = localStorage.getItem(NAME_KEY) || '';
  $('displayNameInput').oninput = () => { localStorage.setItem(NAME_KEY, $('displayNameInput').value); if (!cur.messages.length) renderHero(); };

  $('personaSelect').value = localStorage.getItem('databot_persona') || 'strategist';
  $('systemPromptInput').value = localStorage.getItem('databot_sys_prompt') || PERSONAS[$('personaSelect').value]?.prompt || PERSONAS.strategist.prompt;
  $('personaSelect').onchange = () => {
    const k = $('personaSelect').value;
    localStorage.setItem('databot_persona', k);
    if (PERSONAS[k]) { $('systemPromptInput').value = PERSONAS[k].prompt; localStorage.setItem('databot_sys_prompt', PERSONAS[k].prompt); }
  };
  $('systemPromptInput').oninput = () => { $('personaSelect').value = 'custom'; localStorage.setItem('databot_persona', 'custom'); localStorage.setItem('databot_sys_prompt', $('systemPromptInput').value); };

  $('tempRange').oninput = () => { $('tempVal').textContent = Number($('tempRange').value).toFixed(1); };
  $('rate').oninput = () => { $('rateVal').textContent = `${Number($('rate').value).toFixed(1)}x`; };
  $('previewToggle').checked = smartEngineEnabled();
  $('previewToggle').onchange = () => localStorage.setItem(PREVIEW_PREF_KEY, $('previewToggle').checked ? '1' : '0');

  $('toggleSidebar').onclick = () => setDrawerOpen($('sidebar').classList.contains('collapsed'));
  $('closeSidebar').onclick = () => setDrawerOpen(false);
  $('backdrop').onclick = () => setDrawerOpen(false);
  if (window.innerWidth <= 820) setDrawerOpen(false);

  $('toggleSearchBtn').onclick = () => { $('searchWrap').hidden = !$('searchWrap').hidden; if (!$('searchWrap').hidden) $('search').focus(); };
  $('search').oninput = list;
  $('new').onclick = () => fresh('New chat');
  $('newNotebook').onclick = () => fresh('Untitled notebook');

  $('plusBtn').onclick = (e) => { e.stopPropagation(); $('plusMenu').hidden = !$('plusMenu').hidden; };
  document.addEventListener('click', (e) => {
    if (!$('plusMenu').contains(e.target) && e.target !== $('plusBtn')) $('plusMenu').hidden = true;
    if (!$('brainMenu').contains(e.target) && e.target !== $('brainBtn')) $('brainMenu').hidden = true;
  });

  $('pmAttach').onclick = () => { $('plusMenu').hidden = true; $('file').click(); };
  $('pmSampleCsv').onclick = () => { $('plusMenu').hidden = true; $('loadSampleCsv').click(); };
  $('pmUrl').onclick = () => { $('plusMenu').hidden = true; $('customiseModal').showModal(); $('urlInput').focus(); };
  $('pmDeepThink').onclick = () => { $('plusMenu').hidden = true; deepThink = !deepThink; updateBrainUI(); toast(deepThink ? 'Deep Reasoning enabled' : 'Deep Reasoning off'); };
  $('pmCustomise').onclick = () => { $('plusMenu').hidden = true; $('customiseModal').showModal(); };
  $('pmProviders').onclick = () => { $('plusMenu').hidden = true; refreshStatus(); $('setupModal').showModal(); };
  $('pmExport').onclick = () => {
    $('plusMenu').hidden = true;
    if (!cur.messages.length) return toast('Start a conversation first.');
    downloadFile('databot-chat.md', cur.messages.map((m) => `## ${m.role}\n${m.content}`).join('\n\n'));
  };

  $('openCustomise').onclick = () => $('customiseModal').showModal();
  $('closeCustomise').onclick = () => $('customiseModal').close();
  $('doneCustomise').onclick = () => $('customiseModal').close();
  $('openSetup').onclick = () => { refreshStatus(); $('setupModal').showModal(); };
  $('closeSetup').onclick = () => $('setupModal').close();
  $('refreshEngines').onclick = async () => { await refreshStatus(); $('setupModal').close(); toast('AI brain settings saved'); };

  $('theme').onclick = toggleTheme;
  $('themeSetupBtn').onclick = toggleTheme;

  $('fetchUrlBtn').onclick = async () => {
    const url = $('urlInput').value.trim();
    if (!url) return;
    $('fetchUrlBtn').disabled = true;
    try {
      const r = await fetch('/api/fetch-url', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
      const j = await r.json();
      if (!r.ok) throw Error(j.error);
      setLoadedUrl(j);
      toast(`Loaded "${j.title}"`);
    } catch (e) { toast(`URL failed: ${e.message}`); }
    finally { $('fetchUrlBtn').disabled = false; }
  };
  $('clearUrlBtn').onclick = () => setLoadedUrl(null);

  $('loadSampleCsv').onclick = () => { setDataset(parseDataset('sample-sales.csv', SAMPLE_CSV)); setMode('data'); toast('Sample CSV loaded'); };
  $('clearDatasetBtn').onclick = () => setDataset(null);
  $('analyzeNow').onclick = () => { clearAttachment(); setMode('data'); $('text').value = '/analyze Summarize columns and averages'; submit(); };

  $('mic').onclick = () => {
    if ($('mic').classList.contains('mic-live')) { delete $('mic').dataset.live; rec?.abort(); }
    else { $('mic').dataset.live = '1'; if ('speechSynthesis' in window) speechSynthesis.cancel(); listen(); }
  };

  $('form').onsubmit = (e) => { e.preventDefault(); submit(); };
  $('text').oninput = () => { autoResize(); updateActionButton(); renderSlashMenu(); };
  $('text').onkeydown = (e) => {
    if (!$('slashMenu').hidden) {
      const items = [...$('slashMenu').querySelectorAll('.slash-item')];
      if (e.key === 'ArrowDown') { e.preventDefault(); slashIndex = (slashIndex + 1) % items.length; renderSlashMenu(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); slashIndex = (slashIndex - 1 + items.length) % items.length; renderSlashMenu(); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); items[slashIndex]?.click(); return; }
      if (e.key === 'Escape') { $('slashMenu').hidden = true; return; }
    }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!ctl) submit(); }
  };

  $('regen').onclick = () => { if (ctl || cur.messages.at(-1)?.role !== 'assistant') return; cur.messages.pop(); render(); reply(); };
  $('file').onchange = () => { handleFileObject($('file').files[0]); $('file').value = ''; };
  $('clearAttachment').onclick = clearAttachment;

  document.addEventListener('dragover', (e) => { e.preventDefault(); $('dropOverlay').hidden = false; });
  document.addEventListener('dragleave', (e) => { if (e.relatedTarget === null) $('dropOverlay').hidden = true; });
  document.addEventListener('drop', (e) => { e.preventDefault(); $('dropOverlay').hidden = true; if (e.dataTransfer?.files?.[0]) handleFileObject(e.dataTransfer.files[0]); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmdPalette(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); fresh('New chat'); }
  });

  all('[data-mode]').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });

  if (chats.length) { cur = chats[0]; render(); list(); }
  else fresh('Untitled notebook');

  setMode('chat');
  updateActionButton();
  refreshStatus();
}

init();
