"""以原图像素为准，核对旧中心线、逐笔标签与标准笔画，生成只读参考。"""
import csv
import hashlib
import io
import json
import re
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / '3-笔画-[暂缓]/工具'))
import 生成结构 as strokes

OUT = ROOT / '2-字形/笔段核对.json'


def dense(lines):
    """每半个像素插值。分离的子路径之间不补线。"""
    points = []
    for line in lines:
        p = np.array(line, float)
        n = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
        if n[-1] == 0:
            points.append(p[0])
        else:
            t = np.linspace(0, n[-1], int(np.ceil(n[-1] * 2)) + 1)
            points.extend(np.column_stack([np.interp(t, n, col) for col in p.T]))
    return np.array(points)


def simplify(points, eps=.13):
    if len(points) < 3:
        return points
    a, b = np.array(points[0]), np.array(points[-1])
    v, u = b-a, np.array(points)-a
    distances = np.linalg.norm(u - np.clip(u @ v / max(v @ v, 1e-9), 0, 1)[:, None]*v, axis=1)
    i = distances.argmax()
    if distances[i] <= eps:
        return [points[0], points[-1]]
    return simplify(points[:i+1])[:-1] + simplify(points[i:])


def paths(svg):
    by_id = defaultdict(list)
    for path in ET.fromstring(svg).findall(strokes.SVG+'path'):
        for block in re.findall('M[^M]+', path.attrib['d']):
            cmds = [tuple([op]+list(map(float, nums))) for op, *nums in
                    strokes.parse_path(block.rstrip().rstrip('Z'))]
            pts = strokes.sample_path(cmds)
            if block.strip().endswith('Z') and pts[-1] != pts[0]:
                pts.append(pts[0])
            by_id[path.attrib['data-stroke-id']].append(np.round(simplify(pts), 2).tolist())
    return by_id


def pixels(data):
    return np.asarray(Image.open(io.BytesIO(data)).convert('L'))


def locations(mask):
    return np.column_stack(np.nonzero(mask))[:, ::-1]


def check(i, std, images, batches, catalog, templates):
    meta = json.loads(std.read(f'{i}/字形.json'))
    g = meta['sourceGlyphId']
    if not re.fullmatch('[XS][0-9]{5}', g) or meta['id'] != i or catalog[g]['char'] != meta['sealMark']:
        raise ValueError(f'{i} 编号不符')
    raw = images.read(g+'.png')
    ink = pixels(raw) < 128
    h, w = ink.shape
    split = meta['processing']['split']
    order = split['displayOrder']
    lines = paths(std.read(f'{i}/字形.svg'))
    issues = []
    if meta['mappingStatus'] != 'exact':
        issues.append('简繁映射待核')
    if set(lines) != set(order) or len(set(order)) != len(order):
        issues.append('笔号不齐')
    batch = batches.get(g)
    manual = split['basis'] == 'manual_label_order'
    rec = dict(id=i, char=meta['sealMark'], word=meta['character'], width=w, height=h,
               source='人工拆笔' if manual else '清理笔段', issues=issues)
    if batch:
        label = batch.read(g+'/stroke-label.png')
        review = json.loads(batch.read(g+'/review.json'))
        labels = pixels(label)
        rec.update(batch=Path(batch.filename).stem,
                   labelHash=hashlib.sha256(label).hexdigest() == review['source']['manual_label_sha256'],
                   imageHash=hashlib.sha256(raw).hexdigest() == review['source']['raw_sha256'])
        # S10 对应第十个标签，原标签值可能跳过 10，例如「集」。
        label_ids = dict(zip((t['stroke_id'] for t in review['validation']['per_stroke']),
                             review['parameters']['manual_label_ids']))
        if labels.shape != ink.shape:
            issues.append('标签与原图尺寸不同')
        if set(np.unique(labels)) - {0} != set(review['parameters']['manual_label_ids']):
            issues.append('标签编号不齐')
        if not manual:
            issues.append('同字另有人工拆笔版本')
    elif manual:
        issues.append('缺人工标签')
    pilot = {}
    if i <= 100:
        record = json.loads((ROOT/f'3-笔画-[暂缓]/1-单字/{i}/{i}.json').read_text(encoding='utf8'))
        pilot = {x['sourceStrokeId']: x for x in record['strokes']}
        if list(pilot) != order or (record['width'], record['height']) != (w, h):
            raise ValueError(f'{g} 笔画表与标准字库不符')
    items, clouds = [], []
    ink_xy = locations(ink)
    ink_tree = cKDTree(ink_xy)
    for sid in order:
        if not lines[sid]:
            continue
        item = dict(sid=sid, lines=lines[sid])
        items.append(item)
        pts = dense(lines[sid])
        clouds.append(pts)
        if any(len({tuple(q) for q in line}) == 1 for line in lines[sid]):
            issues.append(sid+' 零长度笔段')
        if ink_tree.query(pts)[0].max() > 2.5:
            issues.append(sid+' 偏出墨迹')
        if manual and batch:
            item['label'] = label_ids.get(sid, -1)
            mask = labels == item['label']
            if not mask.any():
                issues.append(sid+' 缺标签')
            else:
                xy = locations(mask)
                item['labelCover'] = round(float((cKDTree(pts).query(xy)[0] <= 3).mean()), 4)
                if item['labelCover'] < .90 or (cKDTree(xy).query(pts)[0] > 3).mean() > .10:
                    issues.append(sid+' 标签与中心线有偏差')
        if pilot:
            entry = pilot[sid]
            item['template'] = tid = entry.get('templateId')
            if tid:
                fit = strokes.fitted_path(record, entry, templates[tid])
                curve = [(x, h-y) for x, y in strokes.sample_path(fit)]
                item['fit'] = np.round(simplify(curve), 2).tolist()
                q = dense([curve])
                item['gap'] = round(max(cKDTree(pts).query(q)[0].max(), cKDTree(q).query(pts)[0].max()), 2)
    dist = cKDTree(np.vstack(clouds)).query(ink_xy)[0]
    rec.update(strokes=items, cover=round(float((dist <= 3).mean()), 4), far=round(float(dist.max()), 2))
    if rec['cover'] < .97 or rec['far'] > 5:
        issues.append('原图有未覆盖墨迹')
    return rec, g


def main():
    with (ROOT/'0-字库-[冻结]/目录.csv').open(encoding='utf8') as f:
        catalog = {r['glyph']: r for r in csv.DictReader(f)}
    templates = {v['id']: v for v in strokes.read_json(strokes.STROKES/'标准笔画.json')['strokes']}
    data, batches = {}, {}
    with zipfile.ZipFile(ROOT/'2-字形/标准字库.zip') as std, zipfile.ZipFile(ROOT/'0-字库-[冻结]/原始字形.zip') as images, \
            zipfile.ZipFile(ROOT/'2-字形/处理批次/current-167.zip') as first, \
            zipfile.ZipFile(ROOT/'2-字形/处理批次/334-500.zip') as last:
        for z in (first, last):
            for name in z.namelist():
                if re.fullmatch('[SX][0-9]{5}/stroke-label.png', name):
                    batches[name[:6]] = z
        for i in range(1, 501):
            row, g = check(i, std, images, batches, catalog, templates)
            data[g] = row
    if len(data) != 500 or len(batches) != 334 or batches.keys() - data.keys():
        raise ValueError('批次和目录数量不符')
    out = json.dumps(data, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
    tmp = OUT.with_suffix('.json.tmp')
    tmp.write_text(out, encoding='utf8')
    tmp.replace(OUT)
    print('字形', len(data), '待看', sum(bool(x['issues']) for x in data.values()))
    print(Counter(s.split()[-1] for r in data.values() for s in r['issues']))


if __name__ == '__main__':
    main()
