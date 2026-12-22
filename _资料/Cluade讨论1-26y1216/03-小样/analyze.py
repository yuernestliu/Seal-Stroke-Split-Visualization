"""在骨架图上叠加「笔」「构件」「构意」三层，推导构件关系，检验两个假设。

用法：python analyze.py <图目录> <annotation.json> <输出目录>

输出：
  <输出目录>/<字>.json   单字的四层数据（骨架图、笔、构件、构意）和推导出的关系
  <输出目录>/results.json  假设检验汇总
"""
import json, math, os, sys, itertools
import numpy as np
import networkx as nx

COLLINEAR_DEG = 145   # 两条边在节点处的夹角大于此值，视为同一笔穿过节点
TANGENT_SW = 1.6      # 取切向时沿边走出的距离（倍线宽）


# ---------- 基本几何 ----------

def arclen(pts):
    return sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def walk(pts, dist):
    """从折线起点沿线走 dist，返回到达的点。"""
    acc = 0.0
    for i in range(len(pts) - 1):
        seg = math.dist(pts[i], pts[i + 1])
        if acc + seg >= dist and seg > 0:
            t = (dist - acc) / seg
            return (pts[i][0] + t * (pts[i + 1][0] - pts[i][0]), pts[i][1] + t * (pts[i + 1][1] - pts[i][1]))
        acc += seg
    return tuple(pts[-1])


def resample(pts, step=0.5):
    out = [tuple(pts[0])]
    L = arclen(pts)
    n = max(1, int(L / step))
    for i in range(1, n + 1):
        out.append(walk(pts, L * i / n))
    return out


# ---------- 第 1 层：骨架图与节点类型 ----------

def incidences(g, edge_ids=None):
    """每个节点上，各条边离开节点的方向。"""
    sw = g['strokeWidth']
    inc = {n['id']: [] for n in g['nodes']}
    for e in g['edges']:
        if edge_ids is not None and e['id'] not in edge_ids:
            continue
        pts = e['points']
        k = min(TANGENT_SW * sw, arclen(pts) / 2)
        p0 = walk(pts, k)
        p1 = walk(pts[::-1], k)
        inc[e['a']].append((e['id'], 'a', (p0[0] - pts[0][0], p0[1] - pts[0][1])))
        inc[e['b']].append((e['id'], 'b', (p1[0] - pts[-1][0], p1[1] - pts[-1][1])))
    return inc


def angle(u, v):
    nu, nv = math.hypot(*u), math.hypot(*v)
    if nu == 0 or nv == 0:
        return 0.0
    c = max(-1.0, min(1.0, (u[0] * v[0] + u[1] * v[1]) / (nu * nv)))
    return math.degrees(math.acos(c))


def type_nodes(g, edge_ids=None):
    """节点类型：端 / 接（T）/ 交（X）/ 分（Y）。同时给出「同一笔穿过节点」的边对。"""
    inc = incidences(g, edge_ids)
    types, pairs = {}, {}
    for nid, lst in inc.items():
        d = len(lst)
        cand = []
        for (i, x), (j, y) in itertools.combinations(enumerate(lst), 2):
            a = angle(x[2], y[2])
            if a >= COLLINEAR_DEG:
                cand.append((a, i, j))
        cand.sort(reverse=True)
        used, chosen = set(), []
        for a, i, j in cand:
            if i in used or j in used:
                continue
            used |= {i, j}
            chosen.append(((lst[i][0], lst[i][1]), (lst[j][0], lst[j][1]), round(a, 1)))
        pairs[nid] = chosen
        if d == 0:
            t = None
        elif d == 1:
            t = '端'
        elif d == 2:
            t = '连' if chosen else '折'
        elif d == 3:
            t = '接' if len(chosen) == 1 else '分'
        elif d == 4:
            t = '交' if len(chosen) == 2 else ('接分' if len(chosen) == 1 else '分')
        else:
            t = '多'
        types[nid] = t
    return types, pairs


# ---------- 第 2 层：笔（顺着笔势把边连成路径） ----------

def strokes(g, pairs):
    eid = {e['id']: e for e in g['edges']}
    link = {}   # (edge, end) -> (edge, end)
    for nid, ch in pairs.items():
        for (e1, end1), (e2, end2), _ in ch:
            link[(e1, end1)] = (e2, end2)
            link[(e2, end2)] = (e1, end1)
    seen, out = set(), []
    for e in g['edges']:
        if e['id'] in seen:
            continue
        # 找到这一笔的一头
        cur, end = e['id'], 'a'
        visited = {cur}
        while (cur, end) in link:
            nxt, nend = link[(cur, end)]
            if nxt in visited:
                break
            visited.add(nxt)
            cur, end = nxt, ('b' if nend == 'a' else 'a')
        # 从这一头走到另一头
        start_edge, start_end = cur, end
        seq, nodes, pts = [], [], []
        cur, end = start_edge, start_end
        while True:
            seq.append(cur); seen.add(cur)
            E = eid[cur]
            p = E['points'] if end == 'a' else E['points'][::-1]
            n0, n1 = (E['a'], E['b']) if end == 'a' else (E['b'], E['a'])
            if not nodes:
                nodes.append(n0)
            nodes.append(n1)
            pts.extend(p if not pts else p[1:])
            other = 'b' if end == 'a' else 'a'
            if (cur, other) not in link:
                break
            nxt, nend = link[(cur, other)]
            if nxt in seen:
                break
            cur, end = nxt, nend
        # 统一方向：竖向笔从上往下，横向笔从左往右
        dx, dy = pts[-1][0] - pts[0][0], pts[-1][1] - pts[0][1]
        if (abs(dy) >= abs(dx) and dy < 0) or (abs(dx) > abs(dy) and dx < 0):
            seq, nodes, pts = seq[::-1], nodes[::-1], pts[::-1]
        out.append({'edges': seq, 'nodes': nodes, 'points': pts})
    for i, s in enumerate(out):
        s['id'] = f'S{i + 1}'
    return out


# ---------- 第 3 层：构件 ----------

def comp_graph(g, edge_ids):
    """构件自己的拓扑：只看属于它的边，把度为 2 的点吸收掉。用细分图表示，便于判同构。"""
    G = nx.MultiGraph()
    for e in g['edges']:
        if e['id'] in edge_ids:
            G.add_edge(e['a'], e['b'])
    changed = True
    while changed:
        changed = False
        for n in list(G.nodes):
            if G.degree(n) == 2:
                nb = [v for _, v in G.edges(n)]
                if len(nb) == 2 and n not in nb:
                    G.remove_node(n)
                    G.add_edge(nb[0], nb[1])
                    changed = True
                    break
    H = nx.Graph()
    for n in G.nodes:
        H.add_node(n, kind='v')
    for i, (u, v) in enumerate(G.edges()):
        m1, m2 = f'm{i}a', f'm{i}b'
        H.add_node(m1, kind='e'); H.add_node(m2, kind='e')
        H.add_edge(u, m1); H.add_edge(m1, m2); H.add_edge(m2, v)
    degs = sorted((G.degree(n) for n in G.nodes), reverse=True)
    cycles = G.number_of_edges() - G.number_of_nodes() + nx.number_connected_components(G)
    return G, H, {'degrees': degs, 'edges': G.number_of_edges(), 'cycles': cycles}


def typed_signature(g, edge_ids, G):
    types, _ = type_nodes(g, edge_ids)
    return sorted(types[n] for n in G.nodes if types.get(n) not in (None, '连'))


def comp_points(g, edge_ids):
    pts = []
    for e in g['edges']:
        if e['id'] in edge_ids:
            pts.extend(resample(e['points'], 0.5))
    return np.array(pts)


def bbox(P):
    return [float(P[:, 0].min()), float(P[:, 1].min()), float(P[:, 0].max()), float(P[:, 1].max())]


def normalize(P):
    """各轴分别缩放到 0–1（抵消压扁、拉长）；很扁的构件（如「一」）以长边的 15% 为下限，避免除以 0。"""
    x0, y0, x1, y1 = bbox(P)
    w, h = x1 - x0, y1 - y0
    floor = 0.15 * max(w, h, 1e-6)
    return (P - [x0, y0]) / [max(w, floor), max(h, floor)]


def chamfer(A, B):
    d = np.sqrt(((A[:, None, :] - B[None, :, :]) ** 2).sum(-1))
    return float((d.min(1).mean() + d.min(0).mean()) / 2)


def flip(P):
    Q = P.copy(); Q[:, 0] = 1 - Q[:, 0]
    return Q


# ---------- 构件之间的关系（推导） ----------

def relations(g, comps, types, pairs, sk):
    owner = {}
    for c in comps:
        for e in c['edges']:
            owner.setdefault(e, set()).add(c['id'])
    node_edges = {n['id']: [] for n in g['nodes']}
    for e in g['edges']:
        node_edges[e['a']].append(e['id']); node_edges[e['b']].append(e['id'])
    eid = {e['id']: e for e in g['edges']}
    out = []
    for A, B in itertools.combinations(comps, 2):
        a, b = A['id'], B['id']
        shared_edges = sorted(set(A['edges']) & set(B['edges']))
        contacts = []
        for n in g['nodes']:
            nid = n['id']
            ea = [e for e in node_edges[nid] if a in owner.get(e, ())]
            eb = [e for e in node_edges[nid] if b in owner.get(e, ())]
            if not ea or not eb:
                continue
            if set(ea) <= set(shared_edges) and set(eb) <= set(shared_edges):
                continue
            # 谁在此处「贯通」（拥有一对共线的边）
            through = []
            for (e1, _), (e2, _), _ in pairs[nid]:
                for cid in (a, b):
                    if cid in owner.get(e1, ()) and cid in owner.get(e2, ()):
                        through.append(cid)
            t = types[nid]
            if t == '交' and a in through and b in through:
                kind = '交'
                desc = f'{A["label"]}与{B["label"]}十字相交'
            elif t in ('接', '接分') and len(set(through)) == 1:
                host = through[0]
                guest = b if host == a else a
                kind = '接'
                desc = f'{label_of(comps, guest)}的端点接在{label_of(comps, host)}身上'
            else:
                kind = t
                desc = f'{A["label"]}与{B["label"]}在此相遇（{t}）'
            contacts.append({'node': nid, 'nodeType': t, 'kind': kind, 'through': sorted(set(through)), 'text': desc})
        # 接触点在宿主笔画上的位置：相对于宿主自身的分叉点
        for ct in contacts:
            for host in ct['through']:
                hc = next(c for c in comps if c['id'] == host)
                for s in sk:
                    if ct['node'] in s['nodes'] and all(host in owner.get(e, ()) for e in s['edges']):
                        own_types, _ = type_nodes(g, set(hc['edges']))
                        internal = [n for n in s['nodes'] if own_types.get(n) in ('交', '接', '分', '接分', '多')]
                        if not internal or ct['node'] in internal:
                            continue
                        idx = s['nodes'].index(ct['node'])
                        pos = [s['nodes'].index(n) for n in internal]
                        vertical = abs(s['points'][-1][1] - s['points'][0][1]) >= abs(s['points'][-1][0] - s['points'][0][0])
                        before, after = ('上', '下') if vertical else ('左', '右')
                        if idx < min(pos):
                            where = before
                        elif idx > max(pos):
                            where = after
                        else:
                            where = '中'
                        ct.setdefault('position', []).append({
                            'host': host, 'stroke': s['id'], 'where': where,
                            'text': f'在{hc["label"]}的{s["id"]}上，位于其自身分叉点之{where}' if where != '中' else f'在{hc["label"]}的{s["id"]}上，位于其自身分叉点之间'})
        rel = {'a': a, 'b': b, 'sharedEdges': shared_edges, 'contacts': contacts}
        # 归纳
        kinds = [c['kind'] for c in contacts]
        summary = []
        if shared_edges:
            summary.append('共笔')
        nx_ = kinds.count('交')
        if nx_:
            summary.append(f'十字相交×{nx_}')
        if kinds.count('接'):
            summary.append(f'端点相接×{kinds.count("接")}')
        # 贯穿：一方有闭环，另一方的同一笔与它相交两次
        for P, Q in ((A, B), (B, A)):
            _, _, sig = comp_graph(g, set(P['edges']))
            if sig['cycles'] >= 1:
                cross = [c for c in contacts if c['kind'] == '交']
                strokes_q = {}
                for c in cross:
                    for s in sk:
                        if c['node'] in s['nodes'] and all(Q['id'] in owner.get(e, ()) for e in s['edges']):
                            strokes_q.setdefault(s['id'], []).append(c['node'])
                for sid, ns in strokes_q.items():
                    if len(ns) >= 2:
                        summary.append(f'{Q["label"]}的{sid}贯穿{P["label"]}的闭环')
        wheres = sorted({p['where'] for c in contacts for p in c.get('position', [])})
        if wheres:
            summary.append('位置：' + '、'.join(wheres))
        if not contacts and not shared_edges:
            PA, PB = comp_points(g, set(A['edges'])), comp_points(g, set(B['edges']))
            ba, bb = bbox(PA), bbox(PB)
            ox = max(0, min(ba[2], bb[2]) - max(ba[0], bb[0])) / min(ba[2] - ba[0] + 1e-6, bb[2] - bb[0] + 1e-6)
            oy = max(0, min(ba[3], bb[3]) - max(ba[1], bb[1])) / min(ba[3] - ba[1] + 1e-6, bb[3] - bb[1] + 1e-6)
            if ox < 0.25:
                lay = '左右' if ba[0] < bb[0] else '右左'
            elif oy < 0.25:
                lay = '上下' if ba[1] < bb[1] else '下上'
            elif bb[0] >= ba[0] and bb[2] <= ba[2] and bb[1] >= ba[1] and bb[3] <= ba[3]:
                lay = '包围'
            else:
                lay = '交叠'
            summary.append(f'相离（{lay}）')
            rel['layout'] = lay
        rel['summary'] = summary
        out.append(rel)
    return out


def label_of(comps, cid):
    return next(c['label'] for c in comps if c['id'] == cid)


# ---------- 主程序 ----------

def main():
    gdir, ann_path, out = sys.argv[1:4]
    os.makedirs(out, exist_ok=True)
    ann = json.load(open(ann_path, encoding='utf8'))['glyphs']
    data, instances = {}, []
    for ch, A in ann.items():
        g = json.load(open(os.path.join(gdir, f'{ch}.graph.json'), encoding='utf8'))
        all_e = {e['id'] for e in g['edges']}
        covered = set().union(*[set(c['edges']) for c in A['components']])
        assert covered == all_e, (ch, all_e - covered, covered - all_e)
        types, pairs = type_nodes(g)
        sk = strokes(g, pairs)
        comps = []
        for c in A['components']:
            G, H, sig = comp_graph(g, set(c['edges']))
            P = comp_points(g, set(c['edges']))
            bb = bbox(P)
            comps.append({**c, 'topology': sig, 'typedNodes': typed_signature(g, set(c['edges']), G),
                          'bbox': [round(v, 2) for v in bb]})
            instances.append({'char': ch, 'id': c['id'], 'label': c['label'].split('（')[0], 'H': H, 'sig': sig,
                              'typed': typed_signature(g, set(c['edges']), G), 'P': normalize(P), 'bbox': bb,
                              'glyphSize': (g['width'], g['height'])})
        rels = relations(g, comps, types, pairs, sk)
        for n in g['nodes']:
            n['type'] = types[n['id']]
        rec = {'char': ch, 'glyphId': g['glyphId'], 'width': g['width'], 'height': g['height'],
               'strokeWidth': g['strokeWidth'], 'nodes': g['nodes'], 'edges': g['edges'],
               'strokes': [{'id': s['id'], 'edges': s['edges'], 'nodes': s['nodes']} for s in sk],
               'components': comps, 'shared': A.get('shared', []),
               'shuowen': A['shuowen'], 'analysis': A['analysis'], 'relations': rels}
        data[ch] = rec
        with open(os.path.join(out, f'{ch}.json'), 'w', encoding='utf8') as fh:
            json.dump(rec, fh, ensure_ascii=False, indent=1)

    # ---- 假设二：同一构件换了位置，连接关系是否不变 ----
    groups = {}
    for inst in instances:
        groups.setdefault(inst['label'], []).append(inst)
    identity = []
    for label, insts in groups.items():
        if len(insts) < 2:
            continue
        ref = next((i for i in insts if i['char'] == label), insts[0])
        rows = []
        for i in insts:
            iso = nx.is_isomorphic(ref['H'], i['H'], node_match=lambda x, y: x['kind'] == y['kind'])
            d = chamfer(ref['P'], i['P']); dm = chamfer(flip(ref['P']), i['P'])
            w = i['bbox'][2] - i['bbox'][0]; h = i['bbox'][3] - i['bbox'][1]
            sw_ = 4.0
            rows.append({'char': i['char'], 'id': i['id'], 'sameTopology': bool(iso),
                         'sameTypedNodes': i['typed'] == ref['typed'],
                         'topology': i['sig'], 'typedNodes': i['typed'],
                         'aspect': round(w / max(h, sw_), 2),
                         'heightShare': round(h / i['glyphSize'][1], 2),
                         'shapeDist': round(d, 3), 'shapeDistMirrored': round(dm, 3)})
        identity.append({'label': label, 'reference': f"{ref['char']}·{ref['id']}", 'rows': rows})

    # ---- 镜像：后/司，北的两个人 ----
    def glyph_points(ch):
        rec = data[ch]
        return normalize(comp_points(rec, {e['id'] for e in rec['edges']}))
    mirror = []
    a, b = glyph_points('后'), glyph_points('司')
    gA = comp_graph(data['后'], {e['id'] for e in data['后']['edges']})[1]
    gB = comp_graph(data['司'], {e['id'] for e in data['司']['edges']})[1]
    mirror.append({'pair': '后 ↔ 司', 'sameTopology': bool(nx.is_isomorphic(gA, gB, node_match=lambda x, y: x['kind'] == y['kind'])),
                   'shapeDist': round(chamfer(a, b), 3), 'shapeDistMirrored': round(chamfer(flip(a), b), 3)})
    ren = {(i['char'], i['id']): i for i in instances}
    p1, p2, pr = ren[('北', '人1')]['P'], ren[('北', '人2')]['P'], ren[('人', '人')]['P']
    mirror.append({'pair': '北：人1 ↔ 人2', 'sameTopology': bool(nx.is_isomorphic(ren[('北', '人1')]['H'], ren[('北', '人2')]['H'])),
                   'shapeDist': round(chamfer(p1, p2), 3), 'shapeDistMirrored': round(chamfer(flip(p1), p2), 3)})
    for k in ('人1', '人2'):
        p = ren[('北', k)]['P']
        mirror.append({'pair': f'人 ↔ 北·{k}', 'sameTopology': bool(nx.is_isomorphic(ren[('人', '人')]['H'], ren[('北', k)]['H'])),
                       'shapeDist': round(chamfer(pr, p), 3), 'shapeDistMirrored': round(chamfer(flip(pr), p), 3)})

    # ---- 假设一：说文的位置描述能否从图上推出来 ----
    checks = []
    expect = {'本': ('木', '一', '下'), '末': ('木', '一', '上'), '朱': ('木', '一', '中'),
              '東': ('木', '日', '中'), '果': ('木', '果形', '上')}
    def trunk_of(rec, host):
        comp = next(c for c in rec['components'] if c['id'] == host)
        eid = {e['id']: e for e in rec['edges']}
        nid = {n['id']: n for n in rec['nodes']}
        own = [s for s in rec['strokes'] if set(s['edges']) <= set(comp['edges'])]
        def vertical(s):
            a, b = nid[s['nodes'][0]], nid[s['nodes'][-1]]
            return abs(b['y'] - a['y']) >= abs(b['x'] - a['x'])
        cand = [s for s in own if vertical(s)] or own
        # 主干：竖向笔中最长的一条
        return max(cand, key=lambda s: sum(arclen(eid[e]['points']) for e in s['edges']))['id']
    for ch, (host, guest, want) in expect.items():
        rels = data[ch]['relations']
        r = next(r for r in rels if {r['a'], r['b']} == {host, guest})
        tr = trunk_of(data[ch], host)
        got = sorted({p['where'] for c in r['contacts'] for p in c.get('position', []) if p['host'] == host and p['stroke'] == tr})
        other = sorted({f"{p['stroke']}:{p['where']}" for c in r['contacts'] for p in c.get('position', []) if p['stroke'] != tr})
        checks.append({'char': ch, 'shuowen': data[ch]['shuowen'], 'expected': want, 'derived': got, 'trunk': tr,
                       'otherPositions': other, 'summary': r['summary'], 'ok': got == [want]})
    sh = next(r for r in data['束']['relations'])
    checks.append({'char': '束', 'shuowen': data['束']['shuowen'], 'expected': '木贯穿囗', 'derived': sh['summary'],
                   'summary': sh['summary'], 'ok': any('贯穿' in s for s in sh['summary'])})

    res = {'positionChecks': checks, 'identity': identity, 'mirror': mirror,
           'params': {'collinearDeg': COLLINEAR_DEG, 'tangentStrokeWidths': TANGENT_SW}}
    with open(os.path.join(out, 'results.json'), 'w', encoding='utf8') as fh:
        json.dump(res, fh, ensure_ascii=False, indent=1)

    for c in checks:
        print('位置', c['char'], c['expected'], '→', c['derived'], c.get('trunk'), c.get('otherPositions'), 'OK' if c['ok'] else 'X', c['summary'])
    for grp in identity:
        print('构件', grp['label'], '参照', grp['reference'])
        for r in grp['rows']:
            print('   ', r['char'], r['id'], '同拓扑' if r['sameTopology'] else '拓扑不同', r['topology'], r['typedNodes'],
                  'aspect', r['aspect'], 'h', r['heightShare'], 'd', r['shapeDist'], 'dm', r['shapeDistMirrored'])
    for m in mirror:
        print('镜像', m)


if __name__ == '__main__':
    main()
