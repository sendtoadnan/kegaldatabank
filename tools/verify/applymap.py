import json,re,sys
iid=sys.argv[1]; mp=json.load(open(sys.argv[2]))
p=f'./data/acts/{iid}.json'; a=json.load(open(p)); n=0
def fix(s):
    global n
    for old,new in mp:
        c=len(re.findall(re.escape(old),s))
        if c: s=s.replace(old,new); n+=c
    return s
for pt in a['parts']:
    for s in pt['sections']:
        s['text']=[fix(l) for l in s['text']]; 
        if s.get('heading'): s['heading']=fix(s['heading'])
for sc in a.get('schedules',[]):
    if 'text' in sc: sc['text']=[fix(l) for l in sc['text']]
json.dump(a,open(p,'w'),ensure_ascii=False,indent=1); open(p,'a').write('\n'); print('replacements',n)
