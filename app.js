'use strict';
/* MAGI — free multi-model AI debate app.
 * Everything (keys, settings, debates) is stored on this device only.
 * The app talks directly to each AI provider from the browser. */

// ---------------------------------------------------------------- config
const PROVIDERS = {
  google: {
    name: 'Google AI Studio', short: 'Google',
    base: 'https://generativelanguage.googleapis.com/v1beta',
    keyUrl: 'https://aistudio.google.com/apikey',
    how: 'Sign in with a Google account → "Create API key". Free tier, no card.',
    gives: 'Gemini & Gemma models',
  },
  groq: {
    name: 'Groq', short: 'Groq',
    base: 'https://api.groq.com/openai/v1',
    keyUrl: 'https://console.groq.com/keys',
    how: 'Sign up → API Keys → "Create API Key". Free tier, no card.',
    gives: 'Llama, OpenAI GPT-OSS, Qwen and more — very fast',
  },
  github: {
    name: 'GitHub Models', short: 'GitHub',
    // GitHub refuses requests straight from browser apps, so MAGI goes through your own free Cloudflare relay.
    get base() { return relayURL() + '/inference'; },
    get catalog() { return relayURL() + '/catalog/models'; },
    keyUrl: 'https://github.com/settings/personal-access-tokens/new',
    how: 'Needs 2 things. (1) A GitHub token: create a fine-grained token, any name, then Permissions → Account permissions → "Models" → "Read-only" → Generate. (2) Your relay address: a free Cloudflare Worker that passes MAGI\'s requests to GitHub (5-minute setup, see the guide). Free, with daily limits per model.',
    gives: 'OpenAI GPT-4.1 / GPT-4o, Meta Llama, DeepSeek, Microsoft Phi, xAI Grok and more',
  },
  cerebras: {
    name: 'Cerebras', short: 'Cerebras',
    base: 'https://api.cerebras.ai/v1',
    keyUrl: 'https://cloud.cerebras.ai',
    how: 'Cerebras API access now needs a paid plan, so leave this empty to stay free.',
    gives: 'Llama, Qwen, GPT-OSS, GLM (PAID ONLY, optional)',
  },
  openrouter: {
    name: 'OpenRouter', short: 'OpenRouter',
    base: 'https://openrouter.ai/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    how: 'Sign up → Keys → "Create Key". MAGI only uses its $0 models (about 50 free requests a day).',
    gives: 'DeepSeek, Qwen, Llama, Mistral, GLM and more (free models only)',
  },
  mistral: {
    name: 'Mistral', short: 'Mistral',
    base: 'https://api.mistral.ai/v1',
    keyUrl: 'https://console.mistral.ai/api-keys',
    how: 'Mistral now requires a paid plan for API use, so leave this empty to stay free. Free Mistral models often appear under OpenRouter instead.',
    gives: 'Mistral models (PAID ONLY, optional)',
  },
};
const APP_VERSION = '1.25';
const SEAT_COLORS = ['#4fc3f7', '#ffb74d', '#81e6a0', '#f48fb1'];
const MOD_COLOR = '#b9a3ff';
const LENGTHS = { short: 150, normal: 250, long: 400 };
const CATALOG_MAX_AGE = 60 * 60 * 1000; // re-check free models if older than 1h
const DEFAULTS = {
  keys: { google: '', groq: '', github: '', cerebras: '', openrouter: '', mistral: '' },
  relay: '', // your Cloudflare relay address, for GitHub Models
  ghToken: '', ghLogin: '', // token for Send to GitHub (separate from the Models one)
  autoReplace: false, devil: false, rounds: 3, length: 'normal',
  seats: ['auto', 'auto', 'auto', 'auto'], moderator: 'auto', exportKeys: false, factCheck: false, diverse: true, compact: false,
  custom: [], // your own AIs: [{ id, name, base, key, models: [modelId…] }]
};
// Used if GitHub's model list can't be loaded.
const GITHUB_FALLBACK = [
  ['openai/gpt-4.1', 'OpenAI GPT-4.1'], ['openai/gpt-4.1-mini', 'OpenAI GPT-4.1 mini'], ['openai/gpt-4o', 'OpenAI GPT-4o'],
  ['meta/Llama-4-Scout-17B-16E-Instruct', 'Llama 4 Scout'], ['deepseek/DeepSeek-V3-0324', 'DeepSeek V3'],
  ['microsoft/Phi-4', 'Phi-4'], ['xai/grok-3-mini', 'Grok 3 mini'],
];
const RELAY_GUIDE = 'https://github.com/Legendary-L3/magi/blob/main/relay/README.md';
function relayURL() {
  let u = String(S.settings?.relay || '').trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
  return u;
}
// A provider is usable when it has a key (GitHub also needs the relay address).
const ready = p => !!S.settings.keys[p] && (p !== 'github' || !!relayURL());
// Quick-fill suggestions for "Add custom AI". Any OpenAI-compatible service works.
const CUSTOM_PRESETS = [
  { name: 'SambaNova', base: 'https://api.sambanova.ai/v1', keyUrl: 'https://cloud.sambanova.ai' },
  { name: 'Hugging Face', base: 'https://router.huggingface.co/v1', keyUrl: 'https://huggingface.co/settings/tokens' },
];

// ---------------------------------------------------------------- utils
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const fmtDate = t => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const stripThink = s => String(s || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/<think>[\s\S]*$/i, '').trim();

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), ms);
}

function inlineMd(s) {
  return s.replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<em>$2</em>');
}
function md(src) {
  const lines = esc(src).split('\n');
  let html = '', list = null, para = [], inCode = false, code = [];
  const flush = () => { if (para.length) { html += '<p>' + inlineMd(para.join('<br>')) + '</p>'; para = []; } };
  const close = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (/^```/.test(line.trim())) {
      if (inCode) { html += '<pre><code>' + code.join('\n') + '</code></pre>'; code = []; inCode = false; }
      else { flush(); close(); inCode = true; }
      continue;
    }
    if (inCode) { code.push(raw); continue; }
    let m;
    if (!line.trim()) { flush(); close(); continue; }
    if ((m = line.match(/^\s*(#{1,6})\s+(.*)$/))) { flush(); close(); const l = Math.min(4, m[1].length + 1); html += `<h${l}>${inlineMd(m[2])}</h${l}>`; continue; }
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) { flush(); if (list !== 'ul') { close(); html += '<ul>'; list = 'ul'; } html += `<li>${inlineMd(m[1])}</li>`; continue; }
    if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)$/))) { flush(); if (list !== 'ol') { close(); html += `<ol start="${m[1]}">`; list = 'ol'; } html += `<li>${inlineMd(m[2])}</li>`; continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flush(); close();
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue; // header separator row
      const cells = line.trim().slice(1, -1).split('|').map(c => `<td>${inlineMd(c.trim())}</td>`).join('');
      if (html.endsWith('</table>')) html = html.slice(0, -8) + `<tr>${cells}</tr></table>`;
      else html += `<table><tr>${cells}</tr></table>`;
      continue;
    }
    if ((m = line.match(/^\s*&gt;\s?(.*)$/))) { flush(); close(); html += `<blockquote>${inlineMd(m[1])}</blockquote>`; continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) { flush(); close(); html += '<hr>'; continue; }
    close(); para.push(line);
  }
  if (inCode) html += '<pre><code>' + code.join('\n') + '</code></pre>';
  flush(); close();
  return html;
}

// ---------------------------------------------------------------- storage
const DB = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('magi', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('debates', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('debates', mode);
      const req = fn(t.objectStore('debates'));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
    });
  };
  return {
    put: d => run('readwrite', s => s.put(JSON.parse(JSON.stringify(d)))),
    del: id => run('readwrite', s => s.delete(id)),
    all: () => run('readonly', s => s.getAll()),
    clear: () => run('readwrite', s => s.clear()),
  };
})();

function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem('magi.settings') || '{}');
    return {
      ...structuredClone(DEFAULTS), ...s,
      keys: { ...DEFAULTS.keys, ...(s.keys || {}) },
      seats: Array.isArray(s.seats) && s.seats.length === 4 ? s.seats : [...DEFAULTS.seats],
      custom: Array.isArray(s.custom) ? s.custom : [],
    };
  } catch { return structuredClone(DEFAULTS); }
}
const saveSettings = () => localStorage.setItem('magi.settings', JSON.stringify(S.settings));
function loadCatalog() {
  try { return JSON.parse(localStorage.getItem('magi.catalog')) || { fetchedAt: 0, providers: {} }; }
  catch { return { fetchedAt: 0, providers: {} }; }
}
const saveCatalog = () => localStorage.setItem('magi.catalog', JSON.stringify(S.catalog));

// ---------------------------------------------------------------- state
const S = {
  settings: loadSettings(),
  catalog: loadCatalog(),
  tab: 'debate',
  current: null,     // debate record shown in the Debate tab (null = setup screen)
  run: null,         // { rec, ctrl, stopped } while a debate is running
  draft: '',
  followDraft: null, // text of a follow-up being typed (null = box closed)
  buildDraft: null,  // text of a Build instruction being typed under a debate (null = box closed)
  mode: 'debate',    // setup screen: 'debate' or 'build'
  checklist: false,  // show the final build as tick boxes
  open: new Set(),   // ids of cards the user expanded
  noThink: new Set(), // models that rejected the 'think less' setting
  history: [],
  lastHidden: 0,
  modalResolve: null,
  turnCtrls: new Map(), // turn id → AbortController, for the Skip button
};

// ---------------------------------------------------------------- model catalog
const MAKERS = [
  [/gpt-oss|^openai\//, 'OpenAI'], [/deepseek/, 'DeepSeek'], [/nemotron|nvidia/, 'NVIDIA'],
  [/hermes|nousresearch/, 'Nous'], [/dolphin|cognitivecomputations/, 'Dolphin'],
  [/gemini|gemma|^google\//, 'Google'], [/llama|meta-llama|^meta\//, 'Meta'], [/qwen|qwq|alibaba/, 'Alibaba'],
  [/mistral|mixtral|magistral|ministral|devstral|codestral|pixtral/, 'Mistral'], [/kimi|moonshot/, 'Moonshot'],
  [/glm|z-ai|zhipu|thudm/, 'Zhipu'], [/phi-|microsoft/, 'Microsoft'], [/grok|x-ai/, 'xAI'],
  [/minimax/, 'MiniMax'], [/cohere|command-/, 'Cohere'], [/hunyuan|tencent/, 'Tencent'], [/ernie|baidu/, 'Baidu'],
  [/granite|ibm/, 'IBM'], [/olmo|allenai/, 'AI2'],
];
function makerOf(id) {
  const s = id.toLowerCase();
  for (const [re, n] of MAKERS) if (re.test(s)) return n;
  const org = s.includes('/') ? s.split('/')[0] : s.split(/[-_]/)[0];
  return org.charAt(0).toUpperCase() + org.slice(1);
}
function scoreOf(id) {
  const s = id.toLowerCase();
  let sc = 50;
  const m = s.match(/(\d+(?:\.\d+)?)b(?![a-z])/);
  if (m) { const b = parseFloat(m[1]); sc += b >= 100 ? 30 : b >= 60 ? 20 : b >= 25 ? 8 : b >= 10 ? 0 : -25; }
  const bonus = [
    [/gemini-[\d.]+-flash(?!-lite)/, 45], [/gemini-flash-latest/, 50], [/gemini.*flash-lite/, 20], [/gemini-[\d.]+-pro/, 40],
    [/deepseek.*(r1|v3|chat)/i, 45], [/gpt-5/, 50], [/gpt-4\.1/, 45], [/gpt-4o/, 35], [/kimi-k2/, 40], [/gpt-oss-120b/, 35], [/gpt-oss-20b/, 10],
    [/llama-4-maverick/, 30], [/llama-4-scout/, 15], [/llama-3\.3-70b/, 20], [/qwen3/, 20],
    [/glm-4\.[5-9]/, 35], [/mistral-(large|medium)/, 40], [/mistral-small/, 20], [/magistral-medium/, 30], [/grok/, 30],
  ];
  for (const [re, b] of bonus) if (re.test(s)) sc += b;
  if (/(mini|nano|tiny|lite|instant|small)/.test(s) && !/mistral-small|flash-lite/.test(s)) sc -= 10;
  if (/(vision|-vl\b|-vl-|coder|codestral|devstral|math|guard|distill)/.test(s)) sc -= 20;
  if (/(preview|exp)/.test(s)) sc -= 3;
  return sc;
}
function prettyName(id) {
  let n = id.split('/').pop().replace(/:free$/, '');
  return n.split(/[-_]/).map(w => /^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
    .replace(/\bGpt\b/, 'GPT').replace(/\bOss\b/, 'OSS');
}
const mkModel = (provider, id, name) => ({
  provider, id, name: (name || prettyName(id)).replace(/\s*\(free\)\s*$/i, ''),
  maker: makerOf(id), score: scoreOf(id),
});
const ref = m => m.provider + '|' + m.id;
const refName = r => prettyName(String(r).split('|').slice(1).join('|'));

// Built-in providers and your own custom AIs share one lookup.
const customOf = p => S.settings.custom.find(c => c.id === p);
function prov(p) {
  if (PROVIDERS[p]) return PROVIDERS[p];
  const c = customOf(p);
  return c ? { name: c.name, short: c.name, base: c.base.replace(/\/+$/, ''), custom: true } : { name: 'Removed AI', short: 'Removed AI', base: '', custom: true };
}
const keyOf = p => PROVIDERS[p] ? S.settings.keys[p] : (customOf(p)?.key || '');
function customModels() {
  const out = [];
  for (const c of S.settings.custom) for (const id of c.models || []) {
    const m = mkModel(c.id, id);
    m.score += 15; // you added it on purpose, so Auto favours it
    m.custom = true;
    out.push(m);
  }
  return out;
}

function apiError(status, j, fallback) {
  if (Array.isArray(j)) j = j[0];
  let msg = j?.error?.message || (typeof j?.error === 'string' ? j.error : '') || j?.message ||
    (typeof j?.detail === 'string' ? j.detail : j?.detail ? JSON.stringify(j.detail) : '') || fallback;
  const raw = j?.error?.metadata?.raw;
  if (raw && !msg.includes(raw)) msg += ' — ' + raw;
  const e = new Error(String(msg)); e.status = status; return e;
}
async function getJSON(url, key, google = false) {
  const headers = !key ? {} : google ? { 'x-goog-api-key': key } : { Authorization: 'Bearer ' + key };
  const r = await fetch(url, { headers });
  if (!r.ok) {
    let j = null; try { j = await r.json(); } catch {}
    throw apiError(r.status, j, `${r.status} ${r.statusText}`);
  }
  return r.json();
}

async function fetchProviderModels(p) {
  const P = PROVIDERS[p], key = S.settings.keys[p];
  if (p === 'openrouter') {
    const j = await getJSON(P.base + '/models', key);
    // Check the model list itself; free models are the ones priced at $0.
    if (key) { // validate the key (the model list itself is public)
      try { await getJSON(P.base + '/key', key); } catch (e) { if (e.status === 401 || e.status === 403) throw e; }
    }
    return (j.data || []).filter(m => {
      const pr = m.pricing || {};
      const free = Number(pr.prompt) === 0 && Number(pr.completion) === 0 && Number(pr.request || 0) === 0;
      const out = m.architecture?.output_modalities || ['text'];
      return free && out.includes('text') && !/^openrouter\//.test(m.id) && (m.context_length || 0) >= 8000;
    }).map(m => mkModel(p, m.id, m.name));
  }
  if (p === 'github') {
    if (!relayURL()) { const e = new Error('Add your relay address first (see the setup guide)'); e.status = 0; throw e; }
    let j;
    try { j = await getJSON(P.catalog, key); }
    catch (e) {
      if (e.status === 401 || e.status === 403) throw e; // bad token, or the relay doesn't allow this app
      if (e.status === 404 || classify(e).type === 'network') {
        // The relay is reachable for chat but the list failed: use GitHub's main chat models.
        if (e.status === 404) return GITHUB_FALLBACK.map(([id, name]) => mkModel(p, id, name));
        throw new Error("Couldn't reach your relay. Check the relay address.");
      }
      throw e;
    }
    const list = (Array.isArray(j) ? j : j.data || j.models || []).filter(m => {
      const out = m.supported_output_modalities || ['text'];
      return out.includes('text') && !/embed/i.test(m.id) && !(m.tags || []).includes('embeddings');
    }).map(m => {
      const mm = mkModel(p, m.id, m.name);
      if (m.rate_limit_tier === 'custom') mm.score -= 25; // very low daily limits
      return mm;
    });
    return list.length ? list : GITHUB_FALLBACK.map(([id, name]) => mkModel(p, id, name));
  }
  if (p === 'google') {
    const j = await getJSON(P.base + '/models?pageSize=1000', key, true);
    return (j.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => ({ id: String(m.name).replace(/^models\//, ''), name: m.displayName }))
      .filter(m => /^(gemini-[\d.]+-flash|gemini-flash(-lite)?-latest$|gemma-3)/.test(m.id) &&
        !/(image|tts|audio|live|embed|native|computer|robotics|thinking|3n|-1b|-4b|-\d{3}$)/.test(m.id))
      .map(m => mkModel(p, m.id, m.name));
  }
  const j = await getJSON(P.base + '/models', key);
  let list = j.data || [];
  if (p === 'cerebras') {
    return list.filter(m => !/(embed|whisper|tts|guard)/i.test(m.id)).map(m => mkModel(p, m.id));
  }
  if (p === 'groq') {
    S.catalog.groqSearch = list.filter(m => m.active !== false && /compound/i.test(m.id)).map(m => m.id)
      .sort((a, b) => /mini/.test(a) - /mini/.test(b));
    return list.filter(m => m.active !== false && !/(whisper|tts|guard|playai|orpheus|compound|allam|prompt|safeguard)/i.test(m.id))
      .map(m => mkModel(p, m.id));
  }
  if (p === 'mistral') {
    list = list.filter(m => m.capabilities?.completion_chat !== false && !/(embed|ocr|moderation|saba|voxtral|transcri|fim|codestral|devstral|pixtral)/i.test(m.id));
    const latest = list.filter(m => /-latest$/.test(m.id));
    const use = latest.length ? latest : list;
    const seen = new Set();
    return use.filter(m => !seen.has(m.id) && seen.add(m.id)).map(m => mkModel(p, m.id));
  }
  return [];
}

let refreshing = null;
function refreshCatalog() {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    const ps = Object.keys(PROVIDERS).filter(ready);
    await Promise.all(ps.map(async p => {
      try {
        const models = await fetchProviderModels(p);
        S.catalog.providers[p] = { ok: true, at: Date.now(), models };
      } catch (e) {
        const prev = S.catalog.providers[p];
        S.catalog.providers[p] = { ok: false, at: Date.now(), error: e.message || String(e), models: prev?.models || [] };
      }
    }));
    S.catalog.fetchedAt = Date.now();
    saveCatalog();
  })().finally(() => { refreshing = null; });
  return refreshing;
}
const catalogStale = () => Date.now() - (S.catalog.fetchedAt || 0) > CATALOG_MAX_AGE ||
  Object.keys(PROVIDERS).some(p => ready(p) && !S.catalog.providers[p]);

function allModels() {
  const out = [];
  for (const p of Object.keys(PROVIDERS)) if (ready(p)) out.push(...(S.catalog.providers[p]?.models || []));
  out.push(...customModels());
  return out;
}
// Models that recently failed are benched for a while so Auto doesn't keep picking them.
const BENCH = { busy: 5 * 6e4, notfree: 7 * 864e5, unavailable: 7 * 864e5, limit: 12 * 36e5, error: 36e5, empty: 36e5, timeout: 18e5, network: 9e5 };
const benched = r => { const b = S.catalog.bad?.[r]; return b && b.until > Date.now() ? b : null; };
function bench(r, f) {
  if (!BENCH[f.type]) return;
  S.catalog.bad = S.catalog.bad || {};
  const ms = f.type === 'limit' && !f.daily ? 10 * 6e4 : BENCH[f.type];
  S.catalog.bad[r] = { until: Date.now() + ms, why: f.label, detail: f.detail };
  saveCatalog();
}
// Specialist models that can't hold a normal conversation (tool-call only, embeddings, safety filters…).
const NOT_CHAT = /tool.?call|function.?call|embed|rerank|guard|moderation|\bocr\b|tts|whisper|transcri|speech|image-gen/i;
const availableModels = () => allModels().filter(m => !benched(ref(m)) && !NOT_CHAT.test(m.id + ' ' + (m.name || '')));
const findModel = r => availableModels().find(m => ref(m) === r) || null;

/** Rank models: avoid makers already seated, spread load across providers, then best score. */
function rankModels({ exclude = new Set(), makers = new Set(), providers = {} } = {}) {
  return availableModels().filter(m => !exclude.has(ref(m))).sort((a, b) =>
    (makers.has(a.maker) - makers.has(b.maker)) ||
    ((providers[a.provider] || 0) - (providers[b.provider] || 0)) ||
    (b.score - a.score));
}

/** The moderator should be a strong, well-known model: prefer score ≥ 80, ideally from a company not at the table. */
function moderatorRank(exclude = new Set(), makers = new Set(), failed = new Set()) {
  const all = availableModels().filter(m => !failed.has(ref(m))).sort((a, b) => b.score - a.score);
  const free = all.filter(m => !exclude.has(ref(m)));
  const other = free.filter(m => !makers.has(m.maker));
  // A judge from a company with no seat matters more than raw strength: a decent outsider beats a strong insider.
  const order = [
    ...other.filter(m => m.score >= 80), ...other.filter(m => m.score >= 60),
    ...free.filter(m => m.score >= 80), ...all.filter(m => exclude.has(ref(m)) && m.score >= 80), ...free,
  ];
  const seen = new Set();
  return order.filter(m => !seen.has(ref(m)) && seen.add(ref(m)));
}
/** Seats made by the same company as the moderator, e.g. ["Seat B"]. */
function sameCompanyAsModerator(rec) {
  if (!rec.moderator) return [];
  return rec.seats.filter(s => s.status === 'active' && s.maker === rec.moderator.maker).map(s => s.label);
}
/** Decide who sits at the table. Pinned models are checked to still be free & listed. */
function planTable() {
  const notices = [], seats = [null, null, null, null];
  const exclude = new Set(), makers = new Set(), prov = {};
  const take = m => { exclude.add(ref(m)); makers.add(m.maker); prov[m.provider] = (prov[m.provider] || 0) + 1; };
  S.settings.seats.forEach((r, i) => {
    if (r === 'auto') return;
    const m = findModel(r);
    if (m) { seats[i] = m; take(m); }
    else notices.push(`Seat ${'ABCD'[i]}: ${refName(r)} is no longer available as a free model, so another was picked automatically.`);
  });
  seats.forEach((m, i) => {
    if (m) return;
    const pick = rankModels({ exclude, makers, providers: prov })[0];
    if (!pick) return;
    if (S.settings.diverse && makers.has(pick.maker) && seats.filter(Boolean).length >= 2) {
      notices.push(`Seat ${'ABCD'[i]} left empty: no free model from a different company is available, and "One seat per company" is on.`);
      return;
    }
    seats[i] = pick; take(pick);
  });
  let moderator = null;
  if (S.settings.moderator !== 'auto') {
    moderator = findModel(S.settings.moderator);
    if (!moderator) notices.push(`Moderator: ${refName(S.settings.moderator)} is no longer available, so another was picked automatically.`);
  }
  if (!moderator) moderator = moderatorRank(exclude, makers)[0] || rankModels()[0] || null;
  return { seats, moderator, notices };
}

// ---------------------------------------------------------------- AI calls
// Compact mode: ask reasoning models to think less. Hidden "thinking" tokens count against free limits.
function thinkParams(target, opts, body) {
  if (!opts.lowThinking || S.noThink.has(ref(target))) return body;
  if (target.provider === 'groq' && /gpt-oss/.test(target.id)) body.reasoning_effort = 'low';
  else if (target.provider === 'groq' && /qwen3/.test(target.id)) body.reasoning_effort = 'none';
  else if (target.provider === 'openrouter') body.reasoning = { effort: 'low' }; // thinking still streams, so the stall timer sees progress
  return body;
}
// Mistral's free plan allows about 1 request per second, so space its calls out.
const PACE = { mistral: 1500 };
const gates = {};
function paced(p) {
  if (!PACE[p]) return Promise.resolve();
  const prev = gates[p] || Promise.resolve();
  const next = prev.then(() => new Promise(r => setTimeout(r, PACE[p])));
  gates[p] = next;
  return prev; // go now if nothing is ahead; the next caller waits PACE ms
}

// Gemini's own API (more reliable than its OpenAI-compatible endpoint).
async function googleStream(target, messages, onDelta, signal, bump, key, opts = {}) {
  const P = PROVIDERS.google;
  const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  let contents = messages.filter(m => m.role !== 'system')
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const body = { contents, generationConfig: { temperature: opts.temperature ?? 0.7 } };
  if (opts.lowThinking && !S.noThink.has(ref(target))) {
    if (/gemini-2\.5/.test(target.id)) body.generationConfig.thinkingConfig = { thinkingBudget: /pro/.test(target.id) ? 128 : 0 };
    else if (/gemini/.test(target.id)) body.generationConfig.thinkingConfig = { thinkingLevel: 'low' };
  }
  if (opts.search) { body.tools = [{ google_search: {} }]; body.generationConfig.temperature = 0.2; }
  if (sys && /gemma/i.test(target.id)) contents[0].parts[0].text = sys + '\n\n' + contents[0].parts[0].text; // Gemma has no system role
  else if (sys) body.systemInstruction = { parts: [{ text: sys }] };
  const res = await fetch(`${P.base}/models/${encodeURIComponent(target.id)}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  if (!res.ok) {
    let j = null; try { j = await res.json(); } catch {}
    throw apiError(res.status, j, `${res.status} ${res.statusText}`);
  }
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '', full = '', blocked = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bump();
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      let j; try { j = JSON.parse(line.slice(5).trim()); } catch { continue; }
      if (Array.isArray(j)) j = j[0];
      if (j.error) throw apiError(Number(j.error.code) || 500, j, 'Stream error');
      for (const c of j.candidates?.[0]?.groundingMetadata?.groundingChunks || []) {
        if (c.web?.uri) opts.onSource?.({ url: c.web.uri, title: c.web.title || c.web.domain || 'source' });
      }
      if (j.promptFeedback?.blockReason) blocked = 'Google blocked this prompt (' + j.promptFeedback.blockReason + ')';
      for (const part of j.candidates?.[0]?.content?.parts || []) {
        if (part.thought || !part.text) continue;
        full += part.text; onDelta(part.text);
      }
    }
  }
  if (!full && blocked) throw new Error(blocked);
  return full;
}

async function chat(target, messages, onDelta, runSignal, opts = {}) {
  try { return await chatOnce(target, messages, onDelta, runSignal, opts); }
  catch (e) {
    if (opts.lowThinking && !S.noThink.has(ref(target)) && e.status === 400 && /think|reason|effort|budget|level|unsupported|not supported|unknown|unrecognized|invalid/i.test(e.message)) {
      S.noThink.add(ref(target)); // remember: this model doesn't accept the setting
      return chatOnce(target, messages, onDelta, runSignal, { ...opts, lowThinking: false });
    }
    throw e;
  }
}
function chatOnce(target, messages, onDelta, runSignal, opts = {}) {
  const P = prov(target.provider);
  const key = keyOf(target.provider);
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  runSignal?.addEventListener('abort', onAbort);
  // Give up if no words (or visible thinking) arrive for 90s, or the whole reply takes over 5 minutes.
  // Keep-alive pings like OpenRouter's ": PROCESSING" don't count as progress.
  let idle, timedOut = '', reader = null;
  const startedAt = Date.now();
  const bump = () => {
    clearTimeout(idle);
    const left = Math.min(90000, 300000 - (Date.now() - startedAt));
    idle = setTimeout(() => { timedOut = left < 90000 ? 'Took longer than 5 minutes' : 'No response for 90 seconds'; ctrl.abort(); reader?.cancel().catch(() => {}); }, Math.max(left, 1000));
  };
  return (async () => {
    if (!key && !P.custom) { const e = new Error(`No ${P.short} API key saved`); e.status = 401; throw e; }
    await paced(target.provider);
    bump();
    if (target.provider === 'google') return googleStream(target, messages, onDelta, ctrl.signal, bump, key, opts);
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    if (target.provider === 'openrouter') { headers['HTTP-Referer'] = location.origin; headers['X-Title'] = 'MAGI'; }
    const res = await fetch(P.base + '/chat/completions', {
      method: 'POST', headers, signal: ctrl.signal,
      body: JSON.stringify(thinkParams(target, opts, { model: target.id, messages, stream: true, temperature: opts.temperature ?? (opts.search ? 0.2 : 0.7) })),
    });
    if (!res.ok) {
      let j = null; try { j = await res.json(); } catch {}
      throw apiError(res.status, j, `${res.status} ${res.statusText}`);
    }
    reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '', full = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let j; try { j = JSON.parse(data); } catch { continue; }
        if (Array.isArray(j)) j = j[0];
        if (j.error) throw apiError(Number(j.error.code) || 500, j, 'Stream error');
        const delta = j.choices?.[0]?.delta || {};
        const d = delta.content;
        if (d) { full += d; onDelta(d); bump(); }
        else if (delta.reasoning || delta.reasoning_content) {
          opts.onThinking?.();
          if (!full && Date.now() - startedAt < 150000) bump(); // thinking counts as progress, but not forever
        }
      }
    }
    if (timedOut) throw new Error(timedOut);
    return full;
  })().catch(e => {
    if (timedOut) { const t = new Error(timedOut); t.kind = 'timeout'; throw t; }
    throw e;
  }).finally(() => { clearTimeout(idle); runSignal?.removeEventListener('abort', onAbort); });
}

function classify(e) {
  const st = e.status || 0, msg = String(e.message || e);
  let type = 'error';
  if (e.kind === 'timeout') type = 'timeout';
  else if (e.kind === 'empty') type = 'empty';
  else if (st === 413 || /request too large|tokens per minute|\bTPM\b|context.?length|maximum context|too many tokens|reduce the length/i.test(msg)) type = 'toolarge';
  else if (st !== 429 && (/subscription|not activated|no active plan/i.test(msg) || ([401, 402, 403].includes(st) && /activate|payment required/i.test(msg)))) type = 'noplan';
  else if (st === 503 || st === 529 || /high demand|overloaded|try again later|temporarily unavailable|capacity/i.test(msg)) type = 'busy';
  else if (/limit:\s*0\b|free.?tier.*not|not available.*free|no longer available to new users/i.test(msg)) type = 'notfree';
  else if (st === 429 || st === 402 || st === 413 || /rate.?limit|quota|exhaust|too many requests|limit exceeded|insufficient credits/i.test(msg)) type = 'limit';
  else if (st === 401 || st === 403) type = 'auth';
  else if (/non-empty 'tools'|tools? (array|choice)|only respond with a tool|does not support (chat|text)/i.test(msg)) type = 'unavailable';
  else if (st === 404 || (st === 400 && /model/i.test(msg) && /(not|invalid|unknown|exist|support|decommission|deprecat)/i.test(msg))) type = 'unavailable';
  else if (e instanceof TypeError || /network|load failed|failed to fetch/i.test(msg)) type = 'network';
  const labels = {
    limit: 'hit its usage limit', toolarge: 'got a request too big for its free limit', busy: 'is overloaded right now (busy servers)',
    noplan: "was refused: this account isn't activated for API use yet", notfree: "isn't available on your free plan", unavailable: 'is no longer available', auth: 'was refused (API key problem)',
    network: "couldn't be reached", timeout: 'stopped responding', empty: 'gave an empty answer', error: 'ran into an error',
  };
  // A daily/monthly quota won't come back soon; a per-second/minute rate limit will.
  const daily = type === 'notfree' || (type === 'limit' && /day|daily|month|quota|exhaust|credits|limit:\s*0|86400/i.test(msg));
  return { type, daily, label: labels[type], detail: msg.slice(0, 400) };
}

// ---------------------------------------------------------------- prompts
// Short version of a turn: its "Position change" line plus its closing paragraph.
function brief(text) {
  const pcLine = (text.match(/position change:[^\n]*/i) || [''])[0].slice(0, 200);
  const kp = text.match(/key premises:?\**\s*([\s\S]*)$/i);
  if (kp && kp[1].trim()) return (pcLine ? pcLine + '\n' : '') + 'Key premises: ' + kp[1].trim().slice(0, 450);
  const paras = text.trim().split(/\n\s*\n/);
  const last = paras[paras.length - 1].slice(0, 500);
  const pc = (text.match(/position change:[^\n]*/i) || [''])[0].slice(0, 200);
  return (pc && !last.includes(pc) ? pc + '\n' : '') + last;
}
/** Debate so far. Older rounds are shortened to keep requests small (free tiers cap request size);
 *  compact = true shortens every round (used after a "request too large" error). */
function transcript(rec, beforeRound, compact = false) {
  let out = '';
  const lastFull = beforeRound === Infinity ? Infinity : beforeRound - 1;
  for (const r of rec.feed) {
    if (r.n >= beforeRound) break;
    const short = compact || (beforeRound !== Infinity && r.n < lastFull);
    out += `### Round ${r.n}: ${r.title}${short ? ' (shortened: each seat\'s key points)' : ''}\n\n`;
    for (const t of r.turns) {
      if (t.status === 'done' && t.text) out += `**${t.label}:**\n${short ? brief(t.text) : t.text}\n\n`; // no model names: judge arguments, not brands
      for (const n of t.notes) out += `_(${t.label}: ${n})_\n\n`;
    }
  }
  return out.trim();
}
function participants(rec) {
  return rec.seats.filter(s => s.status === 'active').map(s => s.label).join(', ');
}
const todayStr = () => new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
const dateNote = () => `Today is ${todayStr()}. Your training data may be out of date: for anything that changes over time (AI model names and versions, prices, free-tier limits, APIs, laws), say it may have changed and should be checked, rather than stating old values as current.`;
const words = rec => rec.compact ? Math.round((rec.words || 250) * 0.6) : rec.words;
function seatMessages(rec, seat, n, prior) {
  const sys = [
    `You are ${seat.label}, one of several AI models from different companies taking part in a structured debate.`,
    `Participants: ${participants(rec)}. Identities are hidden so that arguments are judged on merit, not on who made them.`,
    dateNote(),
    `In the transcript, your own earlier replies are marked "${seat.label} (you)". Never argue against your own earlier points as if another seat had made them.`,
    'Rules:',
    '- Think independently. Do not agree just to be agreeable; concede a point only when an argument actually convinces you.',
    '- Be concrete: give reasons, evidence, examples and numbers where you can. Be honest about uncertainty, and never invent facts, settings or numbers.',
    `- Keep every reply under ${words(rec)} words. No preamble, no sign-off.`,
    '- Refer to other participants by seat (e.g. "Seat B").',
    '- End every reply with a line "Key premises:" followed by 2–3 short bullets: the core claims your position rests on.',
  ];
  if (rec.compact) sys.push('- COMPACT MODE: write tersely. Bullet points only. No headings, no tables, no restating the question. Every word must carry information.');
  const devil = rec.devil && seat.idx === rec.devilIdx && (n >= 2 || rec.rounds === 1);
  if (devil) sys.push(`- SPECIAL ROLE: you are the devil's advocate. Identify the position most participants lean towards and argue against it as strongly and honestly as you can. Say openly that you are playing this role.`);
  let user;
  const ctx = followCtx(rec);
  if (n === 1) {
    user = ctx + `Question / scenario:\n"""\n${rec.question}\n"""\n\nThis is the opening round. You cannot see the other participants' answers yet. Give your independent position: your answer, your key reasons, and the biggest uncertainty or risk. Finish with "Key premises:".`;
  } else {
    const last = n === rec.rounds;
    const mine = prior.split(`**${seat.label}:**`).join(`**${seat.label} (you):**`);
    user = ctx + `Question / scenario:\n"""\n${rec.question}\n"""\n\nDebate so far:\n\n${mine}\n\n` +
      `This is rebuttal round ${n - 1} of ${rec.rounds - 1}${last ? ' (the final round)' : ''}. Respond to the others:\n` +
      '1. Steelman: in one fair sentence, state the STRONGEST argument against your position and which seat made it.\n' +
      '2. Where you disagree: challenge the weakest arguments directly, with reasons.\n' +
      '3. Where you agree, briefly.\n' +
      '4. Start a line with "Position change:" and say whether your position changed and what changed it (or "none").\n' +
      `5. Your ${last ? 'final' : 'current'} position in one or two sentences, then "Key premises:".`;
    if (seat.joinedRound === n && seat.replacing) {
      user += `\n\nNote: you are joining the debate now, replacing ${seat.replacing}, who had to leave. Their earlier arguments appear under ${seat.label} in the transcript. You are not bound by them: speak for yourself.`;
    }
  }
  return [{ role: 'system', content: sys.join('\n') }, { role: 'user', content: user }];
}
// For follow-ups: what the panel concluded earlier, so the new question builds on it.
function followCtx(rec) {
  if (!rec.context) return '';
  return `This is a FOLLOW-UP question to an earlier debate among this panel. Build on it rather than starting over.\n\n${rec.context}\n\n---\n\nNow the panel debates the follow-up below.\n\n`;
}
function buildContext(parent) {
  const cut = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);
  let c = '';
  if (parent.context) c += cut(parent.context, 1500) + '\n\n';
  c += `Earlier question:\n"""\n${parent.question}\n"""\n`;
  if (parent.summary?.status === 'done' && parent.summary.text) c += `\nThe moderator's verdict on it:\n${cut(parent.summary.text, 2500)}\n`;
  const last = parent.feed[parent.feed.length - 1];
  const finals = (last?.turns || []).filter(t => t.status === 'done' && t.text);
  if (finals.length) c += `\nEach seat's last statement:\n` + finals.map(t => `- ${t.label}: ${cut(t.text, 700)}`).join('\n') + '\n';
  return c.trim();
}
function moderatorMessages(rec, compact = false) {
  const roster = rec.rosterLog.length ? `\n\nRoster changes during the debate:\n- ${rec.rosterLog.join('\n- ')}` : '';
  const crowd = crowding(rec);
  const sameCo = crowd.length ? `\n\nIMPORTANT: by the end, several seats were models from the same company (${crowd.join(', ')}). Agreement among same-company models is weak evidence (they share training and blind spots). Say this plainly in the Verdict and lower your Confidence accordingly.` : '';
  const kin = sameCompanyAsModerator(rec);
  const self = kin.length ? `\n\nNote: you are made by the same company as ${kin.join(' and ')}. Be especially careful not to favour ${kin.length > 1 ? 'them' : 'it'}: hold ${kin.length > 1 ? 'them' : 'it'} to exactly the same standard as everyone else.` : '';
  const devilSeat = rec.seats.find(s => s.idx === rec.devilIdx);
  const devil = rec.devil && devilSeat ? `\n\nNote: ${devilSeat.label} was assigned to play devil's advocate in rebuttal rounds; weigh its arguments on merit, not as its sincere view.` : '';
  const sys = 'You are the neutral moderator of a debate between AI models from different companies. You did not take part. Summarize faithfully and fairly. You may judge which arguments were strongest, but do not invent arguments nobody made. Seats are anonymous (Seat A–D): refer to them by seat. Judge arguments on evidence and reasoning, not on how confident or long they are. ' + dateNote();
  const fc = rec.factcheck?.status === 'done' ? `\n\nLIVE WEB FACT-CHECK (done after the debate with live web search; trust it over unverified claims in the transcript, and if it corrected something that matters, say so in the Verdict):\n${rec.factcheck.text}` : '';
  const user = followCtx(rec) + `Question / scenario:\n"""\n${rec.question}\n"""\n\nFull debate transcript:\n\n${transcript(rec, Infinity, compact)}${roster}${sameCo}${self}${devil}${fc}\n\n` +
    'Write the final report in Markdown with exactly these sections, under 450 words in total:\n' +
    '## Verdict\n(2–4 sentences: the best overall answer, given the debate)\n' +
    '## Where they agree\n(bullets)\n' +
    '## Where they disagree\n(bullets, naming which seats hold which view)\n' +
    '## Strongest arguments\n(the strongest argument on each side and which seat made it)\n' +
    '## Who changed their mind\n(which seat changed position, from what to what, and why; or "No one changed position.")\n' +
    '## Confidence\n(High / Medium / Low, with one sentence explaining why. Rules: High ONLY if seats from different companies converged AND the key facts are verified. If a major disagreement is still open, or the fact-check found errors that matter, it must be Medium or Low.)' +
    (rec.rosterLog.length ? '\n## Roster notes\n(one or two lines on which models were replaced or left, and whether that affects the result)' : '');
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}

// ---------------------------------------------------------------- debate engine
const seatFromModel = (m, i) => ({
  idx: i, label: `Seat ${'ABCD'[i]}`, color: SEAT_COLORS[i],
  ref: ref(m), provider: m.provider, id: m.id, name: m.name, maker: m.maker,
  status: 'active', joinedRound: 1, replacing: null,
});
function applyModel(target, m) {
  Object.assign(target, { ref: ref(m), provider: m.provider, id: m.id, name: m.name, maker: m.maker });
}
function candidatesFor(rec, target) {
  const exclude = new Set(rec.failedRefs);
  const badProv = new Set(Object.entries(rec.providerFails || {}).filter(([, n]) => n >= 2).map(([p]) => p));
  const makers = new Set(), providers = {};
  for (const s of rec.seats) {
    if (s.status !== 'active' || s === target) continue;
    exclude.add(s.ref); makers.add(s.maker); providers[s.provider] = (providers[s.provider] || 0) + 1;
  }
  if (target.idx !== 'M' && rec.moderator) exclude.add(rec.moderator.ref);
  exclude.add(target.ref);
  const list = (target.idx === 'M' ? moderatorRank(exclude, makers, new Set([...rec.failedRefs, target.ref])) : rankModels({ exclude, makers, providers })).filter(m => !badProv.has(m.provider));
  // Last resort: let the moderator's model also take a seat.
  if (target.idx !== 'M' && rec.moderator && !rec.failedRefs.includes(rec.moderator.ref) && !list.some(m => !makers.has(m.maker))) {
    const mod = findModel(rec.moderator.ref);
    if (mod && !badProv.has(mod.provider) && !makers.has(mod.maker)) list.unshift(mod);
  }
  // For seats: which company already sits at the table (same-company replacements weaken the debate)
  if (target.idx !== 'M') for (const m of list) m.dupOf = makers.has(m.maker) ? rec.seats.find(x => x.status === 'active' && x !== target && x.maker === m.maker)?.label : null;
  return list;
}
const diverseOnly = (rec, list) => rec.diverse === false ? list : list.filter(m => !m.dupOf);
/** Companies holding more than one seat right now, e.g. ["Google ×3"]. */
function crowding(rec) {
  const n = {};
  for (const s of rec.seats) if (s.status === 'active') n[s.maker] = (n[s.maker] || 0) + 1;
  return Object.entries(n).filter(([, c]) => c > 1).map(([m, c]) => `${m} ×${c}`);
}

async function startDebate() {
  if (S.run) return toast('A debate is already running');
  const q = S.draft.trim();
  if (!q) return toast('Type a question or scenario first');
  if (!availableModels().length && !Object.values(S.settings.keys).some(Boolean)) { toast('Add at least one free API key or custom AI first'); return switchTab('settings'); }
  const btn = $('#startBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Checking which models are free…'; }
  if (catalogStale()) await refreshCatalog();
  const plan = planTable();
  const picked = plan.seats.map((m, i) => m && seatFromModel(m, i)).filter(Boolean);
  if (picked.length < 2) {
    if (btn) { btn.disabled = false; btn.textContent = 'Start debate'; }
    toast('Need at least 2 available free models. Check your keys in Settings.', 4000);
    return;
  }
  const rec = {
    id: uid(), createdAt: Date.now(), question: q,
    rounds: S.settings.rounds, words: LENGTHS[S.settings.length] || 250,
    devil: S.settings.devil && picked.length >= 3, autoReplace: S.settings.autoReplace, factCheck: S.settings.factCheck, diverse: S.settings.diverse, compact: S.settings.compact,
    seats: picked, devilIdx: picked[picked.length - 1].idx,
    moderator: plan.moderator ? { ...seatFromModel(plan.moderator, 0), idx: 'M', label: 'Moderator', color: MOD_COLOR } : null,
    notices: plan.notices, rosterLog: [], feed: [], summary: null, failedRefs: [], status: 'running',
  };
  S.draft = '';
  S.current = rec;
  await DB.put(rec);
  runDebate(rec);
}

async function startFollowUp(parent) {
  if (S.run) return toast('A debate is already running');
  const q = (S.followDraft || '').trim();
  if (!q) return toast('Type your follow-up question first');
  const btn = $('#followBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Checking the panel…'; }
  if (catalogStale()) await refreshCatalog();
  // Same panel where possible; a seat whose model is no longer available gets a new one.
  const notices = [], exclude = new Set(), makers = new Set(), prov = {};
  const seats = [];
  const keep = parent.seats.map(s => findModel(s.ref));
  keep.forEach(m => { if (m) { exclude.add(ref(m)); makers.add(m.maker); prov[m.provider] = (prov[m.provider] || 0) + 1; } });
  parent.seats.forEach((s, i) => {
    let m = keep[i];
    if (!m) {
      m = rankModels({ exclude, makers, providers: prov })[0];
      if (!m) return;
      exclude.add(ref(m)); makers.add(m.maker); prov[m.provider] = (prov[m.provider] || 0) + 1;
      notices.push(`${s.label}: ${s.name} isn't available right now, so ${m.name} takes its seat.`);
    }
    seats.push(seatFromModel(m, s.idx));
  });
  if (seats.length < 2) {
    if (btn) { btn.disabled = false; btn.textContent = 'Ask the panel'; }
    return toast('Not enough models are available right now. Try again later.', 4000);
  }
  let mod = parent.moderator && findModel(parent.moderator.ref);
  if (!mod || makers.has(mod.maker)) mod = moderatorRank(exclude, makers)[0] || mod || rankModels()[0];
  const rec = {
    id: uid(), createdAt: Date.now(), question: q,
    parentId: parent.id, parentQuestion: parent.question, context: buildContext(parent),
    rounds: parent.rounds, words: parent.words || LENGTHS[S.settings.length] || 250,
    devil: parent.devil && seats.length >= 3, autoReplace: S.settings.autoReplace, factCheck: S.settings.factCheck, diverse: S.settings.diverse, compact: S.settings.compact,
    seats, devilIdx: seats[seats.length - 1].idx,
    moderator: mod ? { ...seatFromModel(mod, 0), idx: 'M', label: 'Moderator', color: MOD_COLOR } : null,
    notices, rosterLog: [], feed: [], summary: null, failedRefs: [], status: 'running',
  };
  S.followDraft = null;
  S.current = rec;
  await DB.put(rec);
  window.scrollTo(0, 0);
  runDebate(rec);
}

async function runDebate(rec) {
  S.run = { rec, ctrl: new AbortController(), stopped: false };
  rec.status = 'running';
  wakeLock(true); render();
  try {
    const start = rec.feed.length + 1;
    for (let n = start; n <= rec.rounds; n++) {
      if (S.run.stopped) break;
      const active = rec.seats.filter(s => s.status === 'active');
      if (active.length < 2) {
        rec.notices.push(active.length === 1
          ? `Only ${active[0].label} is left, so there is no one to debate. Going straight to the summary.`
          : 'No models are left in the debate. Going straight to the summary.');
        break;
      }
      const round = { n, title: n === 1 ? 'Opening statements (blind)' : `Rebuttal ${n - 1}`, turns: [] };
      rec.feed.push(round);
      const prior = transcript(rec, n); // snapshot: everyone in this round sees the same history
      const priorShort = transcript(rec, n, true);
      const jobs = active.map(seat => {
        const turn = { id: uid(), seatIdx: seat.idx, label: seat.label, color: seat.color, text: '', status: 'streaming', notes: [] };
        round.turns.push(turn);
        const before = n >= 2 && rec.feed[n - 2]?.turns.find(t => t.seatIdx === seat.idx && t.status === 'done')?.text;
        const validate = before ? txt => similarity(txt, before) > 0.6 ? {
          note: `${seat.label} repeated its previous reply almost word for word, so it was asked to answer the new points instead.`,
          prompt: 'IMPORTANT: your reply repeated your previous one almost word for word. Do not repeat yourself. Respond specifically to what the other seats said in the most recent round, and update your position if their arguments warrant it.',
        } : null : null;
        return runTurn(rec, seat, turn, () => seatMessages(rec, seat, n, turn.compact ? priorShort : prior), n, { validate });
      });
      render();
      await Promise.all(jobs);
      await DB.put(rec);
    }
    if (!S.run.stopped && rec.factCheck) await runFactCheck(rec);
    if (!S.run.stopped) await runSummary(rec);
  } catch (e) {
    console.error(e);
    rec.notices.push('Unexpected error: ' + (e.message || e));
  } finally {
    rec.status = S.run?.stopped ? 'stopped' : 'done';
    S.run = null;
    wakeLock(false);
    document.title = 'MAGI';
    await DB.put(rec);
    render();
  }
}

// ---------------------------------------------------------------- live fact-check
const FC_COLOR = '#4fd1a5';
function factCheckers() {
  const out = [];
  if (S.settings.keys.google) {
    const gem = (S.catalog.providers.google?.models || []).filter(m => /^gemini/.test(m.id) && !benched(ref(m)) && !benched('search:' + ref(m)))
      .sort((a, b) => b.score - a.score).slice(0, 2);
    out.push(...gem.map(m => ({ provider: 'google', id: m.id, name: m.name + ' + Google Search', ref: 'search:' + ref(m) })));
  }
  if (S.settings.keys.groq) {
    for (const id of S.catalog.groqSearch || []) {
      const r = 'search:groq|' + id;
      if (!benched(r)) out.push({ provider: 'groq', id, name: prettyName(id) + ' (web search)', ref: r });
    }
  }
  return out;
}
function factCheckMessages(rec, checker) {
  const today = new Date().toDateString();
  const sources = checker.provider === 'google'
    ? 'Do not write URLs yourself; your sources are attached automatically.'
    : 'After each item, add the source as a Markdown link, e.g. [example.com](https://example.com/page).';
  const sys = `You are a careful fact-checker with live web search. Today is ${today}. Search the web before judging each claim. Never mark something confirmed without finding it. Check that each fact is still true TODAY, not just that it was true once: prefer sources from the last 12 months, watch for retired products and changed limits or prices, and if the newest source you can find is old, mark the claim ❓ and say so.`;
  const build = rec.kind === 'build';
  const material = build ? `The team's document:\n\n${currentDoc(rec)}` : `Debate transcript:\n\n${transcript(rec, Infinity)}`;
  const user = followCtx(rec) + `${build ? 'Task' : 'Question / scenario'}:\n"""\n${rec.question}\n"""\n\n${material}\n\n` +
    `Pick up to 6 FACTUAL claims from the ${build ? 'document' : 'debate'} that matter most for the ${build ? 'result' : 'answer'}, especially anything that changes over time ` +
    '(prices, free tiers, availability, limits, laws, dates, numbers, recent events). Ignore opinions and predictions. ' +
    'Search the web to check each one. Reply in Markdown, under 350 words:\n' +
    `## Fact-check\n- ✅ **Claim** (${build ? 'Step N' : 'Seat N'}): what you found\n- ❌ **Claim** (${build ? 'Step N' : 'Seat N'}): what is actually true now\n- ❓ **Claim** (${build ? 'Step N' : 'Seat N'}): could not verify, and why\n` +
    `**Bottom line:** one sentence on whether the ${build ? "document's" : "debate's"} key facts hold up.\n${sources}`;
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}
async function runFactCheck(rec) {
  if (!rec.feed.some(r => r.turns.some(t => t.status === 'done'))) return;
  if (catalogStale() || (S.settings.keys.groq && !S.catalog.groqSearch)) await refreshCatalog();
  const checkers = factCheckers();
  const fc = rec.factcheck = { id: 'factcheck', label: 'Fact-check', color: FC_COLOR, text: '', status: 'streaming', notes: [], errors: [], sources: [] };
  if (!checkers.length) {
    fc.status = 'skipped';
    fc.notes.push('Skipped: live fact-checking needs a Google or Groq key (and a model with web search that is not taking a break).');
    refresh(rec); return;
  }
  for (const c of checkers) {
    if (!S.run || S.run.stopped) { fc.status = 'stopped'; refresh(rec); return; }
    Object.assign(fc, { modelName: c.name, provider: c.provider, text: '', status: 'streaming', sources: [] });
    refresh(rec);
    try {
      const seen = new Set();
      const full = await chat(c, factCheckMessages(rec, c), d => { fc.text += d; patch(rec, fc); }, S.run.ctrl.signal, {
        search: true,
        onSource: src => { if (!seen.has(src.url)) { seen.add(src.url); fc.sources.push(src); } },
      });
      const clean = stripThink(full);
      if (!clean) { const e = new Error('The fact-checker returned an empty answer'); e.kind = 'empty'; throw e; }
      fc.text = clean; fc.status = 'done';
      refresh(rec); DB.put(rec).catch(() => {});
      return;
    } catch (err) {
      if (!S.run || S.run.stopped) { fc.status = 'stopped'; refresh(rec); return; }
      const f = classify(err);
      if (f.type !== 'auth' && f.type !== 'noplan') bench(c.ref, f);
      fc.errors.push(`${c.name}: ${f.detail}`);
      fc.notes.push(`${c.name} ${f.label}.`);
    }
  }
  fc.status = 'skipped';
  fc.notes.push('Fact-check skipped: no web-search model could finish it. The verdict is based on the debate alone.');
  refresh(rec); DB.put(rec).catch(() => {});
}

async function runSummary(rec) {
  const hasArgs = rec.feed.some(r => r.turns.some(t => t.status === 'done'));
  if (!hasArgs) { rec.notices.push('There were no arguments to summarize.'); return; }
  if (!rec.moderator) { rec.notices.push('No model was available to write the summary.'); return; }
  rec.moderator.status = 'active';
  rec.summary = { id: 'summary', label: 'Moderator', color: MOD_COLOR, text: '', status: 'streaming', notes: [] };
  render();
  const ok = await runTurn(rec, rec.moderator, rec.summary, () => moderatorMessages(rec, rec.summary.compact), 0, { temperature: 0.3 });
  const warn = ok && confidenceWarning(rec);
  if (warn) { rec.summary.notes.push(warn); refresh(rec); }
}
/** The moderator must not say "High" while its own report lists open disagreements or the fact-check found errors. */
function confidenceWarning(rec) {
  const t = rec.summary?.text || '';
  const conf = (t.match(/##\s*Confidence\s*\n+\s*[*_]*\s*(High|Medium|Low)/i) || [])[1];
  if (!conf || conf.toLowerCase() !== 'high') return null;
  const dis = (t.match(/##\s*Where they disagree\s*\n([\s\S]*?)(?=\n##|$)/i) || [])[1] || '';
  const bullets = (dis.match(/^\s*[-*•]\s+/gm) || []).length;
  const reasons = [];
  if (bullets >= 2) reasons.push(`its report lists ${bullets} open disagreements`);
  if (rec.factcheck?.status === 'done' && /❌/.test(rec.factcheck.text)) reasons.push('the fact-check found claims that were wrong');
  if (crowding(rec).length) reasons.push('several seats are from the same company');
  if (sameCompanyAsModerator(rec).length) reasons.push(`the moderator is from the same company as ${sameCompanyAsModerator(rec).join(' and ')}`);
  return reasons.length ? `⚠ The moderator rated confidence High, but ${reasons.join(', and ')}. Treat it as Medium at most.` : null;
}

/** Runs one model's turn. On failure: ask the user (or auto-replace if the toggle is on). */
async function runTurn(rec, target, turn, buildMsgs, n, opts = {}) {
  let autoTries = 0, quietRetries = 0, rateRetries = 0;
  const where = n ? `Round ${n}` : 'the summary';
  for (;;) {
    if (!S.run || S.run.stopped) { turn.status = 'stopped'; refresh(rec); return false; }
    Object.assign(turn, { modelName: target.name, provider: target.provider, ref: target.ref, text: '', status: 'streaming' });
    refresh(rec);
    const started = Date.now();
    try {
      const msgs = buildMsgs();
      if (turn.nudge) { const last = msgs[msgs.length - 1]; msgs[msgs.length - 1] = { ...last, content: last.content + '\n\n' + turn.nudge }; }
      const tctrl = new AbortController();
      const runSig = S.run.ctrl.signal, link = () => tctrl.abort();
      runSig.addEventListener('abort', link);
      S.turnCtrls.set(turn.id, tctrl); turn.thinking = false;
      let full;
      try {
        full = await chat(target, msgs, d => { turn.text += d; patch(rec, turn); }, tctrl.signal, {
          lowThinking: rec.compact && target.idx !== 'M',
          onThinking: () => { if (!turn.thinking) { turn.thinking = true; patch(rec, turn); } },
          ...opts,
        });
      } finally { runSig.removeEventListener('abort', link); S.turnCtrls.delete(turn.id); }
      const clean = stripThink(full);
      if (!clean) { const e = new Error('The model returned an empty answer'); e.kind = 'empty'; throw e; }
      // A reply that misses the brief (e.g. repeats itself word for word) gets one second chance with a clear instruction.
      const why = !turn.nudge && opts.validate?.(clean);
      if (why) { turn.nudge = why.prompt; turn.notes.push(why.note); continue; }
      turn.text = clean; turn.status = 'done';
      refresh(rec); DB.put(rec).catch(() => {});
      return true;
    } catch (err) {
      if (!S.run || S.run.stopped) { turn.status = 'stopped'; refresh(rec); return false; }
      if (turn.skipped) {
        // You tapped Skip: this seat sits out this turn only (the editor/moderator is set aside so "write now" picks another).
        turn.status = 'dropped'; turn.text = '';
        turn.notes.push(`Skipped by you: ${target.name} was taking too long.`);
        if (target.idx === 'M') { rec.failedRefs.push(target.ref); target.status = 'dropped'; }
        refresh(rec); DB.put(rec).catch(() => {});
        return false;
      }
      const f = classify(err);
      rec.providerFails = rec.providerFails || {};
      // Usage limits at OpenRouter and Mistral apply to the whole account, so one limit rules out the provider.
      const accountWide = f.type === 'limit' && f.daily && (target.provider === 'openrouter' || target.provider === 'mistral');
      rec.providerFails[target.provider] = (rec.providerFails[target.provider] || 0) + (accountWide || ['auth', 'noplan', 'network'].includes(f.type) ? 2 : 1);
      // iPhone pauses web apps in the background, which kills open requests. Quietly retry those.
      if ((f.type === 'network' || f.type === 'timeout') && S.lastHidden >= started && quietRetries < 2) {
        quietRetries++; await waitVisible(); continue;
      }
      // Request too big for this model's free limit: shorten the transcript and try the same model again.
      if (f.type === 'toolarge' && !turn.compact) {
        turn.compact = true;
        turn.notes.push(`${target.name}'s free limit couldn't fit the full transcript, so it got a shortened one.`);
        continue;
      }
      // A short rate limit (too many requests per second/minute): wait a moment and try the same model again.
      if (((f.type === 'limit' && !f.daily) || f.type === 'busy' || (f.type === 'toolarge' && err.status === 429)) && rateRetries < 2) {
        rateRetries++;
        turn.text = ''; turn.status = 'streaming'; patch(rec, turn);
        await new Promise(r => setTimeout(r, 4000 * rateRetries));
        continue;
      }
      turn.status = 'waiting'; refresh(rec);
      let d;
      if (rec.autoReplace) {
        // Only well-known models are brought in automatically; obscure ones tend to hang or fail.
        const cand = autoTries++ < 4 ? (target.idx === 'M' ? candidatesFor(rec, target) : diverseOnly(rec, candidatesFor(rec, target))).filter(m => m.score >= 60)[0] : null;
        d = cand ? { action: 'replace', model: cand, auto: true } : { action: 'drop', auto: true };
      } else {
        d = await askUser(rec, target, where, f);
      }
      if (d.action === 'stop' || !S.run || S.run.stopped) { turn.status = 'stopped'; refresh(rec); return false; }
      if (d.action === 'retry') { turn.notes.push(`${target.name} ${f.label}. Trying again.`); (turn.errors = turn.errors || []).push(`${target.name}: ${f.detail}`); continue; }
      rec.failedRefs.push(target.ref);
      if (f.type !== 'auth' && f.type !== 'noplan') bench(target.ref, f);
      (turn.errors = turn.errors || []).push(`${target.name}: ${f.detail}`);
      if (d.action === 'replace') {
        const old = target.name;
        applyModel(target, d.model);
        if (n) { target.joinedRound = n; target.replacing = old; }
        const msg = `${old} ${f.label}. ${d.auto ? 'Automatically replaced' : 'Replaced'} by ${d.model.name} (${prov(d.model.provider).short}).`;
        turn.notes.push(msg);
        rec.rosterLog.push(`${n ? where : 'Summary'}: ${target.label}: ${msg}`);
        continue;
      }
      const msg = target.idx === 'M'
        ? `${target.name} ${f.label}. Summary skipped${d.auto ? ' (no free replacement available)' : ''}.`
        : `${target.name} ${f.label}. Left ${rec.kind === 'build' ? 'the team' : 'the debate'}${d.auto ? autoDropReason(rec, target) : ''}; the remaining models continue.`;
      turn.notes.push(msg);
      rec.rosterLog.push(`${n ? where : 'Summary'}: ${target.label}: ${msg}`);
      target.status = 'dropped'; turn.status = 'dropped';
      refresh(rec); DB.put(rec).catch(() => {});
      return false;
    }
  }
}

function autoDropReason(rec, target) {
  const all = candidatesFor(rec, target);
  if (!all.length) return ' (no free replacement available)';
  const pool = rec.diverse === false ? all : all.filter(m => !m.dupOf);
  if (pool.length) return ' (the only free replacements were little-known models that often fail or hang)';
  return ' (the only free replacements were from companies already at the table)';
}
/** Share of 4-word phrases two texts have in common (0–1). */
function similarity(a, b) {
  const grams = t => {
    const w = t.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean), out = new Set();
    for (let i = 0; i + 4 <= w.length; i++) out.add(w.slice(i, i + 4).join(' '));
    return out;
  };
  const A = grams(a), B = grams(b);
  if (!A.size || !B.size) return 0;
  let n = 0; for (const g of A) if (B.has(g)) n++;
  return n / Math.min(A.size, B.size);
}

function waitVisible() {
  if (!document.hidden) return new Promise(r => setTimeout(r, 800));
  return new Promise(r => {
    const h = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', h); setTimeout(r, 800); } };
    document.addEventListener('visibilitychange', h);
  });
}

function stopDebate() {
  if (!S.run) return;
  S.run.stopped = true;
  S.run.ctrl.abort();
  if (S.modalResolve) { S.modalResolve({ action: 'stop' }); }
}

async function summarizeNow(rec) {
  if (S.run) return toast('A debate is already running');
  S.run = { rec, ctrl: new AbortController(), stopped: false };
  rec.status = 'running'; wakeLock(true); render();
  try {
    if (catalogStale()) await refreshCatalog();
    if (!rec.moderator || rec.moderator.status === 'dropped') {
      const m = moderatorRank(new Set(rec.seats.map(x => x.ref)), new Set(rec.seats.filter(x => x.status === 'active').map(x => x.maker)), new Set(rec.failedRefs))[0];
      if (m) rec.moderator = { ...seatFromModel(m, 0), idx: 'M', label: 'Moderator', color: MOD_COLOR };
    }
    await runSummary(rec);
  } finally {
    rec.status = S.run?.stopped ? 'stopped' : 'done';
    S.run = null; wakeLock(false); document.title = 'MAGI';
    await DB.put(rec); render();
  }
}

// ---------------------------------------------------------------- build track
// After a debate (or straight from an idea), the panel writes ONE document together:
// seat by seat, each rewrites the whole thing, then everyone reviews it, then the editor (moderator) finalizes it.
const DOC_WORDS = { short: 800, normal: 1500, long: 2500 };
const BUILD_PRESETS = [
  ['Deployment guide', 'Write a step-by-step deployment guide for this, from zero to live, for a beginner. Include every sign-up, setting and command.'],
  ['Project plan', 'Write a project plan: phases, tasks, time estimates, costs, and the first week in detail.'],
  ['Checklist', 'Turn this into a practical, ordered checklist I can work through.'],
  ['Starter code', 'Write the starter code and files for this, plus setup and run instructions.'],
];
const wc = t => (String(t || '').match(/\S+/g) || []).length;
const DOC_MARK = /^\s*[*_#]*\s*={3,}\s*DOCUMENT\s*={3,}\s*[*_]*\s*$/mi;
const NOTES_MARK = /^\s*[*_#]*\s*={3,}\s*NOTES\s*={3,}\s*[*_]*\s*$/mi;
function unwrapFence(t) {
  const m = t.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i);
  return m ? m[1] : t;
}
/** The document part of a reply (after ===DOCUMENT===, before ===NOTES===). */
function docOf(text) {
  const t = stripThink(text);
  const parts = t.split(DOC_MARK);
  const doc = parts.length > 1 ? parts.slice(1).join('\n') : t.replace(/^\s*CHANGES:[\s\S]*?\n\s*\n(?=#)/i, '');
  return unwrapFence(doc.split(NOTES_MARK)[0].trim()).trim();
}
function changesOf(text) {
  const parts = stripThink(text).split(DOC_MARK);
  return parts.length > 1 ? parts[0].replace(/^\s*[*_]*CHANGES:?[*_]*\s*/i, '').trim().slice(0, 700) : '';
}
function notesOf(text) {
  const parts = stripThink(text).split(NOTES_MARK);
  return parts.length > 1 ? parts.slice(1).join('\n').trim() : '';
}
const passTurns = rec => rec.feed.filter(r => r.kind === 'pass').flatMap(r => r.turns);
function currentDoc(rec) {
  const t = passTurns(rec).filter(x => x.status === 'done' && x.doc).pop();
  return t ? t.doc : '';
}
function currentAuthor(rec) {
  const t = passTurns(rec).filter(x => x.status === 'done' && x.doc).pop();
  return t ? `version ${t.version}, by ${t.label}` : '';
}

/** Same panel as a debate where possible; a seat whose model is gone gets a new one. Moderator from another company. */
function pickPanel(parent) {
  const notices = [], exclude = new Set(), makers = new Set(), prov = {}, seats = [];
  const keep = parent.seats.map(s => findModel(s.ref));
  keep.forEach(m => { if (m) { exclude.add(ref(m)); makers.add(m.maker); prov[m.provider] = (prov[m.provider] || 0) + 1; } });
  parent.seats.forEach((s, i) => {
    let m = keep[i];
    if (!m) {
      m = rankModels({ exclude, makers, providers: prov })[0];
      if (!m) return;
      exclude.add(ref(m)); makers.add(m.maker); prov[m.provider] = (prov[m.provider] || 0) + 1;
      notices.push(`${s.label}: ${s.name} isn't available right now, so ${m.name} takes its seat.`);
    }
    seats.push(seatFromModel(m, s.idx));
  });
  let mod = parent.moderator && findModel(parent.moderator.ref);
  if (!mod || makers.has(mod.maker)) mod = moderatorRank(exclude, makers)[0] || mod || null;
  return { seats, notices, mod };
}
const modelScore = s => findModel(s.ref)?.score ?? scoreOf(s.id);
/** Who writes first: the seat the debate's verdict backed (else the strongest); the strongest model edits last. */
function buildOrder(rec, parent) {
  const seats = rec.seats.filter(s => s.status === 'active');
  const verdict = ((parent?.summary?.text || '').match(/##\s*Verdict\s*\n([\s\S]*?)(?=\n##|$)/i) || [])[1] || '';
  const mentions = s => (verdict.match(new RegExp(s.label.replace(' ', '\\s+') + '\\b', 'g')) || []).length;
  let first = seats.slice().sort((a, b) => mentions(b) - mentions(a))[0];
  if (!first || !mentions(first)) first = seats.slice().sort((a, b) => modelScore(b) - modelScore(a))[0];
  const rest = seats.filter(s => s !== first).sort((a, b) => modelScore(a) - modelScore(b));
  return [first, ...rest].map(s => s.idx);
}

function buildSys(rec, seat) {
  const red = rec.devil && seat.idx === rec.devilIdx;
  return [
    `You are ${seat.label}, one of several AI models from different companies working as a team to produce ONE practical document that a person will actually follow.`,
    dateNote(),
    'Rules:',
    '- Be concrete and correct: exact steps, exact commands, real menu names and settings. Never invent APIs, flags, prices or limits. If you are not sure something is current, keep it but mark it "⚠ Verify:".',
    '- Write for the person following it: say where each step happens (which website, app or terminal) and how they can tell it worked.',
    '- Number the main steps. Use headings and bullets. No tables.',
    '- When the document includes files, put each file in its own fenced code block, with its path on the line right before it, like: File: `src/index.js`',
    `- Keep the prose under about ${DOC_WORDS[rec.length] || 1500} words (code and files don't count). No filler.`,
    red ? '- SPECIAL ROLE: you are the red team. Hunt for what would break: missing steps, wrong or outdated commands, hidden costs, security holes, things a beginner would get stuck on. Fix them in your version and list them under CHANGES.' : '',
  ].filter(Boolean).join('\n');
}
function buildIntro(rec, compact) {
  const ctx = rec.context && !compact ? `Background: this builds on an earlier MAGI debate.\n\n${rec.context}\n\n---\n\n` : '';
  return ctx + `TASK:\n"""\n${rec.question}\n"""\n\n`;
}
function buildMessages(rec, seat, compact) {
  const doc = currentDoc(rec);
  let user = buildIntro(rec, compact);
  if (!doc) {
    user += 'You write the first draft. Reply in exactly this format:\nCHANGES:\n- First draft.\n===DOCUMENT===\n(the complete document in Markdown)';
  } else {
    const log = compact ? '' : passTurns(rec).filter(t => t.status === 'done' && t.changes).slice(-6)
      .map(t => `- v${t.version} (${t.label}): ${t.changes.replace(/\s+/g, ' ').slice(0, 300)}`).join('\n');
    user += `CURRENT DOCUMENT (${currentAuthor(rec)}):\n<<<\n${doc}\n>>>\n\n` + (log ? `Change notes so far:\n${log}\n\n` : '') +
      'Your turn: review it critically and write an improved version. Fix errors and outdated facts, fill gaps, correct commands, improve the order, cut fluff. ' +
      'Keep everything that is good: do not drop steps, sections or files unless they are wrong. ' +
      'Reply in exactly this format:\nCHANGES:\n- (3–6 bullets: what you changed and why; name problems you found)\n===DOCUMENT===\n(the COMPLETE updated document, not a list of edits)';
  }
  return [{ role: 'system', content: buildSys(rec, seat) }, { role: 'user', content: user }];
}
function reviewMessages(rec, seat, compact) {
  const user = buildIntro(rec, compact) + `FINAL DRAFT (${currentAuthor(rec)}):\n<<<\n${currentDoc(rec)}\n>>>\n\n` +
    'Final review. Do NOT rewrite it. Review it as if you had to follow it tomorrow. Reply in Markdown, under 300 words:\n' +
    '## Blockers\n(anything that would make it fail, each with the exact fix; or "None")\n' +
    '## Fixes\n(smaller mistakes, missing steps, outdated facts, each with the exact fix; or "None")\n' +
    '## Score\nN/10, one sentence why.';
  return [{ role: 'system', content: buildSys(rec, seat) }, { role: 'user', content: user }];
}
function editorMessages(rec, compact) {
  const reviews = (rec.feed.find(r => r.kind === 'review')?.turns || []).filter(t => t.status === 'done')
    .map(t => `### ${t.label}\n${t.text}`).join('\n\n');
  const fc = rec.factcheck?.status === 'done' ? `\n\nLIVE WEB FACT-CHECK of the draft (trust it over the draft):\n${rec.factcheck.text}` : '';
  const sys = `You are the editor. You did not write the drafts. ${dateNote()} Produce the final, clean version of the team's document. ` +
    'Keep its format: numbered steps, headings, no tables, and "File: `path`" on the line before each file\'s code block.';
  const user = buildIntro(rec, compact) + `LATEST DRAFT (${currentAuthor(rec)}):\n<<<\n${currentDoc(rec)}\n>>>\n\n` +
    (reviews ? `THE TEAM'S REVIEWS:\n\n${reviews}` : '(No reviews were written.)') + fc + '\n\n' +
    'Instructions: apply every blocker fix, and every other fix that is clearly correct, raised by 2 or more reviewers, or confirmed by the fact-check. ' +
    'Correct anything the fact-check proved wrong. Do not add untested extras. Do not mention seats or reviewers inside the document. ' +
    (rec.factcheck?.status === 'done' ? '' : 'No live fact-check was run, so do NOT claim anything was "verified" or "confirmed", and do not rate confidence High. ') + '\n' +
    'Reply in exactly this format:\n===DOCUMENT===\n(the final complete document in Markdown)\n===NOTES===\n' +
    '## Open issues\n(bullets: disagreements that remain and anything the person must verify, naming seats; or "None")\n' +
    '## Confidence\nHigh / Medium / Low, with one sentence why. High only if no blockers remain and the reviewers scored it 8/10 or more on average.';
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}
function scoreOfReview(t) {
  const sec = (t.match(/##\s*Score[\s\S]*$/i) || [t])[0];
  const m = sec.match(/(\d+(?:\.\d+)?)\s*\/\s*10/);
  return m ? Number(m[1]) : null;
}

async function startBuild(parent) {
  if (S.run) return toast('Something is already running');
  const q = (parent ? S.buildDraft || '' : S.draft).trim();
  if (!q) return toast(parent ? 'Type what the team should build first' : 'Describe your idea and what to build first');
  if (!availableModels().length && !Object.values(S.settings.keys).some(Boolean)) { toast('Add at least one free API key or custom AI first'); return switchTab('settings'); }
  const btn = $(parent ? '#buildBtn' : '#startBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Checking which models are free…'; }
  if (catalogStale()) await refreshCatalog();
  let seats, notices, mod;
  if (parent) ({ seats, notices, mod } = pickPanel(parent));
  else { const plan = planTable(); seats = plan.seats.map((m, i) => m && seatFromModel(m, i)).filter(Boolean); notices = plan.notices; mod = plan.moderator; }
  if (seats.length < 2) {
    if (btn) { btn.disabled = false; btn.textContent = parent ? 'Start build' : 'Start build'; }
    return toast('Need at least 2 available free models. Check your keys in Settings.', 4000);
  }
  const rec = {
    id: uid(), createdAt: Date.now(), kind: 'build', question: q,
    parentId: parent?.id || null, parentQuestion: parent?.question || '', context: parent ? buildContext(parent) : '',
    rounds: parent ? parent.rounds : S.settings.rounds, length: S.settings.length,
    devil: S.settings.devil && seats.length >= 3, autoReplace: S.settings.autoReplace, factCheck: S.settings.factCheck, diverse: S.settings.diverse, compact: false,
    seats, moderator: mod ? { ...seatFromModel(mod, 0), idx: 'M', label: 'Editor', color: MOD_COLOR } : null,
    notices, rosterLog: [], feed: [], summary: null, failedRefs: [], status: 'running', version: 0, checks: {},
  };
  rec.order = buildOrder(rec, parent);
  rec.devilIdx = rec.devil ? rec.order[Math.min(1, rec.order.length - 1)] : null;
  if (parent) S.buildDraft = null; else S.draft = '';
  S.current = rec; S.open.clear(); S.checklist = false;
  await DB.put(rec);
  window.scrollTo(0, 0);
  runBuild(rec);
}

async function runBuild(rec) {
  S.run = { rec, ctrl: new AbortController(), stopped: false };
  rec.status = 'running'; wakeLock(true); render();
  try {
    const laps = Math.max(1, rec.rounds - 1);
    for (let lap = rec.feed.filter(r => r.kind === 'pass').length + 1; lap <= laps && !S.run.stopped; lap++) {
      const round = { n: lap, kind: 'pass', title: lap === 1 ? 'Draft and rewrites' : `Rewrite lap ${lap}`, turns: [] };
      rec.feed.push(round);
      for (const idx of rec.order) {
        if (S.run.stopped) break;
        const seat = rec.seats.find(s => s.idx === idx);
        if (!seat || seat.status !== 'active') continue;
        const prev = currentDoc(rec);
        const turn = { id: uid(), seatIdx: seat.idx, label: seat.label, color: seat.color, text: '', status: 'streaming', notes: [] };
        round.turns.push(turn); render();
        const validate = txt => {
          const d = docOf(txt);
          if (!prev && wc(d) < 60) return { note: `${seat.label}'s draft was too short, so it was asked for a complete one.`, prompt: 'IMPORTANT: your draft was too short or missing. Write the complete document after the ===DOCUMENT=== line.' };
          if (prev && wc(d) < wc(prev) * 0.55) return {
            note: `${seat.label}'s version was much shorter than the one before it, so it was asked for the complete document.`,
            prompt: `IMPORTANT: your version had ${wc(d)} words but the current document has ${wc(prev)}. Output the COMPLETE updated document after ===DOCUMENT===, keeping every good step, section and file. Do not summarize or shorten it.`,
          };
          return null;
        };
        const ok = await runTurn(rec, seat, turn, () => buildMessages(rec, seat, turn.compact), lap, { validate });
        if (ok) {
          const d = docOf(turn.text);
          if (prev && wc(d) < wc(prev) * 0.55) turn.notes.push('This version dropped too much of the document, so the team kept working from the previous version.');
          else { turn.doc = d; turn.changes = changesOf(turn.text); turn.version = ++rec.version; }
        }
        await DB.put(rec);
      }
    }
    if (!S.run.stopped && !currentDoc(rec)) { rec.notices.push('No model managed to write a draft, so there is nothing to finalize.'); return; }
    if (!S.run.stopped) {
      const active = rec.seats.filter(s => s.status === 'active');
      const round = { n: laps + 1, kind: 'review', title: 'Final review (everyone at once)', turns: [] };
      rec.feed.push(round);
      const jobs = active.map(seat => {
        const turn = { id: uid(), seatIdx: seat.idx, label: seat.label, color: seat.color, text: '', status: 'streaming', notes: [] };
        round.turns.push(turn);
        return runTurn(rec, seat, turn, () => reviewMessages(rec, seat, turn.compact), laps + 1);
      });
      render();
      await Promise.all(jobs);
      await DB.put(rec);
    }
    if (!S.run.stopped && rec.factCheck) await runFactCheck(rec);
    if (!S.run.stopped) await runFinal(rec);
  } catch (e) {
    console.error(e);
    rec.notices.push('Unexpected error: ' + (e.message || e));
  } finally {
    rec.status = S.run?.stopped ? 'stopped' : 'done';
    S.run = null; wakeLock(false); document.title = 'MAGI';
    await DB.put(rec); render();
  }
}
async function runFinal(rec) {
  if (!rec.moderator) { rec.notices.push('No model was available to write the final version. The latest draft is below.'); return; }
  rec.moderator.status = 'active';
  rec.summary = { id: 'summary', label: 'Editor', color: MOD_COLOR, text: '', status: 'streaming', notes: [] };
  render();
  const before = currentDoc(rec);
  const ok = await runTurn(rec, rec.moderator, rec.summary, () => editorMessages(rec, rec.summary.compact), 0, {
    temperature: 0.3,
    validate: txt => wc(docOf(txt)) < wc(before) * 0.55 ? {
      note: 'The editor\'s version was much shorter than the draft, so it was asked for the complete document.',
      prompt: `IMPORTANT: your final document had ${wc(docOf(txt))} words but the draft has ${wc(before)}. Output the COMPLETE final document after ===DOCUMENT===. Do not summarize it.`,
    } : null,
  });
  if (ok) {
    rec.finalDoc = docOf(rec.summary.text);
    rec.finalNotes = notesOf(rec.summary.text);
    if (/##\s*Confidence\s*\n+\s*[*_]*\s*High/i.test(rec.finalNotes) && rec.factcheck?.status !== 'done')
      rec.summary.notes.push('⚠ The editor rated confidence High, but no live fact-check was run, so nothing was actually verified. Treat it as Medium.');
    if (wc(rec.finalDoc) < wc(before) * 0.55) { rec.finalDoc = before; rec.summary.notes.push("The editor's version dropped too much, so the team's latest draft is shown instead."); }
  }
}
async function finishBuildNow(rec) {
  if (S.run) return toast('Something is already running');
  S.run = { rec, ctrl: new AbortController(), stopped: false };
  rec.status = 'running'; wakeLock(true); render();
  try {
    if (catalogStale()) await refreshCatalog();
    if (!rec.moderator || rec.moderator.status === 'dropped') {
      const m = moderatorRank(new Set(rec.seats.map(x => x.ref)), new Set(rec.seats.filter(x => x.status === 'active').map(x => x.maker)), new Set(rec.failedRefs))[0];
      if (m) rec.moderator = { ...seatFromModel(m, 0), idx: 'M', label: 'Editor', color: MOD_COLOR };
    }
    await runFinal(rec);
  } finally {
    rec.status = S.run?.stopped ? 'stopped' : 'done';
    S.run = null; wakeLock(false); document.title = 'MAGI';
    await DB.put(rec); render();
  }
}

// ---- getting the result out
const finalDocOf = rec => rec.finalDoc || currentDoc(rec);
/** Files in the document: a "File: path" line followed by a fenced code block. */
function filesOf(doc) {
  const lines = String(doc || '').split('\n'), files = [];
  const fileLine = /^\s*(?:[-*]\s*)?(?:#{1,6}\s*)?[*_]*\s*(?:File|Filename|Path)\s*[*_]*\s*:\s*[*_]*\s*`?([^`*\s][^`*]*?)`?\s*[*_]*\s*$/i;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(fileLine);
    if (!m) continue;
    let j = i + 1;
    while (j < lines.length && !lines[j].trim() && j - i < 3) j++;
    const open = lines[j]?.match(/^(\s*)```/);
    if (!open) continue;
    const indent = open[1].length, body = [];
    for (j = j + 1; j < lines.length && !/^\s*```\s*$/.test(lines[j]); j++) body.push(lines[j].slice(Math.min(indent, lines[j].search(/\S|$/))));
    const path = m[1].trim().replace(/^\.?\/+/, '').replace(/\.\.\//g, '');
    if (path && /[\w-]/.test(path)) files.push({ path, text: body.join('\n') + '\n' });
    i = j;
  }
  const seen = new Map(); for (const f of files) seen.set(f.path, f); // a later version of the same file wins
  return [...seen.values()];
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
/** A plain (uncompressed) .zip file. */
function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.path), data = enc.encode(f.text), crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true);
    h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(h, name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true); c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true);
    c.setUint32(42, off, true);
    central.push(c, name);
    off += 30 + name.length + data.length;
  }
  const size = central.reduce((n, x) => n + (x.byteLength ?? x.length), 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, e], { type: 'application/zip' });
}
const slug = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'magi-build';
async function shareFile(file, title) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function copyText(text, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(`${what} ✓`); }
  catch { toast('Copy failed: your browser blocked the clipboard'); }
}
function buildMarkdown(rec) {
  let out = `# ${rec.question}\n\n_${fmtDate(rec.createdAt)} · built by the MAGI team_\n\n${finalDocOf(rec)}\n`;
  if (rec.finalNotes) out += `\n---\n\n${rec.finalNotes}\n`;
  return out;
}
function buildPrompt(rec) {
  const cut = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);
  return `I want you to build the project below. A team of AI models planned it in an app called MAGI${rec.parentId ? ', after debating the idea' : ''}.\n\n` +
    `## Goal\n${rec.question}\n\n` +
    (rec.context ? `## Background (the debate's conclusion)\n${cut(rec.context, 2500)}\n\n` : '') +
    `## The plan\n${finalDocOf(rec)}\n\n` +
    (rec.finalNotes ? `## Open issues from the team\n${rec.finalNotes}\n\n` : '') +
    '## How to work\n- Follow the plan step by step, but fix anything that is wrong or out of date: check current documentation for versions, prices and limits.\n' +
    '- Ask me before anything that costs money, needs my accounts or passwords, or cannot be undone.\n' +
    '- Tell me exactly what I have to do myself (sign-ups, keys, settings), and when.\n' +
    '- Keep a short checklist of what is done and what is next.\n';
}
function printDoc(rec) {
  let el = $('#print');
  if (!el) { el = document.createElement('div'); el.id = 'print'; document.body.appendChild(el); }
  el.innerHTML = `<h1>${esc(rec.question)}</h1><p><i>${esc(fmtDate(rec.createdAt))} · built by the MAGI team</i></p>${md(finalDocOf(rec))}${rec.finalNotes ? '<hr>' + md(rec.finalNotes) : ''}`;
  setTimeout(() => window.print(), 50);
}
function buildShare(rec) {
  const text = buildMarkdown(rec);
  const el = $('#modal');
  el.innerHTML = `<div class="sheet"><h3>Share or export</h3><div class="stack">
    <button class="btn block" data-s="file">Share as a Markdown file…</button>
    <button class="btn block" data-s="text">Share as text…</button>
    <button class="btn block" data-s="pdf">Save as PDF (print)…</button>
    <button class="btn block" data-s="full">Share everything (with all drafts)…</button>
    <button class="btn block danger" data-s="delete">Delete this build</button>
    <button class="btn block" data-s="close">Cancel</button></div>
    <p class="small muted">For PDF: in the print screen tap Share (or pinch out on the preview), then Save to Files.</p></div>`;
  el.classList.remove('hidden');
  el.onclick = async e => {
    const b = e.target.closest('[data-s]'); if (!b && e.target !== el) return;
    const a = b ? b.dataset.s : 'close';
    el.classList.add('hidden');
    if (a === 'file') await shareFile(new File([text], slug(rec.question) + '.md', { type: 'text/markdown' }), 'MAGI build');
    else if (a === 'text') { try { await navigator.share({ title: 'MAGI build', text }); } catch (er) { if (er.name !== 'AbortError') copyText(text); } }
    else if (a === 'pdf') printDoc(rec);
    else if (a === 'full') { try { await navigator.share({ title: 'MAGI build', text: text + '\n\n---\n\n# How the team got there\n\n' + debateMarkdown(rec) }); } catch (er) { if (er.name !== 'AbortError') copyText(text); } }
    else if (a === 'delete' && confirm('Delete this build?')) { await DB.del(rec.id); S.current = null; toast('Deleted'); render(); }
  };
}
async function downloadFiles(rec) {
  const files = filesOf(finalDocOf(rec));
  if (!files.length) return toast('This build has no files');
  if (!files.some(f => f.path.toLowerCase() === 'guide.md')) files.push({ path: 'GUIDE.md', text: buildMarkdown(rec) });
  await shareFile(new File([makeZip(files)], slug(rec.question) + '.zip', { type: 'application/zip' }), 'MAGI build files');
}

// ---- screens
function buildPresetsHTML(target) {
  return `<div class="row wrap" style="margin-top:8px">${BUILD_PRESETS.map(([l], i) => `<button class="btn sm" data-bpreset="${i}" data-for="${target}">${esc(l)}</button>`).join('')}</div>`;
}
function buildHTML(rec) {
  const running = S.run && S.run.rec === rec;
  const laps = Math.max(1, rec.rounds - 1);
  let h = `<div class="card qcard"><div class="small muted">${fmtDate(rec.createdAt)} · 🛠 build · ${laps} rewrite lap${laps > 1 ? 's' : ''} + review${rec.devil ? ' · red team' : ''}</div>
    ${rec.parentId ? `<button class="btn sm" data-open="${rec.parentId}" style="margin:6px 0">↩ Built from: ${esc(rec.parentQuestion.length > 60 ? rec.parentQuestion.slice(0, 60) + '…' : rec.parentQuestion)}</button>` : ''}
    <div class="q">${esc(rec.question)}</div>
    <div class="chips">${(rec.order || rec.seats.map(s => s.idx)).map(i => rec.seats.find(s => s.idx === i)).filter(Boolean).map((s, k) => `<span class="chip ${s.status === 'dropped' ? 'dropped' : ''}" style="--c:${s.color}"><span class="dot"></span>${k + 1}. ${esc(s.label)}: ${esc(s.name)}${rec.devil && s.idx === rec.devilIdx ? ' (red team)' : ''}</span>`).join('')}
    ${rec.moderator ? `<span class="chip" style="--c:${MOD_COLOR}"><span class="dot"></span>Editor: ${esc(rec.moderator.name)}</span>` : ''}</div></div>`;
  for (const n of rec.notices) h += `<div class="notice">⚠ ${esc(n)}</div>`;
  const s = rec.summary, doc = finalDocOf(rec);
  const finished = s?.status === 'done' && rec.finalDoc;
  if (finished || (!running && doc)) {
    const files = filesOf(doc);
    const reviews = (rec.feed.find(r => r.kind === 'review')?.turns || []).filter(t => t.status === 'done');
    const scores = reviews.map(t => scoreOfReview(t.text)).filter(x => x != null);
    h += `<section class="final" data-turn="summary"><div class="vh">🛠 ${finished ? 'FINAL BUILD' : 'LATEST DRAFT'} <span class="model">${esc(finished ? s.modelName || '' : currentAuthor(rec))}</span></div>
      ${(s?.notes || []).map(n => `<div class="note">${esc(n)}</div>`).join('')}
      <div class="toolbar">
        <button class="btn sm" data-act="bCopy">Copy</button>
        <button class="btn sm" data-act="bShare">Share / PDF</button>
        <button class="btn sm${S.checklist ? ' on' : ''}" data-act="bChecklist">☑ Checklist <span id="chkProg"></span></button>
        ${files.length ? `<button class="btn sm" data-act="bZip">⬇ Files (${files.length})</button>` : ''}
        <button class="btn sm" data-act="bPrompt">🤖 Build prompt</button>
        <button class="btn sm" data-act="bGitHub">📤 Send to GitHub</button>
      </div>
      ${(rec.sent || []).length ? `<div class="small muted" style="margin:4px 0">Sent to GitHub: ${rec.sent.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.repo)}${x.pr ? ' #' + x.pr : ''}</a>${x.site ? ` (<a href="${esc(x.site)}" target="_blank" rel="noopener">site</a>)` : ''}`).join(' · ')}</div>` : ''}
      <div class="body doc${S.checklist ? ' checklist' : ''}">${md(doc)}</div></section>`;
    if (rec.finalNotes || scores.length) {
      h += `<section class="verdict" data-turn="notes"><div class="vh">◎ OPEN ISSUES & CONFIDENCE</div>
        ${scores.length ? `<p class="small muted">Reviewers' scores: ${scores.join(', ')} (average ${(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)}/10)</p>` : ''}
        <div class="body${clampCls('notes', 'tall')}">${md(rec.finalNotes || '')}</div>${rec.finalNotes ? moreHTML('notes') : ''}</section>`;
    }
  } else if (s) {
    h += `<section class="verdict" data-turn="summary"><div class="vh">🛠 FINAL BUILD <span class="model">${esc(s.modelName || '')} ${statusHTML(s)}</span>${s.status === 'streaming' && S.run ? `<button class="btn sm skip" data-skip="summary">⏭ Skip</button>` : ''}</div>
      ${s.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}${errorsHTML(s)}
      <div class="body${clampCls('summary', 'tall')}">${bodyHTML(s)}</div>${moreHTML('summary')}</section>`;
  }
  h += factCheckHTML(rec);
  const actions = [];
  if (!running) {
    if (!finished && currentDoc(rec)) actions.push(`<button class="btn" data-act="finishBuild">Write final version now</button>`);
    actions.push(`<button class="btn" data-act="newDebate">New</button>`);
    actions.push(`<button class="btn" data-act="toggleAll">${S.open.size ? 'Collapse all' : 'Expand all'}</button>`);
    actions.push(`<button class="btn" data-act="reask">Build again</button>`);
  }
  if (actions.length) h += `<div class="actions">${actions.join('')}</div>`;
  if (rec.feed.length) h += `<div class="round-h" style="margin-top:18px">How the team got there</div>`;
  for (const r of rec.feed) {
    h += `<div class="round-h">${r.kind === 'review' ? 'Review' : 'Lap ' + r.n} · ${esc(r.title)}</div>`;
    h += r.turns.map(t => turnHTML(t.version ? { ...t, label: `${t.label} · v${t.version}` } : t)).join('');
  }
  if (running) h += `<div class="sticky-actions"><button class="btn danger" data-act="stop">■ Stop build</button></div>`;
  return h;
}
/** After each render: copy buttons on code blocks, tick boxes in checklist mode. */
function decorate() {
  document.querySelectorAll('#main .body pre').forEach(pre => {
    if (pre.querySelector('.copycode')) return;
    pre.insertAdjacentHTML('afterbegin', '<button class="copycode" data-copycode="1">Copy</button>');
  });
  const rec = S.current;
  if (rec?.kind !== 'build' || !S.checklist) return;
  const items = document.querySelectorAll('#main .final .doc li');
  let done = 0;
  items.forEach((li, i) => {
    const on = !!rec.checks?.[i]; if (on) done++;
    li.classList.toggle('done', on);
    li.insertAdjacentHTML('afterbegin', `<input type="checkbox" class="chk" data-chk="${i}"${on ? ' checked' : ''}>`);
  });
  const p = $('#chkProg'); if (p) p.textContent = `${done}/${items.length}`;
}

// ---------------------------------------------------------------- send to GitHub
// Uses GitHub's normal API straight from the phone (it allows browser apps). Your token stays on this iPhone.
const GH = 'https://api.github.com';
const GH_TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';
async function gh(path, { method = 'GET', body, token = S.settings.ghToken } = {}) {
  const res = await fetch(GH + path, {
    method,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let j = null; try { j = await res.json(); } catch {}
  if (!res.ok) {
    const e = new Error((j && (j.message + (j.errors ? ': ' + j.errors.map(x => x.message || x.code).join(', ') : ''))) || `${res.status} ${res.statusText}`);
    e.status = res.status; throw e;
  }
  return j;
}
/** Plain-English reason for a GitHub error, naming the token permission that is probably missing. */
function ghExplain(e, step) {
  const perm = { repo: 'Administration: Read and write (and "All repositories" access)', files: 'Contents: Read and write', pr: 'Pull requests: Read and write', pages: 'Pages: Read and write" and "Administration: Read and write', issues: 'Issues: Read and write' }[step];
  if (e.status === 401) return 'GitHub refused the token. It may be mistyped or expired: create a new one in Settings.';
  if (e.status === 403 || (e.status === 404 && step !== 'pages')) return `GitHub refused this step. Your token probably needs "${perm}"${step === 'repo' ? '' : ' for this repository'}. Edit the token on GitHub to add it.`;
  if (e.status === 422 && step === 'repo' && /exist/i.test(e.message)) return 'You already have a repository with that name. Pick another name, or choose it from the list.';
  if (step === 'pages' && /private|plan|upgrade/i.test(e.message)) return 'GitHub Pages is free only for public repositories.';
  if (e instanceof TypeError) return "Couldn't reach GitHub. Check your connection.";
  return e.message;
}
async function ghCheckToken() {
  if (!S.settings.ghToken) return toast('Paste a GitHub token first');
  toast('Checking token…');
  try {
    const u = await gh('/user');
    S.settings.ghLogin = u.login; saveSettings();
    toast(`Connected as ${u.login} ✓`); render();
  } catch (e) { toast(ghExplain(e, 'files'), 6000); }
}
async function ghRepos() {
  const list = await gh('/user/repos?per_page=100&sort=updated');
  return list.filter(r => r.permissions?.push !== false).map(r => ({ full: r.full_name, def: r.default_branch, priv: r.private, empty: r.size === 0 }));
}
/** What gets uploaded: the build's files, plus the guide as README.md (or GUIDE.md if the build has its own README). */
function ghFiles(rec) {
  const files = filesOf(finalDocOf(rec));
  const hasReadme = files.some(f => f.path.toLowerCase() === 'readme.md');
  files.push({ path: hasReadme ? 'GUIDE.md' : 'README.md', text: buildMarkdown(rec) });
  return files;
}
function ghChecklist(rec) {
  const lines = finalDocOf(rec).split('\n');
  const steps = [];
  for (const l of lines) {
    let m;
    if ((m = l.match(/^#{2,3}\s+(.+)$/))) steps.push(`- [ ] **${m[1].replace(/\*+/g, '').trim()}**`);
    else if ((m = l.match(/^(\d+)[.)]\s+(.+)$/))) steps.push(`  - [ ] ${m[2].trim()}`);
  }
  return steps.join('\n');
}
async function sendToGitHub(rec, o, log) {
  const step = async (label, kind, fn) => {
    log(`… ${label}`, label);
    try { const r = await fn(); log(`✓ ${label}`, label); return r; }
    catch (e) { log(`✗ ${label}: ${ghExplain(e, kind)}`, label); e.done = true; throw e; }
  };
  const files = ghFiles(rec);
  let owner, repo, base, created = false;
  if (o.newName) {
    const r = await step(`Create repository ${o.newName}`, 'repo', () => gh('/user/repos', { method: 'POST', body: { name: o.newName, description: rec.question.slice(0, 300), private: !o.public, auto_init: true } }));
    [owner, repo] = r.full_name.split('/'); base = r.default_branch || 'main'; created = true;
  } else {
    [owner, repo] = o.repo.split('/');
    const r = await step(`Open ${o.repo}`, 'files', () => gh(`/repos/${owner}/${repo}`));
    base = r.default_branch || 'main';
  }
  const R = `/repos/${owner}/${repo}`;
  // The latest commit on the main branch (a brand-new repo can take a moment to be ready; an empty one gets a first file).
  let head;
  for (let i = 0; i < 6 && !head; i++) {
    try { head = (await gh(`${R}/git/ref/heads/${base}`)).object.sha; }
    catch (e) {
      if (e.status === 409 || (e.status === 404 && !created)) {
        await step('Start the empty repository', 'files', () => gh(`${R}/contents/README.md`, { method: 'PUT', body: { message: 'Start repository', content: btoa('# ' + repo + '\n') } }));
      } else if (e.status !== 404) { log(`✗ Read the repository: ${ghExplain(e, 'files')}`); e.done = true; throw e; }
      await new Promise(r => setTimeout(r, 1200));
    }
  }
  if (!head) { const e = new Error('The repository was not ready. Try again in a minute.'); log('✗ ' + e.message); e.done = true; throw e; }
  const baseTree = (await gh(`${R}/git/commits/${head}`)).tree.sha;
  const tree = await step(`Upload ${files.length} file${files.length > 1 ? 's' : ''} (${files.map(f => f.path).join(', ')})`, 'files', async () => {
    const items = [];
    for (const f of files) {
      const b = await gh(`${R}/git/blobs`, { method: 'POST', body: { content: f.text, encoding: 'utf-8' } });
      items.push({ path: f.path, mode: '100644', type: 'blob', sha: b.sha });
    }
    return gh(`${R}/git/trees`, { method: 'POST', body: { base_tree: baseTree, tree: items } });
  });
  const msg = `MAGI build: ${rec.question.replace(/\s+/g, ' ').slice(0, 60)}`;
  const commit = await step('Save the changes', 'files', () => gh(`${R}/git/commits`, { method: 'POST', body: { message: msg, tree: tree.sha, parents: [head] } }));
  const result = { repo: `${owner}/${repo}`, at: Date.now(), url: `https://github.com/${owner}/${repo}` };
  if (o.pr && !created) {
    const branch = `magi/${slug(rec.question).slice(0, 30)}-${Date.now().toString(36)}`;
    await step(`Create branch ${branch}`, 'files', () => gh(`${R}/git/refs`, { method: 'POST', body: { ref: 'refs/heads/' + branch, sha: commit.sha } }));
    const pr = await step('Open a pull request', 'pr', () => gh(`${R}/pulls`, { method: 'POST', body: {
      title: msg, head: branch, base,
      body: `Built by the MAGI team.\n\n**Task:** ${rec.question}\n\n${rec.finalNotes || ''}\n\nReview the files, then tap **Merge pull request**.`,
    } }));
    result.url = pr.html_url; result.pr = pr.number;
  } else {
    await step(`Add it to ${base}`, 'files', () => gh(`${R}/git/refs/heads/${base}`, { method: 'PATCH', body: { sha: commit.sha } }));
    result.url = `https://github.com/${owner}/${repo}/commit/${commit.sha}`;
  }
  if (o.pages) {
    try {
      await step('Turn on GitHub Pages', 'pages', () => gh(`${R}/pages`, { method: 'POST', body: { source: { branch: base, path: '/' } } }).catch(e => { if (e.status === 409) return null; throw e; }));
      result.site = `https://${owner.toLowerCase()}.github.io/${repo}/`;
      log(result.pr ? `ℹ The site goes live after you merge the pull request: ${result.site}` : `ℹ The site goes live in a few minutes: ${result.site}`);
    } catch (e) { if (!e.done) throw e; } // keep going: the files are already there
  }
  if (o.issues) {
    try {
      const iss = await step('Create a checklist issue', 'issues', () => gh(`${R}/issues`, { method: 'POST', body: { title: 'Build checklist (from MAGI)', body: `Tick these off as you go.\n\n${ghChecklist(rec) || '- [ ] Follow the guide in the README'}` } }));
      result.issue = iss.html_url;
    } catch (e) { if (!e.done) throw e; }
  }
  return result;
}
function ghSendModal(rec) {
  if (!S.settings.ghToken) {
    toast('First add a GitHub token in Settings → Send builds to GitHub', 5000);
    return switchTab('settings');
  }
  const el = $('#modal');
  const files = ghFiles(rec);
  const hasSite = files.some(f => /(^|\/)index\.html$/i.test(f.path));
  el.innerHTML = `<div class="sheet"><h3>📤 Send to GitHub</h3>
    <p class="small muted" style="margin-top:0">Uploads ${files.length} file${files.length > 1 ? 's' : ''}: ${esc(files.map(f => f.path).join(', '))}.</p>
    <div class="stack">
      <label class="small muted">Repository<select id="ghRepo"><option value="">Loading your repositories…</option><option value="__new">+ Create a new repository</option></select></label>
      <label class="small muted" id="ghNewWrap" style="display:none">New repository name<input type="text" id="ghNew" value="${esc(slug(rec.question).slice(0, 40))}" autocapitalize="off" spellcheck="false"></label>
      <div class="seg" id="ghModeSeg"><button data-ghmode="pr" class="on">Pull request</button><button data-ghmode="main">Straight to main</button></div>
      <label class="toggle"><div><div class="t">Turn on GitHub Pages</div><div class="d">Publishes the site at your-name.github.io/repo. Free for public repositories.</div></div><span class="switch"><input type="checkbox" id="ghPages"${hasSite ? ' checked' : ''}><span></span></span></label>
      <label class="toggle"><div><div class="t">Checklist issue</div><div class="d">Adds an issue with the guide's steps as tick boxes.</div></div><span class="switch"><input type="checkbox" id="ghIssues"><span></span></span></label>
      <label class="toggle" id="ghPublicWrap" style="display:none"><div><div class="t">Public repository</div><div class="d">Needed for free GitHub Pages. Anyone can see the files.</div></div><span class="switch"><input type="checkbox" id="ghPublic"${hasSite ? ' checked' : ''}><span></span></span></label>
      <div id="ghLog" class="ghlog"></div>
      <button class="btn primary block" data-gh="send">Send</button>
      <button class="btn block" data-gh="close">Close</button>
    </div>
    <p class="small muted" id="ghHint">A pull request lets you look over the files on GitHub before they go live. Files with the same name in the repository are replaced.</p></div>`;
  el.classList.remove('hidden');
  let mode = 'pr', busy = false;
  const sel = $('#ghRepo');
  const sync = () => {
    const isNew = sel.value === '__new';
    $('#ghNewWrap').style.display = isNew ? '' : 'none';
    $('#ghPublicWrap').style.display = isNew ? '' : 'none';
    $('#ghModeSeg').style.display = isNew ? 'none' : '';
    $('#ghHint').textContent = isNew
      ? 'A new repository gets the files straight away (there is nothing to review against). Creating repositories needs the token\'s Administration permission.'
      : 'A pull request lets you look over the files on GitHub before they go live. Files with the same name in the repository are replaced.';
  };
  ghRepos().then(list => {
    if (!$('#ghRepo')) return;
    const last = rec.sent?.[rec.sent.length - 1]?.repo;
    sel.innerHTML = list.map(r => `<option value="${esc(r.full)}"${r.full === last ? ' selected' : ''}>${esc(r.full)}${r.priv ? ' (private)' : ''}</option>`).join('') + '<option value="__new">+ Create a new repository</option>';
    if (!list.length) sel.value = '__new';
    sync();
  }).catch(e => { sel.innerHTML = '<option value="__new">+ Create a new repository</option>'; sync(); toast(ghExplain(e, 'files'), 6000); });
  sel.onchange = sync;
  el.onclick = async e => {
    const m = e.target.closest('[data-ghmode]');
    if (m) { mode = m.dataset.ghmode; document.querySelectorAll('[data-ghmode]').forEach(b => b.classList.toggle('on', b === m)); return; }
    const b = e.target.closest('[data-gh]'); if (!b) return;
    if (b.dataset.gh === 'close') { if (!busy) { el.classList.add('hidden'); el.innerHTML = ''; render(); } return; }
    if (busy) return;
    const isNew = sel.value === '__new';
    const o = { repo: isNew ? null : sel.value, newName: isNew ? $('#ghNew').value.trim().replace(/[^\w.-]+/g, '-') : null, pr: mode === 'pr', pages: $('#ghPages').checked, issues: $('#ghIssues').checked, public: $('#ghPublic').checked };
    if (isNew && !o.newName) return toast('Give the repository a name');
    if (!isNew && !o.repo) return toast('Pick a repository');
    busy = true; b.disabled = true; b.textContent = 'Sending…';
    const out = $('#ghLog'); out.innerHTML = '';
    const log = (line, id = line.slice(2)) => {
      const prev = [...out.children].find(x => x.dataset.k === id);
      const html = esc(line).replace(/(https:\/\/[^\s]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
      if (prev) prev.innerHTML = html; else out.insertAdjacentHTML('beforeend', `<div data-k="${esc(id)}">${html}</div>`);
    };
    try {
      const r = await sendToGitHub(rec, o, log);
      (rec.sent = rec.sent || []).push(r); DB.put(rec).catch(() => {});
      out.insertAdjacentHTML('beforeend', `<div class="ok" style="margin-top:8px"><b>Done.</b> <a href="${esc(r.url)}" target="_blank" rel="noopener">${r.pr ? `Open pull request #${r.pr}` : 'Open on GitHub'} ↗</a>${r.site ? ` · <a href="${esc(r.site)}" target="_blank" rel="noopener">Site ↗</a>` : ''}${r.issue ? ` · <a href="${esc(r.issue)}" target="_blank" rel="noopener">Checklist ↗</a>` : ''}</div>`);
      b.textContent = 'Sent ✓';
    } catch (er) {
      if (!er.done) log('✗ ' + ghExplain(er, 'files'));
      b.disabled = false; b.textContent = 'Try again';
    }
    busy = false;
  };
}

// ---------------------------------------------------------------- failure prompt (modal)
let modalChain = Promise.resolve();
function askUser(rec, target, where, f) {
  const p = modalChain.then(() => (S.run && !S.run.stopped) ? showFailureModal(rec, target, where, f) : { action: 'stop' });
  modalChain = p.catch(() => {});
  return p;
}
function showFailureModal(rec, target, where, f) {
  return new Promise(resolve => {
    const isMod = target.idx === 'M';
    const all = candidatesFor(rec, target);
    const known = m => m.score >= 60;
    const cands = [...all.filter(m => !m.dupOf && known(m)), ...all.filter(m => m.dupOf && known(m)), ...all.filter(m => !known(m))];
    const left = rec.seats.filter(s => s.status === 'active' && s !== target).length;
    document.title = '⚠ MAGI needs you';
    try { navigator.vibrate?.(200); } catch {}
    const opts = cands.map((m, i) => `<option value="${i}">${m.dupOf ? '⚠ ' : ''}${esc(m.name)} · ${esc(m.maker)} (${esc(prov(m.provider).short)})${m.dupOf ? ` same company as ${esc(m.dupOf)}` : !known(m) ? ' (little-known model)' : i === 0 ? ' (suggested)' : ''}</option>`).join('');
    const noDiverse = cands.length && cands.every(m => m.dupOf);
    const el = $('#modal');
    el.innerHTML = `<div class="sheet">
      <h3>⚠️ ${esc(target.label)} needs a decision</h3>
      <p><b style="color:${target.color}">${esc(target.name)}</b> (${esc(prov(target.provider).short)}) ${esc(f.label)} during ${esc(where)}.</p>
      <div class="detail">${esc(f.detail)}</div>
      ${cands.length ? `
        ${noDiverse ? `<p class="notice" style="margin:0 0 8px">⚠ Every free replacement is from a company already at the table. Bringing one in makes the debate less independent; continuing without it is usually better.</p>` : ''}
        <label class="small muted">Bring in a replacement. It reads the debate so far before it speaks.</label>
        <select id="mRepl" style="margin:6px 0 10px">${opts}</select>
        <button class="btn primary block" data-m="replace">Bring in replacement</button>`
      : `<p class="muted small">No other free models are available right now.</p>`}
      <div class="stack" style="margin-top:10px">
        <button class="btn block" data-m="drop">${isMod ? 'Skip the summary' : left >= 2 ? `Continue without it (${left} models left)` : 'Continue without it (goes straight to the summary)'}</button>
        <button class="btn block" data-m="retry">Try the same model again</button>
      </div>
      <p class="small muted" style="margin-top:12px">Tip: switch on <b>Auto-replace models</b> and MAGI will swap models in without stopping to ask.</p>
    </div>`;
    el.classList.remove('hidden');
    const done = d => { S.modalResolve = null; el.classList.add('hidden'); el.innerHTML = ''; document.title = 'MAGI'; resolve(d); };
    S.modalResolve = done;
    el.onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      const a = b.dataset.m;
      if (a === 'replace') done({ action: 'replace', model: cands[Number($('#mRepl').value)] });
      else done({ action: a });
    };
  });
}

// ---------------------------------------------------------------- wake lock
let lock = null;
async function wakeLock(on) {
  try {
    if (on && 'wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener?.('release', () => { lock = null; }); }
    if (!on && lock) { await lock.release(); lock = null; }
  } catch { lock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) S.lastHidden = Date.now();
  else if (S.run) wakeLock(true);
});

// ---------------------------------------------------------------- rendering
let renderQueued = false;
function refresh(rec) {
  if (S.tab !== 'debate' || S.current !== rec || renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}
const pendingPatches = new Map();
function patch(rec, turn) {
  if (S.tab !== 'debate' || S.current !== rec) return;
  if (!pendingPatches.size) requestAnimationFrame(() => {
    for (const t of pendingPatches.values()) {
      const el = document.querySelector(`[data-turn="${t.id}"] .body`);
      if (el) el.innerHTML = bodyHTML(t);
    }
    pendingPatches.clear();
  });
  pendingPatches.set(turn.id, turn);
}

function render() {
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  $('#topstatus').innerHTML = S.run ? `<span class="live">● ${S.run.rec.kind === 'build' ? 'building' : 'debating'}</span>` : '';
  const main = $('#main');
  if (S.tab === 'settings') main.innerHTML = settingsHTML();
  else if (S.tab === 'history') main.innerHTML = historyHTML();
  else main.innerHTML = S.current ? (S.current.kind === 'build' ? buildHTML(S.current) : debateHTML(S.current)) : setupHTML();
  decorate();
  const ta = $('#question');
  if (ta) ta.value = S.draft;
  const bq = $('#buildQ');
  if (bq) bq.value = S.buildDraft || '';
  const fq = $('#followQ');
  if (fq) fq.value = S.followDraft || '';
}

function modelOptions(selected, autoLabel) {
  let h = `<option value="auto"${selected === 'auto' ? ' selected' : ''}>${esc(autoLabel)}</option>`;
  for (const p of Object.keys(PROVIDERS)) {
    const ms = ready(p) ? (S.catalog.providers[p]?.models || []) : [];
    if (!ms.length) continue;
    h += `<optgroup label="${esc(PROVIDERS[p].short)}">`;
    for (const m of [...ms].sort((a, b) => b.score - a.score)) {
      h += `<option value="${esc(ref(m))}"${ref(m) === selected ? ' selected' : ''}>${esc(m.name)} · ${esc(m.maker)}</option>`;
    }
    h += '</optgroup>';
  }
  for (const c of S.settings.custom) {
    if (!c.models?.length) continue;
    h += `<optgroup label="${esc(c.name)} (custom)">`;
    for (const id of c.models) { const r = c.id + '|' + id; h += `<option value="${esc(r)}"${r === selected ? ' selected' : ''}>${esc(prettyName(id))}</option>`; }
    h += '</optgroup>';
  }
  if (selected !== 'auto' && !findModel(selected)) h += `<option value="${esc(selected)}" selected>⚠ ${esc(refName(selected))} (no longer available)</option>`;
  return h;
}
const toggleHTML = (key, title, desc) => `
  <label class="toggle"><div><div class="t">${title}</div><div class="d">${desc}</div></div>
  <span class="switch"><input type="checkbox" data-set="${key}"${S.settings[key] ? ' checked' : ''}><span></span></span></label>`;
const autoReplaceHTML = () => toggleHTML('autoReplace', 'Auto-replace models',
  'If a model hits its limit mid-debate, swap in another free model without asking. Off = MAGI pauses and asks you.');

function setupHTML() {
  const st = S.settings;
  const keyCount = Object.values(st.keys).filter(Boolean).length + st.custom.length;
  const plan = planTable();
  const nModels = availableModels().length;
  let h = '';
  if (S.run && S.run.rec !== S.current) h += `<div class="card warn"><b>A debate is running.</b> <button class="btn sm" data-act="viewRun">View it</button></div>`;
  if (!keyCount) {
    h += `<div class="card hero"><h1 style="margin-top:0">Welcome to MAGI</h1>
      <p>Ask a question. Four free AI models from different companies argue it out over several rounds, then a moderator writes a verdict.</p>
      <p class="muted small">To start, add at least one free API key (two or more works best). It takes about 2 minutes per provider, and keys stay on this iPhone.</p>
      <button class="btn primary block" data-act="goSettings">Add free API keys</button></div>`;
  }
  const build = S.mode === 'build';
  h += `<div class="seg" style="margin:14px 0 4px"><button data-mode="debate" class="${build ? '' : 'on'}">◎ Debate</button><button data-mode="build" class="${build ? 'on' : ''}">🛠 Build</button></div>
    <h1>${build ? 'New build' : 'New debate'}</h1>
    <div class="card">${build
      ? `<textarea id="question" placeholder="Describe your idea and what the team should produce…&#10;e.g. A website for my bakery with online pre-orders. Write a step-by-step build and deployment guide."></textarea>${buildPresetsHTML('question')}
         <p class="small muted" style="margin:8px 0 0">The first seat writes a draft, each seat after it rewrites and improves the whole document, then everyone reviews it and the editor writes the final version.</p>`
      : `<textarea id="question" placeholder="Type a question or scenario…&#10;e.g. Should I lease or buy my next car if I drive 15,000 miles a year?"></textarea>`}</div>
    <h2>At the table</h2><div class="card">`;
  if (!nModels) h += `<p class="muted small" style="margin:0 0 10px">${keyCount ? 'No free models loaded yet. <button class="btn sm" data-act="refreshModels">Load free models</button>' : 'Add API keys to see available free models.'}</p>`;
  for (let i = 0; i < 4; i++) {
    const m = plan.seats[i];
    h += `<div class="seat" style="--c:${SEAT_COLORS[i]}"><span class="dot"></span><span class="lbl">Seat ${'ABCD'[i]}</span>
      <select data-seat="${i}">${modelOptions(st.seats[i], m ? `Auto: ${m.name} (${prov(m.provider).short})` : 'Auto: (empty seat)')}</select></div>`;
  }
  h += `<div class="seat" style="--c:${MOD_COLOR}"><span class="dot"></span><span class="lbl">Moderator</span>
      <select data-seat="M">${modelOptions(st.moderator, plan.moderator ? `Auto: ${plan.moderator.name} (${prov(plan.moderator.provider).short})` : 'Auto')}</select></div>`;
  for (const n of plan.notices) h += `<div class="notice">⚠ ${esc(n)}</div>`;
  h += `<p class="small muted" style="margin:6px 0 0">Auto picks models from different companies and spreads them across your providers so no single free limit runs out first.</p></div>
    <h2>Options</h2><div class="card">
      <div class="small muted" style="margin-bottom:6px">${build ? 'Rounds (rewrite laps = rounds − 1, at least 1; then everyone reviews)' : 'Rounds (1 = opening statements only)'}</div>
      <div class="seg" style="margin-bottom:12px">${[1, 2, 3, 4].map(r => `<button data-rounds="${r}" class="${st.rounds === r ? 'on' : ''}">${r}</button>`).join('')}</div>
      <div class="small muted" style="margin-bottom:6px">Reply length</div>
      <div class="seg" style="margin-bottom:6px">${Object.keys(LENGTHS).map(l => `<button data-length="${l}" class="${st.length === l ? 'on' : ''}">${l[0].toUpperCase() + l.slice(1)}</button>`).join('')}</div>
      ${autoReplaceHTML()}
      ${toggleHTML('compact', 'Compact mode', 'Shorter, bullet-point arguments, and reasoning models think less. Uses roughly half the tokens and runs faster; the verdict stays in normal English.')}
      ${toggleHTML('diverse', 'One seat per company', "Never fill a seat (at the start or as a replacement) with a model from a company already at the table. If none is available, the debate continues with fewer seats. Recommended.")}
      ${toggleHTML('devil', "Devil's advocate", 'The last seat argues against whatever the others agree on (from round 2).')}
      ${toggleHTML('factCheck', 'Live fact-check', 'After the debate, a model with live web search checks the key facts and shows sources. The verdict then uses the results. Needs a Google or Groq key; uses 1 extra request.')}
    </div>
    <button id="startBtn" class="btn primary block" data-act="${build ? 'buildNew' : 'start'}"${S.run ? ' disabled' : ''}>${build ? 'Start build' : 'Start debate'}</button>
    <p class="small muted" style="text-align:center">About ${plan.seats.filter(Boolean).length * (build ? Math.max(1, st.rounds - 1) + 1 : st.rounds) + 1 + (st.factCheck ? 1 : 0)} free requests · keep MAGI open while it runs</p>`;
  return h;
}

function bodyHTML(t) {
  const raw = t.text || '';
  const clean = stripThink(raw);
  if (!clean && t.status === 'streaming') return `<p class="muted">${t.thinking || /<think>/i.test(raw) ? 'thinking…' : 'waiting for a reply…'}</p>`;
  if (!clean && t.status === 'waiting') return '<p class="muted">Paused: waiting for your decision…</p>';
  return md(clean.replace(DOC_MARK, '\n---\n').replace(NOTES_MARK, '\n---\n').replace(/^\s*CHANGES:\s*$/mi, '**Changes:**'));
}
function statusHTML(t) {
  return { streaming: '<span class="pulse"></span>', waiting: '⏸ needs you', dropped: 'left', stopped: 'stopped', done: '' }[t.status] || '';
}
function errorsHTML(t) {
  if (!t.errors?.length) return '';
  return `<details class="errs"><summary>Error details (${t.errors.length})</summary>${t.errors.map(e => `<div>${esc(e)}</div>`).join('')}</details>`;
}
// Cards show a few lines until tapped.
const clampCls = (id, size = '') => S.open.has(id) ? ' open' : ` clamp ${size}`;
const moreHTML = id => `<div class="more" data-toggle="${id}">${S.open.has(id) ? 'Show less ▴' : 'Show more ▾'}</div>`;
function turnHTML(t) {
  return `<article class="turn ${t.status}" data-turn="${t.id}" style="--c:${t.color}">
    <header><span class="dot"></span><b>${esc(t.label)}</b><span class="model">${esc(t.modelName || '')}${t.provider ? ' · ' + esc(prov(t.provider).short || '') : ''}</span><span class="st">${statusHTML(t)}</span>${t.status === 'streaming' && S.run ? `<button class="btn sm skip" data-skip="${t.id}">⏭ Skip</button>` : ''}</header>
    ${t.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}
    ${errorsHTML(t)}
    <div class="body${clampCls(t.id)}">${bodyHTML(t)}</div>${moreHTML(t.id)}</article>`;
}
function factCheckHTML(rec) {
  const fc = rec.factcheck;
  if (!fc) return '';
  const st = fc.status === 'skipped' ? 'skipped' : statusHTML(fc);
  return `<section class="verdict factcheck" data-turn="factcheck"><div class="vh">🔎 LIVE FACT-CHECK <span class="model">${esc(fc.modelName || '')} ${st}</span></div>
      ${fc.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}
      ${errorsHTML(fc)}
      <div class="body${clampCls('factcheck', 'tall')}">${fc.text || fc.status === 'streaming' ? bodyHTML(fc) : ''}</div>${fc.text ? moreHTML('factcheck') : ''}
      ${fc.sources?.length ? `<details class="sources"><summary>Sources (${fc.sources.length})</summary><ol>${fc.sources.slice(0, 15).map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a></li>`).join('')}</ol></details>` : ''}
    </section>`;
}
function debateHTML(rec) {
  const running = S.run && S.run.rec === rec;
  let h = `<div class="card qcard"><div class="small muted">${fmtDate(rec.createdAt)} · ${rec.rounds} round${rec.rounds > 1 ? 's' : ''}${rec.autoReplace ? ' · auto-replace on' : ''}${rec.devil ? " · devil's advocate" : ''}</div>
    ${rec.parentId ? `<button class="btn sm" data-open="${rec.parentId}" style="margin:6px 0">↩ Follow-up to: ${esc(rec.parentQuestion.length > 60 ? rec.parentQuestion.slice(0, 60) + '…' : rec.parentQuestion)}</button>` : ''}
    <div class="q">${esc(rec.question)}</div>
    <div class="chips">${rec.seats.map(s => `<span class="chip ${s.status === 'dropped' ? 'dropped' : ''}" style="--c:${s.color}"><span class="dot"></span>${esc(s.label)}: ${esc(s.name)}</span>`).join('')}
    ${rec.moderator ? `<span class="chip" style="--c:${MOD_COLOR}"><span class="dot"></span>Moderator: ${esc(rec.moderator.name)}</span>` : ''}</div></div>`;
  for (const n of rec.notices) h += `<div class="notice">⚠ ${esc(n)}</div>`;
  const crowd = crowding(rec);
  if (crowd.length) h += `<div class="notice">⚠ Same company in several seats (${esc(crowd.join(', '))}). Their agreement counts for less, so treat this verdict with caution.</div>`;
  const kin = sameCompanyAsModerator(rec);
  if (kin.length) h += `<div class="notice">⚠ The moderator is from the same company as ${esc(kin.join(' and '))} (no outside model was available). It was told not to favour ${kin.length > 1 ? 'them' : 'it'}.</div>`;
  const s = rec.summary;
  if (s) {
    h += `<section class="verdict" data-turn="summary"><div class="vh">◎ MAGI VERDICT <span class="model">${esc(s.modelName || '')} ${statusHTML(s)}</span>${s.status === 'streaming' && S.run ? `<button class="btn sm skip" data-skip="summary">⏭ Skip</button>` : ''}</div>
      ${s.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}
      ${errorsHTML(s)}
      <div class="body${clampCls('summary', 'tall')}">${bodyHTML(s)}</div>${moreHTML('summary')}</section>`;
  }
  h += factCheckHTML(rec);
  const actions = [];
  if (!running) {
    if (!s || s.status !== 'done') {
      if (rec.feed.some(r => r.turns.some(t => t.status === 'done'))) actions.push(`<button class="btn" data-act="summarize">Write summary now</button>`);
    }
    if (rec.feed.some(r => r.turns.some(t => t.status === 'done'))) {
      actions.push(`<button class="btn primary" data-act="buildOpen">🛠 Build</button>`);
      actions.push(`<button class="btn" data-act="followUp">↪ Follow-up</button>`);
    }
    actions.push(`<button class="btn" data-act="newDebate">New debate</button>`);
    actions.push(`<button class="btn" data-act="share">Share</button>`);
    actions.push(`<button class="btn" data-act="toggleAll">${S.open.size ? 'Collapse all' : 'Expand all'}</button>`);
    actions.push(`<button class="btn" data-act="reask">Ask again</button>`);
  }
  if (actions.length) h += `<div class="actions">${actions.join('')}</div>`;
  if (!running && S.buildDraft !== null) {
    h += `<div class="card" id="buildCard"><div class="small muted" style="margin-bottom:6px">Give the panel a final instruction. They'll write it together: each seat rewrites the document in turn, then everyone reviews it and the editor finalizes it.</div>
      <textarea id="buildQ" placeholder="e.g. Write a step-by-step deployment guide for this"></textarea>
      ${buildPresetsHTML('buildQ')}
      <div class="row" style="margin-top:10px"><button class="btn primary grow" id="buildBtn" data-act="buildStart">Start build</button><button class="btn" data-act="buildCancel">Cancel</button></div>
      <p class="small muted" style="margin:8px 0 0">About ${rec.seats.length * (Math.max(1, rec.rounds - 1) + 1) + 1 + (S.settings.factCheck ? 1 : 0)} free requests · takes a few minutes · keep MAGI open</p></div>`;
  }
  if (!running && S.followDraft !== null) {
    h += `<div class="card" id="followCard"><div class="small muted" style="margin-bottom:6px">Ask the same panel a follow-up. They'll see this debate's verdict and their final positions.</div>
      <textarea id="followQ" placeholder="e.g. What if I only keep the car for 3 years?"></textarea>
      <div class="row" style="margin-top:10px"><button class="btn primary grow" id="followBtn" data-act="followStart">Ask the panel</button><button class="btn" data-act="followCancel">Cancel</button></div></div>`;
  }
  for (const r of rec.feed) {
    h += `<div class="round-h">Round ${r.n} · ${esc(r.title)}</div>`;
    h += r.turns.map(turnHTML).join('');
  }
  if (running) h += `<div class="sticky-actions"><button class="btn danger" data-act="stop">■ Stop debate</button></div>`;
  return h;
}

function historyHTML() {
  let h = `<h1>History</h1>`;
  if (!S.history.length) return h + `<p class="muted">No debates yet. Your debates are saved on this iPhone only.</p>`;
  for (const d of S.history) {
    const st = d.status === 'done' ? '' : `<span class="badge">${S.run?.rec.id === d.id ? 'running' : d.status}</span>`;
    const fu = d.kind === 'build' ? '<span class="badge">build</span>' : d.parentId ? '<span class="badge">follow-up</span>' : '';
    h += `<button class="hitem" data-open="${d.id}"><div class="hq">${d.kind === 'build' ? '🛠 ' : d.parentId ? '↪ ' : ''}${esc(d.question)}${fu}${st}</div>
      <div class="hm">${fmtDate(d.createdAt)} · ${d.seats.map(s => esc(s.name)).join(', ')}</div></button>`;
  }
  h += `<p class="small muted">Delete a debate by opening it and using Share → Delete, or clear everything in Settings.</p>`;
  return h;
}

function benchHTML() {
  const list = Object.entries(S.catalog.bad || {}).filter(([, b]) => b.until > Date.now());
  if (!list.length) return '';
  return `<div class="card warn" style="margin-top:12px"><b>Taking a break (${list.length})</b>
    <p class="small muted" style="margin:4px 0">These models failed recently, so Auto skips them until the time shown.</p>
    <ul class="mlist">${list.map(([r, b]) => `<li><b>${esc(refName(r))}${r.startsWith('search:') ? ' (web search)' : ''}</b> (${esc(prov(r.replace(/^search:/, '').split('|')[0]).short)}): ${esc(b.why)}, until ${fmtDate(b.until)}<br><span style="overflow-wrap:anywhere">${esc(String(b.detail || '').slice(0, 160))}</span></li>`).join('')}</ul>
    <button class="btn sm" data-act="unbench" style="margin-top:8px">Give them another chance</button></div>`;
}
function settingsHTML() {
  const st = S.settings;
  let h = `<h1>Settings</h1><h2>Free API keys</h2>
    <p class="small muted">Keys are saved only on this iPhone and sent only to their own provider. Add 2 or more for the best mix of models and more debates per day.</p>`;
  for (const [p, P] of Object.entries(PROVIDERS)) {
    const c = S.catalog.providers[p];
    let status = '<span class="muted">Not set up</span>';
    if (p === 'github' && st.keys[p] && !relayURL()) status = '<span class="err">Needs your relay address</span>';
    else if (st.keys[p] && c) status = c.ok ? `<span class="ok">✓ ${c.models.length} free models</span>` : `<span class="err">✗ ${esc(c.error)}</span>`;
    else if (st.keys[p]) status = '<span class="muted">Key saved; not checked yet</span>';
    h += `<div class="card prov"><div class="row"><h3 class="grow">${esc(P.name)}</h3><span class="status">${status}</span></div>
      <p class="small muted" style="margin:4px 0 8px">${esc(P.gives)}<br>${esc(P.how)}</p>
      <div class="row"><input class="grow" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste ${esc(P.short)} ${p === 'github' ? 'token' : 'API key'}" data-key="${p}" value="${esc(st.keys[p])}" style="flex:1;min-width:0"></div>
      ${p === 'github' ? `<div class="row" style="margin-top:8px"><input class="grow" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Relay address, e.g. magi-relay.you.workers.dev" data-relay="1" value="${esc(st.relay || '')}" style="flex:1;min-width:0"></div>` : ''}
      <div class="row" style="margin-top:8px"><a class="btn sm" href="${P.keyUrl}" target="_blank" rel="noopener">Get free ${p === 'github' ? 'token' : 'key'} ↗</a>
      ${p === 'github' ? `<a class="btn sm" href="${RELAY_GUIDE}" target="_blank" rel="noopener">Relay setup guide ↗</a>` : ''}
      ${st.keys[p] ? `<button class="btn sm" data-test="${p}">Test</button><button class="btn sm danger" data-clearkey="${p}">Remove</button>` : ''}</div>
      ${c?.models?.length ? `<details style="margin-top:8px"><summary>Show free models</summary><ul class="mlist">${[...c.models].sort((a, b) => b.score - a.score).map(m => `<li>${esc(m.name)} · ${esc(m.maker)}</li>`).join('')}</ul></details>` : ''}
    </div>`;
  }
  const at = S.catalog.fetchedAt ? fmtDate(S.catalog.fetchedAt) : 'never';
  h += `<div class="row"><button class="btn" data-act="refreshModels">↻ Re-check free models</button><span class="small muted">Last checked: ${at}</span></div>
    ${benchHTML()}
    <p class="small muted">MAGI also re-checks automatically before a debate if the list is over an hour old, and swaps out models that are no longer free.</p>
    <h2>Your own AIs</h2>
    <p class="small muted">Add any AI that isn't on the list above. It needs an OpenAI-compatible API (most services have one): its address, a key, and the model names you want.</p>
    ${st.custom.map(c => `<div class="card prov"><div class="row"><h3 class="grow">${esc(c.name)} <span class="badge">custom</span></h3></div>
      <p class="small muted" style="margin:4px 0 8px;overflow-wrap:anywhere">${esc(c.base)}<br>${c.models.length ? c.models.map(esc).join(', ') : '<span class="err">No models added yet</span>'}</p>
      <div class="row"><button class="btn sm" data-ctest="${c.id}">Test</button><button class="btn sm" data-cedit="${c.id}">Edit</button><button class="btn sm danger" data-cdel="${c.id}">Remove</button></div></div>`).join('')}
    <button class="btn block" data-act="addCustom">+ Add custom AI</button>
    <h2>Send builds to GitHub</h2>
    <div class="card prov"><div class="row"><h3 class="grow">GitHub token</h3><span class="status">${st.ghToken ? (st.ghLogin ? `<span class="ok">✓ ${esc(st.ghLogin)}</span>` : '<span class="muted">Saved; not checked yet</span>') : '<span class="muted">Not set up</span>'}</span></div>
      <p class="small muted" style="margin:4px 0 8px">Lets MAGI put a finished build into a repository: files, a pull request, GitHub Pages. This is a separate token from GitHub Models. Create a fine-grained token, set <b>Repository access</b> to <b>Only select repositories</b> (pick the ones MAGI may use), and under <b>Repository permissions</b> set <b>Contents</b> and <b>Pull requests</b> to <b>Read and write</b>. Optional, as Read and write: <b>Issues</b> (checklist), and <b>Pages</b> plus <b>Administration</b> to switch on GitHub Pages for you (or switch Pages on once yourself in the repository's Settings → Pages). To let MAGI create new repositories it needs <b>All repositories</b> access and <b>Administration: Read and write</b>; skipping that is safer.</p>
      <div class="row"><input class="grow" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Paste GitHub token (github_pat_…)" data-ghtoken="1" value="${esc(st.ghToken || '')}" style="flex:1;min-width:0"></div>
      <div class="row" style="margin-top:8px"><a class="btn sm" href="${GH_TOKEN_URL}" target="_blank" rel="noopener">Create token ↗</a>
      ${st.ghToken ? '<button class="btn sm" data-act="ghTest">Test</button><button class="btn sm danger" data-act="ghRemove">Remove</button>' : ''}</div></div>
    <h2>Debate behaviour</h2><div class="card">${autoReplaceHTML()}
      ${toggleHTML('compact', 'Compact mode', 'Shorter, bullet-point arguments, and reasoning models think less. Uses roughly half the tokens and runs faster; the verdict stays in normal English.')}
      ${toggleHTML('diverse', 'One seat per company', "Never fill a seat (at the start or as a replacement) with a model from a company already at the table. If none is available, the debate continues with fewer seats. Recommended.")}
      ${toggleHTML('devil', "Devil's advocate by default", 'The last seat argues against the emerging consensus.')}
      ${toggleHTML('factCheck', 'Live fact-check', 'After the debate, a model with live web search checks the key facts and shows sources. The verdict then uses the results. Needs a Google or Groq key; uses 1 extra request.')}</div>
    <h2>Your data</h2><div class="card stack">
      <p class="small muted" style="margin:0">Debates are stored in this app on this iPhone. Back them up to the Files app now and then.</p>
      ${toggleHTML('exportKeys', 'Include API keys in backups', 'Off is safer if you share the backup file.')}
      <div class="row"><button class="btn" data-act="export">Export backup</button><button class="btn" data-act="import">Import backup</button></div>
      <button class="btn danger" data-act="wipe">Delete all debates</button>
    </div>
    <p class="small muted" style="text-align:center">MAGI v${APP_VERSION} · free models only · nothing leaves this device except your prompts to the AI providers.</p>`;
  return h;
}

// ---------------------------------------------------------------- custom AIs
function explainFetchError(e) {
  const c = classify(e);
  if (c.type === 'network') return "Couldn't connect. Check the address. Some services also block apps that run in a browser, and those can't be used here.";
  return e.message || String(e);
}
async function testCustom(c, btn) {
  if (!c) return;
  if (!c.models.length) return toast('Add at least one model name first', 3500);
  if (btn) { btn.disabled = true; btn.textContent = 'Testing…'; }
  const target = { provider: c.id, id: c.models[0] };
  try {
    const out = await chat(target, [{ role: 'user', content: 'Reply with just the word OK.' }], () => {}, null);
    toast(`${c.name} works ✓ (${c.models[0]} replied: "${stripThink(out).slice(0, 40)}")`, 4000);
  } catch (e) { toast(`${c.name}: ${explainFetchError(e)}`, 6000); }
  if (btn) { btn.disabled = false; btn.textContent = 'Test'; }
}
function customForm(existing) {
  const c = existing ? { ...existing, models: [...existing.models] } : { id: 'c_' + uid(), name: '', base: '', key: '', models: [] };
  const el = $('#modal');
  el.innerHTML = `<div class="sheet"><h3>${existing ? 'Edit' : 'Add'} custom AI</h3>
    ${existing ? '' : `<div class="small muted" style="margin-bottom:6px">Quick fill (all have free tiers):</div>
      <div class="row" style="margin-bottom:12px">${CUSTOM_PRESETS.map((p, i) => `<button class="btn sm" data-preset="${i}">${esc(p.name)}</button>`).join('')}</div>`}
    <div class="stack">
      <label class="small muted">Name<input type="text" id="cName" value="${esc(c.name)}" placeholder="e.g. Cerebras"></label>
      <label class="small muted">API address (base URL)<input type="text" id="cBase" value="${esc(c.base)}" placeholder="https://api.example.com/v1" autocapitalize="off" spellcheck="false"></label>
      <label class="small muted">API key <span id="cKeyLink"></span><input type="password" id="cKey" value="${esc(c.key)}" placeholder="Paste key (leave blank if none needed)" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <label class="small muted">Model names, one per line<textarea id="cModels" placeholder="e.g. llama-3.3-70b" autocapitalize="off" spellcheck="false" style="min-height:80px">${esc(c.models.join('\n'))}</textarea></label>
      <button class="btn" data-c="load">Load this service's model list</button>
      <div id="cList"></div>
      <button class="btn primary block" data-c="save">Save</button>
      <button class="btn block" data-c="cancel">Cancel</button>
    </div>
    <p class="small muted">Custom AIs are always available to Auto and to every seat. MAGI can't tell whether a custom AI is free, so check its pricing yourself.</p></div>`;
  el.classList.remove('hidden');
  const read = () => {
    c.name = $('#cName').value.trim(); c.base = $('#cBase').value.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
    c.key = $('#cKey').value.trim();
    c.models = [...new Set($('#cModels').value.split(/[\n,]+/).map(x => x.trim()).filter(Boolean))];
  };
  el.onclick = async e => {
    const pr = e.target.closest('[data-preset]');
    if (pr) {
      const p = CUSTOM_PRESETS[Number(pr.dataset.preset)];
      $('#cName').value = p.name; $('#cBase').value = p.base;
      $('#cKeyLink').innerHTML = `· <a href="${p.keyUrl}" target="_blank" rel="noopener">get a key ↗</a>`;
      return;
    }
    const b = e.target.closest('[data-c]'); if (!b) return;
    const a = b.dataset.c;
    if (a === 'cancel') { el.classList.add('hidden'); el.innerHTML = ''; return; }
    read();
    if (a === 'load') {
      if (!/^https:\/\//.test(c.base)) return toast('Enter an API address starting with https://');
      b.disabled = true; b.textContent = 'Loading…';
      try {
        const j = await getJSON(c.base + '/models', c.key);
        const ids = (Array.isArray(j) ? j : j.data || j.models || []).map(m => typeof m === 'string' ? m : m.id || m.name).filter(Boolean).sort();
        if (!ids.length) throw new Error('The service returned no models');
        const chosen = new Set(c.models);
        $('#cList').innerHTML = `<div class="small muted">Tap to add or remove (${ids.length} models):</div>
          <input type="text" id="cFilter" placeholder="Filter…" style="margin:6px 0">
          <div id="cIds" style="max-height:240px;overflow-y:auto">${ids.map(id => `<label class="toggle" style="padding:6px 0" data-id="${esc(id.toLowerCase())}"><span class="small" style="overflow-wrap:anywhere">${esc(id)}</span><input type="checkbox" data-mid="${esc(id)}"${chosen.has(id) ? ' checked' : ''}></label>`).join('')}</div>`;
        $('#cFilter').oninput = ev => { const q = ev.target.value.toLowerCase(); document.querySelectorAll('#cIds [data-id]').forEach(r => { r.style.display = r.dataset.id.includes(q) ? '' : 'none'; }); };
        $('#cIds').onchange = ev => {
          const id = ev.target.dataset.mid; if (!id) return;
          read(); const set = new Set(c.models);
          ev.target.checked ? set.add(id) : set.delete(id);
          $('#cModels').value = [...set].join('\n');
        };
      } catch (er) { toast('Could not load models: ' + explainFetchError(er), 6000); }
      b.disabled = false; b.textContent = "Load this service's model list";
      return;
    }
    if (a === 'save') {
      if (!c.name) return toast('Give it a name');
      if (!/^https:\/\//.test(c.base)) return toast('The API address must start with https://');
      if (!c.models.length) return toast('Add at least one model name');
      const i = S.settings.custom.findIndex(x => x.id === c.id);
      if (i >= 0) S.settings.custom[i] = c; else S.settings.custom.push(c);
      saveSettings(); el.classList.add('hidden'); el.innerHTML = '';
      render(); toast(`${c.name} saved. Testing…`);
      testCustom(c, null);
    }
  };
}

// ---------------------------------------------------------------- actions
async function loadHistory() {
  try { S.history = (await DB.all()).sort((a, b) => b.createdAt - a.createdAt); } catch { S.history = []; }
  for (const d of S.history) if (d.status === 'running' && S.run?.rec.id !== d.id) d.status = 'interrupted';
}
async function switchTab(tab) {
  S.tab = tab;
  if (tab === 'history') await loadHistory();
  render();
  window.scrollTo(0, 0);
}
function debateMarkdown(rec) {
  let out = `# ${rec.question}\n\n_${fmtDate(rec.createdAt)} · MAGI ${rec.kind === 'build' ? 'build' : 'debate'}_\n\n`;
  if (rec.summary?.text) out += `## MAGI verdict (${rec.summary.modelName})\n\n${rec.summary.text}\n\n`;
  if (rec.factcheck?.status === 'done') {
    out += `## Live fact-check (${rec.factcheck.modelName})\n\n${rec.factcheck.text}\n\n`;
    if (rec.factcheck.sources?.length) out += rec.factcheck.sources.map((x, i) => `${i + 1}. [${x.title}](${x.url})`).join('\n') + '\n\n';
  }
  for (const r of rec.feed) {
    out += `---\n\n## ${rec.kind === 'build' ? (r.kind === 'review' ? 'Review' : 'Lap ' + r.n) : 'Round ' + r.n}: ${r.title}\n\n`;
    for (const t of r.turns) {
      out += `### ${t.label}: ${t.modelName}\n\n`;
      for (const n of t.notes) out += `> ${n}\n\n`;
      if (t.text) out += stripThink(t.text) + '\n\n';
    }
  }
  return out;
}
async function shareDebate(rec) {
  const text = debateMarkdown(rec);
  const el = $('#modal');
  el.innerHTML = `<div class="sheet"><h3>Share or manage</h3><div class="stack">
    <button class="btn block" data-s="share">Share as text…</button>
    <button class="btn block" data-s="copy">Copy to clipboard</button>
    <button class="btn block danger" data-s="delete">Delete this debate</button>
    <button class="btn block" data-s="close">Cancel</button></div></div>`;
  el.classList.remove('hidden');
  el.onclick = async e => {
    const b = e.target.closest('[data-s]'); if (!b && e.target !== el) return;
    const a = b ? b.dataset.s : 'close';
    el.classList.add('hidden');
    if (a === 'share') {
      try { await navigator.share({ title: 'MAGI debate', text }); } catch (er) { if (er.name !== 'AbortError') { await navigator.clipboard?.writeText(text); toast('Copied to clipboard'); } }
    } else if (a === 'copy') {
      try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); } catch { toast('Copy failed'); }
    } else if (a === 'delete') {
      if (confirm('Delete this debate?')) { await DB.del(rec.id); S.current = null; toast('Deleted'); render(); }
    }
  };
}
async function exportData() {
  const debates = await DB.all();
  const settings = { ...S.settings };
  if (!S.settings.exportKeys) { settings.keys = {}; settings.ghToken = ''; settings.custom = settings.custom.map(c => ({ ...c, key: '' })); }
  const json = JSON.stringify({ app: 'magi', version: 1, exportedAt: new Date().toISOString(), settings, debates }, null, 2);
  const name = `magi-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([json], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'MAGI backup' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function importData(file) {
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'magi') throw new Error('Not a MAGI backup file');
    let n = 0;
    for (const d of j.debates || []) { if (d && d.id && d.question) { await DB.put(d); n++; } }
    if (j.settings) {
      const keys = { ...S.settings.keys };
      for (const [p, k] of Object.entries(j.settings.keys || {})) if (k) keys[p] = k;
      const custom = [...S.settings.custom];
      for (const c of j.settings.custom || []) {
        const i = custom.findIndex(x => x.id === c.id);
        if (i < 0) custom.push(c); else custom[i] = { ...c, key: c.key || custom[i].key };
      }
      S.settings = { ...S.settings, ...j.settings, keys, custom };
      saveSettings();
    }
    toast(`Imported ${n} debate${n === 1 ? '' : 's'}`);
    await loadHistory(); render();
  } catch (e) { toast('Import failed: ' + e.message, 4000); }
}

document.addEventListener('click', async e => {
  const t = e.target;
  if (!t.closest('a, button, summary, details, select, input, textarea')) {
    const card = t.closest('[data-toggle], .turn, .verdict');
    const id = card && (card.dataset.toggle || card.dataset.turn);
    if (id) {
      if (window.getSelection && String(window.getSelection()).length) return; // selecting text, not tapping
      S.open.has(id) ? S.open.delete(id) : S.open.add(id);
      return render();
    }
  }
  const tab = t.closest('[data-tab]');
  if (tab) return switchTab(tab.dataset.tab);
  const rounds = t.closest('[data-rounds]');
  if (rounds) { S.settings.rounds = Number(rounds.dataset.rounds); saveSettings(); return render(); }
  const len = t.closest('[data-length]');
  if (len) { S.settings.length = len.dataset.length; saveSettings(); return render(); }
  const open = t.closest('[data-open]');
  if (open) {
    let d = S.run?.rec.id === open.dataset.open ? S.run.rec : S.history.find(x => x.id === open.dataset.open);
    if (!d) { await loadHistory(); d = S.history.find(x => x.id === open.dataset.open); }
    if (!d) return toast('That debate was deleted');
    if (d) { S.current = d; S.followDraft = null; S.buildDraft = null; S.checklist = false; S.open.clear(); S.tab = 'debate'; render(); window.scrollTo(0, 0); }
    return;
  }
  const test = t.closest('[data-test]');
  if (test) {
    const p = test.dataset.test; test.disabled = true; test.textContent = 'Testing…';
    try {
      const models = await fetchProviderModels(p);
      S.catalog.providers[p] = { ok: true, at: Date.now(), models }; saveCatalog();
      const best = availableModels().filter(m => m.provider === p).sort((a, b) => b.score - a.score)[0];
      if (!best) throw new Error('No usable free models right now');
      test.textContent = `Asking ${best.name}…`;
      try {
        await chat(best, [{ role: 'user', content: 'Reply with just the word OK.' }], () => {}, null);
        toast(`${PROVIDERS[p].short} works ✓ ${best.name} replied (${models.length} free models)`, 4000);
      } catch (er) {
        const f = classify(er); if (f.type !== 'auth' && f.type !== 'noplan') bench(ref(best), f);
        toast(`${PROVIDERS[p].short}: model list OK, but ${best.name} ${f.label}: ${f.type === 'network' ? explainFetchError(er) : f.detail.slice(0, 160)}${er.status ? ` (code ${er.status})` : ''}`, 10000);
      }
    } catch (er) {
      S.catalog.providers[p] = { ok: false, at: Date.now(), error: er.message, models: [] }; saveCatalog();
      toast(`${PROVIDERS[p].short} test failed: ${explainFetchError(er)}${er.status ? ` (code ${er.status})` : ''}`, 10000);
    }
    return render();
  }
  const ck = t.closest('[data-clearkey]');
  if (ck) { S.settings.keys[ck.dataset.clearkey] = ''; delete S.catalog.providers[ck.dataset.clearkey]; saveSettings(); saveCatalog(); return render(); }
  const ce = t.closest('[data-cedit]');
  if (ce) return customForm(customOf(ce.dataset.cedit));
  const cd = t.closest('[data-cdel]');
  if (cd) {
    const c = customOf(cd.dataset.cdel);
    if (c && confirm(`Remove ${c.name}?`)) { S.settings.custom = S.settings.custom.filter(x => x !== c); saveSettings(); render(); }
    return;
  }
  const ct = t.closest('[data-ctest]');
  if (ct) return testCustom(customOf(ct.dataset.ctest), ct);
  const sk = t.closest('[data-skip]');
  if (sk) {
    const c = S.turnCtrls.get(sk.dataset.skip);
    const rec = S.run?.rec;
    const turn = rec && (sk.dataset.skip === 'summary' ? rec.summary : rec.feed.flatMap(r => r.turns).find(x => x.id === sk.dataset.skip));
    if (c && turn) { turn.skipped = true; c.abort(); toast('Skipped'); } else toast('It just finished');
    return;
  }
  if (t.closest('[data-copycode]')) { const pre = t.closest('pre'); return copyText(pre.querySelector('code')?.textContent || '', 'Code copied'); }
  const mode = t.closest('[data-mode]');
  if (mode) { S.mode = mode.dataset.mode; return render(); }
  const bp = t.closest('[data-bpreset]');
  if (bp) {
    const ta = $('#' + bp.dataset.for); if (!ta) return;
    const add = BUILD_PRESETS[Number(bp.dataset.bpreset)][1];
    ta.value = ta.value.trim() ? ta.value.trim() + '\n\n' + add : add;
    if (bp.dataset.for === 'buildQ') S.buildDraft = ta.value; else S.draft = ta.value;
    return ta.focus();
  }
  const act = t.closest('[data-act]')?.dataset.act;
  if (!act) return;
  const cur = S.current;
  if (act === 'buildNew') return startBuild(null);
  if (act === 'buildOpen') { S.buildDraft = ''; S.followDraft = null; render(); $('#buildCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (act === 'buildCancel') { S.buildDraft = null; return render(); }
  if (act === 'buildStart') return startBuild(cur);
  if (act === 'finishBuild') return finishBuildNow(cur);
  if (act === 'bCopy') return copyText(buildMarkdown(cur), 'Guide copied');
  if (act === 'bShare') return buildShare(cur);
  if (act === 'bChecklist') { S.checklist = !S.checklist; return render(); }
  if (act === 'bZip') return downloadFiles(cur);
  if (act === 'bGitHub') return ghSendModal(cur);
  if (act === 'ghTest') return ghCheckToken();
  if (act === 'ghRemove') { S.settings.ghToken = ''; S.settings.ghLogin = ''; saveSettings(); return render(); }
  if (act === 'bPrompt') return copyText(buildPrompt(cur), 'Build prompt copied: paste it into your coding AI');
  if (act === 'addCustom') return customForm(null);
  if (act === 'unbench') { S.catalog.bad = {}; saveCatalog(); toast('All models are available to Auto again'); return render(); }
  if (act === 'start') return startDebate();
  if (act === 'stop') return stopDebate();
  if (act === 'goSettings') return switchTab('settings');
  if (act === 'viewRun') { S.current = S.run.rec; return render(); }
  if (act === 'newDebate') { S.current = null; S.followDraft = null; S.buildDraft = null; S.checklist = false; S.open.clear(); render(); return window.scrollTo(0, 0); }
  if (act === 'followUp') { S.buildDraft = null; S.followDraft = ''; render(); const c = $('#followCard'); c?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => $('#followQ')?.focus(), 300); return; }
  if (act === 'toggleAll') {
    if (S.open.size) S.open.clear();
    else { const r = S.current; ['summary', 'factcheck', 'notes', ...r.feed.flatMap(x => x.turns.map(t => t.id))].forEach(id => S.open.add(id)); }
    return render();
  }
  if (act === 'followCancel') { S.followDraft = null; return render(); }
  if (act === 'followStart') return startFollowUp(S.current);
  if (act === 'reask') { S.mode = S.current.kind === 'build' ? 'build' : 'debate'; S.draft = S.current.question; S.current = null; render(); return window.scrollTo(0, 0); }
  if (act === 'summarize') return summarizeNow(S.current);
  if (act === 'share') return S.current.kind === 'build' ? buildShare(S.current) : shareDebate(S.current);
  if (act === 'refreshModels') {
    toast('Checking which models are free…');
    await refreshCatalog(); render();
    const n = availableModels().length;
    return toast(n ? `${n} free models available` : 'No free models found. Check your keys.');
  }
  if (act === 'export') return exportData();
  if (act === 'import') return $('#importFile').click();
  if (act === 'wipe') {
    if (confirm('Delete ALL saved debates from this iPhone? This cannot be undone.')) { await DB.clear(); S.history = []; if (!S.run) S.current = null; toast('All debates deleted'); render(); }
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'question') S.draft = e.target.value;
  if (e.target.id === 'followQ') S.followDraft = e.target.value;
  if (e.target.id === 'buildQ') S.buildDraft = e.target.value;
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.set) { S.settings[t.dataset.set] = t.checked; saveSettings(); return render(); }
  if (t.dataset.chk !== undefined && S.current) {
    S.current.checks = S.current.checks || {};
    S.current.checks[t.dataset.chk] = t.checked;
    DB.put(S.current).catch(() => {});
    return render();
  }
  if (t.dataset.seat !== undefined) {
    if (t.dataset.seat === 'M') S.settings.moderator = t.value; else S.settings.seats[Number(t.dataset.seat)] = t.value;
    saveSettings(); return render();
  }
  if (t.dataset.ghtoken) { S.settings.ghToken = t.value.trim(); S.settings.ghLogin = ''; saveSettings(); if (S.settings.ghToken) ghCheckToken(); else render(); return; }
  if (t.dataset.key || t.dataset.relay) {
    const p = t.dataset.key || 'github';
    if (t.dataset.relay) S.settings.relay = t.value.trim(); else S.settings.keys[p] = t.value.trim();
    saveSettings();
    delete S.catalog.providers[p];
    if (ready(p)) {
      toast(`Checking ${PROVIDERS[p].short} key…`);
      try {
        const models = await fetchProviderModels(p);
        S.catalog.providers[p] = { ok: true, at: Date.now(), models };
        toast(`${PROVIDERS[p].short} works: ${models.length} free models`);
      } catch (er) {
        S.catalog.providers[p] = { ok: false, at: Date.now(), error: er.message, models: [] };
        toast(`${PROVIDERS[p].short} test failed: ${explainFetchError(er)}${er.status ? ` (code ${er.status})` : ''}`, 10000);
      }
      saveCatalog();
    }
    return render();
  }
  if (t.id === 'importFile' && t.files[0]) { await importData(t.files[0]); t.value = ''; }
});

// ---------------------------------------------------------------- boot
(async function boot() {
  render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  try { navigator.storage?.persist?.(); } catch {}
  if (Object.values(S.settings.keys).some(Boolean) && catalogStale()) {
    await refreshCatalog();
    if (S.tab === 'debate' && !S.current) {
      const draft = $('#question')?.value; if (draft !== undefined) S.draft = draft;
      render();
    } else if (S.tab === 'settings') render();
  }
})();
