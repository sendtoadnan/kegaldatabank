#!/usr/bin/env python3
"""Say what a form, annexure, schedule or appendix with no printed name is for, from the instrument's own text.

usage: python3 tools/forms_purpose.py [<id> ...] [--apply]

Steps 3 and 4 of docs/FORMS_NAMING_STRATEGY.md, for items that show only their label (no `name`):
  3. a fee schedule that pairs each fee with a form number (Trade Marks Rules, First Schedule: "On notice of
     opposition under section 28(2) … 3000/- TM-5") gives the description printed next to the form's number;
  4. otherwise the provision that prescribes the form or refers to the schedule ("… shall be made in Form VI",
     "goods specified in the Fifth Schedule") gives its own heading and number.
The result is stored as `purpose` = {"text": …, "from": "rule 18" | "First Schedule, fee entry for TM-6"}, apart from
`name`: it is not printed on the form's page, and Find a form shows it as "used for: …" in a lighter style.
Nothing is written where the instrument does not mention the item.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APPLY = "--apply" in sys.argv
ids = [a for a in sys.argv[1:] if not a.startswith("--")]
LABEL = re.compile(r"^\s*\[?\s*(?:THE\s+)?(?:(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)\s+SCHEDULE|(?:FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE)[\s\-–:.]*(?:NO\.?\s*)?[A-Za-z0-9\-–.]*)", re.I)
ORD = "FIRST SECOND THIRD FOURTH FIFTH SIXTH SEVENTH EIGHTH NINTH TENTH ELEVENTH TWELFTH".split()

def bare(title):
    return re.sub(r"[\[(][^\])]*[\])]?", "", LABEL.sub("", title or "")).strip(" -–—:.")

def mention(title):
    """A pattern for how the instrument's text refers to this item, or None when the label is too vague."""
    t = title or ""
    m = re.match(r"^\s*\[?\s*(?:THE\s+)?(" + "|".join(ORD) + r")\s+SCHEDULE", t, re.I)
    if m: return re.compile(r"\b" + m.group(1) + r"\s+Schedule\b", re.I)
    m = re.match(r"^\s*\[?\s*(FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE)[\s\-–:.]*(?:NO\.?\s*)?([A-Za-z0-9]+(?:[\-–][A-Za-z0-9]+)?)", t, re.I)
    if not m or m.group(2).lower() in ("no", "the", "of"): return None
    kind, num = m.group(1).lower(), m.group(2)
    k = {"form": r"Form", "annexure": r"Annex(?:ure)?", "annex": r"Annex(?:ure)?", "appendix": r"Appendix", "schedule": r"Schedule"}[kind]
    n = re.escape(num).replace(r"\-", r"[\s\-–]*").replace("–", r"[\s\-–]*")
    return re.compile(r"\b" + k + r"[\s\-–.]*(?:No\.?\s*)?" + n + r"(?![A-Za-z0-9])", re.I)

def sections(o, out):
    if isinstance(o, dict):
        if "no" in o and "text" in o and "title" in o: out.append(o)
        for k, v in o.items():
            if k != "schedules": sections(v, out)
    elif isinstance(o, list):
        for v in o: sections(v, out)
    return out

# provisions that mention everything and say nothing about the item
GENERIC = re.compile(r"^\s*(definitions?|interpretation|short title|savings?|repeal|power (of the federal government )?to make rules|registrar)\b", re.I)
PRESCRIBE = re.compile(r"(in|on|by|under|set out in|specified in|contained in|given in|prescribed in|mentioned in|as per|vide|through)\s+(the\s+)?$", re.I)

def fee_table(a):
    """Trade Marks style fee schedule: entries "On … <fee>/- <form no.>" → {form no.: description}."""
    got = {}
    for x in a.get("schedules") or []:
        if not re.search(r"\bfees?\b", " ".join((x.get("text") or [])[:4]), re.I): continue
        entry, forms = [], []
        def close():
            if entry and forms:
                d = re.sub(r"\s+", " ", " ".join(entry)).strip()
                d = re.sub(r"\s*\d[\d,]*/-\s*", " ", d); d = re.sub(r"^On\s+", "", d).strip(" .;")
                d = d[:1].upper() + d[1:]
                if len(d) > 170: d = re.sub(r"\s\S*$", "", d[:167]) + "…"
                for f in forms: got.setdefault(f, (d, x["title"]))
        for l in x.get("text") or []:
            l = l.strip()
            if re.match(r"^On\s", l): close(); entry, forms = [l], []
            elif re.match(r"^[A-Z]{1,3}-?\d+[A-Z]?(\s*(,|and|&)\s*[A-Z]{1,3}-?\d+[A-Z]?)*$", l): forms += re.findall(r"[A-Z]{1,3}-?\d+[A-Z]?", l)
            elif re.match(r"^\d{1,3}\.$", l): close(); entry, forms = [], []
            elif entry: entry.append(l)
        close()
    return got

if __name__ == "__main__":
    total = 0
    for path in sorted((ROOT / "data/acts").glob("*.json")):
        if ids and path.stem not in ids: continue
        src = path.read_text(); a = json.loads(src)
        todo = [x for x in a.get("schedules") or [] if not x.get("name") and len(bare(x.get("title"))) < 6]
        if not todo: continue
        secs = sections({k: v for k, v in a.items() if k != "schedules"}, [])
        fees = fee_table(a); unit = (a.get("unit") or "Section").lower(); got = 0
        for x in todo:
            if x.get("noName"): continue
            no = re.search(r"\b([A-Z]{1,3}-?\d+[A-Z]?)\s*$", re.sub(r"\s*[\[(].*$", "", x["title"]))
            pur = None
            if no and no.group(1) in fees:
                d, fr = fees[no.group(1)]
                pur = {"text": d, "from": f"{re.sub(r'^THE ', '', fr, flags=re.I).title()} (fees), entry for {no.group(1)}"}
            else:
                rx = mention(x["title"])
                if rx:
                    best = None
                    for s in secs:
                        tx = " ".join(s["text"]) if isinstance(s["text"], list) else str(s["text"])
                        if GENERIC.match(s.get("title") or ""): continue
                        for m in rx.finditer(tx):
                            if re.match(r"\s*(to|of)\s+the\s+(Ordinance|Act)\b", tx[m.end():m.end() + 20]): continue   # another law's schedule
                            strong = bool(PRESCRIBE.search(tx[max(0, m.start() - 40):m.start()]))
                            if best is None or (strong and not best[1]): best = (s, strong)
                            break
                        if best and best[1]: break
                    if best and (best[0].get("title") or "").strip():
                        s = best[0]
                        pur = {"text": re.sub(r"\s+(Every|The|Where|Any|No)$", "", re.sub(r"\s+", " ", s["title"]).strip(" .:—–-")), "from": f"{unit} {s['no']}"}
            if pur and x.get("purpose") != pur:
                got += 1; total += 1
                print(f"{path.stem[:32]:<32} {x['title'][:28]:<28} used for: {pur['text'][:90]}  ({pur['from']})")
                x["purpose"] = pur
        if APPLY and got:
            m = re.search(r'\n( *)"', src); ind = len(m.group(1)) if m else None
            path.write_text(json.dumps(a, ensure_ascii=not re.search(r"[^\x00-\x7f]", src), indent=ind) + ("\n" if src.endswith("\n") else ""))
    print("purposes found:", total, "(written)" if APPLY else "(dry run)")
