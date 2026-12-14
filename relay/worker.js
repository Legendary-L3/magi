// MAGI relay for GitHub Models — a Cloudflare Worker.
//
// GitHub Models refuses requests that come straight from a browser app (no CORS headers),
// so MAGI sends them here and this Worker passes them on to GitHub, adding the missing headers.
// It stores nothing and logs nothing. Your GitHub token passes through on each request and is
// never saved. Only MAGI (the address below) may use it, and only GitHub's chat and model-list
// endpoints can be reached through it.

// The web address MAGI runs on. Change this if you host MAGI somewhere else.
const ALLOWED_ORIGINS = ['https://legendary-l3.github.io'];

const UPSTREAM = 'https://models.github.ai';
const ALLOWED_PATHS = /^\/(inference\/chat\/completions|catalog\/models)$/;

export default {
  async fetch(request) {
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
      return new Response('MAGI relay is running. Paste this address into MAGI → Settings → GitHub Models.', {
        headers: { 'Content-Type': 'text/plain; charset=utf-8', ...cors },
      });
    }
    if (!allowed) return json(403, 'This relay only works for the MAGI app.', cors);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!ALLOWED_PATHS.test(url.pathname)) return json(404, 'Unknown path.', cors);
    if (!['GET', 'POST'].includes(request.method)) return json(405, 'Method not allowed.', cors);
    const auth = request.headers.get('Authorization');
    if (!auth) return json(401, 'Missing GitHub token.', cors);

    const upstream = await fetch(UPSTREAM + url.pathname + url.search, {
      method: request.method,
      headers: {
        'Authorization': auth,
        'Content-Type': 'application/json',
        'Accept': request.headers.get('Accept') || 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: request.method === 'POST' ? request.body : undefined,
    });

    // Stream GitHub's answer straight back, with the browser headers added.
    const headers = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};

function json(status, message, cors) {
  return new Response(JSON.stringify({ error: { message } }), {
    status, headers: { 'Content-Type': 'application/json', ...cors },
  });
}
