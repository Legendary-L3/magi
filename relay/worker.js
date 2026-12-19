// MAGI relay — a Cloudflare Worker.
//
// 1. GitHub Models: GitHub refuses requests that come straight from a browser app (no CORS headers),
//    so MAGI sends them here and this Worker passes them on, adding the missing headers.
// 2. Validate: a web app can't read other websites (browsers block it), so MAGI asks this Worker to
//    look at a page for it: /inspect reads the page and its security headers, /render takes an
//    iPhone-sized screenshot with Cloudflare's free Browser Run.
// 3. Create: /image makes pictures with Cloudflare's free Workers AI image models (FLUX).
//
// 4. Assess: /webchat/probe and /webchat/send chat with an AI through its own web page in a real
//    browser (Cloudflare's free Browser Run, through the BROWSER binding in wrangler.toml).
//
// It stores nothing and logs nothing. Your GitHub token passes through on each request and is never
// saved. Only MAGI (the address below) may use it.

import puppeteer from '@cloudflare/puppeteer';
import { openPage, runPre, scan, guessInput, guessSend, converse } from './webchat.js';

// The web address MAGI runs on. Change this if you host MAGI somewhere else.
const ALLOWED_ORIGINS = ['https://legendary-l3.github.io'];

const UPSTREAM = 'https://models.github.ai';
const GITHUB_PATHS = /^\/(inference\/chat\/completions|catalog\/models)$/;
const RELAY_VERSION = 5;
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const MAX_HTML = 400000; // characters of page source sent back to MAGI
// Files that should never be public on a website. Checked only when you say the site is yours.
// Image models MAGI may use (Workers AI). FLUX.2 models take a form; FLUX.1 schnell takes JSON and makes squares only.
const IMAGE_MODELS = {
  'flux-1-schnell': '@cf/black-forest-labs/flux-1-schnell',
  'flux-2-klein-4b': '@cf/black-forest-labs/flux-2-klein-4b',
  'flux-2-klein-9b': '@cf/black-forest-labs/flux-2-klein-9b',
};
const PROBES = ['/.git/HEAD', '/.git/config', '/.env', '/.DS_Store', '/robots.txt', '/sitemap.xml', '/.well-known/security.txt'];

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
      'Access-Control-Expose-Headers': 'Retry-After, X-RateLimit-Remaining-Requests, X-RateLimit-Remaining-Tokens',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };

    // Opening the address in a browser shows that the relay is up.
    if (url.pathname === '/' && request.method === 'GET') {
      return new Response(`MAGI relay is running (version ${RELAY_VERSION}). Screenshots: ${canRender(env) ? 'ready' : 'not set up'}. Images: ${env.AI?.run ? 'ready' : 'not set up'}. Website chat: ${canChat(env) ? 'ready' : 'not set up'}. Paste this address into MAGI → Settings.`, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8', ...cors },
      });
    }
    if (!allowed) return json(403, { error: { message: 'This relay only works for the MAGI app.' } }, cors);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    if (url.pathname === '/status' && request.method === 'GET') {
      return json(200, { version: RELAY_VERSION, inspect: true, render: canRender(env), image: !!env.AI?.run, webchat: canChat(env) }, cors);
    }
    if (url.pathname === '/inspect' && request.method === 'POST') return inspect(request, cors);
    if (url.pathname === '/render' && request.method === 'POST') return render(request, env, cors);
    if (url.pathname === '/image' && request.method === 'POST') return image(request, env, cors);
    if (url.pathname === '/webchat/probe' && request.method === 'POST') return webchat(request, env, cors, 'probe');
    if (url.pathname === '/webchat/send' && request.method === 'POST') return webchat(request, env, cors, 'send');

    if (!GITHUB_PATHS.test(url.pathname)) return json(404, { error: { message: 'Unknown path.' } }, cors);
    if (!['GET', 'POST'].includes(request.method)) return json(405, { error: { message: 'Method not allowed.' } }, cors);
    const auth = request.headers.get('Authorization');
    if (!auth) return json(401, { error: { message: 'Missing GitHub token.' } }, cors);

    // The request is read in full first and sent with its length: passed on as a stream, GitHub can
    // receive it empty and answer just "OK".
    const body = request.method === 'POST' ? await request.text() : undefined;
    const upstream = await fetch(UPSTREAM + url.pathname + url.search, {
      method: request.method,
      headers: {
        'Authorization': auth,
        'Content-Type': 'application/json',
        'Accept': request.headers.get('Accept') || 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body,
    });

    // A "success" that is neither JSON nor a stream is not an answer: report what came back.
    const ctype = upstream.headers.get('Content-Type') || '';
    if (upstream.ok && !/json|event-stream/i.test(ctype)) {
      const got = (await upstream.text()).slice(0, 300);
      return json(502, { error: { message: `GitHub answered ${upstream.status} ${ctype || '(no type)'} "${got}" instead of a reply (relay ${RELAY_VERSION} sent ${body?.length ?? 0} characters; GitHub request ${upstream.headers.get('X-GitHub-Request-Id') || '?'}).` } }, cors);
    }

    // Stream GitHub's answer straight back, with the browser headers added.
    const headers = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};

function json(status, body, cors) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });
}
const canChat = env => !!(env.BROWSER && typeof env.BROWSER.fetch === 'function');
const canRender = env => !!(env.BROWSER?.quickAction || (env.CF_ACCOUNT_ID && env.CF_API_TOKEN));

/** Only public web pages: no internal addresses, no other ports, no logins in the address. */
function publicURL(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || (u.port && !['80', '443'].includes(u.port))) return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') || /^(localhost|.*\.local|.*\.internal|.*\.lan|.*\.home\.arpa)$/.test(h)) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.startsWith('[')) return null; // IP addresses
  return u;
}

async function readText(res, max) {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const dec = new TextDecoder();
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += dec.decode(value, { stream: true });
    if (out.length >= max) { reader.cancel().catch(() => {}); break; }
  }
  return out.slice(0, max);
}

/** Fetch one address without following redirects. */
async function get(u, ms = 12000) {
  return fetch(u, {
    redirect: 'manual',
    headers: { 'User-Agent': IPHONE_UA, 'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(ms),
  });
}

async function inspect(request, cors) {
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'Send JSON: {"url": "https://…"}' }, cors); }
  let u = publicURL(body.url);
  if (!u) return json(400, { error: 'That is not a public web address (https://…).' }, cors);
  const out = { url: u.href, chain: [], headers: {}, probes: [] };
  const started = Date.now();
  try {
    // Follow redirects ourselves so MAGI can see each hop.
    let res;
    for (let hop = 0; hop < 8; hop++) {
      res = await get(u.href);
      out.chain.push({ url: u.href, status: res.status });
      const loc = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && loc) {
        const next = publicURL(new URL(loc, u).href);
        if (!next) { out.error = 'The page redirects to an address that is not public: ' + loc; break; }
        u = next; continue;
      }
      break;
    }
    out.finalUrl = u.href;
    out.status = res.status;
    for (const [k, v] of res.headers) out.headers[k] = v.slice(0, 2000);
    out.html = await readText(res, MAX_HTML);
    out.ms = Date.now() - started;
    out.bytes = Number(res.headers.get('content-length')) || out.html.length;
  } catch (e) {
    out.error = e.name === 'TimeoutError' ? 'The page took longer than 12 seconds to answer.' : 'Could not load the page: ' + (e.message || e);
    return json(200, out, cors);
  }
  const site = new URL(out.finalUrl);
  const jobs = [];
  // Does plain http:// send visitors to https://?
  if (site.protocol === 'https:') {
    jobs.push(get('http://' + site.host + site.pathname, 8000).then(r => {
      const loc = r.headers.get('location') || '';
      out.httpRedirect = r.status >= 300 && r.status < 400 ? loc.startsWith('https://') : false;
    }).catch(() => { out.httpRedirect = null; }));
  }
  if (body.owner) {
    // A page that returns 200 for any address (common for single-page apps) would look like it "has" every file.
    const base = site.origin + site.pathname.replace(/\/[^/]*$/, '');
    const fake = base + '/magi-check-' + Math.random().toString(36).slice(2, 10);
    let fakeLen = -1;
    jobs.push(get(fake, 8000).then(async r => { const t = await readText(r, 4000); fakeLen = r.status === 200 ? t.length : -1; out.soft404 = r.status === 200; }).catch(() => {}));
    for (const p of PROBES) {
      // Check both the site root and the page's folder (GitHub Pages project sites live in a folder).
      const where = new Set([site.origin + p, base + p]);
      for (const addr of where) {
        jobs.push(get(addr, 8000).then(async r => {
          const text = r.status === 200 ? await readText(r, 4000) : '';
          out.probes.push({ path: addr.replace(site.origin, ''), status: r.status, type: r.headers.get('content-type') || '', snippet: text.slice(0, 300), length: text.length });
        }).catch(() => out.probes.push({ path: addr.replace(site.origin, ''), status: 0 })));
      }
    }
    await Promise.all(jobs);
    for (const p of out.probes) {
      const t = p.snippet || '', html = /<html|<!doctype/i.test(t);
      p.exposed = p.status === 200 && !html && (
        (/\.git\/HEAD$/.test(p.path) && /^ref:|^[0-9a-f]{40}/.test(t)) ||
        (/\.git\/config$/.test(p.path) && /\[core\]/.test(t)) ||
        (/\.env$/.test(p.path) && /^[A-Z][A-Z0-9_]*\s*=/m.test(t)) ||
        (/\.DS_Store$/.test(p.path) && /Bud1/.test(t)));
      p.found = p.status === 200 && !(out.soft404 && html && Math.abs(p.length - fakeLen) < 50);
      delete p.length;
    }
  } else {
    await Promise.all(jobs);
  }
  return json(200, out, cors);
}

/** An iPhone-sized screenshot plus the page as the browser sees it after scripts run. */
async function render(request, env, cors) {
  if (!canRender(env)) return json(501, { error: 'Screenshots are not set up on this relay yet (see the guide, step 5).' }, cors);
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'Send JSON: {"url": "https://…"}' }, cors); }
  const u = publicURL(body.url);
  if (!u) return json(400, { error: 'That is not a public web address (https://…).' }, cors);
  const opts = {
    url: u.href,
    viewport: { width: 390, height: 844, deviceScaleFactor: 1 },
    userAgent: IPHONE_UA,
    gotoOptions: { waitUntil: 'networkidle2', timeout: 30000 },
    screenshotOptions: { type: 'jpeg', quality: 60 },
  };
  let j, status = 200, used = '';
  try {
    if (env.BROWSER?.quickAction) {
      const r = await env.BROWSER.quickAction('snapshot', opts);
      if (r instanceof Response) { status = r.status; used = r.headers.get('X-Browser-Ms-Used') || ''; j = await r.json().catch(() => null); }
      else j = { success: true, result: r };
    } else {
      const call = path => fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/${path}/snapshot`, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + env.CF_API_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      });
      let r = await call('browser-run');
      if (r.status === 404) r = await call('browser-rendering'); // the service's older address
      status = r.status; used = r.headers.get('X-Browser-Ms-Used') || '';
      j = await r.json().catch(() => null);
    }
  } catch (e) {
    return json(502, { error: 'The screenshot service failed: ' + (e.message || e) }, cors);
  }
  if (status === 429) return json(429, { error: "Today's free browser time (10 minutes a day) is used up. It resets at midnight UTC." }, cors);
  if (status === 401 || status === 403) return json(status, { error: 'Cloudflare refused the API token. It needs the "Browser Run - Edit" permission (see the guide, step 5).' }, cors);
  const res = j?.result;
  if (!j?.success || !res?.screenshot) {
    const msg = j?.errors?.map(e => e.message).join('; ') || `code ${status}`;
    return json(502, { error: 'The screenshot failed: ' + msg }, cors);
  }
  return json(200, {
    screenshot: 'data:image/jpeg;base64,' + res.screenshot,
    html: String(res.content || '').slice(0, MAX_HTML),
    status: j.meta?.status || null, title: j.meta?.title || '', ms: Number(used) || null,
  }, cors);
}

/** Make one picture. Body: { model, prompt, width, height, seed, refs: [data URLs, each under 512×512] }. */
async function image(request, env, cors) {
  if (!env.AI?.run) return json(501, { error: 'Image making is not set up on this relay yet (see the guide, step 6).' }, cors);
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'Send JSON: {"model": "…", "prompt": "…"}' }, cors); }
  const model = IMAGE_MODELS[body.model];
  if (!model) return json(400, { error: 'Unknown image model.' }, cors);
  const prompt = String(body.prompt || '').trim().slice(0, 2000);
  if (!prompt) return json(400, { error: 'The prompt is empty.' }, cors);
  const size = n => String(Math.min(1920, Math.max(256, Math.round((Number(n) || 1024) / 16) * 16)));
  let out;
  try {
    if (body.model === 'flux-1-schnell') out = await env.AI.run(model, { prompt, steps: 4 });
    else {
      const form = new FormData();
      form.append('prompt', prompt);
      form.append('width', size(body.width));
      form.append('height', size(body.height));
      if (Number.isInteger(body.seed)) form.append('seed', String(body.seed));
      (Array.isArray(body.refs) ? body.refs : []).slice(0, 4).forEach((d, i) => {
        const m = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(String(d));
        if (m) form.append('input_image_' + i, new Blob([Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))], { type: m[1] }));
      });
      const packed = new Response(form); // turns the form into a body with the right boundary
      out = await env.AI.run(model, { multipart: { body: packed.body, contentType: packed.headers.get('content-type') } });
    }
  } catch (e) {
    const msg = String(e?.message || e);
    if (/4006|daily free allocation|neurons|exceeded/i.test(msg)) return json(429, { error: "Today's free image allowance is used up. It resets at midnight UTC." }, cors);
    if (/nsfw|safety|flagged|moderat/i.test(msg)) return json(422, { error: 'The image model refused this prompt (safety filter). Try wording it differently.' }, cors);
    return json(502, { error: 'The image model failed: ' + msg.slice(0, 300) }, cors);
  }
  const b64 = out?.image;
  if (!b64) return json(502, { error: 'The image model returned no picture.' }, cors);
  const mime = b64.startsWith('/9j/') ? 'image/jpeg' : b64.startsWith('iVBOR') ? 'image/png' : b64.startsWith('UklGR') ? 'image/webp' : 'image/jpeg';
  return json(200, { image: `data:${mime};base64,${b64}` }, cors);
}

/**
 * Chat with an AI through its web page.
 * probe: { url, pre } → a screenshot plus everything you can type into or press (numbered boxes), and MAGI's guess.
 * send:  { url, recipe, messages: [up to 4 strings] } → each reply, in one conversation.
 */
async function webchat(request, env, cors, mode) {
  if (!canChat(env)) return json(501, { error: 'Website chat is not set up on this relay yet (see the guide, step 7).' }, cors);
  let body;
  try { body = await request.json(); } catch { return json(400, { error: 'Send JSON: {"url": "https://…"}' }, cors); }
  const u = publicURL(body.url);
  if (!u) return json(400, { error: 'That is not a public web address (https://…).' }, cors);
  const ref = r => r && typeof r.sel === 'string' && r.sel.length < 600 ? { frame: String(r.frame || '').slice(0, 500), sel: r.sel } : null;
  const recipe = body.recipe || {};
  const clean = { pre: (Array.isArray(recipe.pre) ? recipe.pre : Array.isArray(body.pre) ? body.pre : []).map(ref).filter(Boolean).slice(0, 4), input: ref(recipe.input), send: ref(recipe.send), enter: !!recipe.enter };
  let browser;
  const started = Date.now();
  try {
    browser = await puppeteer.launch(env.BROWSER);
    const page = await openPage(browser, u.href, IPHONE_UA);
    if (mode === 'probe') {
      await runPre(page, clean.pre);
      const items = await scan(page);
      const input = guessInput(items), send = guessSend(items, input);
      const shot = await page.screenshot({ type: 'jpeg', quality: 55, encoding: 'base64' });
      return json(200, { screenshot: 'data:image/jpeg;base64,' + shot, width: 390, height: 844, title: await page.title().catch(() => ''), items: items.slice(0, 80), guess: { input: input?.n || null, send: send?.n || null }, ms: Date.now() - started }, cors);
    }
    const messages = (Array.isArray(body.messages) ? body.messages : []).map(m => String(m).slice(0, 8000)).filter(Boolean).slice(0, 4);
    if (!messages.length) return json(400, { error: 'No message to send.' }, cors);
    const out = await converse(page, clean, messages, { maxMs: Math.min(150000, Math.max(20000, Number(body.timeout) || 120000)) });
    return json(200, { ...out, ms: Date.now() - started }, cors);
  } catch (e) {
    const msg = String(e?.message || e);
    if (/\b429\b|rate limit|too many|browser time|limit exceeded|quota/i.test(msg)) return json(429, { error: "The free browser is busy or today's browser time (10 minutes a day) is used up. Try again in a minute, or tomorrow." }, cors);
    return json(502, { error: msg.slice(0, 400) }, cors);
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}
