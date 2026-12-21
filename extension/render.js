// Draws a report. Used by the panel and by the printable report page.

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON = { good: '●', pass: '✓', ok: '▲', warn: '▲', bad: '✕', fail: '✕', info: 'i' };
const TONE = { good: 'good', pass: 'good', ok: 'ok', warn: 'ok', bad: 'bad', fail: 'bad', info: 'info' };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function svgEl(tag, attrs) {
  const n = document.createElementNS(SVG_NS, tag);
  Object.keys(attrs || {}).forEach((k) => n.setAttribute(k, attrs[k]));
  return n;
}

function gauge(score, label, size = 54) {
  const wrap = el('div', 'gauge ' + PL.band(score ?? 0));
  wrap.style.width = wrap.style.height = size + 'px';
  const r = 26, c = 2 * Math.PI * r;
  const svg = svgEl('svg', { viewBox: '0 0 64 64', width: size, height: size });
  svg.appendChild(svgEl('circle', { cx: 32, cy: 32, r, class: 'g-track' }));
  svg.appendChild(svgEl('circle', { cx: 32, cy: 32, r, class: 'g-arc', 'stroke-dasharray': ((score ?? 0) / 100) * c + ' ' + c, transform: 'rotate(-90 32 32)' }));
  wrap.appendChild(svg);
  const num = el('div', 'g-num', score == null ? '–' : String(score));
  num.style.fontSize = Math.round(size * 0.3) + 'px';
  wrap.appendChild(num);
  const box = el('div', 'gauge-box');
  box.append(wrap, el('div', 'gauge-label', label));
  return box;
}

function sparkline(values, w = 90, h = 26) {
  const svg = svgEl('svg', { viewBox: '0 0 ' + w + ' ' + h, width: w, height: h, class: 'spark' });
  const max = Math.max(...values, 100), min = Math.min(...values, 0);
  const pts = values.map((v, i) => [values.length === 1 ? w / 2 : 3 + (i * (w - 6)) / (values.length - 1), h - 3 - ((v - min) / (max - min || 1)) * (h - 6)]);
  svg.appendChild(svgEl('polyline', { points: pts.map((p) => p.join(',')).join(' '), fill: 'none', stroke: '#6b1228', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
  const last = pts[pts.length - 1];
  svg.appendChild(svgEl('circle', { cx: last[0], cy: last[1], r: 3, fill: '#6b1228' }));
  return svg;
}

function row(status, title, tech, value, found, fix) {
  const r = el('div', 'row');
  const top = el('div', 'row-top');
  top.appendChild(el('span', 'dot ' + TONE[status], ICON[status]));
  const name = el('span', 'row-name', title);
  if (tech) name.appendChild(el('span', 'tech', ' ' + tech));
  top.appendChild(name);
  if (value) top.appendChild(el('span', 'row-val ' + TONE[status], value));
  r.appendChild(top);
  if (found) r.appendChild(el('div', 'row-found', found));
  if (fix) r.appendChild(el('div', 'row-fix', 'How to fix: ' + fix));
  return r;
}
const checkRow = (c) => row(c.status, c.title, '', '', c.found, c.fix);
const metricRow = (m) => row(m.status, m.label, m.tech, m.value, '', m.tip);

function section(title, score, summary, open) {
  const d = el('details', 'card sect');
  if (open) d.open = true;
  const s = el('summary');
  s.appendChild(el('span', 'sect-title', title));
  if (score != null) s.appendChild(el('span', 'sect-score ' + PL.band(score), String(score)));
  d.appendChild(s);
  if (summary) d.appendChild(el('div', 'sect-sum', summary));
  const body = el('div', 'sect-body');
  d.appendChild(body);
  return { d, body };
}
function sortChecks(list) {
  const order = { fail: 0, bad: 0, warn: 1, ok: 1, info: 2, pass: 3, good: 3 };
  return list.slice().sort((a, b) => order[a.status] - order[b.status]);
}
function shortName(url) {
  const n = String(url).split('?')[0].split('/').filter(Boolean).pop() || url;
  return n.length > 38 ? n.slice(0, 35) + '…' : n;
}
const plural1 = (n) => n + (n === 1 ? ' file' : ' files');
function listLine(left, right, title) {
  const line = el('div', 'heavy-row');
  line.appendChild(el('span', 'heavy-name', left));
  line.appendChild(el('span', 'heavy-size', right));
  if (title) line.title = title;
  return line;
}

// opts: { open: true (open every section), siteSearch: fn(url), linkCheck: fn(button, outputBox) }
function renderReport(rep, root, opts = {}) {
  root.textContent = '';
  const all = !!opts.open;

  // Scores
  const hero = el('div', 'card');
  const g = el('div', 'gauges');
  g.append(gauge(rep.subs.speed, 'Speed'), gauge(rep.subs.google, 'Listing'), gauge(rep.subs.seo, 'SEO'), gauge(rep.subs.access, 'Access'), gauge(rep.subs.best, 'Safety'));
  hero.appendChild(g);
  hero.appendChild(el('div', 'legend', '0–49 poor · 50–89 needs work · 90–100 good'));
  if (rep.access.unavailable) hero.appendChild(el('div', 'legend', 'The accessibility test could not run on this page.'));
  if (rep.compare) {
    const d = rep.compare.delta;
    const cmp = el('div', 'compare');
    const txt = el('div', 'compare-txt');
    txt.appendChild(el('strong', d > 0 ? 'good-t' : d < 0 ? 'bad-t' : '', (d > 0 ? '▲ +' : d < 0 ? '▼ ' : '= ') + d + ' overall'));
    txt.appendChild(el('div', 'muted small0', 'since ' + new Date(rep.compare.since).toLocaleString() + ' (now ' + rep.overall + ')'));
    cmp.appendChild(txt);
    if (rep.compare.trend.length > 1) cmp.appendChild(sparkline(rep.compare.trend));
    hero.appendChild(cmp);
  }
  root.appendChild(hero);

  // Fix these first
  const ff = el('div', 'card fixfirst');
  ff.appendChild(el('div', 'ff-title', 'Fix these first'));
  if (!rep.fixFirst.length) ff.appendChild(el('div', 'muted', 'Nice work. Nothing big to fix on this page.'));
  rep.fixFirst.forEach((x, i) => {
    const item = el('div', 'ff-item');
    const head = el('div', 'ff-head');
    head.appendChild(el('span', 'ff-num', String(i + 1)));
    head.appendChild(el('span', 'ff-text', x.title));
    head.appendChild(el('span', 'chip ' + (x.status === 'fail' ? 'chip-bad' : 'chip-ok'), x.area));
    item.appendChild(head);
    item.appendChild(el('div', 'ff-fix', x.fix));
    ff.appendChild(item);
  });
  root.appendChild(ff);

  // Speed
  const sp = section('How fast it loads', rep.subs.speed, 'Measured in your own Chrome, on your own internet.', true);
  rep.speed.metrics.forEach((m) => sp.body.appendChild(metricRow(m)));
  root.appendChild(sp.d);

  // Memory and size
  const mem = section('Memory and size', null, 'Chrome does not let extensions read full tab RAM, so this is an estimate. For exact RAM press Shift+Esc to open Chrome Task Manager.', true);
  rep.size.forEach((m) => mem.body.appendChild(metricRow(m)));
  if (rep.heaviest.length) {
    const h = el('div', 'heavy');
    h.appendChild(el('div', 'heavy-title', 'Heaviest files'));
    rep.heaviest.forEach((f) => h.appendChild(listLine(shortName(f.url), PL.fmtBytes(f.size), f.url)));
    mem.body.appendChild(h);
  }
  root.appendChild(mem.d);

  // Google listing
  const ix = section('Can Google list this page?', rep.subs.google, rep.indexing.headline, all || rep.indexing.blocked);
  sortChecks(rep.indexing.checks).forEach((c) => ix.body.appendChild(checkRow(c)));
  if (opts.siteSearch) {
    const b = el('button', 'soft-btn full', 'Is it already in Google? Search site: link');
    b.type = 'button';
    b.addEventListener('click', () => opts.siteSearch(rep.url));
    ix.body.appendChild(b);
  }
  ix.body.appendChild(el('div', 'muted small', 'We can check if the page is allowed in Google. Only Google can say if it is already listed. If the search shows no result, the page is not listed yet.'));
  root.appendChild(ix.d);

  // SEO
  const se = section('SEO basics', rep.subs.seo, '', all);
  sortChecks(rep.seo.checks).forEach((c) => se.body.appendChild(checkRow(c)));
  if (opts.linkCheck) {
    const b = el('button', 'soft-btn full', 'Check for broken links');
    b.type = 'button';
    const out = el('div', 'link-out');
    b.addEventListener('click', () => opts.linkCheck(b, out));
    se.body.append(b, out);
  }
  root.appendChild(se.d);

  // Accessibility
  const ac = section('Accessibility', rep.subs.access, rep.access.unavailable ? 'The test could not run on this page.' : rep.access.passed + ' checks passed. Tested with axe-core.', all || (rep.subs.access != null && rep.subs.access < 90));
  if (!rep.access.checks.length && !rep.access.unavailable) ac.body.appendChild(row('pass', 'No problems found', '', '', 'Automatic tests cannot find everything. Also try using the page with only a keyboard.', ''));
  sortChecks(rep.access.checks).forEach((c) => ac.body.appendChild(checkRow(c)));
  root.appendChild(ac.d);

  // Safety
  const sf = section('Safety and best practice', rep.subs.best, '', all);
  sortChecks(rep.best.checks).forEach((c) => sf.body.appendChild(checkRow(c)));
  root.appendChild(sf.d);

  // Images
  const im = section('Images', null, rep.images.total + ' images found.', all);
  sortChecks(rep.images.checks).forEach((c) => im.body.appendChild(checkRow(c)));
  if (rep.images.problems.length) {
    const h = el('div', 'heavy');
    h.appendChild(el('div', 'heavy-title', 'Images to fix'));
    rep.images.problems.forEach((p) => {
      h.appendChild(listLine(shortName(p.url), p.bytes ? PL.fmtBytes(p.bytes) : '', p.url));
      h.appendChild(el('div', 'row-found tight', p.issues.join(' · ')));
    });
    im.body.appendChild(h);
  }
  root.appendChild(im.d);

  // Scripts and outside services
  const th = section('Scripts and outside services', null, '', all);
  rep.third.checks.forEach((c) => th.body.appendChild(checkRow(c)));
  if (rep.third.hosts.length) {
    const h = el('div', 'heavy');
    h.appendChild(el('div', 'heavy-title', 'Outside sites this page calls'));
    rep.third.hosts.slice(0, 8).forEach((x) => h.appendChild(listLine(x.host + ' · ' + x.cat, plural1(x.requests) + (x.bytes ? ' · ' + PL.fmtBytes(x.bytes) : ''), x.host)));
    th.body.appendChild(h);
  }
  root.appendChild(th.d);

  // Phone
  const ph = section('Phone friendly', rep.phone.score, rep.phone.note, all);
  rep.phone.checks.forEach((c) => ph.body.appendChild(checkRow(c)));
  root.appendChild(ph.d);

  // Reading
  const rd = section('Reading level', null, '', all);
  if (!rep.reading.available) rd.body.appendChild(el('div', 'muted', rep.reading.note));
  else {
    rd.body.appendChild(checkRow(rep.reading.check));
    if (rep.reading.keywords.length) {
      rd.body.appendChild(el('div', 'heavy-title kw-title', 'Most used words'));
      const chips = el('div', 'chips');
      rep.reading.keywords.forEach((k) => chips.appendChild(el('span', 'chip chip-soft', k.word + ' · ' + k.count)));
      rd.body.appendChild(chips);
    }
  }
  root.appendChild(rd.d);

  // Share preview
  const sh = section('How it looks when shared', null, rep.share.usingOg ? 'This is how WhatsApp or Facebook can show your link.' : 'No share tags found, so apps will guess. Add og:title, og:description and og:image.', all);
  const card = el('div', 'share-card');
  if (rep.share.image) {
    const img = el('img', 'share-img');
    img.src = rep.share.image;
    img.alt = '';
    img.addEventListener('error', () => { img.replaceWith(el('div', 'share-img share-none', 'Image could not load')); });
    card.appendChild(img);
  } else card.appendChild(el('div', 'share-img share-none', 'No share image'));
  const meta = el('div', 'share-meta');
  meta.appendChild(el('div', 'share-site', (rep.share.site || '').toUpperCase()));
  meta.appendChild(el('div', 'share-title', (rep.share.title || 'No title').slice(0, 90)));
  meta.appendChild(el('div', 'share-desc', (rep.share.description || '').slice(0, 140)));
  card.appendChild(meta);
  sh.body.appendChild(card);
  root.appendChild(sh.d);

  root.appendChild(el('div', 'muted small foot', 'These are real numbers from your browser. They can differ from Google PageSpeed Insights, which tests on Google servers.'));
}
