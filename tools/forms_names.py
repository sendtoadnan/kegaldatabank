#!/usr/bin/env python3
"""Give each schedule, annexure and form its printed name, read from the official PDF page it starts on.

usage: python3 tools/forms_names.py [<id> ...] [--ocr] [--crop] [--apply]
  --crop: when nothing else gives a name, read the top half of the page again, enlarged three times

For schedules whose title is only a label ("Annexure-B", "FORM-A [See rule 4(1)]", "Form P-1"), the name is read
from the first lines of its PDF page (or of its own text when the PDF is not held): fee notes, letterheads, place
and date lines, the label itself and bracketed references are skipped; the heading is a run of lines in capitals or
a line that opens like a form's name ("Application for …", "Notice of …"). It is stored as `name` in the schedule
(the build shows "Form P-1 — <name>" in Find a form). Nothing is guessed: no heading found, no name. Scans without a
text layer are left alone, unless --ocr: then each page is first read with Apple Vision (~/Library/Caches/kegaldatabank-ocr/ocrpdf), which also
sees headings printed as part of an image, and the text layer is the fallback.
Names a person read from the page where these rules miss the heading are in tools/forms_names_manual.json and are
applied first. Prints every name found, for a person to look over.
"""
import json, re, subprocess, sys, tempfile
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
args = [a for a in sys.argv[1:] if not a.startswith("--")]; APPLY = "--apply" in sys.argv; OCR = "--ocr" in sys.argv; CROP = "--crop" in sys.argv
OCRBIN = Path.home() / "Library/Caches/kegaldatabank-ocr/ocrpdf"

def ocr_page(pdf, page):
    with tempfile.TemporaryDirectory() as d:
        out = Path(d) / "p.txt"
        subprocess.run([str(OCRBIN), str(pdf), str(out), str(page), str(page)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return [l for l in out.read_text().split("\n") if not l.startswith("<<<page")] if out.exists() else []

def ocr_top(pdf, page, part=0.5, zoom=3):
    """Step 2 of docs/FORMS_NAMING_STRATEGY.md: read only the top part of the page, enlarged, where headings sit."""
    src = fitz.open(pdf); r = src[page - 1].rect
    clip = fitz.Rect(r.x0, r.y0, r.x1, r.y0 + r.height * part)
    out = fitz.open(); pg = out.new_page(width=clip.width * zoom, height=clip.height * zoom)
    pg.show_pdf_page(pg.rect, src, page - 1, clip=clip)
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "top.pdf"; out.save(f)
        return ocr_page(f, 1)

def from_label(lines, title):
    # the page may start with the end of the previous form: begin at this form's own label when it is on the page
    lab = re.sub(r"[\s\-–]+", "", LABEL.match(title).group(0)).lower() if LABEL.match(title or "") else ""
    at = next((k for k, l in enumerate(lines) if lab and re.sub(r"[\s\-–]+", "", l).lower().startswith(lab)), None)
    return lines[at:] if at is not None else lines
LABEL = re.compile(r"^\s*\[?\s*(?:THE\s+)?(?:(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)\s+SCHEDULE|(?:FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE)[\s\-–:.]*(?:NO\.?\s*)?[A-Za-z0-9\-–.]*)", re.I)
SKIP = re.compile(r"^\s*(\[|\(|fee\b|to be stamped|insert\b|sr\.?\s*no|s\.\s*no|no\.\s|islamabad|karachi|lahore|dated?\b|securities and exchange commission|state bank|intellectual property|government of|the gazette|page \d|part\s*-?\s*[ivx1-9]+\b|\d|_|\.{3}|registrar\b|to\b|from\b|sir\b|dear\b|subject\b|ref\b|\*|of the\b|first\b|second\b|schedule\b|under section|form\b|annexure\b|annex\b|appendix\b|figures in|note\b|reverse\b|on (non-)?judicial|stamp\b|rs\.?\b|company registration office|business centre|<|no:|following\b|whereas\b|nomenclature|sr\.?$)", re.I)
HEAD = re.compile(r"^(application|notice|return|declaration|certificate|particulars|statement|register|consent|report|form of|format|undertaking|affidavit|agreement|licen[cs]e|list|schedule of|request|intimation|memorandum|articles|petition|order|summons|bond|power of attorney|deed|letter|information|details|contents|criteria|fit and proper|fees?\b|amount of fees|pattern|proxy|resolution|nomination|authority|certified|annual|half[- ]yearly|quarterly|monthly|prospectus|offer|circular|balance sheet|profit and loss|cash flow|revenue account|time frame|conditions|countries|table|composition|code of|terms|questionnaire|checklist|guarantee|indemnity|receipt|challan|invoice|claim|appeal|objection|opposition|renewal|registration|transfer|assignment|withdrawal|surrender|cancellation|change|alteration|grant|refusal|search|examination|reply|response|verification|accounts?\b|ledger|record|minutes|standard|procedure|guidelines|disclosure|summary|schedule for|eligibility|requirements|documents|provisional specification|complete specification)", re.I)
KEEP_UP = {"pakistan": "Pakistan", "secp": "SECP", "cnic": "CNIC", "ntn": "NTN", "cuin": "CUIN", "ipo": "IPO", "llp": "LLP", "nbfc": "NBFC", "reit": "REIT", "psx": "PSX", "cdc": "CDC", "sbp": "SBP", "ifd": "IFD", "takaful": "takaful", "karachi": "Karachi", "islamabad": "Islamabad", "lahore": "Lahore"}
# names looked over on 1 Dec 2026 and found wrong (letterheads, a heading from inside the form, recognition slips): never stored
REJECTED = {
    ("companies-court-rules-1997", "Appendix I"), ("copyright-rules-1967", "FORM VI"), ("national-accountability-ordinance-1999", "Schedule"),
    ("nbfc-rules-2003", "FORM-II"), ("nbfc-rules-2003", "Schedule II"), ("trade-marks-rules-2004", "Second Schedule"), ("bond-pricing-agency-rules-2017", "Schedule-I"),
    ("centralized-kyc-organization-rules-2017", "SCHEDULE-I"), ("public-offering-regulated-securities-licensing-regulations-2017", "SCHEDULE II"),
    ("banking-companies-ordinance-1962", "Second Schedule"), ("banking-companies-ordinance-1962", "Fourth Schedule"), ("banks-nationalization-act-1974", "The Schedule"),
    ("companies-postal-ballot-regulations-2018", "Annexure I"), ("companies-registration-offices-regulations-2018", "Annexure B"), ("customs-act-1969", "*"),
    ("employees-contributory-funds-investment-regulations-2018", "Annexure-A"), ("modaraba-companies-rules-1981", "FORM No. XI"), ("secp-appellate-bench-procedure-rules-2003", "Schedule"),
    ("sales-tax-rules-2006", "Form STR-1"), ("voluntary-pension-system-rules-2005", "FORM III"), ("trade-marks-rules-2004", "FORM TMA-3"), ("geographical-indications-rules-2020", "FORM"),
}
def rejected(iid, title):
    return any(i == iid and (t == "*" or title == t or title.startswith(t + " ")) for i, t in REJECTED)

def upper(t):
    L = re.sub(r"[^A-Za-z]", "", t)
    return len(L) >= 4 and sum(c.isupper() for c in L) / len(L) > 0.75

def name_from(lines):
    raw = [re.sub(r"\s+", " ", l).strip() for l in lines[:24] if l and l.strip()]
    ls, depth = [], 0
    for l in raw:                       # drop bracketed references that run over several lines
        if depth or re.match(r"^\d{0,3}\[", l) and "]" not in l:
            depth = 0 if "]" in l else 1; continue
        ls.append(l)
    out = ""
    for k, t0 in enumerate(ls):
        t = re.sub(r"^[A-Z][A-Za-z ]+(?:Ordinance|Act|Rules|Regulations),?\s*(19|20)\d{2}\s+(?=[A-Z])", "", t0)
        if LABEL.match(t) and len(LABEL.sub("", t).strip(" []()-–—:.")) < 4: continue
        t = LABEL.sub("", t).strip(" -–—:") if LABEL.match(t) else t
        t = re.sub(r"^\s*\[[^\]]*\]\s*", "", t)
        if SKIP.match(t) or len(t) < 5: continue
        if re.match(r"^\s*THE\s.*(ACT|REGULATIONS|RULES|ORDINANCE)\b", t) and upper(t): continue
        if upper(t):
            run = [re.sub(r"\s*\[.*$", "", t)]
            for j in range(k + 1, len(ls)):
                if not upper(ls[j]) or SKIP.match(ls[j]) or len(" ".join(run)) >= 160: break
                run.append(re.sub(r"\s*\[.*$", "", ls[j]))
            out = " ".join(run)
        elif HEAD.match(t):
            o = t
            for j in range(k + 1, min(len(ls), k + 3)):
                if re.search(r"[.:;)\]]$", o) or SKIP.match(ls[j]) or HEAD.match(ls[j]) or not re.match(r"^[a-z(&/]|^[A-Za-z][a-z]*( [a-z][a-z]*){0,6}$", ls[j]): break
                o += " " + ls[j]
            out = re.split(r"(?<=[a-z)])\.\s|\s\[|\s\((?=to be|see|please)", o, flags=re.I)[0]
        elif k < 10:
            continue
        else:
            break
        if out: break
    out = re.sub(r"\s+", " ", out).strip(" :;,.—–-")
    out = re.split(r"\s+(?:Islamabad|Karachi|Lahore),?\s+the\b|\s+Registration No\b|\s+Dated\b|\s+To\s+The\b|\s+To\s*$", out)[0]
    if out and upper(out):
        out = out[0] + out[1:].lower()
        out = re.sub(r"\b(" + "|".join(KEEP_UP) + r")\b", lambda m: KEEP_UP[m.group(1)], out)
    out = re.sub(r"\b(table|form|part|schedule|annexure|appendix|class) ([a-z])\b", lambda m: m.group(1) + " " + m.group(2).upper(), out)
    out = re.sub(r"^office of the\s*_+\s*", "", out, flags=re.I)
    # letterheads printed above the name: "Intellectual Property Organisation of Pakistan Geographical Indication Registry … Act & Rules 2020", "The Trade Marks Registry, Karachi"
    out = re.sub(r"^(intellectual property organi[sz]ation of pakistan\s*)?(geographical indication registry\W*)?(geographical indication act & rules 2020\s*)?|^the trade marks registry, karachi\s*(trade marks ordinance, 2001\s*)?", "", out, flags=re.I).strip()
    out = re.sub(r"\)$", "", out) if out.count(")") > out.count("(") else out
    out = re.sub(r"[\s_*]+$|\s+(as on|as at)$", "", out).strip(" :;,.—–-")
    out = re.sub(r"\b(of|for)(trade|the|a)\b", r"\1 \2", out)   # a space lost in recognition ("oftrade")
    out = out[:1].upper() + out[1:]
    if len(out) > 150: out = re.sub(r"\s\S*$", "", out[:147]) + "…"
    # nothing that looks like a letterhead, a table header or misread scan text
    junk = len(re.findall(r"[}{•|~^<>]|-{2,}|\.{2,}|_{3,}", out)) or re.search(r"[a-z]\d|\d[a-z]{2}", out, re.I) and not re.search(r"\b(19|20)\d\d\b|\b\d+\(", out)
    junk = junk or re.search(r"[^\x00-\x7f‘’“”—–…]|[a-z]{3}(of|the)[a-z]|\b(registry|ordinance|act & rules)\b|[(,]\s*$|\b(a|an|the|of|to|or|and|for)$|[\\;]|gazet|\bot\b|\bex\w*\d", out, re.I) or re.match(r"^[\w ]+(ordinance|act|rules|regulations),? (19|20)\d\d$", out, re.I)
    if junk or re.match(r"^(copyright board|registration no|cnic|particulars relevant|fo ?rm\b|name of|signature|date\b|serial)", out, re.I) or len(out.split()) < 2:
        return ""
    return out if len(out) >= 6 else ""

def bare(title):
    return re.sub(r"[\[(][^\])]*[\])]?", "", LABEL.sub("", title or "")).strip(" -–—:.")

MANUAL = json.loads((ROOT / "tools/forms_names_manual.json").read_text())["names"]

ids = args or sorted(p.stem for p in (ROOT / "data/acts").glob("*.json"))
total = 0
for iid in ids:
    path = ROOT / "data/acts" / f"{iid}.json"; a = json.loads(path.read_text())
    sch = a.get("schedules") or []
    todo = [x for x in sch if len(bare(x.get("title"))) < 6 and not x.get("name") or f"{iid}|{x.get('title')}" in MANUAL or f"{iid}|{x.get('title')}|{x.get('page')}" in MANUAL]
    if not todo: continue
    pdf = ROOT / "sources/pdf" / a.get("sourcePdf", "-")
    doc = fitz.open(pdf) if a.get("sourcePdf") and pdf.exists() else None
    got = 0
    for x in todo:
        k1, k2 = f"{iid}|{x['title']}|{x.get('page')}", f"{iid}|{x['title']}"
        hand = MANUAL[k1] if k1 in MANUAL else MANUAL.get(k2)
        if hand is not None:
            # read by a person from the PDF page (tools/forms_names_manual.json); "" = no printed heading
            if not hand: x.pop("name", None); x["noName"] = True; got += 1; continue      # the page prints no heading: keep the label
            x["name"] = hand; got += 1; total += 1; print(f"{iid[:34]:<34} {x['title'][:28]:<28} -> {hand}  (by hand)"); continue
        if rejected(iid, x["title"]): continue
        lines = []
        if doc and x.get("page") and 0 < x["page"] <= len(doc):
            lines = from_label(doc[x["page"] - 1].get_text().split("\n"), x["title"])
            if len("".join(lines).strip()) < 40: lines = []          # a scan: no text layer
        if not lines: lines = x.get("text") or []
        n = name_from(from_label(ocr_page(pdf, x["page"]), x["title"])) if OCR and doc and x.get("page") and OCRBIN.exists() else ""
        n = n or name_from(lines)
        if not n and CROP and doc and x.get("page") and OCRBIN.exists():
            n = name_from(from_label(ocr_top(pdf, x["page"]), x["title"]))
        if n:
            got += 1; total += 1
            print(f"{iid[:34]:<34} {x['title'][:28]:<28} -> {n}")
            x["name"] = n
    if APPLY and got:      # keep the file's own layout (indent, ASCII escapes) so the diff shows only the names
        src = path.read_text(); m = re.search(r'\n( *)"', src); ind = len(m.group(1)) if m and "\n" in src.strip() else None
        path.write_text(json.dumps(a, ensure_ascii=not re.search(r"[^\x00-\x7f]", src), indent=ind) + ("\n" if src.endswith("\n") else ""))
print("names found:", total, "(written)" if APPLY else "(dry run)")
