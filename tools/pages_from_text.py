#!/usr/bin/env python3
"""Fallback reader: one reading unit per PDF page, text from the PDF's own text layer or, for a scan, Apple Vision OCR of the page image.
Used when tools/pdf_to_sections.py refuses a short or oddly laid-out document. Leaves the instrument Unverified and says so in the caution.
usage: python3 tools/pages_from_text.py <id> [<id> ...]"""
import json, re, subprocess, sys, os
from pathlib import Path
import fitz
fitz.TOOLS.mupdf_display_errors(False)
ROOT = Path(__file__).resolve().parent.parent
VOCR = os.path.expanduser("~/Library/Caches/kegaldatabank-ocr/vocr")
for i in sys.argv[1:]:
    p = ROOT / f"data/acts/{i}.json"; a = json.load(open(p)); d = fitz.open(ROOT / "sources/pdf" / a.get("sourcePdf", f"{i}.pdf")); secs = []; used_ocr = False
    for k, pg in enumerate(d, 1):
        txt = pg.get_text()
        if len(txt.strip()) < 30:
            png = f"/tmp/ptt_{i[:30]}_{k}.png"; pg.get_pixmap(dpi=200).save(png)
            txt = subprocess.run([VOCR, png], capture_output=True, text=True).stdout; used_ocr = True; Path(png).unlink(missing_ok=True)
        lines = [re.sub(r"\s+", " ", l).strip() for l in txt.split("\n")]; lines = [l for l in lines if l]
        para = []; cur = ""
        for l in lines:
            if re.match(r"^[\(\[]?(\d{1,3}|[a-z]{1,3}|[ivx]+)[\)\.]\s", l) and cur: para.append(cur); cur = l
            else: cur = (cur + " " + l).strip()
        if cur: para.append(cur)
        secs.append({"no": str(k), "title": "", "page": k, "text": para or ["(no text recognised on this page)"]})
    a["parts"] = [{"heading": f"Pages 1–{len(d)}", "sections": secs}]; a["unit"] = "Page"; a.pop("pdfOnly", None); a["preamble"] = ""
    a["caution"] = "Page-by-page reading version: each PDF page is one reading unit; use the PDF for exact layout. " + ("Text read from the page images by text recognition (the PDF is a scan): " if used_ocr else "Text taken from the PDF's text layer: ") + "check it against the PDF, linked on each provision, before quoting. Footnotes are not separated."
    json.dump(a, open(p, "w"), ensure_ascii=False, indent=1); open(p, "a").write("\n"); print(i, len(d), "pages", "(OCR)" if used_ocr else "")
