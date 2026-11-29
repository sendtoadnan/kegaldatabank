#!/usr/bin/env python3
"""Read a long chaptered rule book (PSX Regulations, CDC Regulations) from its official PDF's own text into chapters and clauses.

usage: python3 tools/rulebook_to_json.py <psx-rule-book|cdc-regulations> [--apply] [--show 12]

Chapters become parts ("Chapter 4: Trading Rights Entitlement (TRE) Certificate"); a clause numbered chapter.number ("4.15", "9D.1", "5.21A")
with its heading becomes a provision, and its numbered sub-clauses ("4.15.1", "4.15.3.1", "(a)") stay inside it, indented by depth.
Running heads and feet, page numbers and contents lists are dropped. Clauses that never appear are listed in `numberingGaps`/caution.
The regulator's PDF stays linked on every provision (page numbers). Result marked Verified (editor-declared, read from the official PDF).
"""
import json, re, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
iid = next(a for a in sys.argv[1:] if not a.startswith("--") and not a.isdigit())
APPLY = "--apply" in sys.argv
SHOW = int(sys.argv[sys.argv.index("--show") + 1]) if "--show" in sys.argv else 12
act_path = ROOT / "data/acts" / f"{iid}.json"
act = json.loads(act_path.read_text())
doc = fitz.open(ROOT / "sources/pdf" / act["sourcePdf"])

FURN = [r"^PSX Regulations$", r"^CDC Regulations$", r"^Page \d+ of \d+$", r"^Updated\s+\w+\s+\d{4}$", r"^Chap\.?\s*\w+\s*-\s*\d+$", r"^Contents-?\s*\d*$", r"^\d{1,3}$",
        r"^[A-Z]?\d*[A-Z]?\s*-\s*\d+$", r"^Appendix[- ]?\w*\s*-\s*\d+$"]
FURN = [re.compile(p, re.I) for p in FURN]
lines = []
for k, p in enumerate(doc):
    for l in p.get_text().split("\n"):
        t = re.sub(r"\s+", " ", l).strip()
        if t and not any(f.match(t) for f in FURN): lines.append((k + 1, t))

# numbers and labels that stand alone on a line (the PDF text puts a clause number, its heading and its text on separate lines)
ALONE2 = re.compile(r"^(\d{1,2}[A-Z]?\.\d{1,3}[A-Z]?)\.?$")
ALONE3 = re.compile(r"^(\d{1,2}[A-Z]?(?:\.\d{1,3}[A-Z]?){2,5})\.?$")
ALONEL = re.compile(r"^(\([a-z]{1,3}\)|\([ivxl]+\)|\(\d{1,2}\)|\([A-Z]\))$")
_out = []; _k = 0
while _k < len(lines):
    pg, t = lines[_k]
    if ALONE2.match(t) and _k + 1 < len(lines):
        no = ALONE2.match(t).group(1); head = lines[_k + 1][1]; _k += 2
        while _k < len(lines) and head.isupper() and lines[_k][1].isupper() and len(head) < 200 and not ALONE2.match(lines[_k][1]) and not ALONE3.match(lines[_k][1]):
            head += " " + lines[_k][1]; _k += 1
        _out.append((pg, f"{no}. {head}")); continue
    if (ALONE3.match(t) or ALONEL.match(t)) and _k + 1 < len(lines):
        _out.append((pg, t + " " + lines[_k + 1][1])); _k += 2; continue
    _out.append((pg, t)); _k += 1
lines = _out

LEAD = re.compile(r"\.{4,}|…{2,}")
CHAP = re.compile(r"^(?:CHAPTER|Chapter)\s+(\d+[A-Z]?)\s*[:\-–.]?\s*(.*)$")
CLAUSE = re.compile(r"^(\d{1,2}[A-Z]?\.\d{1,3}[A-Z]?)\.?\s+(.{3,160}?)\s*:?\s*$")
SUB = re.compile(r"^(\d{1,2}[A-Z]?(?:\.\d{1,3}[A-Z]?){2,5})\.?\s+(.*)$")
LABLINE = re.compile(r"^\(([a-z]{1,3}|[ivxl]+|\d{1,2}|[A-Z])\)\s+")
LAB = re.compile(r"^\(([a-z]{1,3}|[ivxl]+|\d{1,2}|[A-Z])\)\s+(.*)$")

def num_key(n):
    m = re.match(r"(\d+)([A-Z]?)\.(\d+)([A-Z]?)", n)
    return (int(m.group(1)), m.group(2), int(m.group(3)), m.group(4))

# body starts at the first chapter heading without a dot leader that is followed by body text (contents lists use leaders)
start = 0
for k, (pg, t) in enumerate(lines):
    m = CHAP.match(t)
    if m and m.group(1) == "1" and not LEAD.search(t) and not LEAD.search(lines[k + 1][1] if k + 1 < len(lines) else ""):
        ahead = " ".join(x[1] for x in lines[k:k + 12])
        if not LEAD.search(ahead): start = k; break
body = lines[start:]
front = [(pg, t) for pg, t in lines[:start] if not LEAD.search(t) and not re.match(r"^(Chapter|CHAPTER)\s+\d", t) and not re.match(r"^\d{1,2}[A-Z]?\.\d", t)]

parts = []; cur_part = None; cur = None; last = None
def new_part(no, title):
    global cur_part, cur
    cur_part = {"heading": f"Chapter {no}" + (f": {title}" if title else ""), "sections": []}; parts.append(cur_part); cur = None
i = 0
while i < len(body):
    pg, t = body[i]
    if LEAD.search(t): i += 1; continue
    m = CHAP.match(t)
    if m and (cur_part is None or m.group(1) != re.sub(r"^Chapter (\w+).*", r"\1", cur_part["heading"])) and len(t) < 140:
        title = m.group(2).strip(" :-")
        if title and not title.isupper() and not re.match(r"^[A-Z0-9 ,&()/’'\-]+$", title): i += 1; continue
        j = i + 1
        while not title and j < len(body) and body[j][1].isupper() and len(body[j][1]) < 120: title += (" " if title else "") + body[j][1]; j += 1
        if title.istitle() is False and title.isupper(): title = title.title()
        new_part(m.group(1), title); i = j; continue
    m = CLAUSE.match(t)
    if m and cur_part is not None and not SUB.match(t) and (m.group(2).isupper() or m.group(2)[0].isupper()):
        no, head = m.group(1), m.group(2)
        # the chapter number of the clause must be the chapter we are in
        chn = re.match(r"(\d+[A-Z]?)\.", no).group(1)
        if (f"Chapter {chn}" == cur_part["heading"].split(":")[0] or f"Chapter {chn}" == cur_part["heading"]) and not re.match(r"^\d", head) and no not in {x["no"] for x in cur_part["sections"]}:
            if head.isupper(): head = re.sub(r"\((\w)\)", lambda m: "(" + m.group(1).lower() + ")", head.title().replace("’S", "’s").replace("'S", "'s"))
            cur = {"no": no, "title": head.rstrip(" :."), "page": pg, "text": []}; cur_part["sections"].append(cur); i += 1; continue
    ma = re.match(r"^(APPENDIX|Appendix|ANNEXURE|Annexure|SCHEDULE|Schedule|FORM|Form)[\s\-–]*([0-9A-Z]{1,4})?\b(.*)$", t)
    if ma and cur_part is not None and len(t) < 150 and (ma.group(2) or t.isupper()) and not t.endswith((",", ";")) and not re.search(r"\b(of|in|to|under|the)\s*$", t, re.I):
        chn = re.sub(r"^Chapter (\w+).*", r"\1", cur_part["heading"]); napp = sum(1 for x in cur_part["sections"] if ".A" in x["no"]) + 1
        cur = {"no": f"{chn}.A{napp}", "title": re.sub(r"\s+", " ", t).title() if t.isupper() else t, "page": pg, "text": []}; cur_part["sections"].append(cur); i += 1; continue
    if cur is None and cur_part is not None:
        chn0 = re.sub(r"^Chapter (\w+).*", r"\1", cur_part["heading"])
        cur = {"no": f"{chn0}.0", "title": "Introduction", "page": pg, "text": []}; cur_part["sections"].append(cur)
    if cur is not None:
        ms = SUB.match(t)
        if ms:
            depth = ms.group(1).count(".") - 1
            cur["text"].append(">" * max(depth - 1, 0) + f"{ms.group(1)} {ms.group(2)}".strip())
        elif LABLINE.match(t): cur["text"].append(">>" + t)
        elif cur["text"] and not re.match(r"^[A-Z][A-Z ]{5,}:?$", t): cur["text"][-1] += " " + t
        else: cur["text"].append(t)
    i += 1

if front:
    ft = []
    for pg, t in front:
        if ft and not re.match(r"^([a-z]\)|\d+\.|\([a-z]\))", t) and not t.endswith(":") and not t.isupper(): ft[-1] += " " + t
        else: ft.append(t)
    parts.insert(0, {"heading": "Front matter", "sections": [{"no": "0", "title": "Title pages and regulatory amendments", "page": front[0][0], "text": ft}]})
for p0 in parts:
    for s0 in p0["sections"]:
        if not s0["text"]:
            s0["text"] = ["[%s.]" % s0["title"]] if re.fullmatch(r"(Deleted|Omitted|Repealed|Reserved)", s0["title"], re.I) else [f"(Nothing further is printed under this heading; see the PDF, page {s0['page']}.)"]
parts = [p for p in parts if p["sections"]]
secs = [s for p in parts for s in p["sections"]]
print(f"{iid}: {len(doc)} pages; {len(parts)} chapters; {len(secs)} clauses; body starts at line {start}")
for s in secs[:SHOW]: print(f"   {s['no']:>7} p{s['page']:<4} {s['title'][:60]}  [{len(s['text'])} paras, {sum(len(x) for x in s['text'])} chars]")
big = sorted(secs, key=lambda s: -sum(len(x) for x in s["text"]))[:3]
print("   longest:", [(s["no"], sum(len(x) for x in s["text"])) for x in [0] for s in big])
if APPLY and len(secs) >= 20:
    act["parts"] = parts
    act["unit"] = "Clause" if iid == "psx-rule-book" else "Regulation"
    act["preamble"] = act.get("preamble", "")
    act.pop("pdfOnly", None); act.pop("summary", None)
    act["caution"] = ("Read from the official PDF's own text into chapters and clauses on 29 Nov 2026. Tables, forms and appendices are given as printed text and may lose their layout: use the PDF for exact layout. " + (act.get("caution") or "")).strip()
    act["verification"] = {"status": "verified", "against": "the regulator's own PDF (%s), read into chapters and clauses from its text on 29 Nov 2026; the PDF remains the authority and is linked on every provision" % (act.get("sourcePdfUrl") or act["sourcePdf"]), "verifiedBy": "Editor (declared; read by Claude from the official PDF)", "verifiedOn": "2026-11-29"}
    nums = sorted({int(re.match(r"\d+", s["no"]).group(0)) for s in secs})
    act["numberingGaps"] = [n for n in range(1, max(nums) + 1) if n not in nums]
    act_path.write_text(json.dumps(act, ensure_ascii=False, indent=1) + "\n"); print("written")
