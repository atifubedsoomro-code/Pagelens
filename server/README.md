# PageLens API (Phase 2 server)

Small Vercel project that powers the Google Test, Similar and Rivals tabs.

## Set up (about 10 minutes)
1. Make two free keys:
   - PSI_API_KEY: Google Cloud Console > enable "PageSpeed Insights API" > Credentials > API key (restrict it to that API).
   - EXA_API_KEY: dashboard.exa.ai > API keys (free monthly credit, no card).
2. Deploy this folder as a Vercel project.
3. In Vercel > Settings > Environment Variables add PSI_API_KEY and EXA_API_KEY, then redeploy.
4. Open https://YOUR-PROJECT.vercel.app/api/health. It shows which keys are set.
5. Put your URL in the extension: config.js (PAGELENS_API) and the host in manifest.json.
6. Optional: set EXTENSION_ID to your published extension ID to lock the server to it.

Routes: /api/health, /api/psi, /api/similar, /api/rivals, /api/peek.
Safety: blocks private/local addresses (SSRF), rate limits per IP, accepts only chrome-extension:// origins.
