"""迁移（2026-12-21 已在本仓库跑过；再跑不会重复改动）：字形和部件的文件名改用代号，文件多的只读文件夹打包成 zip。

在真实仓库里重做迁移时，按 docs/旧仓库迁移.md 的步骤，在其余文件都搬好之后跑一次：
  python 工具/初始化/改名打包.py
每一步只处理还用原名的部分，已经是代号、已经打包的就跳过，所以跑两次与跑一次结果相同。

做了什么：
  1. 数据文件（json、jsonl、js、html、svg、csv，目录.csv 除外）里，原图文件名换成字形代号，
     指向原图和处理批次的路径改成穿过 zip 的写法。文档和代码不动。
  2. 骨架图的 glyphId 换成代号（边编号不动）。
  3. 文件名、文件夹名里的原图文件名换成代号；4-部件 的文件改名为部件代号（U+6728.json）。
  4. 目录.csv 的 glyph 列换成代号，加 original 列记原名。
  5. 打包：0-字库/原始字形/ → 原始字形.zip；2-字形/处理批次/ 下两批、2-字形/标准字库/ 各打包成 zip。
     标准字库的 README 移到包外，改名为 标准字库.md。字形组逐字维护的 清理笔段 不打包。

字形代号：說文来源 S+原编号，小篆来源 X+原编号。部件代号：Unicode 码位，多字名用 _ 连接。
"""
import csv, gzip, json, os, re, shutil, sys, zipfile
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = {'.json', '.jsonl', '.js', '.html', '.svg', '.csv'}   # 只改数据文件；文档和代码里的原名是有意写的例子，不动
SKIP = {ROOT / '1-说文' / '原文'}

ORIGINAL = re.compile(r'^(\d{5})_(.+)_Z_(小篆|說文‧.+部)$')


def code_of(name):
    m = ORIGINAL.match(name)
    return ('X' if m.group(3) == '小篆' else 'S') + m.group(1)


# 原名 → 代号：取自还没打包的原图文件名，以及目录里记下的原名
old2code = {}
D_IMG = ROOT / '0-字库' / '原始字形'
if D_IMG.is_dir():
    for p in D_IMG.glob('*.png'):
        if ORIGINAL.match(p.stem):
            old2code[p.stem] = code_of(p.stem)
F_CAT = ROOT / '0-字库' / '目录.csv'
rows = list(csv.DictReader(open(F_CAT, encoding='utf-8'))) if F_CAT.exists() else []
for r in rows:
    name = r.get('original') or r['glyph']
    if ORIGINAL.match(name):
        old2code[name] = code_of(name)
assert len(set(old2code.values())) == len(old2code), '代号重复'
print('原名与代号对照', len(old2code))

ID = re.compile(r'(?<!\d)\d{5}_[^_\s"\'/<>]{1,2}_Z_(?:小篆|說文‧[^\s"\'/<>,.;:)_]{1,4}?部)')
miss = defaultdict(int)


def recode(s):
    def f(m):
        o = m.group(0)
        if o in old2code:
            return old2code[o]
        miss[o] += 1
        return o
    return ID.sub(f, s)


PATHS = [('0-字库/原始字形/', '0-字库/原始字形.zip/'),
         ('2-字形/处理批次/current-167/', '2-字形/处理批次/current-167.zip/'),
         ('2-字形/处理批次/334-500/', '2-字形/处理批次/334-500.zip/'),
         ('2-字形/标准字库/', '2-字形/标准字库.zip/')]

# 1. 文本内容
nfile = nchg = 0
for dp, dns, fns in os.walk(ROOT):
    d = Path(dp)
    if any(d == s or s in d.parents for s in SKIP) or d.name == '原始字形':
        dns[:] = []
        continue
    for fn in fns:
        p = d / fn
        if p.suffix not in DATA or p == F_CAT:
            continue
        s = p.read_text(encoding='utf-8')
        t = recode(s)
        for a, b in PATHS:
            t = t.replace(a, b)
        nfile += 1
        if t != s:
            p.write_text(t, encoding='utf-8')
            nchg += 1
print('文本文件', nfile, '改了', nchg)

# 2. 骨架图
f = ROOT / '2-字形/骨架图.jsonl.gz'
with gzip.open(f, 'rt', encoding='utf-8') as fh:
    lines = fh.readlines()
out = []
for line in lines:
    gid = line.split('"', 4)[3]
    out.append(line.replace(f'"glyphId":"{gid}"', f'"glyphId":"{old2code[gid]}"', 1) if gid in old2code else line)
if out != lines:
    with gzip.open(str(f) + '.tmp', 'wt', encoding='utf-8') as fh:
        fh.writelines(out)
    os.replace(str(f) + '.tmp', f)
    print('骨架图换成代号', len(out), '行')

# 3. 文件名、文件夹名（自下而上）
nren = 0
for dp, dns, fns in os.walk(ROOT, topdown=False):
    for n in fns + dns:
        m = recode(n)
        if m != n:
            os.rename(os.path.join(dp, n), os.path.join(dp, m))
            nren += 1
print('改名', nren)

# 4. 部件文件
def comp_code(name):
    return '_'.join(f'U+{ord(c):04X}' for c in name)

ncomp = 0
for p in sorted((ROOT / '4-部件').glob('*.json')):
    if p.name.startswith('U+'):
        continue
    c = json.loads(p.read_text(encoding='utf-8'))['component']
    assert p.stem == c, p
    p.rename(p.with_name(comp_code(c) + '.json'))
    ncomp += 1
print('部件改名', ncomp)

# 5. 目录：glyph 列换成代号，加 original 列（已经有 original 列就不动）
if rows and 'original' not in rows[0]:
    for r in rows:
        r['original'] = r['glyph']
        r['glyph'] = old2code[r['glyph']]
    with open(F_CAT, 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print('目录.csv 换成代号')

# 6. 打包（文件夹还在才打包）。用 工具/打包.py 的确定打包：同样的内容总得到同样的字节。
sys.path.insert(0, str(ROOT / '工具'))
import 打包  # noqa: E402

codes = set(old2code.values())
src = ROOT / '0-字库/原始字形'
if src.is_dir():
    for p in sorted(src.iterdir()):
        if p.suffix == '.png' and p.stem not in codes:     # 文件名不是字形代号的（那张与 S00468 重复的图）不收
            print('不打包：', p.name)
            p.unlink()
    print('原始字形.zip', 打包.pack(src))
    shutil.rmtree(src)

for rel in ('2-字形/处理批次/current-167', '2-字形/处理批次/334-500', '2-字形/标准字库'):
    d = ROOT / rel
    if not d.is_dir():
        continue
    readme, outside = d / 'README.md', d.with_name(d.name + '.md')
    if '处理批次' not in rel and readme.exists() and not outside.exists():
        readme.rename(outside)                              # 说明放在包外面（标准字库.md），不用解包就能读
    print(rel + '.zip', 打包.pack(d))
    shutil.rmtree(d)

print('没对上的旧编号', dict(miss))
