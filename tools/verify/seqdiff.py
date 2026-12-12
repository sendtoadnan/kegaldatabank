import json,re,sys,difflib,fitz,os
def toks(s): return re.findall(r"[A-Za-z0-9]+",s.lower())
iid=sys.argv[1]; start=sys.argv[2]; files=sys.argv[3:]
a=json.load(open(f'./data/acts/{iid}.json'))
ours=[]
for p in a['parts']:
    for s in p['sections']: ours+=toks(s.get('heading','')+' '+' '.join(s['text']))
off=[]
for f in files: off+=toks(''.join(pg.get_text() for pg in fitz.open(os.path.expanduser(f))))
i=off.index(start) if start in off else 0
off=off[i:]
sm=difflib.SequenceMatcher(None,off,ours,autojunk=False)
print('ratio',round(sm.ratio(),4),'off',len(off),'ours',len(ours))
n=0
for tag,i1,i2,j1,j2 in sm.get_opcodes():
    if tag=='equal': continue
    if max(i2-i1,j2-j1)<=1: continue
    ctx=' '.join(off[max(0,i1-4):i1])
    print(f'{tag:7}[{ctx}] OFF: {" ".join(off[i1:i2])[:140]} || OURS: {" ".join(ours[j1:j2])[:140]}'); n+=1
    if n>=int(os.environ.get('MAXN','70')): break
