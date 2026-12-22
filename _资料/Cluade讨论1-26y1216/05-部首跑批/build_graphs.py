"""把原图库里所有标为「說文‧某部」的字形转成骨架图，存成一个 gzip JSONL。

用法：python build_graphs.py <原图目录> <输出 .jsonl.gz>

骨架提取沿用 03-小样/skeleton_graph.py（参数不变）。每行一个字形：
  glyphId, char, bu, w, h, sw（线宽）, nodes [[x,y]…], edges [[a,b,[[x,y]…]]…]
边的折线用 Ramer–Douglas–Peucker 简化（容差 0.35 像素）以减小体积。
"""
import gzip, importlib.util, json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('sg', os.path.join(HERE, '..', '03-小样', 'skeleton_graph.py'))
sg = importlib.util.module_from_spec(spec); spec.loader.exec_module(sg)


def rdp(pts, eps=0.35):
    if len(pts) < 3:
        return pts
    (x0, y0), (x1, y1) = pts[0], pts[-1]
    L = math.hypot(x1 - x0, y1 - y0)
    best, idx = -1.0, 0
    for i in range(1, len(pts) - 1):
        x, y = pts[i]
        d = abs((x1 - x0) * (y0 - y) - (x0 - x) * (y1 - y0)) / L if L else math.hypot(x - x0, y - y0)
        if d > best:
            best, idx = d, i
    if best <= eps:
        return [pts[0], pts[-1]]
    return rdp(pts[:idx + 1], eps)[:-1] + rdp(pts[idx:], eps)


def main():
    src, out = sys.argv[1], sys.argv[2]
    files = sorted(f for f in os.listdir(src) if '說文‧' in f and f.count('_') >= 3)
    with gzip.open(out, 'wt', encoding='utf8') as fh:
        for i, f in enumerate(files):
            gid, ch, _, tag = f[:-4].split('_', 3)
            mask = sg.load_mask(os.path.join(src, f))
            nodes, edges, sw = sg.build_graph(mask)
            nodes, edges = sg.simplify(nodes, edges, sw)
            rec = {
                'glyphId': f[:-4], 'char': ch, 'bu': tag.split('‧')[1][:-1],
                'w': int(mask.shape[1]), 'h': int(mask.shape[0]), 'sw': round(sw, 2),
                'nodes': [[round(x, 1), round(y, 1)] for x, y in nodes],
                'edges': [[e['a'], e['b'], [[round(x, 1), round(y, 1)] for x, y in rdp(e['points'])]] for e in edges],
            }
            fh.write(json.dumps(rec, ensure_ascii=False, separators=(',', ':')) + '\n')
            if i % 2000 == 0:
                print(i, f, flush=True)
    print('done', len(files))


if __name__ == '__main__':
    main()
