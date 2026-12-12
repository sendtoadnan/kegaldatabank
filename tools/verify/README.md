# Checking a library text against an official file (run from the repository root)

Made on 12 Dec 2026 for the stamp-law and trust-law batch. Each script takes an instrument id and one or more official PDFs
(text layer). Nothing here changes law text except `applymap.py` (explicit replacements you list in a JSON file) and
`repair.py --apply` (glued words only).

- `vocab.py <id> <pdf>...`: words found only in our text (recognition slips) and only in the official text (missing words).
- `unk.py <id> [pdf]...`: words in neither a dictionary nor the official files (slips, running heads, notes that leaked in).
- `ngram.py <id> <pdf>...`: lines whose 6-word runs are not in the official files (provincial differences, leaked notes).
- `seqdiff.py <id> <first word> <pdf>...`: word-by-word difference of our sections against the official text.
- `punjab_body.py`: the Punjab Stamp Act's body (footnotes cut) against our record.
- `punjab_parse.py <pdf> <act json> <first body page>`: re-reads a Punjab Laws Online PDF into chapters and sections.
- `repair.py <id> <pdf>... [--apply]`: proposes (and with --apply makes) fixes for glued words using the official vocabulary.
- `applymap.py <id> <map.json>`: applies a list of [old, new] replacements to an instrument.

Always compare the section list with the instrument's own contents list too: embedded sections (9A, 27C, 32A, 40A, 40B ...)
were the commonest loss. Sindh Stamp Act post-edits live in the record, so re-running `tools/scan_to_instrument.py` on it
undoes them.
