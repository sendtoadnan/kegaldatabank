#!/usr/bin/env python3
"""Add many instruments from regulator PDFs in one go (method of docs/CONTENT_GUIDE.md §2A, batched).

usage: python3 tools/add_batch.py <spec.json> [--only id,id]
spec.json: {"base": "<existing library id to copy manifest fields from>", "group": "<contents group id>", "category": "<category id>",
            "items": [{"id","title","number","type","unit","enacted","url","parent","aliases","note","source_name","label"}]}
For each item: download the PDF (curl) to sources/pdf/<id>.pdf, add the manifest entry and a stub act JSON, read it into provisions with
tools/pdf_to_sections.py (page by page when the sections come out empty or out of order), and finish with tools/finalize_instrument.py.
Everything is left Unverified. Run lifecycle, schedule text, vectors, build and tests afterwards."""
import json, subprocess, sys, copy, shutil, fcntl, os, re
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
spec = json.load(open(sys.argv[1]))
only = set(sys.argv[sys.argv.index("--only") + 1].split(",")) if "--only" in sys.argv else None
man = json.load(open(ROOT / "sources/manifest.json")); ents = man["instruments"] if "instruments" in man else man
base = next(x for x in ents if x["id"] == spec["base"])
abase = json.load(open(ROOT / f"data/acts/{spec['base']}.json"))
have = {x["id"] for x in ents}
SKIP_HAVE = True
LOCK = open(ROOT / "sources/.add_batch.lock", "w")
class locked:
    def __enter__(self): fcntl.flock(LOCK, fcntl.LOCK_EX)
    def __exit__(self, *a): fcntl.flock(LOCK, fcntl.LOCK_UN)
def append_manifest(m):
    with locked():
        man2 = json.load(open(ROOT / "sources/manifest.json")); e2 = man2["instruments"] if "instruments" in man2 else man2
        if not any(x["id"] == m["id"] for x in e2): e2.append(m)
        tmp = ROOT / "sources/manifest.json.tmp"; json.dump(man2, open(tmp, "w"), ensure_ascii=False, indent=2); open(tmp, "a").write("\n"); os.replace(tmp, ROOT / "sources/manifest.json")
def run(*a):
    return subprocess.run(a, cwd=ROOT, capture_output=True, text=True)
def ok(i):
    a = json.load(open(ROOT / f"data/acts/{i}.json"))
    if not isinstance(a.get("parts"), list): return False
    secs = [s for p in a["parts"] for s in p["sections"]]
    return bool(secs) and all(s["text"] for s in secs)
for it in spec["items"]:
    i = it["id"]
    if only and i not in only: continue
    if i in have: print("exists", i); continue
    rd = spec.get("remote_dir")
    if spec.get("delay"): import time; time.sleep(spec["delay"])
    pdf = ROOT / ("sources/pdf/" + (rd + "/" if rd else "") + f"{i}.pdf"); pdf.parent.mkdir(parents=True, exist_ok=True)
    if it.get("local"):
        shutil.copy(it["local"], pdf); r = subprocess.CompletedProcess([], 0, "200", "")
    else:
        r = run("curl", "-s", "-m", "120", "-L", "-A", "Mozilla/5.0", "-o", str(pdf), it.get("fetch", it["url"]), "-w", "%{http_code}")
    if r.stdout.strip() != "200" or pdf.stat().st_size < 3000 or open(pdf, "rb").read(4) != b"%PDF":
        print("DOWNLOAD FAILED", i, r.stdout); pdf.unlink(missing_ok=True); continue
    label = it.get("label") or "As published by the regulator (downloaded 13 Dec 2026)"
    m = copy.deepcopy(base)
    m.update(id=i, file=(rd + "/" if rd else "") + f"{i}.pdf", title=it["title"], number=it.get("number", ""), type=it.get("type", "rules"), unit=it.get("unit", "Rule"),
             categories=[spec["category"]], aliases=it.get("aliases", []), enacted=it.get("enacted", ""), amendedUpToLabel=label,
             source={"name": it.get("source_name", spec.get("source_name", "")), "url": it["url"]}, editionNote=it.get("note", ""), jurisdiction=spec.get("jurisdiction", "Federal"))
    m.pop("parent", None)
    if it.get("parent"): m["parent"] = it["parent"]
    m["watch"] = {"page": spec.get("watch", ""), "manual": True}
    m.pop("pdfOnly", None); m["pdfOnly"] = True
    if rd or pdf.stat().st_size > 40_000_000:
        m["pdfUrl"] = it["url"]; m["remotePdf"] = True
    append_manifest(m)
    a = copy.deepcopy(abase)
    for k in ("caution", "sourcePdfUrl", "numberingGaps", "lastAmended", "parent", "replacedBy", "preamble", "schedules"): a.pop(k, None)
    a.update(id=i, title=m["title"], number=m["number"], type=m["type"], unit=m["unit"], categories=m["categories"], aliases=m["aliases"], enacted=m["enacted"],
             amendedUpToLabel=label, source=m["source"], sourcePdf=(rd + "/" if rd else "") + f"{i}.pdf", editionNote=m["editionNote"], jurisdiction=m["jurisdiction"], status="in-force")
    a["verification"] = {"status": "unverified"}; a["parts"] = 0; a["pdfOnly"] = True
    if m.get("remotePdf"): a["sourcePdfUrl"] = re.sub(r"^http://", "https://", it["url"])
    if it.get("parent"): a["parent"] = it["parent"]
    json.dump(a, open(ROOT / f"data/acts/{i}.json", "w"), ensure_ascii=False, indent=1); open(ROOT / f"data/acts/{i}.json", "a").write("\n")
    run("python3", "tools/pdf_to_sections.py", i, "--apply")
    mode = "sections"
    if not ok(i):
        run("python3", "tools/pdf_to_sections.py", i, "--pages", "--apply"); mode = "pages"
        if not ok(i): print("READ FAILED", i); continue
    with locked(): f = run("python3", "tools/finalize_instrument.py", i, "--group", spec["group"])
    print(i, mode, f.stdout.strip().splitlines()[-1] if f.stdout.strip() else f.stderr[-200:])
