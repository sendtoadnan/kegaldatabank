#!/usr/bin/env python3
"""Add forms, annexures and schedules that the official PDF prints but the site's text lacks (found by tools/forms_audit.py).

usage: python3 tools/forms_fill.py <id> [--apply]
Each heading the audit reports with a strong sign of being a real heading (a "[See rule ...]" line or a title in capitals under it) starts a block;
the block runs to the next such heading (or at most 160 lines). Its words are taken from the official PDF (text layer, or the cached recognition run) and
added to the instrument's `schedules` as readable text with the PDF page, so the form can be read on the site and opened at its page in the PDF.
Tables and ruled forms lose their layout (the PDF stays the authority); a caution says so.
"""
import json, re, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path.home() / "Library/Caches/kegaldatabank-ocr"
iid = next(a for a in sys.argv[1:] if not a.startswith("--") and not a.isdigit())
APPLY = "--apply" in sys.argv
CAP = 700            # lines of a block read from the PDF; a longer block ends with a note that points to the PDF page where it goes on
path = ROOT / "data/acts" / f"{iid}.json"
a = json.loads(path.read_text())
pdf = ROOT / "sources/pdf" / a["sourcePdf"]

ROMAN = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8, "IX": 9, "X": 10, "XI": 11, "XII": 12}
HEAD = re.compile(r"^\s*(?:\[\s*)?(THE\s+)?(?:(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)\s+SCHEDULE|(FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE)[\s\-–:.]*(?:NO\.?\s*)?([A-Z]{1,3}\s?[-–]\s?[0-9IVXl]{1,4}|[0-9]{1,3}[A-Z]?|[IVXl]{1,5}|[A-Z]))(?![A-Za-z0-9])(.*)$", re.I)
def norm(kind, ident):
    k = {"ANNEX": "ANNEXURE"}.get(kind.upper(), kind.upper()); i = re.sub(r"[\s\-–:.]", "", ident.upper()).replace("L", "I")
    m = re.fullmatch(r"([A-Z]*)(I{1,3}|IV|V|VI{1,3}|IX|X|XI|XII)", i)
    if m and m.group(2) in ROMAN and (m.group(1) or len(i) > 1): i = m.group(1) + str(ROMAN[m.group(2)])
    elif i in ROMAN: i = str(ROMAN[i])
    return f"{k} {i}".strip()

oc_used = False
d = fitz.open(pdf); txt = [p.get_text() for p in d]
if sum(len(t) for t in txt) >= 150 * len(d): lines = [(k + 1, l.strip()) for k, t in enumerate(txt) for l in t.split("\n") if l.strip()]
else:
    oc_used = True
    oc = CACHE / "pdftext" / f"{iid}.txt"
    if not oc.exists(): sys.exit("no text layer and no recognition run for " + iid + " (run tools/forms_audit.py --ocr first)")
    lines = []; pg = 1
    for l in oc.read_text().split("\n"):
        m = re.match(r"<<<page (\d+)>>>", l)
        if m: pg = int(m.group(1))
        elif l.strip(): lines.append((pg, l.strip()))

heads_have = set()
for t in [s["title"] for s in a.get("schedules", [])] + [t for p in a["parts"] for s in p["sections"] for t in [s["title"]] + s["text"]] + [t for s in a.get("schedules", []) for t in s.get("text", [])]:
    m = HEAD.match(t.lstrip("> ").strip()) if len(t) < 160 else None
    if m: heads_have.add("SCHEDULE " + m.group(2).upper() if m.group(2) else norm(m.group(3), m.group(4) or ""))

cands = []   # (line index, key, heading text)
for li, (pg, t) in enumerate(lines):
    if len(t) > 100: continue
    m = HEAD.match(t)
    if not m: continue
    key = "SCHEDULE " + m.group(2).upper() if m.group(2) else norm(m.group(3), m.group(4) or "")
    rest = (m.group(5) or "").strip(); nxt = lines[li + 1][1] if li + 1 < len(lines) else ""
    strong = rest.startswith(("[", "(")) or re.match(r"^[\[(]\s*(see|ref)", nxt, re.I) or (rest and rest.upper() == rest and len(rest) > 5) or (not rest and (nxt.upper() == nxt and len(nxt) > 8 or re.match(r"^[\[(]", nxt)))
    sentence = re.search(r"[a-z]{4,}\s+[a-z]{3,}\s+[a-z]{3,}", rest) and not rest.startswith(("[", "("))
    if strong and not sentence: cands.append((li, key, t))
# a heading counted once (first print), only those the site lacks
seen = set(); todo = []
for li, key, t in cands:
    if key in heads_have or key in seen: continue
    seen.add(key); todo.append((li, key, t))
bounds = sorted(set([c[0] for c in cands] + [len(lines)]))
new = []
for li, key, t in todo:
    full = next((b for b in bounds if b > li), len(lines)); end = min(full, li + CAP); cut = full > end
    pg = lines[li][0]; body = [x[1] for x in lines[li + 1:end]]
    paras = []
    for b in body:
        if re.fullmatch(r"\d{1,3}", b) or re.search(r"THE GAZETTE OF PAKISTAN|Price: Rs", b): continue
        if paras and not re.match(r"^(\(?[0-9]{1,2}[.)]|\([a-z]{1,3}\)|\([ivx]+\)|[A-Z][A-Z ]{6,}$)", b) and not paras[-1].endswith((":", ".", ";", "]")): paras[-1] += " " + b
        else: paras.append(b)
    title = re.sub(r"\s+", " ", t + (" " + lines[li + 1][1] if li + 1 < len(lines) and lines[li + 1][1][:1] in "[(" else "")).strip()
    if cut: paras.append(f"[This form continues in the official PDF from page {lines[end][0]}: the text shown here stops after {CAP} lines.]")
    new.append({"title": title, "page": pg, "text": paras or ["(See the PDF.)"]})
print(f"{iid}: {len(cands)} headings in the PDF, {len(todo)} missing from the site:")
for n in new: print(f"   p{n['page']:<4} {n['title'][:70]}  [{len(n['text'])} paras]")
if APPLY and new:
    a.setdefault("schedules", []).extend(new)
    c = (a.get("caution") or "").strip()
    note = "Forms and schedules added on 29 Nov 2026 from the official PDF's text; their layout (tables, boxes) is simplified: use the PDF for the exact form."
    if oc_used: note += " The PDF is a scan, so this recognised text may contain reading slips: check each form against the PDF page shown."
    if note not in c: a["caution"] = (c + " " + note).strip()
    path.write_text(json.dumps(a, ensure_ascii=False, indent=1) + "\n"); print("written")
