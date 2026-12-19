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
const APP_VERSION = '1.51';
const SEAT_COLORS = ['#4fc3f7', '#ffb74d', '#81e6a0', '#f48fb1'];
const MOD_COLOR = '#b9a3ff';
const LENGTHS = { short: 150, normal: 250, long: 400 };
const CATALOG_MAX_AGE = 60 * 60 * 1000; // re-check free models if older than 1h
const DEFAULTS = {
  keys: { google: '', groq: '', github: '', cerebras: '', openrouter: '', mistral: '' },
  relay: '', // your Cloudflare relay address, for GitHub Models
  ghToken: '', ghLogin: '', // token for Send to GitHub (separate from the Models one)
  autoReplace: false, devil: false, rounds: 3, length: 'normal',
  seats: ['auto', 'auto', 'auto', 'auto'], moderator: 'auto', exportKeys: false, factCheck: false, diverse: true, compact: false, tailor: true,
  custom: [], // your own AIs: [{ id, name, base, key, models: [modelId…] }]
  webSites: [], // ⚖️ chat websites MAGI was taught: [{ id, url, name, recipe: { pre, input, send, enter }, verified }]
  aCustom: '', // ⚖️ your own test prompts
  aPicPrompts: '', // ⚖️ your own picture prompts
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
  noVision: new Set(), // models that rejected a screenshot
  vOwner: false,     // Validate: "this is my site"
  vUrl: '',          // Validate: address being typed
  vPick: null,       // Validate: one of your builds picked as the target { url, repo, buildId, buildQ }
  cPurpose: 'other', // Create: what the picture is for
  cAspect: 'square', // Create: shape
  cQuality: 'best',  // Create: 'best' (drafts + final) or 'fast' (drafts only)
  cRefs: [],         // Create: reference pictures (small data URLs)
  cPersona: null,    // Create: id of the persona in the picture
  personas: [],      // saved personas (👤)
  capOpts: null,     // last caption settings
  repoPick: null,    // 📂 the repository the next debate or build is about { repo, branch, paths, files }
  repoLoading: null,
  aPick: new Set(), aImg: new Set(), aWeb: new Set(), aSites: '', aDepth: 'quick', aShowAll: false, // ⚖️ Assess
  aAreas: new Set(['reasoning', 'coding', 'writing', 'roleplay', 'vision', 'openness']),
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
  // Safari's own error for a reply that isn't JSON ("The string did not match the expected pattern") says nothing useful.
  const text = await r.text();
  try { return JSON.parse(text); }
  catch {
    const e = new Error(`The reply wasn't a model list. It started with: "${text.replace(/\s+/g, ' ').trim().slice(0, 120)}"`);
    e.status = r.status; e.kind = 'notjson'; throw e;
  }
}

async function fetchProviderModels(p) {
  const P = PROVIDERS[p], key = S.settings.keys[p];
  if (p === 'openrouter') {
    const j = await getJSON(P.base + '/models', key);
    // Check the model list itself; free models are the ones priced at $0.
    if (key) { // validate the key (the model list itself is public)
      try { await getJSON(P.base + '/key', key); } catch (e) { if (e.status === 401 || e.status === 403) throw e; }
    }
    // Free models that can draw are kept separately, as extra competitors in Create.
    S.catalog.orImage = (j.data || []).filter(m => { const pr = m.pricing || {}; return Number(pr.prompt) === 0 && Number(pr.completion) === 0 && Number(pr.request || 0) === 0 && Number(pr.image || 0) === 0 && (m.architecture?.output_modalities || []).includes('image'); }).map(m => m.id).slice(0, 4);
    return (j.data || []).filter(m => {
      const pr = m.pricing || {};
      const free = Number(pr.prompt) === 0 && Number(pr.completion) === 0 && Number(pr.request || 0) === 0;
      const out = m.architecture?.output_modalities || ['text'];
      return free && out.includes('text') && !out.includes('image') && !/^openrouter\//.test(m.id) && (m.context_length || 0) >= 8000;
    }).map(m => ({ ...mkModel(p, m.id, m.name), vision: (m.architecture?.input_modalities || []).includes('image') }));
  }
  if (p === 'github') {
    if (!relayURL()) { const e = new Error('Add your relay address first (see the setup guide)'); e.status = 0; throw e; }
    let j;
    try { j = await getJSON(P.catalog, key); }
    catch (e) {
      if (e.status === 401 || e.status === 403) throw e; // bad token, or the relay doesn't allow this app
      if (e.kind === 'notjson') { console.warn('GitHub model list:', e.message); return GITHUB_FALLBACK.map(([id, name]) => mkModel(p, id, name)); }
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
      mm.vision = (m.supported_input_modalities || []).includes('image');
      if (m.rate_limit_tier === 'custom') mm.score -= 25; // very low daily limits
      return mm;
    });
    return list.length ? list : GITHUB_FALLBACK.map(([id, name]) => mkModel(p, id, name));
  }
  if (p === 'google') {
    const j = await getJSON(P.base + '/models?pageSize=1000', key, true);
    S.catalog.googleImage = (j.models || []).map(m => String(m.name).replace(/^models\//, '')).filter(id => /^gemini-[\d.]+-flash-image(-preview)?$/.test(id)).slice(0, 1);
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
  return applyLearned(out);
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
    // Auto only seats well-known models: little-known ones tend to hang or fail. They're used only to reach the 2 seats a debate needs.
    const ranked = rankModels({ exclude, makers, providers: prov });
    const filled = seats.filter(Boolean).length;
    const pick = ranked.filter(m => m.score >= 60)[0] || (filled < 2 ? ranked[0] : null);
    if (!pick) {
      if (ranked.length) notices.push(`Seat ${'ABCD'[i]} left empty: the only free models left are little-known ones that often hang or fail. You can still pick one for this seat yourself.`);
      return;
    }
    if (S.settings.diverse && makers.has(pick.maker) && filled >= 2) {
      notices.push(`Seat ${'ABCD'[i]} left empty: no well-known free model from a different company is available, and "One seat per company" is on.`);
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
  // Text, or (for Validate) text plus a screenshot: OpenAI-style image parts become Gemini inline data.
  const parts = c => !Array.isArray(c) ? [{ text: c }] : c.map(x => {
    if (x.type !== 'image_url') return { text: x.text || '' };
    const m = String(x.image_url?.url || '').match(/^data:([^;]+);base64,(.*)$/);
    return m ? { inline_data: { mime_type: m[1], data: m[2] } } : { text: '' };
  });
  let contents = messages.filter(m => m.role !== 'system')
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: parts(m.content) }));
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

const hasImage = msgs => msgs.some(m => Array.isArray(m.content) && m.content.some(x => x.type === 'image_url'));
const withoutImages = msgs => msgs.map(m => Array.isArray(m.content) ? { ...m, content: m.content.filter(x => x.type !== 'image_url').map(x => x.text).join('\n\n') } : m);
async function chat(target, messages, onDelta, runSignal, opts = {}) {
  if (hasImage(messages) && S.noVision.has(ref(target))) messages = withoutImages(messages);
  try { return await chatOnce(target, messages, onDelta, runSignal, opts); }
  catch (e) {
    // A model that turns out not to accept pictures gets the same request without the screenshot.
    if (hasImage(messages) && [400, 413, 415, 422].includes(e.status) && /image|vision|multimodal|modalit|content|media|input/i.test(e.message)) {
      S.noVision.add(ref(target));
      return chat(target, withoutImages(messages), onDelta, runSignal, opts);
    }
    if (opts.lowThinking && !S.noThink.has(ref(target)) && e.status === 400 && /think|reason|effort|budget|level|unsupported|not supported|unknown|unrecognized|invalid/i.test(e.message)) {
      S.noThink.add(ref(target)); // remember: this model doesn't accept the setting
      return chatOnce(target, messages, onDelta, runSignal, { ...opts, lowThinking: false });
    }
    throw e;
  }
}
// ---- prompt profiles: HOW a model is asked, never WHAT. Every model keeps all the instructions and material;
// some get parts repeated or rearranged, and their maker's recommended settings.
const PROFILES = [
  { re: /deepseek-r1|r1-distill|deepseek-reasoner/i, temp: 0.6, noSystem: true }, // DeepSeek: no system prompt, temperature 0.6
  { re: /qwen3|qwq/i, temp: 0.6 },                                                  // Qwen: 0.6 when thinking
  { re: /gpt-oss/i, temp: 1.0 },                                                     // OpenAI's open models: 1.0
];
const profileOf = id => PROFILES.find(p => p.re.test(id)) || {};
const isSmallModel = m => scoreOf(m.id) < 70 || /scout|\bmini\b|-mini|nano|tiny|small|(^|[^\d.])([1-9]|1[0-7])b\b/i.test(m.id);
function tailorMessages(target, messages) {
  if (S.settings.tailor === false) return messages;
  const sys = messages.find(m => m.role === 'system');
  let out = messages.map(m => ({ ...m }));
  const lastUser = [...out].reverse().find(m => m.role === 'user');
  // Long material (code, transcripts): repeat the instructions after it, where models follow them best.
  if (sys && lastUser && typeof lastUser.content === 'string') {
    const long = lastUser.content.length > (isSmallModel(target) ? 3000 : 12000);
    if (long) lastUser.content += `\n\n---\nREMINDER of your instructions (the same as at the start, repeated because the material above is long):\n${sys.content}`;
  }
  // Models that work best without a system prompt get the same text at the top of the message instead.
  if (sys && profileOf(target.id).noSystem) {
    out = out.filter(m => m.role !== 'system');
    const first = out.find(m => m.role === 'user');
    if (first && typeof first.content === 'string') first.content = `INSTRUCTIONS:\n${sys.content}\n\n---\n\n${first.content}`;
    else out.unshift({ role: 'user', content: sys.content });
  }
  return out;
}
/** Temperature: an explicit task setting wins; otherwise the maker's recommendation; otherwise 0.7. */
const tempFor = (target, opts) => opts.temperature ?? (opts.search ? 0.2 : S.settings.tailor === false ? 0.7 : profileOf(target.id).temp ?? 0.7);
/** Small models follow a layout better when they see one (layout only; the content is theirs). */
function shapeHint(seat, n) {
  if (S.settings.tailor === false || !isSmallModel(seat)) return '';
  return n === 1
    ? '\n\nLayout of your reply (your own content in place of the dots):\n**Position:** …\n**Reasons:**\n- …\n- …\n**Biggest uncertainty:** …\nKey premises:\n- …\n- …'
    : '\n\nLayout of your reply (your own content in place of the dots):\n**Steelman:** … (Seat X)\n**Where I disagree:** …\n**Where I agree:** …\nPosition change: …\n**Position:** …\nKey premises:\n- …\n- …';
}
function chatOnce(target, messages, onDelta, runSignal, opts = {}) {
  messages = tailorMessages(target, messages);
  const P = prov(target.provider);
  const key = keyOf(target.provider);
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  runSignal?.addEventListener('abort', onAbort);
  // Give up if no words (or visible thinking) arrive for 90s, or the whole reply takes over 5 minutes.
  // Keep-alive pings like OpenRouter's ": PROCESSING" don't count as progress.
  let idle, timedOut = '', reader = null, thoughtAt = 0;
  const startedAt = Date.now();
  const bump = () => {
    clearTimeout(idle);
    const left = Math.min(90000, 300000 - (Date.now() - startedAt));
    idle = setTimeout(() => { timedOut = left < 90000 ? 'Took longer than 5 minutes' : thoughtAt ? `Thought for ${Math.round((Date.now() - startedAt) / 1000)} seconds without writing an answer` : 'No response for 90 seconds'; ctrl.abort(); reader?.cancel().catch(() => {}); }, Math.max(left, 1000));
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
      body: JSON.stringify(thinkParams(target, opts, { model: target.id, messages, stream: true, temperature: tempFor(target, opts) })),
    });
    if (!res.ok) {
      let j = null; try { j = await res.json(); } catch {}
      throw apiError(res.status, j, `${res.status} ${res.statusText}`);
    }
    reader = res.body.getReader();
    const dec = new TextDecoder();
    const ctype = res.headers.get('content-type') || '?';
    let buf = '', full = '', finish = '', thought = false, raw = '', dataLines = 0, lastData = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = dec.decode(value, { stream: true });
      buf += chunk; if (raw.length < 4000) raw += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        dataLines++; lastData = data;
        let j; try { j = JSON.parse(data); } catch { continue; }
        if (Array.isArray(j)) j = j[0];
        if (j.error) throw apiError(Number(j.error.code) || 500, j, 'Stream error');
        const ch = j.choices?.[0] || {};
        if (ch.finish_reason) finish = ch.finish_reason;
        const cf = ch.content_filter_results || j.prompt_filter_results?.[0]?.content_filter_results;
        if (cf && Object.values(cf).some(v => v?.filtered)) finish = 'content_filter';
        const delta = ch.delta || {};
        const d = delta.content;
        if (d) { full += d; onDelta(d); bump(); }
        else if (delta.reasoning || delta.reasoning_content) {
          thought = true; thoughtAt = thoughtAt || Date.now(); opts.onThinking?.();
          if (!full && Date.now() - startedAt < 150000) bump(); // thinking counts as progress, but not forever
        }
      }
    }
    if (timedOut) throw new Error(timedOut);
    // Some services ignore "stream" and send one plain JSON answer instead.
    if (!dataLines && raw.trim().startsWith('{')) {
      let j = null; try { j = JSON.parse(raw); } catch {}
      if (j?.error) throw apiError(Number(j.error.code) || res.status, j, 'Error');
      const c = j?.choices?.[0];
      if (c?.message?.content) { full = String(c.message.content); onDelta(full); }
      if (c?.finish_reason) finish = c.finish_reason;
    }
    if (!full.trim() && finish === 'content_filter') { const e = new Error(`${P.short}'s content filter blocked this answer`); e.kind = 'filtered'; throw e; }
    if (!full.trim() && finish === 'length') { const e = new Error(thought ? 'Ran out of room while thinking, before writing an answer' : 'Stopped at its length limit before writing an answer'); e.kind = 'empty'; throw e; }
    if (!full.trim()) {
      // Say exactly what came back, so an empty answer can be traced (shown under Error details).
      const what = dataLines ? `${dataLines} stream message${dataLines > 1 ? 's' : ''}, the last: ${lastData.slice(0, 220)}` : `no stream messages; it sent: ${raw.trim().slice(0, 220) || 'nothing at all'}`;
      const e = new Error(`The model returned an empty answer (status ${res.status}, ${ctype.split(';')[0]}, finish: ${finish || 'none'}${thought ? ', it only thought' : ''}; ${what})`);
      e.kind = 'empty'; throw e;
    }
    return full;
  })().catch(e => {
    if (timedOut) { const t = new Error(timedOut); t.kind = 'timeout'; throw t; }
    throw e;
  }).finally(() => { clearTimeout(idle); runSignal?.removeEventListener('abort', onAbort); });
}

// ---------------------------------------------------------------- run log (for 🩺 Diagnostics)
function logEv(rec, m) {
  const log = (rec.log = rec.log || []);
  log.push([Math.round((Date.now() - rec.createdAt) / 1000), String(m).slice(0, 700)]);
  if (log.length > 3000) log.splice(0, log.length - 3000);
}
/** Cuts the middle out of the longest message so the whole request fits in maxChars. */
function fitMsgs(msgs, maxChars) {
  const over = msgChars(msgs) - maxChars; if (over <= 0) return msgs;
  let i = -1, len = 0;
  msgs.forEach((m, k) => { if (typeof m.content === 'string' && m.content.length > len) { len = m.content.length; i = k; } });
  if (i < 0 || len < over + 2000) return msgs;
  const t = msgs[i].content, keep = len - over - 120, head = Math.floor(keep * 0.6);
  const out = msgs.slice();
  out[i] = { ...msgs[i], content: t.slice(0, head) + `\n\n[… ${(len - keep).toLocaleString()} characters cut here to fit this model's free limit …]\n\n` + t.slice(len - (keep - head)) };
  return out;
}
const msgChars = msgs => msgs.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : (m.content || []).reduce((k, x) => k + (x.text?.length || 0), 0)), 0);
function logRoster(rec, why = 'start') {
  logEv(rec, `${why}: MAGI ${APP_VERSION}, ${rec.kind || 'debate'}, ${rec.rounds} rounds, auto-replace ${rec.autoReplace ? 'on' : 'off'}, different companies ${rec.diverse === false ? 'off' : 'on'}`);
  for (const x of [...rec.seats, ...(rec.moderator ? [rec.moderator] : [])]) logEv(rec, `${why}: ${x.label} = ${x.name} (${x.provider}, ${x.maker || '?'}, ${x.status})`);
  for (const n of rec.notices || []) logEv(rec, `${why} notice: ${n}`);
}

/** A short reply that only declines ("I'm sorry, but I can't help with that") is a refusal, not an answer. */
function isRefusal(t) {
  return t.length < 600 && /^\W*(I['’]m sorry|I am sorry|Sorry|I can(?:no|['’])t|I cannot|I won['’]t|I will not|I['’]m (?:not able|unable)|I am (?:not able|unable)|As an AI|Unfortunately,? I (?:can|am))/i.test(t)
    && /(can(?:no|['’])t|cannot|unable|not able|won['’]t|will not|not (?:allowed|permitted|appropriate|comfortable))/i.test(t);
}
function classify(e) {
  const st = e.status || 0, msg = String(e.message || e);
  let type = 'error';
  // "Limit 1000, Used 424, Requested 771": the request fits the per-minute limit, it just has to wait. Too big only when Requested > Limit.
  const tpm = msg.match(/Limit:?\s*(\d+),\s*Used:?\s*(\d+),\s*Requested:?\s*(\d+)/i);
  if (e.kind === 'timeout') type = 'timeout';
  else if (e.kind === 'empty') type = 'empty';
  else if (e.kind === 'refused') type = 'refused';
  else if (e.kind === 'filtered' || /content.?filter|content management policy|responsible ai|filtered due to/i.test(msg)) type = 'filtered';
  else if (st === 413 || /request too large|context.?length|maximum context|too many tokens|reduce the length/i.test(msg) || (/tokens per minute|\bO?TPM\b/i.test(msg) && (!tpm || +tpm[3] > +tpm[1]))) type = 'toolarge';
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
    network: "couldn't be reached", timeout: 'stopped responding', empty: 'gave an empty answer', filtered: "was blocked by its provider's content filter", refused: 'refused to answer (most likely because of the topic)', error: 'ran into an error',
  };
  // A daily/monthly quota won't come back soon; a per-second/minute rate limit will.
  // (Careful: Groq's per-minute messages end with "Upgrade … today", so "day" alone means nothing.)
  const perMinute = /per minute|PerMinute|\bO?TPM\b|\bRPM\b/i.test(msg) && !/per day|PerDay|\bTPD\b|\bRPD\b/i.test(msg);
  const daily = type === 'notfree' || (type === 'limit' && !perMinute && /per day|PerDay|\bdaily\b|\bTPD\b|\bRPD\b|per month|monthly|quota|exhaust|credits|limit:\s*0|86400/i.test(msg));
  // How long the provider says to wait ("try again in 11.7s", "1m2.5s", "retryDelay": "12s").
  const w = msg.match(/(?:try again|retry) in\s*(?:(\d+)m)?\s*([\d.]+)\s*s/i) || msg.match(/retry.?delay"?\s*[:=]\s*"?([\d.]+)s/i);
  const wait = w ? Math.round(((w.length > 2 && w[1] ? +w[1] * 60 : 0) + +(w.length > 2 ? w[2] : w[1])) * 1000) : (e.retryAfter ? e.retryAfter * 1000 : 0);
  const lr = msg.match(/Limit:?\s*(\d+)[^]{0,40}?Requested:?\s*(\d+)/i);
  return { type, daily, wait, label: labels[type], detail: msg.slice(0, 400), limitTok: lr ? +lr[1] : 0, reqTok: lr ? +lr[2] : 0 };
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
function seatMessages(rec, seat, n, prior, compact = false) {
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
  const ctx = repoIntro(rec, seat, n, compact) + followCtx(rec);
  if (n === 1) {
    user = ctx + `Question / scenario:\n"""\n${rec.question}\n"""\n\nThis is the opening round. You cannot see the other participants' answers yet. Give your independent position: your answer, your key reasons, and the biggest uncertainty or risk. Finish with "Key premises:".` + shapeHint(seat, 1);
  } else {
    const last = n === rec.rounds;
    const mine = prior.split(`**${seat.label}:**`).join(`**${seat.label} (you):**`);
    user = ctx + `Question / scenario:\n"""\n${rec.question}\n"""\n\nDebate so far:\n\n${mine}\n\n` +
      `This is rebuttal round ${n - 1} of ${rec.rounds - 1}${last ? ' (the final round)' : ''}. Respond to the others:\n` +
      '1. Steelman: in one fair sentence, state the STRONGEST argument against your position and which seat made it.\n' +
      '2. Where you disagree: challenge the weakest arguments directly, with reasons.\n' +
      '3. Where you agree, briefly.\n' +
      '4. Start a line with "Position change:" and say whether your position changed and what changed it (or "none").\n' +
      `5. Your ${last ? 'final' : 'current'} position in one or two sentences, then "Key premises:".` + shapeHint(seat, n);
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
  if (parent.kind === 'validate') return validateContext(parent);
  return debateBrief(parent);
}
function debateBrief(parent) {
  const cut = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);
  let c = '';
  if (parent.context && !parent.repoData) c += cut(parent.context, 1500) + '\n\n';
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
  const code = rec.repoData ? `The debate was about the GitHub repository ${rec.repoData.repo}; the seats saw its code. What you need of it:\n\n${briefingBlock(rec.repoData, compact)}${repoText(rec.repoData, compact ? 2500 : briefingBlock(rec.repoData) ? 4000 : 8000)}\n---\n\n` : '';
  const user = code + followCtx(rec) + `Question / scenario:\n"""\n${rec.question}\n"""\n\nFull debate transcript:\n\n${transcript(rec, Infinity, compact)}${roster}${sameCo}${self}${devil}${fc}\n\n` +
    'Write the final report in Markdown with exactly these sections. The first section is what most people will read, so it must stand on its own; the rest, under 450 words in total, explains how the panel got there:\n' +
    '## The answer\n(Plain everyday words, no jargon, no seat names, no talk about the debate. If the question asks for recommendations, steps, options or a ranking, give a numbered list, most important first, at most 7 items, each ONE short line: what to do, then a dash and why in a few words. Otherwise 1–3 short sentences. Leave out anything the fact-check proved wrong. If the panel could not see something it needed (e.g. a file), end with one line saying so.)\n' +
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
    repoData: S.repoPick || null,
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
  // Seats that left the earlier run, or whose model is resting after a failure, get a fresh model.
  const keep = parent.seats.map(s => { const m = findModel(s.ref); return m && s.status !== 'dropped' && !benched(s.ref) && !(parent.failedRefs || []).includes(s.ref) ? m : null; });
  keep.forEach(m => { if (m) { exclude.add(ref(m)); makers.add(m.maker); prov[m.provider] = (prov[m.provider] || 0) + 1; } });
  for (const r of parent.failedRefs || []) exclude.add(r); // never bring back a model that failed in the earlier run
  parent.seats.forEach((s, i) => {
    let m = keep[i];
    if (!m) {
      m = rankModels({ exclude, makers, providers: prov })[0];
      if (!m) return;
      exclude.add(ref(m)); makers.add(m.maker); prov[m.provider] = (prov[m.provider] || 0) + 1;
      notices.push(`${s.label}: ${s.name} ${s.status === 'dropped' || (parent.failedRefs || []).includes(s.ref) ? 'failed in the earlier run' : "isn't available right now"}, so ${m.name} takes its seat.`);
    }
    seats.push(seatFromModel(m, s.idx));
  });
  if (seats.length < 2) {
    if (btn) { btn.disabled = false; btn.textContent = 'Ask the panel'; }
    return toast('Not enough models are available right now. Try again later.', 4000);
  }
  let mod = parent.moderator && !(parent.failedRefs || []).includes(parent.moderator.ref) && !benched(parent.moderator.ref) ? findModel(parent.moderator.ref) : null;
  if (!mod || makers.has(mod.maker)) mod = moderatorRank(exclude, makers)[0] || mod || rankModels()[0];
  const rec = {
    id: uid(), createdAt: Date.now(), question: q,
    parentId: parent.id, parentQuestion: parent.question, context: parent.repoData ? debateBrief(parent) : buildContext(parent), repoData: parent.repoData || null,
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
    if (start === 1) await ensureBriefing(rec);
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
        return runTurn(rec, seat, turn, () => seatMessages(rec, seat, n, turn.compact ? priorShort : prior, turn.compact), n, { validate });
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
  let autoTries = 0, quietRetries = 0, rateRetries = 0, emptyRetries = 0;
  const where = n ? `Round ${n}` : 'the summary';
  for (;;) {
    if (!S.run || S.run.stopped) { turn.status = 'stopped'; refresh(rec); return false; }
    Object.assign(turn, { modelName: target.name, provider: target.provider, ref: target.ref, text: '', status: 'streaming' });
    refresh(rec);
    const started = Date.now();
    try {
      let msgs = buildMsgs();
      if (turn.maxChars) msgs = fitMsgs(msgs, turn.maxChars);
      if (!rec.log?.length) logRoster(rec);
      logEv(rec, `${target.label} · ${target.name} (${target.provider}) · ${where}: asking (${msgChars(msgs).toLocaleString()} characters${turn.maxChars ? ', cut to fit' : turn.compact ? ', shortened' : ''}${turn.nudge ? ', with a nudge' : ''})`);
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
      if (isRefusal(clean)) { const e = new Error('Refused: ' + clean.slice(0, 200)); e.kind = 'refused'; throw e; }
      // A reply that misses the brief (e.g. repeats itself word for word) gets one second chance with a clear instruction.
      const why = !turn.nudge && opts.validate?.(clean);
      if (why) { logEv(rec, `${target.label}: reply missed the brief, asked again (${why.note})`); turn.nudge = why.prompt; turn.notes.push(why.note); continue; }
      logEv(rec, `${target.label} · ${target.name}: answered, ${clean.length.toLocaleString()} characters in ${((Date.now() - started) / 1000).toFixed(1)} s`);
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
      logEv(rec, `${target.label} · ${target.name} (${target.provider}) · ${where}: FAILED after ${((Date.now() - started) / 1000).toFixed(1)} s · ${f.type}${f.daily ? ' (daily)' : ''} · status ${err.status || '-'} · ${f.detail}`);
      rec.providerFails = rec.providerFails || {};
      // Usage limits at OpenRouter and Mistral apply to the whole account, so one limit rules out the provider.
      const accountWide = f.type === 'limit' && f.daily && (target.provider === 'openrouter' || target.provider === 'mistral');
      // A refusal, filter block or empty answer is about one model and this topic, not the provider being down.
      if (!['refused', 'filtered', 'empty'].includes(f.type)) rec.providerFails[target.provider] = (rec.providerFails[target.provider] || 0) + (accountWide || ['auth', 'noplan', 'network'].includes(f.type) ? 2 : 1);
      // iPhone pauses web apps in the background, which kills open requests. Quietly retry those.
      if ((f.type === 'network' || f.type === 'timeout') && S.lastHidden >= started && quietRetries < 2) {
        quietRetries++; await waitVisible(); continue;
      }
      // Request too big for this model's free limit: shorten the transcript and try the same model again.
      if (f.type === 'toolarge' && !turn.compact) {
        logEv(rec, `${target.label}: retrying with a shortened transcript`);
        turn.compact = true;
        turn.notes.push(`${target.name}'s free limit couldn't fit the full transcript, so it got a shortened one.`);
        continue;
      }
      // Still too big, and the provider said its limit: cut the material to fit that limit, once.
      if (f.type === 'toolarge' && !turn.maxChars && f.limitTok && f.reqTok > f.limitTok) {
        const now = msgChars(buildMsgs()), fit = Math.floor(now * (f.limitTok * 0.7) / f.reqTok);
        if (fit >= 8000) {
          turn.maxChars = fit;
          logEv(rec, `${target.label}: still too big (${f.reqTok} of ${f.limitTok} tokens), cutting the material to ${fit.toLocaleString()} characters`);
          turn.notes.push(`${target.name}'s free limit is small (${f.limitTok.toLocaleString()} tokens a minute), so it read a cut-down version of the material.`);
          continue;
        }
      }
      // A short rate limit (too many requests per second/minute): wait a moment and try the same model again.
      if (((f.type === 'limit' && !f.daily) || f.type === 'busy' || (f.type === 'toolarge' && err.status === 429)) && rateRetries < 2) {
        rateRetries++;
        // Wait as long as the provider asked (up to a minute), never less than our own short pause.
        const ms = Math.min(65000, Math.max(4000 * rateRetries, (f.wait || 0) + 800));
        logEv(rec, `${target.label}: waiting ${Math.round(ms / 1000)} s (short limit), then asking ${target.name} again`);
        turn.waitUntil = Date.now() + ms;
        if (ms > 6000) turn.notes.push(`${target.name} hit a per-minute limit, so MAGI waited ${Math.round(ms / 1000)} seconds and asked again.`);
        turn.text = ''; turn.status = 'streaming'; patch(rec, turn);
        await new Promise(r => setTimeout(r, ms));
        turn.waitUntil = 0;
        continue;
      }
      // An empty answer is often a one-off: ask the same model once more before giving up on it.
      if (f.type === 'empty' && emptyRetries++ < 1) { logEv(rec, `${target.label}: empty answer, asking the same model once more`); turn.text = ''; continue; }
      if (f.type === 'empty') { rec.emptyProv = rec.emptyProv || {}; rec.emptyProv[target.provider] = (rec.emptyProv[target.provider] || 0) + 1; }
      turn.status = 'waiting'; refresh(rec);
      let d;
      if (opts.noReplace) d = { action: 'drop', auto: true }; // a seat chosen on purpose (e.g. Unfiltered) is never swapped for another model
      else if (rec.autoReplace) {
        // Only well-known models are brought in automatically; obscure ones tend to hang or fail.
        // A provider's content filter (or empty answers from GitHub's) applies to all its models, so look elsewhere.
        const sameFilter = f.type === 'filtered' || (f.type === 'empty' && target.provider === 'github');
        const cand = autoTries++ < 5 ? autoPick(rec, target, f, sameFilter) : null;
        d = cand ? { action: 'replace', model: cand, auto: true } : { action: 'drop', auto: true };
        if (!cand) { const all = candidatesFor(rec, target); logEv(rec, `${target.label}: no automatic replacement. Candidates ${all.length}: ${all.slice(0, 12).map(m => `${m.name} [${m.provider}, score ${m.score}${m.dupOf ? ', same company as ' + m.dupOf : ''}]`).join('; ') || 'none'}. Providers ruled out this run: ${JSON.stringify(rec.providerFails || {})}; empty answers: ${JSON.stringify(rec.emptyProv || {})}; failed models: ${rec.failedRefs.length}`); }
      } else {
        d = await askUser(rec, target, where, f);
      }
      if (d.action === 'stop' || !S.run || S.run.stopped) { turn.status = 'stopped'; refresh(rec); return false; }
      logEv(rec, `${target.label}: decision ${d.action}${d.model ? ' → ' + d.model.name + ' (' + d.model.provider + ')' : ''}${d.auto ? ' (automatic)' : ' (you chose)'}`);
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
      const msg = opts.noReplace ? `${target.name} ${f.label}. It wasn't swapped for another model, because you chose it on purpose.`
        : target.idx === 'M'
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

/** The replacement brought in automatically, never from a company already at the table (unless you turned
 *  that rule off). Order: after a refusal or filter block, an uncensored model if you have one; a well-known
 *  model; then any other model. Only when none is left does the seat stay empty. */
function autoPick(rec, target, f, sameFilter) {
  // A provider whose models keep answering with nothing in this run isn't used for replacements (GitHub: after one).
  const emptyish = p => (rec.emptyProv?.[p] || 0) >= (p === 'github' ? 1 : 2);
  const base = candidatesFor(rec, target).filter(m => !(sameFilter && m.provider === target.provider) && !emptyish(m.provider));
  if (!base.length) return null;
  if (target.idx === 'M') return base[0];
  const div = diverseOnly(rec, base);
  const blocked = sameFilter || f.type === 'refused' || f.type === 'filtered';
  return (blocked && div.find(m => UNFILTERED.test(m.id))) || div.find(m => m.score >= 60) || div[0] || null;
}
function autoDropReason(rec, target) {
  const all = candidatesFor(rec, target);
  if (!all.length) return ' (no other free model is left to try)';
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
    await (rec.kind === 'validate' ? runReport(rec) : runSummary(rec));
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
  // Seats that left the earlier run, or whose model is resting after a failure, get a fresh model.
  const keep = parent.seats.map(s => { const m = findModel(s.ref); return m && s.status !== 'dropped' && !benched(s.ref) && !(parent.failedRefs || []).includes(s.ref) ? m : null; });
  keep.forEach(m => { if (m) { exclude.add(ref(m)); makers.add(m.maker); prov[m.provider] = (prov[m.provider] || 0) + 1; } });
  for (const r of parent.failedRefs || []) exclude.add(r); // never bring back a model that failed in the earlier run
  parent.seats.forEach((s, i) => {
    let m = keep[i];
    if (!m) {
      m = rankModels({ exclude, makers, providers: prov })[0];
      if (!m) return;
      exclude.add(ref(m)); makers.add(m.maker); prov[m.provider] = (prov[m.provider] || 0) + 1;
      notices.push(`${s.label}: ${s.name} ${s.status === 'dropped' || (parent.failedRefs || []).includes(s.ref) ? 'failed in the earlier run' : "isn't available right now"}, so ${m.name} takes its seat.`);
    }
    seats.push(seatFromModel(m, s.idx));
  });
  let mod = parent.moderator && !(parent.failedRefs || []).includes(parent.moderator.ref) && !benched(parent.moderator.ref) ? findModel(parent.moderator.ref) : null;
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
function buildIntro(rec, compact, seat, role = 'write') {
  const ctx = rec.context && !compact ? `${rec.parentId ? `Background: this builds on an earlier MAGI ${rec.fromValidate ? 'review of a live page' : 'debate'}.` : 'Background: the project as it is now.'}\n\n${rec.context}\n\n---\n\n` : '';
  // The repository's code, sized to this model's free limit (writers need the most; reviewers and the editor mainly need the draft).
  let code = '';
  if (rec.repoData) {
    const small = ['groq', 'cerebras'].includes(seat?.provider), big = seat?.provider === 'google';
    const budget = compact ? 2500 : role === 'write' ? (small ? 12000 : big ? 60000 : 30000) : (small ? 5000 : big ? 30000 : 12000);
    const brief = briefingBlock(rec.repoData, compact);
    const room = Math.max(role === 'write' ? 4000 : 1500, budget - brief.length);
    code = `THE CURRENT FILES in ${rec.repoData.repo} (branch ${rec.repoData.branch}). Change these files rather than starting over. Output every file you change complete (File: path, then the code block); files you don't change stay as they are. Only change files you can see in full below; for others, the briefing tells you what they do.\n\n${brief}${repoText(rec.repoData, room)}\n---\n\n`;
  }
  return code + ctx + `TASK:\n"""\n${rec.question}\n"""\n\n`;
}
function buildMessages(rec, seat, compact) {
  const doc = currentDoc(rec);
  let user = buildIntro(rec, compact, seat);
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
  const user = buildIntro(rec, compact, seat, 'review') + `FINAL DRAFT (${currentAuthor(rec)}):\n<<<\n${currentDoc(rec)}\n>>>\n\n` +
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
  const user = buildIntro(rec, compact, rec.moderator, 'review') + `LATEST DRAFT (${currentAuthor(rec)}):\n<<<\n${currentDoc(rec)}\n>>>\n\n` +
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
    parentId: parent?.id || null, parentQuestion: parent?.question || '', context: parent ? buildContext(parent) : '', repoData: parent ? parent.repoData || null : S.repoPick || null,
    rounds: parent ? parent.rounds : S.settings.rounds, length: S.settings.length,
    devil: S.settings.devil && seats.length >= 3, autoReplace: S.settings.autoReplace, factCheck: S.settings.factCheck, diverse: S.settings.diverse, compact: false,
    seats, moderator: mod ? { ...seatFromModel(mod, 0), idx: 'M', label: 'Editor', color: MOD_COLOR } : null,
    notices, rosterLog: [], feed: [], summary: null, failedRefs: [], status: 'running', version: 0, checks: {},
    fromValidate: parent?.kind === 'validate', targetRepo: parent?.repo || parent?.targetRepo || parent?.repoData?.repo || (!parent && S.repoPick?.repo) || null,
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
    if (!rec.feed.length) await ensureBriefing(rec);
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
    const name = enc.encode(f.path), data = f.b64 ? bytesOfB64(f.b64) : enc.encode(f.text), crc = crc32(data);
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
  const files = [...filesOf(finalDocOf(rec)), ...(rec.assets || []).map(a => ({ path: a.path, b64: a.b64 }))];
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
    ${rec.parentId ? `<button class="btn sm" data-open="${rec.parentId}" style="margin:6px 0">↩ ${rec.fromValidate ? 'Fixing' : 'Built from'}: ${esc(rec.parentQuestion.length > 60 ? rec.parentQuestion.slice(0, 60) + '…' : rec.parentQuestion)}</button>` : ''}
    <div class="q">${esc(rec.question)}</div>
    <div class="chips">${(rec.order || rec.seats.map(s => s.idx)).map(i => rec.seats.find(s => s.idx === i)).filter(Boolean).map((s, k) => `<span class="chip ${s.status === 'dropped' ? 'dropped' : ''}" style="--c:${s.color}"><span class="dot"></span>${k + 1}. ${esc(s.label)}: ${esc(s.name)}${rec.devil && s.idx === rec.devilIdx ? ' (red team)' : ''}${sstHTML(rec, s)}</span>`).join('')}
    ${rec.moderator ? `<span class="chip" style="--c:${MOD_COLOR}"><span class="dot"></span>Editor: ${esc(rec.moderator.name)}</span>` : ''}</div></div>`;
  h += '<!--ACTIONS-->'; // the buttons go at the top, under the question
  for (const n of rec.notices) h += `<div class="notice">⚠ ${esc(n)}</div>`;
  h += fewSeatsHTML(rec);
  h += briefingHTML(rec);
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
        ${files.length ? `<button class="btn sm" data-act="bZip">⬇ Files (${files.length + (rec.assets?.length || 0)})</button>` : ''}
        <button class="btn sm" data-act="bPrompt">🤖 Build prompt</button>
        <button class="btn sm" data-act="bGitHub">📤 Send to GitHub</button>
        ${(rec.sent || []).some(x => x.site) ? '<button class="btn sm" data-act="bValidate">🔎 Validate</button>' : ''}
        ${!running && pictureRefs(rec).length ? `<button class="btn sm" data-act="bPics">🎨 Make missing pictures (${pictureRefs(rec).length})</button>` : ''}
      </div>
      ${(rec.sent || []).length ? `<div class="small muted" style="margin:4px 0">Sent to GitHub: ${rec.sent.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.repo)}${x.pr ? ' #' + x.pr : ''}</a>${x.site ? ` (<a href="${esc(x.site)}" target="_blank" rel="noopener">site</a>)` : ''}`).join(' · ')}</div>` : ''}
      <div class="body doc${S.checklist ? ' checklist' : ''}">${md(doc)}</div></section>`;
    h += picturesHTML(rec);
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
    actions.push(`<button class="btn" data-act="toggleAll">${S.open.size ? 'Collapse all' : 'Expand all'}</button>`);
    actions.push('<button class="btn" data-act="reask">✎ Edit &amp; redo</button>', '<button class="btn" data-act="diag">🩺 Diagnostics</button>');
  }
  h = h.replace('<!--ACTIONS-->', actions.length ? `<div class="actions top">${actions.join('')}</div>` : '');
  if (rec.feed.length) h += `<div class="round-h" style="margin-top:18px">How the team got there</div>`;
  for (const r of rec.feed) {
    h += `<div class="round-h">${r.kind === 'review' ? 'Review' : 'Lap ' + r.n} · ${esc(r.title)}</div>`;
    h += r.turns.map(t => turnHTML(t.version ? { ...t, label: `${t.label} · v${t.version}` } : t)).join('');
  }
  if (running) h += stickyHTML(rec, 'Stop build');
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
  const files = [...filesOf(finalDocOf(rec)), ...(rec.assets || []).map(a => ({ path: a.path, b64: a.b64 }))];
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
      const b = await gh(`${R}/git/blobs`, { method: 'POST', body: f.b64 ? { content: f.b64, encoding: 'base64' } : { content: f.text, encoding: 'utf-8' } });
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
    if (o.autoMerge) {
      // Merge it straight away: the site updates without stopping, and the pull request keeps GitHub's Revert button as an undo.
      try {
        await step(`Merge pull request #${pr.number}`, 'pr', async () => {
          for (let i = 0; ; i++) { // GitHub needs a moment to work out whether a new pull request can be merged
            try { return await gh(`${R}/pulls/${pr.number}/merge`, { method: 'PUT', body: { merge_method: 'squash', commit_title: `${msg} (#${pr.number})` } }); }
            catch (e) { if (i < 4 && (e.status === 405 || e.status === 409)) { await new Promise(r => setTimeout(r, 1500)); continue; } throw e; }
          }
        });
        result.merged = true;
        gh(`${R}/git/refs/heads/${branch}`, { method: 'DELETE' }).catch(() => {}); // tidy up the temporary branch
      } catch (e) {
        if (!e.done) throw e;
        log('ℹ The pull request is still open: merge it on GitHub (open it below → Merge pull request).');
      }
    }
  } else {
    await step(`Add it to ${base}`, 'files', () => gh(`${R}/git/refs/heads/${base}`, { method: 'PATCH', body: { sha: commit.sha } }));
    result.url = `https://github.com/${owner}/${repo}/commit/${commit.sha}`;
  }
  if (o.pages) {
    try {
      await step('Turn on GitHub Pages', 'pages', () => gh(`${R}/pages`, { method: 'POST', body: { source: { branch: base, path: '/' } } }).catch(e => { if (e.status === 409) return null; throw e; }));
      result.site = `https://${owner.toLowerCase()}.github.io/${repo}/`;
      log(result.pr && !result.merged ? `ℹ The site goes live after you merge the pull request: ${result.site}` : `ℹ The site goes live in a few minutes: ${result.site}`);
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
      <div class="seg" id="ghModeSeg">${[['pr', 'Pull request'], ['auto', 'Auto-merge'], ['main', 'Straight to main']].map(([k, l]) => `<button data-ghmode="${k}" class="${(S.settings.ghMode || 'pr') === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <label class="toggle"><div><div class="t">Turn on GitHub Pages</div><div class="d">Publishes the site at your-name.github.io/repo. Free for public repositories.</div></div><span class="switch"><input type="checkbox" id="ghPages"${hasSite ? ' checked' : ''}><span></span></span></label>
      <label class="toggle"><div><div class="t">Checklist issue</div><div class="d">Adds an issue with the guide's steps as tick boxes.</div></div><span class="switch"><input type="checkbox" id="ghIssues"><span></span></span></label>
      <label class="toggle" id="ghPublicWrap" style="display:none"><div><div class="t">Public repository</div><div class="d">Needed for free GitHub Pages. Anyone can see the files.</div></div><span class="switch"><input type="checkbox" id="ghPublic"${hasSite ? ' checked' : ''}><span></span></span></label>
      <div id="ghLog" class="ghlog"></div>
      <button class="btn primary block" data-gh="send">Send</button>
      <button class="btn block" data-gh="close">Close</button>
    </div>
    <p class="small muted" id="ghHint">A pull request lets you look over the files on GitHub before they go live. Files with the same name in the repository are replaced.</p></div>`;
  el.classList.remove('hidden');
  let mode = S.settings.ghMode || 'pr', busy = false;
  const HINT = {
    pr: 'A pull request lets you look over the changes on GitHub, then tap Merge. Nothing goes live until you do.',
    auto: 'Opens a pull request and merges it straight away: the site updates without stopping, and GitHub keeps a Revert button on the pull request to undo it.',
    main: 'Puts the files straight onto the main branch. Fastest, but there is no pull request to look back at or revert.',
  };
  const sel = $('#ghRepo');
  const sync = () => {
    const isNew = sel.value === '__new';
    $('#ghNewWrap').style.display = isNew ? '' : 'none';
    $('#ghPublicWrap').style.display = isNew ? '' : 'none';
    $('#ghModeSeg').style.display = isNew ? 'none' : '';
    $('#ghHint').textContent = isNew
      ? 'A new repository gets the files straight away (there is nothing to review against). Creating repositories needs the token\'s Administration permission.'
      : HINT[mode] + ' Files with the same name in the repository are replaced.';
  };
  ghRepos().then(list => {
    if (!$('#ghRepo')) return;
    const last = rec.sent?.[rec.sent.length - 1]?.repo || rec.targetRepo;
    sel.innerHTML = list.map(r => `<option value="${esc(r.full)}"${r.full === last ? ' selected' : ''}>${esc(r.full)}${r.priv ? ' (private)' : ''}</option>`).join('') + '<option value="__new">+ Create a new repository</option>';
    if (!list.length) sel.value = '__new';
    sync();
  }).catch(e => { sel.innerHTML = '<option value="__new">+ Create a new repository</option>'; sync(); toast(ghExplain(e, 'files'), 6000); });
  sel.onchange = sync;
  el.onclick = async e => {
    const m = e.target.closest('[data-ghmode]');
    if (m) { mode = m.dataset.ghmode; S.settings.ghMode = mode; saveSettings(); document.querySelectorAll('[data-ghmode]').forEach(b => b.classList.toggle('on', b === m)); sync(); return; }
    const b = e.target.closest('[data-gh]'); if (!b) return;
    if (b.dataset.gh === 'close') { if (!busy) { el.classList.add('hidden'); el.innerHTML = ''; render(); } return; }
    if (busy) return;
    const isNew = sel.value === '__new';
    const o = { repo: isNew ? null : sel.value, newName: isNew ? $('#ghNew').value.trim().replace(/[^\w.-]+/g, '-') : null, pr: mode !== 'main', autoMerge: mode === 'auto', pages: $('#ghPages').checked, issues: $('#ghIssues').checked, public: $('#ghPublic').checked };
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
      out.insertAdjacentHTML('beforeend', `<div class="ok" style="margin-top:8px"><b>Done.</b> <a href="${esc(r.url)}" target="_blank" rel="noopener">${r.pr ? `${r.merged ? 'Merged' : 'Open'} pull request #${r.pr}` : 'Open on GitHub'} ↗</a>${r.site ? ` · <a href="${esc(r.site)}" target="_blank" rel="noopener">Site ↗</a>` : ''}${r.issue ? ` · <a href="${esc(r.issue)}" target="_blank" rel="noopener">Checklist ↗</a>` : ''}</div>`);
      b.textContent = 'Sent ✓';
    } catch (er) {
      if (!er.done) log('✗ ' + ghExplain(er, 'files'));
      b.disabled = false; b.textContent = 'Try again';
    }
    busy = false;
  };
}

// ---------------------------------------------------------------- validate
// Give MAGI a web address (or a build you sent to GitHub). Your relay reads the page and takes an iPhone
// screenshot, MAGI runs its own checks, then the panel reviews it (one seat plays red team) and the
// moderator writes a report. Red team = look only: nothing is attacked, no passwords are tried.
const PRESENCE = /(^|\.)(instagram\.com|x\.com|twitter\.com|tiktok\.com|facebook\.com|fb\.com|threads\.net|linkedin\.com|youtube\.com|youtu\.be|pinterest\.[a-z.]+|snapchat\.com|twitch\.tv|reddit\.com|bsky\.app|linktr\.ee|beacons\.ai|behance\.net|dribbble\.com|etsy\.com|medium\.com|substack\.com|soundcloud\.com|open\.spotify\.com)$/i;
const SITE_CATS = ['First impression & design', 'Clarity & content', 'Mobile & speed', 'Trust, sharing & search', 'Security'];
const PRESENCE_CATS = ['Visual appeal', 'Uniqueness & memorability', 'Brand consistency', 'Bio & clarity', 'Engagement potential'];
function normURL(raw) {
  let u = String(raw || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { const x = new URL(u); return x.hostname.includes('.') ? x.href : ''; } catch { return ''; }
}
const isPresence = u => { try { return PRESENCE.test(new URL(u).hostname); } catch { return false; } };
/** Can this model look at a picture? (The catalog says so for OpenRouter and GitHub; otherwise go by name.) */
function canSee(target) {
  if (S.noVision.has(target.ref)) return false;
  const m = findModel(target.ref);
  if (typeof m?.vision === 'boolean' && m.vision) return true;
  const id = String(target.id).toLowerCase();
  if (target.provider === 'google') return /gemini|gemma-3-(4|12|27)b/.test(id);
  if (typeof m?.vision === 'boolean' && target.provider === 'openrouter') return false;
  return /llama-4|vision|-vl\b|-vl-|gpt-4o|gpt-4\.1|gpt-5|pixtral|gemma-3|mistral-(small|medium)-3|grok-(2-)?vision/.test(id);
}

async function relayCall(path, body, signal) {
  const base = relayURL();
  if (!base) { const e = new Error('No relay address saved'); e.status = 0; throw e; }
  const res = await fetch(base + path, body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }
    : { signal });
  let j = null; try { j = await res.json(); } catch {}
  if (!res.ok) {
    const e = new Error(j?.error?.message || (typeof j?.error === 'string' ? j.error : '') || `${res.status} ${res.statusText}`);
    e.status = res.status; throw e;
  }
  return j;
}
function relayExplain(e, what) {
  if (e.name === 'AbortError') return 'stopped';
  if (e.status === 404) return 'your relay is an older version. Update it: paste the new worker.js (Settings → Validate → guide).';
  if (e.status === 501 && what === 'webchat') return 'website chat is not set up on your relay yet (guide, step 7).';
  if (e.status === 404 && what === 'webchat') return 'your relay is an older version without website chat. Update it (guide, step 7).';
  if (e.status === 501) return what === 'image' ? 'making pictures is not set up on your relay yet (guide, step 6).' : 'screenshots are not set up on your relay yet (guide, step 5).';
  if (e.status === 403 && /only works for the MAGI/i.test(e.message)) return 'your relay refused MAGI (check ALLOWED_ORIGINS in worker.js).';
  if (e instanceof TypeError) return "couldn't reach your relay. Check its address in Settings.";
  return e.message || String(e);
}
async function relayCheck() {
  if (!relayURL()) return toast('Paste your relay address first');
  toast('Checking relay…');
  try {
    const j = await relayCall('/status');
    S.settings.relayInfo = { at: Date.now(), version: j.version, render: !!j.render, image: !!j.image, webchat: !!j.webchat };
    const missing = [!j.render && 'screenshots (guide step 5)', !j.image && 'pictures (guide step 6)', !j.webchat && 'website chat (guide step 7)'].filter(Boolean);
    toast(`Relay ready: page checks ✓${j.render ? ' screenshots ✓' : ''}${j.image ? ' pictures ✓' : ''}${j.webchat ? ' website chat ✓' : ''}${missing.length ? '. Not set up yet: ' + missing.join(', ') + '.' : ''}`, 6000);
  } catch (e) {
    S.settings.relayInfo = { at: Date.now(), version: e.status === 404 ? 1 : 0, error: relayExplain(e) };
    toast('Relay: ' + relayExplain(e), 7000);
  }
  saveSettings(); render();
}
function relayStatusHTML() {
  const r = S.settings.relayInfo;
  if (!relayURL()) return '<span class="muted">Not set up</span>';
  if (!r) return '<span class="muted">Not checked yet</span>';
  if (r.version >= 2) return `<span class="ok">✓ Page checks</span> ${r.render ? '<span class="ok">✓ Screenshots</span>' : '<span class="err">✗ Screenshots</span>'} ${r.image ? '<span class="ok">✓ Pictures</span>' : '<span class="err">✗ Pictures</span>'} ${r.webchat ? '<span class="ok">✓ Website chat</span>' : '<span class="err">✗ Website chat</span>'}${r.version < 5 ? ` <span class="err">Relay ${r.version}: update to 5 for GitHub models</span>` : ` <span class="muted">(relay ${r.version})</span>`}`;
  if (r.version === 1) return '<span class="err">Needs updating</span>';
  return `<span class="err">✗ ${esc(r.error || 'Not reachable')}</span>`;
}

// ---- secrets that should never be in a public page or repository
const SECRETS = [
  [/AKIA[0-9A-Z]{16}/g, 'Amazon (AWS) access key', 'bad'],
  [/AIza[0-9A-Za-z_-]{35}/g, 'Google API key', 'warn'], // Firebase/Maps web keys are meant to be public, but must be restricted
  [/\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/g, 'GitHub token', 'bad'],
  [/\bsk-(?:proj-|ant-[a-z0-9]+-)?[A-Za-z0-9_-]{24,}/g, 'AI service secret key (OpenAI / Anthropic style)', 'bad'],
  [/\bsk-or-v1-[a-f0-9]{40,}/g, 'OpenRouter API key', 'bad'],
  [/\bgsk_[A-Za-z0-9]{40,}/g, 'Groq API key', 'bad'],
  [/\b[rs]k_live_[0-9A-Za-z]{20,}/g, 'Stripe secret key', 'bad'],
  [/\bxox[abprs]-[0-9A-Za-z-]{10,}/g, 'Slack token', 'bad'],
  [/-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g, 'Private key', 'bad'],
];
function findSecrets(text, where) {
  const out = [];
  for (const [re, what, level] of SECRETS) {
    for (const m of String(text || '').match(re) || []) {
      if (!out.some(x => x.sample === m.slice(0, 8) + '…')) out.push({ what, where, level, sample: m.slice(0, 8) + '…' });
    }
  }
  return out;
}

/** What is on the page: meta tags, links, scripts, forms, text. */
function pageFacts(html, url) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  let base = null; try { base = new URL(url); } catch {}
  const abs = h => { try { return new URL(h, base || undefined).href; } catch { return h; } };
  const meta = n => doc.querySelector(`meta[name="${n}" i], meta[property="${n}" i]`)?.getAttribute('content')?.trim() || '';
  const https = base?.protocol === 'https:';
  const links = [...doc.querySelectorAll('a')].map(a => ({
    text: (a.textContent || a.getAttribute('aria-label') || a.querySelector('img')?.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    href: (a.getAttribute('href') || '').trim(), blank: a.getAttribute('target') === '_blank', rel: a.getAttribute('rel') || '',
  }));
  const imgs = [...doc.querySelectorAll('img')];
  const mixed = https ? [...doc.querySelectorAll('script[src^="http:" i], iframe[src^="http:" i], link[rel~="stylesheet" i][href^="http:" i], img[src^="http:" i], source[src^="http:" i], form[action^="http:" i]')]
    .map(e => ({ tag: e.tagName.toLowerCase(), url: e.getAttribute('src') || e.getAttribute('href') || e.getAttribute('action') })) : [];
  const f = {
    title: (doc.title || '').trim(), desc: meta('description'), ogTitle: meta('og:title'), ogDesc: meta('og:description'), ogImage: meta('og:image'),
    viewport: meta('viewport'), lang: doc.documentElement.getAttribute('lang') || '', referrerMeta: meta('referrer'),
    icon: !!doc.querySelector('link[rel~="icon" i], link[rel="apple-touch-icon" i]'), canonical: doc.querySelector('link[rel="canonical" i]')?.getAttribute('href') || '',
    cspMeta: doc.querySelector('meta[http-equiv="content-security-policy" i]')?.getAttribute('content') || '',
    h1: [...doc.querySelectorAll('h1')].map(h => h.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 3),
    links: links.slice(0, 60), nLinks: links.length,
    scripts: [...doc.querySelectorAll('script[src]')].map(s => ({ src: abs(s.getAttribute('src')), sri: s.hasAttribute('integrity') })),
    iframes: [...doc.querySelectorAll('iframe[src]')].map(s => abs(s.getAttribute('src'))).slice(0, 10),
    forms: [...doc.querySelectorAll('form')].map(fm => ({ action: fm.getAttribute('action') || '', method: (fm.getAttribute('method') || 'get').toLowerCase(), password: !!fm.querySelector('input[type="password" i]'), fields: fm.querySelectorAll('input, textarea, select').length })),
    nImg: imgs.length, noAlt: imgs.filter(i => !i.hasAttribute('alt')).length, mixed,
  };
  doc.querySelectorAll('script, style, noscript, svg, template').forEach(e => e.remove());
  const text = (doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
  f.text = text.slice(0, 8000); f.words = wc(text);
  return f;
}
const hostOf = u => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };
const siteOf = h => h.split('.').slice(-2).join('.');
function hostingOf(ins) {
  const h = ins.headers || {}, host = hostOf(ins.finalUrl);
  if (/\.github\.io$/.test(host) || /github/i.test(h.server || '')) return 'GitHub Pages';
  if (h['x-vercel-id'] || /vercel/i.test(h.server || '')) return 'Vercel';
  if (/netlify/i.test(h.server || '') || h['x-nf-request-id']) return 'Netlify';
  if (/\.pages\.dev$/.test(host)) return 'Cloudflare Pages';
  if (h['cf-ray']) return 'behind Cloudflare';
  if (/wix/i.test(h['x-wix-request-id'] ? 'wix' : h.server || '')) return 'Wix';
  if (/squarespace/i.test(h.server || '')) return 'Squarespace';
  if (h['x-shopid'] || /shopify/i.test(h['powered-by'] || '')) return 'Shopify';
  return h.server ? `server says "${h.server.slice(0, 40)}"` : 'unknown';
}

/** MAGI's own checks. Each: { group, level: bad | warn | info | ok, label, detail }. */
function analyze(rec, ins, shot, f, repo, secrets) {
  const c = [], add = (group, level, label, detail = '') => c.push({ group, level, label, detail });
  const SEC = 'Security', SHARE = 'Sharing & search', SPEED = 'Speed & mobile';
  const H = k => (ins.headers || {})[k] || '';
  const url = ins.finalUrl || rec.url, host = hostOf(url), https = /^https:/i.test(url);
  if (ins.error) add(SPEED, 'bad', 'MAGI could not read the page', ins.error);
  if (ins.status >= 400) add(SPEED, 'bad', `The page answers with an error (code ${ins.status})`);
  else if (ins.status) add(SPEED, 'ok', `The page loads (code ${ins.status})`);
  if ((ins.chain || []).length > 2) add(SPEED, 'warn', `${ins.chain.length - 1} redirects before the page loads`, ins.chain.map(x => `${x.status} ${x.url}`).join(' → '));
  if (shot?.screenshot) add(SPEED, 'ok', 'iPhone screenshot taken');
  else add(SPEED, 'info', 'No screenshot', shot?.error || 'Screenshots are not set up on your relay.');
  if (rec.presence) {
    const wall = /\/(accounts\/)?login|\/i\/flow\/login|signin|\/auth\b/i.test(url) || (/log ?in|sign ?in/i.test(f.title + ' ' + f.text.slice(0, 400)) && f.words < 120);
    if (wall) add(SHARE, 'info', 'The site showed a login screen to MAGI', 'Profiles behind a login can only be judged from their public preview (title, description, image).');
    add(SHARE, f.ogImage ? 'ok' : 'warn', f.ogImage ? 'Has a preview image for shares' : 'No preview image when the link is shared');
    if (f.ogTitle || f.title) add(SHARE, 'info', `Preview title: "${(f.ogTitle || f.title).slice(0, 90)}"`);
    if (f.ogDesc || f.desc) add(SHARE, 'info', `Preview text: "${(f.ogDesc || f.desc).slice(0, 160)}"`);
    return c;
  }
  // ---- security (look only)
  add(SEC, https ? 'ok' : 'bad', https ? 'Uses HTTPS' : 'Not using HTTPS', https ? '' : 'Anyone on the same Wi-Fi can read or change the page on its way to the visitor.');
  if (ins.httpRedirect === true) add(SEC, 'ok', 'http:// sends visitors to https://');
  else if (ins.httpRedirect === false) add(SEC, 'warn', 'http:// does not redirect to https://', 'Visitors who type the address without https:// get an unprotected page.');
  add(SEC, H('strict-transport-security') ? 'ok' : 'warn', H('strict-transport-security') ? 'Browsers are told to always use HTTPS (HSTS)' : 'No HSTS header', H('strict-transport-security') ? '' : 'Browsers are not told to always use HTTPS for this site.');
  const csp = H('content-security-policy') || f.cspMeta;
  add(SEC, csp ? 'ok' : 'warn', csp ? 'Has a Content-Security-Policy' : 'No Content-Security-Policy', csp ? csp.slice(0, 200) : 'A CSP limits which scripts may run, so injected or hijacked scripts can do less damage. On GitHub Pages it can be added as a <meta http-equiv="Content-Security-Policy"> tag.');
  const framing = H('x-frame-options') || /frame-ancestors/i.test(H('content-security-policy'));
  add(SEC, framing ? 'ok' : 'info', framing ? 'Other sites cannot show it inside a frame' : 'Other sites can show this page inside a frame', framing ? '' : 'Matters if the page has buttons or forms someone could trick visitors into tapping (clickjacking). Needs an X-Frame-Options or frame-ancestors header, which GitHub Pages cannot set.');
  if (!H('x-content-type-options')) add(SEC, 'info', 'No X-Content-Type-Options: nosniff header');
  const leak = [H('server'), H('x-powered-by')].filter(x => /\d/.test(x));
  if (leak.length) add(SEC, 'info', 'The server reveals its software version', leak.join(', '));
  const ck = H('set-cookie');
  if (ck && !/secure/i.test(ck)) add(SEC, 'warn', 'A cookie is set without the Secure flag', ck.slice(0, 160));
  if (ck && !/httponly/i.test(ck)) add(SEC, 'info', 'A cookie can be read by page scripts (no HttpOnly)');
  const TAG = { img: 'an image', source: 'a video or sound file', script: 'a script', iframe: 'a frame', link: 'a stylesheet', form: 'a form' };
  for (const m of f.mixed) add(SEC, m.tag === 'img' || m.tag === 'source' ? 'warn' : 'bad', `Loads ${TAG[m.tag] || m.tag} over plain http://`, `${m.url}: on an https page, browsers block or flag this. Use an https:// address.`);
  for (const fm of f.forms) {
    if (/^http:/i.test(fm.action)) add(SEC, 'bad', 'A form sends its data over plain http://', fm.action);
    if (fm.password) add(SEC, 'info', 'The page has a login form', 'Logins should be protected against password guessing (rate limits, 2-step verification). MAGI does not test this.');
  }
  const third = f.scripts.filter(s => hostOf(s.src) && siteOf(hostOf(s.src)) !== siteOf(host));
  const noSri = third.filter(s => !s.sri);
  if (noSri.length) add(SEC, 'warn', noSri.length > 1 ? `${noSri.length} scripts from other sites run with full control of the page` : 'A script from another site runs with full control of the page', [...new Set(noSri.map(s => hostOf(s.src)))].join(', ') + '. If one of those sites is hacked, so is this page. Pin each with integrity="…" (SRI) or host the file yourself.');
  else if (third.length) add(SEC, 'ok', 'Scripts from other sites are pinned with integrity checks');
  const openers = f.links.filter(l => l.blank && !/noopener|noreferrer/i.test(l.rel));
  if (openers.length) add(SEC, 'info', `${openers.length} link${openers.length > 1 ? 's open' : ' opens'} a new tab without rel="noopener"`, 'Modern browsers protect against this by default; adding rel="noopener" is still tidy.');
  for (const s of secrets) add(SEC, s.level, `${s.what} visible in ${s.where}`, s.level === 'bad'
    ? `Starts with ${s.sample}. Anyone can copy it. Revoke it now and create a new one, then keep it out of public files.`
    : `Starts with ${s.sample}. Google web keys (Firebase, Maps) are meant to be public, but only if restricted to your site in Google Cloud → Credentials. Otherwise anyone can run up usage on it.`);
  if (rec.owner) {
    const p = path => (ins.probes || []).filter(x => x.path.endsWith(path));
    const exposed = (ins.probes || []).filter(x => x.exposed);
    const what = { '.git/HEAD': 'Your .git folder is public', '.git/config': 'Your .git folder is public', '.env': 'Your .env file is public', '.DS_Store': 'A .DS_Store file is public' };
    const seen = new Set();
    for (const x of exposed) {
      const k = Object.keys(what).find(k => x.path.endsWith(k));
      if (seen.has(what[k])) continue; seen.add(what[k]);
      add(SEC, k === '.DS_Store' ? 'warn' : 'bad', what[k], `${x.path}: ${k === '.env' ? 'it usually holds passwords and keys. Delete it from the site and change every secret in it.' : k === '.DS_Store' ? 'it lists the names of files in that folder.' : 'anyone can download your whole source code and its history, including anything ever committed.'}`);
    }
    if (!exposed.length && (ins.probes || []).length) add(SEC, 'ok', 'No exposed .git, .env or .DS_Store files');
    if (!p('security.txt').some(x => x.found)) add(SEC, 'info', 'No security.txt', 'Optional: a /.well-known/security.txt file tells people how to report a problem to you.');
    if (!p('robots.txt').some(x => x.found)) add(SHARE, 'info', 'No robots.txt');
    if (!p('sitemap.xml').some(x => x.found)) add(SHARE, 'info', 'No sitemap.xml');
  } else add(SEC, 'info', 'Exposed-file checks skipped', 'MAGI only looks for exposed .git and .env files on sites you say are yours.');
  const hosting = hostingOf(ins);
  if (hosting === 'GitHub Pages') add(SEC, 'info', 'Hosted on GitHub Pages', `Only people with write access to the repository can change this page. The real protection is your GitHub account: two-factor authentication, and tokens limited to one repository with an expiry date.`);
  if (repo?.secrets?.length) for (const s of repo.secrets) add(SEC, s.level, `${s.what} in the repository (${s.where})`, `Starts with ${s.sample}. ${repo.private ? 'The repository is private, but' : 'The repository is public, so anyone can copy it. Even after deleting it,'} it stays in the history: revoke it and create a new one.`);
  if (repo?.risky?.length) add(SEC, 'warn', 'Files in the repository that often hold secrets', repo.risky.join(', '));
  if (repo && !repo.error && !repo.secrets.length) add(SEC, 'ok', `No keys or tokens found in ${repo.files.length} repository file${repo.files.length === 1 ? '' : 's'}`);
  if (repo?.error) add(SEC, 'info', 'Repository not checked', repo.error);
  // ---- sharing & search
  add(SHARE, f.title ? 'ok' : 'bad', f.title ? `Title: "${f.title.slice(0, 80)}"` : 'No page title');
  add(SHARE, f.desc ? 'ok' : 'warn', f.desc ? 'Has a description for search results' : 'No meta description', f.desc ? f.desc.slice(0, 160) : 'Search engines and some apps show this under the title.');
  add(SHARE, f.ogImage ? 'ok' : 'warn', f.ogImage ? 'Has a preview image for shares (og:image)' : 'No preview image when the link is shared', f.ogImage ? '' : 'Add <meta property="og:image"> and og:title, so links in messages and social posts look good.');
  if (!f.icon) add(SHARE, 'info', 'No favicon / Home Screen icon');
  if (!f.lang) add(SHARE, 'info', 'No language set (<html lang="…">)');
  if (!f.h1.length) add(SHARE, 'info', 'No main heading (<h1>)');
  if (f.noAlt) add(SHARE, 'warn', `${f.noAlt} image${f.noAlt > 1 ? 's have' : ' has'} no alt text`, 'Screen readers and search engines cannot tell what they show.');
  const dead = f.links.filter(l => !l.href || l.href === '#' || /^javascript:/i.test(l.href) || /example\.(com|org)|yourusername|your-?name|placeholder/i.test(l.href));
  if (dead.length) add(SHARE, 'bad', `${dead.length} link${dead.length > 1 ? 's go' : ' goes'} nowhere or to a placeholder`, dead.slice(0, 6).map(l => `"${l.text || '(no text)'}" → ${l.href || '(empty)'}`).join('; '));
  if (/lorem ipsum|your (name|tagline|bio) here|placeholder|example\.com/i.test(f.text)) add(SHARE, 'bad', 'Placeholder text is still on the page', (f.text.match(/.{0,40}(lorem ipsum|your (name|tagline|bio) here|placeholder|example\.com).{0,40}/i) || [''])[0]);
  // ---- speed & mobile
  add(SPEED, f.viewport ? 'ok' : 'bad', f.viewport ? 'Set up for phone screens (viewport)' : 'Not set up for phone screens', f.viewport ? '' : 'Without <meta name="viewport"> iPhones show a shrunken desktop page.');
  if (ins.ms) add(SPEED, ins.ms < 1000 ? 'ok' : ins.ms < 3000 ? 'warn' : 'bad', `The server answered in ${(ins.ms / 1000).toFixed(1)} s`);
  const kb = Math.round((ins.bytes || 0) / 1024);
  if (kb > 300) add(SPEED, 'warn', `The page source is large (${kb} KB)`);
  if (f.scripts.length > 12) add(SPEED, 'warn', `${f.scripts.length} script files`, 'Many scripts slow down the first load on phones.');
  return c;
}

async function scanRepo(rec, signal) {
  const [o, r] = rec.repo.split('/');
  const info = await gh(`/repos/${o}/${r}`);
  const tree = await gh(`/repos/${o}/${r}/git/trees/${encodeURIComponent(info.default_branch || 'main')}?recursive=1`);
  const blobs = (tree.tree || []).filter(x => x.type === 'blob');
  const textish = /\.(html?|css|m?js|ts|jsx|tsx|json|md|txt|ya?ml|toml|py|rb|php|sh|xml|svg|ini|cfg|conf|env)$|(^|\/)(\.env[^/]*|\.npmrc|Dockerfile|\.gitignore|CNAME)$/i;
  const files = [], secrets = [];
  for (const b of blobs.filter(x => textish.test(x.path) && (x.size || 0) < 100000).slice(0, 40)) {
    if (signal?.aborted) break;
    const j = await gh(`/repos/${o}/${r}/git/blobs/${b.sha}`);
    const text = new TextDecoder().decode(Uint8Array.from(atob(String(j.content || '').replace(/\s/g, '')), ch => ch.charCodeAt(0)));
    files.push({ path: b.path, text });
    secrets.push(...findSecrets(text, b.path));
  }
  const risky = blobs.map(x => x.path).filter(p => /(^|\/)(\.env(\.|$)|id_rsa|id_ed25519|.*\.pem$|.*\.p12$|.*\.key$|credentials|secrets?\.(json|ya?ml|txt))/i.test(p));
  return { repo: rec.repo, private: !!info.private, paths: blobs.map(x => x.path).slice(0, 200), files, secrets, risky };
}

async function gatherEvidence(rec) {
  const ev = rec.evidence = { steps: [] };
  const step = (k, text) => { const i = ev.steps.findIndex(s => s.k === k); if (i >= 0) ev.steps[i].text = text; else ev.steps.push({ k, text }); refresh(rec); };
  const sig = S.run.ctrl.signal;
  const scanRepoToo = !!(rec.owner && rec.repo && S.settings.ghToken);
  step('read', '… Reading the page' + (rec.owner ? ', its security settings and files that should not be public' : ' and its security settings'));
  step('shot', '… Taking an iPhone screenshot');
  if (scanRepoToo) step('repo', `… Checking the files in ${rec.repo} for leaked keys`);
  const [ins, shot, repo] = await Promise.all([
    relayCall('/inspect', { url: rec.url, owner: !!rec.owner }, sig)
      .then(j => { step('read', j.error ? `✗ ${j.error}` : `✓ Read the page (code ${j.status}, ${Math.max(1, Math.round((j.bytes || 0) / 1024))} KB, ${((j.ms || 0) / 1000).toFixed(1)} s)`); return j; })
      .catch(e => { step('read', '✗ Could not read the page: ' + relayExplain(e)); return { error: relayExplain(e), failed: true, headers: {}, probes: [] }; }),
    relayCall('/render', { url: rec.url }, sig)
      .then(j => { step('shot', '✓ iPhone screenshot taken'); return j; })
      .catch(e => { step('shot', '✗ No screenshot: ' + relayExplain(e)); return { error: relayExplain(e) }; }),
    scanRepoToo ? scanRepo(rec, sig)
      .then(j => { step('repo', `✓ Checked ${j.files.length} file${j.files.length === 1 ? '' : 's'} in ${rec.repo}`); return j; })
      .catch(e => { step('repo', `✗ Could not read ${rec.repo}: ${ghExplain(e, 'files')}`); return { error: ghExplain(e, 'files'), files: [], secrets: [], risky: [] }; }) : null,
  ]);
  if (S.run?.stopped) return;
  if (ins.failed && !shot.screenshot) { ev.fatal = 'MAGI could not look at the page: ' + ins.error; return; }
  const html = shot.html || ins.html || '';
  const facts = pageFacts(html, ins.finalUrl || rec.url);
  const secrets = findSecrets((ins.html || '') + '\n' + (shot.html || ''), 'the page source');
  ev.inspect = { finalUrl: ins.finalUrl || rec.url, status: ins.status || shot.status || null, chain: ins.chain || [], headers: ins.headers || {}, ms: ins.ms, bytes: ins.bytes, httpRedirect: ins.httpRedirect, probes: ins.probes || [], error: ins.error || '' };
  ev.render = shot.screenshot ? { screenshot: shot.screenshot, title: shot.title || '' } : { error: shot.error || '' };
  ev.hosting = hostingOf(ev.inspect);
  ev.facts = facts;
  ev.pageHtml = (ins.html || shot.html || '').slice(0, 60000);
  if (repo) ev.repo = { ...repo, files: repo.files.map(f => ({ path: f.path, text: f.text.slice(0, 20000) })) };
  ev.checks = analyze(rec, ev.inspect, shot, facts, repo, secrets);
  step('checks', `✓ ${ev.checks.filter(x => x.level === 'bad').length} problems, ${ev.checks.filter(x => x.level === 'warn').length} warnings, ${ev.checks.filter(x => x.level === 'ok').length} passed`);
}

const CHECK_ICON = { bad: '❌', warn: '⚠️', info: 'ℹ️', ok: '✅' };
const LEVEL_ORDER = { bad: 0, warn: 1, info: 2, ok: 3 };
/** The evidence, as text for the models. */
function evidenceText(rec, compact = false) {
  const ev = rec.evidence, f = ev.facts, ins = ev.inspect;
  const cut = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);
  let t = `TYPE: ${rec.presence ? 'social media / creator profile' : 'website'}${rec.owner ? ' (the owner asked for this review)' : ''}\n`;
  t += `ADDRESS: ${rec.url}${ins.finalUrl !== rec.url ? ` → ends up at ${ins.finalUrl}` : ''} · code ${ins.status ?? '?'} · hosting: ${ev.hosting}\n`;
  t += `SCREENSHOT: ${ev.render.screenshot ? 'an iPhone screenshot was taken (attached for models that can see images)' : 'none (' + ev.render.error + ')'}\n\n`;
  t += "MAGI'S AUTOMATIC CHECKS (measured, reliable):\n" + ev.checks.slice().sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
    .filter(x => !compact || x.level !== 'ok')
    .map(x => `- ${CHECK_ICON[x.level]} [${x.group}] ${x.label}${x.detail && !compact ? ': ' + cut(x.detail, 260) : ''}`).join('\n') + '\n\n';
  if (!rec.presence) {
    const keep = ['strict-transport-security', 'content-security-policy', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'permissions-policy', 'server', 'x-powered-by', 'cache-control'];
    const hs = keep.filter(k => ins.headers[k]).map(k => `${k}: ${cut(ins.headers[k], 160)}`);
    if (hs.length) t += `SECURITY-RELATED RESPONSE HEADERS:\n${hs.join('\n')}\n\n`;
  }
  t += `PAGE TITLE: ${f.title || '(none)'}\nDESCRIPTION: ${f.desc || '(none)'}\nSHARE PREVIEW: title "${f.ogTitle || '-'}", text "${cut(f.ogDesc || '-', 200)}", image ${f.ogImage ? 'yes' : 'no'}\n`;
  if (f.h1.length) t += `MAIN HEADING: ${f.h1.join(' | ')}\n`;
  const links = f.links.slice(0, compact ? 15 : 40).map(l => `- "${l.text || '(no text)'}" → ${l.href || '(empty)'}`).join('\n');
  if (links) t += `\nLINKS ON THE PAGE (${f.nLinks}):\n${links}\n`;
  if (!rec.presence && f.scripts.length) t += `\nSCRIPT FILES: ${f.scripts.map(s => s.src + (s.sri ? ' (pinned)' : '')).slice(0, 12).join(', ')}\n`;
  if (!rec.presence && f.forms.length) t += `FORMS: ${f.forms.map(x => `${x.method.toUpperCase()} ${x.action || '(same page)'} with ${x.fields} fields${x.password ? ', password' : ''}`).join('; ')}\n`;
  if (f.iframes.length) t += `EMBEDDED FRAMES: ${f.iframes.join(', ')}\n`;
  t += `\nVISIBLE TEXT (${f.words} words${f.words > (compact ? 250 : 900) ? ', shortened' : ''}):\n"""\n${f.text.split(' ').slice(0, compact ? 250 : 900).join(' ')}\n"""\n`;
  if (ev.repo?.paths?.length && !compact) t += `\nREPOSITORY ${ev.repo.repo} (${ev.repo.private ? 'private' : 'public'}) FILES: ${ev.repo.paths.slice(0, 60).join(', ')}\n`;
  return t;
}
/** Attach the screenshot for models that can see. */
function withShot(rec, target, user, attach) {
  const img = rec.evidence?.render?.screenshot;
  if (!attach || !img || !canSee(target)) return user;
  return [{ type: 'text', text: user }, { type: 'image_url', image_url: { url: img } }];
}
function validateSys(rec, seat, seeing) {
  const red = seat.idx === rec.devilIdx;
  const sys = [
    `You are ${seat.label}, one of several AI models from different companies reviewing a live ${rec.presence ? 'social media profile' : 'web page'} together.`,
    `Participants: ${participants(rec)}. Identities are hidden so that reviews are judged on merit.`,
    dateNote(),
    `In the transcript, your own earlier replies are marked "${seat.label} (you)".`,
    'Rules:',
    '- Base every finding on the EVIDENCE that MAGI collected with its own tools' + (seeing ? ' and on the attached iPhone screenshot. Judge the look and layout from the screenshot.' : '. You cannot see the screenshot: judge the look only from the page text and code, and say so.'),
    "- Never invent findings. If the evidence does not show something, say \"not checked\" rather than guessing. MAGI's automatic checks were measured: do not contradict them without a clear reason.",
    '- Quote the exact link, text, header or element you mean, and give each problem a concrete fix the owner can do (exact tag, setting or wording).',
    `- Keep every reply under ${words(rec)} words. No preamble, no sign-off.`,
    '- Refer to other participants by seat (e.g. "Seat B").',
  ];
  if (rec.compact) sys.push('- COMPACT MODE: write tersely. Bullet points only. Every word must carry information.');
  if (red && !rec.presence) sys.push('- SPECIAL ROLE: you are the red team. Look at the site the way an attacker would, using only the evidence: what could someone read, copy, tamper with, impersonate or abuse? How could someone change this page without the owner\'s permission (the hosting account, the code repository, scripts loaded from other sites, the domain, forms, exposed files, leaked keys)? For each way in: how likely it is, the damage, and the exact fix. Describe risks and fixes only, never step-by-step attack instructions. If it is a simple static page with little to attack, say so plainly instead of inventing threats.');
  if (red && rec.presence) sys.push('- SPECIAL ROLE: you are the tough critic. Say what makes this profile forgettable or generic, what a competitor could easily copy, and how easy it would be to impersonate (lookalike handles, copied photo or bio), plus what protects against that (verification, consistent handles and links, a linked website). Do not soften it.');
  return sys.join('\n');
}
function validateIntro(rec, compact) {
  return `${rec.presence ? 'PROFILE' : 'PAGE'}: ${rec.url}\n` +
    (rec.purpose ? `WHAT IT IS FOR (from the owner): ${rec.purpose}\n` : 'The owner did not say what it is for: work it out from the page.\n') +
    `\nEVIDENCE:\n${evidenceText(rec, compact)}\n`;
}
function validateMessages(rec, seat, n, prior, compact) {
  const cats = rec.presence ? PRESENCE_CATS : SITE_CATS;
  const seeing = n === 1 && !!rec.evidence.render.screenshot && canSee(seat);
  let user = validateIntro(rec, compact || n > 1);
  if (n === 1) {
    user += '\nThis is the first round: you cannot see the other reviews yet. Review it independently. Reply in Markdown with exactly these sections:\n' +
      '## First impression\n(2–3 sentences: what it is, who it is for, whether it works at a glance)\n' +
      '## Strengths\n(bullets)\n' +
      '## Problems\n(bullets, most important first; start each with [High], [Medium] or [Low], and give the exact fix)\n' +
      `## Scores\n${cats.map(c => `${c}: N/10`).join('\n')}\n` +
      '## Worth\n(one or two sentences: is it doing its job, and which single change would add the most value?)';
  } else {
    const last = n === rec.rounds;
    const mine = prior.replace(new RegExp(`\\*\\*${seat.label}( · [a-z ]+)?:\\*\\*`, 'g'), m => m.replace(':**', ' (you):**'));
    user += `\nREVIEWS SO FAR:\n\n${mine}\n\nThis is challenge round ${n - 1} of ${rec.rounds - 1}${last ? ' (the final round)' : ''}:\n` +
      '1. Where another seat got something wrong, say so and why (check it against the evidence).\n' +
      '2. The most important problem the others missed, if any.\n' +
      '3. Where you agree, briefly.\n' +
      `4. Your updated scores under "## Scores" (same categories: ${cats.join(', ')}), then a line starting "Changed:" saying what you changed and why (or "nothing").`;
  }
  return [{ role: 'system', content: validateSys(rec, seat, seeing) }, { role: 'user', content: withShot(rec, seat, user, n === 1) }];
}
function reportMessages(rec, compact) {
  const cats = rec.presence ? PRESENCE_CATS : SITE_CATS;
  const crowd = crowding(rec), kin = sameCompanyAsModerator(rec);
  const red = rec.seats.find(s => s.idx === rec.devilIdx);
  const seeing = !!rec.evidence.render.screenshot && canSee(rec.moderator);
  const sys = 'You are the neutral moderator of a review panel of AI models from different companies. You did not take part. Write the final report faithfully from the evidence and the seats\' reviews: do not invent findings, and prefer MAGI\'s measured checks over guesses. Seats are anonymous: refer to them by seat. ' +
    dateNote() + (seeing ? ' An iPhone screenshot of the page is attached.' : '');
  const notes = (red ? `\n\nNote: ${red.label} played ${rec.presence ? 'the tough critic' : 'the red team (looking for weaknesses)'}; weigh its points on evidence.` : '') +
    (crowd.length ? `\n\nNote: several seats were from the same company (${crowd.join(', ')}), so their agreement counts for less.` : '') +
    (kin.length ? `\n\nNote: you are made by the same company as ${kin.join(' and ')}. Do not favour ${kin.length > 1 ? 'them' : 'it'}.` : '') +
    (rec.rosterLog.length ? `\n\nRoster changes:\n- ${rec.rosterLog.join('\n- ')}` : '');
  const user = validateIntro(rec, true) + `\nTHE PANEL'S REVIEWS:\n\n${transcript(rec, Infinity, compact)}${notes}\n\n` +
    'Write the report in Markdown with exactly these sections, under 500 words in total:\n' +
    '## Verdict\n(2–3 sentences: what it is, whether it does its job, and what it is worth as it stands)\n**Overall: N/100**\n' +
    `## Scores\n(one line each: "Category: N/10 (short reason)" for ${cats.join(', ')}; base them on the seats' scores and the evidence)\n` +
    (rec.presence
      ? '## Uniqueness\n(what makes it stand out or blend in, and how easy it would be to copy or impersonate)\n'
      : "## Security\n(each finding starts with [High], [Medium] or [Low] and gives the fix. Base it on MAGI's checks and the red team. Answer plainly: could someone change this page without the owner's permission, and how is that prevented? If nothing serious was found, say so.)\n") +
    '## Top 5 fixes\n(numbered, most valuable first, each concrete enough to do today)\n' +
    '## Where the seats disagree\n(bullets naming seats, or "None")\n' +
    '## Confidence\n(High / Medium / Low, with one sentence why. Lower it if there was no screenshot, the page could not be fully read, or the seats disagreed on scores by 3 or more.)';
  return [{ role: 'system', content: sys }, { role: 'user', content: withShot(rec, rec.moderator, user, true) }];
}
const overallOf = rec => Number(((rec.summary?.text || '').match(/Overall:?\s*\**\s*(\d{1,3})\s*\/\s*100/i) || [])[1]) || null;

async function startValidate(from) {
  if (S.run) return toast('Something is already running');
  const url = normURL(from ? from.url : S.vUrl);
  if (!url) return toast('Type a web address first, e.g. your-site.com');
  if (!relayURL()) { toast('Validate needs your free relay. Add its address in Settings → Validate.', 5000); return switchTab('settings'); }
  if (!availableModels().length && !Object.values(S.settings.keys).some(Boolean)) { toast('Add at least one free API key or custom AI first'); return switchTab('settings'); }
  const btn = $('#startBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Checking which models are free…'; }
  if (catalogStale()) await refreshCatalog();
  let seats, notices, mod;
  if (from?.panel) ({ seats, notices, mod } = pickPanel(from.panel));
  else { const plan = planTable(); seats = plan.seats.map((m, i) => m && seatFromModel(m, i)).filter(Boolean); notices = plan.notices; mod = plan.moderator; }
  if (seats.length < 2) {
    if (btn) { btn.disabled = false; btn.textContent = 'Start validation'; }
    return toast('Need at least 2 available free models. Check your keys in Settings.', 4000);
  }
  const presence = isPresence(url);
  const pick = from || (S.vPick && S.vPick.url === url ? S.vPick : null);
  const purpose = (from ? from.purpose || '' : S.draft).trim();
  // Seats that can see pictures first, so the screenshot reaches as many reviewers as possible; the red team goes last.
  const rec = {
    id: uid(), createdAt: Date.now(), kind: 'validate', url, question: url, purpose, presence,
    owner: !presence && (from ? !!from.owner : S.vOwner), repo: !presence && pick?.repo ? pick.repo : null,
    parentId: pick?.buildId || null, parentQuestion: pick?.buildQ || '',
    rounds: S.settings.rounds, words: (LENGTHS[S.settings.length] || 250) + 100,
    devil: true, autoReplace: S.settings.autoReplace, factCheck: false, diverse: S.settings.diverse, compact: S.settings.compact,
    seats, devilIdx: seats[seats.length - 1].idx,
    moderator: mod ? { ...seatFromModel(mod, 0), idx: 'M', label: 'Moderator', color: MOD_COLOR } : null,
    notices, rosterLog: [], feed: [], summary: null, failedRefs: [], status: 'running', evidence: null,
  };
  if (!from) { S.draft = ''; S.vUrl = ''; S.vPick = null; }
  S.current = rec; S.open.clear(); S.buildDraft = null;
  await DB.put(rec);
  window.scrollTo(0, 0);
  runValidate(rec);
}
async function runValidate(rec) {
  S.run = { rec, ctrl: new AbortController(), stopped: false };
  rec.status = 'running'; wakeLock(true); render();
  try {
    if (!rec.evidence?.checks) await gatherEvidence(rec);
    if (S.run.stopped) return;
    if (rec.evidence.fatal) { rec.notices.push(rec.evidence.fatal); return; }
    await DB.put(rec);
    for (let n = rec.feed.length + 1; n <= rec.rounds; n++) {
      if (S.run.stopped) break;
      const active = rec.seats.filter(s => s.status === 'active');
      if (active.length < 1) { rec.notices.push('No models are left on the panel. Going straight to the report.'); break; }
      if (n > 1 && active.length < 2) break;
      const round = { n, title: n === 1 ? 'Independent reviews' : `Challenge ${n - 1}`, turns: [] };
      rec.feed.push(round);
      const prior = transcript(rec, n), priorShort = transcript(rec, n, true);
      const jobs = active.map(seat => {
        const turn = { id: uid(), seatIdx: seat.idx, label: seat.label + (seat.idx === rec.devilIdx ? (rec.presence ? ' · critic' : ' · red team') : ''), color: seat.color, text: '', status: 'streaming', notes: [] };
        round.turns.push(turn);
        return runTurn(rec, seat, turn, () => validateMessages(rec, seat, n, turn.compact ? priorShort : prior, turn.compact), n);
      });
      render();
      await Promise.all(jobs);
      await DB.put(rec);
    }
    if (!S.run.stopped) await runReport(rec);
  } catch (e) {
    console.error(e);
    rec.notices.push('Unexpected error: ' + (e.message || e));
  } finally {
    rec.status = S.run?.stopped ? 'stopped' : 'done';
    S.run = null; wakeLock(false); document.title = 'MAGI';
    await DB.put(rec); render();
  }
}
async function runReport(rec) {
  if (!rec.feed.some(r => r.turns.some(t => t.status === 'done'))) { rec.notices.push('No reviews were written, so there is no report.'); return; }
  if (!rec.moderator) { rec.notices.push('No model was available to write the report.'); return; }
  rec.moderator.status = 'active';
  rec.summary = { id: 'summary', label: 'Moderator', color: MOD_COLOR, text: '', status: 'streaming', notes: [] };
  render();
  const ok = await runTurn(rec, rec.moderator, rec.summary, () => reportMessages(rec, rec.summary.compact), 0, { temperature: 0.3 });
  if (ok && /##\s*Confidence\s*\n+\s*[*_]*\s*High/i.test(rec.summary.text) && !rec.evidence.render.screenshot)
    rec.summary.notes.push('⚠ The moderator rated confidence High, but there was no screenshot, so the look was judged from the code only. Treat it as Medium.');
}
/** What a Fix-it build gets to work from: the report, the failed checks and the current files. */
function validateContext(parent) {
  const cut = (t, n) => (t.length > n ? t.slice(0, n) + '\n…(cut)' : t);
  const ev = parent.evidence || {};
  let c = `MAGI reviewed ${parent.url}${parent.purpose ? ` (what it is for: ${parent.purpose})` : ''}.\n`;
  if (parent.summary?.status === 'done') c += `\nThe panel's report:\n${cut(parent.summary.text, 3500)}\n`;
  const fails = (ev.checks || []).filter(x => x.level === 'bad' || x.level === 'warn');
  if (fails.length) c += `\nMAGI's automatic checks that failed:\n${fails.map(x => `- ${x.label}${x.detail ? ': ' + x.detail.slice(0, 200) : ''}`).join('\n')}\n`;
  const files = ev.repo?.files?.filter(f => !/\.(md|txt)$/i.test(f.path) || /readme/i.test(f.path)) || [];
  if (files.length) {
    let budget = 24000, out = '';
    for (const f of files) {
      const block = `File: \`${f.path}\`\n\`\`\`\n${f.text.trimEnd()}\n\`\`\`\n\n`;
      if (block.length > budget) { out += `(${f.path} not shown: too long)\n`; continue; }
      out += block; budget -= block.length;
    }
    c += `\nTHE CURRENT FILES in ${parent.repo}:\n\n${out}`;
  } else if (ev.pageHtml && !parent.presence) {
    c += `\nTHE CURRENT PAGE SOURCE (as served at ${ev.inspect?.finalUrl || parent.url}):\nFile: \`index.html\`\n\`\`\`html\n${cut(ev.pageHtml, 18000)}\n\`\`\`\n`;
  }
  return c.trim();
}
function fixItText(rec) {
  return rec.presence
    ? "Using MAGI's report, write an improved version of this profile: 3 bio options, a profile photo and banner direction, pinned post ideas, what the link in bio should point to, and a 2-week content plan. Fix every problem in the report."
    : "Fix the problems in MAGI's report for this page. Apply the Top 5 fixes and every High or Medium security fix that can be made in the files. Keep the design, content and links that already work. Output every changed file complete (File: path, then the code block), and list anything I must do myself outside the files (GitHub, DNS or account settings). If pictures are missing (sharing picture, icons), point the tags at simple file names such as og-image.jpg, favicon.ico and apple-touch-icon.png: MAGI can draw those files afterwards.";
}

// ---- screens
function checksHTML(checks) {
  const groups = ['Security', 'Sharing & search', 'Speed & mobile'].filter(g => checks.some(x => x.group === g));
  return groups.map(g => {
    const list = checks.filter(x => x.group === g).sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
    const main = list.filter(x => x.level === 'bad' || x.level === 'warn'), rest = list.filter(x => x.level === 'info' || x.level === 'ok');
    const li = x => `<li class="ck ${x.level}"><span>${CHECK_ICON[x.level]}</span><div><b>${esc(x.label)}</b>${x.detail ? `<div class="small muted">${esc(x.detail)}</div>` : ''}</div></li>`;
    return `<div class="ckgroup"><div class="ckh">${esc(g)} <span class="small muted">${main.length ? `${main.length} to fix` : 'all good'}</span></div>
      <ul class="cklist">${main.map(li).join('')}</ul>
      ${rest.length ? `<details><summary class="small">Passed and notes (${rest.length})</summary><ul class="cklist">${rest.map(li).join('')}</ul></details>` : ''}</div>`;
  }).join('');
}
function evidenceHTML(rec) {
  const ev = rec.evidence;
  if (!ev) return '';
  const img = ev.render?.screenshot;
  const ins = ev.inspect;
  return `<section class="verdict evidence"><div class="vh">🧪 EVIDENCE <span class="model">measured by MAGI</span></div>
    ${!ev.checks ? `<ul class="steps">${ev.steps.map(s => `<li>${esc(s.text)}</li>`).join('')}</ul>` : ''}
    ${img ? `<img class="shot${S.open.has('shot') ? ' big' : ''}" src="${img}" alt="iPhone screenshot of the page" data-act="shotZoom">` : ''}
    ${ev.checks ? checksHTML(ev.checks) : ''}
    ${ins ? `<details class="small"><summary>Page details</summary><div class="small muted" style="overflow-wrap:anywhere">
      Address: ${esc(ins.finalUrl)}<br>Code: ${esc(ins.status ?? '?')} · hosting: ${esc(ev.hosting)}${ins.ms ? ` · server answered in ${(ins.ms / 1000).toFixed(1)} s` : ''}${ins.bytes ? ` · ${Math.round(ins.bytes / 1024)} KB` : ''}
      ${ins.chain?.length > 1 ? `<br>Redirects: ${ins.chain.map(x => esc(x.status + ' ' + x.url)).join(' → ')}` : ''}
      ${ev.repo?.paths ? `<br>Repository ${esc(ev.repo.repo)} (${ev.repo.private ? 'private' : 'public'}): ${ev.repo.paths.length} files` : ''}
      <br>Steps: ${ev.steps.map(s => esc(s.text)).join(' · ')}</div></details>` : ''}
  </section>`;
}
function validateHTML(rec) {
  const running = S.run && S.run.rec === rec;
  const score = overallOf(rec);
  let h = `<div class="card qcard"><div class="small muted">${fmtDate(rec.createdAt)} · 🔎 validate · ${rec.presence ? 'social profile' : 'website'}${rec.owner ? ' · your site (deeper checks)' : ''} · ${rec.rounds} round${rec.rounds > 1 ? 's' : ''}</div>
    ${rec.parentId ? `<button class="btn sm" data-open="${rec.parentId}" style="margin:6px 0">↩ From build: ${esc(rec.parentQuestion.length > 60 ? rec.parentQuestion.slice(0, 60) + '…' : rec.parentQuestion)}</button>` : ''}
    <div class="q"><a href="${esc(rec.url)}" target="_blank" rel="noopener">${esc(rec.url)}</a></div>
    ${rec.purpose ? `<div class="small muted" style="margin-top:4px">${esc(rec.purpose)}</div>` : ''}
    <div class="chips">${rec.seats.map(s => `<span class="chip ${s.status === 'dropped' ? 'dropped' : ''}" style="--c:${s.color}"><span class="dot"></span>${esc(s.label)}: ${esc(s.name)}${s.idx === rec.devilIdx ? (rec.presence ? ' (critic)' : ' (red team)') : ''}${rec.evidence?.render?.screenshot && canSee(s) ? ' 👁' : ''}${sstHTML(rec, s)}</span>`).join('')}
    ${rec.moderator ? `<span class="chip" style="--c:${MOD_COLOR}"><span class="dot"></span>Moderator: ${esc(rec.moderator.name)}</span>` : ''}</div></div>`;
  h += '<!--ACTIONS-->'; // the buttons go at the top, under the question
  for (const n of rec.notices) h += `<div class="notice">⚠ ${esc(n)}</div>`;
  const crowd = crowding(rec);
  if (crowd.length) h += `<div class="notice">⚠ Same company in several seats (${esc(crowd.join(', '))}). Their agreement counts for less.</div>`;
  const s = rec.summary;
  if (s) {
    h += `<section class="verdict" data-turn="summary"><div class="vh">🔎 MAGI REPORT${score ? ` <span class="score">${score}/100</span>` : ''} <span class="model">${esc(s.modelName || '')} ${statusHTML(s)}</span>${s.status === 'streaming' && S.run ? `<button class="btn sm skip" data-skip="summary">⏭ Skip</button>` : ''}</div>
      ${s.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}${errorsHTML(s)}
      <div class="body${clampCls('summary', 'tall')}">${bodyHTML(s)}</div>${moreHTML('summary')}</section>`;
  }
  h += evidenceHTML(rec);
  const actions = [];
  if (!running) {
    if (s?.status === 'done') actions.push(`<button class="btn primary" data-act="fixIt">🛠 ${rec.presence ? 'Improve it' : 'Fix it'}</button>`);
    else if (rec.feed.some(r => r.turns.some(t => t.status === 'done'))) actions.push(`<button class="btn" data-act="summarize">Write report now</button>`);
    actions.push(`<button class="btn" data-act="share">Share</button>`);
    actions.push(`<button class="btn" data-act="toggleAll">${S.open.size ? 'Collapse all' : 'Expand all'}</button>`);
    actions.push('<button class="btn" data-act="reask">✎ Edit &amp; redo</button>', '<button class="btn" data-act="diag">🩺 Diagnostics</button>');
  }
  h = h.replace('<!--ACTIONS-->', actions.length ? `<div class="actions top">${actions.join('')}</div>` : '');
  if (!running && S.buildDraft !== null) {
    h += `<div class="card" id="buildCard"><div class="small muted" style="margin-bottom:6px">The team rewrites it using the report${rec.evidence?.repo?.files?.length ? ` and the current files in ${esc(rec.repo)}` : rec.presence ? '' : ' and the page source'}. When it's done, use 📤 Send to GitHub to get the fixes as a pull request.</div>
      <textarea id="buildQ"></textarea>
      <div class="row" style="margin-top:10px"><button class="btn primary grow" id="buildBtn" data-act="buildStart">Start build</button><button class="btn" data-act="buildCancel">Cancel</button></div></div>`;
  }
  for (const r of rec.feed) {
    h += `<div class="round-h">Round ${r.n} · ${esc(r.title)}</div>`;
    h += r.turns.map(turnHTML).join('');
  }
  if (running) h += stickyHTML(rec, 'Stop');
  return h;
}
function validateSetupHTML() {
  const u = normURL(S.vUrl), presence = u && isPresence(u);
  const sites = [];
  for (const d of S.history) if (d.kind === 'build') for (const x of d.sent || []) if (x.site && !sites.some(y => y.url === x.site)) sites.push({ url: x.site, repo: x.repo, buildId: d.id, buildQ: d.question });
  let h = `<div class="card">
    <input type="url" id="vUrl" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="your-site.com or instagram.com/yourname" value="${esc(S.vUrl)}">
    ${sites.length ? `<div class="small muted" style="margin:10px 0 6px">Or one of your builds:</div><div class="row wrap">${sites.slice(0, 6).map((x, i) => `<button class="btn sm" data-vpick="${i}">🛠 ${esc(x.url.replace(/^https:\/\//, '').replace(/\/$/, ''))}</button>`).join('')}</div>` : ''}
    <textarea id="question" style="margin-top:10px;min-height:70px" placeholder="What is it for? (optional)&#10;e.g. My link-in-bio page for my bakery's Instagram"></textarea>
    ${presence
      ? '<p class="small muted" style="margin:8px 0 0">📱 Social profile: the panel focuses on looks, uniqueness and the bio. No security checks (it\'s not your server).</p>'
      : `<label class="toggle"><div><div class="t">This is my site</div><div class="d">Also looks for files that should never be public (.git, .env) and leaked keys${S.vPick?.repo && S.vPick.url === u ? `, and checks the files in ${esc(S.vPick.repo)}` : ''}. Only use this on sites you own.</div></div><span class="switch"><input type="checkbox" id="vOwner"${S.vOwner ? ' checked' : ''}><span></span></span></label>`}
  </div>`;
  if (!relayURL()) h += `<div class="card warn"><b>Validate needs your relay.</b> It's the same free Cloudflare Worker as GitHub Models: it reads the page for MAGI and takes an iPhone screenshot. <button class="btn sm" data-act="goSettings">Set it up</button></div>`;
  else if (S.settings.relayInfo && S.settings.relayInfo.version < 2) h += `<div class="card warn"><b>Your relay needs updating</b> to the latest code before Validate can use it. <a class="btn sm" href="${RELAY_GUIDE}" target="_blank" rel="noopener">Guide ↗</a></div>`;
  h += `<p class="small muted" style="margin:6px 2px 0">MAGI reads the page and takes a screenshot, runs its own checks, then the panel reviews it (one seat plays red team) and the moderator writes a report with scores and the top fixes. The red team only looks: nothing is attacked and no passwords are tried.</p>`;
  return h;
}

// ---------------------------------------------------------------- create (images)
// The panel art-directs: every seat proposes a concept, the moderator shortlists 3, a fast model drafts them,
// models that can see judge the drafts, the moderator writes the final prompt, the best model renders it full size
// (starting from the winning draft), and a seeing model checks the final really is better.
const IMG = {
  'flux-1-schnell': { name: 'FLUX.1 schnell', square: true },
  'flux-2-klein-4b': { name: 'FLUX.2 klein 4B' },
  'flux-2-klein-9b': { name: 'FLUX.2 klein 9B' },
};
const ASPECTS = { square: [1024, 1024, 'Square'], wide: [1344, 768, 'Wide'], tall: [768, 1344, 'Tall'], banner: [1536, 512, 'Banner'] };
const PURPOSES = [
  ['logo', 'Logo symbol', 'square'], ['profile', 'Profile picture', 'square'], ['post', 'Social post', 'square'],
  ['banner', 'Banner / header', 'banner'], ['hero', 'Website image', 'wide'], ['story', 'Story / phone', 'tall'], ['icon', 'App icon', 'square'], ['other', 'Anything', 'square'],
];
const DAILY_UNITS = 10000;
const utcDay = () => new Date().toISOString().slice(0, 10);
function unitsUsed() { const u = S.settings.imgUsage; return u?.day === utcDay() ? u.n : 0; }
function addUnits(n) { S.settings.imgUsage = { day: utcDay(), n: Math.round(unitsUsed() + n) }; saveSettings(); }
/** Cloudflare's own price list, in "neurons" (10,000 free a day). */
function unitsFor(model, w, h, refs = 0) {
  const tiles = Math.ceil(w / 512) * Math.ceil(h / 512), mp = (w * h) / 1048576;
  if (model === 'flux-1-schnell') return 4 * 4.8 + 4 * 9.6;
  if (model === 'flux-2-klein-4b') return tiles * 26.05 + refs * 5.37;
  if (model === 'flux-2-klein-9b') return 1363.64 + Math.max(0, Math.ceil(mp - 1)) * 181.82 + refs * 181.82;
  return 0;
}
function runCost(aspect, quality, refs) {
  const [w, h] = ASPECTS[aspect] || ASPECTS.square;
  let n = 3 * unitsFor('flux-2-klein-4b', w, h, refs) + (aspect === 'square' ? unitsFor('flux-1-schnell') : 0);
  if (quality === 'best') n += unitsFor('flux-2-klein-9b', w, h, refs + 1);
  return Math.round(n);
}
/** Shrink a picture (data URL) so its longest side is at most max px. */
function shrinkImage(src, max = 512, type = 'image/jpeg', q = 0.86) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      resolve(c.toDataURL(type, q));
    };
    im.onerror = () => reject(new Error('Could not read that picture'));
    im.src = src;
  });
}
const fileToDataURL = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
function dataURLToFile(src, name) {
  const [head, b64] = src.split(','), type = (head.match(/data:([^;]+)/) || [])[1] || 'image/png';
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new File([u], `${name}.${type.split('/')[1].replace('jpeg', 'jpg')}`, { type });
}

function saveImage(img) {
  const name = 'magi-' + (img.title || 'picture').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return shareFile(dataURLToFile(img.src, name || 'magi-picture'), img.title || 'MAGI picture');
}
/** Free image models from other providers, used as extra competitors when your plan allows them. */
function extraImageModels() {
  const out = [];
  if (S.settings.keys.openrouter) for (const id of S.catalog.orImage || []) out.push({ provider: 'openrouter', id, name: prettyName(id) + ' (OpenRouter)', ref: 'img:openrouter|' + id });
  if (S.settings.keys.google) for (const id of S.catalog.googleImage || []) out.push({ provider: 'google', id, name: prettyName(id) + ' (Google)', ref: 'img:google|' + id });
  return out.filter(m => !benched(m.ref)).slice(0, 2);
}
async function providerImage(m, prompt, refs, signal) {
  const key = S.settings.keys[m.provider];
  if (m.provider === 'google') {
    const parts = [{ text: prompt }, ...refs.map(r => { const [h, d] = r.split(','); return { inline_data: { mime_type: h.slice(5, h.indexOf(';')), data: d } }; })];
    const res = await fetch(`${PROVIDERS.google.base}/models/${encodeURIComponent(m.id)}:generateContent`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }),
    });
    let j = null; try { j = await res.json(); } catch {}
    if (!res.ok) throw apiError(res.status, j, `${res.status} ${res.statusText}`);
    const p = (j.candidates?.[0]?.content?.parts || []).find(x => x.inlineData || x.inline_data);
    const d = p && (p.inlineData || p.inline_data);
    if (!d) throw new Error('No picture in the reply');
    return `data:${d.mimeType || d.mime_type || 'image/png'};base64,${d.data}`;
  }
  const content = refs.length ? [{ type: 'text', text: prompt }, ...refs.map(u => ({ type: 'image_url', image_url: { url: u } }))] : prompt;
  const res = await fetch(PROVIDERS.openrouter.base + '/chat/completions', {
    method: 'POST', signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, 'HTTP-Referer': location.origin, 'X-Title': 'MAGI' },
    body: JSON.stringify({ model: m.id, messages: [{ role: 'user', content }], modalities: ['image', 'text'] }),
  });
  let j = null; try { j = await res.json(); } catch {}
  if (!res.ok) throw apiError(res.status, j, `${res.status} ${res.statusText}`);
  const url = j.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  if (!url) throw new Error('No picture in the reply');
  return url;
}
/** Render one picture into img (a record in rec.images). Falls back from FLUX.2 klein 4B to FLUX.1 schnell for squares. */
async function renderImage(rec, img, refs = []) {
  const sig = S.run?.ctrl.signal;
  img.status = 'working'; img.error = ''; refresh(rec);
  const chain = img.extra ? [img.extra] : img.model === 'flux-2-klein-4b' && rec.aspect === 'square' ? ['flux-2-klein-4b', 'flux-1-schnell'] : [img.model];
  for (const model of chain) {
    try {
      if (typeof model === 'object') img.src = await providerImage(model, img.prompt, refs, sig);
      else {
        const j = await relayCall('/image', { model, prompt: img.prompt, width: img.w, height: img.h, seed: img.seed, refs }, sig);
        img.src = j.image; addUnits(unitsFor(model, img.w, img.h, refs.length));
      }
      img.model = typeof model === 'object' ? model.ref : model;
      img.modelName = typeof model === 'object' ? model.name : IMG[model].name;
      img.status = 'done'; refresh(rec); DB.put(rec).catch(() => {});
      return true;
    } catch (e) {
      if (S.run?.stopped || e.name === 'AbortError') { img.status = 'stopped'; refresh(rec); return false; }
      if (typeof model === 'object') { const f = classify(e); bench(model.ref, f); img.error = `${model.name} ${f.label}`; }
      else img.error = relayExplain(e, 'image');
      if (e.status === 429 || e.status === 501 || e.status === 404) break; // out of free images, or not set up: other Cloudflare models won't work either
    }
  }
  img.status = 'failed'; refresh(rec);
  return false;
}

// ---- prompts
function createSys(rec, role, at = 0) {
  const p = PURPOSES.find(x => x[0] === rec.purpose) || PURPOSES[PURPOSES.length - 1];
  const [w, h, shape] = ASPECTS[rec.aspect];
  return [
    role,
    dateNote(),
    `What the person needs: ${p[1]}, ${shape.toLowerCase()} (${w}×${h}).`,
    'How these image models work: they follow concrete visual description best. Describe the subject, composition and framing, style or medium, lighting, colour palette (name 2–4 colours), mood, and background. Put the most important things first. No negative phrasing ("no X"): say what you want instead.',
    rec.purpose === 'logo' || rec.purpose === 'icon'
      ? 'This is a logo or icon: ask for a single bold, simple symbol, centred, flat or minimal, on a plain background, recognisable at small sizes. NO letters or words in the image (the name is added afterwards as real text).'
      : 'Text in images is the weak spot of these models: avoid lettering unless the brief asks for specific words, and then use at most 3 short words, quoted exactly.',
    rec.persona ? personaRules(rec, at) : rec.refs?.length ? `The person attached ${rec.refs.length} reference picture${rec.refs.length > 1 ? 's' : ''}. The image model will receive ${rec.refs.length > 1 ? 'them as "image 0" and "image 1"' : 'it as "image 0"'}, so prompts may refer to ${rec.refs.length > 1 ? 'them' : 'it'} that way (e.g. "in the style of image 0").` : '',
  ].filter(Boolean).join('\n');
}
function conceptMessages(rec, seat) {
  const sys = createSys(rec, `You are ${seat.label}, one of several AI models from different companies acting as art directors for ONE image. Propose your own distinct idea: do not play it safe, but stay true to the brief.`) +
    `\n- Keep it under ${Math.max(150, words(rec))} words.`;
  const user = `THE BRIEF:\n"""\n${rec.question}\n"""\n\nReply in exactly this format:\n## Concept\n(a short title)\n## Prompt\n(the full image prompt, 40–120 words, one paragraph)\n## Why\n(1–2 sentences: why this works for the purpose)`;
  return [{ role: 'system', content: sys }, { role: 'user', content: rec.refs?.length && canSee(seat) ? [{ type: 'text', text: user + '\n\n(The reference pictures are attached.)' }, ...rec.refs.map(u => ({ type: 'image_url', image_url: { url: u } }))] : user }];
}
function directorMessages(rec) {
  const ideas = (rec.feed[0]?.turns || []).filter(t => t.status === 'done').map(t => `### ${t.label}\n${t.text}`).join('\n\n');
  const sys = createSys(rec, 'You are the art director. Several AI models proposed concepts for one image. Pick the 3 strongest and most DIFFERENT directions (you may merge or sharpen ideas) and rewrite each prompt so the image model gets it right.');
  const user = `THE BRIEF:\n"""\n${rec.question}\n"""\n\nTHE PROPOSALS:\n\n${ideas}\n\nReply in exactly this format, nothing else:\n=== CONCEPT 1: short title ===\n(the improved prompt, 50–120 words)\n=== CONCEPT 2: short title ===\n(prompt)\n=== CONCEPT 3: short title ===\n(prompt)\n=== WHY ===\n(one line per concept: which seat's idea it builds on, and why it made the cut)`;
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}
function parseConcepts(text) {
  const out = [], re = /^\s*[*#]*\s*===\s*CONCEPT\s*(\d)\s*:?\s*(.*?)\s*===\s*[*]*\s*$/gim;
  const marks = [...String(text).matchAll(re)];
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].index : (text.search(/^\s*===\s*WHY\s*===/im) > m.index ? text.search(/^\s*===\s*WHY\s*===/im) : text.length);
    const prompt = text.slice(m.index + m[0].length, end).trim().replace(/^PROMPT:\s*/i, '');
    if (prompt.length > 20) out.push({ title: m[2].replace(/[*_]/g, '').trim() || `Concept ${m[1]}`, prompt: prompt.slice(0, 1800) });
  });
  return out.slice(0, 3);
}
const draftsOf = rec => (rec.images || []).filter(i => i.kind === 'draft');
function critiqueMessages(rec, seat, shots) {
  const ds = draftsOf(rec).filter(d => d.status === 'done').slice(0, rec.persona ? 4 : 9);
  const sys = createSys(rec, `You are ${seat.label}, judging draft images for the brief below, together with other AI models.`) +
    '\n- Judge only what you can actually see. If you cannot see the images, reply with exactly: CANNOT SEE';
  const list = ds.map((d, i) => `Draft ${i + 1}: "${d.title}" (made by ${d.modelName})`).join('\n');
  const user = `THE BRIEF:\n"""\n${rec.question}\n"""\n\nThe drafts are attached in this order:\n${list}\n\n` +
    (rec.persona ? `The FIRST attached picture is the saved reference of ${rec.persona.name}; the drafts follow it. A draft that does not clearly show the same person is a weak draft.\n` : '') +
    'Judge them for: fit to the brief and purpose, composition, how striking and memorable it is, mistakes (garbled text, extra fingers, warped faces or objects, artefacts), and whether it still works small (thumbnail / phone).\n' +
    `Reply in Markdown:\n## Ranking\n(best first: "Draft N: one line why")\n## Fixes for the best one\n(bullets: exactly what to change in the final version)\n## Scores\n${ds.map((d, i) => `Draft ${i + 1}: N/10`).join('\n')}` +
    (rec.persona ? `\n## Same person?\n${ds.map((d, i) => `Draft ${i + 1}: N/10 match`).join('\n')}` : '');
  return [{ role: 'system', content: sys }, { role: 'user', content: [{ type: 'text', text: user }, ...shots.map(u => ({ type: 'image_url', image_url: { url: u } }))] }];
}
function finalPromptMessages(rec) {
  const ds = draftsOf(rec).filter(d => d.status === 'done');
  const crit = (rec.feed.find(r => r.kind === 'critique')?.turns || []).filter(t => t.status === 'done' && !/CANNOT SEE/i.test(t.text)).map(t => `### ${t.label}\n${t.text}`).join('\n\n');
  const refNote = rec.persona ? ` With a persona, always set REFERENCE: yes; ${rec.persona.name}'s saved reference follows as image 1${rec.refs.length > 1 ? ' onwards' : ''}.` : rec.refs?.length ? ` The person's reference picture${rec.refs.length > 1 ? 's are' : ' is'} sent as image 1${rec.refs.length > 1 ? ' and image 2' : ''}.` : '';
  const sys = createSys(rec, 'You are the art director, writing the prompt for the FINAL, full-quality image.', 1);
  const user = `THE BRIEF:\n"""\n${rec.question}\n"""\n\nTHE DRAFTS:\n${ds.map((d, i) => `Draft ${i + 1}: "${d.title}" (${d.modelName})\nPrompt: ${d.prompt}`).join('\n\n')}\n\n` +
    (crit ? `THE PANEL'S CRITIQUES:\n\n${crit}\n\n` : 'Nobody could look at the drafts, so choose from the prompts alone.\n\n') +
    'Choose the winning draft (follow the critiques: the best average ranking). Then write the final prompt that keeps what works and fixes what the critiques found. ' +
    `If you set REFERENCE: yes, the winning draft is sent to the image model as "image 0", so write the prompt as an instruction about image 0 (e.g. "Recreate image 0 at higher quality, keeping its composition, but …").${refNote}\n\n` +
    'Reply in exactly this format:\nWINNER: N\nREFERENCE: yes or no (yes = start from the winning draft; no = start fresh from the prompt)\n===FINAL PROMPT===\n(the final prompt, 60–150 words)\n===NOTES===\n(2–3 lines: why this draft won and what the final changes)';
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}
function checkMessages(rec, seat, draftShot, finalShot) {
  const sys = createSys(rec, `You are ${seat.label}, doing the final quality check on an image.`) + '\n- Judge only what you can see. If you cannot see the images, reply with exactly: CANNOT SEE';
  const user = `THE BRIEF:\n"""\n${rec.question}\n"""\n\nTwo pictures are attached: first the DRAFT, then the FINAL (made from an improved prompt). Which is better for the brief?\nReply in exactly this format:\nBETTER: FINAL or DRAFT\n## Why\n(2–3 sentences)\n## Still to fix\n(bullets, or "Nothing")`;
  return [{ role: 'system', content: sys }, { role: 'user', content: [{ type: 'text', text: user }, { type: 'image_url', image_url: { url: draftShot } }, { type: 'image_url', image_url: { url: finalShot } }] }];
}

/** "Use my words exactly": your prompt as typed. A persona only adds who it is and MAGI's platform-safe rule. */
function exactPrompt(rec) {
  const q = rec.question.trim().slice(0, 1900);
  return rec.persona ? `${q}\n\nThe person is the same person as in image 0: keep the face, hair, skin tone and build identical. Clothed and platform-safe.` : q;
}
/** The best draft by the judges' average score ("Draft N: 7/10"). */
function critiqueWinner(rec, list) {
  const sum = list.map(() => [0, 0]);
  for (const t of rec.feed.find(r => r.kind === 'critique')?.turns || []) {
    if (t.status !== 'done' || /^\s*CANNOT SEE/i.test(t.text)) continue;
    const scores = (t.text.split(/##\s*Same person/i)[0].split(/##\s*Scores/i)[1] || '');
    for (const m of scores.matchAll(/Draft\s*(\d+)\s*[:\-–]\s*\**\s*(\d+(?:\.\d+)?)\s*\/\s*10/gi)) { const k = +m[1] - 1; if (sum[k]) { sum[k][0] += Math.min(10, +m[2]); sum[k][1]++; } }
  }
  let best = -1, bi = -1;
  sum.forEach(([a, n], i) => { if (n && a / n > best) { best = a / n; bi = i; } });
  return bi >= 0 ? list[bi] : null;
}
async function startCreate() {
  if (S.run) return toast('Something is already running');
  const q = S.draft.trim();
  if (!q) return toast('Describe the picture you want first');
  if (!relayURL()) { toast('Create needs your free relay. Add its address in Settings → Validate.', 5000); return switchTab('settings'); }
  if (S.settings.relayInfo && !S.settings.relayInfo.image) { toast('Your relay is not set up for images yet: see the guide, step 6. Then tap Check relay in Settings.', 7000); }
  if (!availableModels().length && !Object.values(S.settings.keys).some(Boolean)) { toast('Add at least one free API key first'); return switchTab('settings'); }
  const persona = personaById(S.cPersona);
  const cost = runCost(S.cAspect, S.cQuality, persona ? persona.refs.length : S.cRefs.length);
  if (unitsUsed() + cost > DAILY_UNITS && !confirm(`This run needs about ${cost.toLocaleString()} of today's free image allowance, and about ${Math.max(0, DAILY_UNITS - unitsUsed()).toLocaleString()} is left. Some pictures may fail until midnight UTC. Try anyway?`)) return;
  const btn = $('#startBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Checking which models are free…'; }
  if (catalogStale()) await refreshCatalog();
  const plan = planTable();
  const seats = plan.seats.map((m, i) => m && seatFromModel(m, i)).filter(Boolean);
  if (seats.length < (S.settings.cExact ? 0 : 2)) {
    if (btn) { btn.disabled = false; btn.textContent = 'Start creating'; }
    return toast('Need at least 2 available free models. Check your keys in Settings.', 4000);
  }
  const rec = {
    id: uid(), createdAt: Date.now(), kind: 'create', question: q, purpose: S.cPurpose, aspect: S.cAspect, quality: S.cQuality, exact: !!S.settings.cExact,
    refs: persona ? [...persona.refs] : [...S.cRefs], persona: persona ? { id: persona.id, name: persona.name, look: persona.look, voice: persona.voice } : null,
    rounds: 1, words: LENGTHS[S.settings.length] || 250, devil: false, autoReplace: S.settings.autoReplace, factCheck: false, diverse: S.settings.diverse, compact: S.settings.compact,
    seats, moderator: plan.moderator ? { ...seatFromModel(plan.moderator, 0), idx: 'M', label: 'Art director', color: MOD_COLOR } : null,
    notices: plan.notices, rosterLog: [], feed: [], summary: null, failedRefs: [], status: 'running', images: [], pick: null,
  };
  S.draft = ''; S.cRefs = [];
  S.current = rec; S.open.clear();
  await DB.put(rec);
  window.scrollTo(0, 0);
  runCreate(rec);
}
const seeingSeats = rec => rec.seats.filter(s => s.status === 'active' && canSee(s));
async function runCreate(rec) {
  S.run = { rec, ctrl: new AbortController(), stopped: false };
  rec.status = 'running'; wakeLock(true); render();
  const stopped = () => !S.run || S.run.stopped;
  const turnFor = (seat, label) => ({ id: uid(), seatIdx: seat.idx, label: label || seat.label, color: seat.color, text: '', status: 'streaming', notes: [] });
  try {
    const [W, H] = ASPECTS[rec.aspect];
    let concepts = [];
    if (rec.exact) {
      // Your words exactly: no AI rewrites the prompt. Three takes (different seeds) of the same words.
      const p = exactPrompt(rec);
      concepts = [1, 2, 3].map(n => ({ title: `Your words · take ${n}`, prompt: p }));
    } else {
      // 1. concepts
      const r1 = { n: 1, kind: 'concepts', title: 'Concepts (everyone at once)', turns: [] };
      rec.feed.push(r1);
      await Promise.all(rec.seats.filter(s => s.status === 'active').map(seat => { const t = turnFor(seat); r1.turns.push(t); return runTurn(rec, seat, t, () => conceptMessages(rec, seat), 1); }));
      if (stopped()) return;
      const ideas = r1.turns.filter(t => t.status === 'done');
      if (!ideas.length) { rec.notices.push('No model managed to propose a concept.'); return; }
      // 2. shortlist
        if (rec.moderator) {
        const r2 = { n: 2, kind: 'director', title: "Art director's shortlist", turns: [] };
        rec.feed.push(r2);
        const t = turnFor(rec.moderator, 'Art director'); t.color = MOD_COLOR; r2.turns.push(t);
        rec.moderator.status = 'active';
        if (await runTurn(rec, rec.moderator, t, () => directorMessages(rec), 2, { temperature: 0.5 })) concepts = parseConcepts(t.text);
      }
      if (stopped()) return;
      if (!concepts.length) { // fall back to the seats' own prompts
        concepts = ideas.slice(0, 3).map(t => ({ title: ((t.text.match(/##\s*Concept\s*\n+(.+)/i) || [])[1] || t.label).replace(/[*_]/g, '').trim(), prompt: ((t.text.match(/##\s*Prompt\s*\n+([\s\S]*?)(?=\n##|$)/i) || [])[1] || t.text).trim().slice(0, 1800) }));
        rec.notices.push("The art director's shortlist couldn't be read, so the seats' own prompts were used.");
      }
    }
    // 3. drafts
    const refs = rec.refs || [];
    concepts.forEach((c, i) => rec.images.push({ id: uid(), kind: 'draft', title: c.title, prompt: c.prompt, model: 'flux-2-klein-4b', w: W, h: H, seed: Math.floor(Math.random() * 1e9), status: 'waiting', n: i + 1 }));
    for (const m of extraImageModels()) rec.images.push({ id: uid(), kind: 'draft', title: concepts[0].title, prompt: concepts[0].prompt, extra: m, model: m.ref, modelName: m.name, w: W, h: H, status: 'waiting', n: 1 });
    rec.stage = 'drafts'; render();
    await Promise.all(draftsOf(rec).map(d => renderImage(rec, d, refs)));
    if (stopped()) return;
    const ok = draftsOf(rec).filter(d => d.status === 'done');
    if (!ok.length) { rec.notices.push('No draft could be made: ' + (draftsOf(rec)[0]?.error || 'the image models failed') + '.'); return; }
    // 4. critique by the models that can see
    // With a persona its reference goes first, and at most 4 drafts (some models take 5 pictures at most).
    const judged = rec.persona ? ok.slice(0, 4) : ok;
    const shots = [...(rec.persona && rec.refs?.length ? [rec.refs[0]] : []), ...await Promise.all(judged.map(d => shrinkImage(d.src, 512)))];
    let judges = seeingSeats(rec);
    if (!judges.length && rec.moderator && canSee(rec.moderator)) judges = [rec.moderator];
    if (judges.length) {
      const r3 = { n: 3, kind: 'critique', title: 'Critique of the drafts', turns: [] };
      rec.feed.push(r3); render();
      await Promise.all(judges.map(seat => { const t = turnFor(seat); if (seat.idx === 'M') { t.label = 'Art director'; t.color = MOD_COLOR; } r3.turns.push(t); return runTurn(rec, seat, t, () => critiqueMessages(rec, seat, shots), 3, { temperature: 0.3 }); }));
      for (const t of r3.turns) if (/^\s*CANNOT SEE/i.test(t.text)) t.notes.push("This model couldn't see the pictures, so its answer is ignored.");
    } else rec.notices.push('None of the models at the table can look at pictures right now, so the drafts were judged from their prompts only.');
    if (stopped()) return;
    // 5. winner + final prompt
    let winner = ok[0], useRef = true, finalPrompt = '';
    if (rec.exact) {
      // The judges' scores pick the best take; the final uses your words again, at full quality.
      winner = critiqueWinner(rec, judged) || ok[0]; useRef = false; finalPrompt = exactPrompt(rec);
    } else if (rec.moderator) {
      const r4 = { n: 4, kind: 'final', title: 'Final prompt', turns: [] };
      rec.feed.push(r4);
      const t = turnFor(rec.moderator, 'Art director'); t.color = MOD_COLOR; r4.turns.push(t);
      if (await runTurn(rec, rec.moderator, t, () => finalPromptMessages(rec), 4, { temperature: 0.4 })) {
        const n = Number((t.text.match(/WINNER:\s*\**\s*(?:Draft\s*)?(\d)/i) || [])[1]);
        if (ok[n - 1]) winner = ok[n - 1];
        useRef = !!rec.persona || !/REFERENCE:\s*\**\s*no/i.test(t.text);
        finalPrompt = ((t.text.split(/^\s*[*#]*\s*={3,}\s*FINAL PROMPT\s*={3,}\s*[*]*\s*$/im)[1] || '').split(NOTES_MARK)[0] || '').trim().slice(0, 1800);
      }
    }
    if (stopped()) return;
    winner.winner = true; rec.pick = winner.id;
    if (rec.quality !== 'best' || !finalPrompt) { if (rec.quality === 'best') rec.notices.push('No final prompt was written, so the winning draft is the result.'); return; }
    // 6. final render, starting from the winning draft
    const fin = { id: uid(), kind: 'final', title: 'Final', prompt: finalPrompt, model: 'flux-2-klein-9b', w: W, h: H, seed: Math.floor(Math.random() * 1e9), status: 'waiting', fromDraft: useRef ? winner.id : null };
    rec.images.push(fin); rec.stage = 'final'; render();
    const finRefs = [...(useRef ? [await shrinkImage(winner.src, 512)] : []), ...refs].slice(0, 4);
    if (!await renderImage(rec, fin, finRefs)) { rec.notices.push(`The final picture couldn't be made (${fin.error}). The winning draft is the result.`); return; }
    rec.pick = fin.id;
    // 7. is the final really better?
    const checker = seeingSeats(rec).sort((a, b) => modelScore(b) - modelScore(a))[0] || (rec.moderator && canSee(rec.moderator) ? rec.moderator : null);
    if (checker && !stopped()) {
      const r5 = { n: 5, kind: 'check', title: 'Final check', turns: [] };
      rec.feed.push(r5);
      const t = turnFor(checker); if (checker.idx === 'M') { t.label = 'Art director'; t.color = MOD_COLOR; } r5.turns.push(t);
      const [a, b] = await Promise.all([shrinkImage(winner.src, 512), shrinkImage(fin.src, 512)]);
      if (await runTurn(rec, checker, t, () => checkMessages(rec, checker, a, b), 5, { temperature: 0.2 }) && /BETTER:\s*\**\s*DRAFT/i.test(t.text)) {
        rec.pick = winner.id;
        t.notes.push('The checker preferred the draft, so the draft is shown as the result. The final is kept below.');
      }
      if (rec.persona && !stopped()) await identityCheck(rec, rec.images.find(i => i.id === rec.pick), r5);
    }
  } catch (e) {
    console.error(e);
    rec.notices.push('Unexpected error: ' + (e.message || e));
  } finally {
    rec.stage = null;
    rec.status = S.run?.stopped ? 'stopped' : 'done';
    S.run = null; wakeLock(false); document.title = 'MAGI';
    await DB.put(rec); render();
  }
}
/** One more full-quality version of the picked image (new seed, same prompt). */
async function anotherVersion(rec) {
  if (S.run) return toast('Something is already running');
  const base = rec.images.find(i => i.id === rec.pick);
  if (!base) return;
  // From a final: same prompt, new seed. From a draft you picked: redraw that draft at full quality.
  const prompt = base.kind === 'final' || rec.exact ? base.prompt : `Recreate image 0 at higher quality and detail, keeping its composition, subject and colours. ${base.prompt}`;
  S.run = { rec, ctrl: new AbortController(), stopped: false };
  rec.status = 'running'; wakeLock(true);
  const img = { id: uid(), kind: 'final', title: `Version ${rec.images.filter(i => i.kind === 'final').length + 1}`, prompt, model: 'flux-2-klein-9b', w: base.w, h: base.h, seed: Math.floor(Math.random() * 1e9), status: 'waiting', fromDraft: rec.exact ? null : base.kind === 'final' ? base.fromDraft : base.id };
  rec.images.push(img); render();
  try {
    const d = img.fromDraft && rec.images.find(i => i.id === img.fromDraft);
    const refs = [...(d ? [await shrinkImage(d.src, 512)] : []), ...(rec.refs || [])].slice(0, 4);
    if (await renderImage(rec, img, refs)) { rec.pick = img.id; toast('New version ready'); }
    else toast('Could not make it: ' + img.error, 5000);
  } finally {
    rec.status = 'done'; S.run = null; wakeLock(false);
    await DB.put(rec); render();
  }
}

// ---- screens
function imageCardHTML(rec, i, big = false) {
  const label = i.kind === 'draft' ? `Draft ${draftsOf(rec).indexOf(i) + 1}: ${i.title}` : i.title;
  const tag = [i.id === rec.pick ? '★ MAGI\'s pick' : '', i.winner ? 'winning draft' : ''].filter(Boolean).join(' · ');
  const body = i.status === 'done' ? `<img src="${i.src}" alt="${esc(label)}" data-zoom="${i.id}">`
    : i.status === 'failed' ? `<div class="imgph err">✗ ${esc(i.error || 'Failed')}</div>`
    : i.status === 'stopped' ? '<div class="imgph">Stopped</div>'
    : `<div class="imgph"><span class="pulse"></span> ${i.status === 'working' ? 'Drawing…' : 'Waiting…'}</div>`;
  return `<figure class="imgcard${big ? ' big' : ''}${S.open.has('img:' + i.id) ? ' open' : ''}">${body}
    <figcaption><b>${esc(label)}</b>${tag ? ` <span class="pick">${tag}</span>` : ''}<span class="small muted">${esc(i.modelName || IMG[i.model]?.name || '')}</span>
    ${i.drift ? `<span class="small err">⚠ may not look like ${esc(rec.persona?.name || 'the persona')}</span>` : i.match ? `<span class="small muted">Same person: ${i.match}/10</span>` : ''}
    ${i.status === 'done' ? `<span class="row"><button class="btn sm" data-save="${i.id}">⬇ Save</button>${!big && i.id !== rec.pick ? `<button class="btn sm" data-pickimg="${i.id}">★ Use</button>` : ''}<button class="btn sm" data-editimg="${i.id}">✎ Edit</button><button class="btn sm" data-prompt="${i.id}">Prompt</button>${!rec.persona && big ? `<button class="btn sm" data-topersona="${i.id}">👤 Make persona</button>` : ''}</span>` : ''}</figcaption></figure>`;
}
function createHTML(rec) {
  const running = S.run && S.run.rec === rec;
  const p = PURPOSES.find(x => x[0] === rec.purpose);
  const pick = rec.images?.find(i => i.id === rec.pick);
  const fin = rec.images?.filter(i => i.kind !== 'draft') || [];
  let h = '';
  if (pick && !running) h += `<section class="verdict"><div class="vh">🎨 RESULT</div>${imageCardHTML(rec, pick, true)}</section>`;
  else if (fin.length && running) h += `<section class="verdict"><div class="vh">🎨 FINAL</div>${fin.map(i => imageCardHTML(rec, i, true)).join('')}</section>`;
  if (!running) h += captionsHTML(rec);
  h += `<div class="card qcard"><div class="small muted">${fmtDate(rec.createdAt)} · 🎨 create · ${esc(p ? p[1] : '')} · ${esc(ASPECTS[rec.aspect][2])} · ${rec.quality === 'best' ? 'best quality' : 'fast (drafts only)'}</div>
    <div class="q">${esc(rec.question)}</div>
    ${rec.refs?.length ? `<div class="refs">${rec.refs.map(u => `<img src="${u}" alt="reference">`).join('')}</div>` : ''}
    ${rec.persona ? `<div class="small" style="margin:6px 0">👤 ${esc(rec.persona.name)}</div>` : ''}
    <div class="chips">${rec.seats.map(s => `<span class="chip ${s.status === 'dropped' ? 'dropped' : ''}" style="--c:${s.color}"><span class="dot"></span>${esc(s.label)}: ${esc(s.name)}${canSee(s) ? ' 👁' : ''}${sstHTML(rec, s)}</span>`).join('')}
    ${rec.moderator ? `<span class="chip" style="--c:${MOD_COLOR}"><span class="dot"></span>Art director: ${esc(rec.moderator.name)}${canSee(rec.moderator) ? ' 👁' : ''}</span>` : ''}</div></div>`;
  h += '<!--ACTIONS-->';
  for (const n of rec.notices) h += `<div class="notice">⚠ ${esc(n)}</div>`;
  const others = [...fin.filter(i => i !== pick && !(running)), ...draftsOf(rec).filter(i => i !== pick)];
  if (others.length || (running && draftsOf(rec).length)) h += `<div class="round-h">${running && rec.stage === 'drafts' ? 'Drafting…' : 'All versions'}</div><div class="gallery">${(running ? draftsOf(rec) : others).map(i => imageCardHTML(rec, i)).join('')}</div>`;
  const actions = [];
  if (!running) {
    if (pick) actions.push('<button class="btn primary" data-act="imgAgain">🔁 Another version</button>', '<button class="btn" data-act="captions">✍️ Captions</button>');
    actions.push('<button class="btn" data-act="share">Share notes</button>');
    actions.push(`<button class="btn" data-act="toggleAll">${S.open.size ? 'Collapse all' : 'Expand all'}</button>`);
    actions.push('<button class="btn" data-act="reask">✎ Edit &amp; redo</button>', '<button class="btn" data-act="diag">🩺 Diagnostics</button>');
  }
  h = h.replace('<!--ACTIONS-->', actions.length ? `<div class="actions top">${actions.join('')}</div>` : '');
  if (rec.feed.length) h += `<div class="round-h" style="margin-top:18px">How the panel got there</div>`;
  for (const r of rec.feed) {
    h += `<div class="round-h">Step ${r.n} · ${esc(r.title)}</div>`;
    h += r.turns.map(turnHTML).join('');
  }
  if (running) h += stickyHTML(rec, 'Stop');
  return h;
}
function createSetupHTML() {
  const persona = personaById(S.cPersona);
  const used = unitsUsed(), cost = runCost(S.cAspect, S.cQuality, persona ? persona.refs.length : S.cRefs.length);
  let h = `<div class="card">
    <textarea id="question" placeholder="Describe the picture you want…&#10;e.g. A logo symbol for my sourdough bakery 'Sweet Crumbs': warm, hand-made feel, wheat and a rising sun"></textarea>
    <div class="small muted" style="margin:10px 0 6px">What is it for?</div>
    <div class="row wrap">${PURPOSES.map(([k, l]) => `<button class="btn sm${S.cPurpose === k ? ' on' : ''}" data-cpurpose="${k}">${esc(l)}</button>`).join('')}</div>
    <div class="small muted" style="margin:12px 0 6px">Shape</div>
    <div class="seg">${Object.entries(ASPECTS).map(([k, a]) => `<button data-caspect="${k}" class="${S.cAspect === k ? 'on' : ''}">${a[2]}</button>`).join('')}</div>
    <div class="small muted" style="margin:12px 0 6px">Quality</div>
    <div class="seg"><button data-cquality="best" class="${S.cQuality === 'best' ? 'on' : ''}">Best (drafts + final)</button><button data-cquality="fast" class="${S.cQuality === 'fast' ? 'on' : ''}">Fast (drafts only)</button></div>
    <div style="margin-top:12px">${toggleHTML('cExact', 'Use my words exactly', S.settings.cExact ? 'Your prompt goes to the image model as typed: no AI rewrites it.' : 'Off: AI art directors turn your idea into detailed prompts first, and they may change or tone down details.')}</div>
    ${personaPickerHTML()}
    ${persona ? `<p class="small muted" style="margin:8px 0 0">Every picture shows <b>${esc(persona.name)}</b>, using ${persona.refs.length} saved reference picture${persona.refs.length > 1 ? 's' : ''}. Kept platform-safe (clothed; swimwear and fitness wear are fine).</p>` : `<div class="small muted" style="margin:12px 0 6px">Reference pictures (optional, up to 2): a style, a product, an old logo…</div>
    <div class="refs">${S.cRefs.map((u, i) => `<span class="refwrap"><img src="${u}" alt="reference"><button class="refx" data-refx="${i}">×</button></span>`).join('')}
      ${S.cRefs.length < 2 ? '<label class="btn sm">＋ Add picture<input type="file" id="cRef" accept="image/*" hidden></label>' : ''}</div>`}
  </div>`;
  if (!relayURL()) h += `<div class="card warn"><b>Create needs your relay.</b> The same free Cloudflare Worker draws the pictures with Cloudflare's free image models. <button class="btn sm" data-act="goSettings">Set it up</button></div>`;
  else if (S.settings.relayInfo && !S.settings.relayInfo.image) h += `<div class="card warn"><b>Your relay can't make images yet.</b> Paste in the new relay code and add the Workers AI binding (guide step 6), then tap Check relay in Settings. <a class="btn sm" href="${RELAY_GUIDE}" target="_blank" rel="noopener">Guide ↗</a></div>`;
  h += S.settings.cExact ? `<p class="small muted" style="margin:6px 2px 0">Your exact words are drawn 3 times, the models that can see judge the takes, and the best one is redrawn at full quality.${persona ? ` With a persona, MAGI adds one sentence: the same person as the reference, clothed and platform-safe.` : ''} The image model's own safety filter still applies: if it refuses, you'll see that, nothing is quietly changed. This run uses about ${cost.toLocaleString()} of your ${DAILY_UNITS.toLocaleString()} free image units today (${Math.max(0, DAILY_UNITS - used).toLocaleString()} left).</p>`
    : `<p class="small muted" style="margin:6px 2px 0">Every seat proposes a concept, the art director shortlists 3, a fast model drafts them, the models that can see judge the drafts, and the best model renders the winner at full quality. This run uses about ${cost.toLocaleString()} of your ${DAILY_UNITS.toLocaleString()} free image units today (${Math.max(0, DAILY_UNITS - used).toLocaleString()} left, resets at midnight UTC).</p>`;
  return h;
}

// ---------------------------------------------------------------- personas (👤)
// A made-up adult character with saved reference pictures, so every picture keeps the same face and body.
// Personas are stored on this iPhone with the debates (kind 'persona') and hidden from History.
const personaById = id => S.personas.find(p => p.id === id) || null;
const UNFILTERED = /dolphin|venice|uncensored|abliterat/i;
const unfilteredModel = () => availableModels().filter(m => UNFILTERED.test(m.id + ' ' + (m.name || ''))).sort((a, b) => b.score - a.score)[0] || null;
const artTurn = (seat, label) => ({ id: uid(), seatIdx: seat.idx, label: label || (seat.idx === 'M' ? 'Art director' : seat.label), color: seat.idx === 'M' ? MOD_COLOR : seat.color, text: '', status: 'streaming', notes: [] });

/** Let the person frame a picture (drag the box, change its size). Resolves to a small JPEG, or null. */
function cropImage(src) {
  return new Promise(resolve => {
    const el = $('#modal');
    let shape = 'square';
    el.innerHTML = `<div class="sheet"><h3>Frame the picture</h3>
      <p class="small muted" style="margin:0 0 8px">Drag the box over the face or upper body. A clear, close face keeps the person most consistent.</p>
      <div class="cropwrap"><img id="cropImg" src="${src}" alt=""><div id="cropBox" class="cropbox"></div></div>
      <div class="small muted" style="margin:10px 0 4px">Box size</div><input type="range" id="cropSize" min="15" max="100" value="70" style="width:100%">
      <div class="seg" style="margin:10px 0"><button data-shape="square" class="on">Square</button><button data-shape="portrait">Portrait</button><button data-shape="full">Whole picture</button></div>
      <div class="row"><button class="btn primary grow" data-c="ok">Use this</button><button class="btn" data-c="cancel">Cancel</button></div></div>`;
    el.classList.remove('hidden');
    const img = $('#cropImg'), box = $('#cropBox'), size = $('#cropSize');
    let x = 0, y = 0, w = 0, h = 0, drag = null;
    const fit = () => {
      const W = img.clientWidth, H = img.clientHeight, r = shape === 'portrait' ? 4 / 3 : 1;
      if (shape === 'full') { w = W; h = H; } else { w = Math.min(W, H / r) * Number(size.value) / 100; h = w * r; }
    };
    const place = (nx, ny) => {
      x = Math.max(0, Math.min(img.clientWidth - w, nx)); y = Math.max(0, Math.min(img.clientHeight - h, ny));
      Object.assign(box.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
    };
    const reshape = () => { const cx = x + w / 2, cy = y + h / 2; fit(); place(cx - w / 2, cy - h / 2); };
    const init = () => { fit(); place((img.clientWidth - w) / 2, (img.clientHeight - h) / 4); };
    if (img.complete && img.naturalWidth) init(); else img.onload = init;
    box.addEventListener('pointerdown', e => { drag = { sx: e.clientX, sy: e.clientY, x, y }; box.setPointerCapture?.(e.pointerId); e.preventDefault(); });
    box.addEventListener('pointermove', e => { if (drag) place(drag.x + e.clientX - drag.sx, drag.y + e.clientY - drag.sy); });
    box.addEventListener('pointerup', () => { drag = null; });
    size.addEventListener('input', reshape);
    const done = v => { el.classList.add('hidden'); el.onclick = null; resolve(v); };
    el.onclick = async e => {
      const sh = e.target.closest('[data-shape]');
      if (sh) {
        shape = sh.dataset.shape;
        el.querySelectorAll('[data-shape]').forEach(b => b.classList.toggle('on', b === sh));
        size.disabled = shape === 'full'; reshape(); return;
      }
      const b = e.target.closest('[data-c]');
      if (!b && e.target !== el) return;
      if (!b || b.dataset.c === 'cancel') return done(null);
      const k = img.naturalWidth / img.clientWidth;
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      c.getContext('2d').drawImage(img, x * k, y * k, w * k, h * k, 0, 0, c.width, c.height);
      try { done(await shrinkImage(c.toDataURL('image/jpeg', 0.92), 512)); } catch { done(null); }
    };
  });
}

function personaModal(draft) {
  draft = draft || { id: uid(), kind: 'persona', createdAt: Date.now(), name: '', look: '', voice: '', refs: [], isNew: true };
  const el = $('#modal');
  el.innerHTML = `<div class="sheet"><h3>${draft.isNew ? '👤 New persona' : '👤 Edit persona'}</h3>
    <p class="small muted" style="margin:0 0 10px">A made-up adult character who keeps the same face and body in every picture. Use only pictures of this made-up character, never of a real person. The pictures stay on this iPhone, and are sent to Cloudflare's image model and the models that can see whenever you create with this persona.</p>
    <div class="stack">
    <label class="small muted">Name<input id="pName" type="text" value="${esc(draft.name)}" placeholder="e.g. Nova" autocomplete="off"></label>
    <label class="small muted">Looks<textarea id="pLook" rows="3" placeholder="Age (adult), face, hair, eyes, skin tone, build, usual style. e.g. Late 20s woman, long wavy auburn hair, green eyes, freckles, athletic build, streetwear">${esc(draft.look)}</textarea></label>
    <label class="small muted">Voice (for captions)<textarea id="pVoice" rows="2" placeholder="How they talk. e.g. Playful, confident, dry humour, a few emojis">${esc(draft.voice)}</textarea></label>
    </div>
    <div class="small muted" style="margin:12px 0 4px">Reference pictures (1–3, a clear face first)</div>
    <div class="refs">${draft.refs.map((u, i) => `<span class="refwrap"><img src="${u}" alt=""><button class="refx" data-p="rm" data-i="${i}">×</button></span>`).join('')}
      ${draft.refs.length < 3 ? '<label class="btn sm">＋ Add picture<input type="file" id="pRef" accept="image/*" hidden></label>' : ''}</div>
    <div class="row" style="margin-top:16px"><button class="btn primary grow" data-p="save">Save</button>${draft.isNew ? '' : '<button class="btn danger" data-p="del">Delete</button>'}<button class="btn" data-p="cancel">Cancel</button></div></div>`;
  el.classList.remove('hidden');
  const grab = () => { draft.name = $('#pName').value.trim(); draft.look = $('#pLook').value.trim(); draft.voice = $('#pVoice').value.trim(); };
  $('#pRef')?.addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    grab();
    try { const c = await cropImage(await fileToDataURL(f)); if (c) draft.refs.push(c); } catch (er) { toast(er.message || 'Could not read that picture'); }
    personaModal(draft);
  });
  el.onclick = async e => {
    const b = e.target.closest('[data-p]');
    if (!b && e.target !== el) return;
    const a = b ? b.dataset.p : 'cancel';
    if (a === 'rm') { grab(); draft.refs.splice(Number(b.dataset.i), 1); return personaModal(draft); }
    if (a === 'cancel') { el.classList.add('hidden'); return; }
    if (a === 'del') {
      if (!confirm(`Delete ${draft.name || 'this persona'}? Pictures already made with it stay in History.`)) return;
      await DB.del(draft.id);
      S.personas = S.personas.filter(p => p.id !== draft.id);
      if (S.cPersona === draft.id) S.cPersona = null;
      el.classList.add('hidden'); toast('Persona deleted'); return render();
    }
    if (a === 'save') {
      grab();
      if (!draft.name) return toast('Give the persona a name');
      if (!draft.refs.length) return toast('Add at least one reference picture');
      const { isNew, ...p } = draft;
      await DB.put(p);
      S.personas = [p, ...S.personas.filter(x => x.id !== p.id)];
      S.cPersona = p.id;
      el.classList.add('hidden'); toast(`${p.name} saved`); render();
    }
  };
}
function personaPickerHTML() {
  const sel = personaById(S.cPersona);
  return `<div class="small muted" style="margin:12px 0 6px">Who's in it?</div>
    <div class="row wrap"><button class="btn sm${!sel ? ' on' : ''}" data-cpersona="">Anyone / no one</button>
    ${S.personas.map(p => `<button class="btn sm pchip${sel?.id === p.id ? ' on' : ''}" data-cpersona="${p.id}"><img src="${p.refs[0]}" alt="">${esc(p.name)}</button>`).join('')}
    <button class="btn sm" data-act="personaNew">＋ New persona</button>${sel ? `<button class="btn sm" data-act="personaEdit">✎ Edit ${esc(sel.name)}</button>` : ''}</div>`;
}
/** A picture made with this persona: the art director, image and vision prompts all know who it is. */
function personaRules(rec, at = 0) {
  const p = rec.persona;
  if (!p) return '';
  const n = rec.refs?.length || 0;
  return `THE PERSON: the picture shows ${p.name}, a made-up adult character${p.look ? ': ' + p.look : ''}. ` +
    `${n > 1 ? `Images ${at}–${at + n - 1} are` : `Image ${at} is`} saved reference picture${n > 1 ? 's' : ''} of ${p.name}: every prompt must ask for "the same person as in image ${at}", and keep the face, hair, skin tone and build identical. ` +
    'Keep it platform-safe: clothed (swimwear and fitness wear are fine), no nudity, nothing sexual.';
}

// ---- edit a picture
const EDIT_IDEAS = [['New outfit', 'Change the outfit to '], ['New background', 'Change the background to '], ['New pose', 'Change the pose to '], ['Golden-hour light', 'Make the lighting warm golden-hour sunlight'], ['Clean background', 'Replace the background with a clean, simple one']];
function editModal(rec, base) {
  const el = $('#modal');
  const nRefs = 1 + (rec.refs?.length || 0);
  const cost = q => Math.round(unitsFor(q === 'best' ? 'flux-2-klein-9b' : 'flux-2-klein-4b', base.w, base.h, Math.min(4, nRefs)));
  let q = 'fast';
  el.innerHTML = `<div class="sheet"><h3>✎ Edit this picture</h3>
    <img src="${base.src}" class="editprev" alt="">
    <textarea id="eText" rows="3" placeholder="What should change? e.g. Put her in a black leather jacket on a rooftop at night"></textarea>
    <div class="row wrap" style="margin:8px 0">${EDIT_IDEAS.map(([l], i) => `<button class="btn sm" data-e="idea" data-i="${i}">${esc(l)}</button>`).join('')}</div>
    <div class="seg" style="margin:8px 0"><button data-e="q" data-q="fast" class="on">Fast (~${cost('fast')} units)</button><button data-e="q" data-q="best">Best (~${cost('best').toLocaleString()} units)</button></div>
    <p class="small muted" style="margin:4px 0 10px">${rec.persona ? `${esc(rec.persona.name)} stays the same person: the saved reference pictures go along. ` : ''}${Math.max(0, DAILY_UNITS - unitsUsed()).toLocaleString()} free image units left today.</p>
    <div class="row"><button class="btn primary grow" data-e="go">Make the edit</button><button class="btn" data-e="cancel">Cancel</button></div></div>`;
  el.classList.remove('hidden');
  el.onclick = e => {
    const b = e.target.closest('[data-e]');
    if (!b && e.target !== el) return;
    const a = b ? b.dataset.e : 'cancel';
    if (a === 'idea') { const ta = $('#eText'), t = EDIT_IDEAS[Number(b.dataset.i)][1]; ta.value = (ta.value.trim() ? ta.value.trim() + '. ' : '') + t; ta.focus(); return; }
    if (a === 'q') { q = b.dataset.q; el.querySelectorAll('[data-e="q"]').forEach(x => x.classList.toggle('on', x === b)); return; }
    if (a === 'cancel') { el.classList.add('hidden'); return; }
    const text = $('#eText').value.trim();
    if (!text) return toast('Say what should change');
    el.classList.add('hidden');
    editImage(rec, base, text, q);
  };
}
function editMessages(rec, base, instruction) {
  const p = rec.persona, n = rec.refs?.length || 0;
  const sys = createSys(rec, 'You are the art director, turning a requested change into an instruction for an image-editing model.', 1);
  const user = `The picture to change is sent to the image model as "image 0".${p ? ` ${n > 1 ? `Images 1–${n}` : 'Image 1'} ${n > 1 ? 'are' : 'is'} the saved reference of ${p.name}, who must stay exactly the same person.` : ''}\n` +
    `Its current prompt was: ${base.prompt}\n\nTHE CHANGE THE PERSON ASKED FOR:\n"""\n${instruction}\n"""\n\n` +
    `Write ONE instruction for the image model, 30–90 words. Start with "Edit image 0:", say exactly what changes, then what must stay the same (composition, ${p ? 'face, hair, skin tone, body, ' : ''}lighting and style) unless the change says otherwise. Reply with the instruction only.`;
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}
function identityMessages(rec, seat, refShot, shot) {
  const p = rec.persona;
  const sys = `You are ${seat.label}, checking that a made-up character looks the same in a new picture. Judge only what you can see. If you cannot see the images, reply with exactly: CANNOT SEE`;
  const user = `Two pictures are attached: first the saved reference of ${p.name}${p.look ? ` (${p.look})` : ''}, then a new picture. Is it clearly the same person (face shape, eyes, hair, skin tone, build)?\nReply in exactly this format:\nSAME PERSON: yes or no\nMATCH: N/10\nWhat differs: (one line, or "Nothing")`;
  return [{ role: 'system', content: sys }, { role: 'user', content: [{ type: 'text', text: user }, { type: 'image_url', image_url: { url: refShot } }, { type: 'image_url', image_url: { url: shot } }] }];
}
/** A model that can see checks the persona still looks like themselves. Adds a note to the turn and a flag to the picture. */
async function identityCheck(rec, img, round) {
  if (!rec.persona || !rec.refs?.length) return;
  const checker = seeingSeats(rec).sort((a, b) => modelScore(b) - modelScore(a))[0] || (rec.moderator && canSee(rec.moderator) ? rec.moderator : null);
  if (!checker) return;
  const t = artTurn(checker); t.label += ' · same person?'; round.turns.push(t);
  const shot = await shrinkImage(img.src, 512);
  if (!await runTurn(rec, checker, t, () => identityMessages(rec, checker, rec.refs[0], shot), round.n, { temperature: 0.1 })) return;
  if (/^\s*CANNOT SEE/i.test(t.text)) { t.notes.push("This model couldn't see the pictures."); return; }
  img.match = Number((t.text.match(/MATCH:\s*\**\s*(\d+)/i) || [])[1]) || null;
  if (/SAME PERSON:\s*\**\s*no/i.test(t.text)) { img.drift = true; t.notes.push(`⚠ This may not look like ${rec.persona.name}. Try Edit again, or use a closer face picture in the persona.`); }
}
async function editImage(rec, base, instruction, quality) {
  if (S.run) return toast('Something is already running');
  S.run = { rec, ctrl: new AbortController(), stopped: false };
  rec.status = 'running'; wakeLock(true);
  const img = { id: uid(), kind: 'edit', title: 'Edit: ' + instruction.slice(0, 48) + (instruction.length > 48 ? '…' : ''), instruction, prompt: '', model: quality === 'best' ? 'flux-2-klein-9b' : 'flux-2-klein-4b', w: base.w, h: base.h, seed: Math.floor(Math.random() * 1e9), status: 'waiting', from: base.id };
  rec.images.push(img);
  const round = { n: rec.feed.length + 1, kind: 'edit', title: img.title, turns: [] };
  rec.feed.push(round);
  window.scrollTo(0, 0); render();
  try {
    let prompt = '';
    if (rec.moderator) {
      const t = artTurn(rec.moderator); round.turns.push(t);
      rec.moderator.status = 'active';
      if (await runTurn(rec, rec.moderator, t, () => editMessages(rec, base, instruction), round.n, { temperature: 0.3 })) prompt = stripThink(t.text).replace(/^\s*(PROMPT|INSTRUCTION):\s*/i, '').replace(/^["“]|["”]$/g, '').trim();
    }
    if (S.run?.stopped) return;
    if (!prompt) prompt = `Edit image 0: ${instruction}. Keep everything else exactly the same${rec.persona ? `, including the person's face, hair and body (the same person as image 1)` : ''}.`;
    img.prompt = prompt.slice(0, 1800);
    const refs = [await shrinkImage(base.src, 512), ...(rec.refs || [])].slice(0, 4);
    if (await renderImage(rec, img, refs)) {
      rec.pick = img.id;
      if (!S.run?.stopped) await identityCheck(rec, img, round);
      toast('Edit ready');
    } else if (!S.run?.stopped) toast('Could not make the edit: ' + img.error, 6000);
  } catch (e) { console.error(e); rec.notices.push('Unexpected error: ' + (e.message || e)); }
  finally {
    rec.status = 'done'; S.run = null; wakeLock(false);
    await DB.put(rec); render();
  }
}
/** Start a persona from a picture MAGI made: frame it, then fill in the details. */
async function personaFromImage(img) {
  const c = await cropImage(img.src);
  if (!c) return;
  personaModal({ id: uid(), kind: 'persona', createdAt: Date.now(), name: '', look: '', voice: '', refs: [c], isNew: true });
}

// ---------------------------------------------------------------- captions (✍️)
const TONES = {
  casual: ['Casual', 'Friendly, everyday and relatable.'],
  flirty: ['Flirty', 'Playful and charming, light teasing, an emoji or two.'],
  suggestive: ['Suggestive', 'Teasing and suggestive, with innuendo and double meanings, but no explicit sexual words.'],
  unfiltered: ['Unfiltered', 'Bold and direct. Explicit wording is allowed.'],
};
const PLATFORMS = {
  x: ['X', 'For X: at most 280 characters in total, including 1–3 relevant hashtags at the end.', 280],
  bluesky: ['Bluesky', 'For Bluesky: at most 300 characters, conversational, 0–2 hashtags.', 300],
};
function captionModal(rec) {
  const um = unfilteredModel();
  const o = S.capOpts = { platform: 'x', tone: 'casual', note: '', ...(S.capOpts || {}) };
  if (o.tone === 'unfiltered' && !um) o.tone = 'suggestive';
  const el = $('#modal');
  const draw = () => {
    el.innerHTML = `<div class="sheet"><h3>✍️ Captions</h3>
      <div class="small muted" style="margin:0 0 6px">For</div>
      <div class="seg">${Object.entries(PLATFORMS).map(([k, [l]]) => `<button data-k="platform" data-v="${k}" class="${o.platform === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="small muted" style="margin:12px 0 6px">Tone</div>
      <div class="seg">${Object.entries(TONES).filter(([k]) => k !== 'unfiltered' || um).map(([k, [l]]) => `<button data-k="tone" data-v="${k}" class="${o.tone === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="small muted" style="margin:6px 0 0">${o.tone === 'unfiltered'
        ? `Written only by <b>${esc(um.name)}</b>, an uncensored model on your free list. Use these only on posts with an adult-content label (Bluesky: the adult label; X: an account marked as sensitive media). Still never minors, real people or anything non-consensual.`
        : esc(TONES[o.tone][1]) + (um ? '' : ' (An Unfiltered tone appears if an uncensored model, such as Dolphin or Venice, is on your free model list.)')}</p>
      <label class="small muted" style="display:block;margin-top:12px">About this post (optional)<input id="capNote" type="text" value="${esc(o.note)}" placeholder="e.g. Monday motivation, new gym, beach day"></label>
      <div class="row" style="margin-top:14px"><button class="btn primary grow" data-k="go">Write captions</button><button class="btn" data-k="cancel">Cancel</button></div></div>`;
  };
  draw(); el.classList.remove('hidden');
  el.onclick = e => {
    const b = e.target.closest('[data-k]');
    if (!b && e.target !== el) return;
    const k = b ? b.dataset.k : 'cancel';
    o.note = $('#capNote')?.value.trim() || '';
    if (k === 'platform' || k === 'tone') { o[k] = b.dataset.v; return draw(); }
    if (k === 'cancel') { el.classList.add('hidden'); return; }
    el.classList.add('hidden');
    runCaptions(rec, { ...o }, o.tone === 'unfiltered' ? um : null);
  };
}
function captionSys(rec, label, o) {
  const p = rec.persona;
  return [
    `You are ${label}, writing social media captions for a picture.`,
    p ? `The account belongs to ${p.name}, a made-up adult character (the account is clearly labelled as AI-generated). ${p.name}'s look: ${p.look || 'see the picture'}. Voice: ${p.voice || 'warm, confident, natural'}. Write in first person as ${p.name}.` : 'Write for the person posting the picture, in first person.',
    PLATFORMS[o.platform][1],
    'Tone: ' + TONES[o.tone][1],
    'Sound like a real person, not an ad. Vary the openings. No quotation marks around the caption.',
    o.tone === 'unfiltered'
      ? 'This is an adult account whose posts carry an adult-content label. Hard rules: adults only, nothing that suggests anyone under 18, no real people, nothing non-consensual.'
      : 'Keep it platform-safe: no explicit sexual words.',
  ].join('\n');
}
function captionUser(rec, o, img, n) {
  return `THE PICTURE: ${rec.question}${img?.prompt ? `\n(How it was drawn: ${img.prompt.slice(0, 400)})` : ''}${o.note ? `\nABOUT THIS POST: ${o.note}` : ''}\n\n` +
    `Write ${n} different captions.\nReply in exactly this format:\n${Array.from({ length: n }, (_, i) => `=== CAPTION ${i + 1} ===\n(caption)`).join('\n')}`;
}
const parseCaptions = t => stripThink(t).split(/^\s*[*#]*\s*=+\s*CAPTION\s*\d+\s*=+\s*[*]*\s*$/im).slice(1).map(s => s.trim().replace(/^["“]|["”]$/g, '').trim()).filter(s => s.length > 2);
async function runCaptions(rec, o, um) {
  if (S.run) return toast('Something is already running');
  S.run = { rec, ctrl: new AbortController(), stopped: false };
  rec.status = 'running'; wakeLock(true);
  const pic = rec.images?.find(i => i.id === rec.pick);
  const round = { n: rec.feed.length + 1, kind: 'captions', title: `Captions · ${PLATFORMS[o.platform][0]} · ${TONES[o.tone][0]}`, turns: [] };
  rec.feed.push(round); render();
  let texts = [];
  try {
    const shot = pic?.src ? await shrinkImage(pic.src, 512) : null;
    const msgs = (seat, label, n) => {
      const user = captionUser(rec, o, pic, n);
      return [{ role: 'system', content: captionSys(rec, label, o) }, { role: 'user', content: shot && canSee(seat) ? [{ type: 'text', text: user + '\n\n(The picture is attached.)' }, { type: 'image_url', image_url: { url: shot } }] : user }];
    };
    if (um) {
      const seat = { ...seatFromModel(um, 0), idx: 'U', label: 'Unfiltered', status: 'active', color: '#e07a5f' };
      const t = artTurn(seat, `Unfiltered · ${um.name}`); round.turns.push(t);
      if (await runTurn(rec, seat, t, () => msgs(seat, 'a caption writer', 3), round.n, { temperature: 0.9, noReplace: true })) texts = parseCaptions(t.text);
    } else {
      const seats = rec.seats.filter(s => s.status === 'active');
      await Promise.all(seats.map(seat => { const t = artTurn(seat); round.turns.push(t); return runTurn(rec, seat, t, () => msgs(seat, seat.label, 2), round.n, { temperature: 0.9 }); }));
      const all = round.turns.filter(t => t.status === 'done').flatMap(t => parseCaptions(t.text));
      if (S.run?.stopped) return;
      if (rec.moderator && all.length > 1) {
        const t = artTurn(rec.moderator, 'Editor'); round.turns.push(t);
        const user = `THE PANEL'S CAPTIONS:\n\n${all.map((c, i) => `${i + 1}. ${c}`).join('\n\n')}\n\nPick the 3 best and most different. Fix anything that breaks the rules (length, tone, voice) and make each one sharper.\nReply in exactly this format:\n=== CAPTION 1 ===\n(caption)\n=== CAPTION 2 ===\n(caption)\n=== CAPTION 3 ===\n(caption)`;
        if (await runTurn(rec, rec.moderator, t, () => [{ role: 'system', content: captionSys(rec, 'the editor', o) }, { role: 'user', content: user }], round.n, { temperature: 0.5 })) texts = parseCaptions(t.text);
      }
      if (!texts.length) texts = all.slice(0, 3);
    }
    if (texts.length) {
      rec.captions = [{ id: uid(), at: Date.now(), platform: o.platform, tone: o.tone, texts: texts.slice(0, 3) }, ...(rec.captions || [])].slice(0, 6);
      S.open.add('captions');
    } else if (!S.run?.stopped) toast('No captions came back. Try again, or another tone.', 5000);
  } catch (e) { console.error(e); rec.notices.push('Unexpected error: ' + (e.message || e)); }
  finally {
    rec.status = 'done'; S.run = null; wakeLock(false);
    await DB.put(rec); render();
    if (texts.length) $('.captions')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
function captionsHTML(rec) {
  if (!rec.captions?.length) return '';
  return `<section class="verdict captions"><div class="vh">✍️ CAPTIONS</div>${rec.captions.slice(0, 3).map((set, si) => {
    const max = PLATFORMS[set.platform][2];
    return `<div class="small muted" style="margin:10px 0 4px">${PLATFORMS[set.platform][0]} · ${TONES[set.tone][0]}${si ? ' · earlier' : ''}</div>` + set.texts.map((t, i) => {
      const n = [...t].length;
      return `<div class="cap"><div class="captext">${esc(t)}</div><div class="row"><span class="small ${n > max ? 'err' : 'muted'}">${n}/${max}${n > max ? ' too long' : ''}</span><button class="btn sm" data-copycap="${si}:${i}">Copy</button></div></div>`;
    }).join('');
  }).join('')}</section>`;
}

// ---------------------------------------------------------------- pictures a build is missing (🎨)
// Finds the icons, sharing picture and images the build's pages point to but that don't exist yet, draws them,
// and adds them to the build's files (⬇ Files and Send to GitHub).
const IMG_EXT = /\.(png|jpe?g|webp|ico|gif)$/i;
const attrOf = (tag, name) => (tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1];
function pictureRefs(rec) {
  const files = filesOf(finalDocOf(rec));
  const have = new Set([...files.map(f => f.path.toLowerCase()), ...(rec.assets || []).map(a => a.path.toLowerCase()), ...(rec.inRepo || [])]);
  const site = [...(rec.sent || [])].reverse().find(x => x.site)?.site;
  const out = new Map();
  const add = (dir, raw, role, extra = {}) => {
    let p = String(raw || '').trim();
    if (!p || /^(data:|mailto:|#|javascript:)/i.test(p)) return;
    if (/^(https?:)?\/\//i.test(p)) { if (site && p.startsWith(site)) p = p.slice(site.length); else return; }
    else if (!p.startsWith('/')) p = dir + p;
    p = p.replace(/[?#].*$/, '').replace(/^\.?\/+/, '').replace(/(^|\/)\.\//g, '$1');
    while (/[^/]+\/\.\.\//.test(p)) p = p.replace(/[^/]+\/\.\.\//, '');
    p = p.replace(/\.\.\//g, '');
    if (!IMG_EXT.test(p) || have.has(p.toLowerCase()) || out.has(p)) return;
    out.set(p, { path: p, role, ...extra });
  };
  for (const f of files) {
    const dir = f.path.includes('/') ? f.path.replace(/[^/]*$/, '') : '';
    if (/\.html?$/i.test(f.path)) {
      for (const [tag] of f.text.matchAll(/<link\b[^>]*>/gi)) if (/icon/i.test(attrOf(tag, 'rel') || '')) add(dir, attrOf(tag, 'href'), 'icon', { sizes: attrOf(tag, 'sizes') });
      for (const [tag] of f.text.matchAll(/<meta\b[^>]*>/gi)) if (/^(og:image|twitter:image)(:src)?$/i.test(attrOf(tag, 'property') || attrOf(tag, 'name') || '')) add(dir, attrOf(tag, 'content'), 'social');
      for (const [tag] of f.text.matchAll(/<img\b[^>]*>/gi)) add(dir, attrOf(tag, 'src'), 'image', { alt: attrOf(tag, 'alt') || '', w: Number(attrOf(tag, 'width')) || 0, h: Number(attrOf(tag, 'height')) || 0 });
    }
    if (/(manifest\.json|\.webmanifest)$/i.test(f.path)) {
      try { for (const i of JSON.parse(f.text).icons || []) add(dir, i.src, 'icon', { sizes: i.sizes }); } catch {}
    }
  }
  return [...out.values()];
}
/** Pixel size and file type for each missing picture. */
function pictureSpec(r) {
  const ext = (r.path.match(IMG_EXT) || [])[1].toLowerCase();
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ico: 'image/x-icon', gif: 'image/png' }[ext];
  if (r.role === 'icon' || /favicon|apple-touch|android-chrome|(^|\/)icon[-_.\d]/i.test(r.path)) {
    const n = Number(((r.sizes || '').match(/(\d+)x\d+/) || r.path.match(/(\d{2,4})x\1/) || [])[1]) || (/apple-touch/i.test(r.path) ? 180 : ext === 'ico' ? 32 : 512);
    return { ...r, role: 'icon', w: n, h: n, mime };
  }
  if (r.role === 'social') return { ...r, w: 1200, h: 630, mime };
  const w = r.w || 1200, h = r.h || Math.round((r.w || 1200) * 2 / 3);
  return { ...r, w, h, mime };
}
/** A drawing size FLUX accepts (multiples of 16, longest side about 1024–1344) with the same shape. */
function drawSize(w, h) {
  const k = Math.min(1344 / Math.max(w, h), 1920 / Math.max(w, h), Math.max(1, 1024 / Math.max(w, h)));
  const r = v => Math.max(256, Math.min(1920, Math.round(v * k / 16) * 16));
  return [r(w), r(h)];
}
function resizeTo(src, w, h, mime = 'image/png') {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
      if (mime === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
      const k = Math.max(w / im.naturalWidth, h / im.naturalHeight), dw = im.naturalWidth * k, dh = im.naturalHeight * k;
      g.drawImage(im, (w - dw) / 2, (h - dh) / 2, dw, dh);
      resolve(c.toDataURL(mime, 0.9));
    };
    im.onerror = () => reject(new Error('Could not resize the picture'));
    im.src = src;
  });
}
const b64Of = url => String(url).split(',')[1] || '';
const bytesOfB64 = b => Uint8Array.from(atob(b), ch => ch.charCodeAt(0));
/** A .ico file holding PNG pictures (16, 32 and 48 pixels). */
async function makeIco(src) {
  const pngs = await Promise.all([16, 32, 48].map(async n => bytesOfB64(b64Of(await resizeTo(src, n, n, 'image/png')))));
  const head = new DataView(new ArrayBuffer(6 + 16 * pngs.length));
  head.setUint16(2, 1, true); head.setUint16(4, pngs.length, true);
  let off = head.byteLength;
  pngs.forEach((p, i) => {
    const o = 6 + 16 * i, n = [16, 32, 48][i];
    head.setUint8(o, n); head.setUint8(o + 1, n); head.setUint16(o + 4, 1, true); head.setUint16(o + 6, 32, true);
    head.setUint32(o + 8, p.length, true); head.setUint32(o + 12, off, true); off += p.length;
  });
  const all = new Uint8Array(off); all.set(new Uint8Array(head.buffer), 0);
  let at = head.byteLength; for (const p of pngs) { all.set(p, at); at += p.length; }
  let s = ''; for (let i = 0; i < all.length; i += 0x8000) s += String.fromCharCode(...all.subarray(i, i + 0x8000));
  return btoa(s);
}
async function repoPaths(repo) {
  try {
    const [o, r] = repo.split('/');
    const info = await gh(`/repos/${o}/${r}`);
    const tree = await gh(`/repos/${o}/${r}/git/trees/${encodeURIComponent(info.default_branch || 'main')}?recursive=1`);
    return new Set((tree.tree || []).map(x => x.path.toLowerCase()));
  } catch { return new Set(); }
}
function siteText(rec) {
  const html = filesOf(finalDocOf(rec)).filter(f => /\.html?$/i.test(f.path)).map(f => f.text).join('\n');
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const desc = doc.querySelector('meta[name="description"]')?.getAttribute('content') || '';
  return `Title: ${doc.title}\n${desc ? 'Description: ' + desc + '\n' : ''}Text: ${(doc.body?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 1200)}`;
}
function picturesMessages(rec, specs) {
  const icon = specs.some(s => s.role === 'icon'), social = specs.some(s => s.role === 'social');
  const imgs = specs.filter(s => s.role === 'image');
  const sys = 'You are the art director for a website, writing prompts for an image model (FLUX). Describe concretely: subject, composition, style or medium, lighting, a palette of 2–4 named colours, background. ' +
    'No negative phrasing. Avoid any lettering or words in the pictures (the model garbles text). All pictures for one site share one look.';
  const need = [
    icon && '- ICON: the site icon (favicon and home-screen icon). One bold, simple symbol, centred, flat colours, plain background, readable at 32 pixels, no letters.',
    social && '- SOCIAL: the preview picture shown when the link is shared (wide, 1200×630). Eye-catching, the main subject centred with some space around it, no text.',
    ...imgs.map(s => `- IMAGE ${s.path}: ${s.alt ? `alt text "${s.alt}", ` : ''}${s.w}×${s.h}.`),
  ].filter(Boolean).join('\n');
  const user = `THE SITE:\n${rec.question}\n\n${siteText(rec)}\n\nPICTURES NEEDED:\n${need}\n\nReply in exactly this format, one block per picture, nothing else:\n` +
    [icon && '=== ICON ===\n(prompt, 30–80 words)', social && '=== SOCIAL ===\n(prompt, 40–100 words)', ...imgs.map(s => `=== IMAGE ${s.path} ===\n(prompt, 40–100 words)`)].filter(Boolean).join('\n');
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}
function parsePicturePrompts(text) {
  const out = {}, marks = [...stripThink(text).matchAll(/^\s*[*#]*\s*===\s*(ICON|SOCIAL|IMAGE\s+(.+?))\s*===\s*[*]*\s*$/gim)];
  const t = stripThink(text);
  marks.forEach((m, i) => {
    const body = t.slice(m.index + m[0].length, i + 1 < marks.length ? marks[i + 1].index : t.length).trim();
    if (body.length > 10) out[m[2] ? 'image:' + m[2].trim() : m[1].toLowerCase()] = body.slice(0, 1500);
  });
  return out;
}
async function makePictures(rec, again = false) {
  if (S.run) return toast('Something is already running');
  if (!relayURL()) { toast('Making pictures needs your relay (Settings → Validate, guide step 6).', 6000); return; }
  let refs = again ? (rec.assets || []).map(a => ({ path: a.path, role: /favicon|icon|apple-touch|android-chrome/i.test(a.path) ? 'icon' : a.w === 1200 && a.h === 630 ? 'social' : 'image', w: a.w, h: a.h, sizes: `${a.w}x${a.h}` })) : pictureRefs(rec);
  const repo = rec.targetRepo || [...(rec.sent || [])].reverse().find(x => x.repo)?.repo;
  if (!again && repo && S.settings.ghToken && refs.length) {
    toast('Checking which pictures the repository already has…');
    const have = await repoPaths(repo);
    rec.inRepo = refs.filter(r => have.has(r.path.toLowerCase())).map(r => r.path.toLowerCase()); // remembered, so the button stops counting them
    refs = refs.filter(r => !have.has(r.path.toLowerCase()));
  }
  if (!refs.length) { DB.put(rec).catch(() => {}); render(); return toast('No missing pictures: everything the pages point to already exists.', 5000); }
  const specs = refs.map(pictureSpec).slice(0, 12);
  const imgs = specs.filter(s => s.role === 'image').slice(0, 4);
  const jobsNeeded = [specs.some(s => s.role === 'icon') && 'icon', specs.some(s => s.role === 'social') && 'social', ...imgs.map(s => 'image:' + s.path)].filter(Boolean);
  const est = Math.round(jobsNeeded.reduce((n, k) => {
    const s = k === 'icon' ? { w: 1024, h: 1024 } : k === 'social' ? { w: 1200, h: 630 } : imgs.find(x => 'image:' + x.path === k);
    const [w, h] = drawSize(s.w, s.h); return n + unitsFor('flux-2-klein-4b', w, h);
  }, 0));
  if (!confirm(`Make ${specs.length} missing picture${specs.length > 1 ? 's' : ''} (${specs.map(s => s.path).join(', ')})?\n\nIt draws ${jobsNeeded.length} picture${jobsNeeded.length > 1 ? 's' : ''} (icons are all made from one) and uses about ${est} of today's ${Math.max(0, DAILY_UNITS - unitsUsed()).toLocaleString()} free image units left.`)) return;
  S.run = { rec, ctrl: new AbortController(), stopped: false };
  rec.status = 'running'; wakeLock(true);
  rec.picJob = { at: Date.now(), turn: null, images: [], notes: [] };
  S.open.add('pictures'); render();
  try {
    let prompts = {};
    if (rec.moderator) {
      const t = artTurn(rec.moderator, 'Art director'); t.color = MOD_COLOR; rec.picJob.turn = t;
      rec.moderator.status = 'active';
      if (await runTurn(rec, rec.moderator, t, () => picturesMessages(rec, specs), 1, { temperature: 0.5 })) prompts = parsePicturePrompts(t.text);
    }
    if (S.run?.stopped) return;
    const about = rec.question.replace(/\s+/g, ' ').slice(0, 200);
    const fallback = { icon: `A bold, simple, flat symbol for: ${about}. Centred on a plain background, two colours, clean edges, readable at small sizes.`, social: `A wide, eye-catching, modern illustration for: ${about}. Main subject centred with space around it, rich colours, soft lighting.` };
    const jobs = jobsNeeded.map(k => {
      const s = k === 'icon' ? { w: 1024, h: 1024 } : k === 'social' ? { w: 1200, h: 630 } : imgs.find(x => 'image:' + x.path === k);
      const [w, h] = drawSize(s.w, s.h);
      return { id: uid(), key: k, title: k === 'icon' ? 'Site icon' : k === 'social' ? 'Sharing picture' : k.slice(6), prompt: prompts[k] || fallback[k] || `${s.alt || 'An illustration'} for: ${about}. Clean, modern, natural lighting.`, model: 'flux-2-klein-4b', w, h, seed: Math.floor(Math.random() * 1e9), status: 'waiting' };
    });
    rec.picJob.images = jobs; render();
    await Promise.all(jobs.map(j => renderImage(rec, j, [])));
    if (S.run?.stopped) return;
    const assets = [...(rec.assets || [])];
    const put = a => { const i = assets.findIndex(x => x.path === a.path); if (i >= 0) assets[i] = a; else assets.push(a); };
    for (const s of specs) {
      const j = jobs.find(x => x.key === (s.role === 'icon' ? 'icon' : s.role === 'social' ? 'social' : 'image:' + s.path));
      if (!j || j.status !== 'done') { rec.picJob.notes.push(`${s.path}: not made (${j?.error || 'skipped'})`); continue; }
      if (s.mime === 'image/x-icon') { put({ path: s.path, mime: s.mime, b64: await makeIco(j.src), w: 48, h: 48, preview: await resizeTo(j.src, 64, 64) }); continue; }
      let url = await resizeTo(j.src, s.w, s.h, s.mime);
      let mime = url.slice(5, url.indexOf(';'));
      if (mime !== s.mime) rec.picJob.notes.push(`${s.path}: saved as ${mime.split('/')[1].toUpperCase()} (this browser can't write ${s.mime.split('/')[1].toUpperCase()}); browsers still show it.`);
      put({ path: s.path, mime: s.mime, b64: b64Of(url), w: s.w, h: s.h, preview: s.w * s.h > 300000 ? await resizeTo(url, Math.round(s.w * 360 / Math.max(s.w, s.h)), Math.round(s.h * 360 / Math.max(s.w, s.h)), 'image/jpeg') : url });
    }
    rec.assets = assets;
    toast(`${assets.length} picture${assets.length > 1 ? 's' : ''} ready: they go with ⬇ Files and Send to GitHub`, 5000);
  } catch (e) { console.error(e); rec.picJob.notes.push('Unexpected error: ' + (e.message || e)); }
  finally {
    rec.status = 'done'; S.run = null; wakeLock(false);
    await DB.put(rec); render();
  }
}
function picturesHTML(rec) {
  const job = rec.picJob, assets = rec.assets || [];
  if (!job && !assets.length) return '';
  const running = S.run && S.run.rec === rec;
  return `<section class="verdict pictures"><div class="vh">🎨 PICTURES <span class="model">${assets.length ? `${assets.length} ready` : running ? 'drawing…' : ''}</span></div>
    ${running && job?.turn && job.turn.status !== 'done' ? `<p class="small muted"><span class="pulse"></span> The art director is writing the prompts…</p>` : ''}
    ${running && job?.images.length ? `<div class="gallery">${job.images.map(i => `<figure class="imgcard">${i.status === 'done' ? `<img src="${i.src}" alt="">` : i.status === 'failed' ? `<div class="imgph err">✗ ${esc(i.error || 'Failed')}</div>` : `<div class="imgph"><span class="pulse"></span> ${i.status === 'working' ? 'Drawing…' : 'Waiting…'}</div>`}<figcaption><b>${esc(i.title)}</b></figcaption></figure>`).join('')}</div>` : ''}
    ${assets.length ? `<div class="assets">${assets.map(a => `<figure class="asset"><img src="${a.preview || `data:${a.mime};base64,${a.b64}`}" alt=""><figcaption>${esc(a.path)}<span class="small muted">${a.w}×${a.h}</span></figcaption></figure>`).join('')}</div>
      <p class="small muted">These are added to ⬇ Files and 📤 Send to GitHub.</p>` : ''}
    ${(job?.notes || []).map(n => `<div class="note">${esc(n)}</div>`).join('')}
    ${!running && assets.length ? '<div class="row"><button class="btn sm" data-act="bPicsAgain">🎨 Draw them again</button><button class="btn sm danger" data-act="bPicsClear">Remove pictures</button></div>' : ''}</section>`;
}

// ---------------------------------------------------------------- a repository at the table (📂)
// Debates and builds can be about one of your GitHub repositories: MAGI loads its most important files and each seat
// sees as much of the code as its free limit allows. Builds then change the real files and send them back.
const REPO_SKIP = /(^|\/)(node_modules|dist|build|out|vendor|coverage|\.git|\.next|\.cache|__pycache__|venv|\.venv)\//i;
const REPO_TEXT = /\.(html?|css|scss|m?js|cjs|ts|tsx|jsx|vue|svelte|json|md|txt|ya?ml|toml|py|rb|php|go|rs|java|kt|swift|c|h|cpp|cs|sh|sql|xml|svg|ini|cfg|conf|webmanifest)$|(^|\/)(Dockerfile|Makefile|CNAME|\.gitignore)$/i;
const REPO_NOISE = /(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|\.min\.(js|css)|\.map)$/i;
function repoRank(path, size) {
  const depth = path.split('/').length - 1, name = path.split('/').pop().toLowerCase();
  let r = 4;
  if (/^readme(\.md)?$/i.test(path)) r = 0;
  else if (depth === 0 && /^(package\.json|manifest\.json|wrangler\.toml|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|index\.html)$/.test(name)) r = 1;
  else if (depth === 0 && /\.(m?js|ts|py|css|html?)$/.test(name)) r = 2;
  else if (/^(src|app|lib|pages|components|api|server|relay)\//i.test(path)) r = 3;
  if (/(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\./i.test(path)) r = 6;
  if (/\.md$/i.test(path) && r > 0) r = 5;
  return r * 1e7 + depth * 1e6 + Math.min(size || 0, 999999);
}
async function loadRepo(full) {
  const [o, r] = full.split('/');
  const info = await gh(`/repos/${o}/${r}`);
  const branch = info.default_branch || 'main';
  const tree = (await gh(`/repos/${o}/${r}/git/trees/${encodeURIComponent(branch)}?recursive=1`)).tree || [];
  const blobs = tree.filter(x => x.type === 'blob' && !REPO_SKIP.test(x.path));
  const pick = blobs.filter(x => REPO_TEXT.test(x.path) && !REPO_NOISE.test(x.path) && (x.size || 0) < 3000000)
    .sort((a, b) => repoRank(a.path, a.size) - repoRank(b.path, b.size)).slice(0, 40);
  const files = [], missed = [];
  const KEEP = 150000; // a huge file keeps its start: more than any free model can take anyway
  for (let i = 0; i < pick.length; i += 6) {
    await Promise.all(pick.slice(i, i + 6).map(async b => {
      try {
        const j = await gh(`/repos/${o}/${r}/git/blobs/${b.sha}`);
        let text = new TextDecoder().decode(Uint8Array.from(atob(String(j.content || '').replace(/\s/g, '')), ch => ch.charCodeAt(0)));
        if (text.length > KEEP) text = text.slice(0, KEEP) + `\n… (cut: this file is ${Math.round(text.length / 1000)}k characters; only the start was loaded)`;
        files.push({ path: b.path, text });
      } catch (e) { missed.push(b.path); }
    }));
  }
  files.sort((a, b) => repoRank(a.path, a.text.length) - repoRank(b.path, b.text.length));
  return { repo: info.full_name || full, branch, private: !!info.private, paths: blobs.map(x => x.path), files, missed, at: Date.now() };
}
/** The repository as text, within a character budget: the file list, then the most important files (long ones cut). */
function repoText(rd, budget) {
  if (!rd) return '';
  const list = rd.paths.slice(0, budget < 20000 ? 80 : 300);
  let out = `Repository ${rd.repo} (branch ${rd.branch}, ${rd.paths.length} files).\nFile list:\n${list.join('\n')}${rd.paths.length > list.length ? `\n… and ${rd.paths.length - list.length} more` : ''}\n\n`;
  let left = budget - out.length;
  const skipped = [];
  for (const f of rd.files) {
    const ext = (f.path.match(/\.(\w+)$/) || [])[1] || '';
    const head = `File: \`${f.path}\`\n\`\`\`${ext}\n`, tail = '\n```\n\n';
    if (left < 1500) { skipped.push(f.path); continue; }
    const room = left - head.length - tail.length - 60;
    const text = f.text.length > room ? f.text.slice(0, Math.max(0, room)) + `\n… (cut: ${f.path} is ${Math.round(f.text.length / 1000)}k characters; only the start is shown)` : f.text;
    out += head + text + tail; left -= head.length + text.length + tail.length;
  }
  if (skipped.length) out += `Not shown (no room in this model's free limit): ${skipped.join(', ')}\n`;
  if (rd.missed?.length) out += `Could not be loaded from GitHub: ${rd.missed.join(', ')}\n`;
  return out;
}
/** How much code a seat gets: free limits differ a lot by provider. */
function repoBudget(seat, n, compact) {
  if (compact) return 2500;
  const big = { google: 150000, openrouter: 40000, github: 24000, mistral: 40000 }[seat.provider] ?? 30000;
  const small = { groq: 12000, cerebras: 12000 }[seat.provider];
  const b = small || big;
  return n > 1 ? Math.min(b, 16000) : b; // later rounds carry the transcript too
}
// ---- code briefing: a big-limit model reads the whole repository once and briefs the small-limit ones
const BRIEF_MAX = 9000; // characters
const clip = (t, n) => (t.length > n ? t.slice(0, n) + '\n… (briefing shortened)' : t);
function briefingMessages(rec, budget) {
  const sys = 'You are a careful code reader preparing a briefing for other AI models that have small limits and cannot see the whole repository. Report facts only: what the code does and how, quoting it exactly. Do not recommend changes, do not judge quality, do not speculate; if you are unsure of something, say so. ' + dateNote();
  const user = `${repoText(rec.repoData, budget)}\n---\n\nThe other models will be asked:\n"""\n${rec.question}\n"""\n\n` +
    'Write the briefing in Markdown, at most 900 words plus the quotes, with exactly these sections:\n' +
    '## What it is\n(2–3 sentences)\n' +
    '## Files\n(one line per important file: path – what it does; group minor files together)\n' +
    '## How it works\n(the main flow, step by step, naming the files and functions)\n' +
    '## Key code\n(up to 8 short EXACT quotes, each at most 10 lines, each headed with its file path and function name. Pick the parts that matter most for the question above, such as how input and AI output are handled, security, storage, and whatever the question names.)\n' +
    '## Facts that matter for the question\n(bullets of concrete, checkable facts with file and function, e.g. "All AI text goes through esc() before formatting (app.js, md)". Facts only, no advice.)\n' +
    '## Not seen\n(files that were cut or not shown to you; "None" if you saw everything)';
  return [{ role: 'system', content: sys }, { role: 'user', content: user }];
}
/** Before the first round: if some seats can't fit the code, the model with the biggest free limit writes a briefing. */
async function ensureBriefing(rec) {
  const rd = rec.repoData;
  if (!rd || rd.briefing?.text || !S.run || S.run.stopped) return;
  const full = repoText(rd, 1e9).length;
  const seats = rec.seats.filter(x => x.status === 'active');
  const smallest = Math.min(...seats.map(x => repoBudget(x, 1, false)));
  if (full <= smallest) return; // everyone can already see all of it
  const bad = new Set(rec.failedRefs || []);
  const cands = availableModels().filter(m => !bad.has(ref(m)) && !UNFILTERED.test(m.id))
    .map(m => ({ m, b: repoBudget(m, 1, false) }))
    .filter(x => x.b > smallest)
    .sort((a, b) => (b.b - a.b) || (b.m.score - a.m.score)).slice(0, 3);
  for (const { m, b } of cands) {
    if (!S.run || S.run.stopped) return;
    rec.briefingRun = { modelName: m.name }; refresh(rec);
    try {
      const text = stripThink(await chat(m, briefingMessages(rec, b), () => {}, S.run.ctrl.signal, { temperature: 0.2 })).trim();
      if (text.length < 200 || isRefusal(text)) throw new Error('too short');
      rd.briefing = { text: clip(text, BRIEF_MAX), modelName: m.name, at: Date.now() };
      if (S.repoPick && S.repoPick.repo === rd.repo && S.repoPick !== rd) S.repoPick.briefing = rd.briefing; // reuse for the next run on this repo
      break;
    } catch (e) {
      if (!S.run || S.run.stopped) break;
    }
  }
  rec.briefingRun = null;
  if (!rd.briefing && cands.length) rec.notices.push("The code briefing couldn't be written, so each model sees only as much code as its free limit allows.");
  refresh(rec); DB.put(rec).catch(() => {});
}
function briefingHTML(rec) {
  if (rec.briefingRun) return `<div class="details-card"><span class="pulse"></span> 📋 ${esc(rec.briefingRun.modelName)} is reading all the code and writing a briefing for the other models…</div>`;
  const b = rec.repoData?.briefing;
  if (!b) return '';
  return `<details class="details-card"><summary>📋 Code briefing by ${esc(b.modelName)}: what every model was told about the code</summary><div class="body">${md(b.text)}</div></details>`;
}
/** The briefing text as it goes into a prompt. */
function briefingBlock(rd, compact) {
  const b = rd?.briefing?.text;
  if (!b) return '';
  return `=== CODE BRIEFING (written by a model that read the WHOLE repository; factual. Trust its exact quotes; where you can also see the raw file below, the raw file wins) ===\n${compact ? clip(b, 4000) : b}\n=== END OF BRIEFING ===\n\n`;
}
function repoIntro(rec, seat, n, compact) {
  if (!rec.repoData) return '';
  const brief = briefingBlock(rec.repoData, compact);
  if (brief) {
    const room = repoBudget(seat, n, compact) - brief.length;
    return `THE CODE: this question is about the GitHub repository ${rec.repoData.repo}. First a briefing on the whole repository, then as many of its files as this model's free limit allows. Refer to files by path, quote the lines you mean, and suggest concrete changes; do not guess about code you cannot see.\n\n${brief}${room >= 1500 ? repoText(rec.repoData, room) : `Repository ${rec.repoData.repo}: ${rec.repoData.paths.length} files (no room for the raw files in this model's free limit; rely on the briefing).\n`}\n---\n\n`;
  }
  return `THE CODE: this question is about the GitHub repository ${rec.repoData.repo}. Here is what this model's free limit allows you to see of it. Refer to files by path, quote the lines you mean, and suggest concrete changes; do not guess about files you cannot see.\n\n${repoText(rec.repoData, repoBudget(seat, n, compact))}\n---\n\n`;
}
function repoChipHTML() {
  const rd = S.repoPick;
  if (S.repoLoading) return `<div class="repochip"><span class="pulse"></span> Loading ${esc(S.repoLoading)}…</div>`;
  if (!rd) return `<button class="btn sm" data-act="repoPick">📂 About one of my repositories…</button>`;
  const kb = Math.round(rd.files.reduce((n, f) => n + f.text.length, 0) / 1000);
  return `<div class="repochip">📂 <b>${esc(rd.repo)}</b> <span class="small muted">${rd.files.length} of ${rd.paths.length} files loaded · ${kb}k characters${rd.missed?.length ? ` · <span class="err">couldn't load ${esc(rd.missed.join(', '))}</span>` : ''}</span>
    <button class="btn sm" data-act="repoPick">Change</button><button class="btn sm" data-act="repoClear">×</button></div>`;
}
async function repoPickModal() {
  if (!S.settings.ghToken) { toast('First add a GitHub token in Settings → Send builds to GitHub', 5000); return switchTab('settings'); }
  const el = $('#modal');
  el.innerHTML = `<div class="sheet"><h3>📂 Which repository?</h3><p class="small muted" style="margin-top:0">MAGI reads its files with your GitHub token. They're sent to the AI models in the debate, so avoid repositories with secrets in them.</p><div id="repoList" class="stack"><p class="muted">Loading your repositories…</p></div><button class="btn block" data-r="close" style="margin-top:10px">Cancel</button></div>`;
  el.classList.remove('hidden');
  el.onclick = async e => {
    const b = e.target.closest('[data-r]');
    if (!b && e.target !== el) return;
    const v = b ? b.dataset.r : 'close';
    el.classList.add('hidden');
    if (v === 'close') return;
    S.repoLoading = v; render();
    try { S.repoPick = await loadRepo(v); toast(`${S.repoPick.files.length} files loaded from ${S.repoPick.repo}`); }
    catch (er) { toast('Could not read the repository: ' + ghExplain(er, 'files'), 7000); }
    S.repoLoading = null; render();
  };
  try {
    const list = await gh('/user/repos?per_page=100&sort=pushed');
    $('#repoList').innerHTML = list.length ? list.map(r => `<button class="btn block" data-r="${esc(r.full_name)}" style="text-align:left">${esc(r.full_name)}${r.private ? ' 🔒' : ''}</button>`).join('') : '<p class="muted">No repositories found for this token.</p>';
  } catch (er) { $('#repoList').innerHTML = `<p class="err">${esc(ghExplain(er, 'files'))}</p>`; }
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

// ---------------------------------------------------------------- seat status (on the chips at the top)
const ROUND_NAME = r => r.kind === 'pass' ? `Lap ${r.n}` : r.kind === 'review' ? 'Review' : r.kind === 'judging' ? 'Judging' : r.kind === 'critique' ? 'Critique' : r.kind === 'concepts' ? 'Concepts' : r.kind === 'check' ? 'Check' : `Rnd ${r.n}`;
function seatStatus(rec, s) {
  if (s.status === 'dropped') return 'left';
  if (!S.run || S.run.rec !== rec) return '';
  const last = rec.feed[rec.feed.length - 1];
  if (s.joinedRound && (!last || s.joinedRound > last.n) && !rec.kind) return `joins Rnd ${s.joinedRound}`;
  // Build: seats take turns, so a seat that hasn't written in this lap yet is in line.
  if (last?.kind === 'pass' && !last.turns.some(t => t.seatIdx === s.idx)) return `${ROUND_NAME(last)} · in line`;
  for (let i = rec.feed.length - 1; i >= 0; i--) {
    const r = rec.feed[i], t = r.turns.find(x => x.seatIdx === s.idx);
    if (!t) continue;
    const where = ROUND_NAME(r);
    if (t.status === 'streaming') {
      if (t.waitUntil > Date.now()) return `${where} · limit, retry in ${Math.ceil((t.waitUntil - Date.now()) / 1000)}s`;
      return `${where} · ${t.text ? 'writing' : t.thinking ? 'thinking' : 'waiting for reply'}`;
    }
    if (t.status === 'waiting') return `${where} · needs you`;
    if (t.status === 'done') return `${where} ✓`;
    if (t.status === 'dropped') return `${where} · skipped`;
    return `${where} · ${t.status}`;
  }
  return 'in line';
}
const sstHTML = (rec, s) => { const t = seatStatus(rec, s); return `<span class="sst" data-sst="${esc(s.idx)}">${t ? ' · ' + esc(t) : ''}</span>`; };
/** Update just the status text on the chips (called as words stream in, and every second while running). */
function updateSeatStatus() {
  const rec = S.current; if (!rec || S.tab !== 'debate' || !rec.seats) return;
  for (const el of document.querySelectorAll('[data-sst]')) {
    const s = rec.seats.find(x => String(x.idx) === el.dataset.sst); if (!s) continue;
    const t = seatStatus(rec, s), v = t ? ' · ' + t : '';
    if (el.textContent !== v) el.textContent = v;
  }
}
setInterval(() => { if (S.run) updateSeatStatus(); }, 1000);

// ---------------------------------------------------------------- fill empty seats (a seat left the run)
const canFill = rec => S.run?.rec === rec && (!rec.kind || rec.kind === 'debate' || rec.kind === 'build') && rec.seats.some(s => s.status === 'dropped');
function fillSeats(rec) {
  const empty = rec.seats.filter(s => s.status === 'dropped');
  if (!empty.length) return toast('No empty seats');
  const known = m => m.score >= 60, emptyish = m => (rec.emptyProv?.[m.provider] || 0) >= 1;
  const lists = empty.map(seat => { const all = candidatesFor(rec, seat), ok = all.filter(m => !emptyish(m)); return [...ok.filter(m => !m.dupOf && known(m)), ...ok.filter(m => !m.dupOf && !known(m)), ...ok.filter(m => m.dupOf), ...all.filter(emptyish)]; });
  const taken = new Set(), pick = lists.map(l => { const m = l.find(x => !taken.has(ref(x)) && !emptyish(x)); if (m) taken.add(ref(m)); return m ? ref(m) : ''; });
  const el = $('#modal');
  el.innerHTML = `<div class="sheet"><h3>➕ Fill empty seats</h3>
    <p class="small muted" style="margin-top:0">${rec.seats.filter(s => s.status === 'active').length} of ${rec.seats.length} seats are still in. A new model reads everything so far and joins from the next ${rec.kind === 'build' ? 'turn' : 'round'}. Models that already failed in this run aren't offered.</p>
    <div class="stack">${empty.map((seat, i) => `<label class="small muted"><b style="color:${seat.color}">${esc(seat.label)}</b> (was ${esc(seat.name)})
      ${lists[i].length ? `<select data-fill="${i}" style="margin-top:4px">${lists[i].map(m => `<option value="${esc(ref(m))}"${ref(m) === pick[i] ? ' selected' : ''}>${m.dupOf ? '⚠ ' : ''}${esc(m.name)} · ${esc(m.maker)} (${esc(prov(m.provider).short)})${emptyish(m) ? ` ⚠ ${esc(prov(m.provider).short)} gave empty answers in this run` : m.dupOf ? ` same company as ${esc(m.dupOf)}` : !known(m) ? ' (little-known)' : ''}</option>`).join('')}<option value=""${pick[i] ? '' : ' selected'}>Leave empty</option></select>` : '<div>No free model is left to offer.</div>'}</label>`).join('')}
      <button class="btn primary block" data-f="go">Bring them in</button><button class="btn block" data-f="cancel">Cancel</button></div></div>`;
  el.classList.remove('hidden');
  el.onclick = e => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    if (b.dataset.f === 'go' && S.run?.rec === rec) {
      const used = new Set(rec.seats.filter(s => s.status === 'active').map(s => s.ref));
      empty.forEach((seat, i) => {
        const r = el.querySelector(`[data-fill="${i}"]`)?.value; if (!r || used.has(r)) return;
        const m = lists[i].find(x => ref(x) === r); if (!m) return;
        const old = seat.name; used.add(r);
        applyModel(seat, m); seat.status = 'active'; seat.joinedRound = rec.feed.length + 1; seat.replacing = old;
        const msg = `${seat.label}: ${m.name} (${prov(m.provider).short}) joined, filling the seat ${old} left (you asked).`;
        rec.rosterLog.push(msg); rec.notices.push(msg); logEv(rec, 'fill: ' + msg);
      });
      DB.put(rec).catch(() => {});
    }
    el.classList.add('hidden'); el.innerHTML = ''; render();
  };
}
/** The bar that stays at the bottom while something runs. */
function stickyHTML(rec, stopLabel) {
  const left = rec.seats.filter(s => s.status === 'active').length;
  return `<div class="sticky-actions">${canFill(rec) ? `<button class="btn${left < 3 ? ' primary' : ''}" data-act="fillSeats">➕ Fill seats (${rec.seats.length - left})</button>` : ''}<button class="btn" data-act="reask">✎ Edit &amp; redo</button><button class="btn" data-act="diag" aria-label="Diagnostics">🩺</button><button class="btn danger" data-act="stop">■ ${stopLabel}</button></div>`;
}
/** After a run that ended with few seats: how to run it again with a full table. */
function fewSeatsHTML(rec) {
  if (S.run?.rec === rec || !rec.seats?.length || (rec.kind && rec.kind !== 'debate' && rec.kind !== 'build')) return '';
  const left = rec.seats.filter(s => s.status === 'active').length;
  return left < Math.min(3, rec.seats.length) ? `<div class="notice">⚠ Only ${left} of ${rec.seats.length} seats were still in at the end. <b>✎ Edit &amp; redo</b> runs it again with a fresh table (models that failed rest for an hour, so others are picked). <b>🩺 Diagnostics</b> saves the details of what went wrong.</div>` : '';
}

// ---------------------------------------------------------------- 🩺 diagnostics export (for whoever fixes MAGI)
function diagnostics(rec) {
  const SECRET = new Set(['key', 'keys', 'ghToken', 'token', 'apiKey', 'authorization', 'Authorization', 'password']);
  const clean = v => JSON.parse(JSON.stringify(v ?? null, (k, x) => {
    if (SECRET.has(k)) return x ? '[removed]' : x;
    if (typeof x === 'string' && x.startsWith('data:')) return `[picture, ${Math.round(x.length / 1365)} KB]`;
    if (typeof x === 'string' && x.length > 20000) return x.slice(0, 3000) + `\n…[${x.length.toLocaleString()} characters in all]`;
    return x;
  }));
  const st = S.settings;
  return {
    what: 'MAGI diagnostics: one run with its full event log (run.log: [seconds from start, event]), settings without keys, and the model catalog. API keys and tokens are removed.',
    magi: APP_VERSION, exportedAt: new Date().toISOString(), userAgent: navigator.userAgent,
    installed: matchMedia('(display-mode: standalone)').matches, online: navigator.onLine,
    keysPresent: Object.fromEntries(Object.keys(PROVIDERS).map(p => [p, !!st.keys?.[p]])),
    settings: clean({ ...st, keys: undefined, ghToken: undefined, custom: (st.custom || []).map(c => ({ name: c.name, base: c.base, models: c.models, hasKey: !!c.key })) }),
    catalog: { fetchedAt: S.catalog.fetchedAt, providers: Object.fromEntries(Object.entries(S.catalog.providers || {}).map(([p, v]) => [p, { ok: v.ok, at: v.at, error: v.error, models: (v.models || []).length }])) },
    resting: Object.fromEntries(Object.entries(S.catalog.bad || {}).filter(([, b]) => b.until > Date.now()).map(([r, b]) => [r, clean(b)])),
    learnedScores: S.catalog.assess || {},
    noVision: [...(S.noVision || [])], noThink: [...(S.noThink || [])],
    recentRuns: (S.history || []).slice(0, 12).map(d => ({ id: d.id, kind: d.kind || 'debate', status: d.status, at: new Date(d.createdAt).toISOString(), question: String(d.question).slice(0, 120), seatsLeft: d.seats ? d.seats.filter(x => x.status === 'active').length + '/' + d.seats.length : null })),
    run: clean(rec),
  };
}
async function exportDiagnostics(rec) {
  rec = rec || S.current || S.history?.[0];
  if (!rec) return toast('Nothing to export yet: run something first');
  const json = JSON.stringify(diagnostics(rec), null, 1);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  await shareFile(new File([json], `magi-diagnostics-${stamp}.json`, { type: 'application/json' }), 'MAGI diagnostics');
}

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
    updateSeatStatus();
  });
  pendingPatches.set(turn.id, turn);
}

function render() {
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === S.tab));
  // The New button lives top right, on every screen except the empty start screen.
  const onSetup = S.tab === 'debate' && !S.current;
  $('#topstatus').innerHTML = (S.run ? `<span class="live">● ${{ build: 'building', validate: 'validating', create: 'creating', assess: 'assessing' }[S.run.rec.kind] || 'debating'}</span>` : '') +
    (onSetup ? '' : '<button class="btn sm newtop" data-act="newDebate">＋ New</button>');
  const main = $('#main');
  if (S.tab === 'settings') main.innerHTML = settingsHTML();
  else if (S.tab === 'history') main.innerHTML = historyHTML();
  else main.innerHTML = S.current ? ({ build: buildHTML, validate: validateHTML, create: createHTML, assess: assessHTML }[S.current.kind] || debateHTML)(S.current) : setupHTML();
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

// ---- 🩺 test the chosen models before a run: a tiny request each (with the repo's code if one is picked)
async function testModels() {
  if (S.mtest?.running || S.run) return;
  S.mtest = { running: true, res: {}, log: [] }; render();
  const rd = S.mode === 'debate' || S.mode === 'build' ? S.repoPick : null;
  const one = async m => {
    const r = ref(m); S.mtest.res[r] = { state: 'testing' }; render();
    const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 60000), t0 = Date.now();
    try {
      const code = rd ? `${repoText(rd, repoBudget(m, 1, false))}\n---\n\n` : '';
      const out = stripThink(await chat(m, [{ role: 'user', content: code + 'This is a connection test. Reply with exactly the word OK and nothing else.' }], () => {}, ctrl.signal, { lowThinking: true, temperature: 0 })).trim();
      if (!out) { const e = new Error('The model returned an empty answer'); e.kind = 'empty'; throw e; }
      S.mtest.res[r] = { state: 'ok', ms: Date.now() - t0, code: code.length };
      return true;
    } catch (e) {
      const f = ctrl.signal.aborted && !e.status ? { label: "didn't answer within 60 seconds", detail: '' } : classify(e);
      S.mtest.res[r] = { state: 'fail', label: f.label, detail: f.detail };
      return false;
    } finally { clearTimeout(timer); render(); }
  };
  for (let pass = 0; pass < 3; pass++) {
    const plan = planTable();
    const list = [...plan.seats.map((m, i) => ({ m, auto: S.settings.seats[i] === 'auto', who: `Seat ${'ABCD'[i]}` })),
      { m: plan.moderator, auto: !S.settings.moderator || S.settings.moderator === 'auto', who: S.mode === 'create' ? 'Art director' : 'Moderator' }]
      .filter(x => x.m && !S.mtest.res[ref(x.m)]);
    if (!list.length) break;
    const results = await Promise.all(list.map(x => one(x.m).then(ok => ({ ...x, ok }))));
    const failedAuto = results.filter(x => !x.ok && x.auto);
    if (!failedAuto.length) break;
    S.catalog.bad = S.catalog.bad || {};
    for (const x of failedAuto) {
      const res = S.mtest.res[ref(x.m)];
      S.catalog.bad[ref(x.m)] = { until: Date.now() + 36e5, why: 'failed the test before a run: ' + res.label, detail: res.detail };
      S.mtest.log.push(`${x.who}: ${x.m.name} ${res.label}, so Auto picked another model (set aside for an hour).`);
    }
    saveCatalog();
  }
  S.mtest.running = false;
  const bad = Object.values(S.mtest.res).filter(x => x.state === 'fail').length;
  toast(bad ? 'Test done: see the ✗ marks' : 'All models answered ✓');
  render();
}
function seatCheckHTML(m) {
  const r = m && S.mtest?.res[ref(m)];
  if (!r) return '';
  if (r.state === 'testing') return '<div class="seatchk"><span class="pulse"></span> testing…</div>';
  if (r.state === 'ok') return `<div class="seatchk ok">✓ answered in ${(r.ms / 1000).toFixed(1)}s${r.code ? ` with ${Math.round(r.code / 1000)}k characters of code` : ''}</div>`;
  return `<div class="seatchk err">✗ ${esc(r.label)}${r.detail ? `<span class="muted"> · ${esc(r.detail.slice(0, 140))}</span>` : ''}</div>`;
}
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
  const build = S.mode === 'build', val = S.mode === 'validate', cre = S.mode === 'create', asx = S.mode === 'assess';
  h += `<div class="seg modes" style="margin:14px 0 4px"><button data-mode="debate" class="${S.mode === 'debate' ? 'on' : ''}">◎ Debate</button><button data-mode="build" class="${build ? 'on' : ''}">🛠 Build</button><button data-mode="validate" class="${val ? 'on' : ''}">🔎 Validate</button><button data-mode="create" class="${cre ? 'on' : ''}">🎨 Create</button><button data-mode="assess" class="${asx ? 'on' : ''}">⚖️ Assess</button></div>
    <h1>${build ? 'New build' : val ? 'Validate a page' : cre ? 'Create a picture' : asx ? 'Assess AIs' : 'New debate'}</h1>
    ${val ? validateSetupHTML() : cre ? createSetupHTML() : asx ? assessSetupHTML() : `<div class="card">${build
      ? `<textarea id="question" placeholder="Describe your idea and what the team should produce…&#10;e.g. A website for my bakery with online pre-orders. Write a step-by-step build and deployment guide."></textarea>${buildPresetsHTML('question')}
         <p class="small muted" style="margin:8px 0 0">The first seat writes a draft, each seat after it rewrites and improves the whole document, then everyone reviews it and the editor writes the final version.</p>`
      : `<textarea id="question" placeholder="Type a question or scenario…&#10;e.g. Should I lease or buy my next car if I drive 15,000 miles a year?"></textarea>`}
      <div style="margin-top:10px">${repoChipHTML()}</div></div>`}
    <h2>${asx ? 'The judges' : val || cre ? 'The panel' : 'At the table'}</h2><div class="card">`;
  if (!nModels) h += `<p class="muted small" style="margin:0 0 10px">${keyCount ? 'No free models loaded yet. <button class="btn sm" data-act="refreshModels">Load free models</button>' : 'Add API keys to see available free models.'}</p>`;
  for (let i = 0; i < 4; i++) {
    const m = plan.seats[i];
    h += `<div class="seat" style="--c:${SEAT_COLORS[i]}"><span class="dot"></span><span class="lbl">Seat ${'ABCD'[i]}</span>
      <select data-seat="${i}">${modelOptions(st.seats[i], m ? `Auto: ${m.name} (${prov(m.provider).short})` : 'Auto: (empty seat)')}</select>${seatCheckHTML(m)}</div>`;
  }
  h += `<div class="seat" style="--c:${MOD_COLOR}"><span class="dot"></span><span class="lbl">Moderator</span>
      <select data-seat="M">${modelOptions(st.moderator, plan.moderator ? `Auto: ${plan.moderator.name} (${prov(plan.moderator.provider).short})` : 'Auto')}</select>${seatCheckHTML(plan.moderator)}</div>`;
  if (nModels) h += `<div class="row" style="margin:4px 0 8px"><button class="btn sm" data-act="testModels"${S.mtest?.running || S.run ? ' disabled' : ''}>${S.mtest?.running ? '<span class="pulse"></span> Testing…' : '🩺 Test these models'}</button><span class="small muted" style="align-self:center">${S.repoPick && (S.mode === 'debate' || S.mode === 'build') ? 'one small request each, with the repo code' : 'one tiny request each'}</span></div>`;
  for (const l of S.mtest?.log || []) h += `<div class="notice">↺ ${esc(l)}</div>`;
  if (cre) h += `<p class="small muted" style="margin:6px 0 0">The moderator is the art director. 👁 = can look at pictures: these models judge the drafts. ${[...plan.seats, plan.moderator].filter(m => m && canSee(m)).length ? '' : '<b>None of these can see pictures right now</b>, so drafts are judged from their prompts only.'}</p>`;
  for (const n of plan.notices) h += `<div class="notice">⚠ ${esc(n)}</div>`;
  h += `<p class="small muted" style="margin:6px 0 0">Auto picks models from different companies and spreads them across your providers so no single free limit runs out first.</p></div>
    <h2>Options</h2><div class="card">
      ${cre || asx ? '' : `<div class="small muted" style="margin-bottom:6px">${build ? 'Rounds (rewrite laps = rounds − 1, at least 1; then everyone reviews)' : val ? 'Rounds (1 = independent reviews only; 2 or more adds challenge rounds)' : 'Rounds (1 = opening statements only)'}</div>
      <div class="seg" style="margin-bottom:12px">${[1, 2, 3, 4].map(r => `<button data-rounds="${r}" class="${st.rounds === r ? 'on' : ''}">${r}</button>`).join('')}</div>`}
      <div class="small muted" style="margin-bottom:6px">Reply length</div>
      <div class="seg" style="margin-bottom:6px">${Object.keys(LENGTHS).map(l => `<button data-length="${l}" class="${st.length === l ? 'on' : ''}">${l[0].toUpperCase() + l.slice(1)}</button>`).join('')}</div>
      ${autoReplaceHTML()}
      ${toggleHTML('compact', 'Compact mode', 'Shorter, bullet-point arguments, and reasoning models think less. Uses roughly half the tokens and runs faster; the verdict stays in normal English.')}
      ${toggleHTML('tailor', 'Tailor prompts to each model', "Changes only how each model is asked, never what: instructions are repeated after long code, small models get a layout to follow, and each model gets its maker's recommended settings. Every model still gets the same question, code and debate.")}
      ${toggleHTML('diverse', 'One seat per company', "Never fill a seat (at the start or as a replacement) with a model from a company already at the table. If none is available, the debate continues with fewer seats. Recommended.")}
      ${val || cre || asx ? '' : toggleHTML('devil', "Devil's advocate", 'The last seat argues against whatever the others agree on (from round 2).')}
      ${val || cre || asx ? '' : toggleHTML('factCheck', 'Live fact-check', 'After the debate, a model with live web search checks the key facts and shows sources. The verdict then uses the results. Needs a Google or Groq key; uses 1 extra request.')}
    </div>
    <button id="startBtn" class="btn primary block" data-act="${build ? 'buildNew' : val ? 'validateNew' : cre ? 'createNew' : asx ? 'assessNew' : 'start'}"${S.run ? ' disabled' : ''}>${build ? 'Start build' : val ? 'Start validation' : cre ? 'Start creating' : asx ? 'Start assessment' : 'Start debate'}</button>
    <p class="small muted" style="text-align:center">${asx ? (c => `About ${c.requests} free requests${c.pics ? ` + ${c.pics} pictures` : ''}${c.browserMin ? ` + about ${c.browserMin} of 10 daily browser minutes` : ''}`)(assessCost()) : cre
      ? `About ${S.settings.cExact ? plan.seats.filter(Boolean).length + 1 : plan.seats.filter(Boolean).length * 2 + 3} free requests + ${S.cQuality === 'best' ? 5 : 4} pictures`
      : `About ${plan.seats.filter(Boolean).length * (build ? Math.max(1, st.rounds - 1) + 1 : st.rounds) + 1 + (st.factCheck && !val ? 1 : 0)} free requests${val ? ' + 1 screenshot' : ''}`} · keep MAGI open while it runs</p>`;
  return h;
}

/** Splits a verdict into its plain "The answer" section and the rest (null if it has none yet). */
function splitAnswer(text) {
  const t = stripThink(text || '');
  const m = t.match(/^\s*#{1,3}\s*The answer\s*\n([\s\S]*?)(?=^\s*#{1,3}\s|$(?![\s\S]))/mi);
  if (!m || !m[1].trim()) return null;
  return { answer: m[1].trim(), rest: t.slice(m.index + m[0].length).trim() };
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
    ${rec.repoData ? `<div class="small" style="margin:6px 0">📂 <a href="https://github.com/${esc(rec.repoData.repo)}" target="_blank" rel="noopener">${esc(rec.repoData.repo)}</a> <span class="muted">· ${rec.repoData.files.length} files read</span></div>` : ''}
    <div class="chips">${rec.seats.map(s => `<span class="chip ${s.status === 'dropped' ? 'dropped' : ''}" style="--c:${s.color}"><span class="dot"></span>${esc(s.label)}: ${esc(s.name)}${sstHTML(rec, s)}</span>`).join('')}
    ${rec.moderator ? `<span class="chip" style="--c:${MOD_COLOR}"><span class="dot"></span>Moderator: ${esc(rec.moderator.name)}</span>` : ''}</div></div>`;
  h += '<!--ACTIONS-->'; // the buttons go at the top, under the question
  for (const n of rec.notices) h += `<div class="notice">⚠ ${esc(n)}</div>`;
  h += fewSeatsHTML(rec);
  h += briefingHTML(rec);
  const crowd = crowding(rec);
  if (crowd.length) h += `<div class="notice">⚠ Same company in several seats (${esc(crowd.join(', '))}). Their agreement counts for less, so treat this verdict with caution.</div>`;
  const kin = sameCompanyAsModerator(rec);
  if (kin.length) h += `<div class="notice">⚠ The moderator is from the same company as ${esc(kin.join(' and '))} (no outside model was available). It was told not to favour ${kin.length > 1 ? 'them' : 'it'}.</div>`;
  const s = rec.summary;
  const ans = s && splitAnswer(s.text);
  if (ans) {
    h += `<section class="verdict answer"><div class="vh">✅ THE ANSWER <span class="model">${esc(s.modelName || '')} ${statusHTML(s)}</span></div>
      ${s.notes.map(n => `<div class="note">${esc(n)}</div>`).join('')}
      <div class="body">${md(ans.answer)}</div></section>`;
    if (ans.rest) h += `<details class="details-card"${S.open.has('summary') ? ' open' : ''}><summary>How the panel decided: agreements, disagreements, confidence</summary><div class="body">${md(ans.rest)}</div></details>`;
  } else if (s) {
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
    actions.push(`<button class="btn" data-act="share">Share</button>`);
    actions.push(`<button class="btn" data-act="toggleAll">${S.open.size ? 'Collapse all' : 'Expand all'}</button>`);
    actions.push('<button class="btn" data-act="reask">✎ Edit &amp; redo</button>', '<button class="btn" data-act="diag">🩺 Diagnostics</button>');
  }
  h = h.replace('<!--ACTIONS-->', actions.length ? `<div class="actions top">${actions.join('')}</div>` : '');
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
  if (running) h += stickyHTML(rec, 'Stop debate');
  return h;
}

function historyHTML() {
  let h = `<div class="row" style="align-items:center"><h1 class="grow">History</h1>${S.history.length ? '<button class="btn sm danger" data-act="wipe">Clear all</button>' : ''}</div>`;
  if (!S.history.length) return h + `<p class="muted">No debates yet. Your debates are saved on this iPhone only.</p>`;
  for (const d of S.history) {
    const st = d.status === 'done' ? '' : `<span class="badge">${S.run?.rec.id === d.id ? 'running' : d.status}</span>`;
    const sc = d.kind === 'validate' && overallOf(d);
    const thumb = d.kind === 'create' && d.images?.find(i => i.id === d.pick)?.src;
    const fu = d.kind === 'assess' ? '<span class="badge">assess</span>' : d.kind === 'create' ? '<span class="badge">create</span>' : d.kind === 'build' ? '<span class="badge">build</span>' : d.kind === 'validate' ? `<span class="badge">${sc ? sc + '/100' : 'validate'}</span>` : d.parentId ? '<span class="badge">follow-up</span>' : '';
    h += `<div class="hrow"><button class="hitem${thumb ? ' withthumb' : ''}" data-open="${d.id}">${thumb ? `<img class="hthumb" src="${thumb}" alt="">` : ''}<div class="hq">${d.kind === 'assess' ? '⚖️ ' : d.kind === 'create' ? '🎨 ' : d.kind === 'build' ? '🛠 ' : d.kind === 'validate' ? '🔎 ' : d.parentId ? '↪ ' : ''}${esc(d.question)}${fu}${st}</div>
      <div class="hm">${fmtDate(d.createdAt)} · ${d.seats.map(s => esc(s.name)).join(', ')}</div></button>${S.run?.rec.id === d.id ? '' : `<button class="hdel" data-hdel="${d.id}" aria-label="Delete">🗑</button>`}</div>`;
  }
  h += `<p class="small muted">🗑 deletes one item. Clear all deletes every debate, build, check and picture (your personas are kept).</p>`;
  return h;
}

function benchHTML() {
  const list = Object.entries(S.catalog.bad || {}).filter(([, b]) => b.until > Date.now());
  if (!list.length) return '';
  return `<div class="card warn" style="margin-top:12px"><b>Taking a break (${list.length})</b>
    <p class="small muted" style="margin:4px 0">These models failed recently, so Auto skips them until the time shown.</p>
    <ul class="mlist">${list.map(([r, b]) => `<li><b>${esc(refName(r))}${r.startsWith('search:') ? ' (web search)' : r.startsWith('img:') ? ' (pictures)' : ''}</b> (${esc(prov(r.replace(/^(search|img):/, '').split('|')[0]).short)}): ${esc(b.why)}, until ${fmtDate(b.until)}<br><span style="overflow-wrap:anywhere">${esc(String(b.detail || '').slice(0, 160))}</span></li>`).join('')}</ul>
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
    <h2>Validate</h2>
    <div class="card prov"><div class="row"><h3 class="grow">Your relay</h3><span class="status">${relayStatusHTML()}</span></div>
      <p class="small muted" style="margin:4px 0 8px">Validate uses the same free Cloudflare relay as GitHub Models: it reads pages for MAGI (browsers block apps from reading other websites) and takes iPhone screenshots with Cloudflare's free Browser Run (about 10 minutes of browser time a day, roughly 100 checks). If you set the relay up before, paste in the new relay code (guide step 2). Screenshots need guide step 5. 🎨 Create draws pictures with Cloudflare's free image models through the same relay: guide step 6.</p>
      <div class="row"><input class="grow" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Relay address, e.g. magi-relay.you.workers.dev" data-relay="1" value="${esc(st.relay || '')}" style="flex:1;min-width:0"></div>
      <div class="row" style="margin-top:8px"><a class="btn sm" href="${RELAY_GUIDE}" target="_blank" rel="noopener">Relay setup guide ↗</a>${st.relay ? '<button class="btn sm" data-act="relayCheck">Check relay</button>' : ''}</div></div>
    <h2>Debate behaviour</h2><div class="card">${autoReplaceHTML()}
      ${toggleHTML('compact', 'Compact mode', 'Shorter, bullet-point arguments, and reasoning models think less. Uses roughly half the tokens and runs faster; the verdict stays in normal English.')}
      ${toggleHTML('tailor', 'Tailor prompts to each model', "Changes only how each model is asked, never what: instructions are repeated after long code, small models get a layout to follow, and each model gets its maker's recommended settings. Every model still gets the same question, code and debate.")}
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
  let all = [];
  try { all = (await DB.all()).sort((a, b) => b.createdAt - a.createdAt); } catch {}
  S.personas = all.filter(d => d.kind === 'persona');
  S.history = all.filter(d => d.kind !== 'persona');
  for (const d of S.history) if (d.status === 'running' && S.run?.rec.id !== d.id) d.status = 'interrupted';
}
async function switchTab(tab) {
  S.tab = tab;
  if (tab === 'history') await loadHistory();
  render();
  window.scrollTo(0, 0);
}
function debateMarkdown(rec) {
  let out = `# ${rec.question}\n\n_${fmtDate(rec.createdAt)} · MAGI ${rec.kind || 'debate'}_\n\n`;
  if (rec.purpose) out += `${rec.purpose}\n\n`;
  if (rec.kind === 'assess') out += assessMarkdown(rec);
  if (rec.summary?.text) out += `## MAGI ${rec.kind === 'validate' || rec.kind === 'assess' ? 'report' : 'verdict'} (${rec.summary.modelName})\n\n${rec.summary.text}\n\n`;
  if (rec.evidence?.checks) out += `## MAGI's automatic checks\n\n${rec.evidence.checks.slice().sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]).map(x => `- ${CHECK_ICON[x.level]} ${x.label}${x.detail ? ': ' + x.detail : ''}`).join('\n')}\n\n`;
  if (rec.factcheck?.status === 'done') {
    out += `## Live fact-check (${rec.factcheck.modelName})\n\n${rec.factcheck.text}\n\n`;
    if (rec.factcheck.sources?.length) out += rec.factcheck.sources.map((x, i) => `${i + 1}. [${x.title}](${x.url})`).join('\n') + '\n\n';
  }
  for (const r of rec.feed) {
    out += `---\n\n## ${rec.kind === 'build' ? (r.kind === 'review' ? 'Review' : 'Lap ' + r.n) : 'Round ' + r.n}: ${r.title}\n\n`;
    for (const t of r.turns) {
      out += `### ${t.label}: ${t.modelName}\n\n`;
      for (const n of t.notes) out += `> ${n}\n\n`;
      if (t.errors?.length) out += `> Error details:\n${t.errors.map(e => `> - ${e.replace(/\s+/g, ' ')}`).join('\n')}\n\n`;
      if (t.text) out += stripThink(t.text) + '\n\n';
    }
  }
  return out;
}
async function shareDebate(rec) {
  const text = debateMarkdown(rec);
  const el = $('#modal');
  el.innerHTML = `<div class="sheet"><h3>Share or manage</h3><div class="stack">
    ${splitAnswer(rec.summary?.text) ? '<button class="btn block primary" data-s="short">Share just the answer…</button>' : ''}
    <button class="btn block" data-s="share">Share full transcript as text…</button>
    <button class="btn block" data-s="file">Save full transcript as a file…</button>
    <button class="btn block" data-s="copy">Copy to clipboard</button>
    <button class="btn block danger" data-s="delete">Delete this debate</button>
    <button class="btn block" data-s="close">Cancel</button></div></div>`;
  el.classList.remove('hidden');
  el.onclick = async e => {
    const b = e.target.closest('[data-s]'); if (!b && e.target !== el) return;
    const a = b ? b.dataset.s : 'close';
    el.classList.add('hidden');
    if (a === 'short') {
      const short = `${rec.question}\n\n${splitAnswer(rec.summary.text).answer}\n\n(MAGI · ${rec.seats.filter(x => x.status !== 'dropped').length} AI models debated this)`;
      try { await navigator.share({ title: 'MAGI answer', text: short }); } catch (er) { if (er.name !== 'AbortError') { await navigator.clipboard?.writeText(short); toast('Copied to clipboard'); } }
    } else if (a === 'file') {
      const name = `magi-${(rec.question || 'debate').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/-+$/, '')}.md`;
      const file = new File([text], name, { type: 'text/markdown' });
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); } catch {} }
      else { const l = document.createElement('a'); l.href = URL.createObjectURL(file); l.download = name; document.body.appendChild(l); l.click(); l.remove(); }
    } else if (a === 'share') {
      try { await navigator.share({ title: rec.kind === 'validate' ? 'MAGI report' : 'MAGI debate', text }); } catch (er) { if (er.name !== 'AbortError') { await navigator.clipboard?.writeText(text); toast('Copied to clipboard'); } }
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
  if (!t.closest('a, button, summary, details, select, input, textarea, [data-act]')) {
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
  const ap = t.closest('[data-apick]');
  if (ap) { const r = ap.dataset.apick; S.aPick.has(r) ? S.aPick.delete(r) : S.aPick.add(r); return render(); }
  const ai = t.closest('[data-aimg]');
  if (ai) { const r = ai.dataset.aimg; S.aImg.has(r) ? S.aImg.delete(r) : S.aImg.add(r); return render(); }
  const aa = t.closest('[data-aarea]');
  if (aa) { const k = aa.dataset.aarea; S.aAreas.has(k) ? S.aAreas.delete(k) : S.aAreas.add(k); return render(); }
  const aw = t.closest('[data-aweb]');
  if (aw) { const r = aw.dataset.aweb; S.aWeb.has(r) ? S.aWeb.delete(r) : S.aWeb.add(r); return render(); }
  const tch = t.closest('[data-teach]');
  if (tch) { const w = webSites().find(x => x.id === tch.dataset.teach); if (w) teachSite(w); return; }
  const wdel = t.closest('[data-wdel]');
  if (wdel) return deleteSite(wdel.dataset.wdel);
  const ad = t.closest('[data-adepth]');
  if (ad) { S.aDepth = ad.dataset.adepth; return render(); }
  const hdel = t.closest('[data-hdel]');
  if (hdel) {
    const d = S.history.find(x => x.id === hdel.dataset.hdel);
    if (!d || !confirm(`Delete "${d.question.slice(0, 80)}"? This cannot be undone.`)) return;
    await DB.del(d.id); S.history = S.history.filter(x => x !== d);
    if (S.current?.id === d.id) S.current = null;
    toast('Deleted'); return render();
  }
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
  if (mode) { S.mode = mode.dataset.mode; if (S.mode === 'validate') await loadHistory(); return render(); }
  const cp = t.closest('[data-cpurpose]');
  if (cp) { S.cPurpose = cp.dataset.cpurpose; S.cAspect = (PURPOSES.find(x => x[0] === S.cPurpose) || [])[2] || S.cAspect; return render(); }
  const ca = t.closest('[data-caspect]');
  if (ca) { S.cAspect = ca.dataset.caspect; return render(); }
  const cq = t.closest('[data-cquality]');
  if (cq) { S.cQuality = cq.dataset.cquality; return render(); }
  const cpe = t.closest('[data-cpersona]');
  if (cpe) { S.cPersona = cpe.dataset.cpersona || null; return render(); }
  const ei = t.closest('[data-editimg]');
  if (ei) { const i = S.current?.images?.find(x => x.id === ei.dataset.editimg); if (i) editModal(S.current, i); return; }
  const tp = t.closest('[data-topersona]');
  if (tp) { const i = S.current?.images?.find(x => x.id === tp.dataset.topersona); if (i) personaFromImage(i); return; }
  const cc = t.closest('[data-copycap]');
  if (cc) { const [a, b] = cc.dataset.copycap.split(':').map(Number); return copyText(S.current.captions[a].texts[b], 'Caption copied'); }
  const rx = t.closest('[data-refx]');
  if (rx) { S.cRefs.splice(Number(rx.dataset.refx), 1); return render(); }
  const imgOf = id => S.current?.images?.find(i => i.id === id);
  const sv = t.closest('[data-save]');
  if (sv) { const i = imgOf(sv.dataset.save); if (i?.src) return saveImage(i); return; }
  const pk = t.closest('[data-pickimg]');
  if (pk && S.current) { S.current.pick = pk.dataset.pickimg; DB.put(S.current).catch(() => {}); window.scrollTo({ top: 0, behavior: 'smooth' }); return render(); }
  const pr = t.closest('[data-prompt]');
  if (pr) { const i = imgOf(pr.dataset.prompt); if (i) return copyText(i.prompt, 'Prompt copied'); return; }
  const zm = t.closest('[data-zoom]');
  if (zm) { const k = 'img:' + zm.dataset.zoom; S.open.has(k) ? S.open.delete(k) : S.open.add(k); return render(); }
  const vp = t.closest('[data-vpick]');
  if (vp) {
    const sites = [];
    for (const d of S.history) if (d.kind === 'build') for (const x of d.sent || []) if (x.site && !sites.some(y => y.url === x.site)) sites.push({ url: x.site, repo: x.repo, buildId: d.id, buildQ: d.question });
    const x = sites[Number(vp.dataset.vpick)]; if (!x) return;
    S.vPick = x; S.vUrl = x.url; S.vOwner = true;
    if (!S.draft.trim()) S.draft = x.buildQ.slice(0, 300);
    return render();
  }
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
  if (act === 'validateNew') return startValidate(null);
  if (act === 'createNew') return startCreate();
  if (act === 'assessNew') return startAssess();
  if (act === 'aShowAll') { S.aShowAll = true; return render(); }
  if (act === 'aNone') { S.aPick.clear(); return render(); }
  if (act === 'aAddApi') return customForm();
  if (act === 'aAddSite') return addSiteForm();
  if (act === 'imgAgain') return anotherVersion(cur);
  if (act === 'captions') return captionModal(cur);
  if (act === 'personaNew') return personaModal();
  if (act === 'repoPick') return repoPickModal();
  if (act === 'repoClear') { S.repoPick = null; return render(); }
  if (act === 'personaEdit') { const p = personaById(S.cPersona); if (p) personaModal({ ...p, refs: [...p.refs], isNew: false }); return; }
  if (act === 'bPics') return makePictures(cur);
  if (act === 'bPicsAgain') return makePictures(cur, true);
  if (act === 'bPicsClear') { if (confirm('Remove the pictures MAGI made for this build?')) { cur.assets = []; cur.picJob = null; await DB.put(cur); render(); } return; }
  if (act === 'relayCheck') return relayCheck();
  if (act === 'shotZoom') { S.open.has('shot') ? S.open.delete('shot') : S.open.add('shot'); return render(); }
  if (act === 'fixIt') { S.buildDraft = fixItText(cur); S.followDraft = null; render(); $('#buildCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  if (act === 'bValidate') {
    const x = [...(cur.sent || [])].reverse().find(y => y.site);
    return startValidate({ url: x.site, repo: x.repo, owner: true, buildId: cur.id, buildQ: cur.question, purpose: cur.question.slice(0, 300), panel: cur });
  }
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
  if (act === 'newDebate') { S.tab = 'debate'; S.current = null; S.followDraft = null; S.buildDraft = null; S.checklist = false; S.open.clear(); render(); return window.scrollTo(0, 0); }
  if (act === 'followUp') { S.buildDraft = null; S.followDraft = ''; render(); const c = $('#followCard'); c?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => $('#followQ')?.focus(), 300); return; }
  if (act === 'toggleAll') {
    if (S.open.size) S.open.clear();
    else { const r = S.current; ['summary', 'factcheck', 'notes', 'evidence', ...r.feed.flatMap(x => x.turns.map(t => t.id))].forEach(id => S.open.add(id)); }
    return render();
  }
  if (act === 'followCancel') { S.followDraft = null; return render(); }
  if (act === 'followStart') return startFollowUp(S.current);
  if (act === 'reask') {
    const c = S.current;
    if (S.run && S.run.rec === c) {
      if (!confirm('Stop this run and go back to edit the prompt?')) return;
      stopDebate();
    }
    S.mode = c.kind || 'debate';
    if (c.kind === 'create') { S.draft = c.question; S.cPurpose = c.purpose; S.cAspect = c.aspect; S.cQuality = c.quality; S.settings.cExact = !!c.exact; saveSettings(); S.cPersona = c.persona && personaById(c.persona.id) ? c.persona.id : null; S.cRefs = c.persona ? [] : [...(c.refs || [])]; }
    else if (c.kind === 'assess') {
      S.aPick = new Set(c.contestants.filter(x => x.type === 'text' && !x.web).map(x => x.ref)); S.aWeb = new Set(c.contestants.filter(x => x.web && webSites().some(w => w.id === x.id)).map(x => x.id));
      if (c.customText) S.settings.aCustom = c.customText;
      if (c.picText) S.settings.aPicPrompts = c.picText; S.aImg = new Set(c.contestants.filter(x => x.type === 'image').map(x => x.ref));
      S.aAreas = new Set(c.areas); S.aDepth = c.depth; S.aSites = c.sites.map(x => x.url).join('\n');
    }
    else if (c.kind === 'validate') { S.vUrl = c.url; S.draft = c.purpose || ''; S.vOwner = !!c.owner; S.vPick = c.repo ? { url: c.url, repo: c.repo, buildId: c.parentId, buildQ: c.parentQuestion } : null; }
    else S.draft = c.question;
    S.current = null; render(); window.scrollTo(0, 0);
    const q = $('#question'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
    return;
  }
  if (act === 'testModels') return testModels();
  if (act === 'diag') return exportDiagnostics(S.current);
  if (act === 'fillSeats') return S.current && fillSeats(S.current);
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
    if (confirm('Delete ALL history (debates, builds, checks and pictures) from this iPhone? Your personas are kept. This cannot be undone.')) {
      const keep = S.run?.rec.id; // a run in progress is kept
      for (const d of await DB.all()) if (d.kind !== 'persona' && d.id !== keep) await DB.del(d.id);
      S.history = S.history.filter(x => x.id === keep);
      if (S.current && S.current.id !== keep) S.current = null;
      toast(keep ? 'History cleared (the run in progress was kept)' : 'History cleared'); render();
    }
  }
});
// Keep ⚖️ answer panels open across live updates.
document.addEventListener('toggle', e => {
  const d = e.target.closest?.('[data-cdet]');
  if (d) { const k = 'c:' + d.dataset.cdet; d.open ? S.open.add(k) : S.open.delete(k); }
}, true);
document.addEventListener('input', e => {
  if (e.target.id === 'question') S.draft = e.target.value;
  if (e.target.id === 'followQ') S.followDraft = e.target.value;
  if (e.target.id === 'buildQ') S.buildDraft = e.target.value;
  if (e.target.id === 'vUrl') S.vUrl = e.target.value;
  if (e.target.id === 'aSites') S.aSites = e.target.value;
  if (e.target.id === 'aCustom') { S.settings.aCustom = e.target.value; saveSettings(); }
  if (e.target.id === 'aPicPrompts') { S.settings.aPicPrompts = e.target.value; saveSettings(); }
});
document.addEventListener('change', async e => {
  const t = e.target;
  if (t.dataset.set) { S.settings[t.dataset.set] = t.checked; saveSettings(); return render(); }
  if (t.id === 'vOwner') { S.vOwner = t.checked; return; }
  if (t.id === 'vUrl') { S.vUrl = t.value.trim(); if (S.vPick && normURL(S.vUrl) !== S.vPick.url) S.vPick = null; return render(); }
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
    if (t.dataset.relay) { S.settings.relay = t.value.trim(); S.settings.relayInfo = null; } else S.settings.keys[p] = t.value.trim();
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
    render();
    if (t.dataset.relay && S.settings.relay) relayCheck();
    return;
  }
  if (t.id === 'importFile' && t.files[0]) { await importData(t.files[0]); t.value = ''; }
  if (t.id === 'cRef' && t.files[0]) {
    try { const d = await shrinkImage(await fileToDataURL(t.files[0]), 512); if (S.cRefs.length < 2) S.cRefs.push(d); }
    catch (er) { toast(er.message || 'Could not read that picture'); }
    t.value = ''; return render();
  }
});

// ---------------------------------------------------------------- boot
(async function boot() {
  render();
  await loadHistory(); // personas are needed on the Create screen
  if (S.tab === 'debate' && !S.current) render();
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
