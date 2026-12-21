// Draws the Phase 2 screens: Google test, similar sites, rivals table.
// (el, gauge, row, section, metricRow come from render.js)

function renderPsi(a, root, onCopy) {
  root.textContent = '';
  const hero = el('div', 'card');
  const g = el('div', 'gauges');
  g.append(gauge(a.scores.performance, 'Speed', 60), gauge(a.scores.accessibility, 'Access', 60), gauge(a.scores.best, 'Best practice', 60), gauge(a.scores.seo, 'SEO', 60));
  hero.appendChild(g);
  hero.appendChild(el('div', 'legend', 'Tested by Google Lighthouse on ' + (a.strategy === 'desktop' ? 'a computer' : 'a phone') + ' · 0–49 poor · 50–89 needs work · 90–100 good'));
  root.appendChild(hero);

  if (a.opps.length) {
    const ff = el('div', 'card fixfirst');
    ff.appendChild(el('div', 'ff-title', 'Google says: fix these first'));
    a.opps.slice(0, 5).forEach((o, i) => {
      const item = el('div', 'ff-item');
      const head = el('div', 'ff-head');
      head.appendChild(el('span', 'ff-num', String(i + 1)));
      head.appendChild(el('span', 'ff-text', o.title));
      item.appendChild(head);
      if (o.saving) item.appendChild(el('div', 'ff-save', o.saving.charAt(0).toUpperCase() + o.saving.slice(1)));
      item.appendChild(el('div', 'ff-fix', o.fix));
      ff.appendChild(item);
    });
    root.appendChild(ff);
  }

  const lab = section('Speed test results', a.scores.performance, 'Made by Google on a test device. Stable and easy to compare.', true);
  a.lab.forEach((m) => lab.body.appendChild(metricRow(m)));
  root.appendChild(lab.d);

  const fd = section('What real visitors see', null, a.field ? (a.field.scope === 'page' ? 'From real Chrome users on this page (last 28 days).' : 'Not enough visits on this page, so this is for your whole website (last 28 days).') : '', true);
  if (!a.field) fd.body.appendChild(el('div', 'muted', 'Google does not have enough real visitors yet to share data. This is common for new or small websites.'));
  else a.field.rows.forEach((m) => fd.body.appendChild(row(m.status, m.label, m.tech, m.value, '', '')));
  root.appendChild(fd.d);

  if (a.opps.length > 5) {
    const more = section('More things to improve', null, '', false);
    a.opps.slice(5).forEach((o) => more.body.appendChild(row('warn', o.title, '', '', o.saving, o.fix)));
    root.appendChild(more.d);
  }
  if (a.warnings.length) root.appendChild(el('div', 'muted small', 'Google note: ' + a.warnings.join(' ')));
  const bar = el('div', 'btn-row action-bar');
  const copy = el('button', 'soft-btn', 'Copy summary');
  copy.type = 'button';
  copy.addEventListener('click', () => onCopy(copy));
  bar.appendChild(copy);
  root.appendChild(bar);
  root.appendChild(el('div', 'muted small foot', 'Tested ' + (a.fetchedAt ? new Date(a.fetchedAt).toLocaleString() : 'just now') + '. Results can change a little each time.'));
}

function renderSimilar(results, root, onPeek) {
  root.textContent = '';
  if (!results.length) { root.appendChild(el('div', 'card muted', 'No similar websites found. Try a page with more text.')); return; }
  root.appendChild(el('div', 'muted small0', results.length + ' websites like this one'));
  results.forEach((r) => {
    const card = el('div', 'card sim-card');
    card.appendChild(el('div', 'sim-title', r.title));
    card.appendChild(el('div', 'muted small0 sim-host', r.host));
    if (r.snippet) card.appendChild(el('div', 'muted sim-snip', r.snippet));
    const btns = el('div', 'btn-row');
    const open = el('button', 'soft-btn', 'Open');
    open.type = 'button';
    open.addEventListener('click', () => chrome.tabs.create({ url: r.url }));
    const peek = el('button', 'soft-btn', 'Quick look');
    peek.type = 'button';
    const out = el('div', 'peek-out');
    peek.addEventListener('click', () => onPeek(r, peek, out));
    btns.append(open, peek);
    card.append(btns, out);
    root.appendChild(card);
  });
}

function renderPeek(p, out) {
  out.textContent = '';
  const seo = p.seo, sc = PL.analyzeSeo({ seo });
  const items = [
    ['SEO basics score', String(sc.score), PL.band(sc.score)],
    ['Title length', seo.title.length + ' letters', seo.title.length >= 30 && seo.title.length <= 65 ? 'good' : 'ok'],
    ['Description length', seo.description.length + ' letters', seo.description.length >= 70 && seo.description.length <= 160 ? 'good' : 'ok'],
    ['Words on page', String(seo.words), seo.words >= 300 ? 'good' : 'ok'],
    ['Structured data', seo.schemaTypes.length || seo.hasMicrodata ? 'Yes' : 'No', seo.schemaTypes.length || seo.hasMicrodata ? 'good' : 'ok'],
    ['Share tags', seo.og.title && seo.og.description && seo.og.image ? 'Full' : 'Partly', seo.og.title && seo.og.description && seo.og.image ? 'good' : 'ok'],
    ['Page answers in', PL.fmtMs(p.fetchMs), 'info'],
  ];
  items.forEach((it) => out.appendChild(row(it[2] === 'info' ? 'info' : it[2] === 'good' ? 'good' : 'ok', it[0], '', it[1], '', '')));
  out.appendChild(el('div', 'muted small0', 'Basic facts read from the page. "Page answers in" is measured from our server, not from your browser.'));
}

function renderCompare(rows, insights, root) {
  root.textContent = '';
  const best = (key, low) => {
    const v = rows.map((r) => r[key]).filter((x) => x != null);
    if (!v.length) return null;
    return low ? Math.min(...v) : Math.max(...v);
  };
  const cols = [
    { key: 'perf', label: 'Speed score', fmt: (v) => v, low: false },
    { key: 'lcp', label: 'Main content', fmt: (v) => PL.fmtMs(v), low: true },
    { key: 'tbt', label: 'Frozen for', fmt: (v) => PL.fmtMs(v), low: true },
    { key: 'cls', label: 'Page jumps', fmt: (v) => v.toFixed(2), low: true },
    { key: 'bytes', label: 'Page size', fmt: (v) => P2.fmtMB(v), low: true },
    { key: 'seo', label: 'SEO basics', fmt: (v) => v, low: false },
    { key: 'words', label: 'Words', fmt: (v) => v, low: false },
    { key: 'titleLen', label: 'Title letters', fmt: (v) => v, low: null },
    { key: 'descLen', label: 'Description letters', fmt: (v) => v, low: null },
    { key: 'schema', label: 'Structured data', fmt: (v) => (v ? 'Yes' : 'No'), low: null },
    { key: 'share', label: 'Share tags', fmt: (v) => (v ? 'Full' : 'Missing'), low: null },
  ];
  if (insights.length) {
    const card = el('div', 'card fixfirst');
    card.appendChild(el('div', 'ff-title', 'What this means for you'));
    insights.forEach((i) => {
      const line = el('div', 'ins ' + i.status);
      line.appendChild(el('span', 'dot ' + (i.status === 'good' ? 'good' : i.status === 'bad' ? 'bad' : 'ok'), i.status === 'good' ? '✓' : i.status === 'bad' ? '✕' : '▲'));
      line.appendChild(el('span', 'ins-text', i.text));
      card.appendChild(line);
    });
    root.appendChild(card);
  }
  const wrap = el('div', 'cmp-wrap');
  const table = el('table', 'cmp');
  const head = el('tr');
  head.appendChild(el('th', 'cmp-first', ''));
  rows.forEach((r) => { const th = el('th', r.isMe ? 'me' : '', r.isMe ? 'You' : r.host); th.title = r.name; head.appendChild(th); });
  table.appendChild(head);
  cols.forEach((c) => {
    const tr = el('tr');
    tr.appendChild(el('td', 'cmp-first', c.label));
    const b = c.low === null ? null : best(c.key, c.low);
    rows.forEach((r) => {
      const v = r[c.key];
      const td = el('td', (r.isMe ? 'me ' : '') + (b != null && v === b && rows.filter((x) => x[c.key] === b).length < rows.length ? 'win' : ''), v == null ? '—' : String(c.fmt(v)));
      tr.appendChild(td);
    });
    table.appendChild(tr);
  });
  wrap.appendChild(table);
  const card = el('div', 'card cmp-card');
  card.appendChild(wrap);
  card.appendChild(el('div', 'muted small0', 'Green = best in that row. Speed uses Google phone tests. Other facts are read from each page by our server.'));
  root.appendChild(card);
}
