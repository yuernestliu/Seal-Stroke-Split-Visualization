"""把 拆分.json、字形.json、写法.json、故事.txt 和《说文》原文合成页面用的 数据.js。只用标准库，约二十秒。

用法：python 网页/汉字银河/构建.py

完整的次序是 拆分.py → 字形.mjs → 写法.mjs → 构建.py。只改了故事或分类，单跑这一个就行。
每个字放在银河的哪里，由 排布.py 算。
"""
import collections
import json
import os
import re
import sys
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
sys.dont_write_bytecode = True
import 字库  # noqa: E402
import 排布  # noqa: E402
import 新字  # noqa: E402
import 笔段整合

START = '木日一人口火水土'       # 「合字」一开始手里的构件
HEAD = 60                     # 手下有这么多字的部首，远看时写得最大
异体 = dict(zip('明星集焦善春年朝學侯法並原難隼流強秋上下乘于云即既前災栽歲粟栗乃與卿皆香津寢寫爵處宜往徒桑靈赤袖穗蠶',
               '朙曐雧𤓪譱萅秊𣉻斆矦灋竝厵𪄿鵻𣹬强秌丄丅椉亏雲卽旣歬烖㘽歳𥻆㮚𠄎與𠨍𣅜𪏽𣸁𡪢寫𤔲処宐徃辻桒靈赤褎采蠺'))   # 字头在《说文》原文里写成另一个样子


def 读表(name):
    """「甲=乙」这样的文件：一行一条，# 开头的是说明。"""
    for line in (HERE / name).read_text(encoding='utf-8').splitlines():
        if line.strip() and not line.startswith('#'):
            c, v = line.split('=', 1)
            yield c.strip(), v.strip()


def 一句(e):
    """《说文》原文留最要紧的一两句：释义和构形。"""
    t = re.sub(r'-?\{+[^{}]*\}+-?', '儿' if '-{儿}-' in e['text'] else '', e['text']).strip()
    out = ''
    for s in re.findall(r'[^。]+。', t.replace('--', '')):
        if re.match(r'凡.{1,3}之屬', s) or re.search(r'曰：?[“「]|《', s) or len(out) + len(s) > 40:
            break
        out += s
    return out if out and not re.search(r'[{}|⿰⿱「」“”]', out) else ''


def 解锁(chars, kids, known):
    """「合字」里新构件出现的次序：每次给一个能带来最多常用字的。"""
    rec = []
    for i, ks in enumerate(kids):
        if 2 <= len(ks) <= 4 and all(isinstance(k, int) for k in ks):
            rec.append((set(ks), i))
    by = collections.defaultdict(list)
    for r in rec:
        for k in r[0]:
            by[k].append(r)

    def grow(have, new):
        got, todo = set(), [new]
        while todo:
            k = todo.pop()
            if k in have or k in got:
                continue
            got.add(k)
            for need, i in by[k]:
                if i not in have and i not in got and all(x in have or x in got for x in need):
                    todo.append(i)
        return got
    have = set()
    for c in START:
        have |= grow(have, chars.index(c))
    cand = [i for i in by if not kids[i] and len(by[i]) >= 4]
    out = []
    while cand and len(out) < 160:
        best, bv, bg = None, -1, None
        for i in cand:
            if i not in have:
                g = grow(have, i)
                v = sum(3 if known[x] else 0.15 for x in g)
                if v > bv:
                    best, bv, bg = i, v, g
        if best is None or len(bg) < 2:
            break
        out.append(best)
        have |= bg
        cand.remove(best)
    return out, len(have)


def main():
    plan = json.loads((HERE / '拆分.json').read_text(encoding='utf-8'))
    geo = json.loads((HERE / '字形.json').read_text(encoding='utf-8'))        # 描出来的笔画、每段归谁
    f = HERE / '写法.json'
    look = json.loads(f.read_text(encoding='utf-8'))['chars'] if f.exists() else {}      # 用标准写法拼出来的样子，页面上画的是它；还没拼的字，先照描出来的画
    sw, story, rows0 = 字库.说文(), dict(读表('故事.txt')), 字库.目录表()
    cls, base = 排布.分类(HERE / '构件分类.txt')
    rank = {r['char']: 2 if r['rank500'] else 1 if r['rank2000'] else 0 for r in rows0}
    parts, same, head = plan['parts'], plan['same'], plan['head']
    used = collections.Counter(x for p in parts.values() for x in set(p))
    chars = [c for c in sorted(geo) if c in sw or c in 异体 or used[c] or c in parts or c in head]   # 现代才有的字没有拆分依据，不收
    at = {c: i for i, c in enumerate(chars)}
    kids = [[at.get(x, x) for x in geo[c].get('p', [])] for c in chars]
    entry = {c: (sw.get(c) or sw.get(异体.get(c, '')) or sw.get(head.get(c)) or [None])[0] for c in chars}
    cat = {r['glyph']: r['bu'] for r in rows0}

    def bu(c):
        b = (entry[c] or {}).get('bu') or cat.get(geo[c]['g'], '')
        b = same.get(b, b)
        return b if b in at else next((x for x in parts.get(c, []) if x in at), c)
    pairs = [line.split('\t') for line in (HERE / '简繁.txt').read_text(encoding='utf-8').splitlines() if line and not line.startswith('#')]
    simp, note = {}, {}
    made, bad = 新字.全部(look, set(at), {x for a, _ in 读表('今字.txt') for x in a.split()} | {s for s, ts in pairs if any(same.get(x, x) in at for x in ts.split() if x != s)} | set(same))      # 《说文》没有的字，今人拼合
    for c in [c for c in made if c in at]:              # 新字.txt 里带 ! 的：字库这张图错了，换成照部件拼的
        g = made.pop(c)
        look[c] = {**g, 'o': [geo[c]['p'].index(g['p'][j]) for j in g['o']], 'to': ''}
    seat = {**at, **{c: len(chars) + i for i, c in enumerate(made)}}
    for s, ts in pairs:                                 # 常用字表是按简体排的：东、国的名次记到東、國头上
        hit = next((same.get(x, x) for x in ts.split() if same.get(x, x) in seat and x != s), None)
        if hit:
            rank[hit] = max(rank.get(hit, 0), rank.get(s, 0))
            if s not in seat:
                simp[s] = seat[hit]
    for a, b in same.items():                           # 异写：找到通行的那个
        if b in at and a not in at:
            simp.setdefault(a, at[b])
            rank[b] = max(rank.get(b, 0), rank.get(a, 0))
    for a, b in 读表('今字.txt'):                        # 今天的写法：刘 → 鐂。查到时页面要说一句
        b = same.get(b, b)
        for x in a.split():
            if b in at and x not in entry:
                simp[x] = note[x] = at[b]
                rank[b] = max(rank.get(b, 0), min(1, rank.get(x, 0)))
    ranks = [rank.get(c, 0) for c in chars]
    sky = 排布.银河(chars, [bu(c) for c in chars], kids, used, ranks, parts, cls)
    order, reach = 解锁(chars, kids, [r > 0 for r in ranks])

    total, leaf = sky['total'], [i for i, k in enumerate(kids) if not k]
    lost = [chars[i] for i in leaf if total[i] and chars[i] not in cls]
    table = [[k, sorted((at[c] for c in v if c in at and not kids[at[c]]), key=lambda i: -total[i])] for k, v in base.items()]      # 「构件」一页：九类，每类里用得最多的在前
    size = collections.Counter(sky['home'])
    # 保留手工切段、借形、待校错图与合成字。段序不进入写法学习和新字拼合。
    protect = {c for c, _ in 读表('切开.txt')}
    protect.update(re.findall(r'^!(.+?)=', (HERE/'新字.txt').read_text(encoding='utf8'), re.M))
    protect.update(re.findall(r'^\| [XS]\d{5} \| (\S+) \|', (HERE/'字库待校.md').read_text(encoding='utf8'), re.M))
    alias = (HERE/'字形.mjs').read_text(encoding='utf8').split('const 借形 = {', 1)[1].split('};', 1)[0]
    protect.update(re.findall(r'(\S+?):\s*\[', alias))
    used_strokes, stroke_log = 笔段整合.apply(chars, geo, look, 字库.笔段参考(), protect)
    rows = []
    for i, c in enumerate(chars):
        g, tell = look.get(c) or {**geo[c], 'to': range(len(geo[c]['s']))}, story.get(c, '')
        rows.append([c, g['w'], g['h'], '!'.join(g['s']), round(sky['xy'][i][0], 1), round(sky['xy'][i][1], 1), ranks[i], total[i],
                     kids[i], ''.join(map(str, g.get('o', []))), {k: [parts.get(g['p'][int(k)], []), v[0], v[1]] for k, v in g['m'].items()} if g.get('m') else 0,
                     tell, '' if tell or not entry[c] else 一句(entry[c]), sky['d'][i], geo[c]['g'], plan['from'].get(c, 0), round(geo[c].get('f', 0) * 100) if kids[i] else 0, ''.join(chr(35 + j) for j in g['to'])])
    for r in rows:                                      # 没有自己字形的部件（𤇾）再分出来的，也换成编号
        if r[10]:
            r[10] = {k: [[at.get(x, x) for x in v[0]], v[1], ''.join(map(str, v[2]))] for k, v in r[10].items()}
    extra = [[c, g['w'], g['h'], '!'.join(g['s']), 0, 0, 0, 0, [seat.get(x, x) for x in g['p']], ''.join(map(str, g['o'])), 0, '', f'《说文》里没有这个字，是今天照{"".join(f"「{x}」" for x in dict.fromkeys(g["p"]))}的小篆拼出来的。', 0, '', 4, 0, ''] for c, g in made.items()]
    data = {'built': date.today().isoformat(), 'strokeRefs': used_strokes,
            'fields': ['字', '宽', '高', '笔画', 'x', 'y', '常用', '最终用在几个字里', '部件', '每笔归第几个部件', '再分', '故事', '说文', '放大多少才写成字', '字形编号', '拆法来源：0 说文 1 字库人工 2 众人 3 订正 4 今人拼合', '分色的差距×100', '字形.json 里的每一段画在第几笔上'],
            'river': [排布.LONG, round(排布.TILT, 5), 排布.BEND], 'zones': sky['zones'], 'zone': ''.join(str(排布.ORDER.index(sky['kind'][h])) for h in sky['home']), 'heads': [at[b] for b, n in size.items() if n >= HEAD and b in at],
            'stats': 排布.量(chars, kids, sky['xy'], sky['home'], ranks), 'table': table, 'start': [at[c] for c in START], 'unlock': order, 'simp': simp, 'note': note, 'chars': rows, 'made': extra}
    js = 'window.UNIVERSE = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n'
    new = HERE / '数据.js.新'                             # 先写在旁边再换名：后台一边发网页一边重建时，不会有人读到半个文件
    new.write_text(js, encoding='utf-8')
    os.replace(new, HERE / '数据.js')
    (HERE/'笔段采用.json').write_text(json.dumps(stroke_log, ensure_ascii=False, indent=2), encoding='utf8')
    print(f'字 {len(chars)}；基本构件 {sum(len(v) for _, v in table)}，没归类的：{"".join(lost) or "无"}，没写故事的：{"".join(chars[i] for _, v in table for i in v if chars[i] not in story) or "无"}')
    print(f'故事 {sum(1 for r in rows if r[11])}（没有用上的：{"".join(c for c in story if c not in at) or "无"}），原文 {sum(1 for r in rows if r[12])}')
    print(f'合字：解锁 {len(order)} 个构件，最多能合出 {reach} 个字；简体和异写 {len(simp)}，今字 {len(note)}；数据.js {len(js.encode()) / 1e6:.1f} MB')
    print(f'《说文》没有、照部件拼的 {len(made)} 个字；拼不成的：{"、".join(bad) or "无"}')
    print('排布量下来', data['stats'])
    print('远看写得最大的', ''.join(chars[i] for i in data['heads']))


if __name__ == '__main__':
    main()
