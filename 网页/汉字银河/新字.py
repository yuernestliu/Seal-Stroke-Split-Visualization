"""《说文》里没有的字（婷、鑫、她），照它的结构用小篆部件拼一个。要拼哪些字写在 新字.txt，由 构建.py 调用；只用标准库。

单独试：python 网页/汉字银河/新字.py 婷鑫她      → 印出每个字借了谁的样子

怎么拼。以「婷」（左 女 右 亭）为例：
1. 在现成的字里找「左边是 女、右边是别的」，挑一个当样板：右边那块跟「亭」繁简差不多，占的高低也合「亭」平常的习惯。
2. 「女」放多大、放在哪儿，照样板原样搬来。
3. 「亭」有它单独成字的样子，也有在别的字里当部件的样子，挑宽窄最接近样板右边那个框的一个，拉伸着放进去。粗细最后统一画，所以拉伸不会把笔画拉粗拉细。
4. 框太窄，会把「亭」压得走样，就把框放宽一点；两块挨得太近，挪开一点。
两边都找不到样板时，借一个两边繁简相近的字，两块都换掉。鑫、矗 这样三个叠在一起的，照 品、森、晶 摆。
"""
import collections
import json
import math
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
包 = '⿸⿺⿴⿵'                    # 外面包着里面的几种结构：样板的外框必须是同一个部件
最扁 = 0.42                     # 拉伸时横竖相差不超过 e^0.42≈1.5 倍，再多就走样了，宁可留点空


def 解(t):
    """一串字符 → [[是不是曲线, [[x, y], …]], …]。编码见 几何.js"""
    out = []
    for s in t:
        q = s[0] == '"'
        v = [(92 if c == '~' else ord(c)) - 35 for c in (s[1:] if q else s)]
        n = [(v[i] * 90 + v[i + 1]) / 7600 for i in range(0, len(v) - 1, 2)]
        out.append((q, [[n[i], n[i + 1]] for i in range(0, len(n) - 1, 2)]))
    return out


def 写(strokes):
    def two(v):
        v = max(0, min(8099, round(v)))
        return ''.join('~' if k + 35 == 92 else chr(k + 35) for k in divmod(v, 90))
    return [('"' if q else '') + ''.join(two(x) + two(y) for x, y in p) for q, p in strokes]


def 点(strokes):                                    # 量框、量长短用：曲线取几个点就够
    for q, p in strokes:
        if not q:
            yield p
            continue
        l = [p[0]]
        for i in range(0, len(p) - 3, 3):
            a, b, c, d = p[i:i + 4]
            for t in (0.2, 0.4, 0.6, 0.8, 1):
                u = 1 - t
                l.append([u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k] for k in (0, 1)])
        yield l


def 切(t):
    """⿱〔高省〕儿 → ['⿱', '高省', '儿']：两个字以上的部件名用〔〕括起来"""
    return [x.strip('〔〕') for x in re.findall('〔.+?〕|.', t)]


class 块:
    """一个部件的一种样子：笔画、框、墨迹总长（长边算 1）"""
    def __init__(self, strokes, own=None, 名=None):
        self.s, self.own, self.名 = strokes, own or [0] * len(strokes), 名
        P = list(点(strokes))
        X, Y = [q[0] for p in P for q in p], [q[1] for p in P for q in p]
        self.x, self.y, self.w, self.h = min(X), min(Y), max(X) - min(X), max(Y) - min(Y)
        self.big = max(self.w, self.h, 1e-6)
        self.ink = sum(math.dist(p[i], p[i + 1]) for p in P for i in range(len(p) - 1)) / self.big
        self.r = math.log(max(self.w, 0.1 * self.big) / max(self.h, 0.1 * self.big))      # 宽高比，一横一竖不算到无穷

    def 放(self, x, y, w, h):
        kx, ky = w / self.w if self.w > 0.04 * self.big else min(1, h / max(self.h, 1e-6)), h / self.h if self.h > 0.04 * self.big else min(1, w / max(self.w, 1e-6))
        cx, cy = x + w / 2, y + h / 2
        return [(q, [[cx + (a - self.x - self.w / 2) * kx, cy + (b - self.y - self.h / 2) * ky] for a, b in p]) for q, p in self.s]


class 拼字:
    def __init__(self, look, keep=None):
        self.look, self.memo, self.用 = look, {}, collections.defaultdict(list)
        self.三同 = []                               # 品、森、晶：三个一样的
        self.两块 = []                               # 由两个部件合成的字：(字, 左或上的块, 右或下的块, 怎么摆)
        for c, g in look.items():
            if keep and c not in keep:
                continue
            p = g.get('p') or []
            if not 2 <= len(p) <= 3 or 'o' not in g:
                continue
            s, by = 解(g['s']), collections.defaultdict(list)
            for k, o in zip(s, g['o']):
                by[o].append(k)
            if len(by) != len(p):
                continue
            b = [块(by[i], 名=p[i]) for i in range(len(p))]
            for k in b:
                self.用[k.名].append((c, k))
            if len(p) == 3 and len(set(p)) == 1 and max(k.y for k in b) > min(k.y + 0.6 * k.h for k in b):
                self.三同.append((c, b))
            if len(p) == 2 and g.get('far', 0) < 0.075:
                self.两块.append((c, *self.摆(*b), g.get('miss', 0), len(p)))
        self.有 = collections.defaultdict(list)       # 部件 → 含有它的两块字
        size = collections.defaultdict(list)
        for d in self.两块:
            for k in {d[1].名, d[2].名}:
                self.有[k].append(d)
            for i in (1, 2):
                size[d[i].名, d[3], i].append(self.占(d, i))
        self.惯 = {k: sorted(v)[len(v) // 2] for k, v in size.items() if len(v) >= 3}      # 部件在这个位置上，一般占几成高（上下叠的是几成宽）

    @staticmethod
    def 占(d, i):
        return d[i].w / max(d[1].w, d[2].w) if d[3] == '⿱' else d[i].h / max(d[1].h, d[2].h)

    @staticmethod
    def 摆(a, b):
        """两块怎么摆：⿰ ⿱，都不是就算包着。顺带把左边、上边、外面的排在前"""
        for op, x, w in (('⿰', 'x', 'w'), ('⿱', 'y', 'h')):
            for p, q in ((a, b), (b, a)):
                if getattr(p, x) + getattr(p, w) <= getattr(q, x) + 0.12 * min(getattr(p, w), getattr(q, w)) + 0.02:
                    return p, q, op
        return (a, b, '包') if a.w * a.h >= b.w * b.h else (b, a, '包')

    def 单独(self, c):
        if c not in self.memo:
            self.memo[c] = 块(解(self.look[c]['s']), 名=c)
        return self.memo[c]

    def 样子(self, k, 框):
        """部件 k 的各种样子里，宽窄最接近这个框的"""
        if isinstance(k, 块):
            return k, abs(k.r - 框.r)
        all_ = [(abs(self.单独(k).r - 框.r) + 0.05, self.单独(k))] if k in self.look else []
        for c, b in self.用.get(k, [])[:400]:
            all_.append((abs(b.r - 框.r) + 0.13 * self.look[c].get('miss', 0) + (0.3 * abs(math.log(b.ink / self.单独(k).ink)) if k in self.look else 0), b))
        v, b = min(all_, key=lambda q: q[0])
        return b, v

    def 合(self, op, a, b):
        """a、b：部件名，或已经拼好的块。返回拼好的块和样板"""
        na, nb = (k if isinstance(k, str) else None for k in (a, b))
        ink = lambda k: k.ink if isinstance(k, 块) else self.单独(k).ink if k in self.look else self.用[k][0][1].ink
        包着 = op in 包
        pool = [d for d in (self.有[na] if na else []) if d[1].名 == na and (包着 or d[3] == op)] + ([d for d in (self.有[nb] if nb else []) if d[2].名 == nb and d[3] == op] if not 包着 else [])
        if len(pool) < (1 if 包着 else 3) and not 包着:
            pool += [d for d in self.两块 if d[3] == op]
        if not pool:
            raise KeyError(f'找不到样板：{op}{na}{nb}')

        def 差(d):
            t = 0.0
            for i, k, n, q in ((1, a, na, d[1]), (2, b, nb, d[2])):
                usual = self.惯.get((n, d[3], i))             # 照这个部件平常占的高度来；没有先例的，笔画多就占满
                t += 1.3 * abs(self.占(d, i) - usual) if usual else 1.4 * max(0, 0.94 - self.占(d, i)) * max(0, min(1, (ink(k) - 3.2) / 2.5))
                if n != q.名:
                    x = ink(q.名) if q.名 in self.look else q.ink
                    t += 0.35 + abs(math.log(ink(k) / x)) + 0.35 * abs((k if isinstance(k, 块) else self.单独(k) if k in self.look else q).r - q.r)
            return t + 0.25 * d[4] + 0.6 * self.look[d[0]].get('far', 0)
        d = min(pool, key=差)
        put, tall, q0, q1 = [], d[3] == '⿱', d[1], d[2]
        for k, name, q, last in ((a, na, q0, False), (b, nb, q1, True)):
            if name == q.名:
                put.append(q)
                continue
            one = self.样子(k, q)[0]
            if 包着:                                      # 里面的一块：照框放，太宽、太窄时少占一点
                over = one.r - q.r
                w, h = q.w * math.exp(min(0, over + 最扁)), q.h * math.exp(-max(0, over - 最扁))
                put.append(one.放(q.x + (q.w - w) / 2, q.y + (q.h - h) / 2, w, h))
                continue
            # 并排的：高度照样板占满，宽度不够就把框放宽（整个字不宽过高），上下叠的反过来
            L, C = (q.h, q.w) if tall else (q.w, q.h)       # L：沿着排列方向有多长；C：横过来有多长
            want = C * math.exp(-one.r if tall else one.r)
            other = q0 if last else q1
            room = (1.75 if tall else 0.96) * max(q0.w if tall else q0.h, q1.w if tall else q1.h) - (other.h if tall else other.w) - 0.06
            l = max(L, min(want * math.exp(-最扁), room)) if want > L else max(want * math.exp(最扁), 0.5 * L) if want * math.exp(最扁) < L else L
            squeeze = math.log(max(want, 1e-6) / l)
            c = C * math.exp(-max(0, squeeze - 0.8))          # 压得太狠的，另一头也收一点
            at = (q.y if tall else q.x) + (0 if last else L - l)
            mid = (q.x if tall else q.y) + (C - c) / 2
            put.append(one.放(mid, at, c, l) if tall else one.放(at, mid, l, c))
        put = [块(k) if not isinstance(k, 块) else k for k in put]
        if not 包着:                                         # 两块挨得太近，挪开一点
            put[1] = self.挪(put[0], put[1], tall)
        strokes, own, n = [], [], 0
        for k, one in zip((a, b), put):
            ids = k.own if isinstance(k, 块) else [0] * len(one.s)
            strokes += one.s
            own += [n + i for i in ids]
            n += max(ids) + 1
        return 块(strokes, own), d[0]

    @staticmethod
    def 挪(a, b, tall, 隔=0.07):
        k = 1 if tall else 0
        H = max(a.h, b.h, a.w, b.w)

        def dots(z):
            out = []
            for p in 点(z.s):
                for u, v in zip(p, p[1:]):
                    n = max(1, int(math.dist(u, v) / (0.03 * H)))
                    out += [[u[0] + (v[0] - u[0]) * i / n, u[1] + (v[1] - u[1]) * i / n] for i in range(n + 1)]
            return out
        A, B = dots(a), dots(b)
        edge = max(q[k] for q in A)
        A, B = [q for q in A if q[k] > edge - 0.3 * H], [q for q in B if q[k] < edge + 0.12 * H]
        need = 0.0
        for q in B:                                         # 每个点要退多远，才跟左边（上边）的每个点都隔开
            for z in A:
                t = 隔 * H
                off = abs(q[1 - k] - z[1 - k])
                if off < t:
                    need = max(need, z[k] + math.sqrt(t * t - off * off) - q[k])
        if need <= 0:
            return b
        need = min(need, 0.22 * H)
        return 块([(c, [[x + (0 if tall else need), y + (need if tall else 0)] for x, y in p]) for c, p in b.s], b.own, b.名)

    def 三叠(self, x):
        """鑫、矗：一个在上、两个在下。框照 品、森、晶、磊 这些字的，挑每一块宽窄最像的"""
        one = self.单独(x)
        d = min(self.三同, key=lambda d: abs(self.单独(d[1][0].名).r - one.r) + 0.3 * abs(math.log(one.ink / self.单独(d[1][0].名).ink)))
        q = sorted(d[1], key=lambda k: k.y)
        q = [q[0], *sorted(q[1:], key=lambda k: k.x)]
        w, h = sum(k.w for k in q[1:]) / 2, sum(k.h for k in q[1:]) / 2
        s, own = [], []
        for i, k in enumerate(q):
            v = self.样子(x, k)[0]
            t = v.放(k.x + k.w / 2 - w / 2, k.y + k.h - h, w, h) if i else v.放(k.x, k.y, k.w, k.h)
            s += t
            own += [i] * len(t)
        return 块(s, own), d[0]

    def 拼(self, t):
        """「⿱金⿰金金」→ (块, [部件…], [样板…])"""
        parts, lent, t = [], [], 切(t)
        if len(t) == 5 and t[0] + t[2] == '⿱⿰' and t[1] == t[3] == t[4]:
            k, d = self.三叠(t[1])
            return k, [t[1]] * 3, [d]

        def read(i):
            if t[i] in '⿰⿱' + 包:
                a, j = read(i + 1)
                b, j = read(j)
                k, d = self.合(t[i], a, b)
                lent.append(d)
                return k, j
            parts.append(t[i])
            return t[i], i + 1
        k, j = read(0)
        if j != len(t):
            raise ValueError('结构写得不对：' + ''.join(t))
        return k, parts, lent

    def 字(self, t):
        k, parts, lent = self.拼(t)
        z, cx, cy = 7600 / k.big, k.x + k.w / 2, k.y + k.h / 2
        s = [(q, [[(x - cx) * z + 4050, (y - cy) * z + 4050] for x, y in p]) for q, p in k.s]
        order = sorted(range(len(s)), key=lambda i: k.own[i])      # 一个部件写完再写下一个；部件里面照原来的笔顺
        return {'w': round(k.w / k.big * 100, 1), 'h': round(k.h / k.big * 100, 1), 's': 写([s[i] for i in order]), 'o': [k.own[i] for i in order], 'p': parts, '样板': lent}


def 全部(look, at, 今=()):
    """新字.txt 里的字，一个个拼好。部件也可以是前面拼出来的新字，或者自己没有图、只在别的字里出现过的（流、梳 的右边）。返回 {字: 数据}
    《说文》里有的字不拼，除非前面写了 !：字库里它的图错了，拼一个顶替"""
    rows, out, bad, 错图 = {}, {}, [], set()
    for line in (HERE / '新字.txt').read_text(encoding='utf-8').splitlines():
        if line.strip() and not line.startswith('#'):
            c, v = line.strip().split('=', 1)
            if c[0] == '!':
                rows[c[1:]] = v
                错图.add(c[1:])
            elif c not in at and c not in 今:
                rows[c] = v
    all_ = 拼字(look, set(at) - 错图)
    todo = dict(rows)
    while todo:
        ok = [c for c, v in todo.items() if all(x in out or x not in todo and (x in at or all_.用.get(x)) for x in 切(v) if x not in '⿰⿱' + 包)]
        if not ok:
            break
        for c in ok:
            try:
                out[c] = all_.字(todo.pop(c))
                if any(c in v for v in rows.values()):
                    all_.look = {**all_.look, c: out[c]}
                    all_.memo.pop(c, None)
            except (KeyError, ValueError) as e:
                bad.append(f'{c}（{e}）')
    return out, bad + [f'{c}（缺部件）' for c in todo]


if __name__ == '__main__':
    look = json.loads((HERE / '写法.json').read_text(encoding='utf-8'))['chars']
    got, bad = 全部(look, set(look))
    want = set(sys.argv[1]) if len(sys.argv) > 1 else set(got)
    print('　'.join(f'{c} 照 {"、".join(g["样板"])}' for c, g in got.items() if c in want))
    print(len(got), '个字；拼不成的', bad or '无')
