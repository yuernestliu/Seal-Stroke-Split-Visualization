"""以《说文》的构形分析为起点，在骨架图里定位它说的每个构件。

用法：python match.py <骨架图.jsonl.gz> <说文解析.json> <输出目录> 部1 部2 ...

思路
  《说文》告诉我们一个字由哪几个构件组成（从木、可聲）。每个构件单独成字时也有一张骨架图，
  它的「连接方式」（端点、分叉、闭环怎样连）就是这个构件的模板。在合体字的骨架图里，
  找一种把边分给各构件的分法，使每一份的连接方式都与该构件单独成字时相同。

  连接方式的比较：只看属于这一份的边，把度为 2 的点吸收掉（构件与别的构件相接、相交时，
  接触点在它自己这一份里正好变成度 2 或端点），再判图同构。

  分法的搜索：骨架图先按连通块切开。每个连通块可以整块给某个构件，也可以用一条竖线或
  横线把它的边一分为二，两半各给一个构件。按连通块逐个深搜，要求各构件分到的
  连通方式正好凑成它的模板。边数不超过 16 的字形，若这样找不到，再把边的所有二分逐一试过。
  有多种分法都成立时，取形状最接近模板的一种（各自缩放到单位框后比较骨架点距离）。

  「省形 / 省声」的构件和没有单字图的构件，不设模板，归入「其余」。
"""
import collections, gzip, hashlib, itertools, json, math, os, signal, sys
import numpy as np

CAP = 3000          # 每个字最多保留的候选分法数
EXHAUSTIVE_MAX = 16  # 连通块边数不超过此值时，允许试它的全部二分（先试到 12，找不到再放宽）
TIME_LIMIT = 20     # 每个字的搜索时限（秒）；超时记为「超时」
DFS_BUDGET = 300000 # 深搜访问节点上限
PRESELECT = 100     # 只找主构件时，候选多于此数就先按主构件形状预筛
SHAPE_MAX = 0.12     # 形状距离上限：拓扑对上、形状却差得远的分法不算数


# ---------- 连接方式（拓扑）分类 ----------

class Topo:
    """溶解度 2 节点之后的连通块，按连接方式分类；类编号在全部字形间共用。
    分类用 Weisfeiler–Lehman 式的邻域细化（3 轮，计入重边和自环）。骨架图都是很小的平面图，
    这种细化在其上与严格的图同构几乎总是一致；理论上的例外是度数全相同的正则图。"""

    def __init__(self):
        self.ids = {}
        self.desc = {}
        self.sigs = {}

    def classify(self, key, desc):
        if key not in self.ids:
            cid = len(self.ids)
            self.ids[key] = cid
            self.desc[cid] = desc
            self.sigs[cid] = hashlib.md5(repr(key).encode()).hexdigest()[:10]
        return self.ids[key]

    def sig(self, classes):
        """跨进程稳定的连接方式签名（类编号只在一次运行内有效）。"""
        return '+'.join(sorted(self.sigs[c] for c in classes))


TOPO = Topo()


def wl_key(es):
    nb = collections.defaultdict(list)
    loops = collections.Counter()
    deg = collections.Counter()
    for a, b in es:
        deg[a] += 1; deg[b] += 1
        if a == b:
            loops[a] += 1
        else:
            nb[a].append(b); nb[b].append(a)
    lab = {v: (deg[v], loops[v]) for v in deg}
    for _ in range(3):
        lab = {v: hash((lab[v], tuple(sorted(lab[u] for u in nb[v])))) for v in lab}
    return (len(deg), len(es), tuple(sorted(lab.values()))), deg


def dissolve(pairs):
    """pairs: [(a,b)]。返回溶解度 2 节点后的边列表。"""
    E, adj, nxt = {}, collections.defaultdict(list), 0
    for a, b in pairs:
        E[nxt] = (a, b); adj[a].append(nxt); adj[b].append(nxt); nxt += 1
    stack = list(adj)
    while stack:
        n = stack.pop()
        inc = adj.get(n)
        if inc is None or len(inc) != 2 or inc[0] == inc[1]:
            continue
        i, j = inc
        ei, ej = E[i], E[j]
        u = ei[1] if ei[0] == n else ei[0]
        v = ej[1] if ej[0] == n else ej[0]
        del E[i], E[j], adj[n]
        adj[u].remove(i); adj[v].remove(j)
        E[nxt] = (u, v); adj[u].append(nxt); adj[v].append(nxt); nxt += 1
        stack.extend([u, v])
    return list(E.values())


def class_multiset(pairs):
    """一组边（可不连通）的连接方式：各连通块类编号的有序元组。"""
    D = dissolve(pairs)
    parent = {}

    def find(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a, b in D:
        parent[find(a)] = find(b)
    groups = collections.defaultdict(list)
    for a, b in D:
        groups[find(a)].append((a, b))
    out = []
    for es in groups.values():
        key, deg = wl_key(es)
        desc = {'degrees': sorted(deg.values(), reverse=True), 'edges': len(es), 'cycles': len(es) - len(deg) + 1}
        out.append(TOPO.classify(key, desc))
    return tuple(sorted(out))


# ---------- 字形 ----------

def resample(pts, step=1.0):
    out = [pts[0]]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        L = math.hypot(x1 - x0, y1 - y0)
        n = max(1, int(L / step))
        for i in range(1, n + 1):
            out.append((x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n))
    return out


class Glyph:
    def __init__(self, rec):
        self.rec = rec
        self.pairs = [(a, b) for a, b, _ in rec['edges']]
        self.P = [np.array(resample(p), dtype=float) for _, _, p in rec['edges']]
        self.cent = [p.mean(0) for p in self.P]
        self.n = len(self.pairs)
        self.deg = collections.Counter()
        for a, b in self.pairs:
            self.deg[a] += 1; self.deg[b] += 1
        parent = list(range(len(rec['nodes'])))

        def find(x):
            while parent[x] != x:
                parent[x] = parent[parent[x]]; x = parent[x]
            return x

        for a, b in self.pairs:
            parent[find(a)] = find(b)
        groups = collections.defaultdict(list)
        for i, (a, b) in enumerate(self.pairs):
            groups[find(a)].append(i)
        self.ccs = sorted(groups.values(), key=len, reverse=True)
        self._cache = {}

    def classes(self, eids):
        key = frozenset(eids)
        if key not in self._cache:
            self._cache[key] = class_multiset([self.pairs[i] for i in key]) if key else ()
        return self._cache[key]

    def points(self, eids):
        return np.concatenate([self.P[i] for i in eids]) if eids else np.zeros((0, 2))

    def bbox(self, eids):
        P = self.points(eids)
        return [float(P[:, 0].min()), float(P[:, 1].min()), float(P[:, 0].max()), float(P[:, 1].max())]


def normalize(P):
    x0, y0 = P.min(0); x1, y1 = P.max(0)
    w, h = x1 - x0, y1 - y0
    floor = 0.15 * max(w, h, 1e-6)
    return (P - [x0, y0]) / [max(w, floor), max(h, floor)]


def chamfer(A, B):
    if len(A) > 160:
        A = A[np.linspace(0, len(A) - 1, 160).astype(int)]
    if len(B) > 160:
        B = B[np.linspace(0, len(B) - 1, 160).astype(int)]
    d = np.sqrt(((A[:, None, :] - B[None, :, :]) ** 2).sum(-1))
    return float((d.min(1).mean() + d.min(0).mean()) / 2)


def transforms(P, mode):
    out = [P]
    if mode in ('反', '到'):
        q = P.copy(); q[:, 0] = 1 - q[:, 0]; out.append(q)
        q = P.copy(); q[:, 1] = 1 - q[:, 1]; out.append(q)
        q = 1 - P; out.append(q)
    return out


# ---------- 搜索分法 ----------

def split_options(g, cc):
    """一个连通块的候选切法：整块，或按边中心坐标用竖线 / 横线一分为二。"""
    parts, seen = [], set()
    parts.append((tuple(cc),))
    seen.add(frozenset([frozenset(cc)]))
    for ax in (0, 1):
        order = sorted(cc, key=lambda e: g.cent[e][ax])
        for i in range(1, len(order)):
            if g.cent[order[i]][ax] - g.cent[order[i - 1]][ax] < 1e-6:
                continue
            k = frozenset([frozenset(order[:i]), frozenset(order[i:])])
            if k in seen:
                continue
            seen.add(k)
            parts.append((tuple(order[:i]), tuple(order[i:])))
    return parts, seen


def bipartitions(g, cc, caps):
    """连通块的全部二分（第一条边固定在 A 侧），只留下两侧度数都可能放进某个构件的。
    caps: 各标签允许的各度数节点个数上限（None 表示不限）。"""
    m = len(cc)
    nodes = sorted({x for i in cc for x in g.pairs[i]})
    nid = {n: k for k, n in enumerate(nodes)}
    inc = np.zeros((m, len(nodes)), np.int16)
    for r, i in enumerate(cc):
        a, b = g.pairs[i]
        inc[r, nid[a]] += 1; inc[r, nid[b]] += 1
    total = inc.sum(0)
    masks = np.arange(1, 1 << (m - 1), dtype=np.int64)
    bits = ((masks[:, None] >> np.arange(m - 1)) & 1).astype(np.int16)
    degB = bits @ inc[1:]
    degA = total[None, :] - degB
    D = [1, 3, 4, 5, 6, 7, 8]
    cA = np.stack([(degA == d).sum(1) for d in D], 1)
    cB = np.stack([(degB == d).sum(1) for d in D], 1)

    def fits(cX):
        ok = np.zeros(len(masks), bool)
        for cap in caps:
            if cap is None:
                return np.ones(len(masks), bool)
            ok |= (cX <= np.array([cap.get(d, 0) for d in D])[None, :]).all(1)
        return ok

    keep = np.nonzero(fits(cA) & fits(cB))[0]
    out = []
    for k in keep:
        bm = bits[k]
        B = tuple(cc[r + 1] for r in range(m - 1) if bm[r])
        A = tuple(i for i in cc if i not in B)
        out.append((A, B))
    return out


def label_caps(targets, rest):
    caps = []
    for t in targets:
        c = collections.Counter()
        for cid, k in t.items():
            for d in TOPO.desc[cid]['degrees']:
                if d != 2:
                    c[d] += k
        caps.append(c)
    if rest:
        caps.append(None)
    return caps


def leq(c, rem):
    return all(rem[k] >= v for k, v in c.items())


def search(g, targets, rest, maxm=12):
    """targets: 各构件模板的类多重集（Counter）；rest: 是否允许「其余」这一份。
    返回候选分法列表，每个是 {标签: [边]}；标签为构件序号或 'R'。"""
    labels = list(range(len(targets))) + (['R'] if rest else [])
    caps = label_caps(targets, rest)
    sols, keys = [], set()

    def add(sol):
        key = tuple(frozenset(sol.get(j, ())) for j in labels)
        if key not in keys:
            keys.add(key); sols.append(sol)

    def ok_full(sol):
        for j in labels:
            if j == 'R':
                continue
            if collections.Counter(g.classes(sol.get(j, ()))) != targets[j]:
                return False
        return True

    # 1) 全局切线：所有边按中心坐标排序，一刀切成两份（只用于两个标签）
    if len(labels) == 2:
        for ax in (0, 1):
            order = sorted(range(g.n), key=lambda e: g.cent[e][ax])
            for i in range(1, g.n):
                A, B = order[:i], order[i:]
                for j, l in ((labels[0], labels[1]), (labels[1], labels[0])):
                    sol = {j: list(A), l: list(B)}
                    if ok_full(sol):
                        add(sol)
    # 2) 按连通块深搜
    opts = []
    for cc in g.ccs:
        lst = []
        parts, seen = split_options(g, cc)
        if 2 <= len(cc) <= maxm:
            for A, B in bipartitions(g, cc, caps):
                k = frozenset([frozenset(A), frozenset(B)])
                if k not in seen:
                    seen.add(k); parts.append((A, B))
        for pr in parts:
            if len(pr) == 1:
                c = collections.Counter(g.classes(pr[0]))
                for j in labels:
                    lst.append(({j: pr[0]}, {j: c}))
            else:
                c0 = collections.Counter(g.classes(pr[0])); c1 = collections.Counter(g.classes(pr[1]))
                for j in labels:
                    for l in labels:
                        if j != l:
                            lst.append(({j: pr[0], l: pr[1]}, {j: c0, l: c1}))
        # 先试整块，再试切分
        opts.append(lst)
    rem = [collections.Counter(t) for t in targets]
    cur = []
    visits = [0]

    def dfs(i):
        visits[0] += 1
        if len(sols) >= CAP or visits[0] > DFS_BUDGET:
            return
        if i == len(opts):
            if all(sum(r.values()) == 0 for r in rem):
                sol = collections.defaultdict(list)
                for asg in cur:
                    for j, es in asg.items():
                        sol[j].extend(es)
                add(dict(sol))
            return
        for asg, con in opts[i]:
            if any(j != 'R' and not leq(c, rem[j]) for j, c in con.items()):
                continue
            for j, c in con.items():
                if j != 'R':
                    rem[j].subtract(c)
            cur.append(asg)
            dfs(i + 1)
            cur.pop()
            for j, c in con.items():
                if j != 'R':
                    rem[j].update(c)

    dfs(0)
    if not sols and maxm < EXHAUSTIVE_MAX and any(maxm < len(cc) <= EXHAUSTIVE_MAX for cc in g.ccs):
        return search(g, targets, rest, EXHAUSTIVE_MAX)
    return sols


# ---------- 关系 ----------

def relation(bA, bB, tol):
    ax0, ay0, ax1, ay1 = bA; bx0, by0, bx1, by1 = bB
    if ax1 <= bx0 + tol:
        return '左'
    if bx1 <= ax0 + tol:
        return '右'
    if ay1 <= by0 + tol:
        return '上'
    if by1 <= ay0 + tol:
        return '下'
    if ax0 <= bx0 + tol and ay0 <= by0 + tol and ax1 >= bx1 - tol and ay1 >= by1 - tol:
        return '外'
    if bx0 <= ax0 + tol and by0 <= ay0 + tol and bx1 >= ax1 - tol and by1 >= ay1 - tol:
        return '内'
    return '交叠'


def contacts(g, A, B):
    """两份边之间的接触：共用节点上，两份各有几条边。双方都 ≥2 记「交」，否则记「接」。"""
    da, db = collections.Counter(), collections.Counter()
    for i in A:
        a, b = g.pairs[i]; da[a] += 1; da[b] += 1
    for i in B:
        a, b = g.pairs[i]; db[a] += 1; db[b] += 1
    out = []
    for n in set(da) & set(db):
        out.append('交' if da[n] >= 2 and db[n] >= 2 else '接')
    return sorted(out)


def describe(classes):
    """一组连通块的概要：端点、分叉点、闭环、连通块个数。"""
    d = {'ends': 0, 'junctions': 0, 'cycles': 0, 'parts': 0}
    for c in classes:
        x = TOPO.desc[c]
        d['ends'] += sum(1 for v in x['degrees'] if v == 1)
        d['junctions'] += sum(1 for v in x['degrees'] if v >= 3)
        d['cycles'] += x['cycles']
        d['parts'] += 1
    return d


def vpos(g, eids, host_eids):
    """《说文》说的「在其上 / 中 / 下」：构件中心的高度，与参照构件自己的分叉点比较。
    在所有分叉点之上为上、之下为下、之间为中；参照构件没有分叉点时，按其外框的上中下三等分。"""
    y = g.points(eids)[:, 1].mean()
    deg = collections.Counter()
    for i in host_eids:
        a, b = g.pairs[i]; deg[a] += 1; deg[b] += 1
    ys = [g.rec['nodes'][n][1] for n, d in deg.items() if d >= 3]
    tol = 0.5 * g.rec['sw']
    if ys:
        lo, hi = min(ys), max(ys)
        return '上' if y < lo - tol else ('下' if y > hi + tol else '中')
    _, y0, _, y1 = g.bbox(host_eids)
    t = (y - y0) / max(y1 - y0, 1e-6)
    return '上' if t < 1 / 3 else ('下' if t > 2 / 3 else '中')


# ---------- 主程序 ----------

def components_of(r):
    comps = []
    for c in r['semantic'] + [p for p in r['phonetic'] if p not in r['semantic']]:
        if c not in comps:
            comps.append(c)
    out = []
    for c in comps:
        out.extend([c] * r['count'].get(c, 1))
    return out


class Matcher:
    def __init__(self, raw_by_char, entries):
        self.raw_by_char = raw_by_char   # 字 → 骨架图原始 JSON 行（用到时再解析，省内存）
        self.by_char = self
        self.entry = {(r['char'], r['bu']): r for r in entries}
        self.glyphs, self.templates = {}, {}
        self.full_only = False   # 只做「全部构件」那一步（variant_pass 用）

    def G(self, rec):
        if rec['glyphId'] not in self.glyphs:
            self.glyphs[rec['glyphId']] = Glyph(rec)
        return self.glyphs[rec['glyphId']]

    def get(self, ch):
        raw = self.raw_by_char.get(ch)
        return json.loads(raw) if raw is not None else None

    def release(self, rec):
        """处理完一个字后释放它的缓存；作模板用的字形只留下模板本身。"""
        g = self.glyphs.pop(rec['glyphId'], None)
        if g is not None:
            g._cache.clear()
        for g in self.glyphs.values():
            if len(g._cache) > 50:
                g._cache.clear()

    def template(self, ch):
        if ch not in self.templates:
            rec = self.by_char.get(ch)
            if rec is None:
                self.templates[ch] = None
            else:
                g = self.G(rec)
                self.templates[ch] = {'glyphId': rec['glyphId'], 'classes': collections.Counter(g.classes(range(g.n))),
                                      'P': normalize(g.points(list(range(g.n))))}
        return self.templates[ch]

    def best(self, g, sols, names, modes, tmpl_P):
        """在拓扑都对上的分法里，取各构件形状距离平均最小的一种。"""
        best, bscore, bsc = None, 1e9, None
        for s in sols:
            sc = []
            for j, c in enumerate(names):
                P = g.points(s.get(j, []))
                if len(P) == 0:
                    sc.append(9.0); continue
                Q = normalize(P)
                sc.append(min(chamfer(Q, T) for T in transforms(tmpl_P[j], modes[j])))
            v = float(np.mean(sc))
            if v < bscore:
                best, bscore, bsc = s, v, sc
        return best, bsc

    def best_main(self, g, sols, key, mode, other, omode):
        """只找主构件时的选择：主构件形状须在门槛内；若知道另一个构件是谁，
        优先选「剩下部分」形状最像它的一种（字里有两个木时，选对的那个）。"""
        TK = self.template(key)['P']
        TO = self.template(other)['P'] if other else None
        best, bkey, bsc, brsh = None, None, None, None
        scored = []
        for s in sols:
            P = g.points(s.get(0, []))
            if len(P) == 0:
                continue
            scored.append((min(chamfer(normalize(P), T) for T in transforms(TK, mode)), id(s), s))
        if len(scored) > PRESELECT:
            # 候选太多（如水旁的五条曲线可从许多曲线里挑）：先按主构件形状留前 PRESELECT 个
            scored = sorted(scored, key=lambda t: t[0])[:PRESELECT]
        for m, _, s in scored:
            rsh = 0.0
            if TO is not None:
                R = g.points(s.get('R', []))
                rsh = min(chamfer(normalize(R), T) for T in transforms(TO, omode)) if len(R) else 9.0
            k = (m > SHAPE_MAX, m + rsh if m <= SHAPE_MAX else m)
            if bkey is None or k < bkey:
                best, bkey, bsc, brsh = s, k, [m], rsh
        return best, bsc, brsh

    def run(self, rec):
        ch, bu = rec['char'], rec['bu']
        out = {'glyphId': rec['glyphId'], 'char': ch, 'bu': bu, 'edges': len(rec['edges'])}
        r = self.entry.get((ch, bu))
        if ch == bu:
            out['status'] = '部首本字'; return out
        if r is None:
            out['status'] = '未链接到字头'; return out
        comps = components_of(r)
        out.update({'text': r['text'], 'kind': r['kind'], 'components': comps, 'sheng': r['sheng'], 'pos': r['pos']})
        host = bu if bu in comps else None
        if host is None:
            out['note'] = '分析里没写部首'
        if len(comps) < 2:
            out['status'] = '单一构件'; return out
        g = self.G(rec)
        cons, free, why = [], [], []
        for c in comps:
            t = self.template(c)
            if c in r['sheng']:
                free.append(c); why.append(f'{c}省')
            elif t is None:
                free.append(c); why.append(f'{c}无单字图')
            else:
                cons.append(c)
        out['constrained'], out['free'] = cons, free
        if why:
            out['freeWhy'] = why
        key = host if host in cons else (cons[0] if cons else None)
        if key is None:
            out['status'] = '构件都无模板'; return out
        modes = {c: ('反' if c in r['fan'] else '到' if c in r['dao'] else '') for c in comps}
        targets = [self.template(c)['classes'] for c in cons]
        sols = search(g, targets, bool(free))
        out['solutions'] = len(sols)
        names = cons
        best, sc = self.best(g, sols, cons, [modes[c] for c in cons], [self.template(c)['P'] for c in cons]) if sols else (None, None)
        if best is not None and max(sc) <= SHAPE_MAX:
            out['status'] = '全部构件对上' if not free else '有模板的构件对上'
        else:
            if best is not None:
                out['rejected'] = [round(x, 3) for x in sc]
            if self.full_only:
                out['status'] = '未全部对上'
                return out
            sols1 = search(g, [self.template(key)['classes']], True)
            names = [key]
            rest_c = [c for c in cons if c != key]
            other = rest_c[0] if len(rest_c) == 1 and not free else None
            best, sc, rsh = self.best_main(g, sols1, key, modes[key], other, modes.get(other, ''))
            out['solutions1'] = len(sols1)
            if other is not None and best is not None:
                # 记下剩下部分与另一构件单字的差距：形状距离，以及端点、分叉、闭环、连通块个数
                out['other'] = other
                out['remainderShape'] = round(rsh, 3)
                out['remainderDesc'] = describe(g.classes(best['R']))
                out['templateDesc'] = describe(self.template(other)['classes'].elements())
            if best is not None and max(sc) <= SHAPE_MAX:
                out['status'] = '只找到主构件'
            else:
                out['status'] = '主构件也没找到'
                if best is not None:
                    out['rejected1'] = [round(x, 3) for x in sc]
                return out
        out['shape'] = [round(x, 3) for x in sc]
        parts = [[names[j], sorted(best.get(j, []))] for j in range(len(names))]
        if best.get('R'):
            parts.append(['其余', sorted(best['R'])])
        out['parts'] = parts
        k = names.index(key)
        main_e = best[k]
        others = [e for j, es in best.items() if j != k for e in es]
        out['mainComponent'] = key
        if others:
            out['mainPos'] = relation(g.bbox(main_e), g.bbox(others), 0.5 * rec['sw'])
            out['contacts'] = contacts(g, main_e, others)
            out['remainderSig'] = TOPO.sig(g.classes(others))
        if r['pos'] and out['status'] != '只找到主构件':
            chk = []
            for x, h, p in r['pos']:
                if x in names and h in names and x != h:
                    chk.append([x, h, p, vpos(g, best[names.index(x)], best[names.index(h)])])
            out['posCheck'] = chk
        return out


class Timeout(Exception):
    pass


def _alarm(signum, frame):
    raise Timeout()


def main():
    gpath, spath, outdir = sys.argv[1:4]
    bus = [b for b in sys.argv[4:] if b != '+pos']
    with_pos = '+pos' in sys.argv[4:]
    os.makedirs(outdir, exist_ok=True)
    entries = json.load(open(spath, encoding='utf8'))
    pos_keys = {(r['char'], r['bu']) for r in entries if r['pos']} if with_pos else set()
    raw_by_char, todo = {}, []
    for line in gzip.open(gpath, 'rb'):
        head = json.loads(line[:line.index(b',"w":')] + b'}')
        raw_by_char.setdefault(head['char'], line)
        if head['bu'] in bus or (head['char'], head['bu']) in pos_keys:
            todo.append(line)
    M = Matcher(raw_by_char, entries)
    path = os.path.join(outdir, 'match_results.jsonl')
    done = set()
    if os.path.exists(path):
        for l in open(path, encoding='utf8'):
            try:
                done.add(json.loads(l)['glyphId'])
            except ValueError:
                pass
    signal.signal(signal.SIGALRM, _alarm)
    with open(path, 'a', encoding='utf8') as fh:
        for i, line in enumerate(todo):
            rec = json.loads(line)
            if rec['glyphId'] in done:
                continue
            signal.alarm(TIME_LIMIT)
            try:
                x = M.run(rec)
                M.release(rec)
            except Timeout:
                M.release(rec)
                x = {'glyphId': rec['glyphId'], 'char': rec['char'], 'bu': rec['bu'], 'edges': len(rec['edges']), 'status': '超时'}
            finally:
                signal.alarm(0)
            fh.write(json.dumps(x, ensure_ascii=False) + '\n'); fh.flush()
            if (i + 1) % 100 == 0:
                print(i + 1, '/', len(todo), rec['char'], x['status'], flush=True)
    print('done', len(todo))


if __name__ == '__main__':
    main()
