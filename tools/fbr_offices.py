#!/usr/bin/env python3
"""FBR office directory (Chief Commissioners, Directors General, Customs Collectors) read from FBR's own contact page
(https://www.fbr.gov.pk/regional-tax-offices/524), with the jurisdiction orders of data/notifications/fbr.json matched to each office
by the office code printed in the order's reference (LTOKHI, RTO-LHR, CTO, ZONE...). Writes data/fbr-offices.json for fbr-jurisdiction.html.
The matching is a lead from the order's number and title, never a ruling: a client's jurisdiction is what the order itself says.
usage: python3 tools/fbr_offices.py [--saved page.html]"""
import json, re, subprocess, sys, html, datetime
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
URL = "https://www.fbr.gov.pk/regional-tax-offices/524"
if "--saved" in sys.argv: t = Path(sys.argv[sys.argv.index("--saved") + 1]).read_text(errors="ignore")
else: t = subprocess.run(["curl", "-sL", "-m", "60", "-A", "Mozilla/5.0", URL], capture_output=True, text=True).stdout
s = re.sub(r"<script.*?</script>|<style.*?</style>", "", t, flags=re.S)
heads = [(m.start(), re.sub(r"<[^>]+>", "", m.group(1)).replace("&nbsp;", " ").strip()) for m in re.finditer(r"<h[1-6][^>]*>(.*?)</h[1-6]>", s, re.S)]
def sect(name_rx, end_rx):
    a = next((p for p, x in heads if re.search(name_rx, x)), None); b = next((p for p, x in heads if a is not None and p > a and re.search(end_rx, x)), len(s))
    return s[a:b] if a is not None else ""
SECS = [("inland", sect(r"RTO/LTU", r"Director Generals")), ("dg", sect(r"Director Generals", r"Collectors")), ("customs", sect(r"Collectors", r"Stay Connected"))]
CITY = {"khi": "Karachi", "lhr": "Lahore", "isb": "Islamabad", "ibd": "Islamabad", "rwp": "Rawalpindi", "fsd": "Faisalabad", "mux": "Multan", "mlt": "Multan", "pwr": "Peshawar", "skt": "Sialkot", "grw": "Gujranwala", "hyd": "Hyderabad", "qta": "Quetta", "suk": "Sukkur", "abt": "Abbottabad", "bwp": "Bahawalpur", "sgd": "Sargodha", "mrd": "Mardan"}
offices = []
for kind, seg in SECS:
    for r in re.findall(r"<tr[^>]*>(.*?)</tr>", seg, re.S):
        c = [html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", x))).strip() for x in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", r, re.S)]
        if len(c) < 3 or not c[0].isdigit(): continue
        name = c[1]
        low = name.lower()
        typ = ("Large Taxpayers' Office" if "large taxpayer" in low else "Medium Taxpayers' Office" if "medium taxpayer" in low else "Corporate Tax Office" if re.search(r"corporate tax", low) else
               "Regional Tax Office" if re.search(r"regional tax|rto", low) else "Director General" if kind == "dg" else "Customs Collectorate" if kind == "customs" else "Field office")
        city = next((x for x in re.split(r",\s*", name)[::-1] if x and not re.search(r"office|collector|director|chief|customs|tax", x, re.I)), "")
        if not city:
            city = next((v for k, v in CITY.items() if v.lower() in (name + " " + c[2]).lower()), "")
        offices.append(dict(n=int(c[0]), kind=kind, type=typ, name=name, city=city.strip(" ."), address=c[2] if len(c) > 2 else "", phone=c[3] if len(c) > 3 else "", email=c[4] if len(c) > 4 else "", fax=c[5] if len(c) > 5 else ""))
seen = set(); uniq = []
for o in offices:
    if o['name'] in seen: continue
    seen.add(o['name']); o['kind'] = 'customs' if o['type'] == 'Customs Collectorate' else 'dg' if o['type'] == 'Director General' else 'inland'; uniq.append(o)
offices = uniq
# jurisdiction orders: match on the order's own reference
orders = [r for r in json.loads((ROOT / "data/notifications/fbr.json").read_text()) if re.search(r"jurisdiction|zone", r["title"] + " " + r["no"], re.I)]
def codes(r):
    ref = r["no"] + " " + r["title"]
    out = set()
    for m in re.finditer(r"\b(LTO|LTU|RTO|CTO|MTO|ZONE)[-_/ ]?([A-Za-z]{2,4}|I{1,3}|\d)?", ref, re.I):
        out.add((m.group(1).upper(), (m.group(2) or "").lower()))
    return out
for o in offices:
    o["orders"] = []
    city_code = {v: k for k, v in CITY.items()}.get(o["city"], "")
    for r in orders:
        for ty, cc in codes(r):
            ok = (ty in ("LTO", "LTU") and o["type"] == "Large Taxpayers' Office") or (ty == "CTO" and o["type"] == "Corporate Tax Office") or (ty == "RTO" and o["type"] == "Regional Tax Office") or (ty == "MTO" and o["type"] == "Medium Taxpayers' Office")
            if ok and cc and city_code and (cc == city_code or CITY.get(cc) == o["city"]):
                o["orders"].append(r["id"]); break
    o["orders"] = o["orders"][:40]
# orders read from FBR's PDFs (tools/fbr_orders.py): taxes, places, offices named and the operative sentence
ORD = {}
_p = ROOT / "data/fbr-orders.json"
if _p.exists():
    for o in json.loads(_p.read_text())["orders"]: ORD[o["id"]] = o
TYPE_TOKEN = {"Large Taxpayers' Office": r"large taxpayer", "Medium Taxpayers' Office": r"medium taxpayer", "Corporate Tax Office": r"corporate tax", "Regional Tax Office": r"regional tax|\bRTO\b"}
for o in offices:
    tok = TYPE_TOKEN.get(o["type"])
    if not tok or not o["city"]: continue
    hit = [r for r in ORD.values() if o["city"] in r.get("places", []) and any(re.search(tok, x, re.I) for x in r.get("offices", []) + [r.get("said", "")])]
    for r in hit:
        if r["id"] not in o["orders"]: o["orders"].append(r["id"])
    o["orders"] = sorted(set(o["orders"]), key=lambda i: ORD.get(i, {}).get("date", ""), reverse=True)[:60]
heads_note = datetime.date.today().isoformat()
(ROOT / "data/fbr-offices.json").write_text(json.dumps(dict(source=URL, read=heads_note, note="Office list as printed on FBR's contact page. Orders are matched from the order's own reference (a lead): read the order for the taxpayers, areas and officers it covers.", offices=offices, orderIds={r["id"]: dict(no=r["no"], date=r["date"], title=r["title"], url=r["url"], taxes=ORD.get(r["id"], {}).get("taxes", []), places=ORD.get(r["id"], {}).get("places", []), said=ORD.get(r["id"], {}).get("said", "")[:260]) for r in orders}), ensure_ascii=False, indent=0) + "\n")
print(len(offices), "offices;", sum(1 for o in offices if o["orders"]), "with orders matched;", len(orders), "orders")
import collections; print(collections.Counter(o["type"] for o in offices))
