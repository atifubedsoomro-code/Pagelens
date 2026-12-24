const DEFAULT_ORIGIN = 'https://pagelens-sigma.vercel.app';

// ---------- small helpers (el, gauge, row... come from render.js) ----------
function toneClass(score) { return score >= 78 ? 'emerald' : score >= 58 ? 'amber' : 'crimson'; }
function showError(msg) {
  const box = document.getElementById('error-box');
  box.textContent = msg || '';
  box.classList.toggle('hidden', !msg);
}
function getOrigin() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['apiOrigin'], (res) => resolve((res.apiOrigin || DEFAULT_ORIGIN).replace(/\/+$/, '')));
  });
}
function getHistory() {
  return new Promise((resolve) => chrome.storage.local.get(['history'], (res) => resolve(Array.isArray(res.history) ? res.history : [])));
}
async function saveToHistory(entry) {
  const list = await getHistory();
  list.unshift(entry);
  chrome.storage.local.set({ history: list.slice(0, 60) });
}
let forcedTabId = null; // set when the user types a website; cleared when they switch tabs
async function activeTab() {
  let tab = null;
  if (forcedTabId != null) { try { tab = await chrome.tabs.get(forcedTabId); } catch (e) { forcedTabId = null; } }
  if (!tab) {
    [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tab || !/^https?:/i.test(tab.url || tab.pendingUrl || '')) { const [t2] = await chrome.tabs.query({ active: true, currentWindow: true }); if (t2) tab = t2; }
  }
  if (!tab || !tab.id) throw new Error('No active browser tab found. Type a website in the box above and press Open & check.');
  const url = tab.url || tab.pendingUrl || '';
  if (!/^https?:\/\//i.test(url)) throw new Error('This tab is not a website. Open a website, or type one in the box above and press Open & check.');
  if (!tab.url) tab = { ...tab, url };
  return tab;
}
// Runs a function (or injects files) inside the page. If Chrome has not given access yet, asks the user once.
async function runInTab(tab, spec) {
  const target = { tabId: tab.id };
  const run = async () => {
    const opts = typeof spec === 'function' ? { target, func: spec, world: 'MAIN' } : { target, files: spec.files, world: 'MAIN' };
    return (await chrome.scripting.executeScript(opts))[0].result;
  };
  try { return await run(); } catch (e) {
    const ok = await chrome.permissions.request({ origins: [new URL(tab.url).origin + '/*'] });
    if (!ok) throw new Error('Please allow access to this website so PageLens can check it.');
    return await run();
  }
}
let busyCount = 0;
function busy(btn, on, text, idle) {
  btn.disabled = on; btn.textContent = on ? text : idle;
  btn.classList.toggle('loading', on);
  busyCount = Math.max(0, busyCount + (on ? 1 : -1));
  const bar = document.getElementById('loadbar');
  if (bar) bar.classList.toggle('on', busyCount > 0);
}
// Reads a server answer safely (a crashed server sends plain text, not JSON).
async function readJson(res) {
  const t = await res.text();
  try { return JSON.parse(t); } catch (e) { return { error: 'The PageLens AI server had a problem (' + res.status + '). Please try again in a minute.' }; }
}

// ---------- Quick Check ----------
let lastReport = null;

async function linkCheck(btn, out) {
  busy(btn, true, 'Checking links...', 'Check for broken links');
  out.textContent = '';
  try {
    const tab = await activeTab();
    const r = await runInTab(tab, linkScan);
    out.appendChild(row(r.broken.length ? 'fail' : 'pass', r.broken.length ? r.broken.length + ' broken link(s)' : 'No broken links found', '', '', 'Checked ' + r.checked + ' of ' + r.totalFound + ' links on this site.', ''));
    r.broken.slice(0, 8).forEach((b) => out.appendChild(el('div', 'row-fix', (b.status || 'No reply') + ' — ' + b.url)));
  } catch (e) { showError(e.message || 'Link check failed.'); }
  busy(btn, false, '', 'Check for broken links');
}

function showReport(rep) {
  lastReport = rep;
  const root = document.getElementById('check-results');
  renderReport(rep, root, {
    siteSearch: (url) => chrome.tabs.create({ url: 'https://www.google.com/search?q=' + encodeURIComponent('site:' + url.split('#')[0]) }),
    linkCheck,
  });
  const bar = el('div', 'btn-row action-bar');
  const copy = el('button', 'soft-btn', 'Copy summary');
  copy.type = 'button';
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(PL.summaryText(rep)); copy.textContent = 'Copied ✓'; } catch (e) { copy.textContent = 'Could not copy'; }
    setTimeout(() => { copy.textContent = 'Copy summary'; }, 1800);
  });
  const pdf = el('button', 'soft-btn', 'Save as PDF');
  pdf.type = 'button';
  pdf.addEventListener('click', () => chrome.storage.local.set({ lastReport: rep }, () => chrome.tabs.create({ url: chrome.runtime.getURL('report.html') })));
  bar.append(copy, pdf);
  root.insertBefore(bar, root.children[1] || null);
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function runCheck(reload) {
  const btn = document.getElementById('check-btn');
  const btn2 = document.getElementById('recheck-btn');
  showError('');
  btn.disabled = btn2.disabled = true;
  btn.textContent = reload ? 'Reloading page...' : 'Checking...';
  try {
    const tab = await activeTab();
    if (reload) {
      await new Promise((resolve) => {
        const done = () => { chrome.tabs.onUpdated.removeListener(listener); resolve(); };
        const listener = (id, info) => { if (id === tab.id && info.status === 'complete') done(); };
        chrome.tabs.onUpdated.addListener(listener);
        setTimeout(done, 30000);
        chrome.tabs.reload(tab.id, { bypassCache: true });
      });
      btn.textContent = 'Measuring...';
      await new Promise((r) => setTimeout(r, 2500));
    }
    const scan = await runInTab(tab, pageScan);
    btn.textContent = 'Testing accessibility...';
    let axe = null;
    try {
      await runInTab(tab, { files: ['axe.min.js'] });
      axe = await withTimeout(runInTab(tab, axeScan), 25000);
    } catch (e) { axe = null; }
    const rep = PL.analyzeAll(scan, axe);
    const history = await getHistory();
    rep.compare = PL.compareWith(rep, history);
    showReport(rep);
    chrome.storage.local.set({ lastReport: rep });
    saveToHistory({ id: 'qc-' + Date.now(), type: 'Quick Check', title: rep.title, url: rep.url, score: rep.overall, subs: rep.subs, createdAt: Date.now() });
  } catch (err) {
    showError(err && err.message ? err.message : 'Check failed.');
  } finally {
    btn.disabled = btn2.disabled = false;
    btn.textContent = 'Check this page';
  }
}

// ---------- AI Review (server) ----------
function renderAudit(data) {
  const root = document.getElementById('grade-results');
  root.textContent = '';
  const hero = el('div', 'card');
  const r = el('div', 'overall-row');
  r.appendChild(el('span', 'grade-big ' + toneClass(data.overallScore), data.overallGrade));
  r.appendChild(el('span', 'mono ' + toneClass(data.overallScore), data.overallScore + ' / 100'));
  hero.appendChild(r);
  hero.appendChild(el('div', '', data.verdictTitle));
  hero.appendChild(el('div', 'muted', data.executiveSummary));
  root.appendChild(hero);

  const dials = el('div', 'dials');
  ['uiux', 'practicality', 'aesthetics', 'performance', 'accessibility'].forEach((id) => {
    const p = data.pillars[id];
    const d = el('div', 'dial');
    d.appendChild(el('div', 'dial-val ' + toneClass(p.score), String(p.score)));
    d.appendChild(el('div', 'dial-label', p.shortName));
    dials.appendChild(d);
  });
  root.appendChild(dials);

  const wins = el('div', 'card');
  wins.appendChild(el('strong', '', 'Top Fixes'));
  (data.quickWins || []).slice(0, 4).forEach((w) => wins.appendChild(el('div', 'finding muted', '• ' + w)));
  root.appendChild(wins);
}

function renderOriginality(report) {
  const root = document.getElementById('orig-results');
  root.textContent = '';
  const summary = el('div', 'card');
  const r = el('div', 'overall-row');
  r.appendChild(el('span', 'grade-big ' + toneClass(report.originalityScore), report.originalityScore + '%'));
  r.appendChild(el('span', 'mono ' + toneClass(report.originalityScore), report.verdict));
  summary.appendChild(r);
  summary.appendChild(el('div', 'muted', report.summary));
  root.appendChild(summary);
  const s = el('div', 'card');
  (report.sentences || []).slice(0, 8).forEach((x) => {
    const item = el('div', 'sentence');
    item.appendChild(el('div', 'mono ' + (x.flag === 'original' ? 'emerald' : x.flag === 'ai-pattern' ? 'crimson' : 'amber'), x.flag.toUpperCase() + ' · ' + x.confidence + '%'));
    item.appendChild(el('div', '', x.text));
    item.appendChild(el('div', 'muted', x.reason));
    if (x.rewrite && x.flag !== 'original') item.appendChild(el('div', 'muted', 'Rewrite: ' + x.rewrite));
    s.appendChild(item);
  });
  root.appendChild(s);
}

// ---------- History ----------
async function renderHistory() {
  const root = document.getElementById('history-list');
  root.textContent = '';
  const list = await getHistory();
  if (!list.length) { root.appendChild(el('div', 'card muted', 'Nothing saved yet. Check a page and it will show here.')); return; }
  const clear = el('button', 'soft-btn', 'Clear history');
  clear.type = 'button';
  clear.addEventListener('click', () => chrome.storage.local.set({ history: [] }, renderHistory));
  list.forEach((item, i) => {
    const card = el('div', 'card');
    const r = el('div', 'overall-row');
    r.appendChild(el('strong', 'clip', item.title || item.url || 'Untitled'));
    r.appendChild(el('span', 'mono ' + PL.band(item.score), String(item.score)));
    card.appendChild(r);
    if (item.url) card.appendChild(el('div', 'muted clip', item.url));
    if (item.subs) {
      const s = item.subs, f = (v) => (v == null ? '–' : v);
      card.appendChild(el('div', 'muted', 'Speed ' + f(s.speed) + ' · Listing ' + f(s.google) + ' · SEO ' + f(s.seo) + (s.access !== undefined ? ' · Access ' + f(s.access) + ' · Safety ' + f(s.best) : '')));
    }
    const prev = item.type === 'Quick Check' ? list.slice(i + 1).find((o) => o.type === 'Quick Check' && PL.urlKey(o.url) === PL.urlKey(item.url)) : null;
    if (item.note) card.appendChild(el('div', 'muted', item.note));
    const meta = el('div', 'muted', item.type + ' · ' + new Date(item.createdAt).toLocaleString());
    if (prev) {
      const d = item.score - prev.score;
      meta.appendChild(el('span', 'delta ' + (d > 0 ? 'good-t' : d < 0 ? 'bad-t' : ''), '  ' + (d > 0 ? '▲ +' : d < 0 ? '▼ ' : '= ') + d + ' since last'));
    }
    card.appendChild(meta);
    root.appendChild(card);
  });
  root.appendChild(clear);
}

// ---------- wiring ----------
const MAIN_TABS = ['check', 'psi', 'similar', 'rivals', 'more'];
const SUB_TABS = ['grade', 'originality', 'history'];
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-tab');
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
    MAIN_TABS.forEach((t) => document.getElementById('tab-' + t).classList.toggle('hidden', t !== target));
    showError('');
    if (target === 'more' && !document.getElementById('tab-history').classList.contains('hidden')) renderHistory();
  });
});
document.querySelectorAll('#more-seg button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.getAttribute('data-sub');
    document.querySelectorAll('#more-seg button').forEach((b) => b.classList.toggle('active', b === btn));
    SUB_TABS.forEach((t) => document.getElementById('tab-' + t).classList.toggle('hidden', t !== target));
    showError('');
    if (target === 'history') renderHistory();
  });
});

const dockBtn = document.getElementById('dock-btn');
if (dockBtn) {
  dockBtn.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.windowId) chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL', windowId: tab.windowId });
  });
}

function showActiveTab() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (tab && tab.url) document.getElementById('active-tab-meta').textContent = (tab.title || '') + ' — ' + tab.url;
  });
}
showActiveTab();
// The side panel stays open while you change tabs, so keep the page name fresh.
if (chrome.tabs.onActivated) {
  chrome.tabs.onActivated.addListener(showActiveTab);
  chrome.tabs.onUpdated.addListener((id, info) => { if (info.status === 'complete') showActiveTab(); });
}

document.getElementById('check-btn').addEventListener('click', () => runCheck(false));
document.getElementById('recheck-btn').addEventListener('click', () => runCheck(true));

document.getElementById('scan-tab-btn').addEventListener('click', async () => {
  const btn = document.getElementById('scan-tab-btn');
  showError('');
  busy(btn, true, 'Reading page...', 'Grade this page');
  try {
    const tab = await activeTab();
    const origin = await getOrigin();
    const snap = await runInTab(tab, pageSnapshot);
    const payload = snap && snap.html ? { mode: 'html', url: snap.url, title: snap.title, html: snap.html } : { mode: 'url', url: tab.url, title: tab.title };
    btn.textContent = 'Grading...';
    const res = await fetch(origin + '/api/grade', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const data = await readJson(res);
    if (!res.ok) throw new Error(data.error || 'Could not grade this page.');
    renderAudit(data);
    saveToHistory({ id: data.id, type: 'AI Review', title: data.title, url: payload.url, score: data.overallScore, createdAt: Date.now() });
  } catch (err) {
    showError(err && err.message ? err.message : 'Scan failed.');
  } finally {
    busy(btn, false, '', 'Grade this page');
  }
});

document.getElementById('use-page-text-btn').addEventListener('click', async () => {
  showError('');
  try {
    const tab = await activeTab();
    document.getElementById('copy-input').value = await runInTab(tab, pageText);
  } catch (err) { showError(err.message || 'Could not read the page.'); }
});

document.getElementById('scan-copy-btn').addEventListener('click', async () => {
  const btn = document.getElementById('scan-copy-btn');
  const text = document.getElementById('copy-input').value.trim();
  showError('');
  if (text.length < 40) { showError('Please paste at least 40 letters of text.'); return; }
  busy(btn, true, 'Checking...', 'Check Originality');
  try {
    const origin = await getOrigin();
    const res = await fetch(origin + '/api/plagiarism', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, sourceLabel: 'Chrome Extension Snippet' }) });
    const data = await readJson(res);
    if (!res.ok) throw new Error(data.error || 'Originality check failed.');
    renderOriginality(data);
    saveToHistory({ id: data.id, type: 'AI Check', title: 'Originality Check', score: data.originalityScore, createdAt: Date.now() });
  } catch (err) {
    showError(err && err.message ? err.message : 'Originality check failed.');
  } finally {
    busy(btn, false, '', 'Check Originality');
  }
});
