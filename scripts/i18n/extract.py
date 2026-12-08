"""Показывает английские строки игры, которых нет в scripts/i18n/keys.json. Часть находок — не текст (селекторы, id): их не добавляйте."""
import re,os,json,sys
HERE=os.path.dirname(os.path.abspath(__file__))
root=os.path.join(HERE,'..','..','src','modules','room')
EXCL_FILES={'i18n.ts','dom-i18n.ts','gamepad.ts','ui-sound.ts','profile.ts'}
CODE=set('''CryptoCurrency VirtualCurrency Main PlayerTradeFeePercent Escape Tab Space Shift Enter English Deutsch Español Français Português Türkçe Русский'''.split())
codere=re.compile(r'^(Arrow\w+|Key[A-Z]|Digit\d|Numpad\d|F\d+|[A-Z][a-z]+[A-Z]\w*)$')
def templ(body):
    # ${...} -> {0},{1}
    out='';i=0;n=0
    while i<len(body):
        if body.startswith('${',i):
            depth=0;j=i+1
            while j<len(body):
                if body[j]=='{':depth+=1
                elif body[j]=='}':
                    depth-=1
                    if depth==0:break
                j+=1
            out+='{%d}'%n;n+=1;i=j+1
        else:
            out+=body[i];i+=1
    return out
keys={}
lit=re.compile(r'''(["'])((?:\\.|(?!\1).)*?)\1''')
for d,_,fs in os.walk(root):
  for f in fs:
    p=os.path.join(d,f)
    if not p.endswith('.ts') or f.endswith('.test.ts') or '/locales/' in p or f in EXCL_FILES: continue
    src=open(p).read()
    # strip comments
    src=re.sub(r'/\*[\s\S]*?\*/','',src)
    src=re.sub(r'(?m)^\s*//.*$','',src)
    src=re.sub(r'(?m)^import .*$','',src)
    # templates
    for m in re.finditer(r'`((?:\\.|[^`\\])*)`',src,re.S):
        body=m.group(1)
        k=templ(body)
        if '${' in k: continue
        keys.setdefault(k,p)
    nt=re.sub(r'`((?:\\.|[^`\\])*)`','``',src,flags=re.S)
    for m in lit.finditer(nt):
        keys.setdefault(m.group(2),p)
def good(k):
    if k[:1] in '<(["' or 'fill="' in k or 'stroke' in k or k in ('lesson room is missing','sprite {0}','Listing','Live','Active','{0}ms','cubic-bezier(0.2, 0.7, 0.2, 1)','Into the Delve'): return False
    if '\n' in k and len(k)>400: pass
    letters=re.findall(r'[A-Za-z]',k)
    if len(letters)<2: return False
    if not re.match(r'^[\s{(\[«"“]*[0-9{]*[ ×·+\-%:]*[A-Z{]',k) and not re.match(r'^[a-z]+ [a-z]',k): 
        # lowercase start: allow phrases with spaces like "gold in bag"
        if ' ' not in k: return False
    if k in CODE or codere.match(k): return False
    if re.match(r'^[a-z0-9_\-:.#\[\]=\'" ,>*()/@]+$',k) and ' ' not in k: return False  # ids, selectors
    if re.search(r'(dungeon-|var\(--|calc\(|rgba\(|#[0-9a-f]{3}|px\b|^\.|::|=>|\bhttps?:)',k): return False
    if re.match(r'^[A-Z_0-9]+$',k): return False
    if k.startswith('{') and k.endswith('}') and len(re.findall(r'[A-Za-z]',re.sub(r'\{\d+\}','',k)))<2: return False
    return True
out={k:v.replace(root+'/','') for k,v in keys.items() if good(k)}
known=set(json.load(open(os.path.join(HERE,'keys.json'),encoding='utf8')))
fresh=[k for k in out if k not in known]
print('Новых строк:',len(fresh))
for k in fresh: print(json.dumps(k,ensure_ascii=False),' <-',out[k])
