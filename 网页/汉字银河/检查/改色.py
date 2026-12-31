"""改色：改「哪几笔归哪个部件」。段号、部件都从 0 数起，看字.py 画的图上标着。

用法：python 检查/改色.py 定.txt          先算一遍、核对，不写
      python 检查/改色.py 定.txt --写     写进 切开.txt 和 分色订正.txt（拆分订正.txt 里已有这个字的 @ 行，就改那一行）
      python 检查/改色.py --核            重新生成以后，看每一条订正是不是都生效了

定.txt 一行一件事，# 开头的是注释：
  切 12                      照 切段.txt 第 12 条，断开、换过去
  换 3                       照 换段.txt 第 3 条，整段换过去
  父 0>0                     第 0 段整段归第 0 个部件
  父 3@0.03,0.205 前>1       第 3 段在整个字的横 0.03、纵 0.205 处断开，前半归第 1 个部件；「后>1」是后半

写完依次运行 拆分.py、字形.mjs，用 --核 看生效没有，再运行 写法.mjs、构建.py。
"""
import json, os, re, sys
from 看字 import OUT, PAGE, dec, fine
P = lambda f: os.path.join(PAGE, f)
text = lambda f: open(P(f), encoding='utf-8').read()
dist = lambda a, b: ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** .5
report = lambda f: [l.split('\t') for l in open(os.path.join(OUT, f), encoding='utf-8').read().split('\n') if l]


def lend():
    """字形.mjs 的「借形」：{字: 从哪个字裁}。断开要断在被裁的那个字上，这里不代劳。"""
    t = text('字形.mjs'); i = t.index('const 借形'); return dict(re.findall(r"(\S): \['(\S)'", t[i:t.index('};', i)]))


def todo(lines):
    """每件事化成 (字, 段, 断在哪 或 None, 给后半吗, 归谁)"""
    切 = 换 = None
    for l in lines:
        l = l.split('#')[0].strip()
        if not l: continue
        a, b = l.split(None, 1)
        if a == '切':
            切 = 切 or report('切段.txt'); r = 切[int(b)]; yield r[1], int(r[6]), (float(r[8]), float(r[9])), r[7] == '1', int(r[5])
        elif a == '换':
            换 = 换 or report('换段.txt'); r = 换[int(b)]
            for s in r[6].split(','): yield r[1], int(s), None, False, int(r[5])
        else:
            m = re.fullmatch(r'(\d+)(?:@([\d.]+),([\d.]+)\s*(前|后))?>(\d+)', b.strip()); assert m, '看不懂这一行：' + l
            yield a, int(m[1]), (float(m[2]), float(m[3])) if m[2] else None, m[4] == '后', int(m[5])


def nearest(ps, pt):
    """照 字形.mjs 的 part()：在离 pt 最近、又不挨着两端的地方断。返回会断在第几截"""
    best = (1e9, None)
    for i, e in enumerate(ps):
        q = fine(e[0], 66)
        for k in range(4, len(q) - 4): best = min(best, (dist(q[k], pt), i))
    return best[1]


def plan(lines):
    d = json.load(open(P('字形.json'), encoding='utf-8')); parts = json.load(open(P('拆分.json'), encoding='utf-8'))['parts']; L = lend(); jobs = {}; bad = []; new = {}
    for c, s, at, tail, w in todo(lines): jobs.setdefault(c, []).append((s, at, tail, w))
    for c, js in jobs.items():
        g = d[c]; ps = [[dec(x), o, i] for i, (x, o) in enumerate(zip(g['s'], g['o']))]; Q = [q for e in ps for q in e[0]]; x0, y0 = min(q[0] for q in Q), min(q[1] for q in Q); W, H = max(q[0] for q in Q) - x0, max(q[1] for q in Q) - y0; cuts = []
        for s, at, tail, w in sorted(js, key=lambda j: j[1] is not None):       # 先整段换，再断开
            if at is None:
                for e in ps:
                    if e[2] == s: e[1] = w
                continue
            if c in L: bad.append(f'{c} 的图是从 {L[c]} 裁来的，要断在 {L[c]} 上，再把 字形.mjs 里 借形 的段号顺延'); continue
            if c in L.values(): bad.append(f'{c} 的笔画借给了 {"".join(k for k in L if L[k] == c)}，断开以后要把 字形.mjs 里 借形 的段号顺延')
            pt = (x0 + at[0] * W, y0 + at[1] * H); j = min((i for i, e in enumerate(ps) if e[2] == s), key=lambda i: min(dist(q, pt) for q in fine(ps[i][0], 20))); f = fine(ps[j][0], 20); k0 = min(range(len(f)), key=lambda k: dist(f[k], pt))
            k = next((k for t in sorted(range(-40, 41), key=abs) for k in [k0 + t] if 0 <= k < len(f) and nearest(ps, f[k]) == j), None)       # 落到别的笔画上去了，就沿着这一段挪一点
            if k is None or abs(k - k0) > 12: bad.append(f'{c} 第 {s} 段断不在那里：离端点或别的笔画太近'); continue
            a, b = [f[:k + 1], ps[j][1], s], [f[k:], ps[j][1], s]; (b if tail else a)[1] = w; ps[j:j + 1] = [a, b]; cuts.append(f'{round((f[k][0] - x0) / W, 4)},{round((f[k][1] - y0) / H, 4)}')
        own = ''.join(str(e[1]) for e in ps)
        if set(map(int, own)) != set(range(len(parts[c]))): bad.append(f'{c} 有部件一笔也没分到，或者部件号超了：{own} {parts[c]}')
        new[c] = (own, cuts, g['g'], parts[c]); print(c, ' '.join(parts[c]), ''.join(map(str, g['o'])), '→', own, ' '.join(cuts))
    return new, bad


def write(new):
    A, B, C = (text(f).rstrip('\n').split('\n') for f in ('拆分订正.txt', '分色订正.txt', '切开.txt'))
    for c, (own, cuts, g, ps) in new.items():
        line = f'{c}={" ".join(ps)} @{g}:{own}'; a = [i for i, l in enumerate(A) if '@' in l and l[0] != '#' and re.split('[=@]', l)[0].strip() == c]; b = [i for i, l in enumerate(B) if l.split('=')[0] == c]
        if a: A[a[-1]] = line if '=' in A[a[-1]] else f'{c}@{g}:{own}'
        elif b: B[b[0]] = line
        else: B.append(line)
        if cuts:
            k = [i for i, l in enumerate(C) if l.split('=')[0] == c]
            if k: C[k[0]] += ' ' + ' '.join(cuts)
            else: C.append(f'{c}={" ".join(cuts)}')
    for f, t in (('拆分订正.txt', A), ('分色订正.txt', B), ('切开.txt', C)): open(P(f), 'w', encoding='utf-8').write('\n'.join(t) + '\n')


def check():
    d = json.load(open(P('字形.json'), encoding='utf-8')); own = json.load(open(P('拆分.json'), encoding='utf-8'))['own']; no = [c for c, v in own.items() if c in d and (v.split(':')[0] != d[c]['g'] or v.split(':')[1] != ''.join(map(str, d[c].get('o') or [])))]
    print('订正', len(own), '条，没生效的', len(no), ' '.join(no)); return 1 if no else 0


if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit(__doc__)
    if sys.argv[1] == '--核': sys.exit(check())
    new, bad = plan(open(sys.argv[1], encoding='utf-8')); print('\n'.join(['—— 要留意 ——'] + bad) if bad else '没有问题')
    if '--写' in sys.argv and not bad: write(new); print(f'写了 {len(new)} 个字。接着运行 拆分.py、字形.mjs，再用 --核 看一遍')
    elif '--写' in sys.argv: sys.exit('有要留意的，先不写')
