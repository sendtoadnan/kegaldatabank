# Site inspection, 29 Nov 2026

Measured on the build of branch `claude/book-update-8` (322 HTML pages, 214 instruments, 5,803 notifications). Scripts: an internal link and HTML checker, axe-core (WCAG 2.2 AA and best practice), Lighthouse (mobile, run against the local server, which does not compress: absolute speeds on Netlify are better).

## Found and fixed
| Finding | Fix |
|---|---|
| 4 broken links: register screenshots in `sources/evidence/` were never copied to the site | every screenshot is copied now |
| Notifications hub requested `notifications/by-law/undefined.json` (a filter dropdown shared an id with the law tab) | renamed the dropdown |
| Home page slowed to Lighthouse 68 (all lists laid out open, then folded) and the Index shifted 0.32 | folds are closed (or only the first part open) in the HTML: home 96, Index 96, shift 0.07 |
| No `robots.txt`, `sitemap.xml` or 404 page | added (318 pages in the sitemap; the personal tools Workspace and Compare are `noindex`) |
| No security headers | `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: SAMEORIGIN`, `Permissions-Policy` in `netlify.toml`; day-long cache on PDFs and forms |
| Installable app had an SVG icon only | 192 and 512 px PNG icons in the manifest |
| Offline cache loaded 122 files / 35 MB at first visit | 29 files / 22 MB; the notification data is cached when first used |
| 115 laws linked only to a regulator's home page as their source | 109 now link to the regulator's own page (SECP document page or listing page); 6 left |
| Duplicate downloads ("name 2.pdf", 229 untracked files) | git now ignores them (nothing deleted) |
| Urdu interface had no words for the notifications hub | 14 first-draft strings added |

## Clean
- 54,705 internal links and anchors: none broken after the fixes; no duplicate ids, missing titles, descriptions, `lang`, viewport, single `h1`, image alt text or unsafe `target=_blank`.
- axe-core: no violations on home, reader, Workspace, Compare, search, hub and two law tabs, in light and dark.
- Lighthouse accessibility 100 and best practices 100 on all 12 pages audited; SEO 100 (63 only on the two `noindex` tools, on purpose).
- `npm test` 11 of 11; `npm run validate` OK (214 instruments, 8,662 provisions); no runtime dependencies.

## Performance (Lighthouse mobile, local)
Home 96, Index 96, Search 95, Notifications hub 99, a law's Notifications tab 98, Workspace 100, Compare 69 (word-by-word differences are computed in the browser), the Competition Act 96. The largest laws are the exception: the Companies Act page (1.8 MB of HTML) scores 56 locally and 81 on Netlify.

## Still to decide or do
1. **Largest laws**: split each Part into its own file loaded when opened (Income Tax Ordinance 2.3 MB, Companies Act 1.8 MB) to bring the reader to 90+.
2. **Privacy and offline**: fonts come from Google Fonts and the AI model script from jsDelivr: self-host both (about 300 KB of fonts), then add a Content-Security-Policy.
3. **Data**: `data/update-check.json` was last run 23 Nov (the weekly workflow runs on Monday); 8 instruments are still Unverified (`docs/OFFICIAL_PDFS_34.md`); 10 have no official PDF link (book text).
4. **Coverage gaps**: PSX notices (its site was in maintenance), the 12 FBR files FBR no longer serves, FMU/CDC/IPO documents beyond the ones we hold.
5. **People**: a native Urdu review; a screen-reader test; opening a few Word forms in Word.
6. **Repository**: 1.48 GB tracked (934 MB packed); the largest single file is a 26 MB Word form. Fine for now; revisit before adding more PDFs.
