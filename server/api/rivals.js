import { send, guard, readBody, parseUrl, looksPublic, host } from '../lib/common.js';
import { exaSearch } from '../lib/exa.js';

// "Who competes for the same topic": searches the topic words, skips social sites and your own site.
export default async function handler(req, res) {
  if (!guard(req, res, { limit: 20, max: 'POST' })) return;
  try {
    const b = await readBody(req);
    const u = parseUrl(b.url);
    if (!u || !looksPublic(u)) return send(res, 400, { error: 'Please open a public website first.' });
    const topic = String(b.topic || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (topic.length < 3) return send(res, 400, { error: 'Please type what your page is about.' });
    const results = await exaSearch({ query: topic, exclude: [host(u)], num: 8, skipSocial: true });
    send(res, 200, { topic, results });
  } catch (e) {
    send(res, e.code === 'NO_KEY' ? 503 : 502, { error: e.message || 'Could not find rivals.' });
  }
}
