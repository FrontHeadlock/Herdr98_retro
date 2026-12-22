// What the System panel measures and when. One /usr/bin/python3 script with four jobs, named on its command line:
//   fast    CPU counters, memory (and what holds it: app, wired, compressed), swap, GPU, disk and the top
//           processes (ps, grouped by app: every helper of Chrome counts as Chrome): no waiting, about 0.2 s
//   temp    the temperature and macOS's thermal state
//   ping    the router and 1.1.1.1, five packets each, and three A-record queries straight to the DNS server
//           (UDP, so the Mac's own cache is not what is timed): about 1 s, once for every minute of the graph
//   static  the model, chip and volume names: once
// The CPU figure comes from the kernel's tick counters: the share of busy ticks between two readings, so
// nothing sits and waits a second for `top`.

export const EVERY = 15000;
/** Two CPU readings further apart than this are not compared: the figure would be an old average. */
export const MAX_GAP = 45000;
/** After a reading with no earlier one to compare with, the next comes this soon. */
export const SOON = 2000;

export const SCRIPT = String.raw`
import json,os,re,subprocess,sys,time,shutil,ctypes,socket,random,struct
T0=time.perf_counter()
jobs=(sys.argv[1] if len(sys.argv)>1 else 'fast').split(',')
out={}
def sh(*a,t=8):
 try: return subprocess.run(a,capture_output=True,text=True,timeout=t).stdout
 except Exception: return ''
def fast():
 try:
  lib=ctypes.CDLL('/usr/lib/libSystem.B.dylib'); lib.mach_host_self.restype=ctypes.c_uint
  info=(ctypes.c_uint*4)(); n=ctypes.c_uint(4)
  if lib.host_statistics(lib.mach_host_self(),3,info,ctypes.byref(n))==0: out['ticks']=list(info)
 except Exception: pass
 s=sh('/usr/sbin/sysctl','-n','hw.memsize','kern.memorystatus_vm_pressure_level','vm.swapusage').split('\n')
 out['ramTotal']=int(s[0] or 0) if s and s[0].strip().isdigit() else 0
 out['pressure']=int(s[1]) if len(s)>1 and s[1].strip().isdigit() else 1
 sw=re.search(r'total = ([\d.]+)M\s+used = ([\d.]+)M',s[2] if len(s)>2 else '')
 if sw: out['swapTotal']=float(sw[1])*2**20; out['swapUsed']=float(sw[2])*2**20
 vm=sh('/usr/bin/vm_stat'); page=int((re.search(r'page size of (\d+)',vm) or [0,16384])[1])
 pg=lambda k:int((re.search(k+r':\s+(\d+)',vm) or [0,0])[1])
 out['ramApp']=max(0,pg('Anonymous pages')-pg('Pages purgeable'))*page; out['ramWired']=pg('Pages wired down')*page
 out['ramComp']=pg('Pages occupied by compressor')*page; out['ramUsed']=out['ramApp']+out['ramWired']+out['ramComp']
 procs()
 g=sh('/usr/sbin/ioreg','-r','-d','1','-c','IOAccelerator')
 gv=lambda k:(lambda r:int(r[1]) if r else None)(re.search('"'+re.escape(k)+'"=(\\d+)',g))
 out['gpuUse']=gv('In use system memory'); out['gpuAlloc']=gv('Alloc system memory'); out['gpuBusy']=gv('Device Utilization %')
 fr=re.search(r'free percentage: (\d+)%',sh('/usr/bin/memory_pressure','-Q')); out['memFree']=int(fr[1]) if fr else None
 for v in ('/System/Volumes/Data','/'):
  if os.path.exists(v): d=shutil.disk_usage(v); out['diskTotal']=d.total; out['diskUsed']=d.total-d.free; out['diskFree']=d.free; break
# The three busiest and the three largest programs, by app: a path inside X.app counts as X. cpu is % of all
# cores (ps's recent average), mem is resident MB; c is how many processes were added up.
def procs():
 me=os.getpid(); agg={}
 for line in sh('/bin/ps','-Ao','pid=,ppid=,pcpu=,rss=,comm=').splitlines():
  p=line.split(None,4)
  if len(p)<5 or not p[0].isdigit(): continue
  if int(p[0])==me or p[1]==str(me): continue
  m=re.search(r'([^/]+)\.app/',p[4]); n=m[1] if m else p[4].rsplit('/',1)[-1]
  try: a=agg.setdefault(n,[0.0,0,0]); a[0]+=float(p[2]); a[1]+=int(p[3]); a[2]+=1
  except ValueError: pass
 nc=os.cpu_count() or 1; top=lambda i:sorted(agg.items(),key=lambda kv:-kv[1][i])[:3]
 out['procs']={'cpu':[{'n':n,'v':round(a[0]/nc,1),'c':a[2]} for n,a in top(0)],'mem':[{'n':n,'v':round(a[1]/1024),'c':a[2]} for n,a in top(1)]}
def temp():
 th=sh('/usr/bin/pmset','-g','therm'); lim=re.search(r'CPU_Speed_Limit\s*=\s*(\d+)',th); lvl=re.search(r'[Tt]hermal [Ww]arning [Ll]evel\s*=\s*(\d+)',th)
 out['therm']=int(lim[1]) if lim else 100; out['thermLevel']=int(lvl[1]) if lvl else 0
 try:
  cf=ctypes.CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation'); io=ctypes.CDLL('/System/Library/Frameworks/IOKit.framework/IOKit'); V=ctypes.c_void_p
  cf.CFStringCreateWithCString.restype=V; cf.CFStringCreateWithCString.argtypes=[V,ctypes.c_char_p,ctypes.c_uint32]; cf.CFNumberCreate.restype=V; cf.CFNumberCreate.argtypes=[V,ctypes.c_int,V]
  cf.CFDictionaryCreate.restype=V; cf.CFDictionaryCreate.argtypes=[V,V,V,ctypes.c_long,V,V]; cf.CFArrayGetCount.restype=ctypes.c_long; cf.CFArrayGetCount.argtypes=[V]
  cf.CFArrayGetValueAtIndex.restype=V; cf.CFArrayGetValueAtIndex.argtypes=[V,ctypes.c_long]; cf.CFStringGetCString.restype=ctypes.c_bool; cf.CFStringGetCString.argtypes=[V,ctypes.c_char_p,ctypes.c_long,ctypes.c_uint32]
  io.IOHIDEventSystemClientCreate.restype=V; io.IOHIDEventSystemClientCreate.argtypes=[V]; io.IOHIDEventSystemClientSetMatching.argtypes=[V,V]; io.IOHIDEventSystemClientCopyServices.restype=V; io.IOHIDEventSystemClientCopyServices.argtypes=[V]
  io.IOHIDServiceClientCopyProperty.restype=V; io.IOHIDServiceClientCopyProperty.argtypes=[V,V]; io.IOHIDServiceClientCopyEvent.restype=V; io.IOHIDServiceClientCopyEvent.argtypes=[V,ctypes.c_int64,ctypes.c_int32,ctypes.c_int64]
  io.IOHIDEventGetFloatValue.restype=ctypes.c_double; io.IOHIDEventGetFloatValue.argtypes=[V,ctypes.c_int32]
  cs=lambda t:cf.CFStringCreateWithCString(None,t.encode(),0x08000100)
  def cn(n): x=ctypes.c_int32(n); return cf.CFNumberCreate(None,3,ctypes.byref(x))
  ks=(V*2)(cs('PrimaryUsagePage'),cs('PrimaryUsage')); vs=(V*2)(cn(0xff00),cn(5))
  md=cf.CFDictionaryCreate(None,ks,vs,2,ctypes.addressof(V.in_dll(cf,'kCFTypeDictionaryKeyCallBacks')),ctypes.addressof(V.in_dll(cf,'kCFTypeDictionaryValueCallBacks')))
  hc=io.IOHIDEventSystemClientCreate(None); io.IOHIDEventSystemClientSetMatching(hc,md); sv=io.IOHIDEventSystemClientCopyServices(hc); buf=ctypes.create_string_buffer(128); dies=[]
  for i in range(cf.CFArrayGetCount(sv) if sv else 0):
   x=cf.CFArrayGetValueAtIndex(sv,i); p=io.IOHIDServiceClientCopyProperty(x,cs('Product')); name=buf.value.decode() if p and cf.CFStringGetCString(p,buf,128,0x08000100) else ''
   ev=io.IOHIDServiceClientCopyEvent(x,15,0,0) if ('tdie' in name or name.startswith('pACC') or name.startswith('eACC')) else None
   t=io.IOHIDEventGetFloatValue(ev,15<<16) if ev else None
   if t is not None and 0<t<130: dies.append(t)
  if dies: out['cpuTemp']=round(max(dies),1); out['cpuTempAvg']=round(sum(dies)/len(dies),1)
 except Exception: pass
 tp=re.search(r'(\d+)\s*$',sh('/usr/bin/notifyutil','-g','com.apple.system.thermalpressurelevel').strip()); out['thermPressure']=int(tp[1]) if tp else None
def one(h):
 if not h: return None
 try: pr=subprocess.run(['/sbin/ping','-n','-q','-c','5','-i','0.2','-t','3',h],capture_output=True,text=True,timeout=8); r=pr.stdout
 except Exception: r=''; pr=None
 if pr is not None and 'sendto' in pr.stderr and ' 0 packets received' in r: return {'blocked':True,'loss':100.0}
 l=re.search(r'([\d.]+)% packet loss',r); a=re.search(r'= [\d.]+/([\d.]+)/([\d.]+)/([\d.]+)',r)
 return {'loss':float(l[1]) if l else 100.0,'avg':float(a[1]) if a else None,'max':float(a[2]) if a else None,'jit':float(a[3]) if a else None}
# One A-record query, answered with no error: its time in ms, else None.
def dnsq(server,name):
 q=struct.pack('>HHHHHH',random.randrange(65536),0x0100,1,0,0,0)+b''.join(bytes([len(l)])+l.encode() for l in name.split('.'))+b'\0'+struct.pack('>HH',1,1)
 s=socket.socket(socket.AF_INET6 if ':' in server else socket.AF_INET,socket.SOCK_DGRAM); s.settimeout(1)
 try:
  t=time.perf_counter(); s.sendto(q,(server,53)); d,_=s.recvfrom(512); ms=(time.perf_counter()-t)*1000
  return round(ms,1) if len(d)>=12 and d[:2]==q[:2] and (d[3]&15)==0 else None
 except Exception: return None
 finally: s.close()
def dns(server):
 if not server: return None
 ok=[v for v in (dnsq(server,n) for n in ('www.google.com','www.apple.com','www.naver.com')) if v is not None]
 if not ok: return {'loss':100.0,'avg':None,'max':None}
 return {'loss':round((3-len(ok))*100/3),'avg':round(sum(ok)/len(ok),1),'max':max(ok)}
def ping():
 gw=re.search(r'gateway: (\S+)',sh('/sbin/route','-n','get','default')); out['gateway']=gw[1] if gw else None
 ns=re.search(r'nameserver\[0\]\s*:\s*(\S+)',sh('/usr/sbin/scutil','--dns')); out['dnsServer']=ns[1] if ns else None
 from concurrent.futures import ThreadPoolExecutor
 with ThreadPoolExecutor(3) as ex:
  r1=ex.submit(one,out['gateway']); r2=ex.submit(one,'1.1.1.1'); r3=ex.submit(dns,out['dnsServer'])
  out['router']=r1.result(); out['inet']=r2.result(); out['dns']=r3.result()
def static():
 s=sh('/usr/sbin/sysctl','-n','hw.model','machdep.cpu.brand_string').split('\n')
 out['model']=s[0].strip() if s else ''; out['chip']=s[1].strip() if len(s)>1 else ''
 out['vol']=(sh('/usr/sbin/diskutil','info','/').split('Volume Name:')[1:2] or [''])[0].split('\n')[0].strip() or 'Macintosh HD'
for j in jobs:
 f={'fast':fast,'temp':temp,'ping':ping,'static':static}.get(j)
 if f: f()
out['time']=time.strftime('%H:%M:%S'); out['ms']=round((time.perf_counter()-T0)*1000)
print(json.dumps(out))
`;

/**
 * Busy CPU, in percent, between two readings `{ ticks: [user, system, idle, nice], at: ms }`; null when there is
 * nothing to compare, the readings are too far apart, or no tick passed. The counters are 32-bit and wrap.
 */
export function cpuPercent(prev, cur, maxGap = MAX_GAP) {
  if (!prev?.ticks || !cur?.ticks || prev.ticks.length < 4 || cur.ticks.length < 4) return null;
  if (cur.at - prev.at > maxGap || cur.at <= prev.at) return null;
  const d = cur.ticks.map((v, i) => (v - prev.ticks[i]) >>> 0);
  const total = d[0] + d[1] + d[2] + d[3];
  if (!total || total > 2 ** 31) return null;
  return Math.max(0, Math.min(100, ((d[0] + d[1] + d[3]) / total) * 100));
}

const minute = (t) => Math.floor(t / 60000);

/**
 * What to measure now: `{ main: [jobs] | null, ping: boolean }`.
 * `st`: closed (the whole panel is hidden), shown (the System tab is the one in view), names (the static names
 * are known), last (start of the last main reading), soon (the last reading had nothing to compare its CPU
 * counters with), lastTemp, lastPing (ms), mainBusy, pingBusy, net (false: the person turned the probes off).
 * While the tab is in view: the quick readings every 15 s. Otherwise (another tab, the panel closed, the window
 * hidden) only the temperature, once a minute, so its graph has no gap: nobody sees the CPU, memory, disk and
 * program readings then, and they cost five more programs a run. They are read again the moment the tab shows. The network probes
 * run once a minute whatever is shown, for as long as the layout runs: a latency graph with holes for every
 * minute spent on another tab told nothing about those minutes. They are the one thing here that leaves the Mac
 * (pings to the router and 1.1.1.1, three DNS queries), so they can be turned off: then nothing is sent.
 */
export function due(st, now) {
  let main = null;
  if (!st.mainBusy) {
    const jobs = st.names ? ["fast", "temp"] : ["fast", "temp", "static"];
    if (st.shown && !st.closed) {
      const wait = st.soon ? SOON : EVERY;
      // A clock set back leaves `last` in the future: that is due, not an hour's wait.
      const since = now - (st.last ?? 0);
      if (since >= wait || since < 0) main = jobs;
    } else if (minute(now) !== minute(st.lastTemp ?? 0)) main = ["temp"];
  }
  const ping = st.net !== false && !st.pingBusy && minute(now) !== minute(st.lastPing ?? 0);
  return { main, ping };
}
