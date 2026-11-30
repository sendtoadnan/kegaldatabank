#!/usr/bin/env python3
"""Read a State Bank of Pakistan Prudential Regulations PDF into its regulations (task 110: replaces the page-by-page reading).

usage: python3 tools/sbp_regs_to_sections.py <id> [<id> ...] [--apply]

For SBP documents laid out as "Part-I: …", "Regulation R-1: Title", "Regulation O-3: Title", "Regulation M-2 Title" …
(the Prudential Regulations for Corporate/Commercial Banking, SME, Consumer, Housing, Agriculture, Infrastructure and
Microfinance). Words come from the PDF's own text layer, unchanged: the contents list (lines with dotted leaders) and
running heads ("<n> | P a g e", the document's title repeated at the top of each page) are dropped; every other line goes
into the regulation above it, so nothing is lost. "Part-…" and lettered group headings ("A. RISK MANAGEMENT") become parts;
the text before the first regulation is kept as a provision "Introduction"; "Annexure …"/"Appendix …" headings after the
last regulation become schedules. Each regulation keeps the PDF page it starts on.
Applied 1 Dec 2026 to the SME Financing and Microfinance Banks regulations (checked by hand). It does NOT yet read the
Corporate/Commercial Banking, Consumer Financing, Agriculture, Infrastructure or Housing regulations correctly (contents
lists without dotted leaders, headings split over lines, footnote markers glued to codes): always look at the result.
Check: every word of the PDF's text (outside the contents list and running heads) must be in the result, or nothing is
written. The instrument keeps its verification (same official PDF, same words), with a note in the caution.
"""
import json, re, sys
from collections import Counter
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
APPLY = "--apply" in sys.argv
ids = [a for a in sys.argv[1:] if not a.startswith("--")]
REG = re.compile(r"^\s*Regulation\s+([A-Z]{1,3})\s*[-–]\s*(\d+[A-Z]?)\s*[:.\-–]?\s*(.*)$", re.I)
PART = re.compile(r"^\s*(Part\s*[-–]?\s*[IVX]+\s*[:.\-–]?.*|[A-H]\.\s+[A-Z][A-Z ,&/()\-]{4,})$")
SCHED = re.compile(r"^\s*(Annexure|Annex|Appendix)\s*[-–]?\s*[A-Z0-9IVX]+\b.*$", re.I)
DOTS = re.compile(r"\.{6,}|…{3,}")
PAGE = re.compile(r"^\s*\d+\s*\|\s*P\s*a\s*g\s*e\s*$|^\s*P\s*a\s*g\s*e\s*\|?\s*\d+\s*$", re.I)

def paras(ls):
    out = []
    for b in ls:
        if out and not re.match(r"^(\(?[0-9]{1,2}[.)]|\([a-z]{1,3}\)|\([ivx]+\)|[a-z]\)|[ivx]+\)|[•▪\-–]\s|[A-Z][A-Z ]{6,}$)", b) and not out[-1].endswith((":", ".", ";")):
            out[-1] += " " + b
        else:
            out.append(b)
    return out

def words(t):
    return Counter(re.findall(r"[a-z0-9]+", t.lower()))

def run(iid):
    p = ROOT / "data/acts" / f"{iid}.json"; src = p.read_text(); a = json.loads(src)
    pdf = ROOT / "sources/pdf" / (a.get("sourcePdf") or "-")
    if not pdf.exists(): print(iid, ": no local PDF"); return
    doc = fitz.open(pdf)
    pages = [[l.rstrip() for l in pg.get_text().split("\n")] for pg in doc]
    # running heads: short lines that appear at the top of most pages
    tops = Counter(l.strip() for ls in pages for l in [x for x in ls if x.strip()][:4])
    furniture = {l for l, n in tops.items() if n >= max(3, len(pages) // 3) and len(l) < 90}
    lines = []
    for i, ls in enumerate(pages, 1):
        for l in ls:
            s = l.strip()
            if not s or PAGE.match(s) or s in furniture or DOTS.search(s): continue
            lines.append((i, s))
    first = next((k for k, (_, s) in enumerate(lines) if REG.match(s)), None)
    if first is None: print(iid, ": no 'Regulation X-n' headings"); return
    # a contents list without dotted leaders repeats the headings: the body starts at the last time the first
    # regulation's heading appears (its own heading, after the contents)
    code = REG.match(lines[first][1]).group(1, 2)
    first = max(k for k, (_, s) in enumerate(lines) if REG.match(s) and REG.match(s).group(1, 2) == code)
    # the part heading just above the first regulation belongs to the body
    start = first
    while start > 0 and (PART.match(lines[start - 1][1]) or lines[start - 1][1].isupper()) and first - start < 3: start -= 1
    intro = lines[:start]
    # a heading is the first appearance (after the contents) of a code, with a title, not a sentence that cites it
    heads, seen = set(), set()
    for k in range(first, len(lines)):
        m = REG.match(lines[k][1])
        if not m: continue
        code = (m.group(1).upper(), m.group(2)); title = m.group(3).strip()
        if code in seen or len(lines[k][1]) > 110 or re.match(r"^(of|to|and|or|shall|is|are|read|in|as|under|above|below|,)\b", title, re.I): continue
        seen.add(code); heads.add(k)
    parts, cur, sched, last_reg = [], None, [], None
    # annexures can only start after the last regulation heading (a sentence such as "Annexure-I. It is …" inside a
    # regulation is text, not a heading)
    last_head = max(heads)
    def new_part(h, pg): parts.append({"heading": h, "sections": []})
    for k, (pg, s) in enumerate(lines[start:], start):
        m = REG.match(s) if k in heads else None
        if m and not sched:
            if not parts: new_part("Regulations", pg)
            last_reg = {"no": f"{m.group(1).upper()}-{m.group(2)}", "title": m.group(3).strip(" :.-–"), "page": pg, "lines": []}
            parts[-1]["sections"].append(last_reg); continue
        if PART.match(s) and not sched and len(s) < 90:
            new_part(re.sub(r"\s+", " ", s), pg); continue
        if SCHED.match(s) and k > last_head and len(s) < 120:
            sched.append({"title": re.sub(r"\s+", " ", s), "page": pg, "lines": []}); continue
        if sched: sched[-1]["lines"].append(s)
        elif last_reg is not None:
            if not last_reg["title"] and not last_reg["lines"]: last_reg["title"] = s.strip(" :.-–"); continue
            last_reg["lines"].append(s)
        else:
            if not parts: new_part("Regulations", pg)
            parts[-1].setdefault("pre", []).append(s)   # text between a Part heading and its first regulation
    secs = []
    if intro:
        secs.append({"no": "Intro", "title": "Introduction", "page": intro[0][0], "text": paras([s for _, s in intro])})
    out_parts = []
    if secs: out_parts.append({"heading": "Preliminary", "sections": secs})
    for pt in parts:
        ss = []
        if pt.get("pre"): ss.append({"no": pt["heading"].split(":")[0].strip()[:20], "title": pt["heading"], "page": pt["sections"][0]["page"] if pt["sections"] else 0, "text": paras(pt["pre"])})
        for r in pt["sections"]:
            ss.append({"no": r["no"], "title": r["title"] or f"Regulation {r['no']}", "page": r["page"], "text": paras(r["lines"]) or ["(See the PDF.)"]})
        if ss: out_parts.append({"heading": pt["heading"], "sections": ss})
    schedules = [{"title": x["title"], "page": x["page"], "text": paras(x["lines"]) or ["(See the PDF.)"]} for x in sched]
    # check: no word of the PDF body is lost
    # the "Regulation R-1" label becomes the provision's number ("R-1"), so its words are counted from the numbers
    want = words(" ".join(REG.sub(lambda m: m.group(1) + " " + m.group(2) + " " + m.group(3), s) for _, s in lines[start:]) + " " + " ".join(s for _, s in intro))
    got = words(json.dumps([out_parts, schedules], ensure_ascii=False).replace("\\n", " ").replace("-", " "))
    lost = sum(max(0, n - got[w]) for w, n in want.items())
    nreg = sum(1 for pt in out_parts for s in pt["sections"] if re.match(r"^[A-Z]{1,3}-\d", s["no"]))
    print(f"{iid}: {nreg} regulations in {len(out_parts)} parts, {len(schedules)} annexures; words lost {lost} of {sum(want.values())}")
    for pt in out_parts: print("   ", pt["heading"][:60], "|", ", ".join(s["no"] for s in pt["sections"])[:150])
    if lost > 0.002 * sum(want.values()): print("   NOT written: words would be lost"); return
    if APPLY:
        a["parts"] = out_parts; a["unit"] = "Regulation"
        old = [x for x in a.get("schedules") or [] if x.get("pdf")]   # keep schedules that have their own PDF
        a["schedules"] = old + schedules if (schedules or old) else a.get("schedules", [])
        note = "Read into its regulations from the official PDF's text layer on 1 Dec 2026 (the words are unchanged; earlier shown page by page)."
        c = (a.get("caution") or "").strip()
        c = re.sub(r"\s*Shown page by page[^.]*\.", "", c)
        if note not in c: a["caution"] = (c + " " + note).strip()
        m = re.search(r'\n( *)"', src); ind = len(m.group(1)) if m else None
        p.write_text(json.dumps(a, ensure_ascii=not re.search(r"[^\x00-\x7f]", src), indent=ind) + ("\n" if src.endswith("\n") else ""))
        print("   written")

for iid in ids: run(iid)
