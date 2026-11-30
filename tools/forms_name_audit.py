#!/usr/bin/env python3
"""Audit: does the name Find a form shows for each form, annexure, schedule and appendix match its source?

usage: python3 tools/forms_name_audit.py [--dist /tmp/ldb-test] [--write]

Reads the built `forms-index.json` (run the build first). For each item whose title carries a name ("Form 9 — …"),
the words of that name (3+ letters, case and punctuation ignored) are looked for on the item's official PDF page and
the next page: first in the PDF's text layer, then, if fewer than 80% are found, in the page read by Apple Vision
(cached in ~/Library/Caches/kegaldatabank-ocr/pages/). Items without a PDF page are checked against their own text in
the library. Also checks the label: the item's own label ("FORM 9", "THIRD SCHEDULE", "Annexure-B") should be on that
page, otherwise the page is probably wrong.

Verdicts: ok (>= 80% of the name's words on the page), partly (50-80%), mismatch (< 50%), label-not-on-page,
no-pdf-page (no page to check: the name is compared with the item's own text only).
--write puts the report in docs/FORMS_NAME_AUDIT.md.
"""
import json, re, subprocess, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
args = sys.argv[1:]
DIST = Path(args[args.index("--dist") + 1]) if "--dist" in args else Path("/tmp/ldb-test")
OCRBIN = Path.home() / "Library/Caches/kegaldatabank-ocr/ocrpdf"
CACHE = Path.home() / "Library/Caches/kegaldatabank-ocr/pages"; CACHE.mkdir(parents=True, exist_ok=True)
STOP = {"the", "and", "for", "with", "under", "from", "this", "that", "any", "its", "his", "her", "their", "other", "than", "into", "upon", "such"}

def words(t):
    return [w for w in re.findall(r"[a-z]{3,}", (t or "").lower().replace("ﬁ", "fi")) if w not in STOP]

def ocr(pdf, page):
    c = CACHE / f"{pdf.stem[:80]}-{page}.txt"
    if not c.exists():
        subprocess.run([str(OCRBIN), str(pdf), str(c), str(page), str(page)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return c.read_text() if c.exists() else ""

def label_key(t):
    m = re.match(r"^\s*\[?\s*(?:THE\s+)?((?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)\s+SCHEDULE|(?:FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE)[\s\-–:.]*(?:NO\.?\s*)?[A-Za-z0-9]*(?:[\-–][A-Za-z0-9]+)?)", t or "", re.I)
    return re.sub(r"[^a-z0-9]", "", m.group(1).lower()) if m else ""

def norm(t):
    return re.sub(r"[^a-z0-9]", "", (t or "").lower().replace("ﬁ", "fi"))

if __name__ == "__main__":
    ix = json.loads((DIST / "forms-index.json").read_text())
    rows = ix if isinstance(ix, list) else next(v for v in ix.values() if isinstance(v, list))
    acts = {}
    docs = {}
    out = []
    for r in rows:
        t = r.get("t") or ""
        if " — " not in t or r.get("old"): continue          # only items that show a name; Court Rules forms are matched by subject, not named
        label, name = t.split(" — ", 1)
        name = re.sub(r"\s*[\[(][^\])]*(rule|regulation|section|see)[^\])]*(?:[\])]|$)\s*$", "", name, flags=re.I).rstrip("…")
        name = re.sub(r"^Form\s+[A-Za-z0-9\-]+\s*(—\s*)?", "", name)      # "Appendix V — Form 4 — <name>": the form number is not part of the name
        iid = r["i"]
        if iid not in acts:
            p = ROOT / "data/acts" / f"{iid}.json"
            acts[iid] = json.loads(p.read_text()) if p.exists() else {}
        a = acts[iid]
        k = int(re.search(r"sched-(\d+)", r.get("h", "")).group(1)) - 1 if re.search(r"sched-(\d+)", r.get("h", "")) else None
        x = (a.get("schedules") or [])[k] if k is not None and k < len(a.get("schedules") or []) else {}
        if not x:      # a schedule shown as a PDF link (no text on the page): find it by its label and page
            x = next((y for y in a.get("schedules") or [] if (y.get("page") or 0) == (r.get("pg") or 0) and (y.get("title") or "").startswith(label.split(" ")[0])), {})
        nw = words(name)
        if not nw: continue
        own = x.get("pdf")                                   # a schedule with its own PDF (Foreign Exchange Manual appendices)
        pdf = ROOT / "sources/pdf" / (own or a.get("sourcePdf", "-"))
        pg = r.get("pg") or 0
        source, hay, lab_ok = "own text", " ".join(x.get("text") or []), None
        if (own or a.get("sourcePdf")) and pdf.exists() and pg:
            if pdf not in docs: docs[pdf] = fitz.open(pdf)
            d = docs[pdf]
            hay = " ".join(d[p - 1].get_text() for p in (pg, pg + 1) if 0 < p <= len(d)); source = "PDF text"
            if sum(w in set(words(hay)) for w in nw) / len(nw) < 0.8 and OCRBIN.exists():
                hay += " " + " ".join(ocr(pdf, p) for p in (pg, pg + 1) if 0 < p <= len(d)); source = "PDF text + OCR"
            lk = label_key(x.get("title") or label)
            lab_ok = (not lk) or lk in norm(hay)
        have = set(words(hay))
        score = sum(w in have for w in nw) / len(nw)
        verdict = "ok" if score >= 0.8 else "partly" if score >= 0.5 else "mismatch"
        if source == "own text" and verdict != "ok": verdict = "no-pdf-page"     # nothing to check against but the item's own text
        if lab_ok is False and verdict != "ok": verdict = "label-not-on-page"
        out.append({"id": iid, "label": label, "name": name, "page": pg, "score": round(score, 2), "verdict": verdict, "source": source,
                    "stored": bool(x.get("name")), "missing": [w for w in nw if w not in have][:8]})
    from collections import Counter
    c = Counter(o["verdict"] for o in out)
    print(len(out), "named items:", dict(c))
    bad = [o for o in out if o["verdict"] != "ok"]
    for o in bad: print(f"{o['verdict']:<18} {o['id'][:30]:<30} {o['label'][:22]:<22} p{o['page']:<4} {o['score']:<5} {o['name'][:70]}  missing={o['missing']}")
    json.dump(out, open(DIST / "forms-name-audit.json", "w"), indent=0)
    if "--write" in args:
        L = ["# Audit of form, annexure, schedule and appendix names", "",
             "Made by `tools/forms_name_audit.py`: the words of each name Find a form shows are looked for on the item's official PDF page "
             "(and the next), in the text layer and, where needed, in the page read by Apple Vision. Items without a PDF page are checked "
             "against their own text. ok = at least 80% of the name's words are on the page.", "",
             f"**{len(out)} named items: " + ", ".join(f"{k} {v}" for k, v in sorted(c.items())) + "**", "",
             "| Verdict | Instrument | Item | Page | Words found | Name shown | Words not found |", "|---|---|---|---|---|---|---|"]
        for o in sorted(bad, key=lambda o: (o["verdict"], o["id"])):
            L.append(f"| {o['verdict']} | {o['id']} | {o['label'][:40].replace('|', '/')} | {o['page'] or '—'} | {int(o['score'] * 100)}% | {o['name'][:90].replace('|', '/')} | {' '.join(o['missing'])} |")
        (ROOT / "docs/FORMS_NAME_AUDIT.md").write_text("\n".join(L) + "\n")
        print("written docs/FORMS_NAME_AUDIT.md")
