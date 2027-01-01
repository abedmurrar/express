# trace.py <express dir> <scenario> <out prefix>: every instruction of one warmed-up request
import ctypes,os,signal,sys,subprocess,json,shutil,bisect,re,collections
libc=ctypes.CDLL(None,use_errno=True); libc.ptrace.restype=ctypes.c_long; libc.ptrace.argtypes=[ctypes.c_long,ctypes.c_long,ctypes.c_void_p,ctypes.c_void_p]
TRACEME,PEEKUSER,CONT,SINGLESTEP=0,3,7,9; RIP=16*8
d,scenario,out=sys.argv[1:4]; node=os.path.realpath(shutil.which('node')); here=os.path.dirname(os.path.abspath(__file__))
flags=['--no-warnings','--no-short-builtin-calls','--perf-basic-prof','--print-opt-code','--single-threaded-gc','--max-lazy']
flags=[f for f in flags if f!='--max-lazy']
pid=os.fork()
if pid==0:
    fd=os.open(out+'.code',os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o644); os.dup2(fd,1)
    libc.ptrace(TRACEME,0,None,None); os.execv(node,[node]+flags+[os.environ.get('OTHER',here+'/other.mjs'),d,scenario,'40000'])
def wait():
    _,s=os.waitpid(pid,0)
    if os.WIFEXITED(s) or os.WIFSIGNALED(s): return None
    return os.WSTOPSIG(s)
import time
runs=[]; maps=None; cur=None; sig=wait(); n=0; t0=time.time(); LIMIT=int(os.environ.get('LIMIT','250000'))
while sig is not None:
    if sig==signal.SIGUSR2:
        if cur is None:
            cur=[]; maps=maps or open(f'/proc/{pid}/maps').read()
        else:
            if cur: runs.append(cur)
            cur=None
        deliver=0
    elif sig==signal.SIGTRAP: deliver=0
    else: deliver=sig
    n+=1
    if cur and len(cur)>LIMIT: cur=False
    if cur is not None and cur is not False:
        cur.append(libc.ptrace(PEEKUSER,pid,RIP,None)&0xffffffffffffffff); libc.ptrace(SINGLESTEP,pid,None,deliver)
    else: libc.ptrace(CONT,pid,None,deliver)
    sig=wait()
best=min(runs,key=len); print('instructions per traced request:',[len(r) for r in runs])
# symbols: the JIT's map, the node binary, other libraries by name
js=[]
for l in open(f'/tmp/perf-{pid}.map',errors='replace'):
    a,s,n=l.rstrip('\n').split(' ',2); js.append((int(a,16),int(s,16),n))
os.remove(f'/tmp/perf-{pid}.map')
latest={}
for a,s,n in js: latest[a]=(s,n)
ja=sorted(latest); 
base=min(int(l.split('-')[0],16) for l in maps.split('\n') if l.endswith(node)); pie=open(node,'rb').read(18)[16]==3
nm=[]
for l in subprocess.run(['nm','-n','-C',node],capture_output=True,text=True,errors='replace').stdout.split('\n'):
    p=l.split(' ',2)
    if len(p)==3 and p[0] and p[1] in 'tTwWvV': nm.append((int(p[0],16)+(base if pie else 0),p[2]))
na=[a for a,_ in nm]; segs=[]
for l in maps.split('\n'):
    p=l.split()
    if len(p)>=6 and 'x' in p[1]: a,b=(int(x,16) for x in p[0].split('-')); segs.append((a,b,p[5]))
memo={}
def name(ip):
    if ip in memo: return memo[ip]
    r=None; i=bisect.bisect_right(ja,ip)-1
    if i>=0 and ip<ja[i]+latest[ja[i]][0]: r=latest[ja[i]][1]
    if r is None:
        for a,b,f in segs:
            if a<=ip<b:
                if f==node: j=bisect.bisect_right(na,ip)-1; r=nm[j][1]
                else: r='['+os.path.basename(f)+']'
                break
    memo[ip]=r or '?'; return memo[ip]
c=collections.Counter(name(ip) for ip in best)
json.dump({'counts':c.most_common(),'ips':collections.Counter(best).most_common(),'js':[(a,)+latest[a] for a in ja],'seq':best,'names':{str(ip):name(ip) for ip in set(best)}},open(out+'.json','w'))
print(len(best),'instructions,',len(c),'functions')
for n,k in c.most_common(int(sys.argv[4]) if len(sys.argv)>4 else 45): print(f'{k:6} {k/len(best)*100:5.1f}%  {re.sub(r"(file://)?/home/.*?/express-wt/[a-z0-9]+/","",n)[:120]}')
