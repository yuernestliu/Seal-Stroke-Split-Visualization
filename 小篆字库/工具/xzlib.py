"""小篆字库的公用代码：路径、读写、放置公式、写法提取、渲染、拟合度、格式检查。

所有工具（标注台、校验、渲染、生成分析、初始化）都从这里取同一套定义，
改约定时只改这一个文件。只用 Python 标准库。

坐标约定（与 3-笔画 的标准笔画相同）：
  字的画布宽 W、高 H 取原图像素。归一化坐标 X、Y 在 [0,1]，左下为原点，Y 向上。
  写法画在单位框里，u、v 在 [0,1]，左下为原点，v 向上。单位框就是写法墨迹的外框。
  放置：P = A + R(rotationDeg) · (u·scaleX·W, v·scaleY·H)，A = (anchorX·W, anchorY·H)。
  scaleX 为负表示左右翻转，scaleY 为负表示上下翻转，两者都负等于转 180°（《说文》的「反」「到」）。
"""
import csv
import gzip
import json
import math
import os
import re
import threading
import zipfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
D_LIB = ROOT / '0-字库-[冻结]'
F_IMG = D_LIB / '原始字形.zip'      # 原图打包在一个 zip 里，成员名是「代号.png」
F_CATALOG = D_LIB / '目录.csv'
D_SW = ROOT / '1-说文'
F_SW = D_SW / '解析.json'
F_SW_FIX = D_SW / '勘误.csv'
F_SKEL = ROOT / '2-字形' / '骨架图.jsonl.gz'
D_COMP = ROOT / '4-部件'
D_CHAI = ROOT / '5-拆字'
D_ANA = ROOT / '6-分析-[自动]'

STATUS = ['auto', 'draft', 'done', 'reviewed']
STATUS_ZH = {'auto': '自动', 'draft': '草稿', 'done': '待复核', 'reviewed': '已复核'}
ORIGINS = ['matched', 'variant', 'remainder', 'manual']
KINDS = ['basic', 'compound', 'unknown']
ROLES = ['义', '声', '形', '省', '记号']
PLACE_KEYS = ['anchorX', 'anchorY', 'scaleX', 'scaleY']


def today():
    return date.today().isoformat()


# ---------------------------------------------------------------- 读写

def dumps(obj, width=100, level=0):
    """紧凑而便于比对的 JSON：放得下一行就一行，放不下就逐项换行；数字列表按行填满。"""
    flat = json.dumps(obj, ensure_ascii=False, separators=(', ', ': '))
    if not isinstance(obj, (list, dict)) or not obj or len(flat) + 2 * level <= width:
        return flat
    pad, end = '  ' * (level + 1), '  ' * level
    if isinstance(obj, dict):
        items = [pad + json.dumps(k, ensure_ascii=False) + ': ' + dumps(v, width, level + 1) for k, v in obj.items()]
        return '{\n' + ',\n'.join(items) + '\n' + end + '}'
    parts = [json.dumps(x, ensure_ascii=False, separators=(', ', ': ')) for x in obj]
    if all(not isinstance(x, dict) for x in obj) and max(map(len, parts)) <= width // 2:
        lines, cur = [], ''
        for p in parts:
            if cur and len(cur) + len(p) + 2 + 2 * (level + 1) > width:
                lines.append(cur + ',')
                cur = p
            else:
                cur = cur + ', ' + p if cur else p
        lines.append(cur)
        return '[\n' + '\n'.join(pad + l for l in lines) + '\n' + end + ']'
    return '[\n' + ',\n'.join(pad + dumps(x, width, level + 1) for x in obj) + '\n' + end + ']'


def load_json(path):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def save_json(path, obj):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    with open(tmp, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(dumps(obj) + '\n')
    os.replace(tmp, path)


# ---------------------------------------------------------------- 代号
# 文件名一律用代号，不用字本身：生僻字在很多字体里显示不出来，也不好输入、不好搜。

ORIGINAL_NAME = re.compile(r'^(\d{5})_(.+)_Z_(小篆|說文‧.+部)$')


def glyph_code(original):
    """原图文件名 → 字形代号。說文来源 S+编号，小篆来源 X+编号：13118_松_Z_說文‧木部 → S13118。"""
    m = ORIGINAL_NAME.match(original)
    if not m:
        raise ValueError(f'不是原图文件名格式：{original}')
    return ('X' if m.group(3) == '小篆' else 'S') + m.group(1)


def comp_code(name):
    """部件名 → 部件代号：Unicode 码位，木 → U+6728；名字不止一个字时用 _ 连接。"""
    return '_'.join(f'U+{ord(ch):04X}' for ch in name)


def comp_name(code):
    """部件代号 → 部件名，comp_code 的逆运算。"""
    return ''.join(chr(int(x[2:], 16)) for x in code.split('_'))


def comp_path(name):
    return D_COMP / (comp_code(name) + '.json')


def chai_path(glyph):
    return D_CHAI / (glyph + '.json')


# ---------------------------------------------------------------- 各模块的数据

# ---------------------------------------------------------------- 打包的文件

_zips, _zip_lock = {}, threading.Lock()


def read_zip(zpath, member):
    """从 zip 里读一个成员的字节。打开过的 zip 留着复用；多线程（标注台）安全。"""
    with _zip_lock:
        z = _zips.get(zpath)
        if z is None:
            z = _zips[zpath] = zipfile.ZipFile(zpath)
        return z.read(member)


def zip_names(zpath):
    with _zip_lock:
        z = _zips.get(zpath)
        if z is None:
            z = _zips[zpath] = zipfile.ZipFile(zpath)
        return z.namelist()


def read_image(glyph):
    """一张原图（PNG 字节）。"""
    return read_zip(F_IMG, glyph + '.png')


def read_ref(rel):
    """按仓库里的相对路径读文件；路径可以穿过 zip，如 2-字形/处理批次/current-167.zip/S06592/outline.svg。"""
    rel = str(rel).replace('\\', '/')
    if rel.startswith('0-字库/'):
        rel = D_LIB.name + rel[len('0-字库'):]
    if '.zip/' in rel:
        z, member = rel.split('.zip/', 1)
        return read_zip(ROOT / (z + '.zip'), member)
    return (ROOT / rel).read_bytes()


def load_catalog():
    """0-字库-[冻结]/目录.csv → {字形代号: 行}。"""
    with open(F_CATALOG, encoding='utf-8') as fh:
        return {r['glyph']: r for r in csv.DictReader(fh)}


def load_skeletons(ids=None):
    """2-字形/骨架图.jsonl.gz → {字形ID: 骨架图}。ids 给定时只解析这些。"""
    out = {}
    with gzip.open(F_SKEL, 'rt', encoding='utf-8') as fh:
        for line in fh:
            if ids is not None:
                gid = line.split('"', 4)[3]
                if gid not in ids:
                    continue
            rec = json.loads(line)
            out[rec['glyphId']] = rec
    return out


def load_shuowen():
    """1-说文/解析.json，再叠上 勘误.csv 的改动 → {字: [条目…]}。

    勘误.csv 每行改一个条目的一个字段：字、部（空则改该字所有条目）、字段、新值、依据、记录人、日期。
    列表字段（semantic、phonetic、sheng、fan、dao）的新值用空格分隔；count 写成「土:2 火:2」；其余字段按原样。
    """
    entries = load_json(F_SW)
    fixes = {}
    if F_SW_FIX.exists():
        with open(F_SW_FIX, encoding='utf-8') as fh:
            for r in csv.DictReader(fh):
                if r.get('字') and r.get('字段'):
                    fixes.setdefault((r['字'], r.get('部') or ''), []).append(r)
    by = {}
    for e in entries:
        for key in ((e['char'], ''), (e['char'], e['bu'])):
            for r in fixes.get(key, []):
                f, val = r['字段'], r['新值']
                if f == 'count':
                    e[f] = {k: int(n) for k, n in (x.split(':') for x in val.split())}
                elif isinstance(e.get(f), list):
                    e[f] = val.split()
                else:
                    e[f] = val
                e.setdefault('fixed', []).append(f)
        by.setdefault(e['char'], []).append(e)
    return by


def load_components():
    """4-部件/*.json → {部件名: 文件内容}。文件名是部件代号（U+6728.json），部件名取自文件内容。"""
    out = {}
    for p in sorted(D_COMP.glob('U+*.json')):
        c = load_json(p)
        out[c.get('component') or comp_name(p.stem)] = c
    return out


def form_index(components):
    """{写法ID: (部件名, 写法)}。"""
    idx = {}
    for name, c in components.items():
        for f in c.get('forms', []):
            idx[f['id']] = (name, f)
    return idx


def load_chaizi():
    """5-拆字/*.json → {字形代号: 文件内容}。"""
    out = {}
    for p in sorted(D_CHAI.glob('*.json')):
        out[p.stem] = load_json(p)
    return out


# ---------------------------------------------------------------- 几何

def ink_box(points, sw):
    """中心线点（像素，Y 向下）→ 墨迹外框 (x0, y0, x1, y1)，各向外扩半个线宽。"""
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    h = sw / 2
    return min(xs) - h, min(ys) - h, max(xs) + h, max(ys) + h


def rdp(pts, eps):
    if len(pts) < 3:
        return list(pts)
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


def smooth_commands(pts, eps=0.7):
    """折线 → 平滑路径：先简化，再以中点为端点、原折点为控制点连成二次曲线。两端保持不动。"""
    p = rdp(pts, eps)
    if len(p) <= 2:
        return [['M'] + list(p[0]), ['L'] + list(p[-1])]
    cmds = [['M'] + list(p[0])]
    for i in range(1, len(p) - 1):
        mid = ((p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2)
        end = p[i + 1] if i == len(p) - 2 else mid
        cmds.append(['Q', p[i][0], p[i][1], end[0], end[1]])
    return cmds


def extract_form(skel, edges, eps=0.7):
    """从一张骨架图的若干条边提取写法：单位框内的平滑中心线、宽高比、来源。"""
    if not edges:
        raise ValueError('没有选边')
    n = len(skel['edges'])
    bad = [e for e in edges if not (0 <= e < n)]
    if bad:
        raise ValueError(f'边编号超出范围：{bad}')
    polys = [skel['edges'][e][2] for e in sorted(set(edges))]
    x0, y0, x1, y1 = ink_box([pt for poly in polys for pt in poly], skel['sw'])
    w, h = x1 - x0, y1 - y0
    cmds = []
    for poly in polys:
        for c in smooth_commands(poly, eps):
            out = [c[0]]
            for i in range(1, len(c), 2):
                out += [round((c[i] - x0) / w, 3), round((y1 - c[i + 1]) / h, 3)]
            cmds.append(out)
    return {'aspect': round(w / h, 3), 'commands': cmds,
            'source': {'glyph': skel['glyphId'], 'edges': sorted(set(edges))}}


def box_placement(skel, edges):
    """若干条边在字里的墨迹外框 → 放置参数（单位框原样对上这个外框，不翻转）。"""
    pts = [pt for e in edges for pt in skel['edges'][e][2]]
    x0, y0, x1, y1 = ink_box(pts, skel['sw'])
    W, H = skel['w'], skel['h']
    return {'anchorX': round(x0 / W, 4), 'anchorY': round((H - y1) / H, 4),
            'scaleX': round((x1 - x0) / W, 4), 'scaleY': round((y1 - y0) / H, 4)}


def place_point(u, v, part, W, H):
    """写法单位框里的点 (u, v) → 字画布上的像素点（Y 向下，可直接画 SVG）。"""
    ax, ay = part['anchorX'] * W, part['anchorY'] * H
    dx, dy = u * part['scaleX'] * W, v * part['scaleY'] * H
    t = math.radians(part.get('rotationDeg', 0) or 0)
    if t:
        dx, dy = dx * math.cos(t) - dy * math.sin(t), dx * math.sin(t) + dy * math.cos(t)
    return ax + dx, H - (ay + dy)


def placed_commands(form, part, W, H):
    out = []
    for c in form['commands']:
        o = [c[0]]
        for i in range(1, len(c), 2):
            x, y = place_point(c[i], c[i + 1], part, W, H)
            o += [round(x, 2), round(y, 2)]
        out.append(o)
    return out


def path_d(cmds):
    return ' '.join(c[0] + ' ' + ' '.join(f'{v:g}' for v in c[1:]) for c in cmds)


def flatten(cmds, step=1.0):
    """路径 → 采样点（像素），用于计算拟合度。"""
    pts, cur = [], None
    for c in cmds:
        if c[0] == 'M':
            cur = (c[1], c[2])
            pts.append(cur)
            continue
        if c[0] == 'L':
            ctrl = [cur, (c[1], c[2])]
        elif c[0] == 'Q':
            ctrl = [cur, (c[1], c[2]), (c[3], c[4])]
        elif c[0] == 'C':
            ctrl = [cur, (c[1], c[2]), (c[3], c[4]), (c[5], c[6])]
        else:
            continue
        L = sum(math.dist(ctrl[i], ctrl[i + 1]) for i in range(len(ctrl) - 1))
        k = max(1, int(L / step))
        for j in range(1, k + 1):
            t = j / k
            q = ctrl
            while len(q) > 1:
                q = [((1 - t) * a[0] + t * b[0], (1 - t) * a[1] + t * b[1]) for a, b in zip(q, q[1:])]
            pts.append(q[0])
        cur = ctrl[-1]
    return pts


def _nearest_mean(A, B, cell=4.0):
    grid = {}
    for p in B:
        grid.setdefault((int(p[0] // cell), int(p[1] // cell)), []).append(p)
    tot = 0.0
    for p in A:
        gx, gy = int(p[0] // cell), int(p[1] // cell)
        best = None
        r = 1
        while best is None or r <= 2:
            for i in range(gx - r, gx + r + 1):
                for j in range(gy - r, gy + r + 1):
                    for q in grid.get((i, j), ()):
                        d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2
                        if best is None or d < best:
                            best = d
            if best is None:
                r += 1
                if r > 64:
                    return float('inf')
            else:
                break
        tot += math.sqrt(best)
    return tot / len(A)


def compose(chai, forms):
    """拆字记录 → 每个部件放好后的路径（像素）。没有写法或没有放置的部件跳过。"""
    W, H = chai['canvas']
    out = []
    for part in chai['parts']:
        f = forms.get(part.get('form'))
        if f and all(k in part for k in PLACE_KEYS):
            out.append((part, placed_commands(f[1], part, W, H)))
    return out


def fit_score(chai, forms, skel):
    """合成字形与原字骨架比一比，返回 {'dev': 偏差, 'cover': 覆盖}；没有骨架或没有合成时为 None。

    偏差：合成的笔画离原字骨架平均多远，以线宽为单位。写法和位置都对时约 0.1–0.3。
    覆盖：原字骨架有多大比例落在合成笔画一个线宽以内。还有部件没有写法、或漏了部件时会偏低。
    """
    if skel is None:
        return None
    placed = compose(chai, forms)
    if not placed:
        return None
    A = [p for _, cmds in placed for p in flatten(cmds)]
    B = []
    for e in skel['edges']:
        B += flatten([['M'] + e[2][0]] + [['L'] + q for q in e[2][1:]])
    if not A or not B:
        return None
    sw = skel['sw']
    dev = _nearest_mean(A, B) / sw
    cover = _covered(B, A, sw)
    return {'dev': round(dev, 3), 'cover': round(cover, 3)}


def _covered(B, A, r, cell=4.0):
    grid = {}
    for p in A:
        grid.setdefault((int(p[0] // cell), int(p[1] // cell)), []).append(p)
    k = int(r // cell) + 1
    hit = 0
    for p in B:
        gx, gy = int(p[0] // cell), int(p[1] // cell)
        if any((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 <= r * r
               for i in range(gx - k, gx + k + 1) for j in range(gy - k, gy + k + 1) for q in grid.get((i, j), ())):
            hit += 1
    return hit / len(B)


PALETTE = ['#c0392b', '#2471a3', '#d68910', '#229954', '#7d3c98', '#17a589', '#a04000', '#2e4053']


def render_svg(chai, forms, sw=None, colored=True, size=None, image_href=None, image_opacity=0.35):
    """把一个字的标准写法画成 SVG。image_href 给定时把原图垫在下面作对照。"""
    W, H = chai['canvas']
    sw = sw or max(W, H) / 16
    attrs = f'viewBox="0 0 {W} {H}"' + (f' width="{size * W / max(W, H):.0f}" height="{size * H / max(W, H):.0f}"' if size else '')
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" {attrs}>']
    if image_href:
        out.append(f'<image href="{image_href}" x="0" y="0" width="{W}" height="{H}" opacity="{image_opacity}" style="image-rendering:pixelated"/>')
    for i, (part, cmds) in enumerate(compose(chai, forms)):
        color = PALETTE[i % len(PALETTE)] if colored else '#1b1b1b'
        out.append(f'<path d="{path_d(cmds)}" fill="none" stroke="{color}" stroke-width="{sw:.2f}" '
                   f'stroke-linecap="round" stroke-linejoin="round"><title>{part.get("form")}</title></path>')
    out.append('</svg>')
    return '\n'.join(out)


# ---------------------------------------------------------------- 格式检查

def _num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def check_component(name, c, catalog=None, skeletons=None):
    """检查一个部件文件。返回 (错误, 提醒) 两个列表。"""
    E, Wn = [], []
    if c.get('component') != name:
        E.append(f'component 字段「{c.get("component")}」与部件名「{name}」不一致')
    if c.get('kind') not in KINDS:
        E.append(f'kind 应为 {KINDS} 之一')
    forms = c.get('forms')
    if not isinstance(forms, list) or not forms:
        E.append('至少要有一种写法（forms）')
        return E, Wn
    ids = [f.get('id') for f in forms]
    if len(set(ids)) != len(ids):
        E.append(f'写法编号重复：{ids}')
    std = [f.get('id') for f in forms if f.get('standard')]
    if len(std) != 1:
        E.append(f'标准写法应恰有一种，现在是 {std or "零种"}')
    for f in forms:
        fid = f.get('id', '?')
        if not isinstance(fid, str) or not fid.startswith(name + '-') or not fid[len(name) + 1:].isdigit():
            E.append(f'写法编号「{fid}」应为「{name}-数字」')
        if f.get('status') not in STATUS:
            E.append(f'{fid}：status 应为 {STATUS} 之一')
        if f.get('status') == 'reviewed' and not f.get('reviewer'):
            E.append(f'{fid}：已复核要写复核人（reviewer）')
        if not _num(f.get('aspect')) or f['aspect'] <= 0:
            E.append(f'{fid}：aspect（宽高比）应为正数')
        cmds = f.get('commands')
        if not isinstance(cmds, list) or not cmds or cmds[0][:1] != ['M']:
            E.append(f'{fid}：commands 应以 M 开头')
            continue
        for c in cmds:
            need = {'M': 2, 'L': 2, 'Q': 4, 'C': 6}.get(c[0] if c else None)
            if need is None or len(c) != need + 1 or not all(_num(v) for v in c[1:]):
                E.append(f'{fid}：路径指令格式不对 {c}')
                break
            if any(v < -0.05 or v > 1.05 for v in c[1:]):
                Wn.append(f'{fid}：路径点超出单位框 {c}')
                break
        src = f.get('source') or {}
        if catalog is not None and src.get('glyph') and src['glyph'] not in catalog:
            E.append(f'{fid}：来源字形 {src["glyph"]} 不在 0-字库-[冻结]/目录.csv')
        if skeletons is not None and src.get('glyph') in skeletons:
            n = len(skeletons[src['glyph']]['edges'])
            if any(not (0 <= e < n) for e in src.get('edges', [])):
                E.append(f'{fid}：来源边编号超出骨架图范围')
    return E, Wn


def check_chaizi(stem, r, catalog, forms):
    """检查一个拆字文件。forms 是 form_index 的结果。返回 (错误, 提醒)。"""
    E, Wn = [], []
    g = r.get('glyph')
    if g != stem:
        E.append(f'glyph 字段「{g}」与文件名不一致')
    row = catalog.get(g)
    if row is None:
        E.append(f'字形 {g} 不在 0-字库-[冻结]/目录.csv')
    elif r.get('char') != row['char']:
        E.append(f'char「{r.get("char")}」与目录里的「{row["char"]}」不一致')
    cv = r.get('canvas')
    if not (isinstance(cv, list) and len(cv) == 2 and all(_num(v) and v > 0 for v in cv)):
        E.append('canvas 应为 [宽, 高]')
    elif row is not None and [int(row['width']), int(row['height'])] != cv:
        E.append(f'canvas {cv} 与原图尺寸 {[row["width"], row["height"]]} 不一致')
    st = r.get('status')
    if st not in STATUS:
        E.append(f'status 应为 {STATUS} 之一')
    if st in ('done', 'reviewed') and not r.get('owner'):
        E.append('标为待复核或已复核时要写负责人（owner）')
    if st == 'reviewed' and not r.get('reviewer'):
        E.append('已复核要写复核人（reviewer）')
    if st == 'reviewed' and r.get('reviewer') == r.get('owner'):
        Wn.append('复核人与负责人是同一人')
    parts = r.get('parts')
    if not isinstance(parts, list):
        E.append('parts 应为列表')
        return E, Wn
    if not parts:
        Wn.append('还没有部件')
    for i, p in enumerate(parts):
        tag = f'第{i + 1}个部件（{p.get("component", "?")}）'
        if not p.get('component'):
            E.append(f'{tag}：缺 component')
        fid = p.get('form')
        if fid is not None:
            if fid not in forms:
                E.append(f'{tag}：写法 {fid} 不在 4-部件')
            elif forms[fid][0] != p.get('component'):
                E.append(f'{tag}：写法 {fid} 属于部件「{forms[fid][0]}」，不是「{p.get("component")}」')
        elif st == 'reviewed':
            E.append(f'{tag}：已复核的字，每个部件都要有写法')
        elif st == 'done':
            Wn.append(f'{tag}：还没有写法')
        has = [k for k in PLACE_KEYS if k in p]
        if has and len(has) != 4:
            E.append(f'{tag}：放置参数要四个都有（{PLACE_KEYS}）')
        elif has:
            if not all(_num(p[k]) for k in PLACE_KEYS):
                E.append(f'{tag}：放置参数应为数字')
            else:
                if abs(p['scaleX']) < 1e-3 or abs(p['scaleY']) < 1e-3:
                    E.append(f'{tag}：scaleX、scaleY 不能为 0')
                xs = [p['anchorX'], p['anchorX'] + p['scaleX']]
                ys = [p['anchorY'], p['anchorY'] + p['scaleY']]
                if min(xs) < -0.15 or max(xs) > 1.15 or min(ys) < -0.15 or max(ys) > 1.15:
                    Wn.append(f'{tag}：放置框超出画布较多')
        elif fid is not None and st in ('done', 'reviewed'):
            E.append(f'{tag}：有写法但没有放置参数')
        if 'rotationDeg' in p and not _num(p['rotationDeg']):
            E.append(f'{tag}：rotationDeg 应为数字')
        if p.get('origin') not in ORIGINS:
            E.append(f'{tag}：origin 应为 {ORIGINS} 之一')
        if p.get('role') not in (None, '', *ROLES):
            Wn.append(f'{tag}：role「{p.get("role")}」不在常用值 {ROLES} 里')
    return E, Wn
