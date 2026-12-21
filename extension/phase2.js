// Phase 2 logic (Google test, similar sites, rivals). No browser APIs, so it can be tested in Node.

const P2 = (() => {
  const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
  const fmtMs = (ms) => (ms == null ? '—' : ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s');
  const fmtMB = (b) => (b == null ? '—' : (b / 1048576).toFixed(1) + ' MB');
  const st = (v, good, poor) => (v == null ? 'info' : v <= good ? 'good' : v <= poor ? 'ok' : 'bad');

  // Google's own limits for "good" and "poor".
  const LAB = [
    { id: 'fcp', label: 'First thing shows after', tech: 'FCP', good: 1800, poor: 3000, fmt: fmtMs, tip: 'Keep the top CSS small and load extra scripts later.' },
    { id: 'lcp', label: 'Main content shows after', tech: 'LCP', good: 2500, poor: 4000, fmt: fmtMs, tip: 'Load the biggest image or heading first. Make big images smaller.' },
    { id: 'tbt', label: 'Page is frozen for', tech: 'TBT', good: 200, poor: 600, fmt: fmtMs, tip: 'Too much JavaScript runs at once. Remove or delay scripts.' },
    { id: 'cls', label: 'Page jumps around', tech: 'CLS', good: 0.1, poor: 0.25, fmt: (v) => (v == null ? '—' : v.toFixed(2)), tip: 'Set a width and height on images, ads and videos.' },
    { id: 'si', label: 'Page fills in after', tech: 'Speed Index', good: 3400, poor: 5800, fmt: fmtMs, tip: 'Show content early. Do less work before the first paint.' },
  ];
  const FIELD = [
    { id: 'lcp', label: 'Main content shows after', tech: 'LCP', fmt: fmtMs },
    { id: 'inp', label: 'Page answers a tap in', tech: 'INP', fmt: fmtMs },
    { id: 'cls', label: 'Page jumps around', tech: 'CLS', fmt: (v) => (v == null ? '—' : v.toFixed(2)) },
  ];
  const CAT = { FAST: 'good', AVERAGE: 'ok', SLOW: 'bad' };

  const OPP = {
    'render-blocking-resources': ['Files block the page from showing', 'Load CSS and scripts later (defer or async). Keep only what the first screen needs.'],
    'render-blocking-insight': ['Files block the page from showing', 'Load CSS and scripts later (defer or async). Keep only what the first screen needs.'],
    'unused-javascript': ['Scripts you do not use', 'Remove JavaScript the page does not need, or load it only when needed.'],
    'unused-css-rules': ['Styles you do not use', 'Remove CSS the page does not use.'],
    'uses-optimized-images': ['Images are bigger than needed', 'Compress images and save them as WebP or AVIF.'],
    'image-delivery-insight': ['Images are bigger than needed', 'Compress images, use WebP or AVIF, and send the right size for each screen.'],
    'modern-image-formats': ['Old image format', 'Use WebP or AVIF instead of JPG and PNG.'],
    'offscreen-images': ['Images load too early', 'Lazy-load images that are below the screen (loading="lazy").'],
    'uses-responsive-images': ['Images are too large for the screen', 'Send a smaller image to small screens (srcset).'],
    'unminified-javascript': ['JavaScript can be smaller', 'Minify your JavaScript files.'],
    'unminified-css': ['CSS can be smaller', 'Minify your CSS files.'],
    'uses-text-compression': ['Text files are not compressed', 'Turn on gzip or Brotli on your server.'],
    'document-latency-insight': ['The first page request is slow', 'Use caching or a CDN, turn on compression and avoid redirects.'],
    'server-response-time': ['Server is slow to answer', 'Use caching, a faster host or a CDN.'],
    'redirects': ['Page redirects before it opens', 'Link straight to the final address.'],
    'uses-rel-preconnect': ['Connect to important sites early', 'Add preconnect for the outside sites you use first.'],
    'total-byte-weight': ['Page is very heavy', 'Remove or shrink the biggest files.'],
    'dom-size': ['Too many page elements', 'Make the page simpler and load long lists in parts.'],
    'dom-size-insight': ['Too many page elements', 'Make the page simpler and load long lists in parts.'],
    'third-party-summary': ['Outside scripts slow the page', 'Remove outside scripts you do not need.'],
    'third-parties-insight': ['Outside scripts slow the page', 'Remove outside scripts you do not need.'],
    'bootup-time': ['Scripts take long to run', 'Send less JavaScript and split big files.'],
    'mainthread-work-breakdown': ['The page is busy for a long time', 'Do less work while loading: less JavaScript and fewer effects.'],
    'largest-contentful-paint-element': ['Main content is slow to show', 'Load the biggest image first and do not lazy-load it.'],
    'lcp-breakdown-insight': ['Main content is slow to show', 'Load the biggest image first and do not lazy-load it.'],
    'lcp-discovery-insight': ['Main image is found too late', 'Add the main image directly in the HTML and use fetchpriority="high".'],
    'layout-shifts': ['Page jumps while loading', 'Set a width and height on images, ads and videos.'],
    'cls-culprits-insight': ['Page jumps while loading', 'Set a width and height on images, ads and videos.'],
    'font-display': ['Text waits for fonts', 'Use font-display: swap so text shows right away.'],
    'font-display-insight': ['Text waits for fonts', 'Use font-display: swap so text shows right away.'],
    'uses-long-cache-ttl': ['Files are not saved in the browser', 'Set long cache times for images, CSS and JavaScript.'],
    'cache-insight': ['Files are not saved in the browser', 'Set long cache times for images, CSS and JavaScript.'],
    'legacy-javascript': ['Old JavaScript code is sent', 'Stop sending code made for very old browsers.'],
    'legacy-javascript-insight': ['Old JavaScript code is sent', 'Stop sending code made for very old browsers.'],
    'duplicated-javascript': ['The same script is sent twice', 'Remove duplicate libraries.'],
    'duplicated-javascript-insight': ['The same script is sent twice', 'Remove duplicate libraries.'],
    'efficient-animated-content': ['Animated GIFs are heavy', 'Use a short video instead of a GIF.'],
    'forced-reflow-insight': ['Scripts force the page to redraw', 'Read sizes only after your changes are done.'],
    'network-dependency-tree-insight': ['Files load one after another', 'Load the important files at the same time.'],
  };

  function oppText(o) {
    const t = OPP[o.id];
    const parts = [];
    if (o.savingsMs >= 100) parts.push('could save about ' + (Math.round(o.savingsMs / 100) / 10).toFixed(1) + ' s');
    if (o.savingsBytes >= 10240) parts.push('about ' + (o.savingsBytes >= 1048576 ? (o.savingsBytes / 1048576).toFixed(1) + ' MB' : Math.round(o.savingsBytes / 1024) + ' KB') + ' lighter');
    return { title: t ? t[0] : o.title, fix: t ? t[1] : 'Open this item in Google PageSpeed Insights for details.', saving: parts.join(' · ') };
  }

  // Turns the small server object into what the screen shows.
  function analyzePsi(d) {
    const s = d.scores;
    const lab = LAB.map((m) => ({ id: m.id, label: m.label, tech: m.tech, value: m.fmt(d.lab[m.id]), status: st(d.lab[m.id], m.good, m.poor), tip: st(d.lab[m.id], m.good, m.poor) === 'good' || d.lab[m.id] == null ? '' : m.tip }));
    let field = null;
    if (d.field) {
      field = {
        scope: d.field.scope, overall: d.field.overall ? CAT[d.field.overall] || 'info' : 'info',
        rows: FIELD.map((m) => { const x = d.field[m.id]; return x ? { label: m.label, tech: m.tech, value: m.fmt(x.p75), status: CAT[x.category] || 'info' } : null; }).filter(Boolean),
      };
    }
    return {
      strategy: d.strategy, fetchedAt: d.fetchedAt, finalUrl: d.finalUrl, scores: s, lab, field,
      opps: d.opportunities.map((o) => ({ ...oppText(o), id: o.id })), warnings: d.warnings || [],
      weight: d.lab.bytes,
    };
  }

  // ---------- Rivals ----------
  // row = { name, host, isMe, perf, lcp, tbt, cls, bytes, seo, words, titleLen, descLen, schema, share }
  function rivalRow(name, host, isMe, psi, peek) {
    const seo = peek && peek.seo;
    const seoScore = seo && typeof PL !== 'undefined' ? PL.analyzeSeo({ seo }).score : null;
    return {
      name, host, isMe,
      perf: psi ? psi.scores.performance : null, lcp: psi ? psi.lab.lcp : null, tbt: psi ? psi.lab.tbt : null, cls: psi ? psi.lab.cls : null, bytes: psi ? psi.lab.bytes : null,
      seo: seoScore, words: seo ? seo.words : null, titleLen: seo ? seo.title.length : null, descLen: seo ? seo.description.length : null,
      schema: seo ? seo.schemaTypes.length > 0 || seo.hasMicrodata : null,
      share: seo ? !!(seo.og.title && seo.og.description && seo.og.image) : null,
      fetchMs: peek ? peek.fetchMs : null,
    };
  }

  const avg = (a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; };

  function insights(rows, myOpps) {
    const me = rows.find((r) => r.isMe);
    const rivals = rows.filter((r) => !r.isMe);
    const out = [];
    if (!me || !rivals.length) return out;
    const push = (status, text) => out.push({ status, text });

    const rp = rivals.filter((r) => r.perf != null);
    if (me.perf != null && rp.length) {
      const best = rp.reduce((a, b) => (b.perf > a.perf ? b : a));
      if (me.perf >= best.perf) push('good', 'You are the fastest page tested (speed score ' + me.perf + ').');
      else push(me.perf + 15 < best.perf ? 'bad' : 'warn', best.host + ' is the fastest rival (speed ' + best.perf + '). You score ' + me.perf + '.' + (myOpps && myOpps[0] ? ' Start here: ' + myOpps[0].title + '.' : ''));
    }
    const rl = avg(rivals.map((r) => r.lcp));
    if (me.lcp != null && rl != null && me.lcp > rl * 1.25) push('warn', 'Your main content shows after ' + fmtMs(me.lcp) + '. Rivals average ' + fmtMs(rl) + '.');
    const rb = avg(rivals.map((r) => r.bytes));
    if (me.bytes != null && rb != null && me.bytes > rb * 1.3) push('warn', 'Your page is ' + fmtMB(me.bytes) + '. Rivals average ' + fmtMB(rb) + '. Shrink images and scripts.');
    const rw = avg(rivals.map((r) => r.words));
    if (me.words != null && rw != null && me.words < rw * 0.7) push('warn', 'Rivals write about ' + Math.round(rw) + ' words on this page. You have ' + me.words + '. Add more helpful text.');
    const withSchema = rivals.filter((r) => r.schema).length;
    if (me.schema === false && withSchema >= Math.ceil(rivals.length / 2)) push('warn', withSchema + ' of ' + rivals.length + ' rivals use structured data. You do not. Add JSON-LD.');
    const withShare = rivals.filter((r) => r.share).length;
    if (me.share === false && withShare >= Math.ceil(rivals.length / 2)) push('warn', withShare + ' of ' + rivals.length + ' rivals have full share tags (og:title, description, image). You do not.');
    const rs = avg(rivals.map((r) => r.seo));
    if (me.seo != null && rs != null) {
      if (me.seo + 8 < rs) push('warn', 'Your SEO basics score is ' + me.seo + '. Rivals average ' + Math.round(rs) + '. See "SEO basics" in Quick Check.');
      else if (me.seo >= rs) push('good', 'Your SEO basics (' + me.seo + ') are as good as or better than the rivals (' + Math.round(rs) + ').');
    }
    return out.slice(0, 6);
  }

  // Search words from the page: the main heading or the title without the brand part.
  function topicGuess(info) {
    const clean = (s) => String(s || '').split(/\s[|\-–—·•]\s|\s[|\-–—·•]|[|·•]/)[0].replace(/\s+/g, ' ').trim();
    let t = clean(info.h1) || clean(info.title);
    if (t.split(' ').length < 3 && info.description) t = (t + ' ' + info.description.split(/\s+/).slice(0, 8).join(' ')).trim();
    return t.slice(0, 120);
  }

  function psiSummaryText(a, title) {
    const s = a.scores, f = (v) => (v == null ? '–' : v);
    const lines = ['Google PageSpeed (' + (a.strategy === 'desktop' ? 'computer' : 'phone') + '): ' + title,
      'Speed ' + f(s.performance) + ' | Accessibility ' + f(s.accessibility) + ' | Best practice ' + f(s.best) + ' | SEO ' + f(s.seo)];
    a.opps.slice(0, 5).forEach((o, i) => lines.push((i + 1) + '. ' + o.title + (o.saving ? ' (' + o.saving + ')' : '') + ' - ' + o.fix));
    return lines.join('\n');
  }

  return { analyzePsi, rivalRow, insights, topicGuess, oppText, psiSummaryText, LAB, fmtMs, fmtMB };
})();

if (typeof module !== 'undefined') module.exports = P2;
