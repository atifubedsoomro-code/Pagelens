# PageLens

Chrome extension (side panel) for page insights and website analytics, plus the small Vercel server that powers its Google speed test, Similar Sites and Rivals.

- `extension/` – the Chrome extension (Manifest V3). Load it in `chrome://extensions` with Developer mode, "Load unpacked".
- `server/` – `pagelens-api`, a standalone Vercel project (Node functions + a status page at `/`).
- `docs/` – change notes and store listing text.
- `store-assets/` – icons, screenshots and promo tiles for the Chrome Web Store.

## Server setup
Set these environment variables in Vercel, then redeploy:
- `PSI_API_KEY` – Google PageSpeed Insights API key
- `EXA_API_KEY` – Exa search key
- `EXTENSION_ID` – optional, locks the API to the published extension

The extension talks to `https://pagelens-api.vercel.app` (see `extension/config.js` and the host list in `extension/manifest.json`).

Never commit keys. They live only in Vercel environment variables.
