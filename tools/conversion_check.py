#!/usr/bin/env python3
"""Check the laws read from scanned PDFs (tools/pdf_to_sections.py) against their official PDFs and write docs/CONVERSION_CHECK.md.

For each converted instrument (caution mentions text recognition):
  * words of our text found in the PDF's own embedded text (an independent recognition of the same scan): share and the words not found
  * words of the PDF text layer found in our text (what we may have dropped)
  * provisions, numbering gaps, empty headings, the longest provision, gazette furniture left in the text, words that look like reading slips
    (4 letters or more, found nowhere else in the library and not in the PDF's own text)
A law is flagged when fewer than 93% of our words are found, or a provision is very long, or gaps remain.
"""
import collections, glob, json, re
from pathlib import Path
import fitz
ROOT = Path(__file__).resolve().parent.parent
W = lambda s: re.findall(r"[^\W_]+", s.lower())
acts = {}
VOCAB = collections.Counter()
for f in glob.glob(str(ROOT / "data/acts/*.json")):
    a = json.load(open(f)); acts[a["id"]] = a
    VOCAB.update(re.findall(r"[^\W\d_]{4,}", open(f).read().lower()))
rows = []; detail = []
for iid, a in sorted(acts.items()):
    if "read into sections" not in json.dumps(a.get("verification", {})): continue
    pdf = ROOT / "sources/pdf" / a["sourcePdf"]
    if not pdf.exists(): continue
    layer = " ".join(p.get_text() for p in fitz.open(pdf))
    secs = [s for p in a["parts"] for s in p["sections"]]
    ours = [w for s in secs for t in ([s["title"]] + s["text"]) for w in W(re.sub(r"\{fn:[^}]*\}", " ", t))] + [w for sc in a.get("schedules", []) for t in sc.get("text", []) for w in W(t)]
    nolayer = len(W(layer)) < 0.3 * sum(len(W(t)) for sec in [s0 for p0 in a["parts"] for s0 in p0["sections"]] for t in sec["text"])
    if nolayer:      # the PDF has no (usable) embedded text: fall back to the recognition run itself (completeness only, not independent)
        oc = Path.home() / "Library/Caches/kegaldatabank-ocr/pdftext" / f"{iid}.txt"
        layer = oc.read_text() if oc.exists() else layer
    lay = collections.Counter(W(layer)); layset = set(lay)
    found = sum(1 for w in ours if w in layset)
    share = 100 * found / max(len(ours), 1)
    ourset = set(ours)
    dropped = [w for w, n in lay.items() if w not in ourset and len(w) >= 6 and n >= 2][:12]
    furn = sum(1 for s in secs for t in s["text"] if re.search(r"Price:?\s*Rs|THE GAZETTE OF PAKISTAN|Registered No", t, re.I))
    empty = sum(1 for s in secs if not s["title"].strip())
    big = max(secs, key=lambda s: sum(len(x) for x in s["text"]))
    bigc = sum(len(x) for x in big["text"])
    slips = sorted({w for s in secs for t in s["text"] for w in re.findall(r"[^\W\d_]{5,}", t.lower()) if VOCAB[w] <= 1 and w not in layset})[:10]
    gaps = a.get("numberingGaps") or []
    flag = share < 93 or bigc > 25000 or len(gaps) > max(3, len(secs) // 10)
    rows.append((iid, len(secs), share, len(gaps), empty, furn, f"{big['no']} ({bigc // 1000}k)", flag, nolayer))
    detail.append((iid, a["title"], gaps, dropped, slips))
out = ["# Conversion check (29 Nov 2026)", "", "Laws read from scanned official PDFs by `tools/pdf_to_sections.py`, checked by `tools/conversion_check.py` against the PDF's own embedded text (an independent recognition of the same scan).", "",
       "| Instrument | Provisions | Our words found in the PDF text | Gaps | Empty headings | Gazette lines left | Longest provision | Look at |", "|---|---|---|---|---|---|---|---|"]
for r in rows: out.append(f"| {r[0]} | {r[1]} | {r[2]:.1f}%{'*' if r[8] else ''} | {r[3]} | {r[4]} | {r[5]} | {r[6]} | {'**yes**' if r[7] else ''} |")
out += ["", "## Details", ""]
for iid, title, gaps, dropped, slips in detail:
    out.append(f"### {title}\n- Numbers not found in the scan: {', '.join(map(str, gaps)) or 'none'}\n- Words in the PDF text that our text lacks (possible dropped text): {', '.join(dropped) or 'none'}\n- Possible reading slips: {', '.join(slips) or 'none'}\n")
(ROOT / "docs/CONVERSION_CHECK.md").write_text("\n".join(out))
for r in rows: print(f"{r[0][:50]:50} secs {r[1]:3} found {r[2]:5.1f}% gaps {r[3]:2} empty {r[4]:2} furniture {r[5]:2} longest {r[6]:10} {'LOOK' if r[7] else ''}{' (no embedded text)' if r[8] else ''}")
