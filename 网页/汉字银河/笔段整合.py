"""只在出页面时采用通过核对的中心线。保留骨架段号、分色和校字回传协议。"""
from collections import Counter
from math import ceil, dist


def decode(t, scale):
    def num(c):
        return (92 if c == '~' else ord(c)) - 35
    a = [(90*num(x) + num(y))*scale/8000 for x, y in zip(t[::2], t[1::2])]
    return list(zip(a[::2], a[1::2]))


def encode(line, scale):
    def num(v):
        a, b = divmod(round(v*8000/scale), 90)
        return (chr(a+35)+chr(b+35)).replace('\\', '~')
    return ''.join(num(x)+num(y) for x, y in line)


def samples(line):
    points = [line[0]]
    for a, b in zip(line, line[1:]):
        n = ceil(dist(a, b))
        points.extend((a[0]+(b[0]-a[0])*i/n, a[1]+(b[1]-a[1])*i/n) for i in range(1, n+1))
    return points


def distances(p, q):
    return [min((x-u)**2+(y-v)**2 for u, v in q) for x, y in p]


def transfer(segments, lines, owners):
    """每段只对应一条线。同一条线不能跨两个部件，也不能有无法回传的线。"""
    ref = [samples(line) for line in lines]
    groups = [[] for _ in ref]
    to = []
    for i, seg in enumerate(segments):
        p = samples(seg)
        scores = [distances(p, q) for q in ref]
        j = min(range(len(ref)), key=lambda k: sum(scores[k]))
        if max(scores[j]) > 3**2:
            return None
        to.append(j)
        groups[j].append((i, p))
    own = []
    for line, group in zip(ref, groups):
        if not group or max(distances(line, [v for _, p in group for v in p])) > 3**2:
            return None
        if owners:
            votes = {owners[i] for i, _ in group}
            if len(votes) != 1:
                return None
            own.append(votes.pop())
    return to, own


def integrate(c, geo, look, ref, protected):
    if ref['issues']:
        return None, '笔段待核'
    if c in protected or ref['char'] != c or geo.get('m') or look.get('m') or not look.get('to'):
        return None, '保留特例或多级拆分'
    if (geo['w'], geo['h']) != (ref['width'], ref['height']):
        return None, '画布不符'
    lines = [line for s in ref['strokes'] for line in s['lines']]
    scale = max(geo['w'], geo['h'])
    if any(v < 0 or v > scale for line in lines for pt in line for v in pt):
        return None, '坐标超界'
    segs = [decode(t, scale) for t in geo['s']]
    owners = geo.get('o', [])
    if geo.get('p') and (len(owners) != len(segs) or set(owners) != set(range(len(geo['p'])))):
        return None, '原分色不全'
    match = transfer(segs, lines, owners)
    if not match:
        return None, '段号或分色无法无损对应'
    to, own = match
    # 保持所有骨架段的归属，已有的投票可以按原段号继续使用。
    if owners and ([own[j] for j in to] != owners or
                   [look['o'][j] for j in look['to']] != owners):
        return None, '分色冲突'
    # 与写法.mjs 的输出一致，以实际中心线的长边为 100。
    x, y = zip(*(pt for line in lines for pt in line))
    w, h = max(x)-min(x), max(y)-min(y)
    if max(w, h) == 0:
        return None, '零长度字形'
    return {**geo, 'w': round(100*w/max(w, h), 1), 'h': round(100*h/max(w, h), 1),
            's': [encode(line, scale) for line in lines], 'to': to, 'o': own}, ref['source']


def apply(chars, geo, look, refs, protected):
    counts = Counter()
    used, log = {}, {}
    for c in chars:
        code = geo[c]['g']
        if code not in refs:
            continue
        v, reason = integrate(c, geo[c], look.get(c, {}), refs[code], protected)
        if v:
            look[c] = v
            used[c] = code
        counts[reason] += 1
        log[c] = reason
    print('旧笔段核对', dict(counts))
    return used, log
