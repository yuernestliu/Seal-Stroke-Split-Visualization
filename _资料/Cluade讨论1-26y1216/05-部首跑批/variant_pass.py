"""第二遍：从数据里找偏旁变体，再用它重找主构件。

用法：python variant_pass.py <骨架图.jsonl.gz> <说文解析.json> <结果目录> <批次名> 部1 部2 ...

第一遍（match.py）里没能全部对上的字，有不少是偏旁在合体字里有固定的另一种写法
（例如「人」作左旁时两笔在顶上折角相连，单字「人」则是一笔从另一笔上分出）。
这时单字模板要么找不到，要么在声符内部认出一个形似的替身。
这里对每个部：取这些字最左边的一个连通块，按连接方式分组；某种连接方式在至少
MIN_SUPPORT 个字里出现，就把它当作该偏旁的「偏旁变体」，用其中形状最居中的一例作模板，
对这一部所有没能全部对上的字重跑一遍。

模板是从这些字自己身上学来的，所以「主构件找到了」本身不算证据。
只有重跑后剩下部分也与另一个构件的单字对上（全部构件对上），才采用新结果。
输出 <结果目录>/variant_pass_<批次名>/match_results.jsonl（只含采用的字）与 radical_variants_<批次名>.json。
"""
import collections, gzip, importlib.util, json, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('match', os.path.join(HERE, 'match.py'))
mt = importlib.util.module_from_spec(spec); spec.loader.exec_module(mt)

MIN_SUPPORT = 5
RETRY = {'主构件也没找到', '只找到主构件'}
ACCEPT = {'全部构件对上', '有模板的构件对上'}


def leftmost_cc(g):
    return min(g.ccs, key=lambda cc: g.points(cc)[:, 0].min())


def main():
    gpath, spath, root, tag = sys.argv[1:5]
    bus = sys.argv[5:]
    res = {}
    for d in ('A', 'B'):
        p = os.path.join(root, d, 'match_results.jsonl')
        for l in open(p, encoding='utf8'):
            x = json.loads(l); res[x['glyphId']] = x
    raw, recs = {}, {}
    for line in gzip.open(gpath, 'rb'):
        r = json.loads(line)
        raw.setdefault(r['char'], line)
        if r['glyphId'] in res and res[r['glyphId']]['status'] in RETRY:
            recs[r['glyphId']] = r
    entries = json.load(open(spath, encoding='utf8'))
    M = mt.Matcher(raw, entries)
    M.full_only = True
    outdir = os.path.join(root, f'variant_pass_{tag}'); os.makedirs(outdir, exist_ok=True)
    variants, out = [], []
    for b in bus:
        fails = [recs[k] for k, x in res.items() if x['bu'] == b and k in recs]
        groups = collections.defaultdict(list)
        for r in fails:
            g = mt.Glyph(r)
            if len(g.ccs) < 2:
                continue
            cc = leftmost_cc(g)
            groups[g.classes(cc)].append((r, g, cc))
        if not groups:
            continue
        cls, inst = max(groups.items(), key=lambda kv: len(kv[1]))
        if len(inst) < MIN_SUPPORT:
            print(b, 'no variant; largest group', len(inst), 'of', len(fails))
            continue
        Ps = [mt.normalize(g.points(cc)) for _, g, cc in inst[:40]]
        D = np.array([[mt.chamfer(a, c) for c in Ps] for a in Ps])
        k = int(D.sum(1).argmin())
        src, gsrc, ccsrc = inst[k]
        tmpl = {'glyphId': src['glyphId'], 'classes': collections.Counter(cls), 'P': Ps[k]}
        variants.append({'bu': b, 'glyphId': src['glyphId'], 'char': src['char'], 'edges': sorted(ccsrc),
                         'support': len(inst), 'failures': len(fails), 'desc': mt.describe(cls)})
        std = M.template(b)
        M.templates[b] = tmpl
        found = 0
        for r in fails:
            signal_ok = True
            try:
                mt.signal.signal(mt.signal.SIGALRM, mt._alarm); mt.signal.alarm(mt.TIME_LIMIT)
                x = M.run(r)
            except mt.Timeout:
                signal_ok = False
            finally:
                mt.signal.alarm(0)
            M.release(r)
            if signal_ok and x['status'] in ACCEPT:
                x['status'] = x['status'] + '（偏旁变体）'
                x['radicalVariant'] = src['glyphId']
                out.append(x); found += 1
        M.templates[b] = std
        variants[-1]['recovered'] = found
        variants[-1]['recoveredAll'] = found
        print(b, variants[-1], flush=True)
    with open(os.path.join(outdir, 'match_results.jsonl'), 'w', encoding='utf8') as fh:
        for x in out:
            fh.write(json.dumps(x, ensure_ascii=False) + '\n')
    json.dump(variants, open(os.path.join(root, f'radical_variants_{tag}.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main()
