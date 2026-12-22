#!/usr/bin/env python3
"""Read FBR's jurisdiction orders (data/notifications/fbr.json: titles or references naming jurisdiction or a zone) from FBR's own
PDFs and keep, for each: the issuing office, the taxes and kinds of office it names, the places, and the operative sentence(s)
(first 400 characters after the order's heading). Text is cached in $FBR_ORDER_CACHE (default ~/Library/Caches/kegaldatabank-fbr-orders).
Writes data/fbr-orders.json for fbr-jurisdiction.html. Leads read from the order's wording: read the order for the taxpayers and areas.
usage: python3 tools/fbr_orders.py [--limit N]
Scans (no text layer) are read with Apple Vision on the editor's Mac; a failed download is tried again on the next run."""
import fitz, json, os, re, subprocess, sys, hashlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(os.environ.get("FBR_ORDER_CACHE", Path.home() / "Library/Caches/kegaldatabank-fbr-orders")); CACHE.mkdir(parents=True, exist_ok=True)
LIMIT = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else 0
recs = [r for r in json.loads((ROOT / "data/notifications/fbr.json").read_text()) if re.search(r"jurisdiction|zone", r["title"] + " " + r["no"], re.I) and (r.get("url") or "").lower().split("?")[0].endswith(".pdf")]
if LIMIT: recs = recs[:LIMIT]
CITIES = ["Karachi", "Lahore", "Islamabad", "Rawalpindi", "Faisalabad", "Multan", "Peshawar", "Quetta", "Hyderabad", "Sialkot", "Gujranwala", "Sargodha", "Sahiwal", "Bahawalpur", "Sukkur", "Abbottabad", "Mardan", "Gujrat", "Larkana", "Mirpur", "Muzaffarabad", "Jhelum", "Kohat", "Dera Ismail Khan", "Rahim Yar Khan", "Sheikhupura", "Okara"]
OFFICES = r"(Large Taxpayers?'? ?(?:Unit|Office)|Medium Taxpayers?'? ?Office|Corporate (?:Tax|Taxpayers?'?) ?Office|Regional Tax Office|Chief Commissioner|Commissioner Inland Revenue|Collectorate|Zone[- ]?[IVX0-9]+|Circle[- ]?[A-Z0-9]+|Unit[- ]?[0-9]+|Directorate[^.,;]{0,40})"
def text_of(r):
    key = hashlib.md5(r["url"].encode()).hexdigest()
    c = CACHE / (key + ".txt")
    if c.exists() and len(c.read_text()) > 60: return c.read_text()
    p = CACHE / (key + ".pdf")
    x = subprocess.run(["curl", "-sL", "-m", "60", "-o", str(p), "-w", "%{http_code}", r["url"]], capture_output=True, text=True)
    t = ""
    try:
        if x.stdout == "200" and p.read_bytes()[:4] == b"%PDF":
            d = fitz.open(p); t = " ".join(d[i].get_text() for i in range(min(3, len(d))))
            if len(t.split()) < 40:   # a scan: read the first pages with Apple Vision (tools/notifications_build.py read_text)
                sys.path.insert(0, str(ROOT / "tools")); from notifications_build import read_text
                t = read_text(p, "fbr-order-" + key, pages=3)
    except Exception: t = ""
    p.unlink(missing_ok=True)
    t = re.sub(r"\s+", " ", t).strip(); c.write_text(t); return t
def analyse(r, t):
    taxes = [k for k, rx in (("Income tax", r"income tax"), ("Sales tax", r"sales tax"), ("Federal excise", r"federal excise"), ("Customs", r"customs")) if re.search(rx, t, re.I)]
    places = [c for c in CITIES if re.search(r"\b" + c + r"\b", t)]
    offices = sorted({re.sub(r"\s+", " ", m.group(1)).strip() for m in re.finditer(OFFICES, t)})[:8]
    m = re.search(r"(jurisdiction|hereby|in exercise of|assigned|allocat|delegat)[^.]{20,380}\.", t, re.I)
    return dict(id=r["id"], no=r["no"], date=r["date"], taxes=taxes, places=places[:6], offices=offices, said=(m.group(0)[:400] if m else t[:300]), ok=bool(t))
with ThreadPoolExecutor(8) as ex: texts = list(ex.map(text_of, recs))
out = [analyse(r, t) for r, t in zip(recs, texts)]
(ROOT / "data/fbr-orders.json").write_text(json.dumps(dict(read=__import__("datetime").date.today().isoformat(), orders=out), ensure_ascii=False, separators=(",", ":")) + "\n")
print(len(out), "orders;", sum(1 for o in out if o["ok"]), "read;", sum(1 for o in out if o["places"]), "name a city;", sum(1 for o in out if o["taxes"]), "name a tax")
