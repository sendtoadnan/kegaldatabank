#!/usr/bin/env python3
"""Give each schedule, annexure and form its printed name, read from the official PDF page it starts on.

usage: python3 tools/forms_names.py [<id> ...] [--apply]

For schedules whose title is only a label ("Annexure-B", "FORM-A [See rule 4(1)]", "Form P-1"), the name is read
from the first lines of its PDF page (or of its own text when the PDF is not held): fee notes, letterheads, place
and date lines, the label itself and bracketed references are skipped; the heading is a run of lines in capitals or
a line that opens like a form's name ("Application for …", "Notice of …"). It is stored as `name` in the schedule
(the build shows "Form P-1 — <name>" in Find a form). Nothing is guessed: no heading found, no name. Scans without a
text layer are left alone. Prints every name found, for a person to look over.
"""
import json, re, sys
from pathlib import Path
import fitz

ROOT = Path(__file__).resolve().parent.parent
args = [a for a in sys.argv[1:] if not a.startswith("--")]; APPLY = "--apply" in sys.argv
LABEL = re.compile(r"^\s*\[?\s*(?:THE\s+)?(?:(?:FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH|ELEVENTH|TWELFTH)\s+SCHEDULE|(?:FORM|ANNEXURE|ANNEX|APPENDIX|SCHEDULE)[\s\-–:.]*(?:NO\.?\s*)?[A-Za-z0-9\-–.]*)", re.I)
SKIP = re.compile(r"^\s*(\[|\(|fee\b|to be stamped|insert\b|sr\.?\s*no|s\.\s*no|no\.\s|islamabad|karachi|lahore|dated?\b|securities and exchange commission|state bank|intellectual property|government of|the gazette|page \d|part\s*-?\s*[ivx1-9]+\b|\d|_|\.{3}|registrar\b|to\b|from\b|sir\b|dear\b|subject\b|ref\b|\*|of the\b|first\b|second\b|schedule\b|under section|form\b|annexure\b|annex\b|appendix\b|figures in|note\b|reverse\b|on (non-)?judicial|stamp\b|rs\.?\b|company registration office|business centre|<|no:|following\b|whereas\b|nomenclature|sr\.?$)", re.I)
HEAD = re.compile(r"^(application|notice|return|declaration|certificate|particulars|statement|register|consent|report|form of|format|undertaking|affidavit|agreement|licen[cs]e|list|schedule of|request|intimation|memorandum|articles|petition|order|summons|bond|power of attorney|deed|letter|information|details|contents|criteria|fit and proper|fees?\b|amount of fees|pattern|proxy|resolution|nomination|authority|certified|annual|half[- ]yearly|quarterly|monthly|prospectus|offer|circular|balance sheet|profit and loss|cash flow|revenue account|time frame|conditions|countries|table|composition|code of|terms|questionnaire|checklist|guarantee|indemnity|receipt|challan|invoice|claim|appeal|objection|opposition|renewal|registration|transfer|assignment|withdrawal|surrender|cancellation|change|alteration|grant|refusal|search|examination|reply|response|verification|accounts?\b|ledger|record|minutes|standard|procedure|guidelines|disclosure|summary|schedule for|eligibility|requirements|documents)", re.I)
KEEP_UP = {"pakistan": "Pakistan", "secp": "SECP", "cnic": "CNIC", "ntn": "NTN", "cuin": "CUIN", "ipo": "IPO", "llp": "LLP", "nbfc": "NBFC", "reit": "REIT", "psx": "PSX", "cdc": "CDC", "sbp": "SBP", "ifd": "IFD", "takaful": "takaful"}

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
    out = re.sub(r"[\s_*]+$|\s+(as on|as at)$", "", out).strip(" :;,.—–-")
    out = out[:1].upper() + out[1:]
    if len(out) > 150: out = re.sub(r"\s\S*$", "", out[:147]) + "…"
    # nothing that looks like a letterhead, a table header or misread scan text
    junk = len(re.findall(r"[}{•|~^<>]|-{2,}|\.{2,}|_{3,}", out)) or re.search(r"[a-z]\d|\d[a-z]{2}", out, re.I) and not re.search(r"\b(19|20)\d\d\b|\b\d+\(", out)
    junk = junk or re.search(r"[\\;]|gazet|\bot\b|\bex\w*\d", out, re.I) or re.match(r"^[\w ]+(ordinance|act|rules|regulations),? (19|20)\d\d$", out, re.I)
    if junk or re.match(r"^(copyright board|registration no|cnic|particulars relevant|fo ?rm\b|name of|signature|date\b|serial)", out, re.I) or len(out.split()) < 2:
        return ""
    return out if len(out) >= 6 else ""

def bare(title):
    return re.sub(r"[\[(][^\])]*[\])]?", "", LABEL.sub("", title or "")).strip(" -–—:.")

ids = args or sorted(p.stem for p in (ROOT / "data/acts").glob("*.json"))
total = 0
for iid in ids:
    path = ROOT / "data/acts" / f"{iid}.json"; a = json.loads(path.read_text())
    sch = a.get("schedules") or []
    todo = [x for x in sch if len(bare(x.get("title"))) < 6 and not x.get("name")]
    if not todo: continue
    pdf = ROOT / "sources/pdf" / a.get("sourcePdf", "-")
    doc = fitz.open(pdf) if a.get("sourcePdf") and pdf.exists() else None
    got = 0
    for x in todo:
        lines = []
        if doc and x.get("page") and 0 < x["page"] <= len(doc):
            lines = doc[x["page"] - 1].get_text().split("\n")
            # the page may start with the end of the previous form: begin at this form's own label when it is on the page
            lab = re.sub(r"[\s\-–]+", "", LABEL.match(x["title"]).group(0)).lower() if LABEL.match(x["title"] or "") else ""
            at = next((k for k, l in enumerate(lines) if lab and re.sub(r"[\s\-–]+", "", l).lower().startswith(lab)), None)
            if at is not None: lines = lines[at:]
            if len("".join(lines).strip()) < 40: lines = []          # a scan: no text layer
        if not lines: lines = x.get("text") or []
        n = name_from(lines)
        if n:
            got += 1; total += 1
            print(f"{iid[:34]:<34} {x['title'][:28]:<28} -> {n}")
            x["name"] = n
    if APPLY and got: path.write_text(json.dumps(a, ensure_ascii=False, indent=1) + "\n")
print("names found:", total, "(written)" if APPLY else "(dry run)")
