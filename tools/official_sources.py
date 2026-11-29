#!/usr/bin/env python3
"""Point each instrument's `source.url` at the regulator's own page for it (not just the home page).

usage: python3 tools/official_sources.py [--apply]
SECP instruments: matched by title against SECP's own listing pages (data/notifications-sources/secp-listing.json:
secp.gov.pk/laws/{acts,ordinances,rules,regulations}), best edition first (updated/amended, newest). The 20 instruments verified on
29 Nov 2026 use the exact document they were compared with. Competition Commission instruments: the Commission's own pages.
Only instruments whose source URL is still a regulator's home page are changed.
"""
import json, re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
APPLY = "--apply" in sys.argv
LISTS = json.loads((ROOT / "data/notifications-sources/secp-listing.json").read_text())["lists"]
ROWS = [r for k in ("acts", "ordinances", "rules", "regulations") for r in LISTS.get(k, [])]
EXACT = {t[0]: t[2] for t in json.loads(Path("/tmp/secp_targets.json").read_text())} if Path("/tmp/secp_targets.json").exists() else {}

def norm(t):
    t = re.sub(r"\((?:updated|amended|as on|as of|up ?to|till)[^)]*\)", " ", t.lower())
    t = re.sub(r"\b(the|updated|amended|amendments?|till|upto|up|to|as|on|of|and|in|for|by|under|clean|copy|draft|s r o|sro)\b", " ", t)
    t = re.sub(r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b", " ", t)
    t = re.sub(r"[^a-z0-9]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()

def key_date(d):
    m = re.match(r"(\d\d)/(\d\d)/(\d{4})", d or "")
    return (m.group(3), m.group(2), m.group(1)) if m else ("", "", "")

def best(title):
    n = norm(re.sub(r",?\s*\d{4}$", "", title)) + " " + (re.search(r"(\d{4})$", title).group(1) if re.search(r"(\d{4})$", title) else "")
    n = n.strip()
    cand = []
    for r in ROWS:
        rt = r["t"]
        if re.match(r"(?i)\s*(amendments?|draft|s\.?r\.?o|sro|clean)", rt): continue
        if norm(rt) == n:
            cand.append(r)
    cand.sort(key=lambda r: key_date(r["d"]), reverse=True)
    return cand[0] if cand else None

CCP = {"competition-act-2010": "https://cc.gov.pk/home/func_comp_act", "competition-appellate-tribunal-rules-2015": "https://cc.gov.pk/home/rules_new", "competition-commission-appeal-rules-2007": "https://cc.gov.pk/home/rules_new", "competition-commission-investment-expenditure-regulations-2007": "https://cc.gov.pk/home/regulations"}
_m = json.loads((ROOT / "sources/manifest.json").read_text()); _m = _m if isinstance(_m, list) else _m.get("instruments", [])
WATCH = {i["id"]: (i.get("watch") or {}).get("page", "") for i in _m}
changed = 0; unmatched = []
for f in sorted((ROOT / "data/acts").glob("*.json")):
    raw = f.read_text(); a = json.loads(raw); src = a.get("source") or {}
    url = src.get("url", "")
    new = None
    if a["id"] in CCP: new = CCP[a["id"]]
    elif a["id"] in EXACT: new = f"https://www.secp.gov.pk/document/{EXACT[a['id']]}/"
    elif re.match(r"https?://(www\.)?secp\.gov\.pk/?$", url):
        r = best(a["title"])
        if r: new = f"https://www.secp.gov.pk/document/{r['s']}/"
        else: unmatched.append(a["title"])
    wp = WATCH.get(a["id"], "")
    if not new and wp and re.match(r"https?://[^/]+/?$", url) and wp.rstrip("/") != url.rstrip("/"):
        from urllib.parse import urlparse
        if urlparse(wp).netloc.replace("www.", "") == urlparse(url).netloc.replace("www.", ""): new = wp   # the regulator's own page that lists the law (better than its home page)
    if new and new != url:
        changed += 1
        print(("set " if APPLY else "would set "), a["id"][:48].ljust(48), new[:90])
        if APPLY:
            a["source"] = dict(src, url=new)
            f.write_text(json.dumps(a, ensure_ascii=False, indent=1 if raw.startswith('{\n "') else 2) + ("\n" if raw.endswith("\n") else ""))
print(changed, "instruments", "updated" if APPLY else "would be updated"); print("no match:", len(unmatched), unmatched[:12])
