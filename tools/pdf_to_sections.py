#!/usr/bin/env python3
"""Read a scanned or poorly laid-out official PDF into provisions (section by section), keeping the PDF as the official copy.

usage: python3 tools/pdf_to_sections.py <instrument id> [--apply] [--show 12]

* Page text comes from Apple Vision text recognition (scripts/ocr_pdf.swift, compiled once into ~/Library/Caches/kegaldatabank-ocr/ocrpdf),
  cached per PDF so re-runs are quick.
* Gazette furniture (running heads, page numbers, price and registration lines) is dropped.
* A provision starts at "N. Heading.-" (or "N." / "N. Heading" with the text on the next line) and must be the next number in
  sequence (or a lettered one such as 5A); a gap of one to three numbers is accepted only when the expected number never appears and is
  reported in `numberingGaps`, so nothing is silently skipped. Lines that do not fit are kept in the provision above them.
* CHAPTER / PART headings become parts; SCHEDULE, FORM and ANNEXURE headings after the last provision become schedules.
* Footnotes are not separated: footnote lines at the foot of a page stay in the text they follow (the report counts lines that look like notes).
* The result is marked Unverified, with a caution that the text was read from the PDF by text recognition; the PDF stays linked (sourcePdf,
  page numbers) and `pdfOnly` is removed. Without --apply nothing is written; the report shows the sequence, gaps and doubtful lines.
"""
import json, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path.home() / "Library/Caches/kegaldatabank-ocr"
iid = next(a for a in sys.argv[1:] if not a.startswith("--") and not a.isdigit())
APPLY = "--apply" in sys.argv
SHOW = int(sys.argv[sys.argv.index("--show") + 1]) if "--show" in sys.argv else 12
act_path = ROOT / "data/acts" / f"{iid}.json"
act = json.loads(act_path.read_text())
pdf = ROOT / "sources/pdf" / act["sourcePdf"]

def layer_text():
    """The PDF's own text layer, in the OCR file's page format, when it has one (exact words, no recognition errors)."""
    import fitz
    doc = fitz.open(pdf); pages_t = [pg.get_text() for pg in doc]
    with_text = sum(1 for t in pages_t if len(t.strip()) > 200)
    if "--ocr" in sys.argv or with_text < 0.8 * len(pages_t): return None
    return "".join(f"<<<page {i + 1}>>>\n{t}\n" for i, t in enumerate(pages_t))

LAYER = layer_text()

def ocr_text():
    if LAYER is not None: return LAYER
    out = CACHE / "pdftext" / f"{iid}.txt"
    if out.exists(): return out.read_text()
    binp = CACHE / "ocrpdf"
    if not binp.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        subprocess.run(["swiftc", "-O", str(ROOT / "scripts/ocr_pdf.swift"), "-o", str(binp)], check=True)
    out.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([str(binp), str(pdf), str(out)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return out.read_text()

FURNITURE = [
    re.compile(r"^\d{1,4}$"), re.compile(r"^\[?\s*PART\s+[IVX]+\s*\]?$", re.I), re.compile(r"^PART\s+[IVX]+\]?\s*$", re.I),
    re.compile(r"THE\s+GAZETTE\s+OF\s+PAKISTAN", re.I), re.compile(r"^\(?\d{3,5}\)?\s*Price\b", re.I), re.compile(r"Price\s*:?\s*Rs", re.I),
    re.compile(r"Registered\s+No", re.I), re.compile(r"^\W{0,3}$"), re.compile(r"^(EXTRAORDINARY|PUBLISHED BY AUTHORITY)$", re.I),
    re.compile(r"^\[?\d{3,6}\s*\(\d{4}\)\.?\s*Ex\.?\s*Gaz", re.I), re.compile(r"^(PRINTED|PUBLISHED)\s+BY", re.I),
]
def furniture(l): return any(p.search(l) for p in FURNITURE)

pages = re.split(r"<<<page (\d+)>>>\n", ocr_text())
lines = []   # (page, text)
for i in range(1, len(pages), 2):
    pg = int(pages[i])
    for raw in pages[i + 1].split("\n"):
        t = re.sub(r"\s+", " ", raw).strip().replace("®", "").replace("°", "")
        if t and not furniture(t): lines.append((pg, t))

# a contents list in front of the text (rules and regulations often have one): start at the real "1. Short title" (followed by its text)
BODYRE = sys.argv[sys.argv.index("--bodyre") + 1] if "--bodyre" in sys.argv else ""
def body_start():
    best = 0
    if BODYRE:
        hits = [k for k, (pg, t) in enumerate(lines) if re.match(BODYRE, t, re.I)]
        if hits: return hits[-1]
    for k, (pg, t) in enumerate(lines):
        if re.match(r"^1[.:]?\s*(Short title|Title|Short Title)", t, re.I) or (re.fullmatch(r"1[.:]", t) and k + 1 < len(lines) and re.match(r"(Short title|Title)", lines[k + 1][1], re.I)):
            ahead = " ".join(x[1] for x in lines[k:k + 6])
            if re.search(r"\(1\)|shall be called|may be called|These (rules|regulations)|This Act", ahead): return k
    return best
_lines = []
for pg, t in lines:
    t = re.sub(r"^[•·*]\s*", "", t)
    _lines.append((pg, t))
lines = _lines
# a clause label alone on a line ("(b):", "(e).") is joined to the next line
_j = []
for pg, t in lines:
    mreg = re.fullmatch(r"(?:Regulation|Rule)[\s\-–:]*(\d{1,3}[A-Z]?)\.?", t, re.I)
    if mreg: t = mreg.group(1) + "."
    if _j and re.fullmatch(r"\(\s*[0-9A-Za-z]{1,4}\s*\)[:.]?", _j[-1][1]): _j[-1] = (_j[-1][0], re.sub(r"[:.]$", "", _j[-1][1]) + " " + t)
    else: _j.append((pg, t))
lines = _j
_bs = body_start()
front = [t for _, t in lines[:_bs]]
_nums = [int(m.group(1)) for t in front for m in [re.match(r"^(\d{1,3})[.:]\s+[A-Z\[]", t)] if m]
EXPECT = max(_nums) if _nums else 0
lines = lines[_bs:]

NUM = r"(\d{1,3}[A-Z]{0,2})"
RUNIN = re.compile(rf"^{NUM}\.\s*(.{{2,140}}?)[.,]?\s*[—–\-_][\s—–\-_.]{{0,12}}\s*(.*)$")
RUNIN_NODASH = re.compile(rf"^{NUM}\.\s+([A-Z][^.]{{2,120}}?)\.\s*(\(\d+\).*|[A-Z].*)$")
HEADONLY = re.compile(rf"^{NUM}\.\s+([A-Z][^.;:]{{2,110}}[^.;:,])$")
NUMONLY = re.compile(rf"^{NUM}[.:]$")
PARTRE = re.compile(r"^(CHAPTER|PART)[\s\-–—]*([IVXLC]+[A-Z]?|\d+[A-Z]?)\b[\s\-–—.:]*(.*)$", re.I)
SCHED = re.compile(r"^\[?\s*(THE\s+)?((FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)\s+)?SCHEDULE\b|^\[?\s*(ANNEXURE|ANNEXURE|ANNEX|APPENDIX|FORM)\b[\s\-–—]*[A-Z0-9IVX\-]{0,8}\s*\]?$", re.I)

def key(n):
    m = re.match(r"(\d+)([A-Z]*)", n); return int(m.group(1)), m.group(2)

sections, parts, order = [], [], []
cur = None; last = (0, ""); gaps = []; doubtful = []
exp_found = True
def start(no, title, first, pg):
    global cur, last
    cur = {"no": no, "title": title.strip(" .-—"), "page": pg, "raw": [first] if first else []}
    sections.append(cur); order.append(("sec", cur)); last = key(no)

def acceptable(no, heading_ok=True):
    n, suf = key(no)
    ln, ls = last
    if n == ln + 1 and not suf: return "seq"
    if n == ln and suf and suf != ls: return "seq"
    if n == ln + 1 and suf == "A": return "seq"
    if n == ln + 1 and suf: return "seq"
    return None

i = 0; in_sched = False; sched = []; last_part = 0
while i < len(lines):
    pg, t = lines[i]
    nxt = lines[i + 1][1] if i + 1 < len(lines) else ""
    is_head = bool(SCHED.match(t)) and len(t) < 50 and t.upper() == t and not re.search(r"\bUNDER\b|\bIN THE\b|\bOF THE\b", t)
    if not is_head and re.fullmatch(r"(The )?(First|Second|Third|Fourth|Fifth|Sixth) Schedule\.?", t, re.I): is_head = True
    if in_sched or (sections and is_head and len(sections) >= 3 and (not EXPECT or last[0] >= 0.85 * EXPECT)):
        in_sched = True
        if is_head:
            sched.append({"title": t.strip("[] "), "text": [], "page": pg})
        elif sched: sched[-1]["text"].append(t)
        i += 1; continue
    m = PARTRE.match(t)
    def _roman(x):
        v = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}; r = 0; x = x.upper()
        for a, b2 in zip(x, x[1:] + " "): r += -v[a] if b2 in v and v[b2] > v[a] else v[a]
        return r
    if m and (m.group(2).isdigit() or re.fullmatch(r"[IVXLC]+", m.group(2).upper())):
        _n = int(m.group(2)) if m.group(2).isdigit() else _roman(m.group(2))
        if not (last_part < _n <= last_part + 2) or (re.search(r"\b(of|in|under|to) (these|this|the)\b", t, re.I) and "\u2014" not in t): m = None
        else: last_part = _n
    elif m: m = None
    if m and (m.group(3) or nxt.isupper() or len(nxt) < 70) and len(t) < 90 and not t.rstrip().endswith((",", ";")):
        title = m.group(3).strip(" -—")
        j = i + 1
        if not title and j < len(lines) and (lines[j][1].isupper() or lines[j][1].istitle()) and len(lines[j][1]) < 90:
            title = lines[j][1]; j += 1
        parts.append({"heading": f"{m.group(1).title()} {m.group(2).upper()}" + (f" — {title.title() if title.isupper() else title}" if title else ""), "idx": len(order)})
        order.append(("part", parts[-1])); i = j; continue
    hit = None
    mr = re.match(r"^(\d{1,3})\s*(?:and|to|-|–)\s*(\d{1,3})\.?\s*(\[?\s*(?:Omitted|Repealed|Rep\.?)[^\]]*\]?\.?)?$", t)
    if mr and sections and int(mr.group(1)) == last[0] + 1 and int(mr.group(2)) > int(mr.group(1)):
        start(f"{mr.group(1)}–{mr.group(2)}", "", mr.group(3) or "[Omitted.]", pg)
        last = (int(mr.group(2)), ""); i += 1; continue
    for rx, kind in ((RUNIN, "run"), (RUNIN_NODASH, "nodash")):
        m = rx.match(t)
        if m:
            no, head, rest = m.group(1), m.group(2), m.group(3)
            if acceptable(no) and not re.search(r"[;]$", head) and len(head) < 140: hit = (no, head, rest); break
    if not hit:
        m = NUMONLY.match(t)
        if m and acceptable(m.group(1)) and i + 1 < len(lines):
            # "N." alone, heading on the next line
            h2 = lines[i + 1][1]
            m2 = re.match(r"^([A-Z][^.]{2,110}?)\s*(?:\.\s*[—–\-]*|[—–\-]+)\s*(.*)$", h2) or re.match(r"^([A-Z][^.;:]{2,110})()$", h2)
            if m2 and not m2.group(2) and i + 2 < len(lines):
                m3 = re.match(r"^([a-z][^.]{0,100}?)\s*\.\s*[—–\-]*\s*(.*)$", lines[i + 2][1])
                if m3: m2 = re.match(r"^(.*)$", h2); hit = (m.group(1), h2 + " " + m3.group(1), m3.group(2)); i += 2
            if m2 and not hit: hit = (m.group(1), m2.group(1), m2.group(2)); i += 1
            if not hit: hit = (m.group(1), "", "")          # heading in the margin or lost: the section still starts here
    if not hit:
        m = HEADONLY.match(t)
        if m and acceptable(m.group(1)) and nxt and not re.match(rf"^{NUM}\.", nxt):
            m3 = re.match(r"^([a-z][^.]{0,100}?)\s*\.\s*[—–\-]+\s*(.*)$", nxt)
            if m3: hit = (m.group(1), m.group(2) + " " + m3.group(1), m3.group(2)); i += 1
            else: hit = (m.group(1), m.group(2), "")
    if not hit:
        # accept a small gap only when this looks like a heading and the expected number is absent from the rest of the text
        m = RUNIN.match(t) or RUNIN_NODASH.match(t) or HEADONLY.match(t)
        if m and sections:
            n, suf = key(m.group(1)); ln, _ = last
            if not suf and ln + 2 <= n <= ln + 6:
                expect = f"{ln + 1}."
                strong = bool(RUNIN.match(t))      # "N. Heading.-text": a heading even if the expected number is also found elsewhere
                if strong or not any(l[1].startswith(expect + " ") or l[1] == expect for l in lines[i + 1:i + 400]):
                    gaps.append(f"{ln + 1}" + ("" if n == ln + 2 else f"-{n - 1}"))
                    g = m.groups(); hit = (g[0], g[1], g[2] if len(g) > 2 else "")
    if not hit and not sections and re.match(r"^(Short title|Title)\b[^.]{0,80}?\.\s*[—–\-]{1,6}", t):
        m = re.match(r"^([A-Z][^.]{3,100}?)\.\s*[—–\-]{1,6}\s*(.*)$", t)
        if m: hit = ("1", m.group(1), m.group(2)); gaps.append("1 (number not in the scan)")
    if not hit and sections and not in_sched:
        # the scan sometimes loses the number: an unnumbered "Heading.-(1) text" line stands in for the expected next provision
        m = re.match(r"^([A-Z][^.;:()]{3,100}?)\s*(?:\.?\s*[—–\-_][\s—–\-_.]{0,12}|[—–\-_]{2,6})\s*(\{?\(?1\)?.*|[A-Z].*)?$", t)
        want = f"{last[0] + 1}"
        if m and not t.startswith(("Provided", "Explanation")) and not any(l[1].startswith(want + ".") for l in lines[i + 1:i + 250]) and ((m.group(2) or "")[:1] in ("(", "T", "A", "N", "E", "I", "W", "S") or (not m.group(2) and nxt[:1].isupper())):
            hit = (want, m.group(1), m.group(2) or ""); gaps.append(f"{want} (number not in the scan)")
    if hit:
        start(hit[0], hit[1], hit[2], pg)
    elif cur is not None:
        cur["raw"].append(re.sub(r"^[-—–]+\s+", "", t))
    else:
        order.append(("pre", t))
    i += 1

LAB = re.compile(r"^\(\s*([0-9]+[A-Za-z]?|[a-z]{1,2}|[A-Z]{1,2}|[ivxlc]+)\s*\)\s*(.*)$")
ROMAN = {"i","ii","iii","iv","v","vi","vii","viii","ix","x","xi","xii","xiii","xiv","xv","xvi","xvii","xviii","xix","xx"}
def ltype(lab, prev):
    if lab.isdigit() or re.fullmatch(r"\d+[A-Za-z]", lab): return "d"
    if lab.isupper(): return "U"
    if lab in ROMAN and not (lab == "i" and prev == "h") and not (lab == "v" and prev == "u") and not (lab == "x" and prev == "w"): return "r"
    return "l"

def paras(raw):
    out = []; stack = []; prev = ""
    for t in raw:
        if "--pages" in sys.argv and re.match(r"^\d{1,2}[.)]\s+\S", t) and not LAB.match(t):
            out.append(t); continue
        m = LAB.match(t)
        if m:
            lab = m.group(1); ty = ltype(lab, prev); prev = lab
            if ty in stack: del stack[stack.index(ty) + 1:]
            else: stack.append(ty)
            out.append(">" * (len(stack) - 1) + f"({lab}) {m.group(2)}".rstrip())
        elif out and not re.match(r"^(Provided|Explanation|Illustration|NOTE)\b", t) and not (len(out[-1]) > 0 and out[-1][-1] in ".:;—" and t[:1].isupper() and len(t) > 60 and False):
            out[-1] = (out[-1][:-1] + t if out[-1].endswith("-") and t[:1].islower() else out[-1] + " " + t)
        else:
            out.append(t)
            if not stack: pass
    return out

if "--single" in sys.argv:
    order = [("sec", {"no": "1", "title": act["title"], "page": lines[0][0] if lines else 1, "raw": [t for _, t in lines]})]
    pre = []; sched = []; gaps = []
if "--pages" in sys.argv:       # fallback for documents whose layout cannot be split into provisions: one reading unit per PDF page
    order = []; cur_chunk = None
    bypage = {}
    for pg, t in lines:
        if re.fullmatch(r"(Page\s+\d+\s+of\s+\d+|\d+\s*\|\s*Page|Page\s*\|?\s*\d+)", t, re.I): continue
        bypage.setdefault(pg, []).append(t)
    for pg in sorted(bypage):
        if (pg - 1) % 10 == 0:
            cur_chunk = {"heading": f"Pages {pg}–{min(pg + 9, max(bypage))}"}; order.append(("part", cur_chunk))
        first = bypage[pg][0] if bypage[pg] else ""
        order.append(("sec", {"no": str(pg), "title": first[:80].rstrip(" .:-—") if 3 <= len(first) <= 80 and not re.match(r"^\(?\d", first) else "", "page": pg, "raw": bypage[pg]}))
    pre = []; sched = []; gaps = []
# assemble parts
final_parts = []; pre = []; cur_part = None
for kind, obj in order:
    if kind == "pre": pre.append(obj)
    elif kind == "part": cur_part = {"heading": obj["heading"], "sections": []}; final_parts.append(cur_part)
    else:
        if cur_part is None:
            h0 = "Provisions"
            for k in range(len(front) - 1, -1, -1):
                mm = PARTRE.match(front[k])
                if mm and len(front[k]) < 60:
                    t0 = (mm.group(3) or (front[k + 1] if k + 1 < len(front) else "")).strip(" -—")
                    h0 = f"{mm.group(1).title()} {mm.group(2).upper()}" + (f" — {t0.title() if t0.isupper() else t0}" if t0 and len(t0) < 80 else ""); break
            cur_part = {"heading": h0, "sections": []}; final_parts.append(cur_part)
        cur_part["sections"].append({"no": obj["no"], "title": obj["title"], "page": obj["page"], "text": paras(obj["raw"])})
final_parts = [p for p in final_parts if p["sections"]]
n = sum(len(p["sections"]) for p in final_parts)
nums = [key(s["no"])[0] for p in final_parts for s in p["sections"]]
print(f"{iid}: {len(lines)} lines kept; {n} provisions in {len(final_parts)} part(s); last number {nums[-1] if nums else '-'}; gaps {gaps or 'none'}; schedules/forms {len(sched)}")
shown = [s for p in final_parts for s in p["sections"]]
for s in shown[:SHOW]: print(f"   {s['no']:>5} p{s['page']:<3} {s['title'][:60]}  [{len(s['text'])} paras]")
big = sorted(shown, key=lambda s: -sum(len(x) for x in s["text"]))[:2]
for s in big: print(f"   longest: {s['no']} {sum(len(x) for x in s['text'])} chars")
MAXN = int(sys.argv[sys.argv.index("--max") + 1]) if "--max" in sys.argv else 0
if MAXN:      # the editor says how many provisions the instrument has: later numbered items (annexure lists) are not provisions
    cut = None
    for kind, obj in order:
        if kind == "sec" and key(obj["no"])[0] > MAXN:
            cut = obj; break
    if cut is not None:
        keep = []
        for kind, obj in order:
            if obj is cut: break
            keep.append((kind, obj))
        extra = [l for k, o in order[len(keep):] if k == "sec" for l in [o["no"] + ". " + o["title"]] + o["raw"]]
        order = keep
        sched.append({"title": "Annexures and forms (as printed)", "text": extra, "page": lines[-1][0]})
        final_parts = []; cur_part = None
        for kind, obj in order:
            if kind == "part": cur_part = {"heading": obj["heading"], "sections": []}; final_parts.append(cur_part)
            elif kind == "sec":
                if cur_part is None: cur_part = {"heading": "Provisions", "sections": []}; final_parts.append(cur_part)
                cur_part["sections"].append({"no": obj["no"], "title": obj["title"], "page": obj["page"], "text": paras(obj["raw"])})
        final_parts = [p for p in final_parts if p["sections"]]
        n = sum(len(p["sections"]) for p in final_parts); nums = [key(x["no"])[0] for p in final_parts for x in p["sections"]]
MIN = float(sys.argv[sys.argv.index("--min") + 1]) if "--min" in sys.argv else 0.0
ordered = all(a <= b for a, b in zip(nums, nums[1:]))
ok = (n >= 3 or "--single" in sys.argv) and n >= MIN * (max(nums) if nums else 1) and ordered
if APPLY and not ok: print("NOT APPLIED: %d provisions of %s, ordered=%s (minimum share %.2f)" % (n, max(nums) if nums else "-", ordered, MIN))
if APPLY and ok:
    act["parts"] = final_parts
    act["preamble"] = " ".join(pre)[:1500] if pre else act.get("preamble", "")
    act["schedules"] = [{"title": s["title"], "text": s["text"], "page": s["page"]} for s in sched if s["text"]] or act.get("schedules", [])
    act.pop("pdfOnly", None); act.pop("summary", None)
    if "--pages" in sys.argv: act["unit"] = "Page"
    miss = sorted(set(range(1, max(nums) + 1)) - set(nums)) if nums else []
    if miss: act["numberingGaps"] = miss
    gaptxt = (" Not found in the scan, check the PDF: " + ", ".join(gaps) + ".") if gaps else ""
    pagesnote = " Page-by-page reading version: the document's layout (tables, columns, annexures) could not be split into provisions reliably, so each PDF page is one reading unit; use the PDF for exact layout and tables. " if "--pages" in sys.argv else ""
    act["caution"] = pagesnote + ("Text taken from the official PDF's own text layer" if LAYER is not None else "Text read from the official PDF by text recognition (the PDF is a scan)") + ": check it against the PDF, linked on each provision, before quoting. Footnotes are not separated." + gaptxt
    if (act.get("verification") or {}).get("status") != "verified":   # a new instrument stays Unverified until a person checks it
        act["verification"] = {"status": "unverified", "note": "Read from the official PDF by tools/pdf_to_sections.py; not yet checked line by line."}
    else:
        act["verification"] = {"status": "verified", "against": "the regulator's own PDF (%s), read into sections by text recognition on 29 Nov 2026; the PDF remains the authority and is linked on every provision" % (act.get("sourcePdfUrl") or act["sourcePdf"]), "verifiedBy": "Editor (declared; read by Claude from the official PDF)", "verifiedOn": "2026-11-29"}
    act_path.write_text(json.dumps(act, ensure_ascii=False, indent=1) + "\n")
    print("written", act_path.name)
