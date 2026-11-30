#!/usr/bin/env python3
"""Split a run of forms in an official PDF into one schedule block per form, named as printed.

usage: python3 tools/forms_by_page.py <id> --from N --to M [--replace "Forms"] [--first "Form A — name=99"] [--apply]

For PDFs whose form label ("FORM-9") is a separate text box that PyMuPDF reads last on the page (the Companies
Regulations, 2024 among them): a form starts on each page that carries such a label. Its name is the run of lines
in capitals at the top of that page, up to the bracketed reference "[Pursuant to …]", which becomes the block's
first line; the rest of that page and the following pages, up to the next form, are its text. The block title is
"Form 9 — <printed name>". --first gives a form whose label is not in the text layer (e.g. "Form A=99": Form A starts
on page 99). --replace removes an existing pointer schedule (e.g. a bare "Forms") and puts the blocks in its place.
"""
import json, re, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
args = sys.argv[1:]
iid = args[0]
def opt(n, d=None): return args[args.index(n) + 1] if n in args else d
first, last = int(opt("--from")), int(opt("--to")); APPLY = "--apply" in args
path = ROOT / "data/acts" / f"{iid}.json"; a = json.loads(path.read_text())
doc = fitz.open(ROOT / "sources/pdf" / a["sourcePdf"])
LABEL = re.compile(r"^FORM[\s\-–]*([0-9]{1,3}[A-Z]?|[A-Z])$", re.I)
NOISE = re.compile(r"^(Page \d+ of \d+|\d{1,3})$")
pages = {}
for p in range(first, min(last, len(doc)) + 1):
    pages[p] = [l.strip() for l in doc[p - 1].get_text().split("\n") if l.strip() and not NOISE.match(l.strip())]
starts = []
if opt("--first"):
    nm, pg = opt("--first").rsplit("=", 1); starts.append((int(pg), nm.strip()))
for p, ls in pages.items():
    lab = [l for l in ls if LABEL.match(l)]
    if lab and not any(x[0] == p for x in starts): starts.append((p, "Form " + LABEL.match(lab[-1]).group(1).upper()))
starts.sort()

def paras(ls):
    out = []
    for b in ls:
        if out and not re.match(r"^(\(?[0-9]{1,2}(\.[0-9]+)*[.)]?\s|\([a-z]{1,3}\)|\([ivx]+\)|[A-Z][A-Z ]{6,}$|PART)", b) and not out[-1].endswith((":", ".", ";", "]")): out[-1] += " " + b
        else: out.append(b)
    return out

blocks = []
for n, (p, label) in enumerate(starts):
    end = starts[n + 1][0] if n + 1 < len(starts) else last + 1
    ls = [l for l in pages[p] if not LABEL.match(l)]
    # the name is everything above the bracketed reference "[Pursuant to …]"; without one, the capitals lines at the top
    br = next((k for k, l in enumerate(ls[:40]) if l.startswith("[") and re.search(r"pursuant|section|regulation|rule|see", l, re.I)), None)
    name, j = [], 0
    if br is not None and br <= 25:
        name, j = [l for l in ls[:br] if not re.match(r"^PART\b", l, re.I)], br
    else:
        while j < len(ls) and j < 40 and not ls[j].startswith("[") and ls[j] == ls[j].upper() and not re.match(r"^PART\b", ls[j]):
            name.append(ls[j]); j += 1
    ref = []
    if j < len(ls) and ls[j].startswith("["):
        while j < len(ls):
            ref.append(ls[j]); j += 1
            if "]" in ref[-1]: break
    nm = re.sub(r"\s+", " ", " ".join(name)).strip(" -–:")
    nm = re.sub(r"^\d+\s*", "", nm)            # a footnote marker glued to the first word
    nm = re.sub(r"\b\d{2,3}(?=[a-z])", "", nm); nm = re.sub(r"\s*\d{1,3}\[…\]\s*", " ", nm); nm = re.sub(r"\s+\d{1,3}\[([^\]]*)\]", r" \1", nm)   # footnote markers inside the name ("to 157every")
    head, paren = (nm.split("(", 1) + [""])[:2]
    if head.strip() and head == head.upper(): nm = head.strip()[0] + head.strip()[1:].lower() + (" (" + paren if paren else "")
    for w in ["Companies Act", "Pakistan", "Commission", "CUIN", "CNIC", "NICOP", "NTN", "SECP"]:
        nm = re.sub(r"\b" + re.escape(w) + r"\b", w, nm, flags=re.I)
    body = ls[j:] + [l for q in range(p + 1, end) for l in pages.get(q, []) if not LABEL.match(l)]
    text = ([re.sub(r"\s+", " ", " ".join(ref))] if ref else []) + paras(body)[:700]
    if " — " in label: label, nm = label.split(" — ", 1)    # --first "Form A — name=99": the name given (read from the page by a person)
    blocks.append({"title": label + (" — " + nm if nm else ""), "page": p, "text": text or ["(See the PDF.)"]})

print(f"{iid}: {len(blocks)} forms from pages {first}-{last}")
for b in blocks: print(f"   p{b['page']:<4} {b['title'][:150]}  [{len(b['text'])} paras]")
if APPLY and blocks:
    sch = a.setdefault("schedules", []); rep = opt("--replace")
    at = next((k for k, x in enumerate(sch) if x.get("title") == rep), 0) if rep else len(sch)
    have = {b["title"] for b in blocks}
    sch[:] = [x for x in sch[:at] if x["title"] not in have] + blocks + [x for x in sch[at:] if x.get("title") != rep and x["title"] not in have]
    note = "Forms added on 30 Nov 2026 from the official PDF's text, one per form under its printed name; their layout (tables, boxes) is simplified: use the PDF for the exact form."
    c = (a.get("caution") or "").strip()
    if "one per form under its printed name" not in c: a["caution"] = (c + " " + note).strip()
    path.write_text(json.dumps(a, ensure_ascii=False, indent=1) + "\n"); print("written")
