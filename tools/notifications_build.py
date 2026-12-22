#!/usr/bin/env python3
"""Read the notifications we hold and write data/notifications/<regulator>.json (metadata, the law and sections each one acts under or affects).

usage: python3 tools/notifications_build.py [--regulators fbr,secp,psx,cdc,fmu,ccp,ipo] [--no-ocr] [--limit N]

Sources (all by the editor, from the regulators' websites):
  fbr   OneDrive ".../Other regulators (website sweep 23 Nov 2026)/Federal Board of Revenue/{SROs,Orders}" + fbr_sro_index.json / fbr_orders_index.json
        (number, date and subject are FBR's own listing; PDFs are NOT hosted: the record links to download1.fbr.gov.pk)
  secp  data/notices/secp-*.json (+ data/notices-text/) : PDFs are hosted under sources/pdf/notices/
  psx cdc fmu ccp ipo   the other folders of the sweep: notice-type documents up to 3 MB are copied to sources/pdf/notices/<reg>/ and hosted
For each document the text is read (text layer, else Apple Vision OCR of the first pages) and searched for
  origin   "in exercise of the powers conferred by section N of the <law>"  (the enabling section)
  affects  other sections, rules and schedules of a law named in the text (and the law named in the title)
  amends/withdraws/mentions   other S.R.O. numbers.
Links are read from the wording: they are leads, not rulings. Text and OCR are cached in $NOTIF_CACHE (default ~/Library/Caches/kegaldatabank-notifications).
"""
import fitz, json, os, re, shutil, subprocess, sys, hashlib, collections
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SWEEP = Path.home() / "Library/CloudStorage/OneDrive-Personal/Pak Legal Data Bank/Unified/Other regulators (website sweep 23 Nov 2026)"
CACHE = Path(os.environ.get("NOTIF_CACHE", Path.home() / "Library/Caches/kegaldatabank-notifications"))
OUT = ROOT / "data/notifications"
HOST_MAX = 3_000_000
args = sys.argv[1:]
arg = lambda k, d=None: args[args.index(k) + 1] if k in args else d
REGS = (arg("--regulators", "fbr,secp,psx,cdc,fmu,ccp,ipo,epza")).split(",")
NO_OCR = "--no-ocr" in args
LIMIT = int(arg("--limit", 0) or 0)
W = lambda s: re.findall(r"[^\W_]+", s.lower())
NAMES = {"fbr": "Federal Board of Revenue", "secp": "SECP", "psx": "Pakistan Stock Exchange", "cdc": "Central Depository Company", "fmu": "Financial Monitoring Unit", "ccp": "Competition Commission of Pakistan", "ipo": "IPO Pakistan", "epza": "Export Processing Zones Authority"}

# ---------- laws of the library ----------
LAWS = {}
for f in sorted((ROOT / "data/acts").glob("*.json")):
    a = json.loads(f.read_text())
    secs = {}
    for p in a.get("parts", []):
        for s in p["sections"]: secs[str(s["no"]).upper()] = re.sub(r"[^a-z0-9]+", "-", "s-" + str(s["no"]).lower())
    scheds = {}
    for k, s in enumerate(a.get("schedules", [])):
        t = s["title"].lower()
        scheds[t] = ("sched-%d" % (k + 1)) if s.get("text") else "schedules"
    LAWS[a["id"]] = dict(id=a["id"], title=a["title"], unit=a.get("unit", "Section"), secs=secs, scheds=scheds)

def title_rx(title):
    t = re.sub(r"\s*\([^)]*\)", "", title)
    t = re.sub(r"[,.]", " ", t)
    words = [re.escape(w) for w in t.split() if w.lower() != "the"]
    return r"(?:the\s+)?" + r"[\s,.\-]*".join(words)

LAW_RX = [(re.compile(title_rx(l["title"]), re.I), l["id"]) for l in LAWS.values()]
ORD = {w: i + 1 for i, w in enumerate("first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth".split())}
DEPT_LAW = {"Customs": "customs-act-1969", "Sales Tax": "sales-tax-act-1990", "default": "income-tax-ordinance-2001", "Income Tax": "income-tax-ordinance-2001", "Federal Excise": "federal-excise-act-2005"}
SECTION_LAW = {"IncomeTax": "income-tax-ordinance-2001", "JurisdictionIncomeTax": "income-tax-ordinance-2001", "SalesTax": "sales-tax-act-1990", "Customs": "customs-act-1969", "Excise": "federal-excise-act-2005"}
SRO_RX = re.compile(r"(\d{1,4})\s*\(\s*[Il1]\s*\)\s*/\s*(\d{2,4})")

# PDFs already hosted as an instrument's official PDF are linked, not copied again
def hosted_hashes():
    h = {}
    for a in LAWS:
        d = json.loads((ROOT / "data/acts" / (a + ".json")).read_text())
        sp = d.get("sourcePdf")
        if sp and "/" not in sp and (ROOT / "sources/pdf" / sp).exists() and not d.get("sourcePdfUrl"):
            h[hashlib.sha256((ROOT / "sources/pdf" / sp).read_bytes()).hexdigest()] = "sources/%s.pdf" % a
    return h

# ---------- text ----------
def ocr_bin():
    b = CACHE / "ocrpdf"
    if not b.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        subprocess.run(["swiftc", "-O", str(ROOT / "scripts/ocr_pdf.swift"), "-o", str(b)], check=True)
    return str(b)

def read_text(pdf, key, pages=6):
    """first pages of a PDF as text: text layer, else OCR of the first two pages (cached)."""
    c = CACHE / "text" / (key + ".txt")
    if c.exists(): return c.read_text()
    c.parent.mkdir(parents=True, exist_ok=True)
    try:
        d = fitz.open(pdf)
        t = " ".join(d[i].get_text() for i in range(min(pages, len(d))))
        if len(t.split()) < 40 * min(2, len(d)) and not NO_OCR:
            o = CACHE / "ocr" / (key + ".txt"); o.parent.mkdir(parents=True, exist_ok=True)
            try:   # Apple Vision exists only on the editor's Mac: elsewhere (GitHub, cloud) the text layer is kept
                subprocess.run([ocr_bin(), str(pdf), str(o), "1", str(min(2, len(d)))], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=300)
                if o.exists(): t = re.sub(r"<<<page \d+>>>", " ", o.read_text()) or t
            except Exception:
                pass
    except Exception as e:
        t = ""
    t = re.sub(r"\s+", " ", t).strip()
    c.write_text(t)
    return t

# ---------- analysis ----------
def parse_date(s):
    for f in ("%m/%d/%Y", "%d/%m/%Y", "%Y-%m-%d"):
        try: return datetime.strptime(s.strip(), f).strftime("%Y-%m-%d")
        except Exception: pass
    m = re.search(r"(\d{1,2})(?:st|nd|rd|th)?[\s,.-]+([A-Za-z]{3,9})[\s,.-]+(\d{4})", s or "")
    if m:
        try: return datetime.strptime(f"{m.group(1)} {m.group(2)[:3]} {m.group(3)}", "%d %b %Y").strftime("%Y-%m-%d")
        except Exception: pass
    return ""

def refs_in(window, law):
    """sections / rules / schedules named in `window` that exist in `law`; returns [(anchor, label)]"""
    out = []
    L = LAWS[law]
    kw = r"(?:rules?|regulations?)" if L["unit"] in ("Rule", "Regulation") else r"sections?"
    for m in re.finditer(r"\b" + kw + r"\s+((?:\d+[A-Za-z]{0,3}(?:\s*\([^)]{1,6}\))*\s*(?:,|and|&|or|to)?\s*)+)", window, re.I):
        for n in re.findall(r"\d+[A-Za-z]{0,3}", re.sub(r"\([^)]*\)", " ", m.group(1))):
            a = L["secs"].get(n.upper())
            if a: out.append((a, ("%s %s" % (L["unit"], n.upper()))))
    for m in re.finditer(r"\b(" + "|".join(ORD) + r")\s+schedule\b", window, re.I):
        name = m.group(1).lower() + " schedule"
        for t, a in L["scheds"].items():
            if t.startswith(name):
                out.append((a, m.group(1).capitalize() + " Schedule")); break
    seen = set(); res = []
    for a, l in out:
        if (a, l) not in seen: seen.add((a, l)); res.append((a, l))
    return res

TAGS = [("Exemption", r"\bexempt"), ("Rate", r"\b(reduced|zero|concessionary|rate of|rates of)\b"), ("Value", r"fix\w* of value|\bvalues? of\b|customs values?"), ("Procedure", r"\b(procedure|prescrib|form|return|e-?filing|faceless|registration|facility)\b"),
        ("Amendment", r"\b(amend|substitut|insert|omit)"), ("Withdrawal", r"\b(rescind|withdraw|supersed|cancell?ed|repeal)"), ("Jurisdiction", r"\bjurisdiction"), ("Penalty", r"\bpenalt")]

def analyse(text, title, default_law, extra_laws=()):
    full = (title + " . " + text)
    ms = []
    for rx, lid in LAW_RX:
        for m in rx.finditer(full): ms.append((m.start(), m.end(), lid))
    # drop mentions inside longer ones (e.g. a Rules title containing an Act title)
    ms.sort(key=lambda x: (x[0], -(x[1] - x[0])))
    keep = []
    for s, e, l in ms:
        if keep and s < keep[-1][1]: continue
        keep.append((s, e, l))
    # "of the Act / the said Act / this Act" resolve to the last named law (or the default law)
    last = default_law
    mentions = []
    for m in re.finditer(r"of\s+(?:the\s+)?(?:said\s+)?(?:Act|Ordinance)\b", full):
        mentions.append((m.start(), m.end(), None))
    allm = sorted(keep + mentions, key=lambda x: x[0])
    resolved = []
    for s, e, l in allm:
        if l: last = l
        resolved.append((s, e, l or last))
    # origin window
    om = re.search(r"powers?\s+conferred\s+by|in\s+exercise\s+of\s+(?:the\s+)?powers?", full, re.I)
    o_start = om.start() if om else -1
    o_end = o_start
    if om:
        em = re.search(r"\b(is|are)\s+pleased|\bhereby\b|,\s*directs?\b|makes?\s+the\s+following|\bnamely\b|following\s+(?:amendments|rules|regulations)", full[o_start + 20:], re.I)
        o_end = o_start + 20 + (em.start() if em else 600)
    origin, affects = [], []
    prev = 0
    for s, e, law in resolved:
        if law not in LAWS:
            prev = e; continue
        win = full[max(prev, s - 260):s]
        for a, label in refs_in(win, law):
            tgt = dict(law=law, a=a, l=label)
            (origin if o_start >= 0 and o_start <= s <= o_end + 40 else affects).append(tgt)
        prev = e
    laws = []
    for lid in ([default_law] if default_law else []) + [r[2] for r in resolved if r[2]] + list(extra_laws):
        if lid and lid not in laws and lid in LAWS: laws.append(lid)
    # law named in the title with no section: link the law itself
    uniq = lambda xs: [dict(t) for t in {tuple(sorted(x.items())) for x in xs}]
    origin, affects = uniq(origin), uniq(affects)
    aff = [x for x in affects if x not in origin]
    own = SRO_RX.findall(title)
    refs = []
    for m in SRO_RX.finditer(full):
        n = "%s(I)/%s" % (m.group(1), m.group(2) if len(m.group(2)) == 4 else ("20" + m.group(2) if int(m.group(2)) < 50 else "19" + m.group(2)))
        ctx = full[max(0, m.start() - 160):m.start()].lower()
        rel = "withdraws" if re.search(r"rescind|supersed|withdraw|cancel", ctx) else "amends" if re.search(r"amend|modif|substitut|insert|omit", ctx) else "mentions"
        refs.append((n, rel))
    tags = [t for t, rx in TAGS if re.search(rx, title + " " + text[:700], re.I)]
    return dict(laws=laws, origin=origin[:12], affects=aff[:30], refs=refs, tags=tags)

# ---------- official links ----------
SECP_LIST = json.loads((ROOT / "data/notifications-sources/secp-listing.json").read_text())["lists"]
SECP_BY_SLUG = {}
for kind, rows in SECP_LIST.items():
    for r in rows: SECP_BY_SLUG.setdefault(r["s"], r)
SITES = {"psx": "https://www.psx.com.pk", "cdc": "https://www.cdcpakistan.com", "fmu": "https://www.fmu.gov.pk", "ccp": "https://www.cc.gov.pk", "ipo": "https://www.ipo.gov.pk", "epza": "https://epza.gov.pk"}

OFFICIAL_LINKS = {}
for _reg in ("fmu", "cdc", "ipo", "psx", "epza"):
    _p = ROOT / f"data/notifications-sources/{_reg}-links.json"
    if _p.exists(): OFFICIAL_LINKS[_reg] = json.loads(_p.read_text())["urls"]

def official_file(reg, name):
    """the regulator's own address of a file we hold, matched by file name (letters and digits only)"""
    import urllib.parse
    k = lambda x: re.sub(r"[^a-z0-9]", "", urllib.parse.unquote(x).lower().replace(".pdf", ""))
    n = re.sub(r"^.*?__+", "", name); n = re.sub(r"\s*\(\d+\)$", "", re.sub(r"\.pdf$", "", n, flags=re.I))
    for u in OFFICIAL_LINKS.get(reg, []):
        if k(os.path.basename(urllib.parse.urlparse(u).path)) == k(n): return u
    return ""

CCP_LINKS = json.loads((ROOT / "data/notifications-sources/ccp-links.json").read_text())["links"] if (ROOT / "data/notifications-sources/ccp-links.json").exists() else []

def ccp_file(url):
    """the Competition Commission's own file for a hosted copy, matched by file name (letters and digits only)"""
    import urllib.parse
    n = os.path.basename(url or ""); n = re.sub(r"^.*?__", "", n); n = re.sub(r"(-\d+-|\s*\(\d+\))?\.pdf$", "", n, flags=re.I)
    k = lambda x: re.sub(r"[^a-z0-9]", "", urllib.parse.unquote(x).lower().replace(".pdf", ""))
    for l in CCP_LINKS:
        if k(os.path.basename(l)) == k(n): return "https://cc.gov.pk" + l
    return ""

def norm_no(n):
    m = re.search(r"(\d{1,4})\s*\(\s*[Il1]\s*\)\s*/?\s*(\d{2,4})", n or "")
    if not m: return ""
    y = m.group(2); y = y if len(y) == 4 else ("20" + y if int(y) < 50 else "19" + y)
    return "%s/%s" % (int(m.group(1)), y)

# ---------- collection ----------
def rec(**k): return k

def url_ok(u):
    import urllib.request
    try:
        return urllib.request.urlopen(urllib.request.Request(u, method="HEAD", headers={"User-Agent": "Mozilla/5.0"}), timeout=25).status == 200
    except Exception:
        return False

def collect_fbr():
    fb = SWEEP / "Federal Board of Revenue"
    out = []
    files = {}
    for d, _, fs in os.walk(fb / "SROs"):
        for n in fs:
            if n.lower().endswith(".pdf"): files[n] = Path(d) / n
    for x in json.loads((fb / "SROs/fbr_sro_index.json").read_text()):
        p = files.get(x["file"]); dept = x["dept"]
        out.append(rec(id="fbr-sro-" + re.sub(r"[^a-z0-9]+", "-", Path(x["file"]).stem.lower()).strip("-")[:70], reg="fbr", kind="sro", no=x["sro"], date=parse_date(x["date"]), title=x["title"].strip(), dept={"default": "Income Tax"}.get(dept, dept),
                       url="https://download1.fbr.gov.pk/SROs/" + x["file"], pdf=str(p) if p else "", default=DEPT_LAW.get(dept), text=True, src="", srcl="FBR website"))
    ofiles = {}
    for d, _, fs in os.walk(fb / "Orders"):
        for n in fs:
            if n.lower().endswith(".pdf"): ofiles[n] = Path(d) / n
    for x in json.loads((fb / "Orders/fbr_orders_index.json").read_text()):
        sec = x["section"]; name = x["path"].split("/")[-1]; p = ofiles.get(name)
        kind = "circular" if "Circular" in sec else "general order" if "GeneralOrder" in sec else "jurisdiction order"
        law = next((v for k, v in SECTION_LAW.items() if sec.startswith(k)), None)
        dept = "Income Tax" if sec.startswith("IncomeTax") or sec.startswith("JurisdictionIncome") else "Sales Tax" if sec.startswith("SalesTax") else "Customs" if sec.startswith("Customs") else "Federal Excise" if "Excise" in sec else "Wealth Tax / CVT"
        out.append(rec(id="fbr-ord-" + re.sub(r"[^a-z0-9]+", "-", Path(name).stem.lower()).strip("-")[:70], reg="fbr", kind=kind, no=x.get("no", "") or "", date=parse_date(x["date"]), title=x["title"].strip(), dept=dept,
                       url="https://download1.fbr.gov.pk" + x["path"], pdf=str(p) if p else "", default=law, text=kind != "jurisdiction order", src="", srcl="FBR website"))
    return out

def collect_secp():
    out = []
    for kind in ("notifications", "circulars", "directives", "guidelines"):
        items = json.loads((ROOT / f"data/notices/secp-{kind}.json").read_text())["items"]
        tf = ROOT / f"data/notices-text/secp-{kind}.json"
        texts = json.loads(tf.read_text()) if tf.exists() else {}
        for it in items:
            out.append(rec(id="secp-" + it["id"][:80], reg="secp", kind=kind[:-1] if kind != "notifications" else "notification", no=it.get("number", ""), date=it.get("date", ""), title=it["title"], dept="SECP", url="sources/" + it["file"], pdf="", default=None, text=False, _text=texts.get(it["id"], ""), tid=it["id"], src=("https://www.secp.gov.pk/document/%s/" % SECP_BY_SLUG[Path(it["file"]).stem]['s']) if Path(it["file"]).stem in SECP_BY_SLUG else "", srcl="SECP website"))
    return out

def classify(name):
    """kind of a document of PSX, CDC, FMU, CCP or IPO from the part of its file name that says where it was on the website, then its own name"""
    m = re.match(r"^(.*?__)(.*)$", name); pre, base = (m.group(1).lower(), m.group(2)) if m else ("", name)
    n = base.lower()
    if "circular_notices" in pre: return "notice"
    if "guidelines" in pre or "procedures" in pre: return "guideline"
    if "publications" in pre or "forms" in pre or "tariff" in pre or "miscellaneous" in pre or "or_brokers_back_office" in pre or "ant_investing" in pre or "listings_forms" in pre or "s_and_tools" in pre: return "other"
    if pre.startswith("notifications__"): return "notification"
    for k, rx in [("notification", r"notification|s\.?r\.?o"), ("circular", r"circular"), ("notice", r"notice"), ("order", r"\border\b"), ("guideline", r"guideline|\bsop\b|procedure"), ("rules", r"rule|regulation|\bact\b|ordinance"), ("form", r"\bform\b|claim"), ("report", r"annual|newsletter|report|statistic|policy")]:
        if re.search(rx, n): return k
    return "document" if "circulars" not in pre else "circular"

def collect_other(reg, folder):
    out = []
    d = SWEEP / folder
    for n in sorted(os.listdir(d)):
        p = d / n
        if not n.lower().endswith(".pdf") or not p.is_file(): continue
        m = re.match(r"^(?:.*?__)(.*)$", n); base = m.group(1) if m else n
        title = re.sub(r"\s*\(\d+\)$", "", re.sub(r"[_]+", " ", re.sub(r"\.pdf$", "", base, flags=re.I))).strip(" -")
        kind = classify(n)
        epza_fix = {"sro amendment in sro 10761 2024 nscl": ("Amendment in S.R.O. 1076(I)/2024 (NSCL)", "1076(I)/2024", "2024-10-07"), "sro amendment in sro 13881 2023 allowed pkr": ("Amendment in S.R.O. 1388(I)/2023 (allowed in PKR)", "1388(I)/2023", "")}
        _ef = epza_fix.get(re.sub(r"[^a-z0-9]+", " ", title.lower()).strip()) if reg == "epza" else None
        if _ef: title = _ef[0]
        if reg == "epza" and re.search(r"eligibility", n, re.I): kind, title = "guideline", "Eligibility and procedure of investment"
        if reg == "epza" and re.fullmatch(r"guidelines", title.strip(), re.I): title = "Guidelines for filling up and submission of investment application forms"
        dm = re.search(r"(20\d{2})[-_]?(\d{2})[-_]?(\d{2})", n) or None
        date = ""
        if dm:
            try: date = datetime(int(dm.group(1)), int(dm.group(2)), int(dm.group(3))).strftime("%Y-%m-%d")
            except Exception: pass
        out.append(rec(id=f"{reg}-" + re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60] + "-" + hashlib.md5(n.encode()).hexdigest()[:5], reg=reg, kind=kind, no=(_ef[1] if _ef else ""), date=(_ef[2] if _ef and _ef[2] else date), title=title, dept=NAMES[reg], pdf=str(p), default=None, text=True, size=p.stat().st_size, src=official_file(reg, n) or SITES[reg], srcl=NAMES[reg] + " website", fname=n))
    return out

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    allrecs = {}
    coll = {"fbr": collect_fbr, "secp": collect_secp, "psx": lambda: collect_other("psx", "Pakistan Stock Exchange"), "cdc": lambda: collect_other("cdc", "Central Depository Company"),
            "fmu": lambda: collect_other("fmu", "Financial Monitoring Unit"), "ccp": lambda: collect_other("ccp", "Competition Commission of Pakistan"), "ipo": lambda: collect_other("ipo", "IPO Pakistan"), "epza": lambda: collect_other("epza", "Export Processing Zones Authority")}
    for reg in REGS:
        recs = coll[reg]()
        if LIMIT: recs = recs[:LIMIT]
        # hosting: other regulators' notice-type documents up to 3 MB are copied into the repo
        if reg in ("psx", "cdc", "fmu", "ccp", "ipo", "epza"):
            keep = []
            hostdir = ROOT / "sources/pdf/notices" / reg; hostdir.mkdir(parents=True, exist_ok=True)
            known = hosted_hashes()
            for r in recs:
                official = r.get("src", "") if r.get("src", "") != SITES[reg] else ""
                if reg == "psx" and r["kind"] == "document" and "psx_regulations_legal_framework" in r.get("fname", ""): r["kind"] = "rules"
                if r["kind"] in ("notification", "circular", "notice", "order", "guideline") and r.get("size", 0) <= HOST_MAX:
                    dig = hashlib.sha256(Path(r["pdf"]).read_bytes()).hexdigest()
                    if dig in known:
                        r["url"] = known[dig]
                    else:
                        dst = hostdir / (re.sub(r"[^A-Za-z0-9._-]+", "-", Path(r["pdf"]).name)[:120])
                        if not dst.exists(): shutil.copy(r["pdf"], dst)
                        r["url"] = "sources/pdf/notices/%s/%s" % (reg, dst.name)
                    keep.append(r)
                elif r["kind"] in ("notification", "circular", "notice", "order", "guideline", "rules") and official:
                    r["url"] = official          # larger documents and regulations: linked to the regulator's own file, not hosted
                    keep.append(r)
                # forms, reports, newsletters and the like are not part of the notifications list
            print(reg, "documents", len(recs), "kept (notice-type hosted, or linked to the regulator's own file):", len(keep)); recs = keep
        def work(r):
            text = r.pop("_text", "") if "_text" in r else ""
            if not text and r.get("text") and r.get("pdf") and os.path.exists(r["pdf"]):
                text = read_text(r["pdf"], r["id"])
            a = analyse(text, r["title"], r.get("default"))
            r.update(a)
            if r["reg"] == "ccp":
                r["src"] = ccp_file(r.get("url", "")) or r["src"]
            pct = []
            for c in re.findall(r"\b\d{4}\.\d{4}\b", text):
                if c not in pct: pct.append(c)
            if pct:
                r["pct"] = pct[:15]
                if "Tariff" not in r["tags"]: r["tags"].append("Tariff")
            if r["reg"] == "fbr" and r.get("url", "").startswith("http") and not r.get("pdf"):
                r["gone"] = not url_ok(r["url"])
            if not r.get("date"):
                r["date"] = parse_date(re.sub(r".*?(\b\d{1,2}(?:st|nd|rd|th)?[\s,.-]+[A-Za-z]{3,9}[\s,.-]+\d{4}).*", r"\1", text[:600])) if re.search(r"\d{4}", text[:600]) else ""
            if not r.get("no"):
                m = SRO_RX.search(r["title"] + " " + text[:500])
                if m: r["no"] = "%s(I)/%s" % (m.group(1), m.group(2))
            own = re.sub(r"\s+", "", r.get("no", "")).lower()
            r["refs"] = [x for x in r["refs"] if re.sub(r"\s+", "", x[0]).lower() != own][:8]
            for k in ("pdf", "default", "text", "size"): r.pop(k, None)
            r["year"] = int(r["date"][:4]) if r.get("date") else None
            return r
        with ThreadPoolExecutor(5) as ex:
            res = list(ex.map(work, recs))
        # status read from the notifications we hold: a later one that withdraws or amends this one
        byno = collections.defaultdict(list)
        for r in res:
            k = norm_no(r.get("no", ""))
            if k: byno[k].append(r)
        for r in res:
            for n, rel in r["refs"]:
                if rel not in ("amends", "withdraws"): continue
                for t in byno.get(norm_no(n), []):
                    if t is not r and len(t.setdefault("by", [])) < 6: t["by"].append([r["id"], r["no"], rel])
        (OUT / f"{reg}.json").write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")) + "\n")
        linked = sum(1 for r in res if r["origin"] or r["affects"])
        print(reg, len(res), "records;", linked, "linked to sections;", sum(1 for r in res if r["origin"]), "with an enabling section")

if __name__ == "__main__":   # importing it (tools/notifications_enrich.py, notifications_reading.py, fbr_orders.py) must not rebuild Notifications
    main()
