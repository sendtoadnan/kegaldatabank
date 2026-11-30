# Finding the names of the remaining forms, schedules and annexures

Written 1 Dec 2026 (task 124). **138** schedules, annexures, appendices and forms still show only their label in
Find a form (`forms.html`): 86 forms, 34 schedules, 11 annexures/annexes, 2 appendices and 5 others. This note sets
out how to name them without guessing, in the order the work should be done, and lists every item with its route.

## Progress (1 Dec 2026: steps 1 to 7 carried out)
| Step | Tool | Result |
|---|---|---|
| 1 Fix the page | `tools/forms_find_page.py --apply` | 5 pages set (Competition appeal schedules, Reporting and Disclosure Forms 1, 2 and 4); the other shared pages are right (short forms printed on one page); Trade Marks 0-2/O-2 and 0-3/O-3 are duplicates to merge |
| 2 Read the heading better | `tools/forms_names.py --ocr --crop` + reading the recognised text | 9 names by the enlarged top-of-page reading; Copyright Forms A–I, 12 Geographical Indications forms, Sales Tax STR-27/32 and others read from the page and kept in `tools/forms_names_manual.json` |
| 3 The instrument's own lists | `tools/forms_purpose.py` (fee schedule) | Trade Marks forms TM-6, 9, 13, 23, TMA-1 described from the First Schedule's fee entries |
| 4 What it is for | `tools/forms_purpose.py --apply` | 71 items show "Used for: <heading of the provision> (section/rule N)" in Find a form, in a lighter style |
| 5 Regulator listings | — | Not needed for the IPO forms: their printed headings were readable in step 2. FBR and IPO pages remain the next source for the 19 below |
| 6 A person reads the rest | `tools/forms_names_sheet.py` → `docs/FORMS_NAMES_CHECKLIST.html` | 138 rows: 71 with only a "used for" line, 48 Foreign Exchange Manual Appendix V forms whose page prints no clear heading, 19 others |
| 7 Accept the label | empty name in `tools/forms_names_manual.json` → `noName` | 10 items whose page prints no heading (lists of banks or laws, bare tables) |

`python3 tools/forms_names_sheet.py --report` gives the current count. The table at the end of this note is the plan as made on 1 Dec 2026, before these steps.

## Rules that do not change
- A **name** (`schedules[].name`) is only what is printed on the form's or schedule's own page in the official PDF
  (or the trusted printed edition). Nothing is typed from memory or made up.
- A description taken from somewhere else in the instrument (the rule that prescribes the form, a fee table) is
  **not** a printed name. It is stored apart as `purpose` with where it came from, and shown differently
  ("Form VI · used for: prohibition on importation of infringing copies, rule 18").
- A name from a regulator's website is recorded with the page it came from (`nameFrom`), and is only used where the
  PDF page itself has no readable heading.
- Every name added is listed for a person to look over (`tools/forms_names.py` prints them; corrections and
  headings read by hand go in `tools/forms_names_manual.json`).

## Why these 138 are still unnamed
| Reason | Items | What it means |
|---|---|---|
| Wrong or missing PDF page | 36 | 26 items share a page with another item (for example Trade Marks forms O-2, O-3, 0-2 and 0-3 all point to page 102; Customs Act First to Third Schedules to page 279) and 10 have no page at all, so the tools read the wrong page or none. |
| Heading not readable on the page | 37 | Scans or pages where the heading sits under a letterhead or is printed faintly (Geographical Indications, Copyright Forms A to J, Sales Tax Rules STR forms and Annexes). |
| Listed by number in another part of the instrument | 20 | The Trade Marks Rules First Schedule and Patents Rules fee schedule have a "Form No." column next to each fee's description; some forms are named in another form or schedule. |
| No heading printed, but a rule or section says what it is | 38 | Mostly schedules of Acts that are bare tables (Sales Tax Act Third to Twelfth Schedules, Customs Act schedules) and forms prescribed by a rule ("shall be made in Form II"). |
| Nothing found yet | 7 | Left for a person to read the page. |

## The strategy, step by step
1. **Fix the page first** (route 1, 36 items). A new check in `tools/forms_names.py --pages` will look for
   each item's own label ("FORM O-2", "THIRD SCHEDULE") in the official PDF, by text layer and by Apple Vision, and
   correct `page` where the label is found on a different page; items with two blocks for one form (Trade Marks
   0-2 and O-2: a recognition slip of the same form) are merged. Then the item is run again through steps 2 to 4.
   Expected: most of the 36 move to a named state, because their real page has a heading.
2. **Read the heading better** (route 2, 37 items). Crop the top third of the page and read it again at
   three times the resolution with Apple Vision (`ocrpdf` already reads whole pages; add a crop and scale); drop the
   known letterheads ("Intellectual Property Organisation of Pakistan … Geographical Indication Registry",
   "Government of Pakistan, Federal Board of Revenue") before taking the heading; accept a name only when every word
   is an English word found elsewhere in the library (the check used on 1 Dec 2026 to catch "copyrrcht").
   Expected: the Geographical Indications and Copyright forms, whose headings are printed but sit below letterheads.
3. **Use the instrument's own lists** (route 3, 20 items). Parse the fee schedules that pair each fee
   with a form number (Trade Marks Rules First Schedule, Patents Rules fee schedule) and the Trade Marks Third
   Schedule's list of the Registrar's forms. The description next to the form number is printed in the instrument,
   so it is stored as `purpose` with the source ("Trade Marks Rules, First Schedule, entry 17"), not as the name.
4. **Say what it is for** (route 4, 38 items). Find the provision that prescribes the form or
   refers to the schedule (already found for all of these, see the table) and store its heading and number as
   `purpose`: Sales Tax Act Fifth Schedule · used for: zero-rating, section 4; Customs Act First Schedule · used for:
   rates of customs duty, section 18. Find a form shows it after the label, in a lighter style, so a reader can
   tell it from a printed name.
5. **Regulator listings** (whatever steps 1 to 4 leave for IPO Pakistan and FBR forms). IPO Pakistan's website lists
   its Trade Marks, Patents, Copyright and Geographical Indications forms by number and name; FBR lists the sales
   tax STR forms. Read those pages from the user's connection (both load locally; SECP pages only through the user's
   browser, never by getting round its bot check), match by form number, store `name` with `nameFrom`.
6. **A person reads the rest** (route 6 and anything still unnamed). `tools/forms_names.py --sheet` will write a
   checklist page (like `docs/CHECKLIST.html`) with, for each item, the PDF page link, the words read from it and a
   box for the name; names typed there go into `tools/forms_names_manual.json`.
7. **Accept the label** where the page really has no heading and nothing in the instrument describes it (some
   repealed or omitted schedules): the label stays, and the item is marked `noName: true` so it is not counted again.

## How progress is measured
`python3 tools/forms_names.py --report` (to be added) prints the count of label-only items by route; the target
after steps 1 to 5 is under 20 items for a person. Each batch: build, vectors, `npm test`, a changelog entry and
this file's table refreshed.

## Every item and its route
Routes: 1 Page, 2 Read, 3 List, 4 Purpose, 6 Person. "Found in" is the provision or list that mentions it
(searched on 1 Dec 2026).

| Route | Instrument | Item | PDF page | Regulator listing | Found in |
|---|---|---|---|---|---|
| 1 Page | companies-act-1913 | SECOND SCHEDULE | — |  | (text) rospectus in the form and containing the particulars set out in the form marked II  |
| 1 Page | companies-cost-accounts-regulations-2020 | Schedule | 19 |  |  |
| 1 Page | companies-cost-accounts-regulations-2020 | Schedule V (File No. CLD/CCD/PR/07/2020) | 19 |  |  |
| 1 Page | competition-appellate-tribunal-rules-2015 | Schedule-II [See rule 34] | — |  | Arrangement of Record |
| 1 Page | competition-appellate-tribunal-rules-2015 | Schedules | — |  |  |
| 1 Page | competition-commission-appeal-rules-2007 | Form - A | — |  |  |
| 1 Page | competition-commission-appeal-rules-2007 | SCHEDULE II | — |  | Memorandum of appeal, deposit of fee and penalty etc |
| 1 Page | customs-act-1969 | Fifth Schedule | 281 |  | (text) all be levied at such rates on import of goods or class of goods as are prescribed  |
| 1 Page | customs-act-1969 | First Schedule | 279 |  | (text) reinafter provided, customs duties shall be levied at such rates as are prescribed  |
| 1 Page | customs-act-1969 | Fourth Schedule | 281 |  | (text) - The enactment specified in the 38a[Fourth Schedule] are repealed or amended to th |
| 1 Page | customs-act-1969 | Second Schedule | 279 |  | (text) ntral Government\u201d by the Finance Ordinance,1972(XXI of 1972), section 3, page  |
| 1 Page | customs-act-1969 | Third Schedule | 279 |  | (text) ty of the foregoing provision, rules may be made on matters enumerated in the {fn:n |
| 1 Page | modaraba-companies-rules-1981 | FORM No.1 (Section 8) | 26 |  |  |
| 1 Page | modaraba-companies-rules-1981 | First Schedule | 26 |  | (text) >(d) \u201cForm\u201d means a form set out in the First Schedule; |
| 1 Page | prudential-regulations-nbfc | Annexure No | — |  | listed in FORM FOR APPROVAL OF DIRECTOR/ |
| 1 Page | reporting-disclosure-regulations-2015 | FORM 1 | — |  | Reporting of beneficial ownership in the listed equity secur |
| 1 Page | reporting-disclosure-regulations-2015 | FORM 2 | — |  | Reporting of beneficial ownership in the listed equity secur |
| 1 Page | reporting-disclosure-regulations-2015 | FORM 4 | — |  | Reporting of beneficial ownership in the listed equity secur |
| 1 Page | sales-tax-rules-2006 | Annex A | 176 | FBR forms page (STR forms, Annexes) |  |
| 1 Page | sales-tax-rules-2006 | Annex C | 176 | FBR forms page (STR forms, Annexes) | De-registration |
| 1 Page | sales-tax-rules-2006 | Form STR-2 [Omitted] | 168 | FBR forms page (STR forms, Annexes) |  |
| 1 Page | sales-tax-rules-2006 | Form STR-3 | 168 | FBR forms page (STR forms, Annexes) |  |
| 1 Page | securities-exchange-rules-1971 | SECOND SCHEDULE | — |  |  |
| 1 Page | trade-marks-rules-2004 | FORM 0-2 | 102 | IPO Pakistan forms page | Certificate of registration |
| 1 Page | trade-marks-rules-2004 | FORM 0-3 | 102 | IPO Pakistan forms page | Reminder of renewal of registration |
| 1 Page | trade-marks-rules-2004 | FORM O-1 | 100 | IPO Pakistan forms page | Procedure for giving notice |
| 1 Page | trade-marks-rules-2004 | FORM O-2 | 102 | IPO Pakistan forms page |  |
| 1 Page | trade-marks-rules-2004 | FORM O-3 | 102 | IPO Pakistan forms page |  |
| 1 Page | trade-marks-rules-2004 | FORM TM-11 | 58 | IPO Pakistan forms page | Registration |
| 1 Page | trade-marks-rules-2004 | FORM TM-12 | 58 | IPO Pakistan forms page | Renewal of registration |
| 1 Page | trade-marks-rules-2004 | FORM TM-57 | 98 | IPO Pakistan forms page | Objection to acceptance |
| 1 Page | trade-marks-rules-2004 | FORM TMA-1 | 98 | IPO Pakistan forms page | Application for registration as a trade mark agent |
| 1 Page | trade-marks-rules-2004 | FORM TMA-3 | 100 | IPO Pakistan forms page | Alteration in the Register of trade mark agents |
| 1 Page | trade-marks-rules-2004 | SECOND SCHEDULE | 98 | IPO Pakistan forms page | (text) (9) An application under clause (6) of the Second Schedule to the Ordinance to regi |
| 1 Page | trade-marks-rules-2004 | SECOND SCHEDULE | 98 | IPO Pakistan forms page | (text) (9) An application under clause (6) of the Second Schedule to the Ordinance to regi |
| 1 Page | trade-marks-rules-2004 | SECOND SCHEDULE | 100 | IPO Pakistan forms page | (text) (9) An application under clause (6) of the Second Schedule to the Ordinance to regi |
| 2 Read | companies-easy-exit-regulations-2014 | FORM EE-III [See Regulation 3(1)(c)] | 7 |  | Application procedure for striking off |
| 2 Read | companies-easy-exit-regulations-2014 | FORM EE-IV [See Regulation 3(1)(d)] | 8 |  | Application procedure for striking off |
| 2 Read | companies-profits-workers-participation-rules-1971 | ANNEXURE III | 7 |  | Functions of the Board |
| 2 Read | copyright-rules-1967 | FORM A | 33 | IPO Pakistan forms page |  |
| 2 Read | copyright-rules-1967 | FORM B | 34 | IPO Pakistan forms page |  |
| 2 Read | copyright-rules-1967 | FORM C | 35 | IPO Pakistan forms page |  |
| 2 Read | copyright-rules-1967 | FORM D | 36 | IPO Pakistan forms page |  |
| 2 Read | copyright-rules-1967 | FORM E | 37 | IPO Pakistan forms page |  |
| 2 Read | copyright-rules-1967 | FORM F | 38 | IPO Pakistan forms page |  |
| 2 Read | copyright-rules-1967 | FORM G | 39 | IPO Pakistan forms page |  |
| 2 Read | copyright-rules-1967 | FORM I | 41 | IPO Pakistan forms page | Register |
| 2 Read | copyright-rules-1967 | FORM J | 42 | IPO Pakistan forms page |  |
| 2 Read | copyright-rules-1967 | FORM VI | 22 | IPO Pakistan forms page | Prohibition on importation and exportation of infringing cop |
| 2 Read | copyright-rules-1967 | FORM VII | 25 | IPO Pakistan forms page | Consideration of the application |
| 2 Read | copyright-rules-1967 | SECOND SCHEDULE | 26 | IPO Pakistan forms page | (text) (2) Every application for registration shall be in respect of one work in the Secon |
| 2 Read | geographical-indications-rules-2020 | FORM | 30 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM CI-I | 52 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM GEOG | 45 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM GI-01 | 32 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM GI-03 | 39 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM GI-04 | 41 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM GI-07 | 46 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM GI-12 | 53 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM GI-13 | 58 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM GI-15 | 62 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM GI-17 | 64 | IPO Pakistan forms page |  |
| 2 Read | geographical-indications-rules-2020 | FORM GI-18 | 65 | IPO Pakistan forms page |  |
| 2 Read | sales-tax-rules-2006 | Annex C1 | 181 | FBR forms page (STR forms, Annexes) |  |
| 2 Read | sales-tax-rules-2006 | Form STR-1 | 164 | FBR forms page (STR forms, Annexes) | Application for registration |
| 2 Read | sales-tax-rules-2006 | Form STR-11 | 199 | FBR forms page (STR forms, Annexes) |  |
| 2 Read | sales-tax-rules-2006 | Form STR-20 | 212 | FBR forms page (STR forms, Annexes) |  |
| 2 Read | sales-tax-rules-2006 | Form STR-21 | 213 | FBR forms page (STR forms, Annexes) |  |
| 2 Read | sales-tax-rules-2006 | Form STR-22 | 214 | FBR forms page (STR forms, Annexes) |  |
| 2 Read | sales-tax-rules-2006 | Form STR-27 | 223 | FBR forms page (STR forms, Annexes) |  |
| 2 Read | sales-tax-rules-2006 | Form STR-32 | 228 | FBR forms page (STR forms, Annexes) |  |
| 2 Read | sales-tax-rules-2006 | Form STR-5 | 172 | FBR forms page (STR forms, Annexes) |  |
| 2 Read | sales-tax-rules-2006 | Form STR-6 | 173 | FBR forms page (STR forms, Annexes) | Compulsory registration |
| 3 List | brokers-agents-registration-rules-2001 | FORM C | 9 |  | Application for registration of agent |
| 3 List | copyright-rules-1967 | FORM H | 40 | IPO Pakistan forms page | listed in SECOND SCHEDULE |
| 3 List | debt-securities-trustee-regulations-2012 | Annexure-Iii | 17 |  | Renewal of Registration |
| 3 List | patents-rules-2003 | Form P-2 | 40 | IPO Pakistan forms page | Application for the grant of Patents |
| 3 List | patents-rules-2003 | Form P-28 | 75 | IPO Pakistan forms page | Address for service |
| 3 List | patents-rules-2003 | Form P-2A | 41 | IPO Pakistan forms page | Application for the grant of Patents |
| 3 List | patents-rules-2003 | Form P-2B | 43 | IPO Pakistan forms page | Savings |
| 3 List | patents-rules-2003 | Form P-2C | 44 | IPO Pakistan forms page | Savings |
| 3 List | public-offering-regulated-securities-licensing-regulations-2017 | SCHEDULE II [See regulation 5 and 7] | 15 |  | Application and procedure for granting of license |
| 3 List | shariah-advisors-regulations-2017 | Form A | 15 |  | Application procedure for Registration of Shariah Advisor |
| 3 List | structuring-debt-securities-regulations-2020 | Annexure-II [regulation 7(1)] | 35 |  | listed in SCHEDULE I [regulation 11] |
| 3 List | structuring-debt-securities-regulations-2020 | FORM E | 36 |  | listed in SCHEDULE I [regulation 11] |
| 3 List | trade-marks-rules-2004 | FORM TM-13 | 59 | IPO Pakistan forms page | Restoration of registration |
| 3 List | trade-marks-rules-2004 | FORM TM-23 | 68 | IPO Pakistan forms page | Application for entry of assignment or transmission |
| 3 List | trade-marks-rules-2004 | FORM TM-42 | 84 | IPO Pakistan forms page | Amendment of regulation relating to collective marks and ren |
| 3 List | trade-marks-rules-2004 | FORM TM-48 | 90 | IPO Pakistan forms page | Agency |
| 3 List | trade-marks-rules-2004 | FORM TM-49 | 91 | IPO Pakistan forms page | Application for registration and proceedings relating the re |
| 3 List | trade-marks-rules-2004 | FORM TM-6 | 54 | IPO Pakistan forms page | Decision of Registrar |
| 3 List | trade-marks-rules-2004 | FORM TM-9 | 56 | IPO Pakistan forms page |  |
| 3 List | trade-marks-rules-2004 | FORM TMA-2 | 99 | IPO Pakistan forms page | Restoration of removed names |
| 4 Purpose | anti-terrorism-act-1997 | THE FOURTH SCHEDULE | 53 |  | (text)  means any individual who is listed in the Fourth Schedule under section 11EE;\ |
| 4 Purpose | banking-companies-ordinance-1962 | Fourth Schedule | 109 |  | (text) rder of the State Bank, be liable to a penalty of an amount {fn:27-1}[as specified  |
| 4 Purpose | banking-companies-ordinance-1962 | Second Schedule | 101 |  | (text) rofit and loss account as on the last working day of the year in the forms set out  |
| 4 Purpose | book-building-regulations-2015 | FORM A [regulation 16] | 21 |  | Application and procedure for registration |
| 4 Purpose | companies-court-rules-1997 | Appendix I — Forms (Forms 1 to 115, with | 64 |  | Forms |
| 4 Purpose | companies-deposit-rules-1987 | FORM II [See Rule 15(1)] | 10 |  | Return of deposits to be filed with the Registrar |
| 4 Purpose | companies-regulations-2024 | Annexure – V | 276 |  | Specific forms and applications formats |
| 4 Purpose | companies-regulations-2024 | Annexure-A | 245 |  | Reservation of Name |
| 4 Purpose | debt-securities-trustee-regulations-2012 | Annexure-I | 12 |  | Application procedure for registration |
| 4 Purpose | federal-excise-act-2005 | Fourth Schedule | 103 |  | (text) {fn:14-2}[(5A) In respect of goods, specified in the Fourth Schedule, the minimum p |
| 4 Purpose | general-takaful-accounting-regulations-2019 | FORM GBBT | 13 |  | Provisions applicable only to regulatory returns |
| 4 Purpose | general-takaful-accounting-regulations-2019 | FORM GHT | 20 |  | Provisions applicable only to regulatory returns |
| 4 Purpose | general-takaful-accounting-regulations-2019 | FORM GHT | 21 |  | Provisions applicable only to regulatory returns |
| 4 Purpose | leveraged-markets-pledging-rules-2011 | FORM II [See rule 9 (1) (e)] | 30 |  | Registration of a margin financier |
| 4 Purpose | leveraged-markets-pledging-rules-2011 | FORM III [See rule 17(1)(e)] | 32 |  | Registration of a trading financier |
| 4 Purpose | leveraged-markets-pledging-rules-2011 | FORM IV [See rule 25(1) (e)] | 34 |  | Registration of a securities lender and borrower |
| 4 Purpose | leveraged-markets-pledging-rules-2011 | Form V [See rule 13 (b)] | 36 |  | Conditions applicable to margin financiers |
| 4 Purpose | leveraged-markets-pledging-rules-2011 | Form VI [See rule 22(1)(a)] | 37 |  | Additional conditions applicable to brokers who are trading |
| 4 Purpose | modaraba-companies-rules-1981 | FORM NO. II [See rule 3 (2) (d)] | 28 |  | Registrar |
| 4 Purpose | modaraba-companies-rules-1981 | FORM No. III (See Section 11) | 29 |  | Registrar |
| 4 Purpose | modaraba-companies-rules-1981 | FORM No. X [ See rule 4(4)] | 41 |  | Registration of Modaraba Company |
| 4 Purpose | modaraba-companies-rules-1981 | FORM No. XI [See rule 9 (3)] | 42 |  | Submission of annual report by modaraba company |
| 4 Purpose | modaraba-regulations-2021 | Schedule V [see Regulation 31(10)(c)] | 47 |  | Places of business |
| 4 Purpose | nbfc-rules-2003 | FORM-II [see rule 5(1)] | 26 |  | Conditions for grant of licence |
| 4 Purpose | sales-tax-act-1990 | Eighth Schedule | 205 |  | (text) ce {fn:29-155}[or in case such supplies {fn:29-156}[or imports] are also specified  |
| 4 Purpose | sales-tax-act-1990 | Eleventh Schedule | 220 |  | (text) ods where those are supplied on Cash on Delivery (CoD) basis at the rates provided  |
| 4 Purpose | sales-tax-act-1990 | Fifth Schedule | 149 |  | (text) >[(a) goods exported, or the goods specified in the Fifth Schedule;] |
| 4 Purpose | sales-tax-act-1990 | Ninth Schedule | 215 |  | (text) sub section (1) and (3), sales tax on the import and supply of the goods specified  |
| 4 Purpose | sales-tax-act-1990 | Sixth Schedule | 153 |  | (text) cgreen industry\u201d in relation to the entry at serial number 150 of the Table-1  |
| 4 Purpose | sales-tax-act-1990 | Tenth Schedule | 218 |  | (text) {fn:28-150}[(1B) On the goods specified in the Tenth Schedule, in lieu of levying a |
| 4 Purpose | sales-tax-act-1990 | Third Schedule | 143 |  | (text) (27) \u201cretail price\u201d, with reference to the Third Schedule, means the pric |
| 4 Purpose | sales-tax-act-1990 | Twelfth Schedule | 225 |  | (text)  or the rules made thereunder, in respect of the goods or class of goods specified  |
| 4 Purpose | secp-aml-cft-cpf-regulations-2020 | Annex 1 | 19 |  |  |
| 4 Purpose | shariah-advisors-regulations-2017 | Form E | 24 |  | Change of partner, director, chief executive |
| 4 Purpose | trade-marks-ordinance-2001 | Fourth Schedule | 87 |  | (text) cedure for putting entries under sub-para (2) of para 2, and sub-para(2) of para 9  |
| 4 Purpose | trade-marks-rules-2004 | Second Schedule | 47 | IPO Pakistan forms page | (text) (9) An application under clause (6) of the Second Schedule to the Ordinance to regi |
| 4 Purpose | voluntary-pension-system-rules-2005 | FORM II | 26 |  | Registration as Pension Fund Manager |
| 4 Purpose | voluntary-pension-system-rules-2005 | FORM III | 28 |  | Authorization of pension fund |
| 6 Person | banks-nationalization-act-1974 | The Schedule | 20 |  |  |
| 6 Person | companies-regulations-2024 | Appendix-II [Regulation 119(3)] | 208 |  |  |
| 6 Person | ipo-pakistan-act-2012 | Schedule | 16 |  |  |
| 6 Person | listed-companies-buy-back-regulations-2019 | [SCHEDULE I]26 | 12 |  |  |
| 6 Person | national-accountability-ordinance-1999 | Schedule | 2 |  |  |
| 6 Person | secp-appellate-bench-procedure-rules-2003 | Schedule | 11 |  |  |
| 6 Person | stock-exchanges-demutualization-regulations-2012 | FORM II | 69 |  |  |
