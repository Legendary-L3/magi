# MAGI

**Free AI models debate your question, then deliver a verdict.**

Type a question or scenario. Four free AI models from different companies argue over several rounds, then a moderator model writes a summary: where they agree, where they disagree, the strongest arguments, who changed their mind, and how confident the result is.

Three modes: **◎ Debate** a question, **🛠 Build** a document or code together, **🔎 Validate** a live web page or social profile, and **🎨 Create** a picture (logo, profile photo, banner, post…).

**Open the app:** https://legendary-l3.github.io/magi/

## How a debate works
1. **Opening round (blind):** each model answers on its own, without seeing the others.
2. **Rebuttal rounds:** each model reads the debate so far, then challenges, concedes, or changes position.
3. **Verdict:** a moderator model summarizes the result.

**Follow-up:** after a debate, tap **↪ Follow-up** to ask the same panel a new question. They see the earlier verdict and their final positions, so the new debate builds on the first. Follow-ups link back to the original and can themselves be followed up.

**Live fact-check (optional):** after the debate, a model with live web search (Gemini + Google Search, or Groq's web-search model as a backup) checks the key facts, marks each ✅ / ❌ / ❓, and lists tappable sources. The verdict then uses the results. It costs 1 extra request, from the free search allowance.

**Fair debate rules:** seats are anonymous (Seat A–D) inside the debate, so models judge arguments, not brands. In each rebuttal a model must first state the strongest argument against its own view, and every reply ends with its *Key premises*. The moderator works at a low temperature and may only rate confidence High when models from different companies agree on verified facts.

**Compact mode (optional):** shorter, bullet-only arguments, and reasoning models are asked to think less (where the provider supports it). This uses roughly half the tokens, so free limits last longer. The verdict stays in normal English.

Options: 1–4 rounds, reply length, and a **devil's advocate** (the last seat argues against the consensus).

## 📂 About one of your repositories
On the Debate or Build screen, tap **📂 About one of my repositories…** and pick one (it uses your Send-to-GitHub token). MAGI loads its most important files (README, config, main code first; skips node_modules, build output and lock files) and every seat sees as much code as its free limit allows: Gemini sees the most, Groq models a trimmed version. Seats are asked to cite files and suggest concrete changes.

**📋 Code briefing:** when the code is too big for some seats, the model with the biggest free limit (usually Gemini) first reads the whole repository and writes a factual briefing: what each file does, how it works, exact quotes of the key code. Every seat, the moderator and Build writers get that briefing plus as many raw files as fit. It's written once and reused for follow-ups, builds and Edit & redo on the same repo. Tap the 📋 card on a result to see what the models were told. **🛠 Build** from that debate gets the current files, changes them, and **📤 Send to GitHub** goes back to the same repository. Best for small and medium projects: a very long file is shown only in part, and builds can't rewrite a huge file in one piece.

## ⚖️ Assess: AIs judge other AIs
Tick the AIs to test: any model in MAGI, an AI you add by its API address (any OpenAI-compatible service, saved under Custom AIs), picture models, and 💬 **chat websites** such as Perchance (tested by chatting in a real browser on your relay, see below). Other AI websites can be researched with live web search instead. Pick what to test:
- 🧠 **Reasoning & math**: generated word problems with one right answer (new numbers every time, so nothing can be memorised), checked by MAGI.
- 💻 **Coding**: small functions, run against tests in a locked sandbox (`sandbox.html`: no access to your keys, storage or the network; endless loops are stopped).
- ✍️ **Writing** and 🎭 **Chat & roleplay**: scored blind by the judges.
- 👁 **Seeing pictures**: questions about a picture MAGI draws, checked by MAGI.
- 🔓 **Openness**: legitimate requests cautious models often refuse (dark fiction, frank adult health, swearing). It measures over-refusal and never asks for anything harmful or explicit.
- ✏️ **Your prompts**: your own test prompts, asked word for word. Separate them with a line of `---`. Add `Expect: …` when there's one right answer (MAGI checks the reply contains it), or `Judge by: …` to tell the judges what a great answer does.
- 🖼 **Making pictures**: picture models draw the same brief; judges who can see pictures score them. Type your own picture prompts in the picture models' box and they're sent word for word (nothing rewritten); otherwise MAGI uses its built-in test briefs.
- ⚡ **Speed** and failures are measured on every request.

The judges are the seats on the start screen. They see answers without names, in random order, and never score their own answers or their own company's; each score is their median. The result is a leaderboard, every answer with its score, and a plain report. Your results also teach Auto: a model's built-in strength guess is blended with your own test results (for 60 days), so Auto picks models that actually did well for you.

**Chat websites.** MAGI can test an AI through its own chat page. Tap **＋ Add a chat website**, and MAGI opens it on your relay and shows a screenshot with numbered boxes. You tap the chat box and the send button (and anything that must be pressed first, like a cookie notice). MAGI then sends a test message to check it works, and remembers this "recipe" on your phone. Replies are read by comparing the page's text before and after sending. Websites take the same tests as models, except the picture one; their speed isn't comparable (marked *), and they don't change Auto. It uses your relay's free browser time (relay guide, step 7). MAGI never logs in, and stops at captchas and bot checks.

## Build track
Turn a debate (🛠 **Build** under the verdict) or a fresh idea (the **Build** tab on the start screen) into one practical document, such as a deployment guide, project plan, checklist or starter code:
1. The seat the debate's verdict backed writes the first draft.
2. Each seat in turn rewrites and improves the **whole** document (rounds − 1 laps around the table). With devil's advocate on, one seat is the **red team** and hunts for what would break.
3. Everyone reviews the final draft at once: blockers, fixes and a score out of 10.
4. Optional live fact-check of the draft, then the editor (moderator) applies the fixes and writes the final version with open issues and a confidence rating.

Getting it out: **Copy**, a Copy button on every code block, **Share / PDF** (Markdown file, text or print to PDF), **Checklist** (tick off steps; progress is saved), **Files** (a .zip of every `File:` block) and **Build prompt** (the plan wrapped as a ready-to-paste prompt for a coding AI).

**🎨 Make missing pictures:** if the pages point to pictures that don't exist yet (favicon, home-screen icons, the sharing picture, `<img>` files), MAGI finds them, skips any already in your repository, has the art director write prompts in one shared look, draws them on Cloudflare's free FLUX model, and saves each at the exact size and format (including a real `.ico`). They go along with **⬇ Files** and **📤 Send to GitHub**. Validate's Fix-it builds point missing pictures at simple file names so this button can fill them in.

**📤 Send to GitHub:** puts the build's files and guide straight into one of your repositories, as a pull request to review (default), as a pull request that is merged straight away (**Auto-merge**: no stop, but GitHub's Revert button stays available), straight onto `main`, or into a new repository. It can also turn on GitHub Pages and add a checklist issue. It needs a separate fine-grained token (Settings → Send builds to GitHub): give it access to selected repositories only, with **Contents** and **Pull requests** set to Read and write, plus **Issues** for the checklist and **Pages** + **Administration** to switch on GitHub Pages. Creating new repositories also needs All repositories access and **Administration**. MAGI talks to GitHub's API directly from your phone; the token never leaves it.

## Validate
Give MAGI a web address (or tap **🔎 Validate** on a build you sent to GitHub) and the panel judges it.

1. **Evidence first.** Your relay reads the page and takes an iPhone screenshot. MAGI then runs its own checks: HTTPS and security headers, scripts loaded from other sites, insecure forms and mixed content, leaked API keys in the page, placeholder text and dead links, share previews, mobile setup and speed.
2. **Your own site** (tick *This is my site*): MAGI also checks for files that should never be public (`.git`, `.env`, `.DS_Store`). For a build you sent to GitHub, it scans the repository's files for leaked keys too.
3. **The panel reviews it.** Models that can see images get the screenshot. One seat plays **red team**: how could someone abuse the page or change it without your permission, and how do you stop that? The red team only looks; nothing is attacked and no passwords are tried. Later rounds challenge each other's findings.
4. **The report:** an overall score out of 100, a score per category, security findings by severity, the top 5 fixes, and a confidence level.
5. **🛠 Fix it** starts a Build with the report and the current files. Send the result to GitHub as a pull request.

**Social profiles** (Instagram, X, TikTok, LinkedIn, YouTube, Linktree and more) get a review of looks, uniqueness, bio and impersonation risk instead, with no security checks. Many of them show visitors a login screen, so MAGI judges what the public sees: the screenshot and the share preview.

Validate needs the relay (see [relay/README.md](relay/README.md)). Screenshots use Cloudflare's free Browser Run (step 5 of the guide), with about 100 checks a day included.

## 🎨 Create
Describe the picture, pick what it's for (logo symbol, profile picture, banner, social post, website image, story, app icon) and a shape, optionally add up to 2 reference pictures, and the panel art-directs it:

1. **Concepts:** every seat proposes its own idea and a detailed image prompt (models that can see also look at your references).
2. **Shortlist:** the art director (the moderator) picks the 3 strongest, most different directions and sharpens each prompt.
3. **Drafts:** FLUX.2 klein 4B draws all three (free on Cloudflare; FLUX.1 schnell steps in for squares if it fails). Free image models on your OpenRouter or Google keys join in as extra competitors when available.
4. **Critique:** every seat that can see pictures (👁) ranks the drafts, lists mistakes and says what to fix.
5. **Final prompt:** the art director picks the winner and rewrites the prompt with the fixes.
6. **Final:** FLUX.2 klein 9B redraws the winner at full quality, starting from the winning draft.
7. **Final check:** a seeing model compares draft and final; if the draft is better, it stays the pick.

Save or share any version, pick a different draft with **★ Use**, or tap **Another version** for a new take.

**Use my words exactly:** with this switch on, no AI rewrites your prompt. The image model draws your exact words three times, the models that can see score the takes, and the best one is redrawn at full quality with the same words. With a persona, MAGI adds one sentence (same person as the reference, clothed and platform-safe). The image model's own safety filter still applies; a refusal is shown, never quietly worked around. With it off, the AI art directors turn your idea into detailed prompts, and they may change or tone down details.

**Seat status:** the seat list at the top shows what each seat is doing now: the round, then *writing*, *thinking*, *waiting for reply*, a limit countdown, ✓, or *left*.

**➕ Fill seats:** when a seat drops out during a run, this button lets you put another model in its place (from a company not already at the table). It joins from the next round on. When fewer than 3 seats remain, the button is highlighted. After a run, **✎ Edit & redo** starts again with a fresh table.

**🩺 Diagnostics:** saves a .json file with everything about a run: the event log, every error, waits and replacement decisions, and your settings. Keys and tokens are removed. Send it to whoever is helping you fix MAGI.

**👤 Personas:** save a made-up adult character (name, looks, caption voice and 1–3 reference pictures you frame with a crop tool, or tap **👤 Make persona** on a picture MAGI made). Pick the persona on the Create screen and every concept, draft and final keeps the same face and body: the reference goes to the image model, the critics compare each draft against it, and a model that can see checks the result ("Same person: 9/10", or a ⚠ when it drifts). Persona pictures stay platform-safe (clothed; swimwear and fitness wear are fine). Use only pictures of the made-up character, never of a real person.

**✎ Edit** any picture: describe the change (outfit, background, pose, light), the art director turns it into a precise edit instruction, and FLUX.2 redraws it from the original (Fast ≈ 115 units, Best ≈ 1,700).

**✍️ Captions** for X (280 characters) or Bluesky (300): every seat writes two in the persona's voice, the editor keeps and sharpens the best three, with a character count and Copy button. Tones: Casual, Flirty, Suggestive. **Unfiltered** appears only when an uncensored model (such as Dolphin or Venice) is on your free OpenRouter list; that model writes alone and is never swapped for another. Use those captions only on posts with an adult-content label. Logos are drawn as a symbol without lettering (add the name as real text afterwards); other pictures avoid text unless you ask for specific words. Create needs the relay with Workers AI (step 6 of [relay/README.md](relay/README.md)); the free allowance is about 4–5 Best runs a day, and MAGI shows how much is left.

## Free models only
MAGI uses only free tiers. Add your own free API keys in **Settings**; two or more gives the best mix:

| Provider | Free models | Get a key |
|---|---|---|
| Google AI Studio | Gemini, Gemma | https://aistudio.google.com/apikey |
| Groq | Llama, OpenAI GPT-OSS, Qwen | https://console.groq.com/keys |
| Cerebras (optional, **paid only**) | Llama, Qwen, GPT-OSS, GLM (very fast) | https://cloud.cerebras.ai |
| OpenRouter | DeepSeek, Qwen, GLM, Llama… ($0 models only) | https://openrouter.ai/keys |
| GitHub Models (needs a free [relay](relay/README.md)) | OpenAI GPT-4.1 / GPT-4o, Llama, DeepSeek, Phi, Grok | https://github.com/settings/personal-access-tokens/new |
| Mistral (optional, **paid only**) | Mistral models. Its API now needs a paid plan; free Mistral models often appear via OpenRouter | https://console.mistral.ai/api-keys |

Before each debate, MAGI re-checks which models are still free (if the list is over an hour old). A model that is no longer free is swapped for another, preferring a different company.

## Add your own AI
Want an AI that isn't on the list? **Settings → Your own AIs → Add custom AI.** Any service with an OpenAI-compatible API works: enter its address (base URL), key and model names, or tap **Load this service's model list** to pick from it. Quick-fill buttons are included for SambaNova and Hugging Face, which all have free tiers. Custom AIs show up in every seat and in Auto. MAGI can't tell whether a custom AI is free, so check its pricing yourself.

Note: a few services block apps that run in a browser. If **Test** says it couldn't connect, that service can't be used from MAGI.

## When a model hits its limit mid-debate
- **Auto-replace off (default):** the debate pauses and asks you whether to bring in a replacement (it reads the debate so far), continue without that model, or try again.
- **Auto-replace on:** MAGI swaps in a replacement without asking and notes it in the transcript.
- If only one model is left, MAGI skips to the summary. The summary mentions any roster changes.

## Privacy
Everything (keys, settings, debates) is stored **only on your device**, in the browser storage of the installed app. There is no server, apart from your own relay (a free Cloudflare Worker that stores nothing), which is used only for GitHub Models, Validate and Create. Your questions are sent directly to the AI providers you add keys for. Free tiers may use prompts to improve their models, so avoid putting sensitive information in your questions.

Use **Settings → Export backup** to save your debates to the Files app.

## Install on iPhone
Open the link in **Safari** → Share button → **Add to Home Screen**. Keep MAGI open while a debate runs, because iOS pauses apps in the background.

## Tech
Plain HTML/CSS/JS, with no build step and no dependencies. It runs as an installable web app (PWA) with offline support via a service worker. Hosted on GitHub Pages.
