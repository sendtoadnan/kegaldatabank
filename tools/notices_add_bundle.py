#!/usr/bin/env python3
"""Add SECP notices saved from secp.gov.pk as a bundle (one JSON per list, made in the editor's browser) to the catalogue.

usage: python3 tools/notices_add_bundle.py <bundle.json> [...] [--apply]

A bundle is [{kind, date, title, type, size, b64}] as saved from SECP's own list pages (Notifications, Circulars,
Directives, Guidelines) for the entries the catalogue lacked (comparison of 1 Dec 2026). Each file is kept only if it is a
PDF that is not already held (same bytes as any file in sources/pdf/notices/secp/). It is stored as
sources/pdf/notices/secp/<kind>/<slug of SECP's title>.pdf and added to data/notices/secp-<kind>.json with SECP's title,
the number and date read from the title (else the listing date), pages and size, and the first ~3,000 characters of its
text (Apple Vision for scans) in data/notices-text/ for search. Then rebuild Notifications:
python3 tools/notifications_build.py --regulators secp --no-ocr
"""
import base64, hashlib, json, re, subprocess, sys, tempfile
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
APPLY = "--apply" in sys.argv
OCR = Path.home() / "Library/Caches/kegaldatabank-ocr/ocrpdf"
held = {hashlib.md5(p.read_bytes()).hexdigest() for p in (ROOT / "sources/pdf/notices/secp").rglob("*.pdf")}
M = "january february march april may june july august september october november december".split()

def slug(t): return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", t.lower())).strip("-")[:110] or "notice"

def number(t):
    m = re.search(r"S\.?\s*R\.?\s*[O0]\.?\s*(?:No\.?\s*)?(\d{1,5})\s*[\(\s]*[I1l]?\)?\s*(?:of|/|_|-)?\s*((?:19|20)\d\d)", t, re.I)
    if m: return f"S.R.O. {int(m.group(1))}(I)/{m.group(2)}"
    m = re.search(r"(Circular|Direction|Directive)\s*(?:No\.?)?\s*(\d{1,3})\s*(?:of|/)\s*((?:19|20)\d\d)", t, re.I)
    return f"{m.group(1).title()} No. {int(m.group(2))} of {m.group(3)}" if m else ""

def date_of(t, listed):
    m = re.search(r"(\d{1,2})(?:st|nd|rd|th)?[\s\-.,]+([A-Za-z]{3,})[\s\-.,]+((?:19|20)\d\d)", t)
    if m and m.group(2).lower()[:3] in [x[:3] for x in M]: return f"{m.group(3)}-{[x[:3] for x in M].index(m.group(2).lower()[:3]) + 1:02d}-{int(m.group(1)):02d}"
    m = re.search(r"([A-Za-z]{3,})\s+(\d{1,2}),?\s+((?:19|20)\d\d)", t)
    if m and m.group(1).lower()[:3] in [x[:3] for x in M]: return f"{m.group(3)}-{[x[:3] for x in M].index(m.group(1).lower()[:3]) + 1:02d}-{int(m.group(2)):02d}"
    d, mth, y = (listed or "//").split("/")[:3] if listed and listed.count("/") == 2 else ("", "", "")
    return f"{y}-{mth}-{d}" if y else ""

def text_of(path):
    d = fitz.open(path); t = " ".join(p.get_text() for p in d[:3])
    if len(t.strip()) < 200 and OCR.exists():
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "o.txt"
            subprocess.run([str(OCR), str(path), str(out), "1", str(min(2, len(d)))], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            if out.exists(): return re.sub(r"<<<page \d+>>>|\s+", " ", out.read_text()).strip()[:3000], "ocr"
    return re.sub(r"\s+", " ", t).strip()[:3000], "pdf"

added, skipped = {}, []
for bf in [a for a in sys.argv[1:] if not a.startswith("--")]:
    for it in json.loads(Path(bf).read_text()):
        raw = base64.b64decode(it["b64"]); h = hashlib.md5(raw).hexdigest()
        if not raw.startswith(b"%PDF"): skipped.append((it["title"], "not a PDF (" + it.get("type", "") + ")")); continue
        if h in held: skipped.append((it["title"], "already held (same file)")); continue
        held.add(h); kind = it["kind"]
        title = re.sub(r"\s+", " ", it["title"].replace("�", "–")).strip()
        rel = Path("notices/secp") / kind / f"{slug(title)}.pdf"
        dst = ROOT / "sources/pdf" / rel
        n = 2
        while dst.exists(): rel = rel.with_name(f"{slug(title)}-{n}.pdf"); dst = ROOT / "sources/pdf" / rel; n += 1
        added.setdefault(kind, []).append((it, title, rel, dst, raw))

for kind, items in added.items():
    cat_p = ROOT / f"data/notices/secp-{kind}.json"; txt_p = ROOT / f"data/notices-text/secp-{kind}.json"
    cat = json.loads(cat_p.read_text()); txt = json.loads(txt_p.read_text()) if txt_p.exists() else {}
    for it, title, rel, dst, raw in items:
        d = date_of(title, it.get("date", ""))
        print(f"{kind:<13} {d or '?':<10} {number(title) or '-':<22} {title[:80]}")
        if not APPLY: continue
        dst.parent.mkdir(parents=True, exist_ok=True); dst.write_bytes(raw)
        doc = fitz.open(dst); t, how = text_of(dst)
        iid = f"{kind}-{rel.stem}"
        cat["items"].append({"id": iid, "file": str(rel), "title": title, "number": number(title), "date": d, "year": int(d[:4]) if d[:4].isdigit() else None,
                             "pages": len(doc), "bytes": len(raw), "textFrom": how})
        txt[iid] = t
    if APPLY:
        cat_p.write_text(json.dumps(cat, ensure_ascii=False, indent=1) + "\n"); txt_p.write_text(json.dumps(txt, ensure_ascii=False, indent=1) + "\n")
for t, why in skipped: print("skipped:", why, "|", t[:90])
print("added:", sum(len(v) for v in added.values()), "skipped:", len(skipped), "(written)" if APPLY else "(dry run)")
