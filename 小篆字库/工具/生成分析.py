"""由 4-部件、5-拆字、1-说文 生成 6-分析 下的全部文件。6-分析 里的文件都不要手改，改了下次生成会被覆盖。

用法：python 工具/生成分析.py [--不算拟合度]

输出：
  进度.md        给人看的进度：各状态字数、各部、各负责人、最需要人看的字
  字表.json      每个已拆的字：状态、用了哪些写法、拟合度
  部件索引.json  每个部件：类别、各写法被多少字用到、用到它的字
  字族.json      按声符、按义符归在一起的字
  层级.json      每个字一层层拆到底的树（先按 5-拆字，没有拆字记录的部件按《说文》）
  宇宙.json      汉字宇宙用的节点与连线（字、部件，以及「由…组成」的关系）
  标准写法.json  画标准写法要的全部几何：用到的写法（单位框内路径）和每个字的放置参数
"""
import collections
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import xzlib as X  # noqa: E402

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

MAX_DEPTH = 8


def main():
    with_fit = '--不算拟合度' not in sys.argv
    catalog = X.load_catalog()
    comps = X.load_components()
    forms = X.form_index(comps)
    chai = X.load_chaizi()
    sw = X.load_shuowen()
    skel = X.load_skeletons(set(chai)) if with_fit else {}
    X.D_ANA.mkdir(exist_ok=True)

    # ---- 字表
    table = {}
    for g, r in chai.items():
        row = catalog.get(g, {})
        table[g] = {
            'char': r['char'], 'bu': row.get('bu', ''), 'rank500': row.get('rank500', ''),
            'status': r['status'], 'owner': r.get('owner', ''), 'reviewer': r.get('reviewer', ''),
            'parts': [{'component': p['component'], 'form': p.get('form'), 'role': p.get('role', ''),
                       'origin': p.get('origin')} for p in r['parts']],
            'fit': X.fit_score(r, forms, skel.get(g)) if with_fit else None,
        }
    X.save_json(X.D_ANA / '字表.json', table)

    # ---- 部件索引
    uses = collections.defaultdict(list)
    for g, t in table.items():
        for p in t['parts']:
            uses[p['form'] or ('?' + p['component'])].append(g)
    index = {}
    for name, c in comps.items():
        fl = []
        chars = set()
        for f in c['forms']:
            fl.append({'id': f['id'], 'name': f.get('name', ''), 'standard': bool(f.get('standard')),
                       'status': f['status'], 'uses': len(uses.get(f['id'], []))})
            chars |= {table[g]['char'] for g in uses.get(f['id'], [])}
        index[name] = {'kind': c['kind'], 'forms': fl, 'uses': sum(x['uses'] for x in fl), 'chars': sorted(chars)}
    missing = collections.Counter()
    for t in table.values():
        for p in t['parts']:
            if p['form'] is None and p['component'] != '其余':
                missing[p['component']] += 1
    X.save_json(X.D_ANA / '部件索引.json', {'components': index, 'noForm': dict(missing.most_common())})

    # ---- 字族
    by_role = {'声': collections.defaultdict(set), '义': collections.defaultdict(set)}
    for t in table.values():
        for p in t['parts']:
            if p['role'] in by_role:
                by_role[p['role']][p['component']].add(t['char'])
    fam = {f'按{k}符': {c: sorted(v) for c, v in sorted(d.items(), key=lambda kv: -len(kv[1])) if len(v) >= 2}
           for k, d in by_role.items()}
    X.save_json(X.D_ANA / '字族.json', fam)

    # ---- 层级：字 → 部件 → 部件的部件 …
    chai_by_char = {}
    for g, r in sorted(chai.items(), key=lambda kv: catalog.get(kv[0], {}).get('source') != '說文'):
        chai_by_char.setdefault(r['char'], r)

    def sw_parts(c):
        es = sw.get(c)
        if not es:
            return None
        e = es[0]
        out = []
        for x in e.get('semantic', []) + [p for p in e.get('phonetic', []) if p not in e.get('semantic', [])]:
            if x != c:                                   # 「从反厶」之类解析成自己，不算组成
                out += [x] * e.get('count', {}).get(x, 1)
        return out or None

    def tree(c, depth, stack):
        node = {'c': c}
        if depth >= MAX_DEPTH or c in stack:
            return node
        r = chai_by_char.get(c)
        kids = None
        if r and not (len(r['parts']) == 1 and r['parts'][0]['component'] == c):
            kids, node['by'] = [p['component'] for p in r['parts'] if p['component'] != '其余'], '拆字'
        elif not (c in comps and comps[c]['kind'] == 'basic'):
            kids = sw_parts(c)
            if kids:
                node['by'] = '说文'
        if kids:
            node['parts'] = [tree(k, depth + 1, stack | {c}) for k in kids]
        return node

    def depth_of(n):
        return 1 + max((depth_of(k) for k in n.get('parts', [])), default=0) if n.get('parts') else 0

    def leaves(n):
        return [n['c']] if not n.get('parts') else [x for k in n['parts'] for x in leaves(k)]

    levels = {}
    for c in sorted(chai_by_char):
        t = tree(c, 0, frozenset())
        levels[c] = {'depth': depth_of(t), 'leaves': leaves(t), 'tree': t}
    X.save_json(X.D_ANA / '层级.json', levels)

    # ---- 宇宙
    nodes, links = {}, []
    for g, t in table.items():
        nodes.setdefault('字:' + t['char'], {'id': '字:' + t['char'], 'type': '字', 'label': t['char'],
                                            'glyph': g, 'status': t['status'], 'rank500': t['rank500']})
        for p in t['parts']:
            if p['component'] == '其余':
                continue
            cid = '件:' + p['component']
            nodes.setdefault(cid, {'id': cid, 'type': '部件', 'label': p['component'],
                                   'kind': comps.get(p['component'], {}).get('kind', 'unknown'),
                                   'uses': index.get(p['component'], {}).get('uses', 0)})
            links.append({'source': '字:' + t['char'], 'target': cid, 'type': '由…组成',
                          'role': p['role'], 'form': p['form']})
    seen_links = set()

    def add_comp(c):
        cid = '件:' + c
        if cid not in nodes:
            nodes[cid] = {'id': cid, 'type': '部件', 'label': c, 'kind': comps.get(c, {}).get('kind', 'unknown'),
                          'uses': index.get(c, {}).get('uses', 0), 'treeOnly': c not in index}
        return cid

    def walk(n):
        for k in n.get('parts', []):
            key = (n['c'], k['c'])
            if k['c'] != n['c'] and key not in seen_links:
                seen_links.add(key)
                links.append({'source': add_comp(n['c']), 'target': add_comp(k['c']), 'type': '由…组成',
                              'by': n.get('by', '')})
            walk(k)

    for c in [n['label'] for n in list(nodes.values()) if n['type'] == '部件']:
        walk(levels.get(c) and levels[c]['tree'] or tree(c, 0, frozenset()))
    X.save_json(X.D_ANA / '宇宙.json', {'nodes': list(nodes.values()), 'links': links})

    # ---- 标准写法：网站只靠这一份就能画出每个字
    geo = {'forms': {fid: {'component': forms[fid][0], 'name': forms[fid][1].get('name', ''),
                           'standard': bool(forms[fid][1].get('standard')),
                           'aspect': forms[fid][1]['aspect'], 'commands': forms[fid][1]['commands']}
                     for fid in sorted(forms)},
           'glyphs': {g: {'char': r['char'], 'canvas': r['canvas'], 'status': r['status'],
                          'parts': [[p.get('form'), p['component']] + [p[k] for k in X.PLACE_KEYS] + [p.get('rotationDeg', 0)]
                                    for p in r['parts'] if all(k in p for k in X.PLACE_KEYS)]}
                      for g, r in chai.items()},
           'partFields': ['form', 'component'] + X.PLACE_KEYS + ['rotationDeg']}
    X.save_json(X.D_ANA / '标准写法.json', geo)

    # ---- 进度
    st = collections.Counter(t['status'] for t in table.values())
    by_owner = collections.Counter(t['owner'] or '（未认领）' for t in table.values())
    by_bu = collections.defaultdict(collections.Counter)
    for t in table.values():
        by_bu[t['bu'] or '（小篆来源）'][t['status']] += 1
    fstat = collections.Counter(f['status'] for c in comps.values() for f in c['forms'])
    kinds = collections.Counter(c['kind'] for c in comps.values())
    r500 = [g for g, row in catalog.items() if row['rank500']]
    in500 = collections.Counter(table[g]['status'] if g in table else '未开始' for g in r500)
    L = ['# 进度', '', '由 `工具/生成分析.py` 生成，不要手改。', '',
         '## 拆字', '', f'有拆字记录的字形 {len(table)} 个（原图共 {len(catalog)} 张）。', '',
         '| 状态 | 字数 |', '| --- | ---: |']
    L += [f'| {X.STATUS_ZH[s]}（{s}） | {st.get(s, 0)} |' for s in X.STATUS]
    L += ['', f'常用 500 字：' + '，'.join(f'{X.STATUS_ZH.get(k, k)} {v}' for k, v in in500.most_common()), '',
          '| 负责人 | 字数 |', '| --- | ---: |']
    L += [f'| {k} | {v} |' for k, v in by_owner.most_common()]
    L += ['', '| 部 | ' + ' | '.join(X.STATUS_ZH[s] for s in X.STATUS) + ' |', '| --- |' + ' ---: |' * 4]
    for bu, cnt in sorted(by_bu.items(), key=lambda kv: -sum(kv[1].values()))[:20]:
        L.append(f'| {bu} | ' + ' | '.join(str(cnt.get(s, 0)) for s in X.STATUS) + ' |')
    L += ['', '## 部件', '', f'部件 {len(comps)} 个：基本单元 {kinds.get("basic", 0)}，合成 {kinds.get("compound", 0)}，'
          f'未定 {kinds.get("unknown", 0)}。写法 {sum(fstat.values())} 种：'
          + '，'.join(f'{X.STATUS_ZH[s]} {fstat.get(s, 0)}' for s in X.STATUS) + '。', '']
    if missing:
        L += ['还没有写法、但已有字用到的部件（按用到的字数）：' + '、'.join(f'{c}（{n}）' for c, n in missing.most_common(30)), '']
    top = sorted(index.items(), key=lambda kv: -kv[1]['uses'])[:30]
    L += ['用得最多的部件：' + '、'.join(f'{c}（{v["uses"]}）' for c, v in top), '']
    if with_fit:
        fl = [(t['fit'], g) for g, t in table.items() if t['fit']]
        if fl:
            devs = sorted(f['dev'] for f, _ in fl)
            covs = sorted(f['cover'] for f, _ in fl)
            full = sorted(f['dev'] for f, g in fl if all(p['form'] and p['origin'] == 'matched' for p in table[g]['parts']))
            med = lambda xs: xs[len(xs) // 2]
            worst = sorted(((f['dev'], g) for f, g in fl if table[g]['status'] == 'auto'), reverse=True)[:30]
            low = sorted(((f['cover'], g) for f, g in fl if table[g]['status'] == 'auto'))[:30]
            L += ['## 拟合度', '',
                  '把合成的标准写法和原字骨架比一比，有两个数：',
                  '',
                  '- 偏差：合成笔画离原字骨架平均多远，以线宽为单位。',
                  '- 覆盖：原字骨架有多大比例落在合成笔画一个线宽以内。还有部件没写法或漏了部件时偏低。',
                  '',
                  f'{len(fl)} 个字的偏差中位数 {med(devs)}，覆盖中位数 {med(covs)}。'
                  f'全部构件都按单字形对上的 {len(full)} 个字，偏差中位数 {med(full) if full else "—"}。', '',
                  '偏差最大的 30 个自动结果：' + '、'.join(f'{table[g]["char"]}（{d}）' for d, g in worst), '',
                  '覆盖最低的 30 个自动结果：' + '、'.join(f'{table[g]["char"]}（{c}）' for c, g in low), '']
    (X.D_ANA / '进度.md').write_text('\n'.join(L) + '\n', encoding='utf-8')
    print('\n'.join(L[:12]))
    print('写出', ', '.join(p.name for p in sorted(X.D_ANA.glob('*'))))


if __name__ == '__main__':
    main()
