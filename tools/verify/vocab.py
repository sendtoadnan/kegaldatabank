import json,re,sys,fitz,os,collections
def toks(s): return re.findall(r"[A-Za-z0-9]+",s.lower())
iid=sys.argv[1]; files=sys.argv[2:]
a=json.load(open(f'./data/acts/{iid}.json'))
ours=[]
for p in a['parts']:
    for s in p['sections']: ours+=toks(s.get('heading','')+' '+' '.join(s['text']))
for sc in a.get('schedules',[]): ours+=toks(' '.join(sc.get('text',[])))
off=[]
for f in files: off+=toks(''.join(p.get_text() for p in fitz.open(os.path.expanduser(f))))
ov=collections.Counter(off); uv=collections.Counter(ours)
only_ours=[(w,c) for w,c in uv.items() if w not in ov]
only_off=[(w,c) for w,c in ov.items() if w not in uv]
print(iid,'ours tokens',len(ours),'official',len(off),'| tokens only in ours:',len(only_ours),'| only in official:',len(only_off))
print('ONLY OURS:',sorted(only_ours,key=lambda x:-x[1])[:80])
print('ONLY OFFICIAL:',sorted(only_off,key=lambda x:-x[1])[:80])
