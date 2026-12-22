#!/usr/bin/env python3
"""Notifications read by a person or by Claude: which law, which section it is made under, what it changes, in one line.

usage:
  python3 tools/notifications_reading.py queue [--out DIR] [--limit N]   list what still needs reading (and fetch its text)
  python3 tools/notifications_reading.py apply                           merge data/notifications-reading.json into Notifications

The pattern reader (tools/notifications_enrich.py) fills section links only where the wording says "section 30 of the
Sales Tax Act"; many notices name no section, or come from sites that refuse scripts (SECP, CDC, State Bank: read by
title only). Those are read here, by someone who understands them, and recorded in data/notifications-reading.json:

  { "<record id>": { "laws": ["companies-act-2017"],
                     "origin":  [["companies-act-2017", "512"]],           enabling provision(s)
                     "affects": [["companies-act-2017", "Fourth Schedule"], ["nbfc-rules-2003", "7"]],
                     "gist": "One line in plain words, from the document itself",
                     "effect": "amends | new | withdraws | extends | guidance | order | notice",
                     "from": "pdf" | "title" | "page",                        what was read
                     "by": "Claude", "date": "2026-12-23" } }

`apply` turns each provision into a link only when that provision exists in the library's copy of the law (never a
guess), sets `enriched: "read"` and keeps the pattern reader's links if the reading gives none. Sites that refuse
scripts are never fetched here: `queue` lists them with their title and the editor's saved page, if any.
"""
import json, re, subprocess, sys, tempfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
READING = ROOT / "data/notifications-reading.json"
BLOCKED = re.compile(r"secp\.gov\.pk|cdcpakistan\.com|sbp\.org\.pk")

def rows():
    for f in sorted((ROOT / "data/notifications").glob("*.json")):
        d = json.loads(f.read_text())
        yield f, d, (d if isinstance(d, list) else d.get("items", []))

def needs(r, done):
    if not r.get("feed") or r["id"] in done or r.get("gone"): return False
    return not (r.get("origin") or r.get("affects")) or r.get("enriched") in ("title", None)

def queue(out, limit):
    from notifications_build import read_text
    done = json.loads(READING.read_text()) if READING.exists() else {}
    out.mkdir(parents=True, exist_ok=True)
    q = []
    for _, _, rs in rows():
        for r in rs:
            if not needs(r, done): continue
            if limit and len(q) >= limit: break
            url = r.get("url") or ""
            item = {k: r.get(k) for k in ("id", "reg", "title", "no", "date", "url", "laws")}
            if not BLOCKED.search(url) and url.lower().split("?")[0].endswith(".pdf"):
                with tempfile.TemporaryDirectory() as td:
                    p = Path(td) / "n.pdf"
                    c = subprocess.run(["curl", "-sL", "-m", "90", "-o", str(p), "-w", "%{http_code}", url], capture_output=True, text=True)
                    if c.stdout == "200" and p.exists() and p.read_bytes()[:4] == b"%PDF":
                        t = read_text(p, "reading-" + re.sub(r"[^a-z0-9]+", "-", r["id"])[:90])
                        tf = out / (re.sub(r"[^a-z0-9]+", "-", r["id"])[:120] + ".txt")
                        tf.write_text(t or "")
                        item["text"] = str(tf); item["chars"] = len(t or "")
                    else:
                        item["text"] = None; item["fetch"] = c.stdout
            else:
                item["text"] = None; item["fetch"] = "blocked site: title only" if BLOCKED.search(url) else "not a PDF"
            q.append(item)
    (out / "queue.json").write_text(json.dumps(q, ensure_ascii=False, indent=1))
    print(len(q), "to read; texts in", out)

def apply():
    from notifications_build import LAWS
    done = json.loads(READING.read_text()) if READING.exists() else {}
    def link(law, p):
        L = LAWS.get(law)
        if not L: return None
        p = str(p).strip()
        if re.search(r"schedule", p, re.I):
            k = p.lower()
            for t, a in L["scheds"].items():
                if t.startswith(k) or k.startswith(t.split(" (")[0]): return {"a": a, "l": p[0].upper() + p[1:], "law": law}
            return None
        n = re.sub(r"^(section|rule|regulation|s\.|r\.)\s*", "", p, flags=re.I).upper()
        a = L["secs"].get(n)
        return {"a": a, "l": "%s %s" % (L["unit"], n), "law": law} if a else None
    n = 0
    for f, d, rs in rows():
        changed = False
        for r in rs:
            x = done.get(r["id"])
            if not x: continue
            o = [l for l in (link(*p) for p in x.get("origin", [])) if l]
            a = [l for l in (link(*p) for p in x.get("affects", [])) if l]
            laws = [l for l in x.get("laws", []) if l in LAWS]
            r["laws"] = laws or r.get("laws", [])
            r["origin"] = o or r.get("origin", [])
            r["affects"] = a or r.get("affects", [])
            if x.get("gist"): r["gist"] = x["gist"]
            if x.get("effect"): r["effect"] = x["effect"]
            tag = {"amends": "Amendment", "withdraws": "Withdrawal"}.get(x.get("effect"))
            if tag and tag not in r.get("tags", []): r.setdefault("tags", []).append(tag)
            r["tags"] = [t for t in r.get("tags", []) if t != "Added automatically"] or ["Added automatically"]
            r["enriched"] = "read"; r["readFrom"] = x.get("from", "pdf")
            changed = True; n += 1
        if changed: f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(n, "record(s) carry a reading")

if __name__ == "__main__":
    a = sys.argv[1:]
    if not a or a[0] not in ("queue", "apply"): sys.exit(__doc__)
    if a[0] == "queue":
        out = Path(a[a.index("--out") + 1]) if "--out" in a else Path(tempfile.gettempdir()) / "ldb-reading"
        queue(out, int(a[a.index("--limit") + 1]) if "--limit" in a else 0)
    else:
        apply()
