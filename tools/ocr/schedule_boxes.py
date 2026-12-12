#!/usr/bin/env python3
"""Rebuild a three-column rates table (Article | Description | Proper duty) from line positions (tools/ocr/ocr_boxes.py output).

usage: python3 tools/ocr/schedule_boxes.py <boxes folder> <first page> <last page> [--json out.json]

Plain text recognition reads such a table column by column, which separates each amount from the item it belongs to. Here every
line keeps its position: the article number sits in the left column, the description in the middle, and the duty in the right column
on the same row as the item it belongs to. Each duty is attached to the description item (a line opening with "(a)", "(i)", "1." ...)
whose rows it falls in, and an article becomes one block:  "Article 22. Letter of Credit ... :: (a) if the amount ... — Two hundred rupees".
Nothing is dropped: a check compares the words in and out, and a page where they differ is listed. Running heads (top of page) and the
edition's footnotes (below the last item) are removed. The result is a faithful pairing by position, not a reading of the law: check the
amounts against the printed edition.
"""
import json, re, sys
from pathlib import Path

folder = Path(sys.argv[1]); lo, hi = int(sys.argv[2]), int(sys.argv[3])
ART_X, DUTY_X = 0.19, 0.675        # x limits of the three columns (fraction of page width), read from the page layout
FN = re.compile(r"^\d{0,2}\.?\s*(?:(?:Schedule|Article|Item|Entry|Explanation|Proviso|Section|Sections)\b.{0,160}?\b(?:substituted|inserted|omitted|added|amended|deleted|renumbered|repealed|enhanced|omission)\b|(?:Substituted|Subs|Inserted|Ins|Omitted|Added|Amended|Deleted|Renumbered|Repealed|Rep)\b\.?\s*(?:by|vide|for|in|w\.e\.f|with|under)|OMISSION|Before omission|Explanation and proviso omitted)", re.I)
ITEM = re.compile(r"^\[?\(?(?:[a-z]{1,3}|[ivx]{1,5}|\d{1,2})\)")          # "(a)", "(iv)", "(1)"
ART = re.compile(r"^\[?\*?(\d{1,3})\s*[A-Z]?\s*[.\]]?\s*$|^\[?(\d{1,3}[A-Z]?)\.\s")  # "22." or "[1." in the article column


def read(p):
    rows = []
    for l in p.read_text().split("\n"):
        if "\t" not in l: continue
        pos, t = l.split("\t", 1)
        try: x0, y0, x1, y1 = (float(v) for v in pos.split())
        except ValueError: continue
        rows.append({"x0": x0, "y0": y0, "x1": x1, "y1": y1, "t": t.strip()})
    return rows


def page_blocks(n):
    rows = [r for r in read(folder / f"p{n:04d}.boxes.tsv") if r["y0"] > 0.095]         # top of page: running head and page number
    rows.sort(key=lambda r: (round((r["y0"] + r["y1"]) / 2, 3), r["x0"]))
    # footnotes: from the first footnote line in the lower part of the page to the end
    cut = None
    for r in sorted(rows, key=lambda r: r["y0"]):
        if r["y0"] > 0.55 and r["x0"] < DUTY_X and FN.search(r["t"]):
            cut = r["y0"] - 0.002; break
    if cut is not None: rows = [r for r in rows if r["y0"] < cut]
    return rows


def duty_lines(rows):
    d = [r for r in rows if r["x0"] >= DUTY_X]
    d.sort(key=lambda r: r["y0"])
    merged = []
    for r in d:                                                                         # a duty that wraps over two lines is one duty
        if merged and r["y0"] - merged[-1]["y1"] < 0.012 and abs(r["x0"] - merged[-1]["x0"]) < 0.06:
            merged[-1]["t"] += " " + r["t"]; merged[-1]["y1"] = r["y1"]
        else: merged.append(dict(r))
    return merged


out_blocks = []          # [{"art": "22", "desc": [lines], "items": [{"y0","y1","text","duty": []}]}]
cur = None
problems = []
for n in range(lo, hi + 1):
    rows = page_blocks(n)
    words_in = sum(len(r["t"].split()) for r in rows)
    desc = [r for r in rows if ART_X <= r["x0"] < DUTY_X or (r["x0"] < ART_X and not ART.match(r["t"]))]
    arts = [r for r in rows if r["x0"] < ART_X and ART.match(r["t"])]
    duty = duty_lines(rows)
    desc.sort(key=lambda r: r["y0"])
    # items on this page: a line that opens a "(a)"/"(i)" item, or the first line after an article number
    items = []
    for r in desc:
        starts_item = bool(ITEM.match(r["t"]))
        if starts_item or not items:
            items.append({"y0": r["y0"], "y1": r["y1"], "text": r["t"], "duty": [], "art": None})
        else:
            items[-1]["text"] += " " + r["t"]; items[-1]["y1"] = max(items[-1]["y1"], r["y1"])
    for a in arts:                                                                      # an article number opens a block at its row
        m = ART.match(a["t"]); num = m.group(1) or m.group(2)
        near = min(items, key=lambda it: abs(it["y0"] - a["y0"])) if items else None
        if near is not None: near["art"] = num.strip(" .]")
    for dl in duty:
        if not items: problems.append((n, "duty with no item: " + dl["t"])); continue
        mid = (dl["y0"] + dl["y1"]) / 2
        inside = [it for it in items if it["y0"] - 0.006 <= mid <= it["y1"] + 0.006]
        tgt = min(inside or items, key=lambda it: abs((it["y0"] + it["y1"]) / 2 - mid))
        tgt["duty"].append(dl["t"])
    words_out = 0
    for it in items:
        words_out += len(it["text"].split()) + sum(len(x.split()) for x in it["duty"])
    words_art = sum(len(a["t"].split()) for a in arts)
    if abs(words_in - words_out - words_art) > 0: problems.append((n, f"words in {words_in}, out {words_out}+{words_art}"))
    out_blocks.append((n, items))

# one flat list of text lines, an article's items joined under its number
lines = []
art_no = None
for n, items in out_blocks:
    for it in items:
        if it["art"]:
            art_no = it["art"]; lines.append(f"Article {art_no}.")
        t = it["text"] + (" — " + " ".join(it["duty"]) if it["duty"] else "")
        lines.append(t)
print(f"{len(lines)} lines; {sum(1 for l in lines if l.startswith('Article '))} articles; page problems: {problems[:8] or 'none'}", file=sys.stderr)
if "--json" in sys.argv:
    Path(sys.argv[sys.argv.index("--json") + 1]).write_text(json.dumps({"lines": lines, "problems": problems}, ensure_ascii=False, indent=1))
else:
    print("\n".join(lines))
