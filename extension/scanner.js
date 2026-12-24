// Functions in this file run INSIDE the web page being checked (via chrome.scripting).
// Each one must be fully self-contained: no outside variables, no imports.

async function pageScan() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const safe = async (fn, fallback = null) => { try { return await fn(); } catch (e) { return fallback; } };
  const origin = location.origin;
  const clean = (u) => String(u || '').split('#')[0].replace(/\/+$/, '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '');
  const abs = (u) => { try { return u ? new URL(u, location.href).href : ''; } catch (e) { return u || ''; } };

  // ---------- Speed ----------
  const perf = {};
  const nav = performance.getEntriesByType('navigation')[0];
  if (nav) {
    perf.ttfb = nav.responseStart || null;
    perf.domReady = nav.domContentLoadedEventEnd || null;
    perf.load = nav.loadEventEnd || null;
    perf.navType = nav.type;
  }
  const fcp = performance.getEntriesByName('first-contentful-paint')[0];
  perf.fcp = fcp ? fcp.startTime : null;

  const observe = (type) => new Promise((resolve) => {
    try {
      const list = [];
      const po = new PerformanceObserver((l) => list.push(...l.getEntries()));
      po.observe({ type, buffered: true });
      setTimeout(() => { po.takeRecords().forEach((e) => list.push(e)); po.disconnect(); resolve(list); }, 200);
    } catch (e) { resolve(null); }
  });
  const [lcpList, clsList, longList] = await Promise.all([
    observe('largest-contentful-paint'), observe('layout-shift'), observe('longtask'),
  ]);
  perf.lcp = lcpList && lcpList.length ? lcpList[lcpList.length - 1].startTime : null;
  if (clsList) {
    // Same idea as Google: group shifts into windows, keep the worst window.
    let worst = 0, cur = 0, winStart = 0, last = 0;
    clsList.forEach((e) => {
      if (e.hadRecentInput) return;
      if (cur && (e.startTime - last > 1000 || e.startTime - winStart > 5000)) { cur = 0; }
      if (!cur) winStart = e.startTime;
      cur += e.value; last = e.startTime;
      worst = Math.max(worst, cur);
    });
    perf.cls = worst;
  } else perf.cls = null;
  if (longList) {
    const from = perf.fcp || 0;
    perf.tbt = longList.filter((e) => e.startTime >= from).reduce((s, e) => s + Math.max(0, e.duration - 50), 0);
  } else perf.tbt = null;

  // ---------- Size, requests, memory, third parties, compression ----------
  const res = performance.getEntriesByType('resource');
  const byType = { script: 0, style: 0, image: 0, font: 0, other: 0 };
  let bytes = 0, hidden = 0;
  const items = [];
  const sizeOf = (e) => e.transferSize || e.encodedBodySize || 0;
  const rootOf = (h) => {
    const p = h.split('.');
    if (p.length <= 2) return h;
    const l2 = p.slice(-2).join('.');
    return /^(co|com|org|net|gov|edu|ac)\.[a-z]{2}$/.test(l2) ? p.slice(-3).join('.') : l2;
  };
  const pageRoot = rootOf(location.hostname);
  const hosts = {};
  const uncompressed = [];
  let compChecked = 0;
  res.forEach((e) => {
    const s = sizeOf(e);
    if (!s) hidden++;
    bytes += s;
    const n = e.name.split('?')[0].toLowerCase();
    let t = 'other';
    if (e.initiatorType === 'script' || /\.m?js$/.test(n)) t = 'script';
    else if (e.initiatorType === 'css' || /\.css$/.test(n)) t = 'style';
    else if (e.initiatorType === 'img' || /\.(png|jpe?g|gif|webp|avif|svg|ico)$/.test(n)) t = 'image';
    else if (/\.(woff2?|ttf|otf)$/.test(n)) t = 'font';
    byType[t] += s;
    items.push({ url: e.name, size: s, type: t, ms: Math.round(e.duration) });
    try {
      const h = new URL(e.name).hostname;
      if (rootOf(h) !== pageRoot) {
        const o = hosts[h] || (hosts[h] = { host: h, requests: 0, bytes: 0, ms: 0 });
        o.requests++; o.bytes += s; o.ms += Math.round(e.duration);
      }
    } catch (x) {}
    if ((t === 'script' || t === 'style') && e.decodedBodySize > 1400 && e.encodedBodySize > 0) {
      compChecked++;
      if (e.encodedBodySize >= e.decodedBodySize * 0.97) uncompressed.push({ url: e.name, size: e.decodedBodySize });
    }
  });
  const docSize = nav ? (nav.transferSize || nav.encodedBodySize || 0) : 0;
  if (nav && nav.decodedBodySize > 1400 && nav.encodedBodySize > 0) {
    compChecked++;
    if (nav.encodedBodySize >= nav.decodedBodySize * 0.97) uncompressed.push({ url: location.href, size: nav.decodedBodySize });
  }
  bytes += docSize;
  items.sort((a, b) => b.size - a.size);
  const size = { bytes, requests: res.length + 1, byType, unknownSizeCount: hidden, heaviest: items.slice(0, 5) };
  const pm = performance.memory;
  const memory = {
    jsUsed: pm ? pm.usedJSHeapSize : null,
    jsTotal: pm ? pm.totalJSHeapSize : null,
    domNodes: document.getElementsByTagName('*').length,
  };
  const third = {
    hosts: Object.values(hosts).sort((a, b) => b.bytes - a.bytes || b.requests - a.requests).slice(0, 12),
    totalHosts: Object.keys(hosts).length,
    blockingScripts: Array.from(document.head ? document.head.querySelectorAll('script[src]:not([async]):not([defer]):not([type="module"])') : []).map((s) => s.src).slice(0, 6),
    blockingStyles: document.head ? document.head.querySelectorAll('link[rel="stylesheet"]:not([media="print"])').length : 0,
  };

  // ---------- Images ----------
  const resMap = new Map(res.map((e) => [e.name, e]));
  const seenImg = new Set();
  const images = [];
  Array.from(document.images).forEach((img) => {
    const src = img.currentSrc || img.src;
    if (!src || src.startsWith('data:') || seenImg.has(src)) return;
    seenImg.add(src);
    const r = img.getBoundingClientRect();
    const e = resMap.get(src);
    const ext = ((src.split('?')[0].match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
    images.push({
      url: src, bytes: e ? sizeOf(e) : 0, nw: img.naturalWidth, nh: img.naturalHeight,
      w: Math.round(r.width), h: Math.round(r.height), ext,
      hasDims: img.hasAttribute('width') && img.hasAttribute('height'),
      lazy: img.loading === 'lazy',
      belowFold: r.top + window.scrollY > window.innerHeight * 1.5,
    });
  });

  // ---------- Safety (best practices) ----------
  const head = await safe(async () => {
    const r = await fetch(location.href, { method: 'HEAD', credentials: 'omit', cache: 'no-store' });
    const h = (k) => r.headers.get(k) || '';
    return {
      status: r.status, xRobots: h('x-robots-tag'), hsts: h('strict-transport-security'), csp: h('content-security-policy'),
      xcto: h('x-content-type-options'), xfo: h('x-frame-options'), referrer: h('referrer-policy'), contentType: h('content-type'),
    };
  });
  const mixed = location.protocol === 'https:'
    ? res.filter((e) => e.name.startsWith('http:')).length
      + document.querySelectorAll('img[src^="http:"], script[src^="http:"], link[href^="http:"][rel~="stylesheet"], iframe[src^="http:"], source[src^="http:"]').length
    : 0;
  const safety = {
    https: location.protocol === 'https:',
    protocol: nav ? nav.nextHopProtocol : '',
    mixed,
    doctype: !!document.doctype,
    charset: !!document.querySelector('meta[charset], meta[http-equiv="Content-Type" i]') || /charset/i.test(head ? head.contentType : ''),
    compression: { checked: compChecked, uncompressed: uncompressed.slice(0, 5), uncompressedCount: uncompressed.length },
  };

  // ---------- SEO + share preview ----------
  const meta = (sel) => { const n = document.querySelector(sel); return n ? (n.getAttribute('content') || '').trim() : ''; };
  const text = (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').trim();
  const imgsAll = Array.from(document.images);
  const links = Array.from(document.querySelectorAll('a[href]'));
  let internal = 0, external = 0;
  const bareHost = (h) => String(h).replace(/^www\./i, '').toLowerCase();
  links.forEach((a) => { try { (bareHost(new URL(a.href).hostname) === bareHost(location.hostname) ? internal++ : external++); } catch (e) {} });
  const schemaTypes = [];
  document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try {
      const walk = (o) => {
        if (Array.isArray(o)) return o.forEach(walk);
        if (o && typeof o === 'object') { if (o['@type']) schemaTypes.push([].concat(o['@type']).join('/')); if (o['@graph']) walk(o['@graph']); }
      };
      walk(JSON.parse(s.textContent));
    } catch (e) {}
  });
  const canonicalEl = document.querySelector('link[rel="canonical"]');
  const seo = {
    title: (document.title || '').trim(),
    description: meta('meta[name="description" i]'),
    h1: Array.from(document.querySelectorAll('h1')).map((h) => h.textContent.trim().slice(0, 80)),
    h2Count: document.querySelectorAll('h2').length,
    lang: document.documentElement.getAttribute('lang') || '',
    viewport: meta('meta[name="viewport" i]'),
    canonical: canonicalEl ? canonicalEl.href : '',
    robotsMeta: [meta('meta[name="robots" i]'), meta('meta[name="googlebot" i]')].filter(Boolean).join(', '),
    og: { title: meta('meta[property="og:title"]'), description: meta('meta[property="og:description"]'), image: abs(meta('meta[property="og:image"]')), siteName: meta('meta[property="og:site_name"]') },
    twitterCard: meta('meta[name="twitter:card"]'),
    schemaTypes: schemaTypes.slice(0, 8),
    hasMicrodata: !!document.querySelector('[itemscope]'),
    words: text ? text.split(' ').length : 0,
    images: imgsAll.length,
    imagesNoAlt: imgsAll.filter((i) => !i.hasAttribute('alt')).length,
    linksInternal: internal, linksExternal: external,
  };

  // ---------- Phone friendly (measured at the current window size) ----------
  const vw = window.innerWidth;
  const tapEls = Array.from(document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button]')).slice(0, 500);
  let tapTotal = 0, tapSmall = 0;
  const tapExamples = [];
  tapEls.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden') return;
    if (el.tagName === 'A' && cs.display === 'inline') return; // links inside text are fine
    tapTotal++;
    if (r.width < 24 || r.height < 24) {
      tapSmall++;
      if (tapExamples.length < 3) tapExamples.push((el.innerText || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 30));
    }
  });
  let textChars = 0, smallChars = 0;
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  let node, seenNodes = 0;
  while ((node = walker.nextNode()) && seenNodes < 1500) {
    seenNodes++;
    const t = node.nodeValue.trim();
    if (t.length < 3 || !node.parentElement) continue;
    const cs = getComputedStyle(node.parentElement);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    textChars += t.length;
    if (parseFloat(cs.fontSize) < 12) smallChars += t.length;
  }
  const phone = {
    vw, overflow: document.documentElement.scrollWidth > vw + 1, tapTotal, tapSmall, tapExamples, textChars, smallChars,
  };

  // ---------- Reading text ----------
  const mainEl = document.querySelector('main, article, [role=main]') || document.body;
  const lines = (mainEl ? mainEl.innerText : '').split(/\n+/).map((l) => l.trim()).filter((l) => l.split(/\s+/).length >= 5);
  const readingLines = lines.join('\n').slice(0, 20000);

  // ---------- Indexing (same-origin requests, so no permission problems) ----------
  const robots = await safe(async () => {
    const r = await fetch(origin + '/robots.txt', { credentials: 'omit' });
    const body = r.ok ? (await r.text()).slice(0, 150000) : '';
    const looksHtml = /^\s*<(!doctype|html)/i.test(body);
    return { status: r.status, text: looksHtml ? '' : body };
  });

  const sitemapUrls = [];
  if (robots && robots.text) robots.text.split(/\r?\n/).forEach((l) => { const m = l.match(/^\s*sitemap:\s*(\S+)/i); if (m) sitemapUrls.push(m[1]); });
  const declared = sitemapUrls.slice(0, 3);
  if (!sitemapUrls.length) sitemapUrls.push(origin + '/sitemap.xml');
  const sitemap = { checked: 0, found: false, listed: false, total: 0, declared, unreadable: false };
  const me = clean(location.href);
  const locs = (xml) => Array.from(xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/gi)).map((m) => m[1]);
  // Reads one sitemap. If it lives on another address (for example robots.txt on www points to the version
  // without www), the browser blocks it, so we also try the same path on this page's own address.
  const getXml = async (u) => {
    const tryOne = (x) => safe(async () => { const r = await fetch(x, { credentials: 'omit' }); return r.ok ? (await r.text()).slice(0, 3000000) : null; });
    let xml = await tryOne(u);
    if (!xml) {
      let p = null;
      try { const uu = new URL(u); if (uu.origin !== origin) p = origin + uu.pathname + uu.search; } catch (e) {}
      if (p) xml = await tryOne(p);
      if (!xml && p) sitemap.unreadable = true;
    }
    return xml;
  };
  const queue = sitemapUrls.slice(0, 3);
  while (queue.length && sitemap.checked < 8 && !sitemap.listed) {
    const u = queue.shift();
    const xml = await getXml(u);
    sitemap.checked++;
    if (!xml || !/<(urlset|sitemapindex)/i.test(xml)) continue;
    sitemap.found = true;
    const list = locs(xml);
    if (/<sitemapindex/i.test(xml)) { list.slice(0, 5).forEach((x) => queue.push(x)); continue; }
    sitemap.total += list.length;
    if (list.some((x) => clean(x) === me)) sitemap.listed = true;
  }

  return {
    url: location.href, origin, title: document.title || location.hostname,
    perf, size, memory, third, images, safety, seo, phone, readingLines,
    indexing: { head: head ? { status: head.status, xRobots: head.xRobots } : null, robots, sitemap },
    headers: head ? { hsts: head.hsts, csp: head.csp, xcto: head.xcto, xfo: head.xfo, referrer: head.referrer } : null,
    scannedAt: Date.now(),
  };
}

// Needs axe.min.js to be injected first. Returns the accessibility problems found.
async function axeScan() {
  if (!window.axe) return null;
  const r = await window.axe.run(document, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
    resultTypes: ['violations', 'passes'],
  });
  return {
    passes: r.passes.length,
    violations: r.violations.map((v) => ({
      id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl, count: v.nodes.length,
      samples: v.nodes.slice(0, 2).map((n) => (n.target || []).join(' ').slice(0, 90)),
    })),
  };
}

// Looks at up to 25 links on the same website and reports the ones that fail.
async function linkScan() {
  const seen = new Set();
  const urls = [];
  document.querySelectorAll('a[href]').forEach((a) => {
    try {
      const u = new URL(a.href);
      if (u.origin !== location.origin || !/^https?:$/.test(u.protocol)) return;
      u.hash = '';
      const k = u.href;
      if (!seen.has(k) && k !== location.href.split('#')[0]) { seen.add(k); urls.push(k); }
    } catch (e) {}
  });
  const batch = urls.slice(0, 25);
  const broken = [];
  const check = async (u) => {
    try {
      let r = await fetch(u, { method: 'HEAD', credentials: 'omit' });
      if (r.status === 405 || r.status === 501) r = await fetch(u, { method: 'GET', credentials: 'omit' });
      if (r.status >= 400) broken.push({ url: u, status: r.status });
    } catch (e) { broken.push({ url: u, status: 0 }); }
  };
  for (let i = 0; i < batch.length; i += 5) await Promise.all(batch.slice(i, i + 5).map(check));
  return { checked: batch.length, totalFound: urls.length, broken };
}

// Page text for the AI Check tab.
function pageText() {
  return (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').trim().slice(0, 12000);
}

// Cleaned copy of the page for the AI Review. Removes things that may be private.
function pageSnapshot() {
  const c = document.documentElement.cloneNode(true);
  c.querySelectorAll('input[type=hidden], input[type=password], iframe, object, embed, meta[name*="csrf" i], meta[name*="token" i]').forEach((n) => n.remove());
  c.querySelectorAll('script:not([src]), noscript').forEach((n) => { n.textContent = ''; });
  c.querySelectorAll('input, textarea, select, option').forEach((n) => {
    n.removeAttribute('value');
    if (n.tagName === 'TEXTAREA') n.textContent = '';
  });
  return { url: location.href, title: document.title || location.hostname, html: c.outerHTML.slice(0, 180000) };
}

// Short description of the page, used to find similar sites and rivals.
function pageTopic() {
  const meta = (s) => { const n = document.querySelector(s); return n ? (n.getAttribute('content') || '').trim() : ''; };
  const h1 = document.querySelector('h1');
  return {
    url: location.href, title: (document.title || '').trim(),
    description: meta('meta[name="description" i]') || meta('meta[property="og:description"]'),
    h1: h1 ? h1.textContent.replace(/\s+/g, ' ').trim().slice(0, 100) : '',
  };
}
