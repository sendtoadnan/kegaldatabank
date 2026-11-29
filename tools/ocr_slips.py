#!/usr/bin/env python3
"""Find and correct reading slips in an instrument's text (words typed wrongly by text recognition of a printed edition) using the official file.

usage: python3 tools/ocr_slips.py <id> <official file ...> [--apply]
A word of the instrument (4 letters or more) that appears nowhere in the official files, but is one or two letters away from a word that does
(and from only one such word), is a slip: "tunds" for "funds", "reasonabie" for "reasonable". With --apply the slip is replaced by the
official spelling in the paragraph text. Words with no close official word (names, later amendments) are only listed.
Official files: .pdf (text layer), .txt (Apple Vision output of a scan), .docx.
"""
import difflib, json, re, sys, zipfile
from pathlib import Path
import fitz
ROOT = Path(__file__).resolve().parent.parent
args = [a for a in sys.argv[1:] if not a.startswith("--")]
APPLY = "--apply" in sys.argv
iid, files = args[0], args[1:]
W = lambda s: re.findall(r"[^\W\d_]{4,}", s.lower())

official = set()
for f in files:
    if f.endswith(".docx"):
        x = zipfile.ZipFile(f).read("word/document.xml").decode("utf8", "ignore")
        text = " ".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", x)) + " " + " ".join("".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", p)) for p in x.split("</w:p>"))
    elif f.endswith(".txt"): text = Path(f).read_text()
    else: text = " ".join(p.get_text() for p in fitz.open(f))
    official.update(W(text))
by_first = {}
for w in official: by_first.setdefault(w[0], []).append(w)

# a word that is common elsewhere in the library is a real word, not a slip
import collections, glob
VOCAB = collections.Counter()
for _f in glob.glob(str(ROOT / "data/acts/*.json")):
    if _f.endswith(f"/{iid}.json"): continue
    VOCAB.update(re.findall(r"[^\W\d_]{4,}", open(_f).read().lower()))

path = ROOT / "data/acts" / f"{iid}.json"
raw = path.read_text(); act = json.loads(raw)
lists = []
for part in act["parts"]:
    for s in part["sections"]: lists.append(s["text"])
for sc in act.get("schedules", []):
    if sc.get("text"): lists.append(sc["text"])
fixes = {}; unknown = {}
for lst in lists:
    for p in lst:
        if p.startswith("|"): pass
        for m in re.finditer(r"[^\W\d_]{4,}", p):
            w = m.group(0).lower()
            if w in official or w in fixes or w in unknown or VOCAB[w] >= 3: continue
            cands = [c for c in difflib.get_close_matches(w, by_first.get(w[0], []) + [x for x in official if abs(len(x) - len(w)) <= 1 and x[0] != w[0] and x[1:] == w[1:]], n=3, cutoff=0.84) if abs(len(c) - len(w)) <= 1]
            if len(cands) >= 1 and (len(cands) == 1 or difflib.SequenceMatcher(None, w, cands[0]).ratio() - difflib.SequenceMatcher(None, w, cands[1]).ratio() > 0.05):
                if VOCAB[cands[0]] >= 20: fixes[w] = cands[0]
                else: unknown[w] = cands
            else: unknown[w] = cands
print(f"{iid}: slips with one close official word: {len(fixes)}; words with no official match: {len(unknown)}")
for w, c in sorted(fixes.items()): print(f"   {w} -> {c}")
if unknown: print("   not corrected:", ", ".join(sorted(unknown)[:30]))
if APPLY and fixes:
    def fix(m):
        w = m.group(0); c = fixes.get(w.lower())
        if not c: return w
        return c.capitalize() if w[0].isupper() and not w.isupper() else c.upper() if w.isupper() else c
    for lst in lists:
        for i, p in enumerate(lst):
            lst[i] = re.sub(r"[^\W\d_]{4,}", fix, p)
    path.write_text(json.dumps(act, ensure_ascii=False, indent=1 if raw.startswith('{\n "') else 2) + ("\n" if raw.endswith("\n") else ""))
    print("applied")
