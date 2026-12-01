#!/usr/bin/env python3
"""Record, for every law, rule and regulation, the amending notifications that are newer than the text on the site.

usage: python3 tools/later_amendments.py [--apply]

Reads every Notifications record (data/notifications/*.json). A record counts as an amendment of a library instrument
when its title says it amends ("amend", "substitut", "insert", "omit", "repeal") and names that instrument (its title
words and year), and it is not a draft, a consultation or a proposal. It is a *later* amendment when it is dated after
the instrument's edition (`lastAmended`) and its S.R.O. number is not already cited anywhere in the instrument (text,
footnotes, caution, edition label). Those are written to `laterAmendments` = [{no, date, title, id}] on the instrument;
the law page shows them in a notice ("Later amendments not yet worked into this text") with links into Notifications,
and Find a form and search are unaffected. Re-run after each Notifications rebuild and after re-extracting an
instrument; an instrument whose edition is brought up to date loses its list automatically.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APPLY = "--apply" in sys.argv

def norm(t): return re.sub(r"[^a-z0-9]+", " ", (t or "").lower()).strip()

def sro(no, title):
    m = (re.search(r"(\d{1,5})\s*\(?\s*[I1l]\s*\)?\s*[/_\-]?\s*((?:19|20)\d\d)", no or "") or re.search(r"(\d{1,5})\s*\(\s*[I1l]\s*\)\s*[/_\-]?\s*((?:19|20)\d\d)", title or "")
         or re.search(r"S\.?R\.?O\.?\s*(\d{1,5})\s*(?:\(?\s*[I1l]\s*\)?)?\s*(?:of|/)\s*((?:19|20)\d\d)", title or "", re.I))
    return f"{int(m.group(1))}(I)/{m.group(2)}" if m else ""

def cited(num, blob):
    if not num: return False
    n, y = num.split("(I)/")
    return bool(re.search(rf"\b{n}\s*\(\s*[I1l]\s*\)\s*/?\s*(?:of\s*)?{y}\b|S\.?R\.?O\.?\s*{n}\s*(?:of|/)\s*{y}", blob))

acts = {p.stem: json.loads(p.read_text()) for p in (ROOT / "data/acts").glob("*.json")}
cores = {k: (norm(re.sub(r",?\s*(19|20)\d\d\s*$", "", a["title"])), (re.search(r"(19|20)\d\d", a["title"]) or [None])[0]) for k, a in acts.items()}
found = {}
for f in sorted((ROOT / "data/notifications").glob("*.json")):
    n = json.loads(f.read_text()); recs = n if isinstance(n, list) else next(v for v in n.values() if isinstance(v, list))
    for r in recs:
        t = r.get("title") or ""
        if (r.get("k") or r.get("kind") or "") in ("circular", "directive", "guideline") or re.match(r"\s*circular", t, re.I): continue   # circulars direct; they do not amend the text of a law
        if not re.search(r"amend|substitut|insert|omit|repeal", t, re.I) or re.search(r"draft|consultation|proposed|public comments|explanation|clarification", t, re.I): continue
        nt = norm(t); best = None
        for k, (core, yr) in cores.items():
            if len(core) > 12 and core in nt and (not yr or yr in t):
                if not best or len(core) > len(cores[best][0]): best = k
        if not best: continue
        a = acts[best]; ed = a.get("lastAmended") or ""; d = r.get("date") or ""
        if not (d and ed and d > ed): continue
        # a schedule kept as its own instrument ("Third Schedule to the Companies Act 2017") already carries changes up to its edition
        sub = [x for x in acts.values() if x["id"].startswith(best + "-") and norm(re.sub(r"\s*(to|of) the .*$", "", x["title"], flags=re.I)) in nt]
        if any((x.get("lastAmended") or "") >= d for x in sub): continue
        num = sro(r.get("no"), t)
        if cited(num, json.dumps({k2: v for k2, v in a.items() if k2 != "laterAmendments"}, ensure_ascii=False)): continue   # not counting the list itself
        found.setdefault(best, []).append({"no": num and f"S.R.O. {num}" or (r.get("no") or ""), "date": d, "title": t[:200], "id": r.get("id", "")})

changed = 0
for k, a in acts.items():
    want = sorted(found.get(k, []), key=lambda x: x["date"])
    if (a.get("laterAmendments") or []) == want: continue
    print(f"{k}: {len(want)} later amendment(s)" + "".join(f"\n    {x['date']} {x['no']:<22} {x['title'][:90]}" for x in want))
    if APPLY:
        p = ROOT / "data/acts" / f"{k}.json"; src = p.read_text()
        if want: a["laterAmendments"] = want
        else: a.pop("laterAmendments", None)
        m = re.search(r'\n( *)"', src); ind = len(m.group(1)) if m else None
        p.write_text(json.dumps(a, ensure_ascii=not re.search(r"[^\x00-\x7f]", src), indent=ind) + ("\n" if src.endswith("\n") else ""))
    changed += 1
print("instruments with a changed list:", changed, "(written)" if APPLY else "(dry run)")
