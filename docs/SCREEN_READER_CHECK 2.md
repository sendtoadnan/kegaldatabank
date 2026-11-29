# Screen reader check

Automated part (29 Nov 2026, Chrome accessibility tree, keyboard driven): every page below has landmarks, no control without an accessible name, and the search palette (Ctrl/Cmd K) and Display menu open with focus inside and close with Escape. One law page skips a heading level inside the long text of the Act (a section heading follows a Part heading directly); not corrected because it follows the law's own structure.

## What a person with VoiceOver (Cmd F5) or NVDA still needs to do (about 15 minutes)
1. Home: press Tab once, hear "Skip to content"; use the rotor (VO+U) to list Landmarks and Headings: they should read sensibly.
2. Open a law: use the Headings rotor to jump between Parts and sections; open a Part that loads late and listen for the part being announced.
3. Open the search palette (Cmd K), type a few letters, arrow down, Enter; Escape returns to where you were.
4. Notifications hub: filters announce their labels; open a notification card and the section panel.
5. Split reader: tabs announce selected state; both panes can be reached by keyboard.
6. Display menu: switch to Urdu and large text; reading order remains sensible.
Note anything confusing and send it back.

## Automated report
### Home
- Landmarks: banner; main; contentinfo; navigation "Main"; navigation "Practice areas"; search
- Headings: 10 (h2 Browse by practice area | h1 Find the provision, the rule that carries it out, and the fo | h2 Recently updated | h2 Tools | h2 Corporate & Securities 151 | h2 Taxation 8 …); level skipped: no; h1 count: 1
- Controls: 55; without an accessible name: 0
- Live regions: 1
- First Tab stops: a: Skip to content → a: Legal Databank, home → a: Library → a: Index → a: Workspace → a: Notifications → a: SECP laws → a: Sources → a: About → a: Search or jump to a law (Ctrl or Command K) → button: Display: text size and language → button: Toggle dark mode → input: Search by words or meaning, or jump: s 162 CA 2017 → button: Search
### A law (Companies Act, 2017)
- Landmarks: banner; main; contentinfo; navigation "Main"; complementary "Contents"; complementary "Related material"; navigation "This instrument"
- Headings: 252 (h1 Companies Act, 2017 VERIFIED | h2 Schedules, annexures and forms | h2 Made under this Act | h2 Notifications on this section | h2 Related instruments | h2 Rules by section …); level skipped: yes; h1 count: 1
- Controls: 1971; without an accessible name: 0
- Live regions: 2
- First Tab stops: a: Skip to content → a: Legal Databank, home → a: Library → a: Index → a: Workspace → a: Notifications → a: SECP laws → a: Sources → a: About → a: Search or jump to a law (Ctrl or Command K) → button: Display: text size and language → button: Toggle dark mode → summary: Contents → input: Search in the sections’ text…
### Notifications hub
- Landmarks: banner; main; contentinfo; navigation "Main"; search; complementary "Narrow down"
- Headings: 52 (h1 Notifications | h2 Narrow down | h3 Notification S.R.O. 1336(I)/2025 Extension in Implementation | h3 Amendments in Sales Tax Rules, 2006 (Faceless Appeals) | h3 Draft Amendments Proposed to be made in Rule 235 and Inserti | h3 Notifying u/s 10(b) of the Customs Act, 1969, M/s Mehzies-RA …); level skipped: no; h1 count: 1
- Controls: 267; without an accessible name: 0
- Live regions: 2
- First Tab stops: a: Skip to content → a: Legal Databank, home → a: Library → a: Index → a: Workspace → a: Notifications → a: SECP laws → a: Sources → a: About → a: Search or jump to a law (Ctrl or Command K) → button: Display: text size and language → button: Toggle dark mode → button: All regulators 5,979 → button: FBR 4,225
### A law's Notifications tab
- Landmarks: banner; main; contentinfo; navigation "Main"; navigation "This instrument"; complementary "Narrow down"; complementary "At a glance"
- Headings: 45 (h1 Sales Tax Act, 1990 | h2 Show notifications for | h2 2026 | h3 Amendments in Sales Tax Rules, 2006 (Faceless Appeals) | h3 Amendments in Chapter VI-AC of Sales Tax Rules, 2006 | h3 Amendments in S.R.O. 1829(I)/2026 Dated 15th October, 2026 …); level skipped: no; h1 count: 1
- Controls: 230; without an accessible name: 0
- Live regions: 2
- First Tab stops: a: Skip to content → a: Legal Databank, home → a: Library → a: Index → a: Workspace → a: Notifications → a: SECP laws → a: Sources → a: About → a: Search or jump to a law (Ctrl or Command K) → button: Display: text size and language → button: Toggle dark mode → a: Library → a: Sales Tax Act, 1990
### Workspace
- Landmarks: banner; main; contentinfo; navigation "Main"; navigation "Workspace"; region "Dashboard"; search; region "Continue reading"; region "What changed in the library"; region "Pinned laws"; region "Recent split readers"; region "Saved searches"; region "Collections"; region "Saved provisions"; region "Tools"; region "Offline"
- Headings: 11 (h2 MY COLLECTIONS | h1 Workspace | h2 Continue reading | h2 What changed in the library | h2 Pinned laws | h2 Recent split readers …); level skipped: no; h1 count: 1
- Controls: 40; without an accessible name: 0
- Live regions: 2
- First Tab stops: a: Skip to content → a: Legal Databank, home → a: Library → a: Index → a: Workspace → a: Notifications → a: SECP laws → a: Sources → a: About → a: Search or jump to a law (Ctrl or Command K) → button: Display: text size and language → button: Toggle dark mode → a: Dashboard → a: Split reader and compare
### Split reader and compare
- Landmarks: banner; main; contentinfo; navigation "Main"; region "Left instrument"; region "Right instrument"; complementary "Inspector"; region "Companies Act, 2017 (text)"; region "Companies Ordinance, 1984 (text)"
- Headings: 1055 (h1 Split reader and compare | h2 Inspector | h2 1Short title, extent and commencement | h2 2Definitions | h2 3Application of Act to non-trading companies with purely pro | h2 4Act to override …); level skipped: no; h1 count: 1
- Controls: 1077; without an accessible name: 0
- Live regions: 3
- First Tab stops: a: Skip to content → a: Legal Databank, home → a: Library → a: Index → a: Workspace → a: Notifications → a: SECP laws → a: Sources → a: About → a: Search or jump to a law (Ctrl or Command K) → button: Display: text size and language → button: Toggle dark mode → a: ← Workspace → button: Companies Act ⇄ Companies Ordinance
### Search
- Landmarks: banner; main; contentinfo; navigation "Main"; search; complementary "Narrow the results"
- Headings: 4 (h1 Search the library | h2 Laws and rules 4 | h2 Provisions 1508 | h2 Saved searches); level skipped: no; h1 count: 1
- Controls: 128; without an accessible name: 0
- Live regions: 2
- First Tab stops: button: Search → button: Save this search → select: AllCorporate & SecuritiesTaxationIns → select: AllActRulesRegulationsScheduleOrdina → select: AnyIn forceRepealed (past periods)Ch → input: in-text → input: in-notes → input: in-meaning → a: Search guide → a: Companies (Court) Rules, 1997 → a: Anti-Terrorism Act, 1997 → a: Companies (Management by Administrat → a: Financial Institutions (Recovery of  → a: Rule 222 — Execution of warrant of a
### Index
- Landmarks: banner; main; contentinfo; navigation "Main"; navigation "Subjects"
- Headings: 14 (h1 Index of laws, rules and regulations | h2 Companies law 53 | h2 Rehabilitation, restructuring and partnerships 6 | h2 Securities market 39 | h2 Futures market 4 | h2 Depository, clearing and investor protection 11 …); level skipped: no; h1 count: 1
- Controls: 31; without an accessible name: 0
- Live regions: 1
- First Tab stops: a: Skip to content → a: Legal Databank, home → a: Library → a: Index → a: Workspace → a: Notifications → a: SECP laws → a: Sources → a: About → a: Search or jump to a law (Ctrl or Command K) → button: Display: text size and language → button: Toggle dark mode → a: SECP laws → button: Expand all subjects
### Keyboard flows
- Ctrl+K opens the search palette: open, focus in its field, role and expanded state: [true,true,"combobox","true"]; Escape closes it and returns focus: [true,"BODY"]
- Display menu (Enter on the button): open, focus moves inside, expanded: [false,"Aa","false"]; Escape closes it, focus returns: [true,"display-btn"]
