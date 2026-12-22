"""把原图库里的字形转成骨架图，存成一个 gzip JSONL。

用法：python 工具/算法/骨架图.py 0-字库/原始字形.zip 2-字形/骨架图.jsonl.gz --补缺

原图从 zip 里读（成员名是字形代号），字和部从 0-字库/目录.csv 取。

加 --补缺 时只算输出文件里还没有的字形。已有字形的边编号被拆字和写法引用，重算可能改变编号，所以默认应补缺而不是全部重算。

骨架提取沿用同目录的 skeleton_graph.py（参数不变）。每行一个字形：
  glyphId, char, bu, w, h, sw（线宽）, nodes [[x,y]…], edges [[a,b,[[x,y]…]]…]
边的折线用 Ramer–Douglas–Peucker 简化（容差 0.35 像素）以减小体积。
"""
import csv, gzip, importlib.util, io, json, math, os, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('sg', os.path.join(HERE, 'skeleton_graph.py'))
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
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    src, out = args[0], args[1]
    fill = '--补缺' in sys.argv          # 只算输出文件里还没有的字形，已有的行原样保留（边编号不变）
    catalog = os.path.join(HERE, '..', '..', '0-字库', '目录.csv')
    with open(catalog, encoding='utf-8') as fh:
        rows = {r['glyph']: r for r in csv.DictReader(fh)}
    zf = zipfile.ZipFile(src)
    files = sorted(f for f in zf.namelist() if f.endswith('.png') and f[:-4] in rows)
    kept = []
    if fill and os.path.exists(out):
        with gzip.open(out, 'rt', encoding='utf8') as fh:
            kept = [line for line in fh if line.strip()]
    have = {json.loads(line)['glyphId'] for line in kept}
    todo = [f for f in files if f[:-4] not in have]
    tmp = out + '.tmp'
    with gzip.open(tmp, 'wt', encoding='utf8') as fh:
        for line in kept:
            fh.write(line if line.endswith('\n') else line + '\n')
        for i, f in enumerate(todo):
            gid = f[:-4]
            mask = sg.load_mask(io.BytesIO(zf.read(f)))
            nodes, edges, sw = sg.build_graph(mask)
            nodes, edges = sg.simplify(nodes, edges, sw)
            rec = {
                'glyphId': gid, 'char': rows[gid]['char'], 'bu': rows[gid]['bu'],
                'w': int(mask.shape[1]), 'h': int(mask.shape[0]), 'sw': round(sw, 2),
                'nodes': [[round(x, 1), round(y, 1)] for x, y in nodes],
                'edges': [[e['a'], e['b'], [[round(x, 1), round(y, 1)] for x, y in rdp(e['points'])]] for e in edges],
            }
            fh.write(json.dumps(rec, ensure_ascii=False, separators=(',', ':')) + '\n')
            if i % 2000 == 0:
                print(i, f, flush=True)
    os.replace(tmp, out)
    print('保留', len(kept), '新算', len(todo))


if __name__ == '__main__':
    main()
