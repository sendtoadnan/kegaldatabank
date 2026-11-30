#!/usr/bin/env python3
"""Find the PDF page of each label-only form, annexure, schedule or appendix by looking for its own label in the PDF.

usage: python3 tools/forms_find_page.py [<id> ...] [--apply]

Step 1 of docs/FORMS_NAMING_STRATEGY.md. For each schedule that shows only its label and either has no `page` or
shares its page with another schedule of the same instrument, every page of the official PDF is searched for a line
that is the label itself ("FORM O-2", "THIRD SCHEDULE", "Annex-C1"), in the text layer and, for pages without one,
in the page read by Apple Vision (cache shared with tools/forms_name_audit.py). A page is set only when exactly one
page carries the label, or when the label sits at the top of one page; otherwise the item is reported, not changed.
Labels that differ only by a recognition slip of the same form (Trade Marks "FORM 0-2" and "FORM O-2") are reported
as duplicates for a person to merge.
"""
import json, re, subprocess, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
from forms_name_audit import ocr, label_key, norm          # noqa: E402

APPLY = "--apply" in sys.argv
ids = [a for a in sys.argv[1:] if not a.startswith("--")]
LABEL = re.compile(r"^\s*\[?\s*(?:THE\s+)?(?:(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)\s+SCHEDULE|(?:FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE)[\s\-–:.]*(?:NO\.?\s*)?[A-Za-z0-9\-–.]*)", re.I)

def bare(title):
    return re.sub(r"[\[(][^\])]*[\])]?", "", LABEL.sub("", title or "")).strip(" -–—:.")

def page_lines(doc, pdf, p):
    t = doc[p - 1].get_text()
    if len(t.strip()) < 40: t = ocr(pdf, p)
    return [l for l in t.split("\n") if l.strip()]

if __name__ == "__main__":
    changed, report = 0, []
    for path in sorted((ROOT / "data/acts").glob("*.json")):
        if ids and path.stem not in ids: continue
        src = path.read_text(); a = json.loads(src); sch = a.get("schedules") or []
        pdf = ROOT / "sources/pdf" / a.get("sourcePdf", "-")
        if not (a.get("sourcePdf") and pdf.exists()): continue
        count = {}
        for x in sch: count[x.get("page")] = count.get(x.get("page"), 0) + 1
        todo = [x for x in sch if not x.get("name") and len(bare(x.get("title"))) < 6 and not x.get("pdf") and (not x.get("page") or count[x.get("page")] > 1)]
        if not todo: continue
        doc = fitz.open(pdf); lines = {}
        for x in todo:
            key = label_key(x["title"])
            if not key or len(key) < 5: report.append((path.stem, x["title"], x.get("page"), "no usable label")); continue
            hits = []
            for p in range(1, len(doc) + 1):
                if p not in lines: lines[p] = page_lines(doc, pdf, p)
                for k, l in enumerate(lines[p]):
                    n = norm(l)
                    if n == key or (n.startswith(key) and not n[len(key):len(key) + 1].isdigit() and len(n) <= len(key) + 30 and not re.match(r"^[a-z]", n[len(key):])):
                        hits.append((p, k)); break
            pages = sorted({p for p, _ in hits})
            top = [p for p, k in hits if k <= 6]
            new = pages[0] if len(pages) == 1 else (top[0] if len(top) == 1 else None)
            if new and new != x.get("page"):
                report.append((path.stem, x["title"], x.get("page"), f"-> page {new}" + (" (set)" if APPLY else "")))
                if APPLY: x["page"] = new; changed += 1
            else:
                report.append((path.stem, x["title"], x.get("page"), f"label found on pages {pages[:8]}" if pages else "label not found"))
        if APPLY and changed:
            m = re.search(r'\n( *)"', src); ind = len(m.group(1)) if m else None
            path.write_text(json.dumps(a, ensure_ascii=not re.search(r"[^\x00-\x7f]", src), indent=ind) + ("\n" if src.endswith("\n") else ""))
    for r in report: print(f"{r[0][:32]:<32} {r[1][:30]:<30} p{str(r[2]):<5} {r[3]}")
    print("pages changed:", changed)
