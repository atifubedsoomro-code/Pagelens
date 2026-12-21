// Calls Exa /search. (Exa's old /findSimilar is deprecated, so both features use /search.)
const SOCIAL = ['facebook.com', 'instagram.com', 'youtube.com', 'pinterest.com', 'reddit.com', 'quora.com', 'linkedin.com', 'twitter.com', 'x.com', 'tiktok.com', 'wikipedia.org', 'medium.com'];

export async function exaSearch({ query, exclude = [], num = 10, skipSocial = false }) {
  const key = process.env.EXA_API_KEY;
  if (!key) { const e = new Error('The Exa key is not set on the server yet.'); e.code = 'NO_KEY'; throw e; }
  const r = await fetch('https://api.exa.ai/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key },
    body: JSON.stringify({
      query, type: 'auto', numResults: Math.min(25, num * 2),
      excludeDomains: [...exclude, ...(skipSocial ? SOCIAL : [])],
      contents: { text: { maxCharacters: 300 } },
    }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(r.status === 402 || r.status === 429 ? 'The free search credit for this month may be used up. Try again later.' : 'The search service could not answer.');
    e.status = r.status; throw e;
  }
  const seen = new Set();
  const out = [];
  (body.results || []).forEach((x) => {
    let h;
    try { h = new URL(x.url).hostname.replace(/^www\./, ''); } catch (e) { return; }
    if (seen.has(h) || [...exclude, ...(skipSocial ? SOCIAL : [])].some((d) => h === d || h.endsWith('.' + d))) return;
    seen.add(h);
    out.push({ title: (x.title || h).slice(0, 120), url: x.url, host: h, snippet: String(x.text || (x.highlights || [])[0] || '').replace(/\s+/g, ' ').trim().slice(0, 220) });
  });
  return out.slice(0, num);
}
