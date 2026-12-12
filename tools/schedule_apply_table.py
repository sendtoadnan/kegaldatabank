"""Put the rows read by tools/schedule_rows.py into an instrument's Schedule I as an accessible table.
usage: schedule_apply_table.py <instrument id> <rows.json> [--note "text"] [--tail "text"]  (changes only schedules[0].text)"""
import json, re, sys
iid, rows = sys.argv[1], json.load(open(sys.argv[2]))
def arg(n): return sys.argv[sys.argv.index(n) + 1] if n in sys.argv else None
f = f'data/acts/{iid}.json'; a = json.load(open(f)); s = a['schedules'][0]
def cell(t): return re.sub(r'\s+', ' ', (t or '').replace('|', '/')).strip()
head = [t for t in s['text'][:2]]
out = head + ([arg('--note')] if arg('--note') else []) + ['|!Article|Description of instrument|Proper stamp duty']
tail = []
for r in rows:
    for k, i in enumerate(r['items']):
        t, d = cell(i['text']), cell(i['duty'])
        m = re.search(r'\s*(Schedule II\.\s*[—-].*)$', t)
        if m: tail.append(m.group(1).replace(' 6224929', '').strip()); t = t[:m.start()]
        d = '' if d == '(2)' else d
        d = re.sub(r'\s*6224929.*$|\s*Date:\s*\d\d-\d\d-\d{4}.*$', '', d)
        out.append(f"|{r['art'] if k == 0 else ''}|{t}|{d}")
s['text'] = out + tail
json.dump(a, open(f, 'w'), ensure_ascii=False, indent=1); open(f, 'a').write('\n')
print(len(out), 'lines;', len(rows), 'articles; tail', tail)
