#!/usr/bin/env python3
"""Watch the official law sites for Acts, Ordinances, rules and regulations that are not in the library yet.

usage: python3 tools/new_laws_watch.py [--dry]

Reads the public listing pages named in SOURCES (plain HTML, no browser), takes every link or line that names an
instrument with a year ("The Centres of Excellence (Amendment) Act, 2026"), and compares it with the library's titles
and aliases. Writes data/new-laws.json:
  items[]  title, source, url (the official file or page), firstSeen (date this watch first saw it; "baseline" for what
           was already listed when the watch started on 23 Dec 2026), kind (act/ordinance/rules/regulations),
           amends (library id, for an amending Act whose parent law is in the library), status ("not in library")
  sources[] what was read, with how many instruments each listed, or the error
Nothing is added to the library here: adding a law is done from its official PDF (tools/add_batch.py), by a person or
the weekly reading run. Sites that build their lists in the browser (Punjab Code, Balochistan Code, Senate) are listed
in GAPS and not read; sites that refuse scripts are never got round. Certificate checking stays on.
"""
import html, json, re, ssl, sys, urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data/new-laws.json"
SOURCES = [
    {"id": "pakistan-code", "name": "Pakistan Code (latest laws)", "jur": "federal", "url": "https://pakistancode.gov.pk/english/index.php"},
    {"id": "na-acts", "name": "National Assembly: Acts of the current tenure", "jur": "federal", "url": "https://na.gov.pk/en/acts-tenure.php"},
    {"id": "sindh-assembly-acts", "name": "Provincial Assembly of Sindh: Acts", "jur": "sindh", "url": "https://www.pas.gov.pk/acts"},
    {"id": "kp-code", "name": "Khyber Pakhtunkhwa Code (latest laws)", "jur": "kp", "url": "https://kpcode.kp.gov.pk/"},
]
GAPS = ["Punjab Code (punjabcode.punjab.gov.pk): lists are built in the browser",
        "Balochistan Code (balochistancode.gob.pk): lists are built in the browser",
        "Senate of Pakistan (senate.gov.pk): Acts page names no year in its links",
        "Sindh Gazette (sindhlaws.gov.pk): does not answer scripts"]
TITLE = re.compile(r"\b(Act|Ordinance|Order|Rules|Regulations|Code)\b,?\s*\(?((?:18|19|20)\d\d)\)?")

def fetch(url):
    ctx = ssl.create_default_context()
    extra = ROOT / "certs/extra-ca.pem"
    if extra.exists(): ctx.load_verify_locations(str(extra))
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; LegalDatabankWatch/1.0)"})
    with urllib.request.urlopen(req, timeout=60, context=ctx) as r:
        return r.read().decode("utf-8", "ignore"), r.geturl()

def clean(t):
    t = re.sub(r"<[^>]+>", " ", html.unescape(t))
    t = re.sub(r"\s+", " ", t).strip(" -–:|")
    t = re.sub(r"^\d{1,2}\s+[A-Z]{3}:\s*", "", t)                  # Pakistan Code's "18 AUG:" prefix
    t = re.sub(r"^(Click here for)\s+", "", t, flags=re.I)
    return t.strip()

def core(t):
    t = re.sub(r"\(\s*(Act|Ordinance)\s+No\.?.*?\)", "", t, flags=re.I)   # "(Act No. LV of 2026)"
    t = re.sub(r"^the\s+", "", t.lower())
    t = re.sub(r"[^a-z0-9]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()

def items(src, page, base):
    out, seen = [], set()
    for href, text in re.findall(r"<a\b[^>]*?href\s*=\s*[\"']([^\"']*)[\"'][^>]*>(.*?)</a>", page, re.S | re.I):
        t = clean(text)
        m = TITLE.search(t)
        if not m or len(t) > 220 or len(t) < 12: continue
        t = t[:m.end()].strip(" ,(") if m.end() < len(t) and not re.match(r"\s*\(\s*(Act|Ordinance)\s+No", t[m.end():], re.I) else t
        k = core(t)
        if k in seen: continue
        seen.add(k)
        try: url = urllib.request.urljoin(base, href.strip())
        except ValueError: url = base
        kind = m.group(1).lower().replace("code", "act")
        out.append({"title": t, "key": k, "url": url, "kind": "regulations" if kind == "regulations" else kind, "source": src["id"], "jur": src["jur"]})
    return out

def library():
    keys, names = {}, {}
    for p in (ROOT / "data/acts").glob("*.json"):
        a = json.loads(p.read_text())
        for n in [a.get("title", "")] + list(a.get("aliases") or []):
            if n: keys[core(n)] = a["id"]
        names[a["id"]] = a.get("title", "")
    return keys, names

def parent_of(k):
    """The law an amending Act amends: 'centres of excellence amendment act 2026' -> 'centres of excellence act'."""
    if "amendment" not in k: return None
    return re.sub(r"\s*\b(\w+ )?amendment\b", "", k).strip()

def main():
    dry = "--dry" in sys.argv
    today = date.today().isoformat()
    lib, names = library()
    lib_noyear = {re.sub(r" (18|19|20)\d\d$", "", k): v for k, v in lib.items()}
    old = json.loads(OUT.read_text()) if OUT.exists() else {"items": []}
    first = {i["key"]: i.get("firstSeen") for i in old.get("items", [])}
    baseline = not OUT.exists()
    found, sources = {}, []
    for s in SOURCES:
        try:
            page, base = fetch(s["url"])
            got = items(s, page, base)
            sources.append({"id": s["id"], "name": s["name"], "url": s["url"], "listed": len(got)})
            for i in got: found.setdefault(i["key"], i)
        except Exception as e:  # noqa: BLE001 - a site that fails is reported, never retried around
            sources.append({"id": s["id"], "name": s["name"], "url": s["url"], "error": str(e)[:160]})
    out = []
    for k, i in found.items():
        if k in lib or re.sub(r" (18|19|20)\d\d$", "", k) in lib_noyear: continue
        p = parent_of(k)
        amends = lib_noyear.get(re.sub(r" (18|19|20)\d\d$", "", p)) if p else None
        i = dict(i, firstSeen=first.get(k) or ("baseline" if baseline else today), status="not in library")
        if amends: i["amends"] = amends; i["amendsTitle"] = names.get(amends, "")
        out.append(i)
    # keep what earlier runs saw and this one did not (a site that failed this week should not make items vanish)
    for i in old.get("items", []):
        if i["key"] not in found and i["key"] not in lib: out.append(i)
    out.sort(key=lambda x: (x["firstSeen"] == "baseline", "" if x["firstSeen"] == "baseline" else x["firstSeen"], x["title"]), reverse=False)
    out.sort(key=lambda x: x["firstSeen"] == "baseline")
    res = {"checked": today, "sources": sources, "gaps": GAPS, "items": out}
    new = [i for i in out if i["firstSeen"] == today]
    print(f"{len(out)} not in library ({len(new)} first seen today; {sum(1 for i in out if i.get('amends'))} amend a law we hold)")
    for s in sources: print("  ", s["id"], s.get("listed", s.get("error")))
    for i in new[:40]: print("   new:", i["title"], "->", i.get("amends") or "")
    if not dry: OUT.write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n")

if __name__ == "__main__":
    main()
