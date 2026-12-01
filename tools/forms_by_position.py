#!/usr/bin/env python3
"""Cut a run of forms out of an official PDF by the labels printed on them, reading each page's lines top to bottom.

usage: python3 tools/forms_by_position.py <id> --from N --to M --label REGEX [--after "Form 27"] [--apply]

For PDFs whose text layer lists a form's label out of reading order (the Companies Regulations, 2024 put "APP-2" at the
end of a page's text although it is printed at the top of the form), lines are ordered by their position on the page.
A block starts at each line matching --label; its name is the heading under the label (the lines in capitals or before
the bracketed reference "[Pursuant to …]"/"[Regulations …]", skipping the running "THE COMPANIES ACT, 2017 /
THE COMPANIES REGULATIONS, 2024" lines); the reference becomes the first line of the text, page furniture ("Page n of N")
is dropped. Blocks are inserted after the schedule titled --after (or at the end), replacing blocks with the same label.
"""
import json, re, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
args = sys.argv[1:]; iid = args[0]
def opt(n, d=None): return args[args.index(n) + 1] if n in args else d
first, last = int(opt("--from")), int(opt("--to")); LAB = re.compile(opt("--label"), re.I); APPLY = "--apply" in args
path = ROOT / "data/acts" / f"{iid}.json"; src = path.read_text(); a = json.loads(src)
doc = fitz.open(ROOT / "sources/pdf" / a["sourcePdf"])
FURN = re.compile(r"^(Page \d+ of \d+|\d{1,3})$")
RUN = re.compile(r"^THE COMPANIES (ACT, 2017|REGULATIONS, 2024)$", re.I)
L = []
for pg in range(first, min(last, len(doc)) + 1):
    rows = []
    for b in doc[pg - 1].get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            t = re.sub(r"\s+", " ", "".join(s["text"] for s in ln["spans"])).strip()
            if t and not FURN.match(t): rows.append((round(ln["bbox"][1]), ln["bbox"][0], t))
    rows.sort()
    # lines on the same row (a table) are joined, left to right
    merged = []
    for y, x, t in rows:
        if merged and abs(merged[-1][0] - y) <= 2: merged[-1] = (merged[-1][0], merged[-1][1] + "  " + t)
        else: merged.append((y, t))
    L += [(pg, t) for _, t in merged]

def paras(ls):
    out = []
    for b in ls:
        if out and not re.match(r"^(\(?[0-9]{1,2}(\.[0-9]+)*[.)]?\s|\([a-z]{1,3}\)|\([ivx]+\)|[ivx]+\.\s|[a-z]\.\s|PART|Part)", b) and not out[-1].endswith((":", ".", ";", "]")):
            out[-1] += " " + b
        else:
            out.append(b)
    return out

starts = [i for i, (_, t) in enumerate(L) if LAB.match(t)]
blocks = []
for n, i in enumerate(starts):
    end = starts[n + 1] if n + 1 < len(starts) else len(L)
    label = re.sub(r"\s*[-–]\s*", "-", L[i][1]).replace("App-", "App-").strip()
    body = [t for _, t in L[i + 1:end]]
    j = 0
    while j < len(body) and RUN.match(body[j]): j += 1
    name, ref = [], []
    while j < len(body) and not body[j].startswith("[") and len(name) < 4 and (body[j].upper() == body[j] or not name) and not re.match(r"^(PART|\d|\(|On stamp)", body[j], re.I):
        name.append(body[j]); j += 1
    if j < len(body) and body[j].startswith("["):
        while j < len(body):
            ref.append(body[j]); j += 1
            if "]" in ref[-1]: break
    # an appendix prints its reference before its heading: "[Regulations 145] / Auditors' Certificate"
    if not name:
        k = j
        while k < len(body) and re.match(r"^On stamp", body[k], re.I): k += 1
        if k < len(body) and len(body[k]) < 80: name = [body[k]]; j = k + 1
    nm = re.sub(r"\s+", " ", " ".join(name)).strip(" :")
    if nm and nm.upper() == nm: nm = nm[0] + nm[1:].lower()
    for w in ["Companies Act", "Pakistan", "Commission", "CUIN", "CNIC", "SECP", "App"]: nm = re.sub(r"\b" + re.escape(w) + r"\b", w, nm, flags=re.I)
    text = ([re.sub(r"\s+", " ", " ".join(ref))] if ref else []) + paras(body[j:])
    blocks.append({"title": label, "name": nm, "page": L[i][0], "text": text or ["(See the PDF.)"]})

print(f"{iid}: {len(blocks)} blocks")
for b in blocks: print(f"   p{b['page']:<4} {b['title']:<22} {b['name'][:90]}  [{len(b['text'])} paras]")
if APPLY and blocks:
    sch = a.setdefault("schedules", []); have = {b["title"] for b in blocks}
    sch[:] = [x for x in sch if x["title"] not in have]
    after = opt("--after"); at = next((k + 1 for k, x in enumerate(sch) if after and x["title"].startswith(after)), len(sch))
    sch[at:at] = blocks
    m = re.search(r'\n( *)"', src); ind = len(m.group(1)) if m else None
    path.write_text(json.dumps(a, ensure_ascii=not re.search(r"[^\x00-\x7f]", src), indent=ind) + ("\n" if src.endswith("\n") else ""))
    print("written")
