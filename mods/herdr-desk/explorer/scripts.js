// What the Explorer runs where the files are, this Mac or the space's machine.

/**
 * What the list shows, by /usr/bin/python3: arguments mode, folder, q. Prints [[label, path, kind]] as JSON, kind
 * "dir", "file" or "" (a plain line).
 *   Files    q "": the folder's entries, at most 500. q a file: its first 250 lines, at most 24,000 bytes
 *   Folder   the names under the folder that contain q, at most 150 of them and 7 seconds
 *   Project  the lines of its files that contain q, within the same limits
 * nfc: macOS may spell a Hangul name taken apart into its letters, while what is typed comes in whole syllables.
 * Names are compared and shown in one spelling; a path stays as the disk has it.
 */
export const LIST = String.raw`import os,sys,json,time,unicodedata
from pathlib import Path
mode,base,q=sys.argv[1:]
root=Path(base).expanduser().resolve(strict=True)
out=[]
def nfc(s):return unicodedata.normalize('NFC',s)
def add(label,path='',kind=''):out.append([nfc(label),path,kind])
SKIP={'.git','node_modules','.venv','__pycache__','.cache'}
HOME=Path.home().resolve()
if mode=='Files' and q:
 f=Path(q).expanduser().resolve(strict=True)
 add('.. '+f.parent.name+'/',str(f.parent),'dir')
 data=f.open('rb').read(24000) if f.is_file() else b'\0'
 if b'\0' in data: add('(binary file - no preview)')
 else:
  lines=data.decode('utf-8','replace').splitlines()
  for l in lines[:250]: add(l.expandtabs(4)[:240] or ' ')
  if len(lines)>250 or f.stat().st_size>24000: add('... (preview ends here)')
elif mode=='Files':
 if root.parent!=root: add('..',str(root.parent),'dir')
 items=[]
 for e in os.scandir(root):
  if e.is_symlink() or e.name=='.git': continue
  items.append((not e.is_dir(),nfc(e.name).lower(),e.name,e.path,e.is_dir()))
 items.sort()
 for _,_,name,path,d in items[:500]: add(('▸ '+name) if d else name,path,'dir' if d else 'file')
 if len(items)>500: add('... %d more not shown'%(len(items)-500))
else:
 if str(root) in ('/','/Volumes','/Users','/System'): raise SystemExit('Pick a narrower folder to search.')
 needle=nfc(q).lower(); start=time.time(); hits=0; rel_match='/' in q
 for d,dirs,files in os.walk(root):
  p=Path(d)
  dirs[:]=sorted(x for x in dirs if x not in SKIP and not os.path.islink(os.path.join(d,x)) and not (root==HOME and p==HOME and x.startswith('.')))
  if time.time()-start>7 or hits>=150: break
  if mode=='Folder':
   for name in dirs+sorted(files):
    full=p/name; rel=str(full.relative_to(root))
    if needle in nfc(rel if rel_match else name).lower():
     isd=full.is_dir(); add(('▸ '+rel) if isd else rel,str(full),'dir' if isd else 'file'); hits+=1
     if hits>=150: break
  else:
   for name in sorted(files):
    full=p/name
    try:
     if full.is_symlink() or not full.is_file() or full.stat().st_size>4*1024*1024: continue
     with full.open('rb') as fh:
      if b'\0' in fh.read(4096): continue
     with full.open('r',encoding='utf-8',errors='replace') as fh:
      for i,l in enumerate(fh,1):
       if needle in nfc(l).lower():
        add('%s:%d: %s'%(full.relative_to(root),i,l.strip()[:200]),str(full),'file'); hits+=1
        if hits>=150: break
    except OSError: continue
    if hits>=150 or time.time()-start>7: break
 if hits>=150 or time.time()-start>7: add('... stopped at %d results'%hits)
print(json.dumps(out))`;

/**
 * The Address popup's folders, by /usr/bin/python3: arguments the typed path and the folder shown. Prints
 * { dir, dirs: [path], up: [path] }: dir is the folder listed; dirs its subfolders whose names start with what
 * follows the last "/" (case ignored; dot folders only when that starts with "."); up the folders that hold dir,
 * outermost first.
 */
export const FOLDERS = String.raw`import os,sys,json,unicodedata
def key(s):return unicodedata.normalize('NFC',s).lower()
t,base=sys.argv[1:]
p=os.path.expanduser(t) if t.startswith('~') else (t if t.startswith('/') else os.path.join(base,t))
d,pre=(p,'') if (not t or t.endswith('/')) else os.path.split(p)
d=os.path.realpath(d or '/')
try: names=sorted([n for n in os.listdir(d) if key(n).startswith(key(pre)) and (pre.startswith('.') or not n.startswith('.')) and os.path.isdir(os.path.join(d,n))],key=key)[:80]
except Exception: names=[]
up=[]; x=d
while True:
 up.insert(0,x); y=os.path.dirname(x)
 if y==x: break
 x=y
print(json.dumps({'dir':d,'dirs':[os.path.join(d,n) for n in names],'up':up[:-1]}))`;

/**
 * Where a typed path leads, by /bin/sh: arguments the path and the folder it is relative to. Prints "d" and the
 * folder's full path, "f" and the file's, or "n" when there is nothing there.
 */
export const RESOLVE = `
p=$1
case $p in
  "~") p=$HOME ;;
  "~/"*) p=$HOME/\${p#"~/"} ;;
  /*) ;;
  *) p=$2/$p ;;
esac
if [ -d "$p" ]; then cd "$p" && echo d && pwd -P
elif [ -f "$p" ]; then cd "$(dirname "$p")" && echo f && echo "$(pwd -P)/$(basename "$p")"
else echo n
fi`;
