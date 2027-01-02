"""看字：把字画成一页，左边是原图，右边是按部件上了色的骨架，每一段标着段号。用浏览器打开，或者用 浏览器.mjs 截图。

用法：python 检查/看字.py 出.html 湘松                  看这几个字
      python 检查/看字.py 出.html 切段.txt 0-60         看检查报出来的第 0 到 59 条：白芯是建议换给别人的那几笔，圈是断开的地方
      python 检查/看字.py 出.html 换段.txt 3,8,20 300   最后一个数是图高，默认 200
要 小篆字库 的原图；报告从 切段.mjs、换段.mjs 写结果的文件夹里找。
"""
import base64, json, os, sys, tempfile, zipfile
HERE = os.path.dirname(os.path.abspath(__file__)); PAGE = os.path.dirname(HERE); LIB = os.environ.get('XZK_DIR') or os.path.join(PAGE, '..', '..', '小篆字库')
OUT = os.environ.get('HZ_OUT') or os.path.join(tempfile.gettempdir(), '汉字银河检查'); COL = '#ff7d5e #7db5f5 #e8b550 #66c8a4 #b898ee #cfc6b6'.split()


def dec(s):
    s = s.replace('~', '\\'); v = [(ord(s[i]) - 35) * 90 + ord(s[i + 1]) - 35 for i in range(0, len(s), 2)]
    return list(zip(v[::2], v[1::2]))


def fine(p, step=40):
    o = [p[0]]
    for a, b in zip(p, p[1:]):
        n = max(1, int(((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** .5 / step) + 1); o += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
    return o


def pick(name, which):
    rows = [l.split('\t') for l in open(name if os.path.exists(name) else os.path.join(OUT, name), encoding='utf-8').read().split('\n') if l and l[0] != '#']; want = []
    for r in which.split(','):
        a, _, b = r.partition('-'); want += range(int(a), int(b) if b else int(a) + 1)
    return [(n, rows[n]) for n in want if n < len(rows)]


def main(out, what, *rest):
    d = json.load(open(os.path.join(PAGE, '字形.json'), encoding='utf-8')); parts = json.load(open(os.path.join(PAGE, '拆分.json'), encoding='utf-8'))['parts']; zf = zipfile.ZipFile(os.path.join(LIB, '0-字库-[冻结]', '原始字形.zip'))
    by = {}
    if what.endswith('.txt'):
        for n, r in pick(what, rest[0]): by.setdefault(r[1], []).append((n, r))
        rest = rest[1:]
    else:
        for c in what: by[c] = []
    size = int(rest[0]) if rest else 200
    h = '<meta charset=utf-8><style>body{margin:4px;background:#0a0d14;color:#ddd;font:12px sans-serif;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:flex-start}div{text-align:center;line-height:15px}img{background:#fff}</style>'
    for c, hits in by.items():
        g = d.get(c)
        if not g: print('没有这个字的图', c); continue
        G = [dec(s) for s in g['s']]; o = g.get('o') or [0] * len(G); X = [q[0] for p in G for q in p]; Y = [q[1] for p in G for q in p]; x0, y0, W, H = min(X), min(Y), max(X) - min(X), max(Y) - min(Y); m = 260; u = (H + 2 * m) / size; L = T = say = ''
        d_ = lambda p: 'M' + ' L'.join('%d %d' % q for q in p)
        for i, p in enumerate(G):
            L += f'<path d="{d_(p)}" fill=none stroke="{COL[o[i] % 6]}" stroke-width={4.5 * u:.0f} stroke-linecap=round stroke-linejoin=round />'; q = fine(p); q = q[len(q) // 2]
            T += f'<text x="{q[0]:.0f}" y="{q[1]:.0f}" style="font:bold {12 * u:.0f}px sans-serif;fill:#fff;stroke:#000;stroke-width:{2.6 * u:.0f};paint-order:stroke;text-anchor:middle;dominant-baseline:middle">{i}</text>'
        for n, r in hits:
            say += f' {n}:{r[2]}→{r[3]}'
            if len(r) > 9:                                    # 切段：断开一段，半截给人
                f = fine(G[int(r[6])]); x, y = x0 + float(r[8]) * W, y0 + float(r[9]) * H; k = min(range(len(f)), key=lambda j: (f[j][0] - x) ** 2 + (f[j][1] - y) ** 2); half = [f[k:] if r[7] == '1' else f[:k + 1]]
                L += f'<circle cx={x:.0f} cy={y:.0f} r={5 * u:.0f} fill=none stroke=#fff stroke-width={1.6 * u:.0f} />'
            else: half = [G[int(i)] for i in r[6].split(',')]
            for p in half: L += f'<path d="{d_([(int(a), int(b)) for a, b in p])}" fill=none stroke=#fff stroke-width={1.8 * u:.0f} stroke-linecap=round />'
        img = base64.b64encode(zf.read(g['g'] + '.png')).decode(); names = ' '.join(f'<span style=color:{COL[i % 6]}>{i} {x}</span>' for i, x in enumerate(parts.get(c) or []))
        h += f'<div><img src="data:image/png;base64,{img}" height={size}><svg width={(W + 2 * m) / u:.0f} height={size} viewBox="{x0 - m} {y0 - m} {W + 2 * m} {H + 2 * m}">{L}{T}</svg><br>{c}　{names}<br><b>{say}</b></div>'
    open(out, 'w', encoding='utf-8').write(h); print(len(by), '个字 →', out)


if __name__ == '__main__':
    if len(sys.argv) < 3: sys.exit(__doc__)
    main(*sys.argv[1:])
