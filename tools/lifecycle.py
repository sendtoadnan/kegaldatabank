#!/usr/bin/env python3
"""The life of every law, rule and regulation: made → amended (each amending instrument) → repealed, with the evidence.

usage: python3 tools/lifecycle.py [--write]

Builds data/lifecycle.json (read by the build for the Inspector page, inspector.html) and, with --write, the report
docs/LIFECYCLE_REPORT.md. Evidence, kept apart so a reader can weigh it (as legislation.gov.uk separates "original"
from "revised" text and lists "changes to legislation"):
  made         the instrument's own number and date (`number`, `enacted`)
  in the text  amendment notes printed in the official text: footnotes, notes and bracketed notes ("Substituted vide
               S.R.O. 459/2025 dated 26th March, 2025", "Inserted by the Finance Act, 2024") — grouped by amending
               instrument, with the provisions they touched
  notification an amending notification held in Notifications whose title names the instrument
  later        an amending notification newer than the text (`laterAmendments`, tools/later_amendments.py)
  repeal       a repeal provision of another library instrument naming this one ("The Underwriters Rules, 2015 shall
               stand repealed"), a repealing notification, or the instrument's own status/caution
State: Repealed · Amended · No amendment recorded (never "original" unless nothing at all is recorded and the text is an
"as made" edition). Issues are what needs a person or a fix: repealed by another instrument but shown in force; shown
repealed with no repealing instrument recorded; amendments newer than the text; edition date unknown; the instrument
that replaced it is not in the library; text not verified.
"""
import json, re, sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
M = "january february march april may june july august september october november december".split()
M3 = [m[:3] for m in M]

def norm(t): return re.sub(r"[^a-z0-9]+", " ", (t or "").lower()).strip()
def core(t): return norm(re.sub(r",?\s*\(?((19|20)\d\d)\)?\s*$", "", t or ""))
def year(t):
    m = re.search(r"(18|19|20)\d\d", t or ""); return m.group(0) if m else None

def pdate(t):
    t = t or ""
    for rx in (r"dated\s+(.{6,30})", r"(?:\bof|\bon)\s+(\d.{5,30})"):   # the date after "dated …" is the amending instrument's own
        for m in re.finditer(rx, t):
            d = pdate_any(m.group(1))
            if d: return d
    return pdate_any(t)

def pdate_any(t):
    for rx, order in ((r"(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s+)?([A-Za-z]{3,9}),?\s*((?:19|20)\d\d)", "dmy"), (r"([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*((?:19|20)\d\d)", "mdy"),
                      (r"(\d{1,2})[.\-/](\d{1,2})[.\-/]((?:19|20)\d\d)", "num")):
        for m in re.finditer(rx, t):
            try:
                if order == "dmy" and m.group(2).lower()[:3] in M3: return date(int(m.group(3)), M3.index(m.group(2).lower()[:3]) + 1, int(m.group(1))).isoformat()
                if order == "mdy" and m.group(1).lower()[:3] in M3: return date(int(m.group(3)), M3.index(m.group(1).lower()[:3]) + 1, int(m.group(2))).isoformat()
                if order == "num": return date(int(m.group(3)), int(m.group(2)), int(m.group(1))).isoformat()
            except ValueError: pass
    return ""

SRO = re.compile(r"S\.?\s*R\.?\s*O\.?\s*(?:No\.?\s*)?(\d{1,5})\s*(?:\(\s*[I1lV]+\s*\))?\s*(?:/|of|_|-)\s*((?:19|20)?\d\d)\b", re.I)
ACT = re.compile(r"(?:by|vide|through)\s+(?:the\s+)?((?:[A-Z(][\w&()'’.\-]*\s+){1,10}(?:Act|Ordinance),?\s*(?:19|20)\d\d)")
ACTNO = re.compile(r"\b(Act|Ordinance|Ord\.?)\s+(?:No\.?\s*)?([IVXLC]+)\s+of\s+((?:19|20)\d\d)")
KIND = re.compile(r"\b(substitut|subs\.|insert|ins\.|add|omit|delet|amend|re-?number|repeal|re-?lettered)", re.I)

def amending_refs(text):
    """(instrument, date, kind) for each amendment note in a piece of text."""
    out = []
    if not KIND.search(text or ""): return out
    k = KIND.search(text).group(1).lower()
    kind = {"substitut": "substituted", "subs.": "substituted", "insert": "inserted", "ins.": "inserted", "add": "added", "omit": "omitted", "delet": "omitted", "renumber": "renumbered", "re-number": "renumbered", "repeal": "repealed"}.get(k, "amended")
    d = pdate(text)
    for m in SRO.finditer(text):
        y = m.group(2) if len(m.group(2)) == 4 else ("19" if int(m.group(2)) > 30 else "20") + m.group(2)
        out.append((f"S.R.O. {int(m.group(1))}(I)/{y}", d, kind))
    if not out:
        for m in ACT.finditer(text):
            nm = re.sub(r"\s+", " ", m.group(1)).strip(" ,"); nm = re.sub(r",(?=\d)", ", ", nm)
            if len(nm) < 110: out.append((nm, d, kind))
    if not out:
        for m in ACTNO.finditer(text):
            out.append((f"{'Ordinance' if m.group(1).startswith('Ord') else 'Act'} {m.group(2)} of {m.group(3)}", d or m.group(3), kind))
    return out


STOPW = {"the", "and", "of", "for", "in", "on", "to", "by", "a", "an", "with", "its"}
def toks(t):
    out = set()
    for w in re.findall(r"[a-z]+", re.sub(r"(18|19|20)\d\d", " ", (t or "").lower())):
        if w in STOPW or len(w) < 2: continue
        w = re.sub(r"ies$", "y", w); w = re.sub(r"(?<=[a-z]{3})s$", "", w)
        out.add(w)
    return out
KINDW = {"rule", "regulation", "act", "ordinance", "order", "scheme", "schedule", "manual", "framework"}
def match_title(name, acts_t):
    """the library instrument a title names: same year and kind, at least 75% of the significant words shared"""
    y = year(name); tw = toks(name); kind = tw & KINDW; best, bs = None, 0
    for k, (title, ty, tt) in acts_t.items():
        if y and ty and y != ty: continue
        if kind and (tt & KINDW) and not (kind <= (tt & KINDW)): continue   # a title may hold two kind words: "(Establishment and Regulation) Rules"
        if not tt or not tw: continue
        sc = len(tw & tt) / len(tw | tt)
        if len(tw) >= 3 and len(tw & tt) / len(tw) >= 0.85: sc = max(sc, 0.8)   # a shortened name: its words all within the full title
        elif len(tw) == 2 and tw <= tt and y and ty == y and kind: sc = max(sc, 0.76)   # "NBFC Regulations 2008": both words, the year and the kind
        if sc > bs: best, bs = k, sc
    return best if bs >= 0.75 else None

def status_of(a): return a.get("status") or "in-force"

def provisions(a):
    out = []
    def w(o):
        if isinstance(o, dict):
            if "no" in o and "text" in o: out.append(o)
            for k, v in o.items():
                if k != "schedules": w(v)
        elif isinstance(o, list):
            for v in o: w(v)
    w({k: v for k, v in a.items() if k != "schedules"})
    return out

ROMAN_YEAR = re.compile(r"\bof\s+((?:18|19|20)\d\d)\b")

def made_of(a, notes):
    """(date or year, how) an instrument was made. Never guessed: its own `enacted` date; else the date of the notification held in
    Notifications that carries its S.R.O. number and names it (a word overlap check keeps another regulator's identical number out);
    else only the year, from its number ("S.R.O. 950(I)/2020", "Act No. XIX of 2017") or, last, from its title."""
    if a.get("enacted"): return a["enacted"], ""
    num = a.get("number") or ""
    m = SRO.search(num)
    if m:
        n, y = m.group(1), m.group(2); y = y if len(y) == 4 else ("19" if int(y) > 30 else "20") + y
        ty = year(a["title"])
        if ty and abs(int(ty) - int(y)) > 1: return ty, "year in its title"   # the number held is an amending notification's
        want = set(norm(core(a["title"])).split()) - {"the", "of", "and", "rules", "regulations"}
        best = None
        for r in notes:
            t = r.get("title") or ""
            if re.search(r"draft", t, re.I): continue
            mm = SRO.search(t)
            if not mm or mm.group(1) != n: continue
            yy = mm.group(2); yy = yy if len(yy) == 4 else ("19" if int(yy) > 30 else "20") + yy
            if yy != y or not r.get("date") or not (0 <= int(r["date"][:4]) - int(y) <= 1): continue
            have = set(norm(t).split())
            if want and len(want & have) / len(want) >= 0.6: best = r["date"]; break
        if best: return best, "date of its notification held in Notifications"
        return y, "year from its number"
    m = ROMAN_YEAR.search(num)
    if m: return m.group(1), "year from its number"
    y = year(a["title"])
    return (y, "year in its title") if y else ("", "")

def main():
    acts = {p.stem: json.loads(p.read_text()) for p in sorted((ROOT / "data/acts").glob("*.json"))}
    keys = {k: (core(a["title"]), year(a["title"])) for k, a in acts.items()}
    notes = []
    for f in sorted((ROOT / "data/notifications").glob("*.json")):
        n = json.loads(f.read_text()); notes += n if isinstance(n, list) else next(v for v in n.values() if isinstance(v, list))
    # numbers of notifications published only as drafts or for consultation: never counted as amendments
    drafts = set(); texts = {}
    for f in (ROOT / "data/notices-text").glob("*.json"):
        texts.update(json.loads(f.read_text()))
    DRAFT = re.compile(r"\bdraft amendments?\b|following draft|(is|are) hereby published for (the )?information of all person", re.I)   # a final notification recites "having been previously published", not this
    for r in notes:
        tx = texts.get(r.get("tid") or "", "")[:1500]
        if re.search(r"draft|consultation|proposed", (r.get("title") or ""), re.I) or (DRAFT.search(tx) and not re.search(r"previously published|having been published|been previously", tx, re.I)):
            m = SRO.search((r.get("no") or "") + " " + (r.get("title") or "")) or re.search(r"(\d{1,5})\(I\)/((?:19|20)\d\d)", r.get("no") or "")
            if m: drafts |= {f"S.R.O. {int(m.group(1))}(I)/{m.group(2)}", f"{int(m.group(1))}(I)/{m.group(2)}"}
    # repeal provisions in the library's own text
    repealed_by = {}
    for k, a in acts.items():
        for s in provisions(a):
            t = " ".join(s["text"]) if isinstance(s["text"], list) else str(s["text"])
            if not re.search(r"repeal|cease to have effect|rescind|in supersession", t, re.I): continue
            tn = norm(t)
            for j, (c, y) in keys.items():
                if j == k or len(c) < 14: continue
                for m in re.finditer(re.escape(c), tn):
                    after = tn[m.end():m.end() + 160]
                    if y and y not in tn[m.end():m.end() + 14]: continue
                    # "<title> … shall stand repealed" / "… is hereby repealed": the repeal verb must govern this title
                    if not re.match(r"^[^.;]{0,160}?\b(shall|is|are)\b[^.;]{0,40}\b(stand\s+)?(hereby\s+)?(repealed|rescinded|cease)", after) and not re.search(r"(following|these)[^.;]{0,60}(shall|stand)[^.;]{0,30}repealed[^.;]*$", tn[max(0, m.start() - 600):m.start()]):
                        continue
                    part = bool(re.match(r"^[^.;]{0,40}\b(section|clause|regulation|rule|sub-section|sub-regulation|sub-rule)\s+\(?[0-9ivxl]+", after)) or bool(re.search(r"(clause|section|sub-section|regulation|rule)\s+[\w()]+\s+of\s+(section\s+\w+\s+of\s+)?(the\s+)?$", tn[max(0, m.start() - 60):m.start()]))
                    part = part or bool(re.search(r"repealed\s+to\s+the\s+extent", after))   # "shall stand repealed to the extent that …": a partial repeal
                    part = part or (str(acts[k].get("jurisdiction") or "") in ("Punjab", "Sindh", "Balochistan", "Khyber Pakhtunkhwa") and str(acts[j].get("jurisdiction") or "").startswith("Pakistan"))   # a province repealing a federal Act repeals it there only
                    repealed_by.setdefault(j, []).append({"by": k, "provision": s["no"], "partial": part, "date": acts[k].get("enacted") or ""})
                    break
    acts_t = {k: (a["title"], year(a["title"]), toks(a["title"] + " " + " ".join(a.get("aliases") or []))) for k, a in acts.items()}
    NAMED = re.compile(r"((?:(?:[A-Z(][\w&()'’.\-]*|and|of|for|the|in|on|&)\s+){1,12}(?:Rules|Regulations|Act|Ordinance|Order|Scheme),?\s*(?:18|19|20)\d\d)")
    notes_for = {}
    for r in notes:
        t = r.get("title") or ""
        for m in NAMED.finditer(t):
            nm = re.sub(r"^(?:(?:S\.?R\.?O\.?|Notification|Amendments?|in|to|of|the|Draft|No\.?)\s+|[\d()I/]+\s+)+", "", m.group(1), flags=re.I)
            k = match_title(nm, acts_t)
            if k: notes_for.setdefault(k, []).append(r); break
    AMENDS = {}
    ap = ROOT / "data/amends.json"
    if ap.exists():
        for e in json.loads(ap.read_text())["entries"]: AMENDS.setdefault(e["target"], []).append(e)
    out, issues_all = {}, []
    # hand-checked exceptions (data/lifecycle-overrides.json): a repeal the text names that is conditional, partial or a false match of a title
    ovp = ROOT / "data/lifecycle-overrides.json"
    if ovp.exists():
        for o in json.loads(ovp.read_text())["partial"]:
            for r in repealed_by.get(o["target"], []):
                if r["by"] == o["by"]: r["partial"] = True
    for k, a in acts.items():
        ev = {}
        def add(ref, d, kind, where, source):
            y = re.search(r"((?:19|20)\d\d)\s*$", ref)
            if y and d and d[:4] < y.group(1): d = ""                # a date before the amending instrument's own year is another date in the note
            e = ev.setdefault(ref, {"by": ref, "date": "", "dates": [], "kinds": set(), "where": [], "sources": set()})
            if d: e["dates"].append(d); e["date"] = max(set(e["dates"]), key=lambda x: (e["dates"].count(x), x))   # the date most notes give
            e["kinds"].add(kind); e["sources"].add(source)
            if where and where not in e["where"]: e["where"].append(where)
        for s in ([] if a.get("amendsRecorded") else provisions(a)):
            for fn in s.get("fn") or []:
                for ref, d, kind in amending_refs(fn.get("text", "")): add(ref, d, kind, str(s["no"]), "in the text")
            for nt in s.get("notes") or []:
                for ref, d, kind in amending_refs(nt if isinstance(nt, str) else json.dumps(nt)): add(ref, d, kind, str(s["no"]), "in the text")
            for t in (s["text"] if isinstance(s["text"], list) else [str(s["text"])]):
                for br in re.findall(r"\[([^\[\]]{0,200}(?:substituted|inserted|added|omitted)[^\[\]]{0,200})\]", t, re.I):
                    for ref, d, kind in amending_refs(br): add(ref, d, kind, str(s["no"]), "in the text")
        for x in a.get("schedules") or []:
            for t in x.get("text") or []:
                for br in re.findall(r"\(([^()]{0,160}(?:inserted|substituted|omitted|replaced)[^()]{0,160})\)|\[([^\[\]]{0,200}(?:substituted|inserted|added)[^\[\]]{0,200})\]", t, re.I):
                    for ref, d, kind in amending_refs(br[0] or br[1]): add(ref, d, kind, x["title"][:40], "in the text")
        for x in AMENDS.get(k, []):
            b = acts.get(x["by"])
            add(f"{b['title']} ({b['number']})" if b else x["by"], x.get("date") or (b or {}).get("enacted") or "", x.get("kind") or "amended", x.get("where") or "", x.get("source") or "recorded by hand")
        c, y = keys[k]
        for r in notes_for.get(k, []):
            t = r.get("title") or ""
            if re.search(r"draft|consultation|proposed|explanation|clarification", t, re.I) or not re.search(r"amend|substitut|insert|omit|repeal", t, re.I): continue
            if (r.get("k") or r.get("kind") or "") in ("circular", "directive", "guideline") or re.match(r"\s*circular", t, re.I): continue
            m = SRO.search((r.get("no") or "") + " " + t)
            ref = f"S.R.O. {int(m.group(1))}(I)/{m.group(2)}" if m else (r.get("no") or t[:80])
            add(ref, r.get("date") or "", "repealed" if re.search(r"repeal", t, re.I) and not re.search(r"amend", t, re.I) else "amended", "", "notification")
        for x in a.get("laterAmendments") or []:
            add(x.get("no") or x.get("title", "")[:80], x.get("date") or "", "amended", "", "later")
        amend = sorted(({**{x: y for x, y in e.items() if x != "dates"}, "kinds": sorted(e["kinds"]), "sources": sorted(e["sources"])} for e in ev.values() if e["by"].split(" ")[-1] not in drafts and e["by"] not in drafts), key=lambda e: (e["date"] or "9999", e["by"]))
        rep = repealed_by.get(k, [])
        if status_of(a) == "repealed" and not [r for r in rep if not r["partial"]]:
            # repealed by a notification or by a law outside the library: the instrument's own note says by what and when
            m = re.search(r"(?:Repealed|repealed|Rescinded|Superseded)\s+(?:in full\s+|in Pakistan\s+)?(?:\([^)]*\)\s*)?(?:by|vide|through)\s+(.{4,220}?)(?:\.\s+[A-Z(]|;|$)", a.get("caution") or "")
            if m:
                rep = rep + [{"by": "", "text": re.sub(r"\s+of\s+\d{1,2}\s+\w+\s+\d{4}.*$", "", m.group(1)).strip(" ,"), "provision": "", "partial": False, "date": pdate(m.group(1)) or ""}]
        full_rep = [r for r in rep if not r["partial"]]
        status = a.get("status") or "in-force"
        state = "repealed" if status == "repealed" else ("amended" if amend or [r for r in rep if r["partial"]] else "no amendment recorded")
        issues = []
        if full_rep and status != "repealed":
            issues.append({"code": "repealed-shown-in-force", "text": f"Repealed by {acts[full_rep[0]['by']]['title']} ({acts[full_rep[0]['by']].get('unit', 'section').lower()} {full_rep[0]['provision']}) but shown as in force"})
        if status == "repealed" and not (a.get("replacedBy") or full_rep or re.search(r"repeal", a.get("caution") or "", re.I)):
            issues.append({"code": "repeal-unexplained", "text": "Shown as repealed, but no repealing instrument is recorded"})
        if a.get("replacedBy") and a["replacedBy"] not in acts:
            issues.append({"code": "replacement-missing", "text": f"Replaced by '{a['replacedBy']}', which is not in the library"})
        if a.get("laterAmendments"):
            issues.append({"code": "amendments-pending", "text": f"{len(a['laterAmendments'])} amending notification(s) newer than the text"})
        if not a.get("lastAmended") and not re.search(r"as made|as enacted|as notified", str(a.get("amendedUpToLabel") or ""), re.I):
            issues.append({"code": "edition-date-unknown", "text": "The date this text is up to is not recorded"})
        if (a.get("verification") or {}).get("status") != "verified":
            issues.append({"code": "unverified", "text": "Text not verified against an official copy"})
        replaces = sorted({r_k for r_k, lst in repealed_by.items() for r in lst if r["by"] == k and not r["partial"]} | {j for j, b in acts.items() if b.get("replacedBy") == k})
        out[k] = {"id": k, "title": a["title"], "type": a.get("type", ""), "number": a.get("number", ""), "made": made_of(a, notes)[0], "madeHow": made_of(a, notes)[1],
                  "edition": a.get("amendedUpToLabel") or "", "editionDate": a.get("lastAmended") or "", "status": status, "state": state,
                  "replacedBy": a.get("replacedBy") or "", "repealedBy": rep, "replaces": replaces, "amendments": amend, "issues": issues,
                  "categories": a.get("categories") or [], "parent": a.get("parent") or "", "aliases": a.get("aliases") or []}
        issues_all += [(k, i) for i in issues]
    data = {"generated": date.today().isoformat(), "instruments": list(out.values())}
    (ROOT / "data/lifecycle.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
    from collections import Counter
    print("instruments", len(out), dict(Counter(v["state"] for v in out.values())))
    print("issues", dict(Counter(i["code"] for _, i in issues_all)))
    for k, i in issues_all:
        if i["code"] in ("repealed-shown-in-force", "repeal-unexplained", "replacement-missing"): print(f"  {i['code']:<24} {k:<55} {i['text'][:110]}")
    if "--write" in sys.argv: report(out, drafts)

def report(out, drafts=frozenset()):
    from collections import Counter
    L = ["# Lifecycle of the laws, rules and regulations", "",
         f"Made by `tools/lifecycle.py` on {date.today().isoformat()} (shown on the site as the Inspector, `inspector.html`). For every instrument: how it was made, each amending instrument found (with where the evidence is), and its repeal. Evidence comes from the amendment notes printed in the official text, the amending notifications held in Notifications, notifications newer than the text, and the repeal provisions of other instruments in the library.", "",
         "## Summary", "", "| State | Instruments |", "|---|---|"]
    for s, n in Counter(v["state"] for v in out.values()).most_common(): L.append(f"| {s} | {n} |")
    ic = Counter(i["code"] for v in out.values() for i in v["issues"])
    L += ["", "| Issue | Instruments |", "|---|---|"] + [f"| {c} | {n} |" for c, n in ic.most_common()]
    L += ["", "## Instruments needing action", ""]
    for v in sorted(out.values(), key=lambda v: v["title"]):
        serious = [i for i in v["issues"] if i["code"] not in ("unverified", "edition-date-unknown")]
        if serious: L.append(f"- **{v['title']}** ({v['state']}): " + "; ".join(i["text"] for i in serious))
    L += ["", "## Every instrument", "", "| Instrument | Made | Text up to | State | Amending instruments | Repealed by | Replaces |", "|---|---|---|---|---|---|---|"]
    titles = {v["id"]: v["title"] for v in out.values()}
    for v in sorted(out.values(), key=lambda v: v["title"]):
        am = ", ".join(f"{e['by']}{' (' + e['date'] + ')' if e['date'] else ''}" for e in v["amendments"][:12]) + (f" … +{len(v['amendments']) - 12}" if len(v["amendments"]) > 12 else "")
        rb = "; ".join(f"{titles.get(r['by'], r['by'])} {r['provision']}{' (part)' if r['partial'] else ''}" for r in v["repealedBy"]) or (titles.get(v["replacedBy"], v["replacedBy"]) if v["status"] == "repealed" else "")
        L.append(f"| {v['title'].replace('|', '/')} | {v['number'] or ''} {v['made']} | {v['edition'][:40].replace('|', '/')} | {v['state']} | {am.replace('|', '/') or '—'} | {rb.replace('|', '/') or '—'} | {', '.join(titles.get(r, r) for r in v['replaces']).replace('|', '/') or '—'} |")
    # instruments that amending notifications name but the library does not hold
    have_y = {(core(v["title"]), year(v["title"])) for v in out.values()}
    miss, circ = {}, {}
    for f in sorted((ROOT / "data/notifications").glob("*.json")):
        n = json.loads(f.read_text()); recs = n if isinstance(n, list) else next(x for x in n.values() if isinstance(x, list))
        for r in recs:
            t = r.get("title") or ""
            if re.search(r"draft|consultation", t, re.I): continue
            if (r.get("no") or "").strip() in drafts or re.sub(r"^S\.R\.O\.\s*", "", (r.get("no") or "").strip()) in drafts: continue   # a draft (read from its text), not an amendment
            m = re.search(r"(?i:amend)\w*\s+(?i:to|in|of)\s+(?:(?i:the)\s+)?(?:(?i:rules?|chapter)\s+[^,]{1,40}?\s+(?i:of)\s+(?:(?i:the)\s+)?)?((?:(?:[A-Z(][\w&()'’.\-]*|and|of|for|the|in|on|&)\s+){1,12}(?:Rules|Regulations|Act|Ordinance|Order|Scheme),?\s*(?:18|19|20)\d\d)", t)
            if not m: continue
            nm = re.sub(r"\s+", " ", m.group(1)).strip()
            if re.match(r"(?i)(?:the\s+)?(?:\w+\s+)?(?:schedule|chapter)\b", nm):     # "Schedule II of the NBFC Rules, 2003": the instrument is the one named after "of"
                nm = re.sub(r"(?i)^.*?\bof\s+(?:the\s+)?", "", nm, count=1)
            if re.search(r"(?i)\(?chapter\s+[ivxlc\d]+", nm) and re.search(r"(?i)\bof\s", nm):   # "Customs Agents Licensing Rules (Chapter VIII) of Customs Rules, 2001"
                nm = re.split(r"(?i)\bof\s+(?:the\s+)?", nm)[-1]
            nm = re.sub(r"(?i)^.*?\bsche\w*dule\s+(?:table\s+\w+\s+|of\s+(?:the\s+)?)?", "", nm)   # "First Schedule Table B..", "Sixth Scehedule of .."
            c = core(nm)
            if len(c) >= 10 and any(len(core(al)) >= 10 and (core(al) in c or c in core(al)) and (year(al) or year(v["title"])) == year(nm) for v in out.values() for al in (v.get("aliases") or [])): continue
            if len(c) < 10 or match_title(nm, {v["id"]: (v["title"], year(v["title"]), toks(v["title"] + " " + " ".join(v.get("aliases") or []))) for v in out.values()}): continue
            (circ if r.get("kind") == "circular" else miss).setdefault(nm, []).append(f"{r.get('no') or ''} ({r.get('date') or ''})".strip())   # circulars explain amendments, they never make them
    L += ["", "## Amended by notifications we hold, but not in the library", "", f"{len(miss)} instruments; each with the amending notifications held in Notifications.", ""]
    L += [f"- {k}: {', '.join(sorted(set(v))[:6])}{' …' if len(set(v)) > 6 else ''}" for k, v in sorted(miss.items())]
    L += ["", "## Named only in circulars about amendments, not in the library", "", "Circulars explain amendments made by others (usually a Finance Act or an S.R.O.); listed so the gap stays visible.", ""]
    L += [f"- {k}: circular {', '.join(sorted(set(v))[:6])}" for k, v in sorted(circ.items())]
    (ROOT / "docs/LIFECYCLE_REPORT.md").write_text("\n".join(L) + "\n")
    print("written docs/LIFECYCLE_REPORT.md")

if __name__ == "__main__":
    main()
