# diff.py <a> <b>: what b runs more than a, by symbol and by JS function with its helpers
import json,sys,collections,re
short=lambda n: re.sub(r'(file://)?/\S*?(lib/|benchmarks/|node_modules/)',r'\2',n)[:95]
def load(p):
    d=json.load(open(p+'.json')); n=d['names']; sym=collections.Counter(); own=collections.Counter(); pair=collections.Counter(); o='(start)'
    for ip in d['seq']:
        s=re.sub(r'^JS:[*+^~\']+','JS:',n[str(ip)]); sym[short(s)]+=1
        if s.startswith('JS:'): o=short(s)
        own[o]+=1; pair[(o,short(s))]+=1
    return len(d['seq']),sym,own,pair
la,sa,oa,pa=load(sys.argv[1]); lb,sb,ob,pb=load(sys.argv[2]); print(la,lb,'difference',lb-la)
for t,a,b in (('by function, helpers included',oa,ob),('function <- helper',pa,pb)):
    print('--',t); c=collections.Counter({k:b[k]-a[k] for k in set(a)|set(b)})
    for k,v in c.most_common(22 if t[0]=='f' else 10): print(f'{v:6}  {k if isinstance(k,str) else k[0]+"  <-  "+k[1]}')
