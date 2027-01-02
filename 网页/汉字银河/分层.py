"""用四层选字表和现有骨架生成银河的分层资料，保留数据.js 中的原编号。"""
from pathlib import Path
import csv
import json
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT/'小篆字库/工具'))
import xzlib as X


def enc(v):
    a, b = divmod(max(0, min(8099, round(v))), 90)
    return (chr(35+a)+chr(35+b)).replace('\\', '~')


def outline(skel):
    k = 8000/max(skel['w'], skel['h'])
    lines = []
    for _, _, pts in skel['edges']:
        if len(pts)<2:
            continue
        lines.append(''.join(enc(x*k)+enc(y*k) for x,y in X.rdp(pts, 0.58)))
    assert lines, skel['glyphId']
    return '!'.join(lines)


def generate():
    with (ROOT/'团队导览/04-项目全库.csv').open(encoding='utf-8-sig') as f:
        selected = list(csv.DictReader(f))
    s = (HERE/'数据.js').read_text(encoding='utf8')
    data = json.loads(s[s.index('{'):s.rindex(';')])
    shown = {r[0] for r in data['chars']+data['made']}
    labels = ''.join(r['字'] for r in selected)
    assert len(labels)==len(set(labels))==13773 and shown <= set(labels)
    limits = [sum(int(r['首次入选层'])<=i for r in selected) for i in range(1,5)]
    assert limits==[24,500,2500,13773]
    assert all(int(r['首次入选层'])==1+sum(i>=n for n in limits) for i,r in enumerate(selected))
    extra = [(r['字'],r['原图代号'].split()[0],r['拼合（＊为推定）']) for r in selected if r['字'] not in shown]
    skeletons = X.load_skeletons({g for c,g,p in extra})
    archive = []
    for c,g,parts in extra:
        sk = skeletons[g]
        assert sk['char']==c
        archive.append([c,g,outline(sk),sk.get('bu') or '',parts])
    entries = {r['字']:[r['常用层首条说解'],r['原文位置']] for r in selected[:500]}
    assert len(entries)==500 and all(text and ref for text,ref in entries.values())
    layer = dict(entries=entries,labels=labels, limits=limits, modern=''.join(r['对应现代候选字'] for r in selected[:2500]),
                 pending=''.join(r['字'] for r in selected if r['现代字对应方式']=='多候选待核'),
                 fixed=''.join(r['字'] for r in selected if r['展示方式']=='主图替换'),
                 archive=archive)
    assert len(layer['modern'])==2500
    (HERE/'分层数据.js').write_text('window.STUDY_DATA = '+json.dumps(layer, ensure_ascii=False, separators=(',',':'))+';\n', encoding='utf8')
    print('四层字数',limits,'补入骨架',len(archive))


if __name__=='__main__':
    generate()
