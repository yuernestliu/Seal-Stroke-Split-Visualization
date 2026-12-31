"""逐层拆分：每个字由哪几个部件构成，写成 拆分.json，供 字形.mjs（分笔画）、写法.mjs（拼字）和 构建.py（出页面数据）用。

用法：python 网页/汉字银河/拆分.py          只用标准库，两三秒

一个字怎样拆，依次看：
  1. 小篆字库的 5-拆字 里人工改过的记录（状态不是「自动」的；经 6-分析/字表.json 读）
  2. 本文件夹的 众人校正.txt：玩的人寄来、经整理的人采纳的（由 意见箱 的管理页写入，也可以手改）
  3. 本文件夹的 拆分订正.txt
  4. 《说文》的解析（1-说文，已叠上勘误）。程序初稿也是照它推的
每一段笔画归第几个部件，由 字形.mjs 算；算错的写在 众人校正.txt、拆分订正.txt、分色订正.txt 里，前面的优先。
拆到《说文》不再分的象形、指事字为止，这些就是页面上的「基本构件」。

「甲→乙」这样的行（也在 拆分订正.txt 里）说的是：甲只是乙的另一种写法，算成一个字，写作乙。
「甲←乙」说的是：字库里甲的图记在乙名下，拿来给甲用。
部件的记法：
  木       一个字，有自己的小篆
  難省     只写了「難」的一部分（省形、省声）
  *兩乳    字里画出来的一笔，不是独立的字
"""
import collections
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
sys.dont_write_bytecode = True
import 字库  # noqa: E402

FIRE = {'熒', '榮', '營', '勞'}          # 「熒省」指上面的 𤇾：两个火加一个冖
弃形 = set('佐劉希丽㡭𠁁𩰬㓹㝵杂㞑彬䏈冋㐰弍丣睆𡰥杀卝廩𡙳岳炗𠔾')     # 字库里这几张图是楷书，或者画的是另一个字：不用它，改用它在别的字里的样子
借 = {'畾': '儡', '㡭': '斷', '眘': '尞', '炗': '庶', '𠔾': '冬', '岳': '𩓥'}              # 自己没有图、又常用的部件：从这个字里裁出来（裁哪一块写在 字形.mjs 的 借形 里）
例外 = {('婞', '幸')}                    # 婞 从的是「幸運」的幸，其余从「幸」的都是 㚔（手铐）


def 读表(name):
    """拆分订正.txt、众人校正.txt 和 分色订正.txt 用同一种写法，一行一件事：
    字=部件 部件            怎样拆；等号后面空着，表示不能再拆
    字=部件 部件 @编号:归属   连每一笔归第几个部件也写明（编号是字形编号，归属一位数字管一笔）
    字@编号:归属            拆法照旧，只写明每一笔归谁
    甲→乙                  甲是乙的另一种写法
    甲←乙                  甲的图在字库里记在乙名下
    """
    out, same, own, pic, p = {}, {}, {}, {}, HERE / name
    for line in p.read_text(encoding='utf-8').splitlines() if p.is_file() else []:
        if line.startswith('#') or not line.strip():
            continue
        if '→' in line:
            a, b = line.split('→', 1)
            same.update(dict.fromkeys(a.split(), b.strip()))
            continue
        if '←' in line:
            a, b = line.split('←', 1)
            pic[a.strip()] = b.strip()
            continue
        head, _, o = line.partition('@')
        c, eq, v = head.partition('=')
        c = c.strip()
        if eq:
            out[c] = v.split()
            own.pop(c, None)
        if o.strip():
            own[c] = o.split()[0]
    return out, same, own, pic


def main():
    sw, rows = 字库.说文(), 字库.目录表()
    (fix, same, tint, pic), (crowd, _, own, _) = 读表('拆分订正.txt'), 读表('众人校正.txt')
    own = {**{c: o for c, o in tint.items() if c not in crowd}, **own}      # 众人的拆法换掉了订正的，订正里的分色也就不算了
    hued, _, hue, _ = 读表('分色订正.txt')
    head = {b: a for a, b in same.items() if b not in sw and a in sw}      # 于 的解释在《说文》里写在「亏」下面
    glyph = {}
    for r in rows:                                   # 同一个字有两张原图时取《说文》的
        if r['skeleton'] == '1' and r['char'] not in 弃形 and r['char'] not in same and (r['char'] not in glyph or r['source'] == '說文'):
            glyph[r['char']] = r['glyph']
    glyph.update({a: glyph[b] for a, b in pic.items() if b in glyph})
    for c, src in 借.items():
        glyph.setdefault(c, glyph[src])
    info = {r['glyph']: r for r in rows}
    manual = {}
    for t in 字库.分析('字表.json').values():
        if t['status'] != 'auto':
            manual[t['char']] = [p['component'] for p in t['parts'] if p['component'] != '其余']

    def ok(x):
        return len(x) == 1 and ord(x) > 0x2E7F and x not in '（）！｜' and not 0x2FF0 <= ord(x) <= 0x2FFF

    def one(c, x):                                   # 部件换成它通行的写法
        b, tail = (x[0], x[1:]) if x[0] != '*' else (x, '')
        return x if (c, x) in 例外 else same.get(b, b) + tail

    def split(c):
        return [one(c, x) for x in read(c)]

    def read(c):
        if c in manual:
            return manual[c]
        if c in crowd:
            return crowd[c]
        if c in fix:
            return fix[c]
        es = sw.get(c) or sw.get(head.get(c))
        if not es:
            return []
        e = es[0]
        out, child = [], '-{儿}-' in e['text']
        for x in e['semantic'] + [p for p in e['phonetic'] if p not in e['semantic']]:
            if x == '-' and child:
                x = '儿'
            if x == c or not ok(x):
                continue
            if x in e['sheng'] or f'{x}省' in e['text']:
                out.append('𤇾' if x in FIRE else x + '省')
            else:
                out += [x] * min(6, e['count'].get(x, 1))
        if len(out) == 1:                            # 只读出一个部件：是独体就不拆，不是就把剩下的笔画留作一份
            if e['kind'] == '象形' or re.search(r'象形|象.{1,6}之形|从[到反]', e['text']):
                return []
            m = re.search(r'([其者也從之止])聲', e['text'])        # 这几个字也当虚词用，程序常漏读
            out.append(m[1] if m and m[1] != c else '*')
        return out

    # 《说文》字头、常用字，和订正表里写了的字（年、學等的字头在原文里写成别的样子）
    todo = [same.get(c, c) for c in sw if same.get(c, c) in glyph] + [r['char'] for r in rows if r['rank2000'] and r['char'] in glyph] + [c for c in [*fix, *crowd, *借] if c in glyph] + [t['char'] for t in 字库.分析('字表.json').values()]
    parts, seen = {}, set()
    while todo:
        c = todo.pop()
        if c in seen:
            continue
        seen.add(c)
        p = split(c)
        if p:
            parts[c] = p
            todo += [x for x in p if len(x) == 1]

    def loop(c, path):                               # 甲从乙、乙又从甲：在后一处停下
        for x in list(parts.get(c, [])):
            if x in path:
                parts.pop(c, None)
                return
            loop(x, path | {x})
    for c in list(parts):
        loop(c, {c})

    fits = {c for c in hue if c in hued and [one(c, x) for x in hued[c]] == parts.get(c) and hue[c].split(':')[0] == glyph.get(c)}      # 拆法或图后来换过的，原先的分色也不算了
    own = {**{c: hue[c] for c in fits}, **own}
    heads = [c for c in sorted(seen) if c in glyph]
    used = collections.Counter(x for c in parts for x in set(parts[c]) if len(x) == 1)
    need = {c for c in seen if c in glyph}
    out = {'glyph': {c: glyph[c] for c in sorted(need)}, 'parts': {c: parts[c] for c in sorted(parts)}, 'same': same, 'head': head,
           'from': {c: 1 if c in manual else 2 if c in crowd else 3 for c in sorted(need) if c in manual or c in crowd or c in fix}, 'own': {c: o for c, o in own.items() if c in parts and c not in manual}}      # 来源：1 字库人工 2 众人 3 订正，没写的是《说文》解析
    (HERE / '拆分.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    depth = {}

    def dep(c):
        if c not in depth:
            depth[c] = 1 + max((dep(x) for x in parts[c]), default=0) if c in parts else 0
        return depth[c]
    print(f'字形 {len(need)}，会拆的 {len(parts)}，《说文》字头 {len(heads)}；层数', dict(sorted(collections.Counter(dep(c) for c in heads).items())))
    base = [c for c, n in used.most_common() if c not in parts]
    print(f'基本构件 {len(base)}：', ' '.join(f'{c}{used[c]}' for c in base[:400]))
    if set(hue) - fits:
        print('分色订正.txt 里用不上的行（拆法或图换过了）', ''.join(sorted(set(hue) - fits)))
    print('没有字形的部件', ' '.join(f'{c}{n}' for c, n in used.most_common() if c not in glyph))


if __name__ == '__main__':
    main()
