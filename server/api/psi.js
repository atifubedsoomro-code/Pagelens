import { send, guard, readBody, parseUrl, looksPublic } from '../lib/common.js';
import { simplifyPsi, friendlyPsiError } from '../lib/psi-core.js';

const cache = new Map(); // url|strategy -> { at, data }  (best effort, resets when the server sleeps)

export default async function handler(req, res) {
  if (!guard(req, res, { limit: 30 })) return;
  try {
    const q = req.method === 'POST' ? await readBody(req) : Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    const u = parseUrl(q.url);
    if (!u || !looksPublic(u)) return send(res, 400, { error: 'Google can only test public websites (not localhost or private addresses).' });
    const strategy = q.strategy === 'desktop' ? 'desktop' : 'mobile';
    const key = u.href + '|' + strategy;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return send(res, 200, { ...hit.data, cached: true });

    const api = new URL('https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
    api.searchParams.set('url', u.href);
    api.searchParams.set('strategy', strategy);
    api.searchParams.set('locale', 'en');
    ['performance', 'accessibility', 'best-practices', 'seo'].forEach((c) => api.searchParams.append('category', c));
    if (process.env.PSI_API_KEY) api.searchParams.set('key', process.env.PSI_API_KEY);

    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 100000);
    let r, body;
    try { r = await fetch(api, { signal: ctl.signal }); body = await r.json().catch(() => ({})); } finally { clearTimeout(timer); }
    if (!r.ok) return send(res, r.status === 429 ? 429 : 502, { error: friendlyPsiError(r.status, body) });
    const data = simplifyPsi(body, strategy);
    cache.set(key, { at: Date.now(), data });
    if (cache.size > 200) cache.clear();
    send(res, 200, data);
  } catch (e) {
    send(res, 502, { error: e && e.name === 'AbortError' ? 'Google took too long to test this page. Please try again.' : 'Could not reach Google. Please try again.' });
  }
}
