#!/usr/bin/env python3
"""Read a text-layer PDF whose numbers and headings are not in bold into provisions (used for the Audit Oversight Board's Conduct of
Business Regulations and the ICAP / ICMAP AML/CFT Regulations, 17 Dec 2026).

usage: python3 tools/plain_regs_to_sections.py <instrument id> [--apply] [--skip-pages 1]

Two layouts are read:
  "N. Heading.- (1) text"            (Gazette style: heading and text on one line)
  "Heading" line, then "N. text"      (heading on its own line above the number)
A provision must carry the next number in sequence (or a lettered one such as 4A); a number that is missing is reported, never invented.
Wording is not changed: lines are joined as printed. Paragraph marks: "(a)" starts a paragraph, "(i)" is indented once, "(A)" twice.
Without --apply nothing is written. The result stays Unverified; the PDF is linked on each provision."""
import json, re, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
iid = next(a for a in sys.argv[1:] if not a.startswith("--") and not a.isdigit())
apply = "--apply" in sys.argv
skip = int(sys.argv[sys.argv.index("--skip-pages") + 1]) if "--skip-pages" in sys.argv else 0
act_p = ROOT / f"data/acts/{iid}.json"
act = json.load(open(act_p))
pdf = ROOT / "sources/pdf" / act["sourcePdf"]
doc = fitz.open(pdf)

# lines with their page, page furniture dropped
lines = []
for pno, page in enumerate(doc, 1):
    if pno <= skip:
        continue
    for ln in page.get_text().splitlines():
        t = ln.strip()
        if re.fullmatch(r"(Page\s+)?\d+(\s+of\s+\d+)?", t):
            continue
        lines.append((pno, t))

# a number or "(2)" alone on a line takes the next line with it; footnotes ("1 S.R.O. 706(I)/2017 is further amended ...") are left out
merged, i = [], 0
FOOT = re.compile(r"^\d{1,2}\s+(S\.R\.O|Inserted|Substituted|Omitted|Added|Deleted|Amended|Re-numbered|Renumbered|Words|The words)")
in_foot = False
while i < len(lines):
    pno, t = lines[i]
    if not t:
        in_foot = False
    if FOOT.match(t):
        in_foot = True
    if in_foot:
        i += 1
        continue
    if re.fullmatch(r"(\d+[A-Z]?\.|\(\d+[A-Z]?\)|\([a-z]{1,4}\))", t):
        j = i + 1
        while j < len(lines) and not lines[j][1]:
            j += 1
        if j < len(lines):
            t = t + " " + lines[j][1]
            i = j
    merged.append((pno, t))
    i += 1
lines = merged

NUM = re.compile(r"^(\d+[A-Z]?)\.\s*(.*)$")


def next_ok(prev, cur):
    pn = int(re.match(r"\d+", prev).group()) if prev else 0
    m = re.match(r"(\d+)([A-Z]?)$", cur)
    if not m:
        return False
    n, l = int(m.group(1)), m.group(2)
    return (n == pn + 1 and not l) or (prev and n == pn and l and (not re.search(r"[A-Z]$", prev) or l > prev[-1]))


provs = []  # dicts: no, title, page, body lines
prev = ""
heading = None  # an unnumbered line that stood alone after a blank line
blank_before = True
cur = None
for pno, t in lines:
    if not t:
        blank_before = True
        continue
    m = NUM.match(t)
    if not (m and next_ok(prev, m.group(1))):
        # a footnote number printed against the figure ("815. Representation ...") sticks to it: drop one leading digit if that is the next number
        m2 = re.match(r"^\d(\d+[A-Z]?)\.\s+(.*)$", t)
        if m2 and next_ok(prev, m2.group(1)):
            m = m2
    if m and next_ok(prev, m.group(1)) and len(t) > len(m.group(1)) + 1:
        no, rest = m.group(1), m.group(2)
        title, body = "", rest
        g = re.match(r"^(.{3,160}?)\.\s?[-–—]\s*(.*)$", rest)
        if g and not rest.startswith("("):
            title, body = g.group(1).strip(), g.group(2)
        elif heading and heading[1] and not heading[2]:
            title = heading[0]
        cur = {"no": no, "title": title, "page": pno, "body": [body] if body else []}
        provs.append(cur)
        prev = no
        heading = None
        blank_before = False
        continue
    # a short line after a blank that does not end like a sentence may be the heading of the next provision
    if blank_before and len(t) < 110 and not t.endswith((";", ",", ":")) and not t.startswith("("):
        heading = (t, True, False)
    else:
        heading = None
    if cur is not None:
        cur["body"].append(t)
    blank_before = False

# a heading line was swallowed by the provision above it: take it back off the end of that provision
for i in range(1, len(provs)):
    p, q = provs[i - 1], provs[i]
    if q["title"] and not q["title"].startswith("@") and p["body"] and p["body"][-1].strip() == q["title"] and not re.search(r"\.\s?[-–—]", q["title"]):
        p["body"].pop()

# a heading that wraps onto a second line ("14. Indemnity of the Board, Chairman, Members and / Employees.-(1) ...")
for p in provs:
    if not p["title"] and p["body"]:
        j = " ".join(p["body"][:3])
        g = re.match(r"^([^.()]{3,200}?)\.\s?[-–—]\s*(.*)$", j)
        if g:
            p["title"] = g.group(1).strip()
            p["body"] = [g.group(2)] + p["body"][3:]

PARA = re.compile(r"^\(([a-zA-Z]{1,4}|\d+)\)\s")
ROMAN = re.compile(r"^\((i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii)\)$")


def paragraphs(body):
    out = []
    for t in body:
        if not t:
            continue
        m = PARA.match(t)
        if m or not out:
            tag = m.group(1) if m else ""
            lvl = 0
            if tag and ROMAN.match("(" + tag + ")") and not (tag == "i" and out and out[-1].startswith("(h")):
                lvl = 1
            elif tag.isalpha() and tag.isupper():
                lvl = 2
            out.append((">" * lvl) + t)
        else:
            out[-1] = out[-1] + " " + t
    return out


# a schedule printed after the last provision goes into `schedules`, not into that provision
sched = None
if provs:
    b = provs[-1]["body"]
    for k, t in enumerate(b):
        if re.match(r"^(schedule|annexure)\b", t, re.I):
            sched = {"title": (t + " — " + b[k + 1]) if k + 1 < len(b) and b[k + 1].isupper() else t, "rest": b[k + 2 if k + 1 < len(b) and b[k + 1].isupper() else k + 1 :], "page": None}
            provs[-1]["body"] = b[:k]
            break

nos = [p["no"] for p in provs]
last = int(re.match(r"\d+", nos[-1]).group()) if nos else 0
have = {int(re.match(r"\d+", n).group()) for n in nos}
missing = [n for n in range(1, last + 1) if n not in have]
print(f"{iid}: {len(provs)} provisions, last number {last}, missing {missing}")
for p in provs[:6] + provs[-2:]:
    print(f"  {p['no']:>4} p{p['page']:<3} [{p['title'][:50]}] {' '.join(p['body'])[:70]}")
if apply:
    sections = [{"no": p["no"], "title": p["title"], "page": p["page"], "text": paragraphs(p["body"])} for p in provs]
    act["parts"] = [{"heading": "Provisions", "sections": sections}]
    if sched:
        act["schedules"] = [{"title": sched["title"], "text": paragraphs(sched["rest"]), "page": 8}]
    act["numberingGaps"] = missing
    for k in ("pdfOnly", "preamble"):
        act.pop(k, None)
    cau = "Text taken from the official PDF's own text layer, read by tools/plain_regs_to_sections.py (numbers and headings are not in bold in this PDF): check it against the PDF, linked on each provision, before quoting. Footnotes are not separated."
    if missing:
        cau += " Not found in the PDF, check it: " + ", ".join(map(str, missing)) + "."
    act["caution"] = cau
    json.dump(act, open(act_p, "w"), ensure_ascii=False, indent=1)
    open(act_p, "a").write("\n")
    print("written")
