// Wiring for the Phase 2 tabs: Google Test, Similar, Rivals.
// (getHistory, saveToHistory, activeTab, runInTab, busy, showError come from panel.js)

const GOOGLE_PSI = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const psiCache = new Map();
let psiStrategy = 'mobile';
let lastPsi = null;

function getApi2() {
  return new Promise((resolve) => chrome.storage.local.get(['api2Origin'], (res) => resolve((res.api2Origin || PAGELENS_API).replace(/\/+$/, ''))));
}
class UserError extends Error {}

async function apiPost(path, body) {
  const origin = await getApi2();
  let r;
  try {
    r = await fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(path === '/api/psi' ? 110000 : 75000) });
  } catch (e) { throw new Error('Could not reach the PageLens server. It may not be set up yet.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const ue = new UserError(data.error || 'The server could not do that (' + r.status + ').'); ue.status = r.status; throw ue; }
  return data;
}

// Uses the PageLens server (hides the Google key). If it is not available, asks Google directly.
async function fetchPsi(url, strategy) {
  const key = url + '|' + strategy;
  const hit = psiCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
  let data = null;
  try { data = await apiPost('/api/psi', { url, strategy }); } catch (e) { if (e instanceof UserError && !(e.status >= 500)) throw e; } // server problem or slow Google: ask Google directly
  if (!data) {
    const api = new URL(GOOGLE_PSI);
    api.searchParams.set('url', url); api.searchParams.set('strategy', strategy); api.searchParams.set('locale', 'en');
    ['performance', 'accessibility', 'best-practices', 'seo'].forEach((c) => api.searchParams.append('category', c));
    let r, body;
    try { r = await fetch(api, { signal: AbortSignal.timeout(100000) }); body = await r.json().catch(() => ({})); } catch (e) { throw new Error('Could not reach Google. Check your internet and try again.'); }
    if (!r.ok) throw new UserError(friendlyPsiError(r.status, body));
    data = simplifyPsi(body, strategy);
  }
  psiCache.set(key, { at: Date.now(), data });
  return data;
}

function isPublicUrl(u) {
  try { const h = new URL(u).hostname; return h.includes('.') && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.)|\.local$|\.localhost$/.test(h) && !/^172\.(1[6-9]|2\d|3[01])\./.test(h); } catch (e) { return false; }
}

// ---------- Google Test ----------
document.querySelectorAll('#psi-seg button').forEach((b) => b.addEventListener('click', () => {
  psiStrategy = b.dataset.s;
  document.querySelectorAll('#psi-seg button').forEach((x) => x.classList.toggle('active', x === b));
}));

document.getElementById('psi-btn').addEventListener('click', async () => {
  const btn = document.getElementById('psi-btn');
  const root = document.getElementById('psi-results');
  showError('');
  busy(btn, true, 'Google is testing... (15-40 seconds)', 'Run Google test');
  try {
    const tab = await activeTab();
    if (!isPublicUrl(tab.url)) throw new Error('Google can only test public websites. This address is on your own computer or a private network.');
    const raw = await fetchPsi(tab.url, psiStrategy);
    const a = P2.analyzePsi(raw);
    lastPsi = { a, title: tab.title || tab.url };
    chrome.storage.local.set({ lastPsiReport: { url: tab.url, title: tab.title || tab.url, strategy: psiStrategy, a } });
    renderPsi(a, root, async (copy) => {
      try { await navigator.clipboard.writeText(P2.psiSummaryText(a, tab.title || tab.url)); copy.textContent = 'Copied ✓'; } catch (e) { copy.textContent = 'Could not copy'; }
      setTimeout(() => { copy.textContent = 'Copy summary'; }, 1800);
    });
    const s = a.scores;
    saveToHistory({ id: 'g-' + Date.now(), type: 'Google Test', title: tab.title || tab.url, url: tab.url, score: s.performance == null ? 0 : s.performance,
      note: (psiStrategy === 'desktop' ? 'Computer' : 'Phone') + ' · Access ' + s.accessibility + ' · Best practice ' + s.best + ' · SEO ' + s.seo, createdAt: Date.now() });
  } catch (err) { showError(err && err.message ? err.message : 'Google test failed.'); }
  finally { busy(btn, false, '', 'Run Google test'); }
});

// ---------- Similar sites ----------
document.getElementById('sim-btn').addEventListener('click', async () => {
  const btn = document.getElementById('sim-btn');
  const root = document.getElementById('sim-results');
  showError('');
  busy(btn, true, 'Searching...', 'Find similar websites');
  try {
    const tab = await activeTab();
    if (!isPublicUrl(tab.url)) throw new Error('Please open a public website first.');
    const info = await runInTab(tab, pageTopic);
    const data = await apiPost('/api/similar', { url: info.url, title: info.title, description: info.description, h1: info.h1 });
    renderSimilar(data.results, root, async (r, peekBtn, out) => {
      busy(peekBtn, true, 'Reading...', 'Quick look');
      out.textContent = '';
      try { renderPeek(await apiPost('/api/peek', { url: r.url }), out); } catch (e) { out.appendChild(el('div', 'error', e.message || 'Could not read that page.')); }
      busy(peekBtn, false, '', 'Quick look');
    });
    saveToHistory({ id: 's-' + Date.now(), type: 'Similar Sites', title: info.title || info.url, url: info.url, score: data.results.length, note: data.results.length + ' similar sites found', createdAt: Date.now() });
  } catch (err) { showError(err && err.message ? err.message : 'Search failed.'); }
  finally { busy(btn, false, '', 'Find similar websites'); }
});

// ---------- Rivals ----------
let rivalList = [];
let stopRivals = false;
let topicFilledFor = '';

async function fillTopic() {
  try {
    const tab = await activeTab();
    if (topicFilledFor === tab.url) return;
    const info = await runInTab(tab, pageTopic);
    const box = document.getElementById('riv-topic');
    if (!box.value || box.dataset.auto === '1') { box.value = P2.topicGuess(info); box.dataset.auto = '1'; }
    topicFilledFor = tab.url;
  } catch (e) { /* the user can still type the topic */ }
}
document.getElementById('riv-topic').addEventListener('input', (e) => { e.target.dataset.auto = '0'; });

document.getElementById('riv-find').addEventListener('click', async () => {
  const btn = document.getElementById('riv-find');
  const list = document.getElementById('riv-list');
  showError('');
  busy(btn, true, 'Searching...', 'Find my rivals');
  document.getElementById('riv-compare-box').classList.add('hidden');
  document.getElementById('riv-results').textContent = '';
  try {
    const tab = await activeTab();
    if (!isPublicUrl(tab.url)) throw new Error('Please open a public website first.');
    const data = await apiPost('/api/rivals', { url: tab.url, topic: document.getElementById('riv-topic').value });
    rivalList = data.results.slice(0, 8);
    list.textContent = '';
    if (!rivalList.length) { list.appendChild(el('div', 'card muted', 'No rivals found. Try different words.')); return; }
    list.appendChild(el('div', 'muted small0', 'Pick up to 4 rivals to compare with your page'));
    rivalList.forEach((r, i) => {
      const lab = el('label', 'card riv-item');
      const cb = el('input');
      cb.type = 'checkbox'; cb.checked = i < 4; cb.dataset.i = String(i);
      cb.addEventListener('change', () => { if (list.querySelectorAll('input:checked').length > 4) cb.checked = false; });
      const txt = el('div', 'riv-txt');
      txt.appendChild(el('div', 'sim-title', r.title));
      txt.appendChild(el('div', 'muted small0', r.host));
      lab.append(cb, txt);
      list.appendChild(lab);
    });
    document.getElementById('riv-compare-box').classList.remove('hidden');
  } catch (err) { showError(err && err.message ? err.message : 'Search failed.'); }
  finally { busy(btn, false, '', 'Find my rivals'); }
});

document.getElementById('riv-stop').addEventListener('click', () => { stopRivals = true; });

document.getElementById('riv-compare').addEventListener('click', async () => {
  const btn = document.getElementById('riv-compare');
  const stopBtn = document.getElementById('riv-stop');
  const prog = document.getElementById('riv-progress');
  const out = document.getElementById('riv-results');
  showError('');
  stopRivals = false;
  const picked = Array.from(document.querySelectorAll('#riv-list input:checked')).map((c) => rivalList[Number(c.dataset.i)]);
  if (!picked.length) { showError('Pick at least one rival.'); return; }
  btn.disabled = true; stopBtn.classList.remove('hidden'); out.textContent = '';
  try {
    const tab = await activeTab();
    const targets = [{ name: 'You', host: new URL(tab.url).hostname.replace(/^www\./, ''), url: tab.url, isMe: true }].concat(picked.map((r) => ({ name: r.title, host: r.host, url: r.url, isMe: false })));
    const rows = [];
    let myOpps = [];
    for (let i = 0; i < targets.length; i++) {
      if (stopRivals) break;
      const t = targets[i];
      prog.textContent = 'Testing ' + (t.isMe ? 'your page' : t.host) + ' (' + (i + 1) + ' of ' + targets.length + ')... Google takes about 20 seconds for each page.';
      const [psi, peek] = await Promise.all([
        fetchPsi(t.url, 'mobile').catch((e) => { if (t.isMe && e instanceof UserError) throw e; return null; }),
        apiPost('/api/peek', { url: t.url }).catch(() => null),
      ]);
      if (t.isMe && psi) myOpps = P2.analyzePsi(psi).opps;
      rows.push(P2.rivalRow(t.name, t.host, t.isMe, psi, peek));
      renderCompare(rows, [], out);
    }
    renderCompare(rows, rows.length > 1 ? P2.insights(rows, myOpps) : [], out);
    prog.textContent = stopRivals ? 'Stopped. Showing what was finished.' : 'Done. ' + (rows.length - 1) + ' rivals compared.';
    chrome.storage.local.set({ lastRivalsReport: { url: tab.url, rows, insights: rows.length > 1 ? P2.insights(rows, myOpps) : [] } });
    const me = rows[0];
    saveToHistory({ id: 'r-' + Date.now(), type: 'Rivals', title: tab.title || tab.url, url: tab.url, score: me && me.perf != null ? me.perf : (me && me.seo) || 0, note: (rows.length - 1) + ' rivals compared (phone speed)', createdAt: Date.now() });
  } catch (err) { showError(err && err.message ? err.message : 'Comparison failed.'); prog.textContent = ''; }
  finally { btn.disabled = false; stopBtn.classList.add('hidden'); }
});

document.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => { if (b.dataset.tab === 'rivals') fillTopic(); }));


// ---------- Header: download one full report ----------
document.getElementById('report-btn').addEventListener('click', async () => {
  const btn = document.getElementById('report-btn');
  btn.disabled = true; btn.textContent = 'Preparing...';
  try {
    const tab = await activeTab();
    if (!lastReport || lastReport.url !== tab.url) await runCheck(false);
    if (!lastReport) throw new Error('Could not make the report. Run a Quick Check first.');
    await new Promise((res) => chrome.storage.local.set({ lastReport }, res));
    chrome.tabs.create({ url: chrome.runtime.getURL('report.html') });
  } catch (e) { showError(e && e.message ? e.message : 'Could not make the report.'); }
  btn.disabled = false; btn.innerHTML = '&#11015; Download report';
});


// ---------- Type a website and check it ----------
function normalizeSite(raw) {
  let s = String(raw || '').trim();
  if (!s) throw new Error('Type a website first, like tayzara.com');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  let u;
  try { u = new URL(s); } catch (e) { throw new Error('That does not look like a website address.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http and https websites can be checked.');
  if (!u.hostname.includes('.') && u.hostname !== 'localhost') throw new Error('That does not look like a website address. Try something like tayzara.com');
  return u.href;
}
function waitForLoad(tabId, ms) {
  return new Promise((resolve) => {
    const done = () => { chrome.tabs.onUpdated.removeListener(fn); clearTimeout(t); resolve(); };
    const fn = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    const t = setTimeout(done, ms);
    chrome.tabs.onUpdated.addListener(fn);
    chrome.tabs.get(tabId).then((tb) => { if (tb.status === 'complete') done(); }).catch(done);
  });
}
function updatePageLabel() {
  const lab = document.getElementById('page-label');
  activeTab().then((t) => {
    let h = ''; try { h = new URL(t.url).host; } catch (e) {}
    lab.innerHTML = ''; lab.append('Checking: ', Object.assign(document.createElement('b'), { textContent: h || t.url }));
    lab.classList.remove('warn');
  }).catch(() => { lab.textContent = 'Open a website, or type one above.'; lab.classList.add('warn'); });
}
document.getElementById('url-bar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const input = document.getElementById('url-input');
  const btn = document.getElementById('url-go');
  let url;
  try { url = normalizeSite(input.value); } catch (e) { showError(e.message); return; }
  // Ask for access first (must happen right after the click).
  try { await chrome.permissions.request({ origins: [new URL(url).origin + '/*'] }); } catch (e) {}
  busy(btn, true, 'Opening...', 'Open & check');
  try {
    input.value = url;
    const tab = await chrome.tabs.create({ url, active: true });
    forcedTabId = tab.id;
    await waitForLoad(tab.id, 30000);
    updatePageLabel();
    const onCheck = document.querySelector('.tab-btn.active') && document.querySelector('.tab-btn.active').dataset.tab === 'check';
    if (onCheck) await runCheck(false);
  } catch (e) { showError(e && e.message ? e.message : 'Could not open that website.'); }
  busy(btn, false, '', 'Open & check');
});
chrome.tabs.onActivated.addListener((info) => { if (forcedTabId != null && info.tabId !== forcedTabId) forcedTabId = null; updatePageLabel(); });
chrome.tabs.onUpdated.addListener((id, info) => { if (info.url || info.status === 'complete') updatePageLabel(); });
updatePageLabel();
