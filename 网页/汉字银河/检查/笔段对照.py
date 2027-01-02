"""随当前标注和页面结果生成可离线查看的原图对照表。"""
import base64
import csv
import json
import sys
from pathlib import Path
from zipfile import ZipFile

here = Path(__file__).resolve().parent
page = here.parent
sys.path.insert(0, str(page.parent))
import 字库

data = 字库.笔段参考()
log = json.loads((page / '笔段采用.json').read_text(encoding='utf8'))
src = (page / '数据.js').read_text(encoding='utf8')
universe = json.loads(src[src.index('{'):src.rindex('}')+1])
shown = {(r[0], r[14]) for r in universe['chars']}
with ZipFile(字库.文件('0-字库/原始字形.zip')) as images, (here/'笔段对照.csv').open('w', encoding='utf-8-sig', newline='') as f:
    table = csv.writer(f)
    table.writerow(['标准库序号','字形代号','字头','原图字','来源','笔段数','墨迹覆盖率','待核原因','标准笔画最大偏差超过5像素','未归类','银河处理'])
    for g, r in data.items():
        r['glyph'] = g
        r['png'] = base64.b64encode(images.read(g+'.png')).decode()
        r['used'] = universe['strokeRefs'].get(r['char']) == g
        r['reason'] = log[r['char']] if (r['char'],g) in shown else '未收录此字形'
        r['gaps'] = [s['sid']+' / '+s['template']+' · '+str(s['gap'])+' px' for s in r['strokes'] if s.get('gap',0) > 5]
        r['pending'] = [s['sid'] for s in r['strokes'] if 'template' in s and s['template'] is None]
        table.writerow([r['id'], g, r['word'], r['char'], r['source'], len(r['strokes']), f"{r['cover']:.1%}",
                        '、'.join(r['issues']), '、'.join(r['gaps']), '、'.join(r['pending']),
                        '采用'+r['source'] if r['used'] else r['reason']])

template = (here / '笔段对照.html.in').read_text(encoding='utf8')
payload = json.dumps(list(data.values()), ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
(here/'笔段对照.html').write_text(template.replace('/*DATA*/[]', payload), encoding='utf8')
