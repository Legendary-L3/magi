# MAGI relay (free, about 5 minutes)

A tiny Cloudflare Worker that does the jobs MAGI can't do from inside a browser:

- **GitHub Models:** GitHub won't answer requests that come straight from a web app, so the relay passes them on.
- **Validate:** browsers don't let one website read another, so the relay reads the page you want checked (and its security settings) and takes an iPhone screenshot of it.
- **🎨 Create:** draws pictures with Cloudflare's free FLUX image models (step 6).
- **⚖️ Assess:** chats with an AI through its own web page in a real browser, so websites like Perchance can be tested (step 7).

It runs on Cloudflare's free plan, stores nothing, and only MAGI can use it.

> **Already have a relay?** If it's connected to GitHub (see "Easier on a phone" below), it updates itself: just check **Deployments** shows a new version, then do step 7. If you pasted the code by hand, connect it to GitHub now: since version 4 the relay uses a browser library that the paste editor can't load. Your address stays the same.

You can do all of this on your iPhone, in Safari or Firefox.

## 1. Create the Worker
1. Go to **https://dash.cloudflare.com/sign-up** and make a free account. No card is needed.
2. In the dashboard, open **Workers & Pages** (under *Compute* in the menu), then tap **Create** → **Start with Hello World!**
3. Name it `magi-relay` and tap **Deploy**.

## 2. Paste the relay code
1. Tap **Edit code**.
2. Delete everything in the editor.
3. Open **[worker.js](https://raw.githubusercontent.com/Legendary-L3/magi/main/relay/worker.js)**, select all, copy, and paste it into the editor.
4. Tap **Deploy**.
5. Copy your Worker's address. It looks like `https://magi-relay.YOUR-NAME.workers.dev`.
   Opening it should show: *MAGI relay is running.*

## 3. Get a GitHub token (only for GitHub Models)
1. Go to **https://github.com/settings/personal-access-tokens/new**.
2. Give it any name, and pick an expiry date.
3. Under **Permissions** → **Account permissions**, set **Models** to **Read-only**.
4. Tap **Generate token** and copy it.

## 4. Connect MAGI
In MAGI → **Settings** → **GitHub Models**:
- paste the **token** into the first box
- paste the **relay address** into the second box

The status should turn to **✓ … free models**. Tap **Test** to try a real model.

## 5. Screenshots for Validate (optional, free)
Validate works without this, but then the panel judges the look from the page code only. With it, models that can see images get an iPhone screenshot.

1. **Create a Cloudflare API token:** in the dashboard tap your profile icon → **Profile** → **API Tokens** → **Create Token** → **Create Custom Token** (Get started).
   - Name: `magi-screenshots`
   - Permissions: **Account** · **Browser Run** · **Edit** (on older dashboards it may say *Browser Rendering*)
   - Tap **Continue to summary** → **Create Token**, and copy the token.
2. **Find your Account ID:** go to **Workers & Pages**; the **Account ID** is shown on the right side of that page (or in the address bar: `dash.cloudflare.com/`**this-long-code**`/…`).
3. **Give both to the Worker:** open your `magi-relay` Worker → **Settings** → **Variables and Secrets** → **Add**:
   - Type **Text**, name `CF_ACCOUNT_ID`, value: your Account ID
   - Type **Secret**, name `CF_API_TOKEN`, value: the token
   - Tap **Deploy**.
4. In MAGI → **Settings** → **Validate**, tap **Check relay**. It should say **✓ Page checks ✓ Screenshots**.

The free plan includes 10 minutes of browser time a day. One screenshot takes a few seconds, so that's roughly 100 checks a day. When it runs out, Validate still runs, without the screenshot, until midnight UTC.

## Easier on a phone: let Cloudflare take the code from GitHub
Pasting into Cloudflare's code editor is hard on an iPhone. Instead, connect the Worker to this repository once: Cloudflare then deploys the relay code itself, switches on the image models (step 6), and updates the relay whenever it changes here.

1. Open your `magi-relay` Worker → **Settings** → **Builds** → **Connect**.
2. Pick **GitHub**, sign in, and allow Cloudflare to access your `magi` repository.
3. Repository: `magi`, branch: `main`. Leave the root directory empty (or set it to `relay`; both work). Leave the build command empty and the deploy command as `npx wrangler deploy`.
4. Optional: under **Build watch paths**, set Include to `relay/*` and `wrangler.toml` so only relay changes trigger a deploy.
5. Save. Cloudflare deploys within a minute or two (see **Deployments**). Your address and your `CF_ACCOUNT_ID` / `CF_API_TOKEN` settings stay as they are.

Your Worker must be called exactly `magi-relay` (the name in `relay/wrangler.toml`), or the build fails with a name error.

## 6. Pictures for 🎨 Create (optional, free)
Create uses Cloudflare's own image models (FLUX.2 klein and FLUX.1 schnell). You connect them to the Worker once; there is no key to copy.

If you connected the Worker to GitHub (above), this step is already done: skip to 5.

1. Open your `magi-relay` Worker → **Settings** → **Bindings** → **Add binding** (on some screens: **Add** → **Binding**).
2. Pick **Workers AI** → **Add binding**.
3. Set **Variable name** to exactly `AI` (capital letters) and tap **Add binding** / **Deploy**.
4. Make sure the Worker has the new code from step 2 (it says "Images: ready" when you open the Worker's address in Safari).
5. In MAGI → **Settings** → **Validate**, tap **Check relay**. It should now also say **✓ Pictures**.

The free plan includes 10,000 "neurons" a day (resets at midnight UTC). One Create run in Best quality uses about 2,000 (three drafts at about 100 each, plus one full-quality final at about 1,700), so about 4–5 runs a day; Fast quality (drafts only) uses about 300–400. MAGI counts what you've used today and warns you before a run would go over. If it does run out, Cloudflare simply refuses more pictures until midnight UTC. Nothing is charged on the free plan.

## 7. Website chat for ⚖️ Assess (optional, free)
Lets MAGI test an AI through its chat page (for example `perchance.org/ai-chat`): it opens the page in a real browser on your relay, types each test question, and reads the reply.

If you connected the Worker to GitHub (above), this is already set up: `wrangler.toml` adds the browser (`BROWSER`) and the Node.js compatibility it needs, and Cloudflare installs the browser library during the build. Check it:

1. Open your Worker's address in Safari. It should say **Website chat: ready** and **version 4**.
2. In MAGI → **Settings** → **Validate**, tap **Check relay**. It should now also say **✓ Website chat**.

If the build fails, open **Deployments** → the failed build → **View build** and send the log to whoever set this up.

**Teaching MAGI a site.** In ⚖️ Assess, tap **＋ Add a chat website** and type the chat page's address. MAGI shows a screenshot with numbered boxes over everything you can type into (blue) or press (orange):
- **✏️ Chat box:** tap the box you'd type a message into.
- **➤ Send button:** tap the button that sends it, or choose **I press Enter**.
- **👆 Press first:** if something is in the way (a cookie notice, a "Start chatting" button), tap it first. MAGI presses it and takes a new screenshot.
- **🧪 Test it:** MAGI sends "Reply with just the word PINEAPPLE." and shows what came back. Save when it works.

If you skip the taps, MAGI guesses (the biggest chat box, and Enter or the nearest send button). The test tells you whether the guess worked. MAGI reads replies by comparing the page's text before and after sending, so it never needs to know where replies appear. Sites change: if a site stops answering, tap **Teach** next to it and do it again.

**Limits.** The same 10 free browser minutes a day as screenshots. Each question takes about 20–40 seconds, so a quick assessment of one website uses about 3–5 minutes. Websites are tested one at a time, and their speed isn't comparable with API models (marked with *). They skip the 👁 picture test.

**Be fair to the sites.** Only use sites whose rules allow it. MAGI types like a person, one message at a time. It never logs in, and it stops at captchas and bot checks: it doesn't try to get past them.

## What Validate checks (and what it doesn't)
- It reads the page like a visitor would: headers, links, scripts, forms, text, and the screenshot.
- When you tick **This is my site**, it also checks a few addresses that should never be public (`/.git/`, `/.env`, `/.DS_Store`) plus `robots.txt`, `sitemap.xml` and `security.txt`.
- It never logs in, never tries passwords, never sends attack data and never floods a site. Only public web addresses are allowed (no internal or IP addresses).

## Notes
- **Free limits:** Cloudflare's free plan allows 100,000 requests a day, far more than MAGI uses. GitHub's own free limits are smaller: roughly 50–150 requests a day per model, and stricter for the biggest models. MAGI rests a model for the day when it hits its limit.
- **Privacy:** your token goes from your phone, through your own Worker, to GitHub. Nothing is saved along the way.
- **If you host MAGI at a different address,** change `ALLOWED_ORIGINS` at the top of `worker.js`.
