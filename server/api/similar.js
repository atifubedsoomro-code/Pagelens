import { send, guard, readBody, parseUrl, looksPublic, host } from '../lib/common.js';
import { exaSearch } from '../lib/exa.js';

// "Websites like this one": describes the page in words and searches for sites like it.
export default async function handler(req, res) {
  if (!guard(req, res, { limit: 20, max: 'POST' })) return;
  try {
    const b = await readBody(req);
    const u = parseUrl(b.url);
    if (!u || !looksPublic(u)) return send(res, 400, { error: 'Please open a public website first.' });
    const about = [b.title, b.description, (b.h1 || '')].map((s) => String(s || '').trim()).filter(Boolean).join('. ').slice(0, 400);
    if (about.length < 10) return send(res, 400, { error: 'This page has too little text to find similar sites.' });
    const results = await exaSearch({ query: 'Websites similar to this one: ' + about, exclude: [host(u)], num: 10, skipSocial: true });
    send(res, 200, { query: about, results });
  } catch (e) {
    send(res, e.code === 'NO_KEY' ? 503 : 502, { error: e.message || 'Could not find similar sites.' });
  }
}
