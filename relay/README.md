# MAGI relay for GitHub Models (free, about 5 minutes)

GitHub Models won't answer requests that come straight from a web app like MAGI. This tiny relay runs on Cloudflare's free plan and passes MAGI's requests on to GitHub. It stores nothing, and only MAGI can use it.

You can do all of this on your iPhone in Safari.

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

## 3. Get a GitHub token
1. Go to **https://github.com/settings/personal-access-tokens/new**.
2. Give it any name, and pick an expiry date.
3. Under **Permissions** → **Account permissions**, set **Models** to **Read-only**.
4. Tap **Generate token** and copy it.

## 4. Connect MAGI
In MAGI → **Settings** → **GitHub Models**:
- paste the **token** into the first box
- paste the **relay address** into the second box

The status should turn to **✓ … free models**. Tap **Test** to try a real model.

## Notes
- **Free limits:** Cloudflare's free plan allows 100,000 requests a day, far more than MAGI uses. GitHub's own free limits are smaller: roughly 50–150 requests a day per model, and stricter for the biggest models. MAGI rests a model for the day when it hits its limit.
- **Privacy:** your token goes from your phone, through your own Worker, to GitHub. Nothing is saved along the way.
- **If you host MAGI at a different address,** change `ALLOWED_ORIGINS` at the top of `worker.js`.
