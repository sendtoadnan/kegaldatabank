import json,re,sys,fitz,os
iid=sys.argv[1]
words=set(w.strip().lower() for w in open('/usr/share/dict/words'))
for f in sys.argv[2:]:
    words|=set(re.findall(r'[a-z0-9]+',''.join(p.get_text() for p in fitz.open(os.path.expanduser(f))).lower()))
a=json.load(open(f'./data/acts/{iid}.json'))
unk={}
for p in a['parts']:
    for s in p['sections']:
        for l in [s.get('title','')]+s['text']:
            for w in re.findall(r"[A-Za-z]+",l):
                lw=w.lower()
                if len(lw)>=3 and lw not in words and not re.fullmatch(r'[ivxlc]+',lw):
                    unk.setdefault(lw,[]).append((s['no'],l))
for w,v in sorted(unk.items()):
    s,l=v[0]; i=l.lower().find(w); print(f'{w} x{len(v)} §{s}: …{l[max(0,i-35):i+len(w)+35]}…')
print(len(unk))
