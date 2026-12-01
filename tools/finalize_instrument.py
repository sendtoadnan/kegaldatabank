#!/usr/bin/env python3
"""Finish a newly added instrument after its text has been read (scripts/extract_pdf.py or tools/pdf_to_sections.py).

    python3 tools/finalize_instrument.py <id> --group <contents-group id>
            [--repealed-by <library id> --repeal "Repealed by regulation 45(1)(a) of the ...  Regulations, 2018."]
            [--note "extra caution sentence"] [--verified]   (--verified only when the editor declares the regulator's download reliable)

What it does (the steps every new instrument needs, learnt when 21 instruments were added on 1 Dec 2026):
  * verification Unverified (a person has not checked it), never inherited from a tool;
  * status in-force, or repealed with `replacedBy` and the repeal sentence first in the caution
    (the repeal must be read from the repealing instrument or an official notification, never assumed);
  * caution = repeal sentence + the manifest's caution + the reading tool's own caution (scan / page-by-page) + --note;
  * `sourcePdfUrl` from the manifest's `pdfUrl` (the regulator's own file);
  * the instrument placed in its subject group in data/contents-groups.json (the build fails otherwise).
Then: scripts/extract_schedule_text.py <id>, tools/later_amendments.py --apply, tools/lifecycle.py --write,
build, tools/ai make_vectors.mjs, npm test.
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def arg(name, default=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default


def main():
    ids = [a for i, a in enumerate(sys.argv[1:], 1) if not a.startswith("--") and not sys.argv[i - 1].startswith("--")]
    if len(ids) != 1 or not arg("--group"):
        sys.exit(__doc__)
    iid, group = ids[0], arg("--group")
    p = ROOT / "data/acts" / f"{iid}.json"
    a = json.loads(p.read_text())
    man = next(x for x in json.loads((ROOT / "sources/manifest.json").read_text()) if x["id"] == iid)
    tool = a.get("caution") or ""
    tool = tool if ("text recognition" in tool or "Page-by-page" in tool or "text layer" in tool) else ""
    parts = []
    if arg("--repealed-by"):
        if not arg("--repeal"):
            sys.exit("--repealed-by needs --repeal \"Repealed by ...\" (read from the repealing text)")
        a["status"], a["replacedBy"] = "repealed", arg("--repealed-by")
        parts.append(arg("--repeal").rstrip(".") + ". Kept for matters of earlier periods.")
    else:
        a.setdefault("status", "in-force")
    parts += [x for x in (man.get("caution"), tool.strip(), arg("--note")) if x]
    a["caution"] = " ".join(parts)
    if "--verified" in sys.argv:  # the editor's declaration for a regulator's own download
        a["verification"] = {"status": "verified", "against": "the regulator's own file (downloaded from the official site), read into provisions by Claude; the official file remains the authority and is linked", "verifiedBy": "Editor (declared; official download read by Claude)", "verifiedOn": __import__("datetime").date.today().isoformat()}
    elif (a.get("verification") or {}).get("status") != "verified" or "--reset" in sys.argv:
        a["verification"] = {"status": "unverified", "note": "Added from the regulator's own file; not yet checked line by line."}
    if man.get("pdfUrl"):
        a["sourcePdfUrl"] = man["pdfUrl"]
    p.write_text(json.dumps(a, ensure_ascii=False, indent=1) + "\n")
    cgp = ROOT / "data/contents-groups.json"
    cg = json.loads(cgp.read_text())
    for g in cg["groups"]:
        if iid in g["items"] and g["id"] != group:
            g["items"].remove(iid)
    grp = next((g for g in cg["groups"] if g["id"] == group), None)
    if not grp:
        sys.exit(f"no contents group {group!r}: " + ", ".join(g["id"] for g in cg["groups"]))
    if iid not in grp["items"]:
        grp["items"].append(iid)
    cgp.write_text(json.dumps(cg, ensure_ascii=False, indent=2) + "\n")
    print(f"{iid}: {a['status']}, {a['verification']['status']}, group {group}")


if __name__ == "__main__":
    main()
