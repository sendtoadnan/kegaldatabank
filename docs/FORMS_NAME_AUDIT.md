# Audit of form, annexure, schedule and appendix names

Made by `tools/forms_name_audit.py`: the words of each name Find a form shows are looked for on the item's official PDF page (and the next), in the text layer and, where needed, in the page read by Apple Vision. Items without a PDF page are checked against their own text. ok = at least 80% of the name's words are on the page.

**791 named items: mismatch 4, no-pdf-page 25, ok 758, partly 4**

| Verdict | Instrument | Item | Page | Words found | Name shown | Words not found |
|---|---|---|---|---|---|---|
| mismatch | companies-court-rules-1997 | Appendix I | 64 | 0% | Forms | forms |
| mismatch | companies-court-rules-1997 | Appendix II | 210 | 0% | Statements of receipts and payments | statements receipts payments |
| mismatch | foreign-exchange-manual | Appendix IV | 1 | 0% | List of Authorized Dealers | list authorized dealers |
| mismatch | securities-act-2015 | The Schedule | 127 | 0% | repeals | repeals |
| no-pdf-page | foreign-exchange-manual | Appendix III-1 | — | 28% | NOTIFICATION NO. F.E. 21/48-SB DATED THE 1ST JULY, 1948 — Export of jewellery to Acceding  | notification dated july export acceding |
| no-pdf-page | foreign-exchange-manual | Appendix III-2 | — | 71% | NOTIFICATION NO. F.E. 28/49-SB DATED THE 14TH MAY, 1949 — Import of gold and silver in tra | may import |
| no-pdf-page | foreign-exchange-manual | Appendix III-4 | — | 67% | NOTIFICATION NO.F.E. 56/53-SB DATED THE 7TH MAY, 1953 — Payment to the Non-residents | non residents |
| no-pdf-page | foreign-exchange-manual | Appendix III-5 | — | 33% | NOTIFICATION NO. F.E. 71/58-SB DATED THE 22ND MAY, 1958 | notification may |
| no-pdf-page | foreign-exchange-manual | Appendix III-7 | — | 67% | NOTIFICATION NO. F.E. 73/59-SB DATED THE 25TH FEBRUARY, 1959 | february |
| no-pdf-page | foreign-exchange-manual | Appendix III-8 | — | 67% | NOTIFICATION NO. F.E. 74/59-SB DATED THE 25TH FEBRUARY, 1959 | february |
| no-pdf-page | foreign-exchange-manual | Appendix III-9 | — | 67% | NOTIFICATION NO.F.E. 1/63-SB DATED THE 14TH OCTOBER, 1963 | october |
| no-pdf-page | foreign-exchange-manual | Appendix III-12 | — | 67% | NOTIFICATION NO.FE.4/91-SB DATED THE 26TH FEBRUARY, 1991 | february |
| no-pdf-page | foreign-exchange-manual | Appendix III-13 | — | 67% | NOTIFICATION NO.F.E.4/92-SB DATED THE 28TH DECEMBER, 1992 — Export of Currency Notes | december export |
| no-pdf-page | foreign-exchange-manual | Appendix III-14 | — | 67% | NOTIFICATION NO.F.E.5/92-SB DATED THE 28TH DECEMBER, 1992 — Import of Currency Notes | december import |
| no-pdf-page | foreign-exchange-manual | Appendix III-15 | — | 67% | NOTIFICATION NO. F.E.1/94-SB DATED THE 20TH MARCH, 1994 | march |
| no-pdf-page | foreign-exchange-manual | Appendix III-16 | — | 67% | NOTIFICATION NO. F.E.2/98-SB DATED THE 21ST JULY, 1998 | july |
| no-pdf-page | foreign-exchange-manual | Appendix III-17 | — | 67% | NOTIFICATION NO. F.E. 1/2000-SB DATED THE 21ST AUGUST, 2000 | august |
| no-pdf-page | foreign-exchange-manual | Appendix III-18 | — | 33% | NOTIFICATION NO. F.E. 2/2000-SB DATED THE 21ST AUGUST, 2000 | notification august |
| no-pdf-page | foreign-exchange-manual | Appendix III-21 | — | 67% | NOTIFICATION NO. F.E. 3/2001-SB DATED THE 28TH SEPTEMBER, 2001 | september |
| no-pdf-page | foreign-exchange-manual | Appendix III-22 | — | 67% | NOTIFICATION NO.F.E.1/2012-SB DATED THE 16th JUNE, 2012 | june |
| no-pdf-page | foreign-exchange-manual | Appendix III-23 | — | 0% | NOTIFICATION NO.F.E.1/2015-SB DATED 1ST JUNE, 2015 | notification dated june |
| no-pdf-page | foreign-exchange-manual | Appendix III-24 | — | 0% | NOTIFICATION NO.F.E.1/2016-SB DATED JULY 26, 2016 | notification dated july |
| no-pdf-page | foreign-exchange-manual | Appendix III-25 | — | 50% | NOTIFICATION NO. F.E.1/2017-SB — Export of Currency Notes | notification export |
| no-pdf-page | foreign-exchange-manual | Appendix III-26 | — | 75% | NOTIFICATION NO. F.E.2/2017-SB — Import of Currency Notes | import |
| no-pdf-page | foreign-exchange-manual | Appendix III-30 | — | 0% | NOTIFICATION NO. F.E.4/2018-SB | notification |
| no-pdf-page | foreign-exchange-manual | Appendix III-34 | — | 0% | NOTIFICATION NO. F.E 2/2021-SB | notification |
| no-pdf-page | public-sector-companies-cg-rules-2013 | Annexure | — | 71% | Criteria for Determining a 'Fit and Proper Person' [See Rule 3(7)] | see rule |
| no-pdf-page | securities-futures-advisers-regulations-2017 | Annexure C | — | 67% | Contents of the Standardized Distribution Agreement [see Regulation 18(1)(w)] | see regulation |
| no-pdf-page | securities-managers-regulations-2024 | Form C | — | 75% | Application for grant of renewal of licence as securities manager [see regulation 7(1)] | see regulation |
| partly | aml-act-2010 | Schedule I | 36 | 50% | Predicate offences | predicate |
| partly | companies-easy-exit-regulations-2014 | FORM EE-III | 7 | 50% | Declaration/ indemnity [See Regulation 3(1)(c)] | declaration indemnity |
| partly | credit-bureau-rules-2016 | FORM B | 5 | 75% | Declaration of fidelity and secrecy in terms of section 28(2) of the Credit Bureaus Act, 2 | declaration terms |
| partly | geographical-indications-rules-2020 | FORM GI-03 | 39 | 75% | Advertisement for registration of authorised user | registration |

## Reviewed by hand (1 Dec 2026)
- **mismatch, but right:** Companies (Court) Rules Appendix I "Forms" and Appendix II "Statements of receipts and payments" (pages 64 and 210 are correct; the names are our own descriptions of what each appendix holds, not headings); Securities Act Schedule "repeals (section 178)" (the page is a table "Short title / Extent of repeal"); Foreign Exchange Manual Appendix IV "List of Authorized Dealers" (printed on page 1 of its own PDF: the audit read it from the Manual's PDF).
- **partly, but right:** the missing words are misread on the scan itself (Credit Bureau Rules Form B "DĘCLARATION … IN TERM$", Geographical Indications GI-03 "REGISTRAȚION", Easy Exit EE-III); AML Act Schedule I "Predicate offences" is the subject named by section 2(xxvi), not a printed heading.
- **no-pdf-page:** Foreign Exchange Manual Appendix III notifications (titles as published by the State Bank on its web page) and three items whose reference "[see …]" ends the title; nothing to correct.
- **Fixed by this audit:** Foreign Exchange Manual Appendix V "Form 8" on page 174 is Form 89 (the PDF prints "8 9"); 72 Appendix V forms had no name although each page prints one (now named); 40 names from earlier passes corrected on 1 Dec 2026 (split words, letterheads, misread scans).
- **Duplicates to merge (for a person):** Trade Marks Rules "FORM 0-2"/"FORM O-2" and "FORM 0-3"/"FORM O-3" are the same two forms read twice (text layer and recognition); both carry the printed name.
