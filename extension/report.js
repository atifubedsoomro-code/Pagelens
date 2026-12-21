chrome.storage.local.get(['lastReport', 'lastPsiReport', 'lastRivalsReport'], (res) => {
  const rep = res.lastReport;
  const body = document.getElementById('r-body');
  if (!rep) { body.appendChild(el('div', 'card muted', 'No report yet. Run a Quick Check first.')); return; }
  document.title = 'PageLens report - ' + (rep.title || rep.url);
  document.getElementById('r-title').textContent = rep.title || rep.url;
  document.getElementById('r-url').textContent = rep.url;
  document.getElementById('r-date').textContent = 'Checked on ' + new Date(rep.scannedAt).toLocaleString() + ' · Overall score ' + rep.overall + ' / 100';
  renderReport(rep, body, { open: true });
  const sameUrl = (x) => x && x.url === rep.url;
  if (sameUrl(res.lastPsiReport)) {
    const sec = el('div', 'stack'); sec.appendChild(el('h2', '', 'Google speed test (' + (res.lastPsiReport.strategy === 'desktop' ? 'computer' : 'phone') + ')'));
    const box = el('div', 'stack'); sec.appendChild(box); body.appendChild(sec);
    try { renderPsi(res.lastPsiReport.a, box, () => {}); box.querySelectorAll('button').forEach((b) => b.remove()); } catch (e) {}
  }
  if (sameUrl(res.lastRivalsReport)) {
    const sec = el('div', 'stack'); sec.appendChild(el('h2', '', 'Rivals compared'));
    const box = el('div', 'stack'); sec.appendChild(box); body.appendChild(sec);
    try { renderCompare(res.lastRivalsReport.rows, res.lastRivalsReport.insights, box); } catch (e) {}
  }
  if (!sameUrl(res.lastPsiReport)) body.appendChild(el('div', 'card muted', 'Tip: run the Google Test tab first to add Google speed scores to this report.'));
  document.querySelectorAll('details').forEach((d) => { d.open = true; });
});
document.getElementById('print-btn').addEventListener('click', () => window.print());

document.getElementById('html-btn').addEventListener('click', async () => {
  const css = (await Promise.all(['panel.css', 'report.css'].map((f) => fetch(f).then((r) => r.text())))).join('\n');
  const clone = document.documentElement.cloneNode(true);
  clone.querySelectorAll('script, link[rel="stylesheet"], .no-print').forEach((n) => n.remove());
  const st = document.createElement('style'); st.textContent = css; clone.querySelector('head').appendChild(st);
  const blob = new Blob(['<!doctype html>\n' + clone.outerHTML], { type: 'text/html' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'PageLens-report-' + new Date().toISOString().slice(0, 10) + '.html';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});
