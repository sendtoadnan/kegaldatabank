#!/usr/bin/env python3
"""Show table-dominant schedules as real tables (inline text) instead of a bare PDF link, words taken from the official PDF.

usage: python3 tools/schedule_tables.py [--apply] [--refresh] [--min 0.6] [--span 12] [--err 0.01] [id ...]   (--refresh redoes schedules this tool converted before)
For each schedule that is a PDF page link (schedules[].page, no text), read its PDF pages (first page to the page before the
next schedule). The schedule is converted when ruled tables hold at least --min (default 0.6) of the words on those pages,
it spans at most 12 pages, and the words of the rows plus the text around them match the page's words (page margins
excluded) to within 1%. Forms and boxed annexures stay PDF links. `page` stays, so the schedule keeps its "PDF p.N" link.
After --apply: python3 scripts/extract_schedule_text.py <id> (no double search hits), npm run build, make_vectors, npm test.
"""
import fitz, json, re, sys
from collections import Counter
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from pdf_tables import find_tables, row_strings

ROOT = Path(__file__).resolve().parent.parent
W = lambda s: re.findall(r"[^\W_]+", s.lower())
APPLY = "--apply" in sys.argv
REFRESH = "--refresh" in sys.argv
TEXTONLY = "--text" in sys.argv        # also convert schedules without tables (plain text), when no page has lines side by side
arg = lambda k, d: float(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d
MIN, SPAN, ERR = arg("--min", 0.6), int(arg("--span", 12)), arg("--err", 0.01)
WHY = "--why" in sys.argv                # count why schedules are not converted
REASONS = Counter()
ids = [a for a in sys.argv[1:] if not a.startswith("--") and not re.fullmatch(r"[\d.]+", a)]


NORM = lambda t: re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", t.lower())).strip()


def heading_y(pg, title):
    """y of the line where this schedule starts on its first page (title or its first words), or None."""
    want = {re.sub(r"^the ", "", w) for w in (NORM(title), NORM(re.sub(r"^form\s+", "", title, flags=re.I)), NORM(title.split("—")[0]))} - {""}
    for b in pg.get_text("dict")["blocks"]:
        if b.get("type") != 0: continue
        for ln in b["lines"]:
            t = re.sub(r"^the ", "", NORM("".join(s["text"] for s in ln["spans"]))); t2 = re.sub(r"^\d+ ", "", t)
            if any(t.startswith(w) or t2.startswith(w) for w in want): return ln["bbox"][1] - 1
    return None


def furniture(txt, y0, y1, H):
    """Page numbers, "Page 3 of 52" and running heads ending in a rule of underscores are not law text."""
    t = txt.strip()
    if re.fullmatch(r"\d{1,4}", t) and (y1 > 0.9 * H or y0 < 0.08 * H): return True
    if re.fullmatch(r"(?i)page\s+\d+\s+of\s+\d+", t): return True
    return bool(re.search(r"_{6,}", t)) and y1 < 0.12 * H and len(t.split()) <= 12


def side_by_side(pg, ymin=0, tabs=()):
    """Number of pairs of text lines standing next to each other (columns, or tables without ruled lines): reading order is unsafe."""
    H = pg.rect.height; L = []
    for b in pg.get_text("dict")["blocks"]:
        if b.get("type") != 0: continue
        for ln in b["lines"]:
            t = "".join(s["text"] for s in ln["spans"]).strip(); x0, y0, x1, y1 = ln["bbox"]
            if t and not (y1 < 0.055 * H or y0 > 0.945 * H or y0 < ymin) and len(t) > 2 \
               and not any(q["x0"] - 2 <= x0 and x1 <= q["x1"] + 2 and q["y0"] - 2 <= y0 and y1 <= q["y1"] + 2 for q in tabs): L.append((x0, y0, x1, y1))
    n = 0
    for i, a in enumerate(L):
        for b in L[i + 1:]:
            ov = min(a[3], b[3]) - max(a[1], b[1])
            if ov > 0.5 * min(a[3] - a[1], b[3] - b[1]) and (b[0] - a[2] > 25 or a[0] - b[2] > 25): n += 1
    return n


def compact(rows):
    """Merged cells leave gaps that put header and data cells in different columns. When most rows have the same number of
    filled cells (k >= 2) and the table is wider than k, close the gaps in those rows so each column lines up."""
    from collections import Counter as C
    fill = [sum(1 for c in r if c) for r in rows]
    k, n = C(f for f in fill if f >= 2).most_common(1)[0] if any(f >= 2 for f in fill) else (0, 0)
    if not k or n < 0.7 * len(rows) or max(len(r) for r in rows) <= k: return rows
    return [[c for c in r if c] if f == k else r for r, f in zip(rows, fill)]


def page_items(pg, ymin=0):
    """Paragraphs and tables of one page in reading order, margins excluded: [(y, 'p'|'t', payload)]"""
    H = pg.rect.height
    tabs = find_tables(pg, strict=True)
    inside = lambda b: any(t["x0"] - 2 <= b[0] and b[2] <= t["x1"] + 2 and t["y0"] - 2 <= b[1] and b[3] <= t["y1"] + 2 for t in tabs)
    items = [(t["y0"], "t", row_strings(compact(t["rows"]))) for t in tabs]
    paras = []
    for b in pg.get_text("dict")["blocks"]:
        if b.get("type") != 0 or inside(b["bbox"]): continue
        for ln in b["lines"]:
            txt = re.sub(r"\s+", " ", "".join(s["text"] for s in ln["spans"])).strip()
            if not txt or inside(ln["bbox"]) or furniture(txt, ln["bbox"][1], ln["bbox"][3], H): continue
            y0, y1 = ln["bbox"][1], ln["bbox"][3]
            if y1 < 0.055 * H or y0 > 0.945 * H or y0 < ymin: continue                       # running head, page number, footer
            paras.append((y0, y1, txt))
    paras.sort()
    cur = None
    for y0, y1, txt in paras:
        if cur and y0 - cur[1] < 0.9 * (y1 - y0) + 2 and not re.match(r"^(\(\w{1,4}\)|\w{1,4}[.)]\s|\d{1,3}\.)", txt):
            cur[1] = y1; cur[2] += " " + txt
        else:
            if cur: items.append((cur[0], "p", [cur[2]]))
            cur = [y0, y1, txt]
    if cur: items.append((cur[0], "p", [cur[2]]))
    items.sort(key=lambda i: i[0])
    return items, tabs


def page_words(pg, ymin=0):
    H = pg.rect.height
    return Counter(w for b in pg.get_text("dict")["blocks"] if b.get("type") == 0 for ln in b["lines"] if not furniture("".join(s["text"] for s in ln["spans"]), ln["bbox"][1], ln["bbox"][3], H)
                   if not (ln["bbox"][3] < 0.055 * H or ln["bbox"][1] > 0.945 * H or ln["bbox"][1] < ymin) for w in W("".join(s["text"] for s in ln["spans"])))


def convert(doc, start, end, title=""):
    got, want, tw, paras = Counter(), Counter(), 0, []
    for n in range(start, end + 1):
        pg = doc[n - 1]; ymin = 0
        if n == start and title:
            ymin = heading_y(pg, title)
            if ymin is None: REASONS["heading not found"] += 1; print("   heading?", title[:60], "p", start); return paras, 0, 1                       # cannot tell where the schedule starts on its page
        items, tabs = page_items(pg, ymin); want += page_words(pg, ymin)
        if TEXTONLY and side_by_side(pg, ymin, tabs) > 2: REASONS["side-by-side text"] += 1; return paras, 0, 1
        for _, kind, rows in items:
            if kind == "t":                       # a row with a cell over 50 words is a layout box holding text, not table cells: keep it as a paragraph
                rows = [(re.sub(r"\s+", " ", " ".join(c for c in r.lstrip("|!").split("|") if c))
                         if any(len(W(c)) > 50 for c in r.lstrip("|!").split("|")) else r) for r in rows]
            if kind == "t":                       # tables with multi-level headers or ragged rows would put figures under the wrong heading
                lens = [len(r.lstrip("|!").split("|")) for r in rows if r.startswith("|")]; lens = [n for n in lens if n > 1]
                if lens and Counter(lens).most_common(1)[0][1] < 0.8 * len(lens): REASONS["ragged table"] += 1; return paras, 0, 1
            for r in rows: got.update(W(r))
            if kind == "t": tw += sum(len(W(r)) for r in rows if r.startswith("|"))
            paras += rows
    total = sum(want.values()) or 1
    miss = sum((want - got).values()) + sum((got - want).values())
    return paras, tw / total, miss / total


def main():
    man = json.loads((ROOT / "sources/manifest.json").read_text()); man = man if isinstance(man, list) else man.get("instruments", list(man.values()))
    tot = 0
    for x in man:
        if ids and x["id"] not in ids: continue
        f = ROOT / "data/acts" / f"{x['id']}.json"; pdf = ROOT / "sources/pdf" / (x.get("file") or "")
        if not f.exists() or not x.get("file") or not pdf.exists(): continue
        raw = f.read_text(); act = json.loads(raw); sch = act.get("schedules") or []
        if not sch or any(s.get("pdf") for s in sch): continue
        doc = fitz.open(pdf); n = len(doc)
        starts = sorted({int(s["page"]) for s in sch if str(s.get("page", "")).isdigit()})   # (several schedules on one page: left as PDF links)
        done = 0; changed = False
        for s in sch:
            if REFRESH and s.get("text") and s.get("page"): s.pop("text"); changed = True      # redo what this tool made earlier (only it writes text together with a page)
            if s.get("text") or not str(s.get("page", "")).isdigit(): continue
            a = int(s["page"]); later = [p for p in starts if p > a]; b = min((later[0] - 1) if later else n, n); b = max(a, b)
            if re.match(r"(?i)(form|annex)\b", s["title"]):
                if WHY: REASONS["form/annex title"] += 1
                continue                   # returns and statements to fill in: keep the PDF
            if b - a + 1 > SPAN or sum(1 for q in sch if str(q.get("page", "")) == str(a)) > 1:
                if WHY: REASONS["too long" if b - a + 1 > SPAN else "shares start page"] += 1
                continue
            try: paras, share, err = convert(doc, a, b, s["title"])
            except Exception as e: continue
            blanks = sum(1 for p in paras if re.search(r"_{4,}|\.{6,}|…{3,}", p))
            if blanks >= 6 or (blanks and len(paras) <= 12):
                if WHY: REASONS["fill-in form"] += 1
                continue                                         # a form to be filled in: keep the PDF
            if err <= ERR and ((share >= MIN and any(p.startswith("|") for p in paras)) or (TEXTONLY and not any(p.startswith("|") for p in paras) and len(paras) >= 3 and re.search(r"(?i)schedule", s["title"]) and max(len(p.split()) for p in paras) <= 160)):
                s["text"] = paras; done += 1; print("   +", s["title"][:40], f"p{a}-{b}", len(paras), "paras")
        if done or changed:
            tot += done; print(f"{x['id']}: {done} of {len(sch)} schedules converted")
            if APPLY: f.write_text(json.dumps(act, ensure_ascii=False, indent=1 if raw.startswith('{\n "') else 2) + ("\n" if raw.endswith("\n") else ""))
    if WHY: print(dict(REASONS))
    print(tot, "schedules converted" + ("" if APPLY else " (dry run)"))

main()
