"""汇总 match.py 的结果：各部的对上率、组合变体、主构件位置、《说文》明说位置的核对。

用法：python summarize.py <结果目录> 部1 部2 ...
读取 <结果目录>/*/match_results.jsonl，写出 <结果目录>/汇总.json 与 <结果目录>/全部结果.jsonl。

组合变体：《说文》说「从主构件、X」，主构件找到了，剩下部分的连接方式与 X 单字不同；
若至少两个不同的字里，剩下部分的连接方式彼此相同，就认为 X 在合体字里有一种固定写法，
这些字记为「对上（组合变体）」。
"""
import collections, glob, json, os, sys

TESTABLE_EXCLUDE = {'部首本字', '未链接到字头', '单一构件', '构件都无模板'}
ORDER = ['全部构件对上', '有模板的构件对上', '对上（组合变体）', '只找到主构件', '主构件也没找到', '超时']
VAR = '（偏旁变体）'


def base(st):
    return st.replace(VAR, '')


SIDE = {'左', '右', '上', '下', '外'}


def cat_of(x):
    """五类：ok 全部构件对上；var 用变体对上；side 只找到主构件且主构件在一侧；
    doubt 只找到主构件但它落在其余部分内部或与之交叠（抽查多为认错，待核）；none 没找到。"""
    st = x['status']; b = base(st)
    if b in ('全部构件对上', '有模板的构件对上'):
        return 'var' if VAR in st else 'ok'
    if b == '对上（组合变体）':
        return 'var'
    if b == '只找到主构件':
        return 'side' if x.get('mainPos') in SIDE else 'doubt'
    if b in ('主构件也没找到', '超时'):
        return 'none'
    return None


def gap(x):
    """剩下部分与另一构件单字的差距：端点、分叉、闭环、连通块个数之差的绝对值之和。"""
    a, b = x.get('remainderDesc'), x.get('templateDesc')
    if not a or not b:
        return None
    return sum(abs(a[k] - b[k]) for k in ('ends', 'junctions', 'cycles', 'parts'))


def main():
    root = sys.argv[1]
    bus = sys.argv[2:]
    res = {}
    for p in sorted(glob.glob(os.path.join(root, '*', 'match_results.jsonl'))):
        for l in open(p, encoding='utf8'):
            x = json.loads(l)
            res[x['glyphId']] = x
    R = list(res.values())

    # 组合变体
    groups = collections.defaultdict(list)
    for x in R:
        if base(x['status']) == '只找到主构件' and len(x.get('components', [])) == 2 and not x.get('free') and x.get('remainderSig'):
            other = [c for c in x['components'] if c != x['mainComponent']]
            if len(other) == 1:
                groups[(other[0], x['remainderSig'])].append(x)
    variants = []
    for (c, sig), xs in groups.items():
        chars = sorted({x['char'] for x in xs})
        if len(chars) >= 2:
            for x in xs:
                x['status'] = '对上（组合变体）' + (VAR if VAR in x['status'] else '')
                x['variantOf'] = c
                x['variantSig'] = sig
            variants.append({'component': c, 'sig': sig, 'chars': chars, 'n': len(chars)})
    variants.sort(key=lambda v: (-v['n'], v['component']))

    summary = {'radicals': [], 'variants': variants}
    for b in bus:
        xs = [x for x in R if x['bu'] == b]
        st = collections.Counter(x['status'] for x in xs)
        test = [x for x in xs if x['status'] not in TESTABLE_EXCLUDE]
        cats = collections.Counter(cat_of(x) for x in test)
        found_main = [x for x in test if base(x['status']) in ORDER[:4]]
        full = [x for x in test if base(x['status']) in ORDER[:3]]
        only = [x for x in test if base(x['status']) == '只找到主构件' and gap(x) is not None]
        gaps = collections.Counter(min(gap(x), 3) for x in only)
        pos = collections.Counter(x.get('mainPos') for x in found_main if x.get('mainPos'))
        con = collections.Counter()
        for x in found_main:
            c = x.get('contacts')
            if c is None:
                continue
            con['相离' if not c else ('相交' if '交' in c else '相接')] += 1
        summary['radicals'].append({
            'bu': b, 'images': len(xs), 'status': dict(st), 'testable': len(test), 'cats': dict(cats),
            'mainFound': len(found_main), 'allFound': len(full),
            'viaRadicalVariant': sum(1 for x in found_main if VAR in x['status']),
            'otherGap': {('≥3' if k == 3 else str(k)): v for k, v in sorted(gaps.items())},
            'mainPos': dict(pos.most_common()), 'contact': dict(con),
            'shapeMain': sorted(x['shape'][0] for x in found_main if x.get('shape')),
        })
    # 《说文》明说位置
    pc = []
    for x in R:
        for c in x.get('posCheck') or []:
            pc.append({'char': x['char'], 'bu': x['bu'], 'x': c[0], 'host': c[1], 'shuowen': c[2], 'graph': c[3], 'status': x['status']})
    posx = [x for x in R if x.get('pos')]
    summary['positions'] = {'entries': len(posx), 'checked': pc,
                            'unchecked': [{'char': x['char'], 'bu': x['bu'], 'status': x['status'], 'pos': x['pos']}
                                          for x in posx if not x.get('posCheck')]}
    # 各部首单字的连接方式，便于与从数据里学到的偏旁写法比较
    import gzip, importlib.util
    here = os.path.dirname(os.path.abspath(__file__))
    spec = importlib.util.spec_from_file_location('match', os.path.join(here, 'match.py'))
    mt = importlib.util.module_from_spec(spec); spec.loader.exec_module(mt)
    stds = {}
    for l in gzip.open(os.path.join(here, '骨架图.jsonl.gz'), 'rt', encoding='utf8'):
        r = json.loads(l)
        if r['char'] in bus and r['bu'] == r['char']:
            g = mt.Glyph(r)
            stds[r['char']] = mt.describe(g.classes(range(g.n)))
    rv = []
    for p in sorted(glob.glob(os.path.join(root, 'radical_variants_*.json'))):
        rv.extend(json.load(open(p, encoding='utf8')))
    for v in rv:
        v['stdDesc'] = stds.get(v['bu'])
        v['sameAsStandalone'] = v['desc'] == v['stdDesc']
    summary['radicalVariants'] = rv
    summary['standalone'] = stds
    tot = collections.Counter()
    for r in summary['radicals']:
        tot['images'] += r['images']; tot['testable'] += r['testable']
        tot['mainFound'] += r['mainFound']; tot['allFound'] += r['allFound']
        for k, v in r['status'].items():
            tot['status:' + k] += v
    summary['total'] = dict(tot)
    json.dump(summary, open(os.path.join(root, '汇总.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)
    with open(os.path.join(root, '全部结果.jsonl'), 'w', encoding='utf8') as fh:
        for x in sorted(R, key=lambda x: x['glyphId']):
            fh.write(json.dumps(x, ensure_ascii=False) + '\n')
    print('部 | 图 | 可检验 | 主构件找到 | 全部构件对上(含变体)')
    for r in summary['radicals']:
        t = max(r['testable'], 1)
        print(r['cats'])
        print(r['bu'], r['images'], r['testable'], f"{r['mainFound']} ({r['mainFound'] / t:.0%})", f"{r['allFound']} ({r['allFound'] / t:.0%})", 'var', r['viaRadicalVariant'], 'gap', r['otherGap'], r['mainPos'], r['contact'])
    print('total', tot)
    print('variants', len(variants), 'chars', sum(v['n'] for v in variants), [(v['component'], v['n']) for v in variants[:15]])
    ok = sum(1 for c in pc if c['shuowen'] == c['graph'])
    print('positions: entries', len(posx), 'checked', len(pc), 'agree', ok)
    for c in pc:
        print(' ', c['char'], c['x'], '在', c['host'], c['shuowen'], '→', c['graph'], c['status'])


if __name__ == '__main__':
    main()
