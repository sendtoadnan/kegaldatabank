"""Read a Stamp Act Schedule I laid out as three columns (article | description | duty) from an official PDF's text layer
into table rows by position on the page.  usage: schedule_rows.py <pdf> <first page> <last page> <duty column x> [--json out]
A duty line is paired with the item (a line opening "(a)", "(i)", "(1)" or an article heading) at or above it on the page.
The pairing is by position, so the result is a reading aid: it is checked against the PDF page, never relied on alone."""
import fitz, re, sys, json
pdf, lo, hi, dx = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), float(sys.argv[4])
d = fitz.open(pdf)
ART2 = re.compile(r'^\d{0,2}\[(\d{1,3}[A-Z]?)\.\s*(.*)$')
FOOT = re.compile(r'^_{8,}|^\d{1,2}\s*\.*\s*(Subs|Ins|Omit|Added|Add\b|Rep|The [Ww]ord|The [Oo]riginal|See|Deleted\s+(?:vide|by|through|under)|Inserted|Substituted|Amended|Words?|Figures?|Entry|Re-?numbered|Brought|Vide)')
ART = re.compile(r'^(\d{1,3}\s?-?[A-Z]?)(?:\.|\s)\s*(.*)$')
MARK = re.compile(r'^[\[\(]*\s*(\(?[a-z]{1,3}\)|\(?[ivx]+\)|\(\d{1,2}\)|[A-Z]\.|\d\))')
def lines_of(p):
    ws = [w for w in p.get_text('words') if w[1] > 40 and w[3] < 760]
    out = []
    for col, sel in (('d', lambda w: w[0] < dx - 3), ('u', lambda w: w[0] >= dx - 3)):
        cw = sorted([w for w in ws if sel(w)], key=lambda w: (round(w[1]), w[0]))
        cur = []
        for w in cw:
            if cur and abs(w[1] - cur[0][1]) > 3.5:
                out.append((col, cur)); cur = []
            cur.append(w)
        if cur: out.append((col, cur))
    res = []
    for col, ws2 in out:
        ws2.sort(key=lambda w: w[0])
        res.append({'col': col, 'y': ws2[0][1], 'x': ws2[0][0], 'text': re.sub(r'\s+', ' ', ' '.join(w[4] for w in ws2)).strip()})
    res = [r for r in res if r['text'] and not re.fullmatch(r'Page \d+ of \d+', r['text']) and not re.fullmatch(r'Proper stamp-duty.*|Description of instruments?|Article\.?|No\.', r['text'], re.I)]
    split = []
    for r in res:
        if r['col'] == 'd':
            parts = re.split(r'(?<=[.;:\)])\s+(?=EXEMPTIONS?\b)|(?<=[.;:\)a-z])\s+(?=\d{1,3}[A-Z]?\.?\s+[A-Z][A-Z\-]{3,}\b)', r['text'])
            for k, p in enumerate(parts):
                if p.strip(): split.append(dict(r, text=p.strip(), x=r['x'] if k == 0 else 0, y=r['y'] + 0.01 * k))
        else: split.append(r)
    return split
rows = []   # {art, items:[{y,page,text,duty}]}
cur = None; item = None
for pn in range(lo - 1, hi):
    L = lines_of(d[pn])
    desc = sorted([l for l in L if l['col'] == 'd'], key=lambda l: l['y'])
    duty = sorted([l for l in L if l['col'] == 'u'], key=lambda l: l['y'])
    items = []   # items on this page, in order
    ruley = min([l['y'] for l in desc if FOOT.match(l['text']) and l['y'] > 400] or [9999])
    duty = [u for u in duty if u['y'] < ruley - 1]
    foot = False
    def split1(l):
        t = l['text']; cn = cur['art'] if cur else '0'; n = int(re.match(r'\d+', cn).group())
        allowed = {str(n + 1), str(n + 2), f'{n}A', f'{n}-A', f'{n}-B', f'{n}B', f'{n}(A)', f'{n}(B)'}
        for mm in sorted(list(re.finditer(r'(?<=[.;:\)a-z])\s+(\d{1,3}(?:-?[A-Z])?)\.\s+(?=[A-Z])', t)) + list(re.finditer(r'(?<=[.;:\)a-z"”])\s+(\d{1,3}\([A-Z]\))\s+(?=[A-Z“"])', t)), key=lambda m_: m_.start()):
            if mm.group(1) in allowed and mm.start() > 0:
                return dict(l, text=t[:mm.start()].strip()), dict(l, text=t[mm.start():].strip(), y=l['y'] + 0.01, x=0)
        return l, None
    if pn == lo - 1 and '--from-heading' in sys.argv:
        hy = min([l['y'] for l in desc if re.search(r'SCHEDULE', l['text'])] or [0])
        desc = [l for l in desc if l['y'] >= hy]; duty = [u for u in duty if u['y'] >= hy]
    merged = []; gi = 0
    while gi < len(desc):
        l = desc[gi]
        if re.fullmatch(r'\d{1,3}(?:\(?[A-Z]\)?|-?[A-Z])?\.?', l['text']) and l['x'] < 100 and gi + 1 < len(desc) and desc[gi + 1]['y'] - l['y'] < 40:
            merged.append(dict(l, text=l['text'] + ' ' + desc[gi + 1]['text'])); gi += 2
        else: merged.append(l); gi += 1
    desc = merged
    queue = list(desc)
    while queue:
        l = queue.pop(0)
        l, rest = split1(l)
        if rest: queue.insert(0, rest)
        t = l['text']
        a = ART.match(t) or ART2.match(t)
        if FOOT.match(t): foot = True
        if foot: continue
        if a and ((len(a.group(2)) >= 3 and (re.match(r'\d?\[?[“"]?[A-Z][A-Z\-]{2,}|\*{3,}', a.group(2)) or (l['x'] < 100 and re.match(r'[A-Z]', a.group(2))))) or t.startswith(tuple('0123456789[')) and '[' in t[:3]) and l['x'] < 200 and (cur is None or int(re.match(r'\d+', a.group(1)).group()) >= int(re.match(r'\d+', cur['art']).group())):
            cur = {'art': a.group(1).replace(' ', ''), 'title': a.group(2), 'items': []}; rows.append(cur)
            item = {'text': '', 'duty': [], 'y': l['y'], 'page': pn + 1, 'head': True}; cur['items'].append(item); items.append(item)
            item['text'] = a.group(2)
            continue
        if cur is None: continue
        if MARK.match(t) and not item.get('head_only_blank'):
            item = {'text': t, 'duty': [], 'y': l['y'], 'page': pn + 1}; cur['items'].append(item); items.append(item)
        else:
            item['text'] = (item['text'] + ' ' + t).strip()
    for u in duty:
        c = [i for i in items if i['y'] <= u['y'] + 4]
        tgt = c[-1] if c else (items[0] if items else None)
        if tgt is None and cur and cur['items']: tgt = cur['items'][-1]
        if tgt is not None: tgt['duty'].append(u['text'])
        else: print('ORPHAN duty', pn + 1, u['text'], file=sys.stderr)
out = [{'art': r['art'], 'title': r['title'], 'items': [{'text': i['text'], 'duty': ' '.join(i['duty']), 'page': i['page']} for i in r['items']]} for r in rows]
if '--json' in sys.argv: json.dump(out, open(sys.argv[sys.argv.index('--json') + 1], 'w'), ensure_ascii=False, indent=1)
for r in out[:12]:
    print('==', r['art'], r['title'][:70])
    for i in r['items'][:8]: print('   ', i['text'][:90], '||', i['duty'][:70])
print(len(out), 'articles')
