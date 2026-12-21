import { parseUrl, assertPublic } from './common.js';

const UA = 'Mozilla/5.0 (compatible; PageLensBot/1.0; +https://pagelens-sigma.vercel.app)';
const MAX_BYTES = 1500000;

async function fetchPage(startUrl) {
  let u = startUrl;
  const t0 = Date.now();
  for (let hop = 0; hop < 4; hop++) {
    await assertPublic(u);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 9000);
    let r;
    try {
      r = await fetch(u.href, { redirect: 'manual', signal: ctl.signal, headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en' } });
    } finally { clearTimeout(timer); }
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) {
      const next = parseUrl(new URL(r.headers.get('location'), u).href);
      if (!next) throw new Error('Bad redirect.');
      u = next; continue;
    }
    const chunks = [];
    let size = 0;
    const reader = r.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length; chunks.push(value);
      if (size > MAX_BYTES) { try { await reader.cancel(); } catch (e) {} break; }
    }
    return { status: r.status, finalUrl: u.href, html: Buffer.concat(chunks).toString('utf8'), bytes: size, ms: Date.now() - t0, headers: r.headers };
  }
  throw new Error('Too many redirects.');
}

const attr = (tag, name) => { const m = tag.match(new RegExp('\\b' + name + '\\s*=\\s*("([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i')); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : ''; };
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');

// Returns the same "seo" shape the extension's scanner makes, so the same scoring code can be used.
export function parseSeo(html, pageUrl) {
  const tags = (name) => html.match(new RegExp('<' + name + '\\b[^>]*>', 'gi')) || [];
  const metas = tags('meta');
  const metaBy = (key, val) => { const t = metas.find((m) => attr(m, key).toLowerCase() === val); return t ? decode(attr(t, 'content').trim()) : ''; };
  const titleM = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const h1s = (html.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/gi) || []).map((h) => decode(h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 80));
  const htmlTag = (html.match(/<html\b[^>]*>/i) || [''])[0];
  const links = tags('link');
  const canon = links.find((l) => /canonical/i.test(attr(l, 'rel')));
  const imgs = tags('img');
  let host = '';
  try { host = new URL(pageUrl).hostname; } catch (e) {}
  let internal = 0, external = 0;
  tags('a').forEach((a) => {
    const h = attr(a, 'href');
    if (!h || h.startsWith('#') || /^(mailto|tel|javascript):/i.test(h)) return;
    try { (new URL(h, pageUrl).hostname === host ? internal++ : external++); } catch (e) {}
  });
  const schemaTypes = [];
  (html.match(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) || []).forEach((s) => {
    try {
      const walk = (o) => { if (Array.isArray(o)) return o.forEach(walk); if (o && typeof o === 'object') { if (o['@type']) schemaTypes.push([].concat(o['@type']).join('/')); if (o['@graph']) walk(o['@graph']); } };
      walk(JSON.parse(s.replace(/^[\s\S]*?>/, '').replace(/<\/script>$/i, '')));
    } catch (e) {}
  });
  const body = html.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  const text = decode(body).replace(/\s+/g, ' ').trim();
  return {
    title: titleM ? decode(titleM[1].replace(/\s+/g, ' ').trim()) : '',
    description: metaBy('name', 'description'),
    h1: h1s,
    h2Count: (html.match(/<h2\b/gi) || []).length,
    lang: attr(htmlTag, 'lang'),
    viewport: metaBy('name', 'viewport'),
    canonical: canon ? attr(canon, 'href') : '',
    robotsMeta: [metaBy('name', 'robots'), metaBy('name', 'googlebot')].filter(Boolean).join(', '),
    og: { title: metaBy('property', 'og:title'), description: metaBy('property', 'og:description'), image: metaBy('property', 'og:image') },
    twitterCard: metaBy('name', 'twitter:card'),
    schemaTypes: schemaTypes.slice(0, 8),
    hasMicrodata: /\bitemscope\b/i.test(html),
    words: text ? text.split(' ').length : 0,
    images: imgs.length,
    imagesNoAlt: imgs.filter((i) => !/\balt\s*=/i.test(i)).length,
    linksInternal: internal, linksExternal: external,
  };
}

export async function peek(urlString) {
  const u = parseUrl(urlString);
  if (!u) throw new Error('That is not a web address.');
  const page = await fetchPage(u);
  const ct = page.headers.get('content-type') || '';
  if (!/html|xml/i.test(ct) && !/<html|<!doctype/i.test(page.html.slice(0, 500))) throw new Error('That address is not a normal web page.');
  return {
    url: page.finalUrl, status: page.status, fetchMs: page.ms, htmlBytes: page.bytes,
    xRobots: page.headers.get('x-robots-tag') || '', https: page.finalUrl.startsWith('https:'),
    seo: parseSeo(page.html, page.finalUrl),
  };
}
