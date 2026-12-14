# Book scans (other than the S.A. Salam company-law book)

Where they are: `~/Documents/Book scans/<one folder per book>` on the user's Mac (not in the repository; macOS blocks OneDrive for
Claude Code, so scans are read from Documents). The S.A. Salam book stays in its own folder (see `docs/SALAM_COVERAGE.md`). Each
folder has a `README.txt` (what it is, pages, text layer). New scans: the user saves them in Downloads or the Salam folder;
Claude moves each book into its own folder, writes the README and adds a row here.

Rules (same as the Salam book unless the user decides otherwise): scans are image-only until OCR is run (`tools/ocr`, Apple Vision;
OCR text in an `_ocr text` sub-folder); a publisher's compilation is a reference, not an official text; text taken from a book is
Unverified; a book is never named on the website; official Gazette or government text takes precedence.

| Folder | What | Files / pages | Text layer | In the library? | Next step |
|---|---|---|---|---|---|
| `Stamp Laws 2nd Edition (book, 18 parts)` | Publisher's book on stamp laws, scanned in 18 parts (publisher and year to be read from the title page) | 18 / 786 | none | No (outside the present scope) | Run OCR; read the title page; list which Acts, rules and notifications it holds; the user decides what to add |
| `Sindh Stamp - Stamp Act, E-Stamp Rules, Property Valuation Tables` | The Stamp Act 1899, Sindh E-Stamp Rules 2020, property valuation tables for 7 divisions, and "Chapter 1-4 / 5-8" (source to identify) | 18 / 320 | none | No | Identify the chapters' source; the valuation tables are not law text; official Sindh Gazette copies are needed |
| `Sindh Trusts Act 2020 - English and Urdu Rules` | Sindh Trusts Act 2020 (English) and its rules (Qawaeed, Urdu, two files) | 3 / 159 | none | No (provincial law) | OCR the English Act; the Urdu pages need an Urdu-capable OCR; the user decides whether to add |

Received 12 Dec 2026 (moved from Downloads): 39 PDFs, 1,265 pages, about 730 MB.

Which book to follow (editor, 12 Dec 2026): the book that holds only the Sindh Stamp Act (folder `Sindh Stamp - ...`) is the latest for Sindh
province; for Sindh its text wins over the all-Pakistan stamp-laws book. The all-Pakistan book is the source for the federal, Punjab, Balochistan
and Khyber Pakhtunkhwa stamp laws. The editor declared the text of both verified and current as stated in their editions (not a line-by-line check).

## Added to the library (12 Dec 2026) and how editions are kept apart

Read with `tools/scan_to_instrument.py data/book-scans/<id>.json` (cuts the pages, reads them with the project's own parser, removes the
edition's running heads, footnotes and amendment superscripts, writes the record without hosting the book's pages). Each record carries
`jurisdiction` and `editionNote`, shown on its page ("Applies in", "Edition") and in the Index row. The editor declared the text verified and
current as stated in each edition (not a line-by-line check); the editions are not named on the website.

| Instrument | From | Provisions |
|---|---|---|
| `stamp-act-1899-sindh` The Stamp Act, 1899 (Sindh edition) | the Sindh-only stamp book (latest for Sindh) | 82 sections in 8 chapters; Schedule I (rates) NOT yet in the text: its table columns could not be read reliably |
| `sindh-e-stamp-rules-2020` | the Sindh-only stamp book | 21 rules |
| `sindh-trusts-act-2020` | the 2025 Sindh trusts edition | 123 sections in 11 chapters |
| `sindh-trusts-rules-2020` | the 2025 Sindh trusts edition | 15 rules and 8 schedules |
| `trusts-act-1882` | the 2025 Sindh trusts edition (federal Act as printed there) | 97 sections in 9 chapters |

Two editions of the stamp laws exist and must stay separate: the Sindh-only book (above) and the all-provinces book (federal Act and the Punjab,
Balochistan and Khyber Pakhtunkhwa schedules, with commentary). The all-provinces book is NOT yet in the library: its statutory text is woven
through a publisher's commentary and case digests, so it needs a layout-aware pass, and the commentary needs the editor's confirmation of rights
(see TODO 155). When it is added, it will be its own instrument (federal text, with a separate title and `jurisdiction`), never merged with the Sindh one.
Not added: the property valuation tables (not law text) and the Urdu Sindh Trusts Rules (Qawaeed) scans (need Urdu-capable recognition).

- **Law & Procedures Volume [2] Part [2]** (5 PDFs, 1,022 pp; Parts V-VII: NBFCs, NBFC and Notified Entities Regulations 2008, Modaraba, Competition): received 13 Dec 2026 in Downloads, filed in the Salam folder `Law & Procedures   Volume [2] Part [2]`, OCR text in `_ocr text/` (Apple Vision, image-only). Word check against the library: 93-98% of our words found; nothing converted yet; `page-map.json` not yet rebuilt for it.
