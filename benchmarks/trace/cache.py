# cache.py <trace.json> [<trace.json> to compare]: replays a request's instruction addresses, over and over, through a
# 32 KB 8-way instruction cache (Zen 3, Zen 4, most Xeons), and says how many distinct lines it touches, and which
# functions the misses of a warmed-up round fall on. No timing: the trace is the input.
import json,sys,collections,re
def load(p):
    d=json.load(open(p if p.endswith('.json') else p+'.json')); return d['seq'],d['names']
def short(n): return re.sub(r'(file://)?/\S*?(lib/|benchmarks/|node_modules/)',r'\2',n)[:92]
def replay(seq,names,sets=64,ways=8,rounds=3):
    cache=[collections.OrderedDict() for _ in range(sets)]; miss=collections.Counter(); total=0; owner=collections.Counter()
    for r in range(rounds):
        last=None; js='(start)'
        for ip in seq:
            line=ip>>6
            if r==rounds-1:
                n=names[str(ip)]
                if n.startswith('JS:'): js=n
            if line==last: continue
            last=line; s=cache[line%sets]
            if line in s: s.move_to_end(line); continue
            s[line]=1
            if len(s)>ways: s.popitem(last=False)
            if r==rounds-1: total+=1; miss[n]+=1; owner[js]+=1
    return total,miss,owner
res=[]
for p in sys.argv[1:3]:
    seq,names=load(p); lines={ip>>6 for ip in seq}; pages={ip>>12 for ip in seq}; t,m,o=replay(seq,names); res.append((m,o))
    print(f'{p}: {len(seq):,} instructions, {len(lines):,} distinct cache lines ({len(lines)*64//1024} KB), {len(pages)} pages, {t:,} instruction cache misses per request')
for i,title in ((0,'by function'),(1,'by the JavaScript function it was run for')):
    print('\n'+title); a=res[0][i]; b=res[1][i] if len(res)>1 else collections.Counter()
    for n in sorted(set(a)|set(b),key=lambda n:-abs(a[n]-b[n]) if len(res)>1 else -a[n])[:34]: print(f'{a[n]:6}'+(f' {b[n]:6} {a[n]-b[n]:+6}' if len(res)>1 else '')+'  '+short(n))
