// Turns the huge Google PageSpeed Insights answer into a small, simple object.
// This same file is copied into the extension (psi-core.js). Keep both in sync.

const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const pct = (s) => (typeof s === 'number' ? Math.round(s * 100) : null);
const clean = (s) => String(s || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`/g, '').trim();

function simplifyPsi(raw, strategy) {
  const lh = raw.lighthouseResult || {};
  const cats = lh.categories || {};
  const audits = lh.audits || {};
  const av = (id) => num(audits[id] && audits[id].numericValue);

  const field = (exp, scope) => {
    if (!exp || !exp.metrics || !Object.keys(exp.metrics).length) return null;
    const m = exp.metrics;
    const pick = (k, scale = 1) => (m[k] && num(m[k].percentile) != null ? { p75: m[k].percentile / scale, category: m[k].category } : null);
    return {
      scope,
      overall: exp.overall_category || null,
      lcp: pick('LARGEST_CONTENTFUL_PAINT_MS'),
      inp: pick('INTERACTION_TO_NEXT_PAINT'),
      cls: pick('CUMULATIVE_LAYOUT_SHIFT_SCORE', 100),
      fcp: pick('FIRST_CONTENTFUL_PAINT_MS'),
      ttfb: pick('EXPERIMENTAL_TIME_TO_FIRST_BYTE'),
    };
  };

  const refs = (cats.performance && cats.performance.auditRefs) || [];
  const skipGroups = new Set(['metrics', 'hidden']);
  const opportunities = [];
  refs.forEach((r) => {
    if (skipGroups.has(r.group)) return;
    const a = audits[r.id];
    if (!a || a.score == null || a.score >= 0.9) return;
    if (a.scoreDisplayMode === 'notApplicable' || a.scoreDisplayMode === 'manual' || a.scoreDisplayMode === 'informative') return;
    const ms = num(a.details && a.details.overallSavingsMs) || (a.metricSavings ? Math.max(0, ...Object.values(a.metricSavings).map((x) => num(x) || 0)) : 0);
    opportunities.push({
      id: r.id, title: clean(a.title), displayValue: clean(a.displayValue || ''),
      savingsMs: Math.round(ms || 0), savingsBytes: Math.round(num(a.details && a.details.overallSavingsBytes) || 0), score: a.score,
    });
  });
  opportunities.sort((x, y) => y.savingsMs - x.savingsMs || y.savingsBytes - x.savingsBytes || x.score - y.score);

  return {
    url: raw.id || lh.finalUrl || lh.requestedUrl || '',
    finalUrl: lh.finalUrl || '',
    strategy: strategy || (lh.configSettings && lh.configSettings.formFactor) || 'mobile',
    fetchedAt: lh.fetchTime || raw.analysisUTCTimestamp || null,
    scores: { performance: pct(cats.performance && cats.performance.score), accessibility: pct(cats.accessibility && cats.accessibility.score), best: pct(cats['best-practices'] && cats['best-practices'].score), seo: pct(cats.seo && cats.seo.score) },
    lab: { fcp: av('first-contentful-paint'), lcp: av('largest-contentful-paint'), tbt: av('total-blocking-time'), cls: av('cumulative-layout-shift'), si: av('speed-index'), ttfb: av('server-response-time'), bytes: av('total-byte-weight') },
    field: field(raw.loadingExperience, 'page') || field(raw.originLoadingExperience, 'site'),
    opportunities: opportunities.slice(0, 8),
    warnings: (lh.runWarnings || []).slice(0, 3).map(clean),
  };
}

function friendlyPsiError(status, body) {
  const msg = (body && body.error && body.error.message) || '';
  if (status === 429 || /quota|rate/i.test(msg)) return 'Google is busy or the daily limit is reached. Please try again in a few minutes.';
  if (/FAILED_DOCUMENT_REQUEST|ERRORED_DOCUMENT_REQUEST|DNS_FAILURE/i.test(msg)) return 'Google could not open this page. Check that the website is public and online.';
  if (/NO_FCP|NO_LCP|NOT_HTML/i.test(msg)) return 'Google could not measure this page (it may be empty or not a normal web page).';
  if (status === 400 && /API key/i.test(msg)) return 'The Google API key is not valid.';
  return msg ? 'Google said: ' + msg.slice(0, 160) : 'Google could not test this page.';
}

export { simplifyPsi, friendlyPsiError };
