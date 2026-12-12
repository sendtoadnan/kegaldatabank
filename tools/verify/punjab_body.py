import fitz,re,json,difflib,sys
d=fitz.open('./sources/pdf/stamp-act-1899-punjab.pdf')
FN=re.compile(r'^\s*\d{1,2}\s?(Substituted|Inserted|Added|Omitted|Renumbered|Now|Subs|Words|The words|The figure|The |See|Existing|Section|Sub-section|Clause|Paragraph|Entire|Proviso|Explanation|Full stop|Article|Schedule|Repealed|Original|Figures|Word|Comma|For|These|Amended|Deleted|Re-numbered|Previously|Earlier)',re.I)
body=[]
for pn in range(4,65):
    lines=d[pn].get_text().split('\n'); n=len(lines)
    cut=n
    for i,l in enumerate(lines):
        if i>n*0.35 and FN.match(l): cut=i; break
    body.append('\n'.join(lines[:cut]))
txt='\n'.join(body)
def toks(s): return re.findall(r"[A-Za-z0-9]+",s.lower())
a=json.load(open('./data/acts/stamp-act-1899-punjab.json'))
ours=[]
for p in a['parts']:
    for s in p['sections']: ours+=toks(s.get('title','')+' '+' '.join(s['text']))
for sc in a['schedules']: ours+=toks(' '.join(sc['text']))
off=toks(txt)
sm=difflib.SequenceMatcher(None,off,ours,autojunk=False)
print('ratio',round(sm.ratio(),4),len(off),len(ours))
n=0
for tag,i1,i2,j1,j2 in sm.get_opcodes():
    if tag=='equal' or max(i2-i1,j2-j1)<2: continue
    print(f'{tag:7}[{" ".join(off[max(0,i1-5):i1])}] BODY: {" ".join(off[i1:i2])[:150]} || OURS: {" ".join(ours[j1:j2])[:150]}'); n+=1
    if n>int(sys.argv[1] if len(sys.argv)>1 else 60): break
