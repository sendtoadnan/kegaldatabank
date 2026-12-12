"""Read the Khyber Pakhtunkhwa Stamp Act, 1899 (KP Code PDF "Updated till XVIII of 2025") into sections with their own footnotes.
The PDF prints the text in a left column (x < 495), marginal headings in a right column and footnotes at the foot of each page.
usage: kp_parse.py <pdf> <act json> [--rows <schedule rows json>]"""
import fitz, re, json, sys
pdf, outp = sys.argv[1], sys.argv[2]
d = fitz.open(pdf)
BODY0, BODY1 = 5, 45          # 1-based pages of the Act's text (the Schedule begins in the middle of page 45)
FOOTSTART = re.compile(r'^\s*\d{1,2}\.?\s+(Subs|Ins|Rep|Inserted|Substituted|Omitted|Added|Deleted|Amended|Words?|Figures?|The |Renumbered|Re-?numbered|Brought|Section|Sub-?section|Clause|Entry|Article|Proviso|Full|Colon|Comma|Repealed|Existing|See|Vide|Now|This|It|Ins\.|Subs\.|Substitut|Omit)', re.I)
# contents list (pages 1-4): section number -> title
ct = {}; cl = []
for pn in range(0, 4):
    for l in d[pn].get_text().split('\n'):
        l = re.sub(r'\s+', ' ', l).strip()
        if l: cl.append(l)
i = 0
while i < len(cl):
    m = re.match(r'^(\d{1,3}(?:\s?-?\s?[A-Z])?)\.\s*(.*)$', cl[i])
    if m and not re.match(r'^\d+ \| P', cl[i]):
        no = re.sub(r'[\s-]', '', m.group(1)); t = m.group(2)
        j = i + 1
        while j < len(cl) and not re.match(r'^(\d{1,3}(?:\s?-?\s?[A-Z])?)\.|^CHAPTER|^SCHEDULE|^[A-Z] ?[—-]|^\d+ \| P|^THE STAMP ACT|^SECTIONS|^PREAMBLE', cl[j]):
            t += ' ' + cl[j]; j += 1
        if not t and j < len(cl) and not re.match(r'^\d', cl[j]): t = cl[j]; j += 1
        ct[no] = t.strip(' .') if t else ''
        i = j
    else: i += 1
lines = []   # (page, kind, y, text) kind: 'b' body, 'm' margin
foot = {}    # page -> {n: text}
for pn in range(BODY0 - 1, BODY1):
    pl = []
    for b in d[pn].get_text('dict')['blocks']:
        if b.get('type') != 0: continue
        for l in b['lines']:
            t = re.sub(r'\s+', ' ', ''.join(sp['text'] for sp in l['spans'])).strip()
            if not t: continue
            x0, y0, x1, y1 = l['bbox']
            if y1 <= 54 and re.search(r'P a g e|THE STAMP ACT', t): continue
            marg = x0 >= 495 or (b['bbox'][0] >= 290 and b['bbox'][2] >= 495)
            pl.append((round(y0), x0, marg, t))
    pl.sort(key=lambda r: (r[0], r[1]))
    fy = next((r[0] for r in pl if r[0] > 300 and not r[2] and r[1] < 100 and re.match(r'^1\s*(?:\.+\s*|\s+)[A-Za-z"“(]', r[3])), None)
    fn = {}; cur = None
    for y, x, marg, t in pl:
        if fy is not None and y >= fy - 1:
            m = re.match(r'^(\d{1,2})\s*(?:\.+\s*|\s+)(?=[A-Za-z"“(])(.*)$', t)
            if m and int(m.group(1)) == (max(fn) + 1 if fn else 1): cur = int(m.group(1)); fn[cur] = m.group(2)
            elif cur is not None: fn[cur] += ' ' + t
            continue
        lines.append((pn + 1, 'm' if marg else 'b', y, t))
    foot[pn + 1] = fn
# body lines -> sections
SEC = re.compile(r'^(\d?\[)?\s*(\d{1,3})(?:\s?-?\s?([A-Z]))?\s?\]?\s*\.\s*(.*)$')
CH = re.compile(r'^CHAPTER\s*([IVX\d]+)\s*$', re.I)
USED = []
def conv(pg, t):
    f = foot.get(pg, {})
    def sub(m):
        n = int(m.group(1))
        if n in f:
            USED.append((id(sec), pg, n)); return '[{fn:%d-%d}' % (pg, n)
        return m.group(0)
    return re.sub(r'(?<![\w.,])(\d{1,2})\s?\[', sub, t)
RUN = []
parts = []; sec = None; last = 0; chap = None; pending_marg = []
body = [l for l in lines if l[1] == 'b']; marg = [l for l in lines if l[1] == 'm']
def title_for(pg, y, no):
    t = ct.get(no, '')
    if t: return t
    m = [x[3] for x in marg if x[0] == pg and -6 <= x[2] - y <= 30]
    return ' '.join(m)
k = 0
while k < len(body):
    pg, _, y, t = body[k]
    if re.match(r'^\d?\[?\s*SCHEDULE', t): break
    if t.strip() == 'ADJUDICATION AS TO STAMPS' and not any('Chapter III' in p['heading'] for p in parts):
        parts.append({'heading': 'Chapter III — Adjudication As To Stamps', 'sections': []}); sec = None; k += 1; continue
    m = CH.match(t)
    if m:
        title = body[k + 1][3] if k + 1 < len(body) else ''
        parts.append({'heading': f'Chapter {"I" if m.group(1) == "1" else m.group(1)} — {title.title() if title.isupper() else title}', 'sections': []}); sec = None; k += 2; continue
    m = SEC.match(t)
    if m and parts:
        n = int(m.group(2)); L = m.group(3) or ''
        ok = (n == last + 1 and not L) or (n == last and L) or (n == last + 1 and L == '') or (n == last + 2 and not L and (str(last + 1) in ct) is False and False)
        if n == last and not L: ok = False
        if ok:
            no = str(n) + L; last = n if not L else n
            sec = {'no': no, 'title': title_for(pg, y, no), 'page': pg, 'text': [], '_pg': []}
            if not sec['title']: RUN.append(sec)
            parts[-1]['sections'].append(sec)
            rest = (m.group(1) or '') + m.group(4)
            if rest.strip(): sec['text'].append(conv(pg, rest.strip())); sec['_pg'].append(pg)
            k += 1; continue
    if sec is not None:
        if re.match(r'^[\[\d]*\(?[0-9a-zA-Z]{1,4}\)', t) or not sec['text']:
            sec['text'].append(conv(pg, t)); sec['_pg'].append(pg)
        else: sec['text'][-1] += ' ' + conv(pg, t)
    k += 1
for sc in RUN:
    m = re.match(r'^[\d\[\-—–\s]*([^.]{3,160}?)\.\s*[—–-]+\s*(.*)$', sc['text'][0]) if sc['text'] else None
    if m: sc['title'] = m.group(1).strip(); sc['text'][0] = (re.match(r'^[\d\[]*', sc['text'][0]).group(0) + m.group(2)).strip()
    elif sc['no'] == '76A': sc['title'] = 'Delegation of certain powers'
for p in parts:
    for s_ in p['sections']:
        used = set()
        for idx, t in enumerate(s_['text']):
            for m in re.finditer(r'\{fn:(\d+)-(\d+)\}', t): used.add((int(m.group(1)), int(m.group(2))))
            s_['text'][idx] = ('>' if re.match(r'^\(?[a-z]{1,2}\)|^\(?[ivx]+\)', t) else '') + t
        s_['fn'] = [{'n': '%d-%d' % (pg, n), 'text': foot[pg][n]} for pg, n in sorted(used)]
        if not s_['fn']: del s_['fn']
        del s_['_pg']
a = json.load(open(outp))
a['parts'] = parts
json.dump(a, open(outp, 'w'), ensure_ascii=False, indent=1); open(outp, 'a').write('\n')
nos = [s['no'] for p in parts for s in p['sections']]
print(len(nos), 'sections', nos[:5], nos[-4:], 'footnotes', sum(len(s.get('fn', [])) for p in parts for s in p['sections']), 'contents titles', len(ct))
print('in contents, not parsed:', [x for x in ct if x not in nos]); print('parsed, not in contents:', [x for x in nos if x not in ct])
