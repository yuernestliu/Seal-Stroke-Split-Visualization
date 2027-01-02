"""在本地重新生成导览与逐字清单。仅写入本目录。"""
import base64
import html
import re
import zipfile
import csv
import json
import os
import sys
from collections import defaultdict, Counter
from pathlib import Path

OUT = Path(__file__).resolve().parent
ROOT = OUT.parent
D = ROOT / '小篆字库'
W = ROOT / '网页/汉字银河'
sys.path.insert(0, str(D/'工具'))
import xzlib as X

def load(path):
    return json.loads(path.read_text(encoding='utf8'))

def records(folder, key):
    result = {}
    with os.scandir(folder) as files:
        for f in files:
            if f.name.startswith('_FORBIDDEN_') or f.is_symlink() or not f.name.endswith('.json'):
                continue
            row = load(Path(f.path))
            if row[key] in result:
                raise ValueError(f.name)
            result[row[key]] = row
    return result

catalog = X.load_catalog()
images = defaultdict(list)
for gid, r in catalog.items():
    images[r['char']].append(gid)
sw = X.load_shuowen()
comps = records(X.D_COMP, 'component')
splits = records(X.D_CHAI, 'glyph')
forms = X.form_index(comps)
bychar = {h['char']:h for h in splits.values()}
assert len(bychar) == len(splits)
used = defaultdict(set)
for h in splits.values():
    for p in h['parts']:
        if p['form']:
            assert forms[p['form']][0] == p['component']
            used[p['component']].add(h['char'])

raw = (W/'数据.js').read_text(encoding='utf8')
page = json.loads(raw[raw.index('{'):raw.rindex('}')+1])
main, made = ({r[0] for r in page[key]} for key in ['chars','made'])
ids = dict(line.split('=',1) for line in (W/'新字.txt').read_text(encoding='utf8').splitlines()
           if line.strip() and not line.startswith('#'))
fix = {k[1:] for k in ids if k.startswith('!')}
assert main.isdisjoint(made) and fix <= main and set(ids) == made | {'!'+c for c in fix}

# 独立回查每一条字头在原文中的位置，不能用释文里提到的字充数。
source = defaultdict(list)
for vol in range(1,15):
    bu = None
    path = D/'1-说文/原文'/f'{vol:02d}.txt'
    for n, rawline in enumerate(path.read_text(encoding='utf8').splitlines(),1):
        line = html.unescape(rawline.strip())
        m = re.fullmatch(r'==\s*(.+?)部\s*==',line)
        if m:
            bu = re.sub(r'-\{|\}-','',m[1])
            continue
        if not bu:
            continue
        if line.startswith('|') and '{{yw|' in line:
            m = re.search(r'\{\{\+\|([^}]+)\}\}.*?\{\{yw\|',line)
            c = re.sub(r"'''|-\{|\}-",'',m[1]).strip() if m else ''
        else:
            c = re.split(r'（\[\[File:|：',line,1)[0].strip() if '：' in line else ''
        if len(c)==1 and c in sw and any(e['bu']==bu and e['juan']==vol for e in sw[c]):
            source[c].append(f'{vol:02d}.txt 第{n}行（{bu}部）')
assert set(sw)==set(source) and sum(map(len,source.values()))==9820
classic = '一十人女山火日月木水心手本末松桂什信江清打扣姐妹'
primary = {r['char'] for r in catalog.values() if r['source']=='說文'}
full = primary|main|made
assert len(full)==13703 and set(comps)<=full and set(bychar)<=full
shown = {r[0]:r for r in page['chars']+page['made']}
tr = {s.split()[0]:s.split()[1:] for s in (W/'简繁.txt').read_text().splitlines()
      if s.strip() and not s.startswith('#')}
with (OUT/'字频候选池.csv').open(encoding='utf-8-sig') as fh:
    pool = list(csv.DictReader(fh))
assert [int(x['rank']) for x in pool]==list(range(1,5001))
poolby = {r['hanzi']:r for r in pool}
# 经典字指定「松树」「扣击」两个字义。其余多候选只在扩展层选取并标记。
known = set(re.findall(r'^\| ([SX]\d+) \|',(W/'字库待校.md').read_text(),re.M))
def eligible(c):
    return (c in primary and c in source and c in main and c not in fix
            and shown[c][14] not in known and shown[c][14].startswith('S')
            and catalog[shown[c][14]]['char']==c)

freq = {}
taken = set()
def add(c,x,level,how):
    assert c not in freq and x not in taken and (c in shown or c in images)
    freq[c] = dict(character=x,rank=int(poolby[x]['rank']),level=level,how=how,
                   glyphId=shown[c][14] if c in main else images[c][0] if c not in made else '')
    taken.add(x)
for c in classic:
    assert eligible(c)
    add(c,c,1, {'松':'按松树义选松','扣':'按扣击义选扣'}.get(c,'同字'))
for level,limit in [(2,500),(3,2500)]:
    for item in pool:
        if len(freq)==limit:
            break
        x = item['hanzi']
        if x in taken:
            continue
        choices = tr.get(x,[x])
        c = choices[0]
        how = '同字' if c==x else '简繁对应'
        if level==2:
            if len(choices)!=1 or not eligible(c):
                continue
        else:
            if len(choices)>1:
                how = '多候选待核'
            if c not in shown and c not in images:
                continue
        if c not in freq:
            add(c,x,level,how)
    assert len(freq)==limit
assert all(c in source and eligible(c) for c in list(freq)[:500])
full.update(freq)
names = {'basic':'基本候选','compound':'合成','unknown':'未定'}

def describe(c):
    if c not in comps:
        return ''
    if c not in sw:
        return '未匹配同名字头'
    e = sw[c][0]
    parts = [p for p in e['semantic']+e['phonetic'] if p!=c]
    if e['kind'] in ('象形','指事'):
        return e['kind']
    if parts:
        return '取出'+'、'.join(parts)
    if e['kind']=='未解析':
        return '未解析'
    return '仅自身' if e['semantic']+e['phonetic'] else '无其他构件'

def status(h):
    if not h:
        return ''
    if any(not p['form'] for p in h['parts']):
        return '缺写法'
    if any(p['origin']=='remainder' for p in h['parts']):
        return '含推定'
    return '已配齐'

def row(c):
    t = freq.get(c,{})
    entries = sw.get(c,[])
    comp = comps.get(c,{})
    h = bychar.get(c,{})
    return dict(c=c, level=t.get('level',4 if c in full else ''), how=t.get('how',''),
                origin='S 类目录' if c in primary else '主图增补' if c in main else '补拼增补' if c in made else '常用原图增补' if c in freq else '库外对照',
                ref='、'.join(source.get(c,[])), text=entries[0]['text'] if c in freq and entries else '',
                g=' '.join(images.get(c,[])), bu='、'.join(e['bu'] for e in entries),
                modern=t.get('character',''), rank=t.get('rank',''), target=t.get('glyphId',''),
                kind=names.get(comp.get('kind'),''), why=describe(c),
                forms=' '.join(f['id'] for f in comp.get('forms',[])), uses=len(used.get(c,[])),
                split=h.get('glyph',''), state=status(h), review=X.STATUS_ZH.get(h.get('status'),''),
                parts=' + '.join((p.get('form') or p['component']+'（缺）')+('＊' if p['origin']=='remainder' else '') for p in h.get('parts',[])),
                display='补拼' if c in made else '主图替换' if c in fix else '主图' if c in main else '',
                ids=ids.get(c,ids.get('!'+c,'')))

universe = set(images)|set(sw)|main|made|set(comps)|set(bychar)
order = list(freq) + sorted(full-set(freq)) + sorted(universe-full)
rows = {c:row(c) for c in order}
common = [rows[c] for c in freq]
assert all(len(c)==1 for c in universe)
print('FULL',len(full))
for n in (24,500,2500,len(full)):
    group = list(rows.values())[:n]
    print(n,Counter(r['display'] for r in group),Counter(r['state'] for r in group),Counter(r['how'] for r in group),
          sum(bool(r['bu']) for r in group),max(r['rank'] or 0 for r in group))
examples = {}
for i,c in enumerate(classic):
    g = freq[c]['glyphId']
    assert g.startswith('S') and c in sw
    if i<12:
        f = comps[c]['forms'][0]
        sample = dict(canvas=[80*min(1,f['aspect']),80/max(1,f['aspect'])],parts=[dict(component=c,form=f['id'],anchorX=.05,
                      anchorY=.05,scaleX=.90,scaleY=.90)])
    else:
        sample = splits[g]
        assert status(sample)=='已配齐' and len(sample['parts'])==2
    svg = X.render_svg(sample,forms,sw=min(3.25,min(sample['canvas'])*.65)).replace('#c0392b','#aa3522').replace('#2471a3','#186361')
    examples[c] = dict(pic=base64.b64encode(X.read_zip(X.F_IMG,g+'.png')).decode(),
                       svg=svg, text=sw[c][0]['text'], labels=[p['form'] for p in sample['parts']])
# 静态解读只适用于这一批数据。变更时提示编辑同步核对。
summary = [len(catalog),len(images),sum(map(len,sw.values())),len(sw),len(set(images)&set(sw)),
           len(comps),len(forms),len(splits),len(main),len(made),len(fix),len(universe)]
if summary != [14119,14112,9820,9805,9649,1051,1127,2553,9828,574,17,14791]:
    raise ValueError(f'字数已变化，请同步修改说明及模板。当前为 {summary}')
assert set(used) == set(comps)
assert len(full)==13773 and len(full&set(sw))==9688 and len(set(images)-full)==901
assert len(set(freq)&set(sw))==1981 and len(set(freq)&made)==243 and len(set(freq)&fix)==4
assert len(set(freq)-main-made)==195 and sum(r['how']=='多候选待核' for r in common)==196
assert [sum(bool(r['split']) for r in common[:n]) for n in (500,2500)]==[112,514]
assert all(rows[c]['text'] and rows[c]['ref'] for c in list(freq)[:500])
assert Counter(r['why'] for r in rows.values() if r['kind']=='基本候选') == {'未解析':29,'仅自身':5,'象形':90}
assert Counter(status(h) for h in splits.values()) == {'已配齐':1166,'含推定':1234,'缺写法':153}
header = dict(c='字',level='首次入选层',origin='全库收录依据',how='现代字对应方式',ref='原文位置',text='常用层首条说解',g='原图代号',bu='说文同名字头所属部',modern='对应现代候选字',rank='语料频序',target='常用层主图参考号',
              kind='部件类别',why='初分依据',forms='写法编号',uses='引用写法的字数',split='拆字图号',state='配齐情况',
              review='校对状态',parts='拼合（＊为推定）',display='展示方式',ids='补拼或替换结构')
def export(name, items):
    with (OUT/(name+'.csv')).open('w',encoding='utf-8-sig',newline='') as f:
        writer = csv.DictWriter(f,fieldnames=list(header))
        writer.writerow(header)
        writer.writerows(items)

export('01-经典24字',[rows[c] for c in classic])
export('02-说文常用500字',common[:500])
export('03-常用扩展2500字',common)
export('04-项目全库',list(rows.values())[:len(full)])
export('原图与字头对照',rows.values())
export('部件初分依据',sorted((rows[c] for c in comps),key=lambda r:(r['kind'],r['why']!='未解析',-r['uses'],r['c'])))
priority = [r for r in rows.values() if r['kind']=='基本候选' and r['why'] in ('未解析','仅自身')]
queue = [r for r in common[:500] if r['state'] in ('缺写法','含推定')]
export('首批拆字复核',sorted(queue,key=lambda r:r['state']!='缺写法'))
export('基本单元复核',sorted(priority,key=lambda r:-r['uses']))
export('补拼与替换', [rows[c.lstrip('!')] for c in ids])
payload = dict(glyphs={c:shown[c][3] for c in freq if c in shown},
               photos={c:base64.b64encode(X.read_zip(X.F_IMG,t['glyphId']+'.png')).decode()
                       for c,t in freq.items() if c not in shown},rows=[{k:v for k,v in r.items() if v!=''} for r in rows.values()],examples=examples,
               used={c:''.join(sorted(v)) for c,v in used.items()})
inline = json.dumps(payload,ensure_ascii=False,separators=(',',':')).replace('</','<\\/')
template = (OUT/'导览模板.html.in').read_text(encoding='utf8')
template = template.replace('__GEO__',(W/'几何.js').read_text(encoding='utf8'))
assert template.count('__DATA__')==1
(OUT/'index.html').write_text(template.replace('__DATA__',inline),encoding='utf8')
print('生成完成',summary)

# 便携版只打包导览和清单，工程路径改为纯文字。
portable = (OUT/'说明.md').read_text(encoding='utf8').split('这份导览是内部核对快照。')[0]
portable = re.sub(r'\[([^\]]+)\]\(<?\.\./[^)]+\)',r'\1',portable)
portable += '这份导览是内部核对快照，工程源文件保留在项目目录。'
bundle = OUT/'小篆字库-团队导览.zip'
with zipfile.ZipFile(bundle,'w',compression=zipfile.ZIP_DEFLATED) as archive:
    archive.writestr('说明.md',portable.replace('[现代频序候选池](字频候选池.csv)','现代频序候选池'))
    for filename in ['index.html','01-经典24字.csv','02-说文常用500字.csv','03-常用扩展2500字.csv',
                     '04-项目全库.csv','原图与字头对照.csv',
                     '部件初分依据.csv','首批拆字复核.csv','基本单元复核.csv','补拼与替换.csv']:
        archive.write(OUT/filename,filename)
