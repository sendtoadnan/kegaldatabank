#!/usr/bin/env python3
"""Find forms, schedules and annexures printed in an instrument's official PDF that are missing from its text on the site.

usage: python3 tools/forms_audit.py [id ...] [--ocr]     (no id: every instrument with a PDF)  -> docs/FORMS_AUDIT.md
For each PDF (text layer, or the recognition run cached by pdf_to_sections.py; --ocr reads image-only PDFs of 60 pages or fewer with Apple Vision),
the headings "FORM X", "FIRST SCHEDULE", "ANNEXURE X", "APPENDIX X" that stand on their own line are collected, normalised
(Roman and Arabic numerals, I/l/1 confusion) and looked for in the instrument's own text and schedule titles. Headings the site does not carry are listed with their PDF page.
"""
import glob, json, re, subprocess, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path.home() / "Library/Caches/kegaldatabank-ocr"
USE_OCR = "--ocr" in sys.argv
want = [a for a in sys.argv[1:] if not a.startswith("--")]
ROMAN = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8, "IX": 9, "X": 10, "XI": 11, "XII": 12}
HEAD = re.compile(r"^\s*(?:\[\s*)?(THE\s+)?(?:(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)\s+SCHEDULE|(FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE)[\s\-–:.]*(?:NO\.?\s*)?([A-Z]{1,3}\s?[-–]\s?[0-9IVXl]{1,4}|[0-9]{1,3}[A-Z]?|[IVXl]{1,5}|[A-Z]))(?![A-Za-z0-9])(.*)$", re.I)

def norm(kind, ident):
    k = {"ANNEX": "ANNEXURE"}.get(kind.upper(), kind.upper())
    i = re.sub(r"[\s\-–:.]", "", ident.upper()).replace("L", "I") if ident else ""
    m = re.fullmatch(r"([A-Z]*)(I{1,3}|IV|V|VI{1,3}|IX|X|XI|XII)", i)
    if m and m.group(2) in ROMAN and (m.group(1) or len(i) > 1): i = (m.group(1) + str(ROMAN[m.group(2)]))
    elif i in ROMAN: i = str(ROMAN[i])
    return f"{k} {i}".strip()

def pdf_lines(pdf, iid):
    d = fitz.open(pdf); n = len(d)
    txt = [p.get_text() for p in d]
    if sum(len(t) for t in txt) >= 150 * n:
        return [(k + 1, l) for k, t in enumerate(txt) for l in t.split("\n")]
    oc = CACHE / "pdftext" / f"{iid}.txt"
    if not oc.exists() and USE_OCR and n <= 60:
        binp = CACHE / "ocrpdf"
        oc.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run([str(binp), str(pdf), str(oc)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if oc.exists():
        out = []; pg = 1
        for l in oc.read_text().split("\n"):
            m = re.match(r"<<<page (\d+)>>>", l)
            if m: pg = int(m.group(1))
            else: out.append((pg, l))
        return out
    return None

rows = []; skipped = []
for f in sorted(glob.glob(str(ROOT / "data/acts/*.json"))):
    if " 2" in f: continue
    a = json.load(open(f)); iid = a["id"]
    if want and iid not in want: continue
    if not a.get("sourcePdf"): continue
    pdf = ROOT / "sources/pdf" / a["sourcePdf"]
    if not pdf.exists() or pdf.stat().st_size > 60e6: continue
    try: lines = pdf_lines(pdf, iid)
    except Exception: continue
    if lines is None: skipped.append(iid); continue
    ours = " ".join([a.get("preamble", "")] + [s["title"] + " " + " ".join(s["text"]) for p in a["parts"] for s in p["sections"]] + [s["title"] + " " + " ".join(s.get("text", [])) for s in a.get("schedules", [])])
    # headings the site carries: schedule titles and paragraphs that begin with FORM / ANNEXURE / SCHEDULE ... (a mere mention in a provision does not count)
    ours_n = set()
    heads = [s0["title"] for s0 in a.get("schedules", [])] + [t for p0 in a["parts"] for s1 in p0["sections"] for t in [s1["title"]] + s1["text"]] + [t for s0 in a.get("schedules", []) for t in s0.get("text", [])]
    for t in heads:
        t = t.lstrip("> ").strip()
        if len(t) > 160: continue
        m = HEAD.match(t)
        if m: ours_n.add("SCHEDULE " + m.group(2).upper() if m.group(2) else norm(m.group(3), m.group(4) or ""))
    found = {}
    for li, (pg, l) in enumerate(lines):
        t = l.strip()
        if len(t) > 110 or not t: continue
        m = HEAD.match(t)
        if not m: continue
        key = "SCHEDULE " + m.group(2).upper() if m.group(2) else norm(m.group(3), m.group(4) or "")
        rest = m.group(5) or ""
        if m.group(4) and m.group(4).upper() in ("A", "S", "I") and re.match(r"\s+[a-z]", rest): continue   # "Form A shall be ..." is a sentence, not a heading
        # a heading stands alone or is followed by a title in capitals/brackets; running text that merely mentions a form is skipped
        if re.search(r"[a-z]{4,}\s+[a-z]{3,}\s+[a-z]{3,}", rest) and not rest.strip().startswith(("[", "(")): continue
        found.setdefault(key, (pg, " ".join(x[1].strip() for x in lines[li + 1:li + 3])[:80], t[:60]))
    ours_words = set(re.findall(r"[^\W_]{3,}", ours.lower()))
    def content_present(ctx):
        w = re.findall(r"[^\W_]{3,}", ctx.lower())[:14]
        return len(w) >= 4 and sum(1 for x in w if x in ours_words) / len(w) >= 0.8     # the heading is named differently on the site but its text is there
    miss = {k: (v[0], v[2], v[1]) for k, v in found.items() if k not in ours_n and k.split()[-1] not in ("", "A") and not content_present(v[1])}
    if miss: rows.append((iid, a["title"], miss))
out = ["# Forms and schedules in the official PDF but not on the site", "", "Made by `tools/forms_audit.py`. A heading is listed when the PDF prints it on its own line and the instrument's text on the site never mentions it. Check each against the PDF page.", ""]
for iid, title, miss in rows:
    out.append(f"- **{title}** (`{iid}`)"); out += [f"  - p.{v[0]}: {v[1]} — {v[2]}" for k, v in sorted(miss.items(), key=lambda x: x[1][0])]
if skipped: out += ["", "Not checked (image-only PDFs without a recognition run; use --ocr): " + ", ".join(skipped)]
(ROOT / "docs/FORMS_AUDIT.md").write_text("\n".join(out) + "\n")
for iid, title, miss in rows:
    print("##", iid)
    for k, v in list(sorted(miss.items(), key=lambda x: x[1][0]))[:8]: print(f"   p{v[0]:<4} {v[1]} || {v[2]}")
print(len(rows), "instruments with headings missing;", len(skipped), "not checked")
