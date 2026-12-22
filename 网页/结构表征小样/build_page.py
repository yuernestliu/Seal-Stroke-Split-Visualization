"""把 2026-12-16 讨论里 03-小样 与 05-部首跑批 的结果打包进网页：python build_page.py

读（都在 _资料/Cluade讨论1-26y1216/ 下，是冻结的静态资料）：
    03-小样/结果/*.json、03-小样/原图/*.png、03-小样/annotation.json
    05-部首跑批/结果/汇总.json、全部结果.jsonl、05-部首跑批/骨架图.jsonl.gz
    字体/NotoSerifSC-SemiBold.otf（标题字体，SIL OFL 1.1，许可见 字体/OFL.txt）
写：index.html（单文件，离线可用：原图以 data URI 内嵌，标题字体按页面用到的字裁剪后内嵌；
    跑批部分只放骨架折线）
需要 fonttools 与 brotli（pip install fonttools brotli）来裁剪字体。
"""
import base64, gzip, io, json, math, os, random

HERE = os.path.dirname(os.path.abspath(__file__))
DISC = os.path.join(HERE, '..', '..', '_资料', 'Cluade讨论1-26y1216')
DEMO = os.path.join(DISC, '03-小样')
ORDER = ['木', '本', '末', '朱', '束', '東', '果', '林', '森', '口', '品', '人', '北', '后', '司']
BATCH = os.path.join(DISC, '05-部首跑批')
BUS = ['木', '水', '艸', '心', '手', '言', '糸', '人', '女', '金']
PER_CAT = 8   # 每个部、每类结果在网页上放几个例字


def rdp(pts, eps):
    if len(pts) < 3:
        return pts
    (x0, y0), (x1, y1) = pts[0], pts[-1]
    L = math.hypot(x1 - x0, y1 - y0)
    best, idx = -1, 0
    for i in range(1, len(pts) - 1):
        x, y = pts[i]
        d = abs((x1 - x0) * (y0 - y) - (x0 - x) * (y1 - y0)) / L if L else math.hypot(x - x0, y - y0)
        if d > best:
            best, idx = d, i
    if best <= eps:
        return [pts[0], pts[-1]]
    return rdp(pts[:idx + 1], eps)[:-1] + rdp(pts[idx:], eps)


SIDE = {'左', '右', '上', '下', '外'}


def cat_of(x):
    """与 05-部首跑批/summarize.py 的五类一致。"""
    st = x['status']; b = st.replace('（偏旁变体）', '')
    if b in ('全部构件对上', '有模板的构件对上'):
        return 'var' if '偏旁变体' in st else 'ok'
    if b == '对上（组合变体）':
        return 'var'
    if b == '只找到主构件':
        return 'side' if x.get('mainPos') in SIDE else 'doubt'
    if b in ('主构件也没找到', '超时'):
        return 'none'
    return None


def glyph_geom(rec, parts=None):
    lab = {}
    for k, (name, es) in enumerate(parts or []):
        for e in es:
            lab[e] = k
    return {'w': rec['w'], 'h': rec['h'],
            'e': ['M' + ' L'.join(f'{x:g} {y:g}' for x, y in rdp([tuple(p) for p in pts], 0.6)) for _, _, pts in rec['edges']],
            'p': [lab.get(i, -1) for i in range(len(rec['edges']))]}


def build_batch():
    summ = json.load(open(os.path.join(BATCH, '结果', '汇总.json'), encoding='utf8'))
    res = [json.loads(l) for l in open(os.path.join(BATCH, '结果', '全部结果.jsonl'), encoding='utf8')]
    rvar = [v for v in summ['radicalVariants'] if not v['sameAsStandalone'] and v['recovered'] > 0]
    rng = random.Random(20261216)
    pick = {}
    for b in BUS:
        for cat in ('ok', 'var', 'side', 'doubt', 'none'):
            xs = sorted((x for x in res if x['bu'] == b and cat_of(x) == cat), key=lambda x: x['glyphId'])
            for x in rng.sample(xs, min(PER_CAT, len(xs))):
                pick[x['glyphId']] = x
    for c in ['桂', '本', '末', '朱', '杲', '杳', '松', '李']:
        for x in res:
            if x['char'] == c and x['bu'] == '木':
                pick[x['glyphId']] = x
    need = set(pick) | {v['glyphId'] for v in rvar}
    stdchars = set(BUS)
    geo, std = {}, {}
    for l in gzip.open(os.path.join(BATCH, '骨架图.jsonl.gz'), 'rt', encoding='utf8'):
        r = json.loads(l)
        if r['glyphId'] in need:
            geo[r['glyphId']] = r
        if r['char'] in stdchars and r['char'] == r['bu']:
            std[r['char']] = glyph_geom(r, [[r['char'], list(range(len(r['edges'])))]])
    items = []
    for gid, x in sorted(pick.items()):
        g = glyph_geom(geo[gid], x.get('parts'))
        g.update({'c': x['char'], 'bu': x['bu'], 'st': x['status'], 'cat': cat_of(x),
                  'parts': [p[0] for p in x.get('parts', [])], 'text': x.get('text', ''),
                  'comps': x.get('components', []), 'free': x.get('freeWhy', []),
                  'shape': x.get('shape'), 'pos': x.get('mainPos'), 'con': x.get('contacts'),
                  'other': x.get('other'), 'rsh': x.get('remainderShape'),
                  'rd': x.get('remainderDesc'), 'td': x.get('templateDesc'),
                  'vof': x.get('variantOf'), 'rv': bool(x.get('radicalVariant'))})
        items.append(g)
    radvars = []
    for v in rvar:
        r = geo[v['glyphId']]
        g = glyph_geom(r, [[v['bu'], v['edges']]])
        g.update({k: v[k] for k in ('bu', 'char', 'support', 'failures', 'recovered', 'desc', 'stdDesc')})
        radvars.append(g)
    rows = []
    for r in summ['radicals']:
        st = r['status']
        cnt = {k: r['cats'].get(k, 0) for k in ('ok', 'var', 'side', 'doubt', 'none')}
        rows.append({'bu': r['bu'], 'images': r['images'], 'testable': r['testable'], 'cnt': cnt,
                     'unlinked': st.get('未链接到字头', 0), 'single': st.get('单一构件', 0),
                     'mainPos': r['mainPos'], 'contact': r['contact'], 'gap': r['otherGap'],
                     'viaRadicalVariant': r['viaRadicalVariant']})
    same = [v['bu'] for v in summ['radicalVariants'] if v['sameAsStandalone']]
    return {'rows': rows, 'total': summ['total'], 'sameRadicals': same, 'items': items, 'std': std, 'radvars': radvars,
            'compvars': summ['variants'][:20], 'nCompVars': len(summ['variants']),
            'nCompVarChars': sum(v['n'] for v in summ['variants']),
            'positions': summ['positions']['checked'], 'posEntries': summ['positions']['entries'],
            'posUnchecked': summ['positions']['unchecked']}


FONT = os.path.join(HERE, '字体', 'NotoSerifSC-SemiBold.otf')


def font_css(text):
    """把标题字体裁剪到 text 里出现的字，返回内嵌的 @font-face。"""
    try:
        from fontTools import subset
    except ImportError:
        raise SystemExit('缺少 fonttools：pip install fonttools brotli')
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['*']
    opts.hinting = False
    opts.desubroutinize = True
    font = subset.load_font(FONT, opts)
    sub = subset.Subsetter(opts)
    sub.populate(text=''.join(sorted(set(text))))
    sub.subset(font)
    buf = io.BytesIO()
    subset.save_font(font, buf, opts)
    b64 = base64.b64encode(buf.getvalue()).decode()
    return ('/* Noto Serif SC SemiBold，只保留本页用到的字。© 2017-2024 Adobe，'
            'SIL Open Font License 1.1，https://openfontlicense.org */\n'
            '@font-face{font-family:"Noto Serif SC";font-weight:600;font-display:block;'
            f'src:url(data:font/woff2;base64,{b64}) format("woff2")}}'), len(buf.getvalue())


def main():
    ann = json.load(open(os.path.join(DEMO, 'annotation.json'), encoding='utf8'))
    res = json.load(open(os.path.join(DEMO, '结果', 'results.json'), encoding='utf8'))
    sens = json.load(open(os.path.join(DEMO, '结果', 'sensitivity.json'), encoding='utf8'))
    imgs = {f.split('_')[1]: f for f in os.listdir(os.path.join(DEMO, '原图'))}
    glyphs = []
    for c in ORDER:
        r = json.load(open(os.path.join(DEMO, '结果', f'{c}.json'), encoding='utf8'))
        b64 = base64.b64encode(open(os.path.join(DEMO, '原图', imgs[c]), 'rb').read()).decode()
        edges = [{'id': e['id'], 'a': e['a'], 'b': e['b'],
                  'd': 'M' + ' L'.join(f'{x:.1f} {y:.1f}' for x, y in rdp([tuple(p) for p in e['points']], 0.35))}
                 for e in r['edges']]
        glyphs.append({
            'char': c, 'glyphId': r['glyphId'], 'w': r['width'], 'h': r['height'], 'sw': r['strokeWidth'],
            'img': 'data:image/png;base64,' + b64,
            'nodes': [{'id': n['id'], 'x': n['x'], 'y': n['y'], 't': n['type']} for n in r['nodes']],
            'edges': edges,
            'strokes': [{'id': s['id'], 'edges': s['edges'], 'nodes': s['nodes']} for s in r['strokes']],
            'comps': [{'id': k['id'], 'label': k['label'], 'edges': k['edges'], 'topology': k['topology'],
                       'typed': k['typedNodes']} for k in r['components']],
            'shared': r['shared'], 'shuowen': r['shuowen'],
            'relations': [{'a': x['a'], 'b': x['b'], 'summary': x['summary'], 'layout': x.get('layout'),
                           'contacts': [{'node': t['node'], 'kind': t['kind'], 'text': t['text'],
                                         'pos': [p['text'] for p in t.get('position', [])]} for t in x['contacts']]}
                          for x in r['relations']],
        })
    # 「位置」一节：沿木干从上到下列出经过的节点，标出是木自身的枝、根，还是别的构件
    seqs = {}
    for c in ['本', '末', '朱', '束', '東', '果']:
        r = json.load(open(os.path.join(DEMO, '结果', f'{c}.json'), encoding='utf8'))
        host = next(k for k in r['components'] if k['id'] == '木')
        N = {n['id']: n for n in r['nodes']}
        E = {e['id']: e for e in r['edges']}
        own = [s for s in r['strokes'] if set(s['edges']) <= set(host['edges'])]
        vert = [s for s in own if abs(N[s['nodes'][-1]]['y'] - N[s['nodes'][0]]['y']) >= abs(N[s['nodes'][-1]]['x'] - N[s['nodes'][0]]['x'])]
        tr = max(vert, key=lambda s: sum(len(E[e]['points']) for e in s['edges']))
        seq = []
        for nid in tr['nodes']:
            inc = [e for e in r['edges'] if nid in (e['a'], e['b']) and e['id'] not in tr['edges']]
            if not inc:
                continue
            guests = sorted({k['label'].split('（')[0] for e in inc for k in r['components'] if k['id'] != '木' and e['id'] in k['edges']})
            if guests:
                seq.append({'node': nid, 'label': '、'.join(guests), 'guest': True})
            else:
                e = inc[0]
                other = E[e['id']]['b'] if E[e['id']]['a'] == nid else E[e['id']]['a']
                seq.append({'node': nid, 'label': '枝' if N[other]['y'] < N[nid]['y'] else '根', 'guest': False})
        seqs[c] = {'trunk': tr['id'], 'seq': seq}
    data = {'glyphs': glyphs, 'results': res, 'sensitivity': sens, 'log': ann.get('annotationLog', []), 'seqs': seqs,
            'batch': build_batch()}
    sample = json.load(open(os.path.join(DEMO, '结果', '本.json'), encoding='utf8'))
    excerpt = {
        'char': '本', 'glyphId': sample['glyphId'],
        'nodes': [n for n in sample['nodes'] if n['id'] in ('N4', 'N3')],
        'edges': [{**e, 'points': f'…{len(e["points"])} 个点…'} for e in sample['edges'] if e['id'] in ('E7', 'E3')],
        'strokes': [s for s in sample['strokes'] if s['id'] == 'S3'],
        'components': [{k: v for k, v in comp.items() if k != 'bbox'} for comp in sample['components']],
        'shuowen': sample['shuowen'], 'analysis': sample['analysis'],
        'relations': [{'a': x['a'], 'b': x['b'], 'summary': x['summary'],
                       'contacts': [t for t in x['contacts'] if t['node'] == 'N4']} for x in sample['relations']],
    }
    tpl = open(os.path.join(HERE, 'template.html'), encoding='utf8').read()
    js = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    ex = json.dumps(excerpt, ensure_ascii=False, indent=1)
    ex = ex.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
    html = tpl.replace('/*__DATA__*/null', js).replace('__EXCERPT__', ex)
    css, fsize = font_css(html)
    html = html.replace('/*__FONT__*/', css)
    open(os.path.join(HERE, 'index.html'), 'w', encoding='utf8').write(html)
    print('index.html', len(html.encode()) // 1024, 'KB; data', len(js.encode()) // 1024, 'KB; font', fsize // 1024, 'KB')


if __name__ == '__main__':
    main()
