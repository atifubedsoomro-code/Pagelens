import { send, guard, readBody } from '../lib/common.js';
import { peek } from '../lib/peek.js';

// Reads another website's page and returns its basic SEO facts (used for the rivals table).
export default async function handler(req, res) {
  if (!guard(req, res, { limit: 40, max: 'POST' })) return;
  try {
    const b = await readBody(req);
    send(res, 200, await peek(b.url));
  } catch (e) {
    send(res, 422, { error: e && e.name === 'AbortError' ? 'That site took too long to answer.' : (e.message || 'Could not read that page.') });
  }
}
