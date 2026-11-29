#!/usr/bin/env python3
"""Find provisions whose number the scan lost (numberingGaps) inside the provision above them, and split them out.

usage: python3 tools/fill_gaps.py <id> [--apply]      (or: --all)
The text of a provision whose number was missing was kept inside the previous provision (pdf_to_sections.py never drops text). For each gap
number N this looks, inside the provision that precedes it, for
  (a) a paragraph that starts with "N." or "N " (the number was read but not recognised as a heading),
  (b) a paragraph that reads "[Omitted]" / "Repealed" together with N, or
  (c) exactly one unnumbered heading-like paragraph ("Heading.-(1) ..." or "Heading-") when exactly one gap lies before the next provision.
Only these are split; anything else stays listed in numberingGaps and in the caution. Page numbers of split provisions are those of the provision they were
inside (their text sits there in the PDF).
"""
import json, re, sys, glob
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
APPLY = "--apply" in sys.argv
ids = [Path(f).stem for f in sorted(glob.glob(str(ROOT / "data/acts/*.json"))) if "read into" in open(f).read()] if "--all" in sys.argv else [a for a in sys.argv[1:] if not a.startswith("--")]
HEAD = re.compile(r"^(?:>*)([A-Z][^.;:()]{3,100}?)\s*(?:\.\s*)?[—–\-_]{1,6}\s*(.*)$")
total = 0
for iid in ids:
    path = ROOT / "data/acts" / f"{iid}.json"
    a = json.loads(path.read_text())
    gaps = list(a.get("numberingGaps") or [])
    if not gaps or a.get("unit") == "Page": continue
    secs = [(p, s) for p in a["parts"] for s in p["sections"]]
    done = []
    for g in sorted(gaps, reverse=True):
        # the provision just before the gap
        prev = None
        for p, s in secs:
            n = int(re.match(r"\d+", s["no"]).group(0)) if re.match(r"\d+", s["no"]) else 0
            if n < g: prev = (p, s)
        if not prev: continue
        p, s = prev
        hit = None
        for k, t in enumerate(s["text"]):
            if k == 0: continue
            m = re.match(rf"^>*{g}[.:]?\s+(.*)$", t)
            if m and not re.match(r"^\(", m.group(1)) :
                hit = (k, "a", m.group(1)); break
        if hit is None:
            cands = [(k, t) for k, t in enumerate(s["text"]) if k > 0 and HEAD.match(t) and not t.startswith(("Provided", "Explanation", ">", "(")) and len(t) < 400]
            if len(cands) == 1 and sum(1 for x in gaps if x > int(re.match(r"\d+", s["no"]).group(0)) and x < 10**6) >= 1:
                hit = (cands[0][0], "c", cands[0][1])
        if hit is None:
            # (d) the heading sits inside a paragraph (the line was joined to the one above it)
            emb = []
            for k, t in enumerate(s["text"]):
                for m in re.finditer(r"(?:(?<=[.;:] )|^)([0-9A-Za-z]{1,3})\.\s+([A-Z][^.:;]{3,200}?)\.\s*[—–\-]{1,3}\s*", t):
                    if m.start() == 0 and k == 0: continue
                    # the label is the missing number, or the number as the scan misread it ("Sl." / "St." for 51)
                    lab = "".join({"S": "5", "s": "5", "l": "1", "I": "1", "t": "1", "O": "0", "o": "0", "B": "8", "Z": "2", "z": "2"}.get(c, c) for c in m.group(1))
                    if lab == str(g): emb.append((k, m))
            if len(emb) == 1: hit = (emb[0][0], "d", emb[0][1])
        print(f"{iid}: gap {g} after {s['no']}: ", "no candidate" if hit is None else f"split at paragraph {hit[0]} ({hit[1]}): {(hit[2] if isinstance(hit[2], str) else hit[2].group(0))[:70]!r}")
        if hit is None: continue
        k, kind, _ = hit
        if kind == "d":
            mm = hit[2]; para = s["text"][k]
            before, after = para[:mm.start()].rstrip(), para[mm.end():]
            title = mm.group(2).strip(" .—-")
            new = {"no": str(g), "title": title, "page": s["page"], "text": ([after] if after else []) + s["text"][k + 1:] or ["[Not read: see the PDF.]"]}
            s["text"] = s["text"][:k] + ([before] if before else [])
            p["sections"].insert(p["sections"].index(s) + 1, new)
            secs = [(pp, ss) for pp in a["parts"] for ss in pp["sections"]]
            done.append(g); total += 1; continue
        first = s["text"][k]
        if kind == "a": body = re.sub(rf"^>*{g}[.:]?\s+", "", first)
        else: body = first
        m = HEAD.match(body)
        title, rest = (m.group(1).strip(" .—-"), m.group(2)) if m else ("", body)
        new = {"no": str(g), "title": title, "page": s["page"], "text": ([rest] if rest else []) + s["text"][k + 1:] or ["[Not read: see the PDF.]"]}
        s["text"] = s["text"][:k]
        p["sections"].insert(p["sections"].index(s) + 1, new)
        secs = [(pp, ss) for pp in a["parts"] for ss in pp["sections"]]
        done.append(g); total += 1
    if APPLY and done:
        a["numberingGaps"] = [g for g in gaps if g not in done] or None
        if a["numberingGaps"] is None: a.pop("numberingGaps")
        left = a.get("numberingGaps") or []
        a["caution"] = re.sub(r" Not found in the scan.*$", "", a.get("caution", "")) + ((" Not found in the scan (check the PDF): " + ", ".join(map(str, left)) + ".") if left else "")
        path.write_text(json.dumps(a, ensure_ascii=False, indent=1) + "\n")
        print(f"   written: {len(done)} provision(s) split out")
print("split out:", total)
