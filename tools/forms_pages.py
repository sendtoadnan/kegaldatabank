#!/usr/bin/env python3
"""Add a schedule, annexure or form to an instrument from a range of pages of its official PDF.

usage: python3 tools/forms_pages.py <id> --from N --to M [--title "Schedule II"] [--split REGEX] [--named] [--replace "Forms"] [--ocr] [--apply]
  --named           the block title is "Form 9 — <the form's printed name>" (the capitals lines after the heading, up to its
                    bracketed reference "[Pursuant to …]", which becomes the block's first line)
  --replace TITLE   remove the existing schedule with this title (e.g. a bare "Forms" pointer) and put the new blocks in its place
  without --split   one block with the text of pages N-M, titled --title
  with --split      the text of pages N-M is cut at every line matching REGEX (case-insensitive); each such line (plus the line after it when
                    it is a bracketed reference or a title in capitals) is the heading of a block
Text comes from the PDF's text layer (or Apple Vision with --ocr for scans). A block longer than 700 lines ends with a note that points to the PDF page
where it goes on. Used for the items tools/forms_audit.py reports that tools/forms_fill.py cannot recognise by their headings.
"""
import json, re, subprocess, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path.home() / "Library/Caches/kegaldatabank-ocr"
args = sys.argv[1:]
iid = next(a for a in args if not a.startswith("--") and not a.isdigit())
def opt(n, d=None): return args[args.index(n) + 1] if n in args else d
first, last = int(opt("--from")), int(opt("--to")); title = opt("--title"); split = opt("--split"); APPLY = "--apply" in args
path = ROOT / "data/acts" / f"{iid}.json"; a = json.loads(path.read_text()); pdf = ROOT / "sources/pdf" / a["sourcePdf"]
doc = fitz.open(pdf); lines = []
if "--ocr" in args:
    out = Path("/tmp") / f"{iid}_{first}_{last}.txt"
    subprocess.run([str(CACHE / "ocrpdf"), str(pdf), str(out), str(first), str(last)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    pg = first
    for l in out.read_text().split("\n"):
        m = re.match(r"<<<page (\d+)>>>", l)
        if m: pg = int(m.group(1))
        elif l.strip(): lines.append((pg, l.strip()))
else:
    for p in range(first, min(last, len(doc)) + 1):
        for l in doc[p - 1].get_text().split("\n"):
            t = l.strip()
            if t: lines.append((p, t))
NOISE = re.compile(r"^(\d{1,3}|Page \d+ of \d+|\d+ of \d+|PART II\]?.*GAZETTE.*|THE GAZETTE OF PAKISTAN.*|Sales Tax Act, 1990)$", re.I)
lines = [x for x in lines if not NOISE.match(x[1])]
def paras(ls):
    out = []
    for b in ls:
        if out and not re.match(r"^(\(?[0-9]{1,2}[.)]|\([a-z]{1,3}\)|\([ivx]+\)|[A-Z][A-Z ]{6,}$)", b) and not out[-1].endswith((":", ".", ";", "]")): out[-1] += " " + b
        else: out.append(b)
    return out
blocks = []
if split:
    rx = re.compile(split, re.I); starts = [i for i, (pg, t) in enumerate(lines) if rx.match(t) and len(t) < 110]
    for n, i in enumerate(starts):
        end = starts[n + 1] if n + 1 < len(starts) else len(lines)
        head = lines[i][1]; body = lines[i + 1:end]
        if "--named" in args:
            name, j = [], 0
            while j < len(body) and j < 12 and not body[j][1].startswith("[") and (body[j][1].upper() == body[j][1] or not name):
                if re.search(r"[A-Za-z]{3}", body[j][1]): name.append(body[j][1])
                j += 1
            ref = []
            if j < len(body) and body[j][1].startswith("["):
                while j < len(body):
                    ref.append(body[j][1]); j += 1
                    if "]" in ref[-1]: break
            nm = re.sub(r"\s+", " ", " ".join(name)).strip(" -–:")
            if nm and nm == nm.upper(): nm = nm[0] + nm[1:].lower()
            no = re.sub(r"^FORM[\s\-–]*", "", head, flags=re.I).strip()
            body = ([(lines[i][0], re.sub(r"\s+", " ", " ".join(ref)))] if ref else []) + body[j:]
            blocks.append((f"Form {no}" + (f" — {nm}" if nm else ""), lines[i][0], body, end - i)); continue
        if body and (body[0][1][:1] in "[(" or (body[0][1].upper() == body[0][1] and len(body[0][1]) > 6)): head += " " + body[0][1]; body = body[1:]
        blocks.append((re.sub(r"\s+", " ", head).strip(), lines[i][0], body, end - i))
else:
    blocks.append((title or "Annexure", lines[0][0], lines[1:], len(lines)))
new = []
for head, pg, body, n in blocks:
    cut = n > 700; body = body[:700]
    ps = paras([x[1] for x in body])
    if cut: ps.append(f"[This continues in the official PDF from page {body[-1][0]}: the text shown here stops after 700 lines.]")
    new.append({"title": (title + " — " + head) if (title and split) else head, "page": pg, "text": ps or ["(See the PDF.)"]})
print(f"{iid}: {len(new)} block(s) from pages {first}-{last}")
for b in new: print(f"   p{b['page']:<4} {b['title'][:80]}  [{len(b['text'])} paras]")
if APPLY and new:
    rep = opt("--replace")
    sch = a.setdefault("schedules", [])
    if rep:
        at = next((k for k, x in enumerate(sch) if x.get("title") == rep), len(sch))
        sch[:] = sch[:at] + new + [x for x in sch[at:] if x.get("title") != rep]
    else:
        have = {s["title"] for s in sch}
        sch.extend(b for b in new if b["title"] not in have)
    note = "Forms and schedules added on 30 Nov 2026 from the official PDF's text; their layout (tables, boxes) is simplified: use the PDF for the exact form." + (" The PDF is a scan, so this recognised text may contain reading slips: check each form against the PDF page shown." if "--ocr" in args else "")
    c = (a.get("caution") or "").strip()
    if "Forms and schedules added on" not in c: a["caution"] = (c + " " + note).strip()
    path.write_text(json.dumps(a, ensure_ascii=False, indent=1) + "\n"); print("written")
