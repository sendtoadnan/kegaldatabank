# Finding what is "not found": strategy and results (13 Dec 2026)

Written for the stamp-law gaps; the same steps apply to any law the library lacks. The directory of sites is
`data/sources-directory.json` (shown on the site as `legal-sources.html`); `python3 tools/source_sweep.py --write` re-checks which answer.

## Strategy, in the order that worked

1. **Ask the legislature's own list, not a search engine.** An Assembly lists every Act it passed, by year, with the PDF:
   - Sindh: `pas.gov.pk/acts/<tenure>` (31 = 2013-18, 32 = 2018-23, 33 = 2024-); `/acts/details/<tenure>/<id>` links `/uploads/acts/<file>.pdf`.
   - Balochistan: `pabalochistan.gov.pk/acts` lists every Finance Act from 1972, each with its PDF.
   - Punjab: `punjablaws.gov.pk` (consolidated, with footnotes) and `pap.gov.pk`.
   - KP: `kpcode.kp.gov.pk` (search URL in the directory) and `pakp.gov.pk`.
   - Federal: `pakistancode.gov.pk` (back on line 13 Dec), `na.gov.pk`.
2. **If the official site refuses connections, use the Internet Archive's copy of it.** `sindhlaws.gov.pk` refuses this Mac and the fetch
   service, but `web.archive.org/web/2/<original url>` serves its PDFs and its "Act.aspx?MenuID=MID-000010&Act_Year=YYYY" list pages
   (title, number, date, PDF id). The CDX index (`web.archive.org/cdx/search/cdx?url=sindhlaws.gov.pk/setup/publications_SindhCode&matchType=prefix`)
   lists about 3,900 archived files. Record in `source` that the file is the Archive's copy of the official one.
3. **Use commentary only as a pointer.** KPMG, PwC and AFF yearly memoranda, law-firm pages and `sldsystempk.com` say which Finance Act changed
   which law in which year ("Sindh: no Finance Bill in 2022"), so the official file can be found; their text is never copied.
4. **Read the Act itself for the stamp provision.** A Finance Act is added only after its text shows an amendment of the Stamp Act (search "Stamp").
   Scans are read by text recognition and, for law text that goes into an edition, by eye from the page image.
5. **Apply an amendment to a compilation only from the official words**, with a footnote naming the Act; an amendment that is not yet in
   force (Balochistan Finance Act 2021: "on such date as the Board of Revenue notifies") is recorded, not applied.
6. **Say what was not found and why**, in the instrument's caution, the guide and `docs/TODO.md`.

## Results for the stamp-law gaps

| Gap listed on 13 Dec | Result |
|---|---|
| Sindh Finance Acts 2016, 2018, 2021-2023 | **2016 found** (Sindh Act XXIV of 2016; amends ss.31, 73 and Schedule; Archive copy of the Sindh Code file; added). 2018, 2021, 2022, 2023: none on the Assembly's list (tenures 31-33); PwC's memorandum says Sindh passed no Finance Bill in 2022. The Stamp (Sindh Amendment) Act 2023 did the 2023 stamp changes. |
| Sindh Finance Act 2019 | Found on pas.gov.pk (tenure 32), added. |
| Balochistan Finance Acts 2020, 2022-2025 | 2020 and 2024 read: no Stamp Act change. 2025 mentions the Stamp Act only in a definition. No 2022 Act on the Assembly's list. **2023 found: substitutes Article 33 and 40(d)** (applied to the compilation). Also found and added: **1995, 1996** (Schedule I, since replaced) and **2013** (substitutes s.27-A, applied). |
| Federal Stamp Rules | None found: no ICT stamp rules on Pakistan Code or the ICT Administration's site; ICT moved to e-stamping on 1 Feb 2026 by notification (news reports only). |
| Older Sindh amending instruments (not on the list of gaps) | Found by reading the Archive's copies of the Sindh Code's Act and Ordinance lists for every year: 24 Finance Acts, Finance Ordinances and Stamp (Sind Amendment) Acts and Ordinances (1975-2016) that amend the Stamp Act, added. The Stamp (Sindh Amendment) Ordinance 2002 (XVIII of 2002) is listed by the Sindh Code but its file is not in the Archive. |
| Sindh Stamp Rules | No official PDF found; `bor.sindh.gov.pk` and `sindhzameen.gos.pk` list the Act and a fee schedule only. |
| Sindh e-Stamp Rules 2020, Sindh Trusts Rules 2020 | Not among the Archive's 663 newer Sindh Code Act files; rules are listed by department in a script-driven page the Archive did not keep. KPMG's PDF of the e-Stamp Rules is a publication, not the notification. |
| Punjab Stamp Rules 1934 | Found (Board of Revenue Punjab library), added. |

## What to do next time

- Run `tools/source_sweep.py` first: a site that was down yesterday may be up.
- For a Sindh item, search the Archive's Sindh Code copy (CDX list above) before giving up.
- Ask the editor to open `sindhlaws.gov.pk` in their own Chrome only if the Archive has no copy.
