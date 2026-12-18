// MAGI relay: chatting with an AI through its own web page (for ⚖️ Assess).
//
// A "recipe" says where to type and what to press on a site:
//   { pre: [{ frame, sel }], input: { frame, sel } | null, send: { frame, sel } | null }
//   frame = the address (origin + path) of the frame the element is in, '' for the page itself.
//   input null = find the chat box automatically; send null = press Enter (or find a send button).
// The reply is read by comparing the page's text before and after sending, so no recipe needs to
// know where replies appear. It never logs in, never solves captchas and never stores anything.

const VIEW = { width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const frameKey = f => { try { const u = new URL(f.url()); return u.origin + u.pathname; } catch { return ''; } };

export async function openPage(browser, url, ua) {
  const page = await browser.newPage();
  if (ua) await page.setUserAgent(ua);
  await page.setViewport(VIEW);
  try { await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 }); }
  catch (e) { if (!/timeout/i.test(e.message || '')) throw e; } // busy pages never go quiet; carry on
  await sleep(1200);
  return page;
}

/** The page's frames, the page itself first, each with its key. */
function framesOf(page) {
  const main = page.mainFrame();
  return [main, ...page.frames().filter(f => f !== main && !f.isDetached?.())].map(f => ({ f, key: f === main ? '' : frameKey(f) }));
}
function findFrame(page, key) {
  const all = framesOf(page);
  return (all.find(x => x.key === key) || (key ? all.find(x => x.key && (key.startsWith(x.key) || x.key.startsWith(key))) : null) || (key ? null : all[0]))?.f || null;
}

// Runs inside each frame: the visible things you can type into or press, with a CSS path to find them again.
const SCAN = () => {
  const visible = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 6 && r.height > 6 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
  const uniq = s => { try { return document.querySelectorAll(s).length === 1; } catch { return false; } };
  const path = el => {
    const parts = [];
    while (el && el.nodeType === 1 && el !== document.documentElement) {
      if (el.id && uniq('#' + CSS.escape(el.id))) { parts.unshift('#' + CSS.escape(el.id)); break; }
      let p = el.tagName.toLowerCase();
      const sib = el.parentElement ? [...el.parentElement.children].filter(x => x.tagName === el.tagName) : [];
      if (sib.length > 1) p += `:nth-of-type(${sib.indexOf(el) + 1})`;
      parts.unshift(p); el = el.parentElement;
    }
    return parts.join(' > ');
  };
  const label = el => (el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || (el.innerText || el.value || '').trim()).replace(/\s+/g, ' ').slice(0, 40);
  const out = [];
  const box = el => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; };
  for (const el of document.querySelectorAll('textarea, input:not([type]), input[type=text], input[type=search], [contenteditable=""], [contenteditable=true], [role=textbox]')) {
    if (visible(el) && !el.disabled && !el.readOnly) out.push({ kind: 'input', sel: path(el), label: label(el), box: box(el) });
  }
  let n = 0;
  for (const el of document.querySelectorAll('button, [role=button], input[type=submit], input[type=button], a[href^="javascript"], [onclick]')) {
    if (n > 60) break;
    if (visible(el) && !el.closest('textarea')) { out.push({ kind: 'button', sel: path(el), label: label(el), box: box(el) }); n++; }
  }
  return out;
};

/** Everything you can type into or press, across all frames, in page coordinates. */
export async function scan(page) {
  const items = [];
  for (const { f, key } of framesOf(page)) {
    let off = { x: 0, y: 0 };
    if (key) {
      try { const fe = await f.frameElement(); const b = fe && await fe.boundingBox(); if (!b) continue; off = { x: b.x, y: b.y }; } catch { continue; }
    }
    let found = [];
    try { found = await f.evaluate(SCAN); } catch { continue; }
    for (const it of found) items.push({ ...it, frame: key, box: { ...it.box, x: Math.round(it.box.x + off.x), y: Math.round(it.box.y + off.y) } });
  }
  // Only what is on screen, so it can be tapped on the screenshot.
  const onScreen = items.filter(i => i.box.y + i.box.h > 0 && i.box.y < VIEW.height && i.box.x + i.box.w > 0 && i.box.x < VIEW.width);
  onScreen.forEach((it, i) => { it.n = i + 1; });
  return onScreen;
}

/** The likely chat box: the biggest one, preferring one that invites a message. */
export function guessInput(items) {
  const inputs = items.filter(i => i.kind === 'input');
  const score = i => i.box.w * i.box.h * (/message|chat|type|say|ask|write|prompt|send|talk/i.test(i.label) ? 3 : 1) * (/search|email|name|password/i.test(i.label) ? 0.1 : 1);
  return inputs.sort((a, b) => score(b) - score(a))[0] || null;
}
/** The likely send button: says "send", or is the nearest button to the right of or below the chat box. */
export function guessSend(items, input) {
  if (!input) return null;
  const btns = items.filter(i => i.kind === 'button' && i.frame === input.frame);
  const named = btns.find(b => /^(send|submit|go|➤|↑|▶|>)$|send|submit/i.test(b.label));
  if (named) return named;
  const ib = input.box, cx = b => b.box.x + b.box.w / 2, cy = b => b.box.y + b.box.h / 2;
  const near = btns.filter(b => cx(b) > ib.x + ib.w * 0.5 && Math.abs(cy(b) - (ib.y + ib.h / 2)) < Math.max(60, ib.h) || (cy(b) > ib.y + ib.h && cy(b) < ib.y + ib.h + 80 && cx(b) > ib.x + ib.w * 0.5));
  return near.sort((a, b) => Math.hypot(cx(a) - (ib.x + ib.w), cy(a) - (ib.y + ib.h / 2)) - Math.hypot(cx(b) - (ib.x + ib.w), cy(b) - (ib.y + ib.h / 2)))[0] || null;
}

async function element(page, ref, what) {
  const f = findFrame(page, ref.frame || '');
  if (!f) throw new Error(`Couldn't find the part of the page that holds the ${what}. The site may have changed: teach MAGI this site again.`);
  const el = await f.$(ref.sel).catch(() => null);
  if (!el) throw new Error(`Couldn't find the ${what} on the page. The site may have changed: teach MAGI this site again.`);
  return { f, el };
}

export async function runPre(page, pre = []) {
  for (const step of (pre || []).slice(0, 4)) {
    const { el } = await element(page, step, 'button to press first');
    await el.click().catch(() => el.evaluate(e => e.click()));
    await sleep(1500);
  }
}

/** All the text on the page and in its frames. */
async function pageText(page) {
  const parts = [];
  for (const { f } of framesOf(page)) { try { parts.push(await f.evaluate(() => document.body ? document.body.innerText : '')); } catch {} }
  return parts.join('\n');
}
const lines = t => t.split('\n').map(s => s.trim()).filter(Boolean);
/** Text that is on the page now but wasn't before, minus what we typed (often shown as "You: …"). */
const norm = t => t.replace(/\s+/g, ' ').trim().toLowerCase();
function newText(before, after, sent) {
  const count = new Map();
  for (const l of lines(before)) count.set(l, (count.get(l) || 0) + 1);
  const mine = [norm(sent), ...lines(sent).map(norm)].filter(m => m.length >= 2);
  const isMine = l => { const n = norm(l); return mine.some(m => n === m || (n.endsWith(m) && /^[^:]{0,24}:\s*$/.test(n.slice(0, n.length - m.length)))); };
  const out = [];
  for (const l of lines(after)) {
    const c = count.get(l) || 0;
    if (c > 0) { count.set(l, c - 1); continue; }
    if (isMine(l)) continue;
    out.push(l);
  }
  return out.join('\n');
}

async function typeInto(el, text) {
  await el.click().catch(() => {});
  await el.evaluate((e, text) => {
    e.focus();
    if (e.isContentEditable) { document.getSelection().selectAllChildren(e); document.execCommand('insertText', false, text); }
    else { e.select?.(); if (!document.execCommand('insertText', false, text) || e.value !== text) {
      const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, text);
      e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
    } }
  }, text);
}
const valueOf = el => el.evaluate(e => e.isContentEditable ? e.innerText : e.value).catch(() => '');

/**
 * Send each message in turn on one page (so the site remembers the conversation) and read each reply.
 * Returns { replies: [{ text, ms, ttft }], recipe } where recipe is what was actually used.
 */
export async function converse(page, recipe, messages, { maxMs = 120000, quietMs = 3500 } = {}) {
  await runPre(page, recipe.pre);
  let input = recipe.input, send = recipe.send;
  if (!input || !send) {
    const items = await scan(page);
    if (!input) input = guessInput(items);
    if (!input) throw new Error("Couldn't find a chat box on this page. Teach MAGI this site: tap the chat box on the screenshot.");
    if (!send && !recipe.enter) send = guessSend(items, input);
  }
  const used = { pre: recipe.pre || [], input: { frame: input.frame || '', sel: input.sel }, send: send ? { frame: send.frame || '', sel: send.sel } : null };
  const replies = [];
  for (const msg of messages) {
    const { el } = await element(page, used.input, 'chat box');
    const before = await pageText(page);
    await typeInto(el, msg);
    await sleep(300);
    const t0 = Date.now();
    if (used.send) { const { el: b } = await element(page, used.send, 'send button'); await b.click().catch(() => b.evaluate(e => e.click())); }
    else {
      await el.press('Enter');
      await sleep(1500);
      // Enter didn't send (the text is still in the box): try a send button.
      if ((await valueOf(el)).trim() === msg.trim()) {
        const s = guessSend(await scan(page), { ...input, ...used.input, box: input.box || { x: 0, y: 0, w: VIEW.width, h: 40 } });
        if (s) { used.send = { frame: s.frame, sel: s.sel }; const { el: b } = await element(page, used.send, 'send button'); await b.click().catch(() => b.evaluate(e => e.click())); }
      }
    }
    // Wait for the reply to appear and then stop changing.
    let last = '', changedAt = 0, ttft = 0;
    while (Date.now() - t0 < maxMs) {
      await sleep(700);
      const now = newText(before, await pageText(page), msg);
      if (now !== last) { if (!ttft && now) ttft = Date.now() - t0; last = now; changedAt = Date.now(); }
      else if (last && Date.now() - changedAt >= quietMs) break;
    }
    replies.push({ text: last, ms: (changedAt || Date.now()) - t0, ttft, timedOut: !last || Date.now() - t0 >= maxMs });
    if (!last) break; // no reply: don't keep typing into a page that isn't answering
  }
  return { replies, recipe: used };
}
