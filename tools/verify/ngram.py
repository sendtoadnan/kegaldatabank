import json,re,sys,fitz,os
def toks(s): return re.findall(r"[A-Za-z0-9]+",s.lower())
iid=sys.argv[1]; files=sys.argv[2:]; N=6
ref=[]
for f in files: ref+=toks(''.join(p.get_text() for p in fitz.open(os.path.expanduser(f))))
grams={tuple(ref[i:i+N]) for i in range(len(ref)-N+1)}
a=json.load(open(f'./data/acts/{iid}.json'))
for p in a['parts']:
    for s in p['sections']:
        for k,l in enumerate(s['text']):
            t=toks(l)
            if len(t)<N: continue
            miss=[i for i in range(len(t)-N+1) if tuple(t[i:i+N]) not in grams]
            if len(miss)>=max(3,0.4*(len(t)-N+1)):
                print(s['no'],k,f'{len(miss)}/{len(t)-N+1}',l[:170].replace('\n',' '))
