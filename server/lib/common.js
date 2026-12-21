import dns from 'node:dns/promises';
import net from 'node:net';

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

// Only the extension (or a tool without an Origin header) may call these routes.
// Set EXTENSION_ID in Vercel to lock it to your published extension.
export function guard(req, res, { limit = 30, max = 'GET,POST' } = {}) {
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.setHeader('Allow', max); res.end(); return false; }
  if (!max.split(',').includes(req.method)) { send(res, 405, { error: 'Use ' + max + '.' }); return false; }
  const origin = req.headers.origin;
  if (origin) {
    const want = process.env.EXTENSION_ID ? 'chrome-extension://' + process.env.EXTENSION_ID : null;
    const ok = want ? origin === want : origin.startsWith('chrome-extension://');
    if (!ok) { send(res, 403, { error: 'This server is only for the PageLens extension.' }); return false; }
  }
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (!rateOk(ip, req.url.split('?')[0], limit)) { send(res, 429, { error: 'Too many requests. Please wait a few minutes and try again.' }); return false; }
  return true;
}

const hits = new Map();
function rateOk(ip, route, limit) {
  const now = Date.now(), win = 10 * 60 * 1000, key = ip + '|' + route;
  const list = (hits.get(key) || []).filter((t) => now - t < win);
  if (list.length >= limit) { hits.set(key, list); return false; }
  list.push(now); hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return true;
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 20000) throw new Error('Request too big.'); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { return {}; }
}

export function parseUrl(input) {
  let u;
  try { u = new URL(String(input || '').trim()); } catch (e) { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  u.hash = '';
  return u;
}

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l.startsWith('::ffff:')) return privateIp(l.slice(7));
    return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe8') || l.startsWith('fe9') || l.startsWith('fea') || l.startsWith('feb');
  }
  return true;
}

// Google can only test public websites. This is a quick text check (no DNS).
export function looksPublic(u) {
  const h = u.hostname.toLowerCase();
  if (!h.includes('.') && !net.isIP(h)) return false;
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return false;
  if (net.isIP(h) && privateIp(h)) return false;
  return true;
}

// Strict check before WE fetch a page: resolves DNS and refuses private addresses (SSRF protection).
export async function assertPublic(u) {
  if (process.env.ALLOW_PRIVATE === '1') return; // tests only
  if (!looksPublic(u)) throw new Error('That address is not a public website.');
  if (u.port && !['80', '443'].includes(u.port)) throw new Error('Only normal web ports are allowed.');
  if (net.isIP(u.hostname)) return;
  const addrs = await dns.lookup(u.hostname, { all: true });
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error('That address is not a public website.');
}

export const host = (u) => u.hostname.replace(/^www\./, '');
