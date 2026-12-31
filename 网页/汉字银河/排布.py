"""排布：每个字放在银河的哪里。由 构建.py 调用，只用标准库，十几秒。

四条规矩，画面上都看得出来：
  一、沿着河走，是它说的哪一类事。从左下到右上：天地、鸟兽、草木、人、身体、衣食、屋舍、器物、记号。
      次序照《说文·叙》讲造字的那句话：仰则观象于天，俯则观法于地，视鸟兽之文与地之宜，近取诸身，远取诸物。
  二、聚成一团的，是同一个部首。部首自己在团心，手下的字越多，团越大。
  三、在团里站哪一边，看它另外那个构件住在哪一边。江在水的团里，朝着工的方向。
  四、离团心多远，看它有多简单、多常用。团心是大家都认得的，边上是笔画多的、少见的。
没有用随机数：要的那点参差，由字自己的编码算出来，所以改了几个字的拆法，别的星星不会跟着乱跳。

放大时先看见谁，也在这里算好（见 先后()）：每颗星离「比它更要紧的星」多远，记成一个距离 d。
页面放大到 k 倍，d×k 够写下一个字的时候，它就从光点变成字。所以远看只有几十个大部首，越近，字越多越细。
"""
import collections
import hashlib
import math

LONG = 5112                   # 河长（世界坐标），星尘和辉光铺这么长
SPAN, HALF = 4900, 372        # 先在一条匀的带子上摆：带子的长、中间的半宽。摆好以后由 收放() 变成河的样子
TILT = math.radians(-26)      # 左下到右上
BEND = 0.045                  # S 形摆幅占河长的几成
SX, SY = 1.28, 0.78           # 一团星顺着河拉长一点
ORDER = '天地 鸟兽 草木 人 身体 衣食 屋舍 器物 记号'.split()


def 散(c, k=0):
    """0–1 的一个数，由字的编码算出：同一个字永远是同一个数。"""
    return int.from_bytes(hashlib.blake2b(f'{k}{c}'.encode(), digest_size=4).digest(), 'big') / 4294967296


def 宽(u):
    """带子在 u（-1 到 1）处的半宽：中间厚，两头薄。"""
    return HALF * max(0.14, 1 - 0.84 * min(1, abs(u)) ** 1.5)


def 收放(x, y):
    """匀的带子 → 河：中段收紧，星星密；两头和两岸放松，星星疏。团还是团，只是大小松紧变了。"""
    s = max(-1.15, min(1.15, x / (SPAN / 2)))
    a = abs(s)
    k = 0.60 + 0.52 * min(1, a) ** 1.7                  # 这里的松紧（1 是不收不放）
    t = y / 宽(s)
    return [math.copysign(0.56 * a + 0.56 / 2.7 * a ** 2.7, s) * SPAN / 2, k * 宽(s) * (0.66 * t + 0.40 * t ** 3 / (1 + 0.10 * t * t))]


def 分类(path):
    """读 构件分类.txt：{字: 类}，和基本构件的分类（按文件里的次序）。"""
    cls, base = {}, collections.OrderedDict((k, []) for k in ORDER)
    for line in path.read_text(encoding='utf-8').splitlines():
        if not line.strip() or line.startswith('#'):
            continue
        k, v = line.split('：', 1)
        for c in v.replace(' ', ''):
            cls[c] = k.lstrip('＋')
            if not k.startswith('＋'):
                base[k].append(c)
    return cls, base


def 归类(c, parts, cls, seen=()):
    """没写在表里的字，跟着它的部件走。"""
    if c in cls:
        return cls[c]
    for x in parts.get(c, []):
        if x[0] != '*' and x[0] not in seen:
            k = 归类(x[0], parts, cls, (*seen, c))
            if k and k != '记号':
                return k
    return next((cls[x[0]] for x in parts.get(c, []) if x[0] in cls), None)


def 团(chars, home, kind, link):
    """每一团的中心。先把河按各类有多少字分成段，再让团在自己的段里互相推开。"""
    size = collections.Counter(home)
    many = collections.Counter()
    for b, n in size.items():
        many[kind[b]] += n
    # 各类占河的哪一段：按面积分，河窄的地方段就长
    steps = 2000
    area = [宽(-1 + (i + 0.5) * 2 / steps) for i in range(steps)]
    total, seg, at, got, want = sum(area), {}, 0, 0.0, 0.0
    for k in ORDER:
        a = at
        want += many[k] / len(chars) * total
        while at < steps and got < want:
            got += area[at]
            at += 1
        seg[k] = ((-1 + a * 2 / steps) * SPAN / 2, (-1 + at * 2 / steps) * SPAN / 2)
    a0 = math.sqrt(sum(2 * w for w in area) * SPAN / steps / (math.pi * len(chars)))
    R = {b: a0 * math.sqrt(n) + (2 if n < 6 else 0) for b, n in size.items()}

    def halton(i, b):
        f, r = 1.0, 0.0
        while i:
            f /= b
            r += f * (i % b)
            i //= b
        return r
    P, nth = {}, collections.Counter()
    order = sorted(size, key=lambda b: (-size[b], b))
    for b in order:
        lo, hi = seg[kind[b]]
        nth[kind[b]] += 1
        i = nth[kind[b]]
        u = (lo + hi) / 2 + (hi - lo) * 0.86 * (halton(i, 2) - 0.5)
        P[b] = [u, 宽(u / (SPAN / 2)) * 1.3 * (halton(i, 3) - 0.5)]
    big = [b for b in order if size[b] >= 9]
    for it in range(260):
        soft = 0.5 if it < 180 else 0.35
        for i, b in enumerate(big):
            p, r = P[b], R[b]
            for o in order[i + 1:]:
                q = P[o]
                need = (r + R[o]) * (0.92 if size[o] >= 9 else 0.62)      # 小团可以钻进大团的边上
                du, dv = (p[0] - q[0]) / SX, (p[1] - q[1]) / SY
                if abs(du) < need and abs(dv) < need:
                    d = math.hypot(du, dv) or 0.01
                    if d < need:
                        w = size[o] / (size[b] + size[o])
                        k = (need - d) / d * soft
                        p[0] += du * k * w * SX
                        p[1] += dv * k * w * SY
                        q[0] -= du * k * (1 - w) * SX
                        q[1] -= dv * k * (1 - w) * SY
        for b in order:
            p, (lo, hi), r = P[b], seg[kind[b]], R[b]
            m = min(r * SX * 0.62, (hi - lo) / 2)
            if p[0] < lo + m:
                p[0] += (lo + m - p[0]) * 0.3
            elif p[0] > hi - m:
                p[0] += (hi - m - p[0]) * 0.3
            top = max(6.0, 宽(p[0] / (SPAN / 2)) * (1.02 if size[b] < 9 else 0.98) - r * SY * 0.62)
            if abs(p[1]) > top:
                p[1] += (math.copysign(top, p[1]) - p[1]) * 0.4
            p[1] *= 0.994
        if it < 150:                                    # 常在一起造字的两团，靠近一点
            for (a, b), n in link:
                if kind[a] == kind[b]:
                    pa, pb = P[a], P[b]
                    f = 0.004 * min(1.0, n / math.sqrt(size[a] * size[b]) * 3)
                    du, dv = pb[0] - pa[0], pb[1] - pa[1]
                    pa[0] += du * f
                    pa[1] += dv * f
                    pb[0] -= du * f
                    pb[1] -= dv * f
    return P, R, size, seg


def 银河(chars, bu, kids, uses, rank, parts, cls):
    """返回 {xy: 每个字的坐标, d: 每个字的距离, zones: 九类写名字的地方, home: 每个字属于哪一团}"""
    at = {c: i for i, c in enumerate(chars)}
    members = collections.Counter(bu)
    home = [c if not kids[i] and bu[i] != c and members[c] == 0 else bu[i] for i, c in enumerate(chars)]      # 不是部首的基本构件，自己算一团
    kind = {b: 归类(b, parts, cls) or '记号' for b in set(home)}
    others = [[k for k in dict.fromkeys(kids[i]) if isinstance(k, int) and chars[k] != home[i]] for i in range(len(chars))]
    link = collections.Counter()
    for i, ks in enumerate(others):
        for k in ks:
            a, b = home[i], home[k]
            if a != b:
                link[(a, b) if a < b else (b, a)] += 1
    C, R, size, seg = 团(chars, home, kind, [x for x in sorted(link.items()) if x[1] >= 4])

    leaves = {}

    def count(i):
        if i not in leaves:
            leaves[i] = 1
            leaves[i] = sum(count(k) if isinstance(k, int) else 1 for k in kids[i]) or 1
        return leaves[i]
    groups = collections.defaultdict(list)
    for i, b in enumerate(home):
        groups[b].append(i)
    P = [None] * len(chars)
    for b, ids in groups.items():
        cx, cy = C[b]
        ids.sort(key=lambda i: (chars[i] != b, count(i) * 0.75 - rank[i] * 2.1 - math.log1p(uses[chars[i]]) * 0.9 + 散(chars[i]) * 2.2, i))      # 团心：部首；往外：越来越繁、越来越少见
        n, s = len(ids), R[b] / 1.62
        ring = 0
        while ring < n:
            k = 1 if ring == 0 and chars[ids[0]] == b else min(n - ring, max(5, int(ring * 0.55) + 5))
            now = []
            for i in ids[ring:ring + k]:
                c, t = chars[i], None
                for o in others[i]:                     # 另一个构件住在哪边
                    q = C[home[o]]
                    if math.hypot(q[0] - cx, q[1] - cy) > 1:
                        t = math.atan2((q[1] - cy) / SY, (q[0] - cx) / SX)
                        break
                now.append((t if t is not None else (散(c, 1) - 0.5) * 2 * math.pi, i))
            now.sort()
            # 这一圈里次序照方向排，再匀开，免得全挤在两头
            turn = sum(math.sin(t - (j + 0.5) / k * 2 * math.pi + math.pi) for j, (t, _) in enumerate(now)) / k
            for j, (t, i) in enumerate(now):
                c = chars[i]
                even = (j + 0.5) / k * 2 * math.pi - math.pi + math.asin(max(-1, min(1, turn)))
                a = even + math.atan2(math.sin(t - even), math.cos(t - even)) * 0.42 + (散(c, 2) - 0.5) * 0.5
                rho = 0.0 if chars[i] == b else s * math.sqrt(-2 * math.log(1 - 0.986 * (ring + (j * 7919 % k) + 0.5) / n)) * (0.9 + 0.2 * 散(c, 3))
                P[i] = 收放(cx + rho * math.cos(a) * SX, cy + rho * math.sin(a) * SY)
                if n > 40 and ring + j > n * 0.955 and 散(c, 6) < 0.42:      # 最冷僻的几个字，散到河外面去
                    P[i][1] = math.copysign(abs(P[i][1]) + 60 - 170 * math.log(1 - 0.94 * 散(c, 7)), P[i][1])
            ring += k
    rad = [4 + 5.4 * 散(c, 4) ** 2 + (5 if chars[i] == home[i] and size[c] > 30 else 0) for i, c in enumerate(chars)]
    cell = 20.0
    for _ in range(14):                                 # 推开重叠。间距有大有小，密处才像星群，不像网点
        grid = collections.defaultdict(list)
        for n, q in enumerate(P):
            grid[int(q[0] // cell), int(q[1] // cell)].append(n)
        for n, q in enumerate(P):
            if chars[n] == home[n] and size[chars[n]] > 30:
                continue
            gx, gy, fx, fy = int(q[0] // cell), int(q[1] // cell), 0.0, 0.0
            for a in (gx - 1, gx, gx + 1):
                for b in (gy - 1, gy, gy + 1):
                    for m in grid.get((a, b), ()):
                        dx, dy, need = q[0] - P[m][0], q[1] - P[m][1], (rad[n] + rad[m]) / 2
                        if m != n and abs(dx) < need and abs(dy) < need:
                            d = math.hypot(dx, dy) or 0.01
                            if d < need:
                                fx += dx / d * (need - d) / 2
                                fy += dy / d * (need - d) / 2
            q[0] += max(-5, min(5, fx))
            q[1] += max(-5, min(5, fy))
    seg = {k: tuple(收放(v, 0)[0] for v in s) for k, s in seg.items()}
    total = [0] * len(chars)                            # 每个字最终出现在多少个字里（隔几层都算）
    inside = {}

    def deep(i):
        if i not in inside:
            inside[i] = set()
            for k in kids[i]:
                if isinstance(k, int):
                    inside[i] |= {k} | deep(k)
        return inside[i]
    for i in range(len(chars)):
        for k in deep(i):
            total[k] += 1
    d = 先后(chars, P, [1.15 * math.log1p(size[c] if chars[i] == home[i] else 0) + 0.5 * math.log1p(total[i]) + 0.75 * rank[i] - 0.16 * count(i) + 0.3 * 散(c, 5) for i, c in enumerate(chars)])
    for i, c in enumerate(chars):                       # 孤零零的冷僻字离谁都远，但远看时不该抢在大部首前面
        n = size[c] if c == home[i] else 0
        d[i] = min(d[i], 900 if n >= 60 else 60 + 4 * n if n >= 12 else 30 + 34 * rank[i] + 9 * math.log1p(total[i]))

    turn = 弯转
    zones = []
    for k in ORDER:
        inb = [P[i] for i, b in enumerate(home) if kind[b] == k]
        u = sorted(p[0] for p in inb)[len(inb) // 2]
        near = sorted(p[1] for p in inb if abs(p[0] - u) < 160)
        zones.append([k, *(round(v, 1) for v in turn(u, near[int(len(near) * 0.985)] + 26)), len(inb)])      # 类名写在河的下边
    return {'xy': [turn(*p) for p in P], 'd': d, 'zones': zones, 'home': home, 'total': total, 'kind': kind}


def 弯转(x, y):
    """直的河 → 弯成 S 形、斜过来的河。"""
    y += BEND * LONG * math.sin(x / LONG * math.pi * 1.7)
    c, s = math.cos(TILT), math.sin(TILT)
    return [x * c - y * s, x * s + y * c]


def 先后(chars, P, weight):
    """从最要紧的字开始，一个个放进来，量它离已经在的字最近有多远。"""
    cell, grid, out = 24.0, collections.defaultdict(list), [0.0] * len(chars)
    left = min(p[0] for p in P), min(p[1] for p in P)
    for i in sorted(range(len(P)), key=lambda i: (-weight[i], i)):
        x, y = P[i]
        gx, gy = int((x - left[0]) // cell), int((y - left[1]) // cell)
        best, r = 900.0, 0
        while r * cell - cell < best and r < 40:
            for a in range(gx - r, gx + r + 1):
                for b in ((gy - r, gy + r) if abs(a - gx) < r and r else range(gy - r, gy + r + 1)):
                    for m in grid.get((a, b), ()):
                        best = min(best, math.hypot(P[m][0] - x, P[m][1] - y))
            r += 1
        out[i] = round(best, 1)
        grid[gx, gy].append(i)
    return out


def 量(chars, kids, xy, home, ranks):
    """排得到底有没有讲究，用数说话：给「星星怎么排」那一页用。"""
    at, size = {c: i for i, c in enumerate(chars)}, collections.Counter(home)
    same = tot = 0
    for i, b in enumerate(home):                        # 站在另一半那一侧的有多少
        if b == chars[i] or b not in at:
            continue
        for k in kids[i]:
            if isinstance(k, int) and chars[k] != b and home[k] != b and home[k] in at:
                o, a, p = xy[at[b]], xy[at[home[k]]], xy[i]
                tot += 1
                same += (a[0] - o[0]) * (p[0] - o[0]) + (a[1] - o[1]) * (p[1] - o[1]) > 0
                break
    inner = []
    groups = collections.defaultdict(list)
    for i, b in enumerate(home):
        groups[b].append(i)
    for b, ids in groups.items():                       # 最常用的五百个字，在自己那一团里从里往外排第几
        if len(ids) >= 40 and b in at:
            o = xy[at[b]]
            ids = sorted(ids, key=lambda i: math.hypot(xy[i][0] - o[0], xy[i][1] - o[1]))
            inner += [k / len(ids) for k, i in enumerate(ids) if ranks[i] == 2]
    cell, grid = 30.0, collections.defaultdict(list)
    for i, (x, y) in enumerate(xy):
        grid[int(x // cell), int(y // cell)].append(i)
    has = [{k for k in ks if isinstance(k, int)} | {i} for i, ks in enumerate(kids)]
    kin = 0
    for i, (x, y) in enumerate(xy):                     # 最近的八颗星里，几颗和它共用构件
        r, near = 1, []
        while r < 60:
            near = sorted((math.hypot(xy[m][0] - x, xy[m][1] - y), m) for a in range(int(x // cell) - r, int(x // cell) + r + 1) for b in range(int(y // cell) - r, int(y // cell) + r + 1) for m in grid.get((a, b), ()) if m != i)
            if len(near) >= 8 and near[7][0] <= r * cell:
                break
            r += 1
        kin += sum(1 for _, m in near[:8] if has[i] & has[m])
    n = len(chars)
    by = collections.Counter(k for s in has for k in s)
    pairs = 0                                           # 打乱了随便撒：任意两个字共用构件的机会。逐个字数它的亲戚，不用真的撒
    owners = collections.defaultdict(list)
    for i, s in enumerate(has):
        for k in s:
            owners[k].append(i)
    for i, s in enumerate(has):
        pairs += len({m for k in s if by[k] > 1 for m in owners[k]} - {i})
    top = max(size, key=lambda b: (size[b], b))
    return {'同侧': round(100 * same / tot), '靠里': max(1, round(100 * sum(inner) / len(inner))), '邻居': round(kin / n, 1), '乱撒': round(8 * pairs / n / (n - 1), 1), '大团': top, '大团数': size[top]}
