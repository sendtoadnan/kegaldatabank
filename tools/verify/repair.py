import json,re,sys,fitz,os,collections,difflib
def toks(s): return re.findall(r"[A-Za-z0-9]+",s.lower())
iid=sys.argv[1]; apply='--apply' in sys.argv; files=[x for x in sys.argv[2:] if not x.startswith('--')]
p=f'./data/acts/{iid}.json'; a=json.load(open(p))
off=[]
for f in files: off+=toks(''.join(pg.get_text() for pg in fitz.open(os.path.expanduser(f))))
V=collections.Counter(off); words=set(V)
by_len=collections.defaultdict(list)
for w in words: by_len[len(w)].append(w)
def seg(t):
    # fewest official words covering t
    n=len(t); best=[None]*(n+1); best[0]=[]
    for i in range(n):
        if best[i] is None: continue
        for j in range(i+2,n+1):
            w=t[i:j]
            if w in words and (len(w)>=3 or w in('of','a','to','in','is','or','be','by','no','as','on','at','an')):
                c=best[i]+[w]
                if best[j] is None or len(c)<len(best[j]): best[j]=c
    return best[n]
cnt=collections.Counter()
def all_lines():
    for pt in a['parts']:
        for s in pt['sections']:
            yield s,'heading'
            for k in range(len(s['text'])): yield s,k
    for sc in a.get('schedules',[]):
        for k in range(len(sc.get('text',[]))): yield sc,k
def get(o,k): return o.get('heading','') if k=='heading' else o['text'][k]
def put(o,k,v):
    if k=='heading': o['heading']=v
    else: o['text'][k]=v
for o,k in all_lines(): cnt.update(toks(get(o,k)))
fix={}
EXC={'maybe','wherein','undertake','abovementioned','whereby','therein','thereof','anyone','assent','asset','invalid','leasehold','thereafter','undervalue'}
for t,c in cnt.items():
    if t in words or t.isdigit() or re.fullmatch(r'[ivxlc]+',t) or len(t)<3: continue
    sg=seg(t)
    if sg and len(sg)>=2 and len(sg)<=4: fix[t]=(' '.join(sg),'glued')
    else:
        cm=difflib.get_close_matches(t,by_len.get(len(t),[])+by_len.get(len(t)-1,[])+by_len.get(len(t)+1,[]),n=2,cutoff=0.8)
        if cm and (len(cm)==1 or difflib.SequenceMatcher(None,t,cm[0]).ratio()-difflib.SequenceMatcher(None,t,cm[1]).ratio()>0.05) and c<=2:
            fix[t]=(cm[0],'typo')
print(iid,'unknown tokens:',sum(1 for t in cnt if t not in words and not t.isdigit() and len(t)>=3),'| proposed fixes:',len(fix))
for t,(r,k) in sorted(fix.items()): print(f'  {k:5} {t} -> {r}  (x{cnt[t]})')
unf=[t for t in cnt if t not in words and not t.isdigit() and not re.fullmatch(r'[ivxlc]+',t) and len(t)>=3 and t not in fix]
print('UNRESOLVED (not in official):',sorted(unf)[:150])
if apply:
    fix={t:v for t,v in fix.items() if v[1]=='glued' and t not in EXC}
    fix['stampduty']=('stamp-duty','glued'); fix['twentyfive']=('twenty-five','glued')
    n=0
    for o,k in all_lines():
        s=get(o,k); 
        def sub(m):
            global n
            w=m.group(0); r=fix.get(w.lower())
            if not r: return w
            n+=1; rep=r[0]
            return rep.capitalize() if w[0].isupper() and w.islower()==False and not w.isupper() else (rep.upper() if w.isupper() else rep)
        ns=re.sub(r"[A-Za-z0-9]+",sub,s)
        if ns!=s: put(o,k,ns)
    json.dump(a,open(p,'w'),ensure_ascii=False,indent=1); open(p,'a').write('\n'); print('applied',n)
