#!/usr/bin/env python3
"""Complete the lifecycle of notifications added by the daily job (scripts/update_notifications.mjs): read the first pages of the
regulator's own PDF and fill `laws`, `origin` (the enabling section) and `affects` (the sections, rules and schedules it changes),
with the same reader as tools/notifications_build.py. Only records with `feed` and no `origin`/`affects`/`enriched` flag are done.
Links are leads read from the wording, not rulings. Sites that refuse scripts (SECP, CDC, State Bank) are skipped: nothing is bypassed.
usage: python3 tools/notifications_enrich.py [--limit N] [--dry]"""
import json, os, re, subprocess, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
src = (ROOT / "tools/notifications_build.py").read_text().rstrip()
assert src.endswith("main()")
sys.argv = [sys.argv[0], "--no-ocr"] + [a for a in sys.argv[1:] if a not in ("--dry",)]
ns = {"__name__": "nb", "__file__": str(ROOT / "tools/notifications_build.py")}
exec(compile(src, "notifications_build.py", "exec"), ns)   # main() is guarded by __name__
analyse, read_text = ns["analyse"], ns["read_text"]
DRY = "--dry" in sys.argv or "--dry" in ["--dry"] and False
LIMIT = int(sys.argv[sys.argv.index("--limit") + 1]) if "--limit" in sys.argv else 0
BLOCKED = re.compile(r"secp\.gov\.pk|cdcpakistan\.com|sbp\.org\.pk")
LOCAL = Path(os.environ["NOTIF_LOCAL_PDFS"]) if os.environ.get("NOTIF_LOCAL_PDFS") else Path.home() / "Documents/notification-pages/pdf"
def local_copy(r, url):
    """the PDF of a blocked site's notice saved by the editor's browser button (ldb-<feed>-<file name>.pdf), if any"""
    name = re.sub(r"[?#].*", "", url).rsplit("/", 1)[-1]
    if not name.lower().endswith(".pdf") or not LOCAL.is_dir(): return None
    from urllib.parse import unquote
    for p in LOCAL.glob("ldb-*-" + unquote(name)[:-4] + "*.pdf"):
        if p.read_bytes()[:4] == b"%PDF": return p
    return None
done = 0
for f in sorted((ROOT / "data/notifications").glob("*.json")):
    d = json.loads(f.read_text())
    rows = d if isinstance(d, list) else d.get("items", [])
    changed = False
    for r in rows:
        url = r.get("url") or ""
        if not r.get("feed"): continue
        if (r.get("enriched") or r.get("origin") or r.get("affects")) and not (r.get("enriched") == "title" and local_copy(r, url)): continue
        local = local_copy(r, url)
        by_title = not local and (bool(BLOCKED.search(url)) or not url.lower().split("?")[0].endswith(".pdf"))   # sites that refuse scripts are never fetched: the title alone is read, unless the editor saved the PDF from their browser
        if LIMIT and done >= LIMIT: break
        text = ""
        if local:
            text = read_text(local, "enrich-" + re.sub(r"[^a-z0-9]+", "-", r["id"])[:90])
        elif not by_title:
          with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "n.pdf"
            c = subprocess.run(["curl", "-sL", "-m", "90", "-o", str(p), "-w", "%{http_code}", url], capture_output=True, text=True)
            if c.stdout != "200" or not p.exists() or p.read_bytes()[:4] != b"%PDF":
                print("skip (not fetched)", r["id"], c.stdout); continue
            text = read_text(p, "enrich-" + re.sub(r"[^a-z0-9]+", "-", r["id"])[:90])
        default = (r.get("laws") or [None])[0]
        a = analyse(text, r["title"], default)
        r["laws"] = a["laws"] or r.get("laws", [])
        r["origin"], r["affects"] = a["origin"], a["affects"]
        own = re.sub(r"\s+", "", r.get("no", "")).lower()
        r["refs"] = [x for x in a["refs"] if re.sub(r"\s+", "", x[0]).lower() != own][:8]
        for t in a["tags"]:
            if t not in r.get("tags", []): r.setdefault("tags", []).append(t)
        r["tags"] = [t for t in r.get("tags", []) if t != "Added automatically"] or ["Added automatically"]
        r["enriched"] = "title" if by_title else True
        done += 1; changed = True
        print("ok", r["id"], len(r["origin"]), "origin,", len(r["affects"]), "affects,", len(r["refs"]), "refs")
    if changed and "--dry" not in sys.argv:
        f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n") if False else f.write_text(json.dumps(d, ensure_ascii=False, separators=(",", ":")) + "\n")
print(done, "record(s) completed")
