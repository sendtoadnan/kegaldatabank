#!/usr/bin/env python3
"""Re-check which sites in data/sources-directory.json answer a script (HTTP status) and update `reach` and `checked`.
usage: python3 tools/source_sweep.py [--write]"""
import json, subprocess, sys, datetime
from pathlib import Path
p = Path(__file__).resolve().parent.parent / "data/sources-directory.json"
d = json.load(open(p))
for s in d["sources"]:
    c = subprocess.run(["curl", "-s", "-m", "12", "-o", "/dev/null", "-w", "%{http_code}", "-A", "Mozilla/5.0", "-L", s["url"]], capture_output=True, text=True).stdout.strip()
    s["reach"] = {"200": "reachable", "403": "blocked to scripts (403)", "406": "blocked to scripts (406)", "000": "refuses connection"}.get(c, f"HTTP {c}")
    print(c, s["host"])
if "--write" in sys.argv:
    d["checked"] = datetime.date.today().isoformat(); json.dump(d, open(p, "w"), indent=1, ensure_ascii=False); open(p, "a").write("\n")
