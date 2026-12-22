"""小篆原图 → 骨架图（节点 + 边）。

用法：python skeleton_graph.py <原图目录> <输出目录> 字1 字2 ...

每个字输出 <字>.graph.json：
  nodes: id, x, y（原图像素坐标，左上原点，y 向下）, degree
  edges: id, a, b（端点节点）, points（骨架折线）
  strokeWidth: 估计线宽（像素）
节点类型和笔画路径在 analyze.py 里判定，这里只负责几何到图的转换。
"""
import json, math, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage
from skimage.morphology import skeletonize

N8 = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def load_mask(path):
    im = np.asarray(Image.open(path).convert('L'), dtype=np.uint8)
    return im < 128


def neighbors(sk, y, x):
    H, W = sk.shape
    for dy, dx in N8:
        yy, xx = y + dy, x + dx
        if 0 <= yy < H and 0 <= xx < W and sk[yy, xx]:
            yield yy, xx


def build_graph(mask):
    sk = skeletonize(mask)
    dist = ndimage.distance_transform_edt(mask)
    stroke_w = float(np.median(dist[sk]) * 2) if sk.any() else 1.0
    pts = list(zip(*np.nonzero(sk)))
    deg = {p: sum(1 for _ in neighbors(sk, *p)) for p in pts}
    # 端点（度 1）与分叉像素（度 ≥ 3）是候选节点；相邻的分叉像素合成一个节点
    special = {p for p in pts if deg[p] != 2}
    label = {}
    clusters = []
    for p in special:
        if p in label:
            continue
        stack, comp = [p], []
        label[p] = len(clusters)
        while stack:
            q = stack.pop(); comp.append(q)
            for r in neighbors(sk, *q):
                if r in special and r not in label and deg[r] >= 3 and deg[q] >= 3:
                    label[r] = len(clusters); stack.append(r)
        clusters.append(comp)
    # 沿骨架从每个节点出发追踪边
    edges, seen = [], set()
    for ci, comp in enumerate(clusters):
        cset = set(comp)
        for q in comp:
            for r in neighbors(sk, *q):
                if r in cset:
                    continue
                key = (q, r)
                if key in seen:
                    continue
                path, prev, cur = [q, r], q, r
                while cur not in label:
                    nxt = [s for s in neighbors(sk, *cur) if s != prev and s not in path[-3:]]
                    if not nxt:
                        break
                    prev, cur = cur, nxt[0]
                    path.append(cur)
                if cur not in label:
                    continue
                cj = label[cur]
                seen.add((q, r)); seen.add((cur, path[-2]))
                edges.append([ci, cj, path])
    # 无端点的闭环（例如独立的圈）
    covered = {p for _, _, path in edges for p in path} | set(label)
    for p in pts:
        if p in covered or deg[p] != 2:
            continue
        loop, prev, cur = [p], None, p
        while True:
            nxt = [s for s in neighbors(sk, *cur) if s != prev and s not in loop[-2:]]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
            if cur == p:
                break
            loop.append(cur)
        ci = len(clusters); clusters.append([p]); label[p] = ci
        edges.append([ci, ci, loop + [p]])
        covered |= set(loop)
    nodes = []
    for comp in clusters:
        ys, xs = zip(*comp)
        nodes.append([float(np.mean(xs)), float(np.mean(ys))])
    E = [{'a': a, 'b': b, 'points': [[float(x), float(y)] for y, x in path]} for a, b, path in edges]
    # 去掉重复边（两个方向各追踪一次）
    uniq, keys = [], set()
    for e in E:
        k = (min(e['a'], e['b']), max(e['a'], e['b']), len(e['points']), tuple(sorted([tuple(e['points'][0]), tuple(e['points'][-1])])))
        if k in keys:
            continue
        keys.add(k); uniq.append(e)
    return nodes, uniq, stroke_w


def length(pts):
    return sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))


def simplify(nodes, edges, stroke_w):
    """去掉毛刺，合并靠得很近的节点，再把度为 2 的节点吸收进边。"""
    spur = 1.2 * stroke_w
    merge = 1.0 * stroke_w
    changed = True
    while changed:
        changed = False
        deg = [0] * len(nodes)
        for e in edges:
            deg[e['a']] += 1; deg[e['b']] += 1
        # 1) 毛刺：一端是端点、另一端是分叉、长度很短
        keep = []
        for e in edges:
            a, b = e['a'], e['b']
            short = length(e['points']) < spur
            if short and a != b and ((deg[a] == 1 and deg[b] >= 3) or (deg[b] == 1 and deg[a] >= 3)):
                changed = True
                continue
            keep.append(e)
        edges = keep
        # 2) 很短的分叉—分叉边：两端合成一个节点
        for e in edges:
            a, b = e['a'], e['b']
            if a != b and length(e['points']) < merge:
                deg = [0] * len(nodes)
                for f in edges:
                    deg[f['a']] += 1; deg[f['b']] += 1
                if deg[a] >= 3 and deg[b] >= 3:
                    nodes[a] = [(nodes[a][0] + nodes[b][0]) / 2, (nodes[a][1] + nodes[b][1]) / 2]
                    for f in edges:
                        if f['a'] == b: f['a'] = a
                        if f['b'] == b: f['b'] = a
                    edges = [f for f in edges if f is not e]
                    changed = True
                    break
        if changed:
            continue
        # 3) 度为 2 的节点：把两条边接成一条
        deg = [0] * len(nodes)
        inc = [[] for _ in nodes]
        for e in edges:
            deg[e['a']] += 1; deg[e['b']] += 1
            inc[e['a']].append(e); inc[e['b']].append(e)
        for n in range(len(nodes)):
            if deg[n] == 2 and len(inc[n]) == 2 and inc[n][0] is not inc[n][1]:
                e1, e2 = inc[n]
                p1 = e1['points'] if e1['b'] == n else e1['points'][::-1]
                p2 = e2['points'] if e2['a'] == n else e2['points'][::-1]
                a = e1['a'] if e1['b'] == n else e1['b']
                b = e2['b'] if e2['a'] == n else e2['a']
                new = {'a': a, 'b': b, 'points': p1 + p2[1:]}
                edges = [f for f in edges if f is not e1 and f is not e2] + [new]
                changed = True
                break
    # 重新编号：只保留有边的节点
    used = sorted({e['a'] for e in edges} | {e['b'] for e in edges})
    remap = {o: i for i, o in enumerate(used)}
    nodes = [nodes[o] for o in used]
    for e in edges:
        e['a'], e['b'] = remap[e['a']], remap[e['b']]
        # 端点坐标贴到节点上，便于画图
        e['points'][0] = nodes[e['a']][:]
        e['points'][-1] = nodes[e['b']][:]
    return nodes, edges


def main():
    src, out = sys.argv[1], sys.argv[2]
    chars = sys.argv[3:]
    os.makedirs(out, exist_ok=True)
    files = [f for f in os.listdir(src) if f.count('_') >= 2]
    for c in chars:
        f = sorted(x for x in files if x.split('_')[1] == c)[0]
        mask = load_mask(os.path.join(src, f))
        nodes, edges, sw = build_graph(mask)
        nodes, edges = simplify(nodes, edges, sw)
        deg = [0] * len(nodes)
        for e in edges:
            deg[e['a']] += 1; deg[e['b']] += 1
        g = {
            'char': c, 'glyphId': f[:-4], 'width': int(mask.shape[1]), 'height': int(mask.shape[0]),
            'strokeWidth': round(sw, 2),
            'nodes': [{'id': f'N{i}', 'x': round(x, 2), 'y': round(y, 2), 'degree': deg[i]} for i, (x, y) in enumerate(nodes)],
            'edges': [{'id': f'E{i}', 'a': f'N{e["a"]}', 'b': f'N{e["b"]}',
                       'points': [[round(x, 2), round(y, 2)] for x, y in e['points']]} for i, e in enumerate(edges)],
        }
        with open(os.path.join(out, f'{c}.graph.json'), 'w', encoding='utf8') as fh:
            json.dump(g, fh, ensure_ascii=False, indent=1)
        print(c, f, 'nodes', len(nodes), 'edges', len(edges), 'sw', round(sw, 2), 'deg', sorted(deg))


if __name__ == '__main__':
    main()
