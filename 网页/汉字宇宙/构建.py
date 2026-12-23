"""把小篆字库 6-分析 的导出裁成汉字宇宙页面用的紧凑数据：网页/汉字宇宙/数据.js。

用法：python 网页/汉字宇宙/构建.py（在哪个文件夹运行都可以）

只经 网页/字库.py 读 小篆字库/6-分析 下的文件，不读 4-部件、5-拆字：
  宇宙.json      字与部件两类节点、「由…组成」连线
  标准写法.json  用到的写法（单位框内路径）和每个字的放置参数
  层级.json      每个字一层层拆到底的树：取其中每个节点「由什么组成、依据是拆字还是《说文》」
  部件索引.json  每个部件的类别和各写法（名称、是否标准、状态、用字数）
  字表.json      每个部件在字里是怎么来的（程序对上 / 用变体对上 / 程序推定 / 人工），以及拼得准不准（fit）
字族（同声符、同义符）由页面按各字部件的作用现算，与 字族.json 的算法相同。

星图坐标在这里一次算好（见 银河()）：整片星空是一条斜着的银河。同部的字聚成一片星云，共用声符的部排在一起；
同部之内，共用声符的字互相靠近，和别的字关联越多越靠近河心，声符只出现一次的字散在外围。
所以画面上越密、越亮的地方，字与字的关联越多。
写法路径按 ×1000 取整写成字符串，放置参数保留 4 位小数，都与 6-分析 里的原值相同。
只用 Python 标准库。
"""
import json
import math
import random
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.dont_write_bytecode = True      # 不在「网页」里留下 __pycache__
import 字库  # noqa: E402

OUT = HERE / '数据.js'

STATUS = ['auto', 'draft', 'done', 'reviewed']
KINDS = ['basic', 'compound', 'unknown']
ORIGINS = ['matched', 'variant', 'remainder', 'manual']
BY = {'拆字': 1, '说文': 2}


def enc_path(cmds):
    """[['M',0.5,0],['Q',…]] → 'M500,0Q…'，坐标 ×1000 取整。"""
    out = []
    for c in cmds:
        out.append(c[0] + ','.join(str(round(v * 1000)) for v in c[1:]))
    return ''.join(out)


def r4(x):
    return round(x, 4)        # 放置参数原本就是 4 位小数，照抄不丢精度


LENGTH = 15.5            # 河的长度：每片星云沿河占 LENGTH × √字数
TILT = math.radians(-27)  # 河的倾斜：左下到右上
BEND = 0.045             # 河的弯度：S 形摆幅占河长的几成


def 能画(parts, forms, fit):
    """这个字的标准写法能不能直接画在星空里：部件都有写法和位置，而且没有叠成一团。
    部件的框互相盖住一半以上、又与原字对不上的（多是「程序推定」的部件），星空里先用宋体字代替。"""
    if not parts or any(p[2] is None or p[0] not in forms for p in parts):
        return 0
    box = [(*sorted((p[2], p[2] + p[4])), *sorted((p[3], p[3] + p[5]))) for p in parts]
    over = 0
    for i, a in enumerate(box):
        for b in box[i + 1:]:
            w, h = min(a[1], b[1]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[2], b[2])
            if w > 0 and h > 0:
                over = max(over, w * h / (min((a[1] - a[0]) * (a[3] - a[2]), (b[1] - b[0]) * (b[3] - b[2])) or 1e-9))
    return int(over <= 0.5 or (fit or {}).get('dev', 9) <= 0.5 and (fit or {}).get('cover', 0) >= 0.85)


def 银河(comps, chars, kids, shown):
    """算每颗星的位置。返回 部件坐标、字坐标、星云中心（用字最多的部件，即十个部首）、河长。"""
    rnd = random.Random(1216)
    uses = [n.get('uses', 0) for n in comps]
    gal = [i for i in range(len(comps)) if uses[i] >= 40]
    users = {}
    for k, ch in enumerate(chars):
        for i in {p[1] for p in ch['p']}:
            users.setdefault(i, []).append(k)
    home = []                                         # 每个字属于哪片星云：用字最多的那个部件
    for ch in chars:
        idx = [p[1] for p in ch['p']]
        home.append(max(idx, key=lambda i: (uses[i], -i)) if idx else gal[0])
    others = [[i for i in dict.fromkeys(p[1] for p in ch['p']) if i != home[k] and i not in gal] for k, ch in enumerate(chars)]
    conn = [sum(len(users[i]) - 1 for i in others[k]) for k in range(len(chars))]   # 除部首外，与几个字共用部件

    # 星云沿河的次序：最大的在中间，往两头依次接上与它共用声符最多的
    size = {g: sum(1 for h in home if h == g) for g in gal}
    link = {}
    for i, ks in users.items():
        if i not in size:
            hs = [home[k] for k in ks if home[k] in size]
            for x in hs:
                for y in hs:
                    link[x, y] = link.get((x, y), 0) + (x != y)
    order = [max(gal, key=lambda g: size[g])]
    rest = [g for g in gal if g != order[0]]
    left = True
    while rest:
        end = order[0] if left else order[-1]
        g = max(rest, key=lambda g: (link.get((end, g), 0) + 1) * math.sqrt(size[g]))
        order.insert(0, g) if left else order.append(g)
        rest.remove(g)
        left = not left
    span = {g: LENGTH * math.sqrt(size[g]) for g in gal}
    x, centre = 0.0, {}
    for n, g in enumerate(order):
        x += span[g] / 2
        centre[g] = (x, (0.16 if n % 2 else -0.16) * span[g] * rnd.uniform(0.6, 1.2))
        x += span[g] / 2
    total = x

    # 字：以星云为中心的正态散布，沿河拉长；关联多的靠近河心，孤单的往外散
    def scatter(k):
        g = home[k]
        s = span.get(g, 120)
        cx, cy = centre.get(g, (total / 2, 0))
        tight = 1.35 - 0.75 * min(1, math.log1p(conn[k]) / math.log(12))
        if conn[k] == 0:
            tight *= 1 + rnd.expovariate(1.6)
        return [cx + rnd.gauss(0, 0.52) * s * (0.55 + 0.45 * tight), cy + rnd.gauss(0, 0.41) * s * tight]
    C = [scatter(k) for k in range(len(chars))]
    base = [c[:] for c in C]
    for _ in range(3):                                # 共用声符的字互相靠近，结成小星团
        mid = {i: (sum(C[k][0] for k in ks) / len(ks), sum(C[k][1] for k in ks) / len(ks))
               for i, ks in users.items() if i not in size}
        for k in range(len(chars)):
            m = [mid[i] for i in others[k] if len(users[i]) > 1]
            if m:
                mx, my = sum(q[0] for q in m) / len(m), sum(q[1] for q in m) / len(m)
                C[k] = [base[k][0] * 0.5 + mx * 0.5, base[k][1] * 0.5 + my * 0.5]

    # 部件：部首在星云中心，其余在用到它的字的重心旁；没有字直接用到的，放在上级部件旁边
    def near(q, d):
        a = rnd.random() * 6.283
        return [q[0] + d * math.cos(a), q[1] + d * math.sin(a)]
    P = [None] * len(comps)
    for i in range(len(comps)):
        if i in centre:
            P[i] = list(centre[i])
        elif i in users:
            ks = users[i]
            P[i] = near((sum(C[k][0] for k in ks) / len(ks), sum(C[k][1] for k in ks) / len(ks)), 9)
    up = {}
    for i, ks in kids.items():
        for j in ks:
            if j != i:
                up.setdefault(j, []).append(i)
    for _ in range(12):
        for i in range(len(comps)):
            if P[i] is None:
                q = [P[j] for j in up.get(i, []) if P[j]]
                if q:
                    P[i] = near((sum(a[0] for a in q) / len(q), sum(a[1] for a in q) / len(q)), 18 + rnd.random() * 30)
    for i in range(len(comps)):
        if P[i] is None:
            P[i] = [rnd.uniform(0, total), rnd.gauss(0, 160)]

    # 推开重叠：部首不动，其余保持最小间距。间距有大有小，密处才像星群，不像网点
    pts = [(P[i], 13 if i in centre else 4 + 6 * rnd.random() ** 2, i in centre) for i in sorted(shown)] + [(c, 3.6 + 6.4 * rnd.random() ** 2, False) for c in C]
    cell = 26.0
    for _ in range(24):
        grid = {}
        for n, (q, _, _) in enumerate(pts):
            grid.setdefault((int(q[0] // cell), int(q[1] // cell)), []).append(n)
        moved = 0
        for n, (q, r, fixed) in enumerate(pts):
            if fixed:
                continue
            gx, gy = int(q[0] // cell), int(q[1] // cell)
            fx = fy = 0.0
            for a in (gx - 1, gx, gx + 1):
                for b in (gy - 1, gy, gy + 1):
                    for m in grid.get((a, b), ()):
                        if m == n:
                            continue
                        o, ro, _ = pts[m]
                        dx, dy = q[0] - o[0], q[1] - o[1]
                        d, need = math.hypot(dx, dy), (r + ro) / 2
                        if d < need:
                            if d < 1e-6:
                                dx, dy, d = rnd.random() - .5, rnd.random() - .5, 0.5
                            fx += dx / d * (need - d) / 2
                            fy += dy / d * (need - d) / 2
            if fx or fy:
                q[0] += max(-5, min(5, fx))
                q[1] += max(-5, min(5, fy))
                moved += 1
        if not moved:
            break

    # 弯一点、斜过来，中心移到原点
    c, s = math.cos(TILT), math.sin(TILT)
    for q in P + C:
        x = q[0] - total / 2
        y = q[1] + BEND * total * math.sin(x / total * math.pi * 1.7)
        q[0], q[1] = x * c - y * s, x * s + y * c
    return P, C, gal, total


def main():
    uni = 字库.分析('宇宙.json')
    geo = 字库.分析('标准写法.json')
    levels = 字库.分析('层级.json')
    cidx = 字库.分析('部件索引.json')['components']
    table = 字库.分析('字表.json')

    # ---------------- 部件
    comp_nodes = [n for n in uni['nodes'] if n['type'] == '部件']
    comps = sorted(comp_nodes, key=lambda n: (-n['uses'], n['label']))
    ci = {n['label']: i for i, n in enumerate(comps)}
    shown = set(ci)                          # 宇宙.json 里的部件画成星；层级树里更深的部件只在侧栏出现

    # 每个节点由什么组成（取层级树里第一次出现、且带子节点的那一处）
    decomp = {}

    def walk(t):
        if t.get('parts') and t['c'] not in decomp:
            decomp[t['c']] = (BY.get(t.get('by'), 0), [k['c'] for k in t['parts']])
        for k in t.get('parts', []):
            walk(k)
    for lv in levels.values():
        walk(lv['tree'])
    for c in decomp:                        # 层级树里出现、但宇宙里没有节点的部件也要能显示
        for k in [c] + decomp[c][1]:
            if k not in ci:
                ci[k] = len(comps)
                comps.append({'label': k, 'kind': 'unknown', 'uses': 0})

    # ---------------- 字
    glyphs = sorted(geo['glyphs'].items(), key=lambda kv: kv[0])
    chars = []
    for g, r in glyphs:
        t = table.get(g, {})
        origin = {p['component']: p.get('origin') for p in t.get('parts', [])}
        role = {p['component']: p.get('role', '') for p in t.get('parts', [])}
        parts = []
        for p in r['parts']:
            form, comp, ax, ay, sx, sy, rot = p
            if comp not in ci:
                ci[comp] = len(comps)
                comps.append({'label': comp, 'kind': 'unknown', 'uses': 0})
            parts.append([form or '', ci[comp], r4(ax), r4(ay), r4(sx), r4(sy), r4(rot or 0),
                          role.get(comp, ''), ORIGINS.index(origin.get(comp) or 'manual')])
        # 字表里有、但没有放置参数的部件（只知道名字）
        placed = {p[1] for p in parts}
        for p in t.get('parts', []):
            if p['component'] != '其余' and p['component'] not in ci:
                ci[p['component']] = len(comps)
                comps.append({'label': p['component'], 'kind': 'unknown', 'uses': 0})
            if p['component'] != '其余' and ci[p['component']] not in placed:
                parts.append([p.get('form') or '', ci[p['component']], None, None, None, None, 0,
                              p.get('role', ''), ORIGINS.index(p.get('origin') or 'manual')])
        lv = levels.get(r['char'], {})
        chars.append({'g': g, 'c': r['char'], 'cv': r['canvas'], 's': STATUS.index(r['status']),
                      'p': parts, 'd': lv.get('depth', 0)})

    # ---------------- 星图坐标
    shown_i = {i for i, n in enumerate(comps) if n['label'] in shown}
    P, C, gal, total = 银河(comps, chars, {ci[c]: [ci[k] for k in kids if k in ci] for c, (_, kids) in decomp.items()}, shown_i)

    # ---------------- 写法
    forms = {}
    for fid, f in geo['forms'].items():
        forms[fid] = [f['aspect'], enc_path(f['commands'])]
    comp_out = []
    for i, n in enumerate(comps):
        info = cidx.get(n['label'], {})
        fl = [[f['id'], f.get('name', ''), 1 if f.get('standard') else 0, STATUS.index(f['status']), f.get('uses', 0)]
              for f in info.get('forms', [])]
        by, kids = decomp.get(n['label'], (0, []))
        on = i in shown_i
        comp_out.append([n['label'], KINDS.index(info.get('kind', n.get('kind', 'unknown'))), n.get('uses', 0),
                         round(P[i][0], 1) if on else None, round(P[i][1], 1) if on else None,
                         fl, by, [ci[k] for k in kids if k in ci]])
    char_out = []
    for k, ch in enumerate(chars):
        char_out.append([ch['c'], ch['g'], ch['s'], round(C[k][0], 1), round(C[k][1], 1), ch['cv'], ch['p'], ch['d'],
                         table.get(ch['g'], {}).get('bu', ''), int(table.get(ch['g'], {}).get('rank500') or 0),
                         能画(ch['p'], forms, table.get(ch['g'], {}).get('fit'))])

    data = {
        'built': datetime.now().strftime('%Y-%m-%d %H:%M'),
        'fields': {
            'comp': ['label', 'kind', 'uses', 'x', 'y', 'forms[id,name,standard,status,uses]', 'by', 'kids'],
            'char': ['char', 'glyph', 'status', 'x', 'y', 'canvas', 'parts', 'depth', 'bu', 'rank500', 'drawable'],
            'part': ['form', 'comp', 'anchorX', 'anchorY', 'scaleX', 'scaleY', 'rotationDeg', 'role', 'origin'],
        },
        'status': STATUS, 'kinds': KINDS, 'origins': ORIGINS, 'by': ['', '拆字', '说文'],
        'galaxies': gal,
        'river': [round(total, 1), round(TILT, 5), BEND],       # 河长、倾斜、弯度：银河.js 让星尘顺着河走
        'comps': comp_out, 'chars': char_out, 'forms': forms,
    }
    js = 'window.UNIVERSE = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n'
    OUT.write_text(js, encoding='utf-8')
    print(f'部件 {len(comp_out)}，字 {len(char_out)}（{sum(c[10] for c in char_out)} 个可直接画标准写法），写法 {len(forms)}；数据.js {len(js.encode("utf-8")) / 1024:.0f} KB')


if __name__ == '__main__':
    main()
