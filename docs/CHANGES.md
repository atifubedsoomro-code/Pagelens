# PageLens 2.0.0
All of these run inside Chrome. Nothing is sent to a server (except AI Review and AI Check, as before).

New in Quick Check
1. Fix these first: the 5 most important problems from every section, in easy English
2. Accessibility score: real test with axe-core (bundled, runs in the page)
3. Safety score: HTTPS, mixed content, security headers, HTTP/2+, doctype, charset, text compression
4. Images report: heavy, oversized, old format, no width/height, not lazy-loaded
5. Scripts and outside services: outside sites, blocking scripts, style files
6. Phone friendly: side-scrolling, tap size, text size (measured at your window width)
7. Compare and trend: change since last check of the same page, small trend line, "since last" in History
8. Share the report: Copy summary, and Save as PDF (opens a print-ready report page)
9. Share preview: how the link looks on WhatsApp/Facebook
10. Reading level: Flesch score, school grade, most-used words

Also: five round scores (Speed, Google, SEO, Access, Safety); history keeps 60 items and has Clear history.
Not included (later): tech detector, toolbar badge, dark mode, Urdu/Roman Urdu, PageSpeed API, Similar Pages, Competitors.

## 2.1.0 - Google Test, Similar sites, Rivals
- Google Test tab: real Google Lighthouse scores (phone or computer), field data, and "fix these first" in easy English.
- Similar tab: other websites like yours, with a Quick look at each.
- Rivals tab: find rivals from your page topic, compare up to 4 side by side, plain-English insights.
- If the PageLens server is down, Google Test falls back to asking Google directly.
- New server project: pagelens-api (needs free PSI_API_KEY and EXA_API_KEY).
- Store notes: host permissions now include www.googleapis.com and the PageLens API host. Page title and description are sent to the server for Similar and Rivals; competitor pages are fetched by the server.

## 2.2.0
- Header now has a tagline ("Page Insights · Website Analytics") and a "Download report" button (runs a Quick Check if needed, then opens one full report with Google test and rivals; save as PDF or .html).
- Clicking the toolbar icon now opens the side panel directly (no small popup).
- Google Test: longer wait (up to 100 s) and, if the PageLens server is slow, it asks Google directly instead of failing.
- Loading animations (top progress bar, spinner and shimmer on buttons, gauges draw in, results fade in) and hover animations (cards lift, buttons press, rows and table rows highlight, gauges grow).
- AI Review / AI Check: if the old AI server crashes, you now see a clear message instead of "Unexpected token".

## 2.3.0
- Fixed: "Open a normal web page first" even on https sites. PageLens now reads the address of any tab (new "tabs" permission) and falls back to the pending address.
- New: type a website (tayzara.com works, https is added for you) and press "Open & check". It opens the site in a new tab and runs the Quick Check.
- New: a small "Checking: site" line shows which page PageLens is using.

## 2.3.1
- Fixed a false "No sitemap found" when robots.txt points to the same site with or without www. PageLens now also tries the sitemap on the page's own address, and treats "declared but blocked by the browser" as a pass with a note.
- www and non-www are now treated as the same site for the canonical link, the sitemap match and the internal link count.

## 2.4.0
- PDF / report redesign: PageLens logo, name, tagline and a one-line description in a branded header; site name, address and a facts box (overall score, date, window width, Google test, version).
- Every page has a running header, the checked address and "Page X of Y"; proper A4 margins; rows no longer split across pages.
- Closing note explains how the numbers were made and the score colours.
