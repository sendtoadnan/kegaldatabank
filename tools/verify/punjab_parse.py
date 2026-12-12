"""Parse a Punjab Laws Online consolidated PDF (text layer) into chapters and sections; footnotes dropped.
usage: punjab_parse.py <pdf> <act json> [first body page 1-based]"""
import fitz, re, json, sys
pdf, outp = sys.argv[1], sys.argv[2]
d = fitz.open(pdf)
FN = re.compile(r'^\s*\d{1,2}\s?(Substituted|Inserted|Added|Omitted|Renumbered|Now|Subs|Words|The words|The figure|The |See|Existing|Section|Sub-section|Clause|Paragraph|Entire|Proviso|Explanation|Full stop|Article|Schedule|Repealed|Original|Figures|Word|Comma|For|These|Amended|Deleted|Re-numbered|Previously|Earlier|Sub|Heading|Marginal)', re.I)
D = r'[−–—\-]'
SEC = re.compile(r'^(?:\d{0,2}\[)?(\d{1,3})(?:[- ]?([A-Z]{1,2}))?\.\s+(.+?)\.\s*' + D + r'\s*(.*)$')
SEC2 = re.compile(r'^(?:\d{0,2}\[)?(\d{1,3})(?:[- ]?([A-Z]{1,2}))?\.\s+([A-Z][^.]{2,150})\.?\s*$')
CH = re.compile(r'^CHAPTER\s+([IVXL]+)\s*$', re.I)
lines = []
start = int(sys.argv[3]) - 1 if len(sys.argv) > 3 else 0
for pn in range(start, len(d)):
    L = d[pn].get_text().split('\n'); n = len(L); cut = n
    for i, l in enumerate(L):
        if i > n * 0.3 and FN.match(l): cut = i; break
    for l in L[:cut]:
        t = re.sub(r'\s+', ' ', l).strip()
        if not t or re.fullmatch(r'\d{1,3}', t) or re.match(r'^(The Punjab Laws|The Punjab Trusts Act 2020 \(XXI of 2020\))$', t) or re.match(r'^\d{1,3}\s*The Punjab Laws$', t) or re.match(r'^The Punjab Laws\s*\d*$', t): continue
        lines.append((pn + 1, t))
# join lines that are only a number/clause label with the next line
j=[]; k=0
while k<len(lines):
    pg,t=lines[k]
    if k+1<len(lines) and (re.fullmatch(r'(?:\d{0,2}\[)?\d{1,3}(?:[- ]?[A-Z]{1,2})?\.',t) or re.fullmatch(r'[\[>]?\(\w{1,4}\)',t)):
        jt=t+' '+lines[k+1][1]; k+=2
        if re.fullmatch(r'(?:\d{0,2}\[)?\d{1,3}(?:[- ]?[A-Z]{1,2})?\.',t) and not re.search(r'\.\s*[\u2212\u2013\u2014\-]',jt) and k<len(lines) and re.search(r'\.\s*[\u2212\u2013\u2014\-]',lines[k][1][:70]):
            jt+=' '+lines[k][1]; k+=1
        j.append((pg,jt))
    else: j.append((pg,t)); k+=1
lines=j
# join a line that is only a section number ("15." then heading on next)
parts = []; cur_ch = None; sec = None; chap_title = None
def newsec(no, title, first, page):
    global sec
    sec = {'no': no, 'title': title.strip(), 'page': page, 'text': [first] if first else []}
    parts[-1]['sections'].append(sec)
i = 0
body = False
while i < len(lines):
    pg, t = lines[i]
    m = CH.match(t)
    if m and i + 1 < len(lines):
        title = lines[i + 1][1].strip()
        if body or True:
            parts.append({'heading': f'Chapter {m.group(1)} — {title.title() if title.isupper() else title}', 'sections': []}); sec = None; i += 2; body = True if len(parts) and any(p['sections'] for p in parts) or body else body
            continue
    m = SEC.match(t)
    if m and parts:
        no = m.group(1) + (m.group(2) or ''); newsec(no, m.group(3), m.group(4).strip(), pg); i += 1; continue
    m = SEC2.match(t)
    if m and parts and i + 1 < len(lines) and re.match(r'^[\(\[“A-Z]', lines[i + 1][1]):
        no = m.group(1) + (m.group(2) or ''); newsec(no, m.group(3), '', pg); i += 1; continue
    if sec is not None:
        # attach; a line starting "(n)" or "(a)" starts a new paragraph, otherwise join
        if re.match(r'^[\(\[>]?\(?[0-9a-zA-Z]{1,4}\)', t) or not sec['text']:
            sec['text'].append(('>' if re.match(r'^\(?[a-z]{1,2}\)|^\(?[ivx]+\)', t) else '') + t)
        else:
            sec['text'][-1] += ' ' + t
    i += 1
# drop contents-list chapters (their sections have no text)
parts = [p for p in parts if any(s['text'] for s in p['sections'])]
for p in parts: p['sections'] = [s for s in p['sections'] if s['text']]
a = json.load(open(outp))
a['parts'] = parts
json.dump(a, open(outp, 'w'), ensure_ascii=False, indent=1); open(outp, 'a').write('\n')
nos = [s['no'] for p in parts for s in p['sections']]
print(len(nos), 'sections', nos[:6], nos[-6:])
