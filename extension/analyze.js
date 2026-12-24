// Turns raw scan numbers into scores and easy-English advice. No browser APIs here.

const PL = (() => {
  const band = (score) => (score >= 90 ? 'good' : score >= 50 ? 'ok' : 'bad'); // same colors as Google
  const clamp = (n) => Math.max(0, Math.min(100, Math.round(n)));
  const fmtMs = (ms) => (ms == null ? '—' : ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s');
  const fmtBytes = (b) => (b == null ? '—' : b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(0) + ' KB' : (b / 1048576).toFixed(1) + ' MB');
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

  // One check = one row on screen. impact (0-10) is used to rank "Fix these first".
  function mk(area, id, title, status, found, fix, impact, extra) {
    const quiet = status === 'pass' || status === 'info' || status === 'good';
    return Object.assign({ area, id, title, status, found: found || '', fix: quiet ? '' : fix || '', impact: impact || 0 }, extra || {});
  }
  function scoreChecks(list) {
    let got = 0, tot = 0;
    list.forEach((x) => {
      if (x.status === 'info') return;
      const w = x.weight || 1;
      tot += w; got += w * (x.status === 'pass' ? 1 : x.status === 'warn' ? 0.5 : 0);
    });
    return tot ? clamp((got / tot) * 100) : null;
  }

  // ---------- Speed ----------
  function scoreMetric(v, good, poor) {
    if (v == null) return null;
    if (v <= good) return 100;
    if (v <= poor) return 100 - (50 * (v - good)) / (poor - good);
    return Math.max(0, 50 * (1 - (v - poor) / poor));
  }
  const statusOf = (v, good, poor) => (v == null ? 'info' : v <= good ? 'good' : v <= poor ? 'ok' : 'bad');

  const SPEED_DEFS = [
    { id: 'lcp', label: 'Main content shows after', tech: 'LCP', good: 2500, poor: 4000, weight: 30, impact: 7, fmt: fmtMs,
      tip: 'Make the biggest image or heading load first. Make big images smaller and use WebP.' },
    { id: 'fcp', label: 'First thing shows after', tech: 'FCP', good: 1800, poor: 3000, weight: 15, impact: 4, fmt: fmtMs,
      tip: 'Something blocks the first paint. Keep the top CSS small and load extra scripts later.' },
    { id: 'tbt', label: 'Page is frozen for', tech: 'TBT', good: 200, poor: 600, weight: 25, impact: 6, fmt: fmtMs,
      tip: 'Too much JavaScript runs at once. Remove unused scripts and load the rest later.' },
    { id: 'cls', label: 'Page jumps around', tech: 'CLS', good: 0.1, poor: 0.25, weight: 20, impact: 5, fmt: (v) => (v == null ? '—' : v.toFixed(2)),
      tip: 'Give images, ads and videos a fixed width and height so the page does not move.' },
    { id: 'ttfb', label: 'Server answers in', tech: 'TTFB', good: 800, poor: 1800, weight: 10, impact: 4, fmt: fmtMs,
      tip: 'Your server is slow to reply. Use caching or a CDN.' },
  ];

  function analyzeSpeed(scan) {
    const metrics = [];
    let sum = 0, wsum = 0;
    SPEED_DEFS.forEach((d) => {
      const v = scan.perf[d.id];
      const s = scoreMetric(v, d.good, d.poor);
      const st = statusOf(v, d.good, d.poor);
      metrics.push({ area: 'Speed', id: d.id, label: d.label, tech: d.tech, value: d.fmt(v), status: st, tip: st === 'good' || st === 'info' ? '' : d.tip, impact: d.impact });
      if (s != null) { sum += s * d.weight; wsum += d.weight; }
    });
    const load = scan.perf.load;
    metrics.push({ area: 'Speed', id: 'load', label: 'Fully loaded after', tech: 'Load', value: fmtMs(load), status: statusOf(load, 3000, 6000), tip: load && load > 3000 ? 'Total load is long. Remove what you do not need.' : '', impact: 3 });
    return { score: wsum ? clamp(sum / wsum) : null, metrics };
  }

  function analyzeSize(scan) {
    const { size, memory } = scan;
    const mb = memory.jsUsed == null ? null : memory.jsUsed / 1048576;
    const R = (id, label, tech, value, status, tip, impact) => ({ area: 'Memory', id, label, tech, value, status, tip: status === 'good' || status === 'info' ? '' : tip, impact });
    return [
      R('mem', 'Memory used by this page', 'JS heap', mb == null ? 'Not available' : mb.toFixed(0) + ' MB',
        mb == null ? 'info' : mb <= 50 ? 'good' : mb <= 150 ? 'ok' : 'bad', 'Page scripts use a lot of memory. Remove heavy scripts, big libraries and endless lists.', 3),
      R('dom', 'Page elements', 'DOM', memory.domNodes + ' elements', statusOf(memory.domNodes, 800, 1400), 'The page has many elements. Load long lists in parts as people scroll.', 2),
      R('weight', 'Total page size', 'Weight', fmtBytes(size.bytes) + (size.unknownSizeCount ? ' or more' : ''), statusOf(size.bytes, 1.8 * 1048576, 5 * 1048576), 'The page is heavy. Compress images and remove big scripts.', 4),
      R('reqs', 'Files requested', 'Requests', String(size.requests), statusOf(size.requests, 60, 120), 'Many files are loaded. Join small files and remove unused ones.', 2),
    ];
  }

  // ---------- Can Google list it? ----------
  function parseRobots(text, ua) {
    const groups = [];
    let cur = null, lastWasAgent = false;
    String(text || '').split(/\r?\n/).forEach((raw) => {
      const line = raw.replace(/#.*/, '').trim();
      const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
      if (!m) return;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === 'user-agent') {
        if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
        cur.agents.push(v.toLowerCase()); lastWasAgent = true;
      } else if ((k === 'allow' || k === 'disallow') && cur) {
        cur.rules.push({ allow: k === 'allow', path: v }); lastWasAgent = false;
      } else lastWasAgent = false;
    });
    const pick = groups.filter((g) => g.agents.some((a) => a !== '*' && ua.includes(a)));
    const use = pick.length ? pick : groups.filter((g) => g.agents.includes('*'));
    return use.flatMap((g) => g.rules);
  }
  function robotsAllows(text, urlStr, ua = 'googlebot') {
    let path;
    try { const u = new URL(urlStr); path = u.pathname + u.search; } catch (e) { return { allowed: true }; }
    let best = null;
    parseRobots(text, ua).forEach((r) => {
      if (!r.path) return;
      const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
      if (!re.test(path)) return;
      const len = r.path.length;
      if (!best || len > best.len || (len === best.len && r.allow)) best = { len, allow: r.allow, rule: r.path };
    });
    return best && !best.allow ? { allowed: false, rule: best.rule } : { allowed: true };
  }
  const norm = (u) => String(u).split('#')[0].replace(/\/+$/, '').toLowerCase();
  const same = (a, b) => norm(a) === norm(b);
  const sameIgnoringWww = (a, b) => norm(a).replace(/^https?:\/\/(www\.)?/, '') === norm(b).replace(/^https?:\/\/(www\.)?/, '');

  function analyzeIndexing(scan) {
    const { indexing, seo } = scan;
    const A = 'Google';
    const c = [];
    const st = indexing.head && indexing.head.status;
    c.push(st == null ? mk(A, 'status', 'Page opens normally', 'info', 'We could not read the page status.')
      : mk(A, 'status', 'Page opens normally', st >= 200 && st < 300 ? 'pass' : 'fail', 'Server says: ' + st + '.', 'Google skips pages that give errors. Fix the page so it returns 200.', 9));

    const metaNo = /noindex/i.test(seo.robotsMeta);
    c.push(mk(A, 'metanoindex', 'Page is not set to "noindex"', metaNo ? 'fail' : 'pass',
      metaNo ? 'The page says: ' + seo.robotsMeta + '.' : 'No noindex tag found.', 'Remove "noindex" from the robots meta tag so Google can list this page.', 10));

    const xr = indexing.head ? indexing.head.xRobots : null;
    c.push(xr == null ? mk(A, 'headernoindex', 'Server does not say "noindex"', 'info', 'We could not read the headers.')
      : mk(A, 'headernoindex', 'Server does not say "noindex"', /noindex/i.test(xr) ? 'fail' : 'pass',
        xr ? 'Header says: ' + xr + '.' : 'No X-Robots-Tag header.', 'Remove "noindex" from the X-Robots-Tag header on your server.', 10));

    const rb = indexing.robots;
    if (!rb) c.push(mk(A, 'robots', 'robots.txt lets Google in', 'info', 'We could not read robots.txt.'));
    else if (!rb.text) c.push(mk(A, 'robots', 'robots.txt lets Google in', 'pass', 'No robots.txt rules found, so nothing is blocked.'));
    else {
      const r = robotsAllows(rb.text, scan.url);
      c.push(mk(A, 'robots', 'robots.txt lets Google in', r.allowed ? 'pass' : 'fail',
        r.allowed ? 'robots.txt does not block this page.' : 'Blocked by the rule: Disallow: ' + r.rule, 'Remove or change that Disallow rule in robots.txt.', 10));
    }

    if (!seo.canonical) c.push(mk(A, 'canonical', 'Canonical link is set', 'warn', 'No canonical tag.', 'Add a canonical tag that points to this page. It helps Google pick the right page.', 4));
    else if (same(seo.canonical, scan.url)) c.push(mk(A, 'canonical', 'Canonical link is set', 'pass', 'It points to this page.'));
    else if (sameIgnoringWww(seo.canonical, scan.url)) c.push(mk(A, 'canonical', 'Canonical link is set', 'pass', 'It points to the same page with a different address start: ' + seo.canonical, 'Make sure the other version (with or without www) sends visitors to this one.', 0));
    else c.push(mk(A, 'canonical', 'Canonical link is set', 'warn', 'It points to a different page: ' + seo.canonical, 'Google may list that other page instead. Point it to this page if you want this one listed.', 5));

    const sm = indexing.sitemap;
    c.push(sm.listed ? mk(A, 'sitemap', 'Page is in your sitemap', 'pass', 'Found in the sitemap.')
      : (!sm.found && sm.declared && sm.declared.length && sm.unreadable) ? mk(A, 'sitemap', 'Page is in your sitemap', 'pass', 'robots.txt lists a sitemap: ' + sm.declared[0] + '. The browser could not read it from this page, so open it to check that this page is inside.')
      : sm.found ? mk(A, 'sitemap', 'Page is in your sitemap', 'warn', 'The sitemap does not list this page (checked ' + sm.total + ' links).', 'Add this page to your sitemap so Google finds it faster.', 3)
        : mk(A, 'sitemap', 'Page is in your sitemap', 'warn', 'No sitemap found.', 'Make a sitemap.xml and add it to robots.txt.', 3));

    c.push(mk(A, 'content', 'Enough text on the page', seo.words >= 150 ? 'pass' : 'warn', seo.words + ' words.', 'Pages with very little text are often skipped. Add helpful content.', 4));

    const hard = c.some((x) => ['metanoindex', 'headernoindex', 'robots', 'status'].includes(x.id) && x.status === 'fail');
    let score = 100;
    c.forEach((x) => { if (x.status === 'fail') score -= 40; else if (x.status === 'warn') score -= 10; });
    score = clamp(score);
    if (hard) score = Math.min(score, 30);
    return {
      score, checks: c, blocked: hard,
      headline: hard ? 'Google will probably NOT list this page.' : score >= 90 ? 'Google can list this page.' : 'Google can list this page, but you can make it easier.',
    };
  }

  // ---------- SEO ----------
  function analyzeSeo(scan) {
    const s = scan.seo;
    const A = 'SEO';
    const c = [];
    const add = (id, title, weight, status, found, fix, impact) => c.push(mk(A, id, title, status, found, fix, impact, { weight }));
    const tl = s.title.length;
    add('title', 'Page title', 2, !tl ? 'fail' : tl >= 30 && tl <= 65 ? 'pass' : 'warn',
      tl ? tl + ' letters: "' + s.title.slice(0, 70) + '"' : 'No title.', tl ? 'Keep the title between 30 and 65 letters so Google shows all of it.' : 'Add a short title that says what the page is about.', 5);
    const dl = s.description.length;
    add('desc', 'Search description', 2, !dl ? 'fail' : dl >= 70 && dl <= 160 ? 'pass' : 'warn',
      dl ? dl + ' letters.' : 'No description.', dl ? 'Keep the description between 70 and 160 letters.' : 'Add a meta description. It is the small text people read under your link.', 5);
    add('h1', 'One main heading (H1)', 2, s.h1.length === 1 ? 'pass' : s.h1.length ? 'warn' : 'fail',
      s.h1.length ? s.h1.length + ' found' + (s.h1[0] ? ': "' + s.h1[0] + '"' : '.') : 'No H1 found.', s.h1.length ? 'Use only one H1 per page.' : 'Add one H1 that says what the page is about.', 4);
    add('viewport', 'Works on phones', 2, s.viewport ? 'pass' : 'fail', s.viewport ? 'Viewport tag found.' : 'No viewport tag.', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.', 6);
    add('lang', 'Page language is set', 1, s.lang ? 'pass' : 'warn', s.lang ? 'Language: ' + s.lang : 'No lang on the html tag.', 'Add lang="en" (or your language) to the <html> tag.', 2);
    const ogCount = ['title', 'description', 'image'].filter((k) => s.og[k]).length;
    add('social', 'Looks good when shared', 1, ogCount === 3 ? 'pass' : 'warn', ogCount + ' of 3 share tags found.', 'Add og:title, og:description and og:image so links look good on WhatsApp, Facebook and X.', 2);
    add('schema', 'Structured data', 1, s.schemaTypes.length || s.hasMicrodata ? 'pass' : 'warn',
      s.schemaTypes.length ? 'Found: ' + s.schemaTypes.join(', ') : s.hasMicrodata ? 'Microdata found.' : 'None found.', 'Add JSON-LD structured data to help Google show rich results.', 2);
    add('alt', 'Images have alt text', 1.5, s.imagesNoAlt === 0 ? 'pass' : s.imagesNoAlt <= 3 ? 'warn' : 'fail',
      s.imagesNoAlt + ' of ' + s.images + ' images have no alt.', 'Add a short alt text to each image. It helps Google and people who use screen readers.', 3);
    add('links', 'Links to other pages', 0.5, s.linksInternal > 0 ? 'pass' : 'warn', s.linksInternal + ' on this site, ' + s.linksExternal + ' to other sites.', 'Link to your other useful pages.', 1);
    return { score: scoreChecks(c), checks: c };
  }

  // ---------- Accessibility (axe-core results) ----------
  const AXE_TEXT = {
    'color-contrast': ['Some text is hard to read', 'Use darker text or a lighter background so the text stands out.'],
    'image-alt': ['Images have no description', 'Add an alt text to every image.'],
    'button-name': ['Buttons have no name', 'Add text or an aria-label to each button.'],
    'link-name': ['Links have no text', 'Add text or an aria-label to links that only show an icon.'],
    'label': ['Form fields have no label', 'Add a <label> for each field.'],
    'select-name': ['Dropdowns have no label', 'Add a <label> for each dropdown.'],
    'html-has-lang': ['Page language is missing', 'Add lang="en" (or your language) to the <html> tag.'],
    'html-lang-valid': ['Page language is not valid', 'Use a real language code such as en or ur.'],
    'document-title': ['Page has no title', 'Add a <title> to the page.'],
    'heading-order': ['Headings skip a level', 'Go H1, then H2, then H3. Do not skip.'],
    'page-has-heading-one': ['Page has no main heading', 'Add one H1 heading.'],
    'empty-heading': ['Some headings are empty', 'Add text to the heading or remove it.'],
    'duplicate-id': ['Two elements use the same id', 'Give each element its own id.'],
    'meta-viewport': ['Zooming is blocked', 'Remove user-scalable=no and maximum-scale from the viewport tag.'],
    'region': ['Some content is outside page areas', 'Put content inside header, nav, main and footer tags.'],
    'landmark-one-main': ['Page has no main area', 'Wrap the main content in a <main> tag.'],
    'tabindex': ['Tab order is forced', 'Do not use tabindex bigger than 0.'],
    'frame-title': ['Frames have no title', 'Add a title to each iframe.'],
    'list': ['Lists are built the wrong way', 'Only put <li> items inside <ul> or <ol>.'],
    'listitem': ['List items are outside a list', 'Put <li> inside <ul> or <ol>.'],
    'link-in-text-block': ['Links in text are hard to spot', 'Underline links or give them a clear color difference.'],
    'target-size': ['Buttons and links are too small', 'Make tap targets at least 24 by 24 pixels.'],
    'input-image-alt': ['Image buttons have no text', 'Add alt text to image buttons.'],
    'aria-hidden-focus': ['Hidden items can still be focused', 'Do not hide items that can be clicked or tabbed to.'],
    'scrollable-region-focusable': ['Scroll areas cannot use the keyboard', 'Add tabindex="0" to scrollable areas.'],
    'autocomplete-valid': ['Autofill hints are wrong', 'Use a valid autocomplete value.'],
    'skip-link': ['Skip link is broken', 'Make the skip link point to a real element.'],
    'bypass': ['No way to skip the menu', 'Add a "Skip to content" link.'],
  };
  const AXE_IMPACT = { critical: [12, 9, 'fail'], serious: [8, 7, 'fail'], moderate: [4, 4, 'warn'], minor: [1.5, 1.5, 'warn'] };

  function analyzeAccess(axe) {
    if (!axe) return { score: null, checks: [], passed: 0, unavailable: true };
    let penalty = 0;
    const checks = axe.violations.map((v) => {
      const [pen, impact, status] = AXE_IMPACT[v.impact] || [3, 3, 'warn'];
      penalty += pen * (1 + 0.1 * Math.min(v.count - 1, 9));
      const t = AXE_TEXT[v.id];
      const found = plural(v.count, 'place', 'places') + (v.samples && v.samples[0] ? '. Example: ' + v.samples[0] : '.');
      return mk('Access', v.id, t ? t[0] : v.help, status, found, t ? t[1] : 'Fix the flagged items. Help: ' + v.helpUrl, impact);
    });
    return { score: clamp(100 - penalty), checks, passed: axe.passes };
  }

  // ---------- Safety (best practices) ----------
  function analyzeBest(scan) {
    const sf = scan.safety, h = scan.headers;
    const A = 'Safety';
    const c = [];
    const add = (id, title, weight, status, found, fix, impact) => c.push(mk(A, id, title, status, found, fix, impact, { weight }));
    add('https', 'Uses HTTPS', 3, sf.https ? 'pass' : 'fail', sf.https ? 'The page is secure.' : 'The page uses plain http.', 'Get an SSL certificate (free from Let\'s Encrypt) and move the site to https.', 8);
    add('mixed', 'No insecure files on a secure page', 2, !sf.https ? 'info' : sf.mixed === 0 ? 'pass' : 'fail',
      !sf.https ? 'Not checked because the page is not https.' : sf.mixed === 0 ? 'Nothing insecure found.' : plural(sf.mixed, 'file loads', 'files load') + ' over http.', 'Change those links from http:// to https://.', 7);
    if (h) {
      add('hsts', 'Forces HTTPS (HSTS)', 1, !sf.https ? 'info' : h.hsts ? 'pass' : 'warn', h.hsts ? 'HSTS is on.' : 'No Strict-Transport-Security header.', 'Add the Strict-Transport-Security header on your server.', 3);
      add('csp', 'Blocks unsafe scripts (CSP)', 1.5, h.csp ? 'pass' : 'warn', h.csp ? 'A Content-Security-Policy is set.' : 'No Content-Security-Policy header.', 'Add a Content-Security-Policy header to limit where scripts can come from.', 3);
      add('xcto', 'Stops file type guessing', 1, h.xcto ? 'pass' : 'warn', h.xcto ? 'nosniff is set.' : 'No X-Content-Type-Options header.', 'Add the header X-Content-Type-Options: nosniff.', 2);
      add('frame', 'Cannot be put in a hidden frame', 1, h.xfo || /frame-ancestors/i.test(h.csp) ? 'pass' : 'warn', h.xfo || /frame-ancestors/i.test(h.csp) ? 'Frame protection is on.' : 'Other sites can put your page in a frame.', 'Add X-Frame-Options: SAMEORIGIN or a frame-ancestors rule.', 3);
      add('referrer', 'Controls what links share', 0.5, h.referrer ? 'pass' : 'warn', h.referrer ? 'Referrer-Policy: ' + h.referrer : 'No Referrer-Policy header.', 'Add Referrer-Policy: strict-origin-when-cross-origin.', 1);
    } else add('headers', 'Security headers', 1, 'info', 'We could not read the server headers.', '', 0);
    const modern = /^h2|^h3/.test(sf.protocol || '');
    add('http2', 'Fast connection (HTTP/2 or 3)', 1, !sf.protocol ? 'info' : modern ? 'pass' : 'warn', sf.protocol ? 'Protocol: ' + sf.protocol : 'Unknown.', 'Turn on HTTP/2 or HTTP/3 on your host. Most hosts have a switch for it.', 3);
    add('doctype', 'Page has a doctype', 1, sf.doctype ? 'pass' : 'warn', sf.doctype ? 'Found.' : 'Missing <!doctype html>.', 'Add <!doctype html> as the first line.', 3);
    add('charset', 'Text encoding is set', 1, sf.charset ? 'pass' : 'warn', sf.charset ? 'Found.' : 'No charset.', 'Add <meta charset="utf-8"> in the head.', 3);
    const comp = sf.compression;
    add('compression', 'Text files are compressed', 2, !comp.checked ? 'info' : comp.uncompressedCount === 0 ? 'pass' : 'warn',
      !comp.checked ? 'Not enough data to check.' : comp.uncompressedCount === 0 ? 'Compression is on.' : plural(comp.uncompressedCount, 'file is', 'files are') + ' not compressed.', 'Turn on gzip or Brotli on your server. It can make text files 70% smaller.', 5);
    return { score: scoreChecks(c), checks: c };
  }

  // ---------- Images ----------
  function analyzeImages(scan) {
    const A = 'Images';
    const list = scan.images || [];
    const problems = [];
    let heavy = 0, oversize = 0, oldFormat = 0, noDims = 0, notLazy = 0, wasted = 0;
    list.forEach((im) => {
      const issues = [];
      if (im.bytes > 200 * 1024) { issues.push('Very heavy (' + fmtBytes(im.bytes) + ')'); heavy++; }
      if (im.w > 0 && im.nw > im.w * 2 && im.nw > 600) { issues.push('Much bigger than shown (' + im.nw + 'px file, ' + im.w + 'px shown)'); oversize++; if (im.bytes) wasted += im.bytes * (1 - (im.w * 2) / im.nw); }
      if (/^(jpe?g|png|gif)$/.test(im.ext) && im.bytes > 30 * 1024) { issues.push('Old format (.' + im.ext + ')'); oldFormat++; }
      if (im.w > 0 && !im.hasDims) { issues.push('No width and height set'); noDims++; }
      if (im.belowFold && !im.lazy) { issues.push('Not lazy-loaded'); notLazy++; }
      if (issues.length) problems.push({ url: im.url, bytes: im.bytes, issues });
    });
    problems.sort((a, b) => b.issues.length - a.issues.length || b.bytes - a.bytes);
    const c = [];
    const g = (id, title, n, fix, impact, found) => c.push(mk(A, id, title, n === 0 ? 'pass' : 'warn', n === 0 ? 'None found.' : found, fix, impact));
    g('imgheavy', 'Images are small enough', heavy, 'Compress these images. Aim for under 200 KB each.', 5, plural(heavy, 'image is', 'images are') + ' over 200 KB.');
    g('imgsize', 'Images are the right size', oversize, 'Save images at about 2 times the size they are shown, not bigger.', 4, plural(oversize, 'image is', 'images are') + ' much bigger than needed' + (wasted > 20480 ? ' (about ' + fmtBytes(Math.round(wasted)) + ' wasted).' : '.'));
    g('imgformat', 'Modern image format', oldFormat, 'Convert JPG and PNG images to WebP or AVIF. They are often 30% smaller.', 3, plural(oldFormat, 'image uses', 'images use') + ' an old format.');
    g('imgdims', 'Images keep their space', noDims, 'Add width and height to each img tag so the page does not jump.', 4, plural(noDims, 'image has', 'images have') + ' no width and height.');
    g('imglazy', 'Images below the screen load later', notLazy, 'Add loading="lazy" to images that are further down the page.', 3, plural(notLazy, 'image loads', 'images load') + ' too early.');
    return { checks: c, problems: problems.slice(0, 6), total: list.length };
  }

  // ---------- Heavy scripts and third parties ----------
  const CATS = [['googletagmanager', 'Tag manager'], ['google-analytics', 'Analytics'], ['analytics.google', 'Analytics'], ['hotjar', 'Analytics'], ['clarity.ms', 'Analytics'],
    ['doubleclick', 'Ads'], ['googlesyndication', 'Ads'], ['googleadservices', 'Ads'], ['facebook', 'Social'], ['fbcdn', 'Social'], ['twitter', 'Social'], ['tiktok', 'Social'],
    ['youtube', 'Video'], ['ytimg', 'Video'], ['vimeo', 'Video'], ['fonts.g', 'Fonts'], ['gstatic', 'Google files'], ['cloudflare', 'CDN'], ['jsdelivr', 'CDN'], ['cdnjs', 'CDN'], ['unpkg', 'CDN'],
    ['intercom', 'Chat'], ['tawk', 'Chat'], ['crisp', 'Chat'], ['stripe', 'Payments'], ['paypal', 'Payments']];
  const catOf = (h) => { const hit = CATS.find((c) => h.includes(c[0])); return hit ? hit[1] : 'Other'; };

  function analyzeThird(scan) {
    const t = scan.third, A = 'Scripts';
    const hosts = t.hosts.map((h) => ({ ...h, cat: catOf(h.host) }));
    const totalReq = hosts.reduce((s, h) => s + h.requests, 0);
    const totalMs = hosts.reduce((s, h) => s + h.ms, 0);
    const c = [];
    c.push(mk(A, 'third', 'Few outside services', t.totalHosts <= 5 ? 'pass' : t.totalHosts <= 12 ? 'warn' : 'fail',
      (t.totalHosts === 1 ? '1 outside site loads ' : t.totalHosts + ' outside sites load ') + plural(totalReq, 'file', 'files') + '.', 'Remove outside scripts you do not need (old trackers, extra chat, unused widgets).', 4));
    const bs = t.blockingScripts.length;
    c.push(mk(A, 'blocking', 'Scripts do not block the page', bs === 0 ? 'pass' : 'warn',
      bs === 0 ? 'No blocking scripts in the head.' : plural(bs, 'script blocks', 'scripts block') + ' the page.', 'Add the defer attribute to scripts in the head so the page can show first.', 4));
    c.push(mk(A, 'blockcss', 'Few style files in the head', t.blockingStyles <= 3 ? 'pass' : 'warn', plural(t.blockingStyles, 'style file', 'style files') + ' in the head.', 'Join CSS files into one and keep only what the first screen needs on top.', 2));
    return { checks: c, hosts, totalMs };
  }

  // ---------- Phone friendly ----------
  function analyzePhone(scan) {
    const p = scan.phone, A = 'Phone';
    const c = [];
    const add = (id, title, weight, status, found, fix, impact) => c.push(mk(A, id, title, status, found, fix, impact, { weight }));
    add('overflow', 'No side-scrolling', 2, p.overflow ? 'fail' : 'pass', p.overflow ? 'The page is wider than the screen.' : 'The page fits the screen.', 'Find the element that is too wide and use max-width: 100%.', 6);
    const tapPct = p.tapTotal ? p.tapSmall / p.tapTotal : 0;
    add('tap', 'Buttons are easy to tap', 2, !p.tapTotal ? 'info' : tapPct === 0 ? 'pass' : tapPct < 0.25 ? 'warn' : 'fail',
      !p.tapTotal ? 'No buttons found.' : p.tapSmall + ' of ' + p.tapTotal + ' buttons and links are smaller than 24px' + (p.tapExamples.length ? ' (for example: ' + p.tapExamples.join(', ') + ').' : '.'), 'Make buttons and links at least 24 by 24 pixels, ideally 44.', 4);
    const smallPct = p.textChars ? p.smallChars / p.textChars : 0;
    add('font', 'Text is big enough', 2, !p.textChars ? 'info' : smallPct < 0.1 ? 'pass' : smallPct < 0.4 ? 'warn' : 'fail',
      Math.round(smallPct * 100) + '% of the text is smaller than 12px.', 'Use at least 14px for normal text.', 4);
    return { checks: c, score: scoreChecks(c), width: p.vw, note: 'Measured at your current window width (' + p.vw + ' px). To test a phone, press F12 and use the phone icon, then check again.' };
  }

  // ---------- Reading level ----------
  const STOP = new Set('the and for are but not you all any can had her was one our out has have this that with from they will would there their what about which when your said each she how its who been than them then these some into more other also were just like over such only very here make made many most much must should could even those both being after before because'.split(' '));
  function syllables(word) {
    let w = word.toLowerCase().replace(/[^a-z]/g, '');
    if (!w) return 0;
    if (w.length <= 3) return 1;
    w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
    const m = w.match(/[aeiouy]{1,2}/g);
    return m ? m.length : 1;
  }
  function analyzeReading(scan) {
    const text = scan.readingLines || '';
    const words = text.split(/\s+/).filter((w) => /[a-z]/i.test(w));
    const letters = (text.match(/[a-z]/gi) || []).length;
    const nonLatin = (text.match(/[^\x00-\x7F]/g) || []).length;
    if (words.length < 100 || letters === 0 || nonLatin / Math.max(1, text.length) > 0.15) {
      return { available: false, note: words.length < 100 ? 'Not enough text to measure (needs about 100 words).' : 'This tool measures English text only.' };
    }
    const sentences = Math.max(1, text.split(/[.!?]+(?:\s|$)|\n/).filter((s) => s.trim().split(/\s+/).length >= 3).length);
    const syl = words.reduce((s, w) => s + syllables(w), 0);
    const wps = words.length / sentences, spw = syl / words.length;
    const ease = Math.round(206.835 - 1.015 * wps - 84.6 * spw);
    const grade = Math.max(1, Math.round(0.39 * wps + 11.8 * spw - 15.59));
    const label = ease >= 80 ? 'Easy to read' : ease >= 60 ? 'Plain English' : ease >= 50 ? 'A bit hard' : ease >= 30 ? 'Hard to read' : 'Very hard to read';
    const counts = {};
    words.forEach((w) => { const k = w.toLowerCase().replace(/[^a-z]/g, ''); if (k.length >= 4 && !STOP.has(k)) counts[k] = (counts[k] || 0) + 1; });
    const keywords = Object.entries(counts).filter((e) => e[1] >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8).map((e) => ({ word: e[0], count: e[1] }));
    const status = ease >= 60 ? 'pass' : ease >= 40 ? 'warn' : 'fail';
    return {
      available: true, ease, grade, label, words: words.length, sentences, wordsPerSentence: Math.round(wps * 10) / 10, keywords,
      check: mk('Reading', 'reading', 'Text is easy to read', status, label + '. Score ' + ease + ' (school grade about ' + grade + '). Sentences average ' + Math.round(wps) + ' words.', 'Use shorter sentences and simpler words. Aim for a score of 60 or more.', 2),
    };
  }

  // ---------- Share preview ----------
  function analyzeShare(scan) {
    const s = scan.seo;
    let host = '';
    try { host = new URL(scan.url).hostname; } catch (e) {}
    return {
      title: s.og.title || s.title, description: s.og.description || s.description, image: s.og.image, site: s.og.siteName || host,
      usingOg: !!(s.og.title || s.og.description || s.og.image),
    };
  }

  // ---------- Fix these first ----------
  function fixFirst(parts, limit = 5) {
    const all = [];
    const take = (arr) => (arr || []).forEach((x) => all.push(x));
    take(parts.speed.metrics.map((m) => ({ ...m, title: m.label + ' ' + m.value, fix: m.tip })));
    take(parts.size.map((m) => ({ ...m, title: m.label + ': ' + m.value, fix: m.tip })));
    [parts.indexing.checks, parts.seo.checks, parts.access.checks, parts.best.checks, parts.images.checks, parts.third.checks, parts.phone.checks].forEach(take);
    if (parts.reading.available) all.push(parts.reading.check);
    const bad = new Set(['fail', 'bad']), meh = new Set(['warn', 'ok']);
    return all
      .filter((x) => (bad.has(x.status) || meh.has(x.status)) && x.fix && x.impact)
      .map((x) => ({ area: x.area, title: x.title, fix: x.fix, status: bad.has(x.status) ? 'fail' : 'warn', rank: x.impact * (bad.has(x.status) ? 1 : 0.5) }))
      .sort((a, b) => b.rank - a.rank)
      .slice(0, limit);
  }

  function analyzeAll(scan, axe) {
    const speed = analyzeSpeed(scan);
    const indexing = analyzeIndexing(scan);
    const seo = analyzeSeo(scan);
    const access = analyzeAccess(axe);
    const best = analyzeBest(scan);
    const images = analyzeImages(scan);
    const third = analyzeThird(scan);
    const phone = analyzePhone(scan);
    const reading = analyzeReading(scan);
    const size = analyzeSize(scan);
    const subs = { speed: speed.score, google: indexing.score, seo: seo.score, access: access.score, best: best.score };
    const nums = Object.values(subs).filter((x) => x != null);
    return {
      v: 2, url: scan.url, title: scan.title, scannedAt: scan.scannedAt,
      speed, size, indexing, seo, access, best, images, third, phone, reading, share: analyzeShare(scan),
      heaviest: scan.size.heaviest.filter((h) => h.size > 0),
      fixFirst: fixFirst({ speed, size, indexing, seo, access, best, images, third, phone, reading }),
      subs, overall: nums.length ? clamp(nums.reduce((a, b) => a + b, 0) / nums.length) : 0,
    };
  }

  // ---------- Compare with earlier checks of the same page ----------
  const urlKey = (u) => { try { const x = new URL(u); return x.origin + x.pathname.replace(/\/+$/, ''); } catch (e) { return u; } };
  function compareWith(rep, history) {
    const key = urlKey(rep.url);
    const prev = (history || []).filter((h) => h.type === 'Quick Check' && urlKey(h.url) === key).sort((a, b) => b.createdAt - a.createdAt);
    if (!prev.length) return null;
    const trend = prev.slice(0, 9).reverse().map((h) => h.score).concat([rep.overall]);
    const last = prev[0];
    const subsDelta = {};
    Object.keys(rep.subs).forEach((k) => { if (last.subs && last.subs[k] != null && rep.subs[k] != null) subsDelta[k] = rep.subs[k] - last.subs[k]; });
    return { delta: rep.overall - last.score, since: last.createdAt, trend, subsDelta };
  }

  function summaryText(rep) {
    const s = rep.subs, f = (v) => (v == null ? '–' : v);
    const lines = [
      'PageLens report: ' + (rep.title || rep.url), rep.url, new Date(rep.scannedAt).toLocaleString(), '',
      'Overall ' + rep.overall + ' | Speed ' + f(s.speed) + ' | Google listing ' + f(s.google) + ' | SEO ' + f(s.seo) + ' | Accessibility ' + f(s.access) + ' | Safety ' + f(s.best),
    ];
    if (rep.compare) lines.push('Since last check: ' + (rep.compare.delta >= 0 ? '+' : '') + rep.compare.delta);
    if (rep.fixFirst.length) {
      lines.push('', 'Fix these first:');
      rep.fixFirst.forEach((x, i) => lines.push((i + 1) + '. [' + x.area + '] ' + x.title + ' — ' + x.fix));
    }
    return lines.join('\n');
  }

  return { analyzeAll, analyzeSpeed, analyzeIndexing, analyzeSeo, analyzeAccess, analyzeBest, analyzeImages, analyzeReading, robotsAllows, scoreMetric, band, fmtBytes, fmtMs, compareWith, summaryText, urlKey, syllables };
})();

if (typeof module !== 'undefined') module.exports = PL;
