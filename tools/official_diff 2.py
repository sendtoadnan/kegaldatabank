#!/usr/bin/env python3
"""Compare an instrument's text with its official file word by word and, where asked, correct small reading slips from the official wording.

usage: python3 tools/official_diff.py <id> <official.pdf|.docx> [more files] [--apply] [--show 40]
The official file takes precedence over a printed edition. Only small differences are corrected (a replaced word that looks like
the official word: same length +-2 and at least 60% of the letters in common, one to three words at a time). Anything longer
(words added or dropped, a different clause) is only listed: that is a later amendment or a different text, for a person to decide.
Prints the share of the instrument's words found in the official file before and after.
"""
import difflib, json, re, sys, zipfile, collections
from pathlib import Path
import fitz
ROOT = Path(__file__).resolve().parent.parent
args = [a for a in sys.argv[1:] if not a.startswith("--") and not a.isdigit()]
APPLY = "--apply" in sys.argv
SHOW = int(sys.argv[sys.argv.index("--show") + 1]) if "--show" in sys.argv else 30
iid, files = args[0], args[1:]
N = lambda w: re.sub(r"[\W_]+", "", w.lower())

def official_tokens(path):
    if path.endswith(".txt"):
        text = re.sub(r"<<<page \d+>>>", " ", Path(path).read_text())
    elif path.endswith(".docx"):
        x = zipfile.ZipFile(path).read("word/document.xml").decode("utf8", "ignore")
        text = " ".join("".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", para)) for para in x.split("</w:p>"))   # runs of one paragraph are joined without spaces (Word splits words into runs)
    else:
        d = fitz.open(path); lines = []
        for p in d:
            for ln in p.get_text().split("\n"):
                t = ln.strip()
                if not t or re.fullmatch(r"\d{1,3}", t) or re.fullmatch(r"(?i)page\s+\d+\s+of\s+\d+", t): continue
                lines.append(t)
        text = " ".join(lines)
    return [t for t in text.split() if N(t)]

act_path = ROOT / "data/acts" / f"{iid}.json"
raw = act_path.read_text(); act = json.loads(raw)
paras = []   # (container list, index) of every text paragraph in sections and schedules, in reading order
for part in act["parts"]:
    for s in part["sections"]: paras += [(s["text"], i) for i in range(len(s["text"]))]
for sc in act.get("schedules", []):
    if sc.get("text"): paras += [(sc["text"], i) for i in range(len(sc["text"]))]
ours = []   # (paragraph number, start, end, normalised word)
for k, (lst, i) in enumerate(paras):
    p = lst[i]
    if p.startswith("|"): continue
    body = re.sub(r"\{fn:[^}]*\}", lambda m: " " * len(m.group(0)), p)
    for m in re.finditer(r"\S+", body):
        if N(m.group(0)): ours.append((k, m.start(), m.end(), N(m.group(0))))
off = []
for f in files: off += official_tokens(f)
offn = [N(t) for t in off]
sm = difflib.SequenceMatcher(None, [o[3] for o in ours], offn, autojunk=False)
ops = sm.get_opcodes()
fix, listed = [], []
for tag, i1, i2, j1, j2 in ops:
    if tag == "equal": continue
    a = [o[3] for o in ours[i1:i2]]; b = offn[j1:j2]
    if tag == "replace" and len(a) == len(b) and len(a) <= 3 and all(abs(len(x) - len(y)) <= 2 and difflib.SequenceMatcher(None, x, y).ratio() >= 0.6 for x, y in zip(a, b)):
        fix.append((i1, i2, off[j1:j2]))
    elif tag in ("replace", "delete", "insert") and (i2 - i1) + (j2 - j1) > 0:
        listed.append((tag, " ".join(a)[:80], " ".join(b)[:80], i1))
tot = len(ours)
def cover():
    c = collections.Counter(offn); miss = 0
    for o in ours:
        if c[o[3]] > 0: c[o[3]] -= 1
        else: miss += 1
    return 100 * miss / max(tot, 1)
print(f"{iid}: {tot} words; not in the official file: {cover():.1f}%; small slips found: {len(fix)}; larger differences: {len(listed)}")
for tag, a, b, i in listed[:SHOW]: print(f"   {tag:8s} ours: {a!r:60s} official: {b!r}")
if APPLY and fix:
    byp = collections.defaultdict(list)
    for i1, i2, new in fix:
        for o, nt in zip(ours[i1:i2], new): byp[o[0]].append((o[1], o[2], nt))
    for k, edits in byp.items():
        lst, i = paras[k]; p = lst[i]
        for st, en, nt in sorted(edits, reverse=True): p = p[:st] + nt + p[en:]
        lst[i] = p
    act_path.write_text(json.dumps(act, ensure_ascii=False, indent=1 if raw.startswith('{\n "') else 2) + ("\n" if raw.endswith("\n") else ""))
    for k, edits in byp.items(): pass
    print(f"corrected {len(fix)} small slips from the official wording")
