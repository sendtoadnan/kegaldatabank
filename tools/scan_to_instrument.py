#!/usr/bin/env python3
"""Add a law read from a scanned printed edition (a book of laws) to the library, without hosting the book's pages.

usage: python3 tools/scan_to_instrument.py <spec.json> [--keep-pdf]

The spec (one instrument per file, see data/book-scans/) names the scan PDF, the pages to read (1-based, inclusive), and the record's
metadata. Steps (the project's own parser does the reading, so the result is checked the same way as every other scan):
  1. cut the pages into a working PDF in sources/pdf/ (deleted again at the end: a publisher's pages are never published);
  2. write a manifest entry and a placeholder record, then run tools/pdf_to_sections.py <id> --apply (Apple Vision text recognition);
  3. remove the book's running heads and page furniture (spec `strip` regexes) from every provision;
  4. drop the working PDF and `sourcePdf`, cite the law's own reference as the source (the book is never named), and set the
     verification the editor declared (the spec's `verification`): never inherited from a tool;
  5. place the instrument in its subject group (data/contents-groups.json).
Afterwards, as for any new instrument: scripts/extract_schedule_text.py <id>, tools/later_amendments.py --apply,
tools/lifecycle.py --write, build, tools/ai make_vectors.mjs, npm test.
"""
import json, os, re, subprocess, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
spec = json.loads(Path(sys.argv[1]).read_text())
iid = spec["id"]
work = ROOT / "sources/pdf" / f"{iid}.pdf"

# 1. the pages
src = fitz.open(os.path.expanduser(spec["scan"]))
if spec.get("keepPdf"):
    import shutil
    shutil.copyfile(os.path.expanduser(spec["scan"]), work); print(f"{iid}: official PDF kept whole ({len(src)} pages)")
else:
    out = fitz.open()
    for lo, hi in spec["pages"]:
        out.insert_pdf(src, from_page=lo - 1, to_page=hi - 1)
    out.save(work)
    print(f"{iid}: {len(out)} scan pages cut")

# 2. manifest entry and placeholder record
mp = ROOT / "sources/manifest.json"
man = json.loads(mp.read_text())
entries = man["instruments"] if isinstance(man, dict) else man
entries[:] = [e for e in entries if e["id"] != iid]
entry = {k: spec[k] for k in ("id", "title", "number", "type", "unit", "categories", "aliases", "source", "amendedUpToLabel", "parent", "caution", "jurisdiction", "editionNote") if k in spec}
entry["watch"] = {"manual": True, "note": "Read from a printed edition; no regulator page is watched."}
entries.append(entry)
mp.write_text(json.dumps(man, ensure_ascii=False, indent=2) + "\n")

ap = ROOT / "data/acts" / f"{iid}.json"
rec = {k: spec[k] for k in ("id", "title", "number", "type", "unit", "categories", "aliases", "source", "amendedUpToLabel", "parent", "enacted", "jurisdiction", "editionNote") if k in spec}
rec.update({"status": "in-force", "sourcePdf": f"{iid}.pdf", "pdfOnly": True, "verification": {"status": "unverified"}, "preamble": "", "parts": [], "schedules": []})
ap.write_text(json.dumps(rec, ensure_ascii=False, indent=1) + "\n")

# Page text read earlier (tools/ocr/ocr_scans.py): cleaned page by page (footnotes of the edition, running heads, amendment
# superscripts), then handed to the parser in place of its own recognition. Spec: "ocrDir" and optional "footnotes": true.
FN_START = re.compile(r"^\d{0,2}\.?\s*(?:(?:The words?|The figures?|The expressions?|The letters?|Sub-sections?|Clauses?|Provisos?|Explanations?|Items?|Entry|Articles?|Sections?)\b.{0,200}?\b(?:substituted|inserted|omitted|added|amended|deleted|renumbered|repealed|enhanced)\b|(?:Substituted|Subs|Inserted|Ins|Omitted|Added|Amended|Deleted|Renumbered|Re-?lettered|Repealed|Rep)\b\.?\s+(?:by|vide|for|in|w\.e\.f|with|under)|(?:Substituted|Inserted|Omitted|Added|Amended|Deleted|Renumbered|Re-?lettered)\b)|^(?:OMISSION|STATEMENT OF OBJECTS)\b", re.I | re.S)

def page_clean(raw, page_no=0):
    lines = raw.split("\n")
    if spec.get("footnotes"):
        n = len(lines)
        for i, l in enumerate(lines):
            if i >= n * 0.3 and FN_START.search(" ".join(x.strip() for x in lines[i:i + 3])) and not re.match(r"^Explanation\s*[.:]", l.strip(), re.I):
                lines = lines[:i]; break
    out = []
    for l in lines:
        t = l.strip()
        if any(x.search(t) for x in strips): continue
        out.append(re.sub(r"(?<![\w.,])\d{1,2}(?=\[)", "", l))   # amendment superscripts ("2[(2) ...", "3[Sindh]") before a bracket
    # "CHAPTER -|I" / "CHAPTER - V" -> "CHAPTER II" / "CHAPTER V" (recognition reads a capital I as "|", "l" or "1"); a leading "*" before a section number is a mark in the edition
    def _chap(m):
        roman = re.sub(r"[|l1]", "I", m.group(1))
        title = m.group(2).strip(" :-")
        if title.isupper(): title = title.capitalize()
        return "CHAPTER " + roman + (" \u2014 " + title if title else "")
    out = [re.sub(r"^\[?\*?CHAPTER\s*[-\u2013\u2014:]?\s*([IVXL|l1]+)\s*:?\s*(.{0,70})$", _chap, l.strip()) if re.match(r"^\[?\*?CHAPTER\b", l.strip(), re.I) else l for l in out]
    out = [re.sub(r"^\*(\d{1,3}[A-Z]{0,2}\.\s)", r"\1", l) for l in out]
    out = [re.sub(r"'(?=\[)", "", l) for l in out]   # an apostrophe where a superscript digit stood before a bracket ("'[12A. ...")
    for rx_, to_ in spec.get("preReplace", []):
        out = [re.sub(rx_, to_, l) for l in out]
    if spec.get("headingPeriod"):
        # "12. Trusts to be Registered. [(1)] No trust ..." -> "12. Trusts to be Registered.- [(1)] No trust ..." (the heading ends at the first full stop)
        wrapped, i = [], 0
        while i < len(out):
            l = out[i]
            if (re.match(r"^\[?\d{1,3}[A-Z]{0,2}\.\s+[A-Z]", l) and ".-" not in l and not re.search(r"[.:]\s", l[l.find(".") + 1:]) and len(l) < 110
                    and i + 1 < len(out) and re.match(r"^[a-z][^.:]{0,70}[.:]\s+\S", out[i + 1])):
                l = l.rstrip() + " " + out[i + 1].lstrip(); i += 1
            wrapped.append(l); i += 1
        for rx_, to_ in spec.get("preReplace", []):   # the same line-level fixes, now that wrapped headings are on one line
            wrapped = [re.sub(rx_, to_, l) for l in wrapped]
        out = [re.sub(r"^(\[?\d{1,3}[A-Z]{0,2}\.)\s+([A-Z\[][^.:]{3,110}?)[.:]\s+(?=\S)", r"\1 \2.- ", l) if ".-" not in l else l for l in wrapped]
        # a heading alone on its line, the text starting on the next ("60. Power to several trustees of whom one disclaims or dies.")
        out = [re.sub(r"^(\[?\d{1,3}[A-Z]{0,2}\.)\s+([A-Z\[][^.:]{3,110}?)[.:]\s*$", r"\1 \2.-", l) if ".-" not in l else l for l in out]
    # the chapter's title is on the next line, often not in capitals ("Stamp-duties"): put it on the heading line so the parser keeps it
    j = 0
    while j < len(out) - 1:
        if re.fullmatch(r"CHAPTER [IVXL]+", out[j].strip()) and out[j + 1].strip() and len(out[j + 1].strip()) < 70 and not re.match(r"^\[?\d", out[j + 1].strip()):
            out[j:j + 2] = [out[j].strip() + " \u2014 " + out[j + 1].strip()]
        j += 1
    if spec.get("headingFixes") and page_no <= spec["headingFixes"]:
        # official layouts: a heading ends ".\u2013" (en dash); a footnote digit is fused to a section number ("640." for 40, "141." for 41);
        # "47. [" with the heading on the next line
        if spec.get("officialLayout"):
            out = [re.sub(r"(?<=[a-z\]\)\d])\.\s?[\u2013\u2014\u2212]\s?", ".- ", l) for l in out]
            out = [re.sub(r"^([1-9])(\d{2})\.", lambda m: m.group(2) + ".", l) if re.match(r"^[1-9]\d{2}\.\s*(?:[A-Z\[]|$)", l) and 10 <= int(l[1:3]) <= 99 else l for l in out]
            out = [l for l in out if l.strip()]
            j = 0
            while j < len(out) - 1:
                if re.fullmatch(r"\[?\d{1,3}[A-Z]{0,2}\.\s*\[?", out[j].strip()) and out[j + 1].strip():
                    out[j:j + 2] = [out[j].strip() + " " + out[j + 1].strip()]
                j += 1
        # "[47. Power of payer ..." (an amended section opens with a bracket) -> "47. [Power of payer ..."
        out = [re.sub(r"^\[(\d{1,3}[A-Z]{0,2}\.\s)", r"\1[", l) for l in out]
        out = [re.sub(r"^\[(\d{1,3}[A-Z]{0,2}\.)(?=[A-Z])", r"\1 [", l) for l in out]   # "[75.Power to make rules" (no space after the number)
        # a heading that wraps over two or three lines ("8. Bonds, debentures ... under Act XI,\n1879.- (1) ...") is joined, so the parser sees "N. Heading.-"
        i, joined = 0, []
        while i < len(out):
            l = out[i]
            if re.match(r"^\d{1,3}[A-Z]{0,2}\.\s+[A-Z\[]", l) and ".-" not in l and len(l) < 125:
                for j in (i + 1, i + 2):
                    if j < len(out) and ".-" in out[j] and (len(out[j]) < 125 or spec.get("officialLayout")) and (not re.match(r"^\(?\d{1,3}\)?[.\s]", out[j]) or (spec.get("officialLayout") and not l.rstrip().endswith((".", ":")))) and all(".-" not in x for x in out[i + 1:j]):
                        l = " ".join(x.strip() for x in out[i:j + 1]); i = j; break
            joined.append(l); i += 1
        out = joined
    return "\n".join(out)

if spec.get("textLayer") or spec.get("ocrDir"):
    base = Path(os.path.expanduser(spec["ocrDir"])) if spec.get("ocrDir") else None
    strips = [re.compile(x, re.I) for x in spec.get("strip", [])]
    texts, k = [], 0
    for lo, hi in (spec["pages"] if not spec.get("keepPdf") else [[1, len(src)]]):
        for n in range(lo, hi + 1):
            k += 1
            raw_page = src[n - 1].get_text() if spec.get("textLayer") else (base / f'p{n:04d}.txt').read_text()
            texts.append(f"<<<page {k}>>>\n{page_clean(raw_page, n)}\n")
    cache = Path.home() / "Library/Caches/kegaldatabank-ocr/pdftext"
    cache.mkdir(parents=True, exist_ok=True)
    (cache / f"{iid}.txt").write_text("".join(texts))
else:
    cache = Path.home() / "Library/Caches/kegaldatabank-ocr/pdftext"
    (cache / f"{iid}.txt").unlink(missing_ok=True)

# the book's own page numbers are not law pages: the parser reads from the working PDF
cmd = [sys.executable, str(ROOT / "tools/pdf_to_sections.py"), iid, "--apply"] + (["--ocr"] if spec.get("ocr", True) else []) + spec.get("parserArgs", [])
r = subprocess.run(cmd, capture_output=True, text=True)
print(r.stdout[-2500:] or r.stderr[-1500:])

# 3-4. clean and finish
a = json.loads(ap.read_text())
strips = [re.compile(x, re.I) for x in spec.get("strip", [])]

def clean(t):
    return "\n".join(l for l in str(t).split("\n") if not any(s.search(l.strip()) for s in strips))

# recognition slips common to these printed editions: a bullet or caret where a footnote mark stood, "|" for "[", "3*" markers
DEFAULT_REPL = [(r"\s*\u2022\s*", " "), (r"\^\[lt\b", "[It"), (r"\^\[", "["), (r"\s\|\s?\]", " [ ]"), (r"\b\d?\|(?=[A-Z])", "["), (r"\b\d\*+\]?\s*", "")]
repl = [(re.compile(a_), b_) for a_, b_ in DEFAULT_REPL + spec.get("replace", [])]
changes = []

def fix(t, where):
    for rx, b_ in repl:
        n = rx.sub(b_, t)
        if n != t: changes.append((where, t[:70], n[:70])); t = n
    return t

# Words the recognition glued together ("orproperty", "ofstamp"): split only when the token is not a word and breaks cleanly into
# dictionary words, one of which is a very common word; every change is listed in the run's output.
_words = set(w.strip().lower() for w in open("/usr/share/dict/words"))
_SHORT = {"a", "an", "as", "at", "be", "by", "do", "if", "in", "is", "it", "no", "of", "on", "or", "so", "to", "up", "we"}
_COMMON = {"of", "or", "the", "any", "for", "by", "in", "to", "and", "an", "is", "be", "have", "which", "such", "has", "with", "from", "that", "this", "under", "on", "at", "as", "not", "shall", "may", "been", "being", "than", "other", "whether", "while", "after", "before", "per", "if", "no", "it", "so", "a"}
_KEEP = set(spec.get("keepWords", [])) | {"offence", "offences", "favour", "specified", "authorises", "mutandis", "vivos", "wilful", "cooperative", "coowners", "twentyfive", "omitting", "modified", "admitting", "conferred", "unstamped", "impounded", "impounding", "indorsement", "indorsed", "hundi", "bottomry", "respondentia", "debenture", "debentures", "reconveyance", "conveyances", "affixing", "unexecuted", "obtainable"}

def _known(w):
    w = w.lower()
    return (w in _words or w.rstrip("s") in _words or w[:-2] in _words or w[:-3] in _words or w[:-1] in _words
            or (w.endswith("ies") and w[:-3] + "y" in _words) or (w.endswith("ed") and w[:-1] in _words)
            or (w.endswith("ing") and (w[:-3] in _words or w[:-3] + "e" in _words)))

def _segment(t):
    n = len(t); best = [None] * (n + 1); best[0] = []
    for i in range(1, n + 1):
        for j in range(max(0, i - 24), i):
            seg = t[j:i]
            if best[j] is not None and ((len(seg) >= 3 and _known(seg)) or seg in _SHORT):
                cand = best[j] + [seg]
                if best[i] is None or len(cand) < len(best[i]): best[i] = cand
    return best[n]

def unglue(text, where):
    def rep(m):
        t = m.group(0)
        if len(t) < 6 or t.lower() in _KEEP or _known(t): return t
        seg = _segment(t.lower())
        if seg and 2 <= len(seg) <= 5 and any(x in _COMMON for x in seg) and not any(len(x) < 2 for x in seg):
            changes.append((where, t, " ".join(seg))); return " ".join(seg)
        return t
    return re.sub(r"\b[a-z]{6,}\b", rep, text)

_SMALL = {"of", "the", "and", "to", "in", "for", "on", "by", "with", "a", "an", "as", "or", "at", "from"}

def smart_case(h):
    if " \u2014 " not in h: return h
    head, title = h.split(" \u2014 ", 1)
    w = title.split()
    return head + " \u2014 " + " ".join(x if (i == 0 or x.lower() not in _SMALL) else x.lower() for i, x in enumerate(w))

for pt in a.get("parts", []):
    pt["heading"] = smart_case(pt["heading"])
    for s in pt["sections"]:
        if isinstance(s.get("text"), str): s["text"] = [s["text"]]
        s["text"] = [x for x in (clean(y) for y in s["text"]) if x.strip()]
        # a heading split at a hyphen ("Issuance of e" / "stamp.- (1) ...", "Non" / "issuance of a duplicate e-stamp.- ..."): the parser ends a heading at the first hyphen
        if s["text"] and s.get("title") and len(s["title"].split()[-1]) <= 3:
            m = re.match(r"^([a-z][^.]{0,80})\.\s*[-\u2013\u2014]\s*(.*)$", s["text"][0])
            if m:
                changes.append((s["no"], "heading " + s["title"], s["title"] + "-" + m.group(1)))
                s["title"] = s["title"] + "-" + m.group(1)
                if m.group(2).strip(): s["text"][0] = m.group(2)
                else: s["text"].pop(0)
        t_ = s.get("title", "")
        if t_.count("[") != t_.count("]"): t_ = t_.replace("[", "").replace("]", "")
        s["title"] = fix(t_.strip(), s["no"])
        s["text"] = [fix(x, s["no"]) for x in s["text"]]
        if spec.get("unglue", True): s["text"] = [unglue(x, s["no"]) for x in s["text"]]
if a.get("preamble"): a["preamble"] = clean(a["preamble"])
if spec.get("keepPdf"):
    a["sourcePdf"] = f"{iid}.pdf"; a.pop("pdfOnly", None)
else:
    a.pop("sourcePdf", None); a.pop("sourcePdfUrl", None); a.pop("pdfOnly", None)
if spec.get("dropSchedules"):
    a["schedules"] = []
a["status"] = spec.get("status", "in-force")
for k in ("replacedBy",):
    if spec.get(k): a[k] = spec[k]
if spec.get("lastAmended"): a["lastAmended"] = spec["lastAmended"]
a["verification"] = spec["verification"]
_tail = ("Text taken from the text layer of the official PDF (linked); the editor declared the official download reliable (not a line-by-line check). Where a heading or a number looks wrong, the numbering notes below say so."
         if spec.get("keepPdf") else
         "Text read by text recognition from a printed edition of the law (no official PDF is held); the editor declared it verified and current as stated in that edition. Where a heading or a number looks wrong, the numbering notes below say so.")
a["caution"] = " ".join(x for x in (spec.get("caution"), _tail) if x)
ap.write_text(json.dumps(a, ensure_ascii=False, indent=1) + "\n")
if not ("--keep-pdf" in sys.argv) and not spec.get("keepPdf"):
    work.unlink(missing_ok=True)

# 5. subject group
gp = ROOT / "data/contents-groups.json"
cg = json.loads(gp.read_text())
for g in cg["groups"]:
    if iid in g["items"] and g["id"] != spec["group"]: g["items"].remove(iid)
grp = next(g for g in cg["groups"] if g["id"] == spec["group"])
if iid not in grp["items"]: grp["items"].append(iid)
gp.write_text(json.dumps(cg, ensure_ascii=False, indent=1) + "\n")
if changes:
    print('cleaned:', len(changes))
    print('\n'.join([f'   {w}: {b[:60]!r} -> {c[:60]!r}' for w, b, c in changes if not str(b).startswith('heading')][:90]))
n = sum(len(p["sections"]) for p in a["parts"])
print(f"{iid}: {n} provisions in {len(a['parts'])} part(s); numbering gaps: {a.get('numberingGaps')}")
