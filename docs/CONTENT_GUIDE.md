# Content guide

This guide is for the editors who load and maintain the law. The website's value rests on one promise: **the text is exactly what the Gazette says, and the reader can see when it was last checked.**

## 1. Instrument file format

Each Act, Ordinance, Rules or Regulations is one JSON file in `data/acts/`, named `<id>.json`.

```json
{
  "id": "sales-tax-act-1990",
  "title": "Sales Tax Act, 1990",
  "number": "Act No. VII of 1990",
  "type": "act",
  "unit": "Section",
  "parent": null,
  "categories": ["tax"],
  "aliases": ["STA", "STA 1990", "Sales Tax Act"],
  "enacted": "1990-11-01",
  "lastAmended": "2026-06-30",
  "status": "in-force",
  "source": { "name": "Federal Board of Revenue", "url": "https://www.fbr.gov.pk" },
  "verification": {
    "status": "verified",
    "against": "Consolidated text as amended by the Finance Act, 2026 (Gazette of Pakistan, Extraordinary)",
    "verifiedBy": "A. Editor",
    "verifiedOn": "2026-07-05"
  },
  "preamble": "An Act to consolidate and amend the law relating to the levy of sales tax.",
  "parts": [
    {
      "heading": "Chapter I — Preliminary",
      "sections": [
        {
          "no": "1",
          "title": "Short title, extent and commencement",
          "text": ["(1) ...", "(2) ...", ">(a) clause", ">>(i) sub-clause"],
          "notes": ["Substituted by the Finance Act, 2026."]
        }
      ]
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `type` | `act`, `ordinance`, `rules`, `regulations`, `order` or `notification` |
| `unit` | What provisions are called in citations: `Section`, `Rule`, `Regulation`, `Article`, `Paragraph` |
| `parent` | For subordinate legislation, the `id` of the Act it is made under. It then appears under that Act. |
| `aliases` | Short names readers type in search, e.g. `ITO`, `CA 2017`. These power the direct jump (`s 111 ITO`). |
| `text` | One string per paragraph. Start with `>` to indent a clause one level, `>>` for two levels. |
| `notes` | Editor notes. Shown beneath the provision. |
| `fn` | Amendment footnotes from the source, keyed to `{fn:key}` markers in `text`. |
| `page` | Page of the source PDF where the provision is printed. |
| `sourcePdf`, `amendedUpToLabel`, `caution`, `sourceNotes` | Source edition details shown on the instrument page. |
| `verification` | `unverified` (with an optional `note`) or `verified` (requires `against`, `verifiedBy`, `verifiedOn`). |

## 2. Loading a law from an official PDF (recommended)

Consolidated editions published by FBR and SECP are converted with `scripts/extract_pdf.py`, which reads the PDF's layout (font sizes, bold headings, superscripts) rather than plain text. It:

- finds each provision from its bold number and heading, including inserted (`[3A.`) and omitted (`[33A. ***]`) provisions;
- turns amendment superscripts into `{fn:<page>-<number>}` markers and attaches the footnote text to the provision (`"fn": [{"n": "28-142", "text": "Substituted for seventeen vide ..."}]`), including FBR's chapter endnotes ("LEGAL REFERENCE") when `"endnotes": true`;
- records the PDF page of every provision, so the site can link to the official page;
- lists schedules and annexures with their PDF page instead of reflowing their tables.

Steps:

1. Put the PDF in `sources/pdf/` and add an entry to `sources/manifest.json` (id, file, title, number, type, unit, categories, parent, "amended up to" date, source, and any `caution`).
2. `pip install pymupdf`, then `python3 scripts/extract_pdf.py <id>`. The report compares the result with the PDF's own contents list.
3. `python3 scripts/check_sequence.py` must show no gaps or duplicates; `npm test` enforces the same.
4. Spot-check provisions against the PDF (the **PDF p.** button on each provision opens the right page).
5. Items that are mostly tables (fee schedules, classification grids) are added with `"pdfOnly": true` and shown as the official PDF.

Per-document options in the manifest: `bodyStartPage` / `bodyEndPage` (skip contents pages without dot leaders; stop before forms), `stopAtSchedule: false` (for rules with inline "Schedule" headings), `untitledProvisions: true` (provisions numbered without headings), `endnotes: true` (notes gathered at chapter ends).

Further options, used for the FBR Income Tax Ordinance and Rules:

| Option | Use |
|---|---|
| `tocPages: [first, last]` | Read a contents list laid out in columns (no dot leaders) for the completeness report. |
| `omittedFromToc: true` | Add provisions the contents list shows as omitted or renumbered but the body prints only as a bare `N[ ]` marker. |
| `omittedFromNotes: true` | Add provisions known only from a note such as "Rule 35 omitted by SRO …". |
| `plainNumberProvisions: ["6", "7"]` | Provisions printed with a regular-weight number and no heading (checked by hand). |
| `numberingGaps: [54, …]` | Numbers the edition does not print at all; explain them in `sourceNotes`. The tests accept only documented gaps. |
| `refSizeRatio` | Largest size of an amendment marker set without the superscript flag, relative to body text (default 0.75). |
| `notesPerPage: true` | Note numbers restart on every page: never borrow a note from an earlier page. |
| `footnoteRule: 144` | Split notes at the footnote separator rule of this width (Word's 2-inch rule), for editions whose notes vary in size. |
| `headerBand: 135` | Drop running headers: lines above this height that recur on other pages. |
| `nestedHeadings: true` | Keep "Chapter III …" and the "Part I …" heading under it together. |
| `schedules: [{title, page}]` | List the schedules and their PDF pages yourself when the edition's headings cannot be detected. |
| `noteMaxSize: 10` | Largest font size of footnote text, for editions whose body text varies in size from page to page. |
| `annexInline: true` | Annexures printed between chapters: an annexure ends at the next chapter heading or the next provision in sequence. |
| `lowercaseContinues: true` | Double-spaced editions: a new paragraph needs a clause label, "Provided"/"Explanation", or a finished sentence before it. |
| `imageProvisions: [{no, title, page, pages}]` | Provisions printed only as scanned images: listed with their contents-list heading and a pointer to the PDF pages. No text is invented. |
| `plainHeadings: true` | Accept "CHAPTER I" / "PART II" labels printed in regular weight (Pakistan Code editions). |
| `spaceGaps: true` | Insert the space between adjacent font runs that are visibly apart but carry no space character. |
| `footnoteRuleOnly: [first, last]` | On these PDF pages, notes are only what lies below the separator rule (`footnoteRule`); use it where a table is printed in the same type size as the notes. `true` applies it to every page. |
| `scannedContents: "<file>.json"` | A scanned edition with no text layer: provisions are listed from a checked contents file in `sources/contents/` (parts, numbers, headings, scan pages), each pointing to its page in the PDF. No body text is taken from OCR. Build the contents with `swift scripts/ocr_pdf.swift <pdf> <out.txt>` (macOS Vision; `OCR_DPI=420` for a second reading), and check every heading the two readings disagree on against the scan. |
| `maxJump: 4` | Largest rise in provision number accepted from one provision to the next (default 25). Lower it when a heading wraps so that a number sits at a line start inside it ("… under section / 290. -" read as section 290). |
| `pdfUrl`, `remotePdf: true` | Link the regulator's own PDF instead of republishing it (for very large editions). The extractor downloads it when it is not in `sources/pdf/`. |

Notes whose markers sit in a chapter or part heading are stored on that heading (`parts[].fn`), and notes on the title or enacting notification before the first provision on the instrument (`frontNotes`); the site lists both. With `notesPerPage`, a note that did not fit is taken from the next page, and a three-digit "marker" with no note is restored as plain text (a section number in a table). Markers printed a few points above their line are put back into it. A note that no provision cites is kept only if it reads like an amendment note. A note found on a schedule page is kept only when a provision cites its marker, and a repeated marker may borrow a note from at most 15 pages back. The report also counts `unlinkedMarkers` (amendment markers whose note was not captured; the site marks them and points to the PDF page) and `notesFromEarlierPages`.

## 2A. Adding a missing instrument end to end (method of 1 Dec 2026, 21 instruments)

1. **Is it really missing?** Many "missing" names in `docs/LIFECYCLE_REPORT.md` are chapters of a held law (Customs Rules 2001 Chapter XLIV = Tracking and Monitoring of Cargo Rules 2023), a misdated title (Easy Exit "2016"), a draft (read the notice's first page: "draft …", "published for information of all persons"), or a circular explaining an amendment (circulars never amend). Fix those by adding the name to the instrument's `aliases` (with its year), not by adding a duplicate.
2. **Get the regulator's own file**, newest consolidated edition first:
   - FBR: `fbr.gov.pk/act-rules-ordinances/131226` lists each Act/Rules page; `download1.fbr.gov.pk` links download with `curl`. Originals of rules (S.R.O.s) are found with FBR's SRO search, which answers only inside its page: open `fbr.gov.pk/ShowSROs?Department=Customs` in the editor's Chrome and call the page's own `fetch_SROs(dept, from, to, text)`; a date window (`'08/01/2023','08/10/2023'`) finds S.R.O.s whose titles do not name the rules. An amending S.R.O. usually names the original ("notified vide S.R.O. 413(I)/2012").
   - SECP: the OneDrive "SECP website sweep" folder first; otherwise SECP's list pages in the editor's Chrome (fetch the row's link from the page itself). Never script around SECP's bot check.
   - A regulator's **Word file** (.doc/.docx): make the PDF with Microsoft Word (`osascript -e 'tell application "Microsoft Word" … save as d file name … file format format PDF'`) so automatic rule and clause numbering prints. `textutil` and python-docx drop automatic numbers ("(i)", "1.") and must not be used for law text. Say in the caution that the PDF was made from the regulator's Word file.
3. **Read the text** with the right tool:
   - text PDF with bold numbered provisions: `scripts/extract_pdf.py` (footnotes separated); declare schedules with `schedules: [{title, page}]` using the **printed heading** as title (e.g. "Table-1") and the PDF page where it starts, and set `bodyEndPage` to the page where the last section ends (check that page: a section often continues onto the schedule's first page); then `tools/schedule_tables.py --apply <id>` puts tables inline;
   - scans: `tools/pdf_to_sections.py <id> --apply` (Apple Vision); it now reads a PDF's own text layer when one exists (`--ocr` forces recognition) and leaves new instruments Unverified;
   - compilations whose numbering restarts by chapter or that mix rules and tables (FBR Customs Rules 2001, Sales Tax Special Procedures Rules): `--pages`.
4. **Check numbering**: `python3 scripts/check_sequence.py`. A gap usually means the extractor folded an untitled provision ("10. (1) In exercise…", "32. (1) Composition:") or a bracketed insert ("1[14. Register…") into the one above: split it out word for word from the PDF text; a number printed only as "[Omitted]" goes in `numberingGaps` with a sentence in the caution. Headings must not be invented: an untitled provision keeps `title: ""`.
5. **Repealed instruments** are added too (kept for earlier periods): find the repeal in the repealing text ("regulation 45(1)(a) …", "in supersession of S.R.O. 413(I)/2012") and record it.
6. **Finish**: `python3 tools/finalize_instrument.py <id> --group <group> [--repealed-by <id> --repeal "Repealed by …"]`, then `scripts/extract_schedule_text.py <id>`, `tools/later_amendments.py --apply`, `tools/lifecycle.py --write`, build, `tools/ai` `make_vectors.mjs`, `npm test`; add a changelog entry.

**Grouping a rule or regulation under its Act (`parent`, done for 132 instruments on 2 Dec 2026).** Read the enabling clause of the instrument's own official text ("In exercise of the powers conferred by section N of the X Act …") and set `parent` (in the act JSON and in `sources/manifest.json`) to the first-named law that is in the library. Rules made under a repealed law (Companies Ordinance 1984, Securities and Exchange Ordinance 1969) go under that repealed law, as the text says. Where the enabling law is not in the library (Companies (Appointment of Trustees) Act 1972, the Takeovers Ordinance 2002) leave `parent` empty. Use the top law only: a `parent` that itself has a `parent` would hide the child on the library page. Never infer it from the title alone. If a later Act continued the rule as its own (Companies Act 2017 s.509(2)(b) for rules made under the Companies Ordinance 1984, Securities Act 2015 s.177(7)-(9) for rules and regulations under the Securities and Exchange Ordinance 1969 and the Takeovers Ordinance 2002), also list the later Act in `alsoUnder` (a list of ids): only for instruments still in force, and not for NBFC (Part VIII-A) rules, which stay under the Ordinance.

## 3. Loading a law from plain text

1. **Get the authoritative text.** Use the Gazette or the regulator's consolidated version (SECP, FBR, SBP, FMU, Pakistan Code).
2. **Convert.** Copy the PDF text into a `.txt` file and run the importer:
   ```bash
   npm run import -- act.txt --id <id> --title "<Title>" --number "<Act No.>" --type act --category <category> > data/acts/<id>.json
   ```
   The importer detects `PART`/`CHAPTER` headings and provisions written as `12. Heading.—(1) Text`, and indents `(a)` and `(i)` clauses.
3. **Proof-read.** PDF extraction breaks lines, drops dashes and confuses `(i)` (letter) and `(i)` (roman). Compare every provision line by line.
4. **Complete metadata:** dates, source, aliases, and amendment notes.
5. **Verify.** A second person checks the file against the source, then sets `verification.status` to `verified` with their name and date. `python3 scripts/verify_sheet.py <id>` (or `--unverified` for all) writes a printable checklist to `verification/<id>.html`: one row per provision with its heading, first and last words, amendment-note count and a link that opens the PDF at its page. When every row is ticked, `python3 scripts/mark_verified.py <id> --by "Name" --against "SECP PDF of …"` records it.
6. **Test and publish:** `npm test`, then push. The website rebuilds automatically.

## 4. Keeping the law current

- **Finding laws that need updating:** `npm run check-updates` compares each instrument's edition with the latest edition on its regulator's website, using the `watch` entry in `sources/manifest.json`: `page` is the regulator's listing page and `match` a pattern for that law's links; `manual: true` marks pages with no dated editions. The "amended / updated up to" date is read from each link's text or file name. A GitHub workflow runs it every Monday, saves `data/update-check.json` (shown on the site's **Sources** page) and opens an issue when a newer edition is published. SECP's website blocks automated access, so SECP instruments are listed for a manual check with a link to the page.

- **SECP and other sites that block automated access — lawful ways to check them:** the library never tries to get round a site's bot protection. Instead:
  1. **Run the check from your own computer.** `npm run check-updates` uses an ordinary connection; sites that block data-centre traffic (such as the CI runner) often answer normally from a home or office connection.
  2. **Save the listing pages from your browser.** Open each SECP listing (Acts, Rules, Regulations, Notifications) in your browser, use *Save Page As… → Webpage, HTML only* into one folder, then run `npm run check-updates -- --saved <folder> --json data/update-check.json`. Each saved page is matched to its address (the "saved from url" note or the canonical link) and read exactly as a fetched page; the posting-date column is ignored so only the edition date in the title counts.
  3. **Search engines' public index.** Titles, dates and document links of SECP pages can be found through an ordinary web search restricted to `secp.gov.pk`. Record what was found this way with `"found": { "date": "…", "how": "search-index" }` in `data/related/<act>.json`; the site shows it as to be confirmed against the instrument.
  4. **Ask SECP.** SECP can be asked for a feed of new notifications or permission for a once-a-week check identified by its user agent; once permission is given, add the page to `watch` like any other.

- **Hand checks with screenshots (SECP and other blocked sites):** when you check a regulator's listing by hand, save a screenshot of it in `sources/evidence/` (PNG, JPEG or WebP, named `<site>-<page>-<YYYY-MM-DD>`) and add a check to `data/manual-checks.json`, newest first: `date`, `page`, `listing` (where on the site), `screenshot`, and `covers`, which maps each instrument id the screenshot shows to `{ "listed": "<the title as listed>", "listedOn": "<date shown>" }`. The status is worked out from the date in `listed` against the instrument's `lastAmended`; give `"status": "current"` when the listing carries no date. The **Sources** page then shows the result with the screenshot, the instrument page shows "Checked on regulator website", and a newer edition shows as **Newer edition published**.

- **Instruments made under an Act:** `data/related/<act id>.json` lists the rules, regulations, notifications and schedules made under an Act, with the sections each one carries out (`sections`), whether it is in the library (`library`), its status (`in-force` or `repealed`, with `replacedBy`), the latest edition seen on the regulator's site (`latest`, `seen` with the screenshot), the `basis` for the link and anything still to `confirm`. Sections cited by instruments already in the library ("section 199 of the Act") are linked automatically, so they need no entry. The build adds a "Rules, regulations and notifications" box under each section of the Act and a section-by-section page (`acts/<act id>/related.html`) that also lists the sections leaving details to be specified or prescribed for which no instrument has been identified yet. When an instrument is added to the library, set its `library` id.

- After each **Finance Act**, **SRO** or **amendment Act**, update the affected provisions, add a note (`"Substituted by the Finance Act, 2026, s. 5"`), update `lastAmended`, and re-verify.
- Never edit a verified file without re-verifying it. Updating the text means updating `verifiedBy` and `verifiedOn` too.
- Keep repealed instruments with `"status": "repealed"`; they remain citable for past transactions.

## 5. Rules the validator enforces

`npm run validate` fails the build if an instrument has missing fields, an unknown category or type, a duplicate provision number, a missing parent, a malformed date, or a `verified` status without who/when/against.

## Schedules, annexures and forms as text (instruments read from the printed edition)

Instruments that have no official PDF (read from the printed edition) carry their schedules, annexures and forms in `schedules[]` as `{ "title": "...", "text": ["paragraph", ">(a) indented paragraph", ...] }` (no `page`). The page shows them in the "Schedules, annexures and forms" section after the provisions, with each in the contents list, found by the filter box and by search (by words only: they are not in the search-by-meaning passages). `schedulesNote` is shown above them. Entries with `page` and no `text` still link to the official PDF.
They are produced by `BOOK_SCHEDULES=1 python3 tools/ocr/book_to_json.py ...` (same arguments as a conversion; it changes only `schedules` and `schedulesNote` in the existing `data/acts/<id>.json`): the lines after the last provision are split at SCHEDULE / ANNEXURE / APPENDIX / FORM headings; where a schedule was printed twice (a page and its later replacement) only the newest version is kept. Tables and blanks come out simplified (columns read in turn), so the note tells readers to consult the printed form, and they stay Unverified.

## Converting long PDFs and "books" (the Foreign Exchange Manual method, 26 Nov 2026)
Apply the same steps to any long PDF (manuals, chapter files, circular compilations):
1. **Read the layout, not just the text.** With PyMuPDF `get_text("dict")` take each line's position, size and bold flag. Join lines on the same row (a number and its title are often separate lines). Work out the body size and left margin per file: two downloads of the same chapter can differ.
2. **Find headings from the PDF itself** (bold "N." lines whose numbers rise), not from the printed contents list, which is often out of date. Compare the two and report gaps (`tools/fe_manual.py` prints them). Keep "Omitted" paragraphs.
3. **Keep the hierarchy.** Chapter and "Part" headings become parts; each numbered paragraph a provision; "(i)", "(a)", "(i)" under "(a)" become `>` levels (read from the label sequence: (h) then (i) is a letter, a fresh "(i)" under a letter is a roman sub-list).
4. **Footnotes** (small type at the foot) become `fn` notes with `{fn:page-n}` markers at the superscript; page numbers and running headers are dropped.
5. **Reading aids** (build): list labels are bold on every instrument; set `"runInHeadings": true` in an instrument's JSON to make short captions ("(i) Definitions:", "Instruments: ...") bold.
6. **Check the result against the old data**: every old paragraph number must still exist; read a sample of long paragraphs and a table. Tables are not rebuilt (they read as running text; the caution says so).
7. Then `npm run build`, `cd tools/ai && node make_vectors.mjs`, `npm test`.

### Tables (26 Nov 2026)
- A table is stored as paragraph strings: `|!Head|Head|Head` (header row), `|a|b|c` (row), `|Caption` (one filled cell, shown as a title row). The build turns a run of them into an accessible, scrollable table (header cells `scope`, numbers right-aligned, zebra rows, wide tables in smaller type). Search and AI passages read a row as its cells joined by " · ".
- New conversions: `tools/pdf_tables.py` (PyMuPDF `find_tables`, empty rows/columns dropped) is used by `tools/fe_manual.py`.
- Instruments already in `data/acts`: `python3 tools/add_tables.py <id> [--apply]` (or `--all`) turns a table into rows only when its words, in any reading order, are exactly the words of one run of the provision's text; it refuses to write if any instrument's words would change. Tables left as text are listed: most are in annexures and forms that exist only as linked PDF pages, or sit among other text; they need the table-aware step in the extractor.
- Tables without ruled lines are not detected.
