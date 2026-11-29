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

## Update, later on 29 Nov 2026: the three recommended steps

1. **Large laws split by Part.** Laws with 3 or more Parts and 120 or more provisions (17 laws) now put only the first Part in the page; every later Part is its own page (`part-N.html`, 300 new pages, in the sitemap) that the reader fetches when a Part is opened, when a link or search result points into it, when the contents search is used (it loads every Part first so the counts cover the whole law), or before printing. Companies Act page: 1.76 MB to 168 KB (Lighthouse locally 56 to 97), Income Tax Ordinance 2.36 MB to 369 KB (80), Customs Act 1.1 MB to 149 KB. Contents links to later Parts point at the Part's own page, so they also work without scripts. Checked in a real browser: jump to a section in an unloaded Part, click a contents link, open a Part, Expand all, contents search, a Part page opened at an anchor, notification badges and the section panel on late-loaded sections, tools (Cite, Quote, Save) on late-loaded sections, no sideways scroll on a phone, no console errors. Cost: Ctrl+F finds only loaded Parts (use Expand all first, said on the page).
2. **Privacy and security.** Inter, Source Serif 4 and the Urdu font (Noto Naskh Arabic) are served from this site (`assets/fonts/`, 460 KB, Open Font License); nothing is requested from Google. A Content-Security-Policy (`netlify.toml`) allows only this site, the two hosts search by meaning needs (jsDelivr for its code, Hugging Face for its model: both only when the reader turns that search on) and inline scripts; checked on 9 pages and the Urdu interface with no violations. Not done: hosting the search-by-meaning code and model ourselves (about 50 MB more; could not be checked without the browser).
3. **Weekly check and PSX.** `npm run check-updates` re-run on 29 Nov 2026: 8 instruments current, none newer, 206 cannot be compared automatically (their pages are checked by hand). PSX: see the notifications section of `docs/TODO.md`.

Also: builds can be made outside an iCloud-synced folder with `LDB_DIST=/tmp/ldb-dist node scripts/build.mjs` (deleting and rewriting the 1.5 GB `dist/` stalled for over 30 minutes while iCloud synced it); `npm test` runs unchanged.

## Audit of 29 Nov 2026 (after the Workspace dashboard and the reading versions)

Tools: Lighthouse (mobile and desktop, 10 pages), axe-core 4.9 (12 pages, light and dark), own link and HTML audit of 697 pages (67,406 internal links), conversion check (`docs/CONVERSION_CHECK.md`), notification link check.

| Page | Mobile perf | Desktop perf | Accessibility | Best practices | SEO |
|---|---|---|---|---|---|
| Home | 95 | 100 | 100 / 96 (fixed) | 100 | 100 |
| Companies Act 2017 | 92 | 100 | 100 | 100 | 100 |
| PSX Rule Book | 96 | 100 | 100 | 100 | 100 |
| Trade Marks Rules 2004 | 88 | 100 | 100 | 100 | 100 |
| Search | 95 -> 97 | 84 -> fixed (layout shift 0.33 -> 0) | 100 | 100 | 100 |
| Notifications | 100 | 100 | 100 | 100 | 100 |
| Workspace, Compare | 98, 73 | 100, 91 | 100 | 100 | 63 (not indexable on purpose) |

Fixed: search layout shift (space reserved), the "Top" link inside a summary on the home page (axe: nested interactive), small "Top" link target, sections of the Compare page skip rendering off screen. Compare on a throttled phone is slow (LCP ~11 s) in local tests because the local server does not compress its two 0.8 MB text files; Netlify compresses them (re-measure on the preview). The 36 "broken" links are the root-absolute links of 404.html (correct on the live site).

Notifications and sections (7,900 links checked, 0 broken anchors): FBR 4,225 notifications, 98% linked to a law, 50% to the section they are made under, 17% to sections they affect; SECP 1,321: 90%, 81%, 30%; FMU 101: 58% linked; CCP 77: 40%; IPO 27: 63%; PSX 188: 16% (most PSX notices are about trading and carry no section); CDC 40: 18%. A notification is linked only where its own text names the section, rule or schedule.

