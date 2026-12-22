"""维护 0-字库/目录.csv：每张原图一行。

用法：
  python 工具/初始化/建目录.py                  重算派生列（宽高、频序、有没有说文字头和骨架图），检查目录与 zip 一致
  python 工具/初始化/建目录.py --加入 新原图文件夹   把文件夹里按原名命名的 PNG（如 13118_松_Z_說文‧木部.png）
                                                 改成代号加进 0-字库/原始字形.zip，并在目录里加行

原图打包在 0-字库/原始字形.zip 里，成员名是字形代号（S13118.png）。代号的规则见 xzlib.glyph_code：
說文来源 S+原编号，小篆来源 X+原编号。原来的文件名记在 original 列，char、source、bu 也从原名里取，
所以目录.csv 是代号与字的唯一对照，不要删行。

列：glyph（字形代号）、char、source（說文 / 小篆）、bu（《说文》部，小篆来源为空）、
width、height（原图像素）、rank500、rank2000（在常用字候选表里的频序，不在表里为空）、
shuowen（《说文》解析里有没有这个字头：1/0）、skeleton（2-字形 里有没有骨架图：1/0）、original（原图原来的文件名）。
"""
import csv
import gzip
import struct
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import xzlib as X  # noqa: E402

FIELDS = ['glyph', 'char', 'source', 'bu', 'width', 'height', 'rank500', 'rank2000', 'shuowen', 'skeleton', 'original']


def png_size(data):
    return struct.unpack('>II', data[16:24])


def row_from_original(original):
    m = X.ORIGINAL_NAME.match(original)
    tag = m.group(3)
    return {'glyph': X.glyph_code(original), 'char': m.group(2),
            'source': '說文' if tag.startswith('說文') else tag,
            'bu': tag.split('‧')[1][:-1] if '‧' in tag else '', 'original': original}


def add_images(folder, rows):
    """把按原名命名的 PNG 改成代号，追加进 zip。"""
    have = {r['glyph'] for r in rows}
    new = []
    for p in sorted(Path(folder).glob('*.png')):
        if not X.ORIGINAL_NAME.match(p.stem):
            print('跳过（文件名不是原图格式）：', p.name)
            continue
        r = row_from_original(p.stem)
        if r['glyph'] in have:
            print('已有，跳过：', p.name, '→', r['glyph'])
            continue
        new.append((p, r))
    with zipfile.ZipFile(X.F_IMG, 'a', zipfile.ZIP_STORED) as z:
        for p, r in new:
            z.write(p, r['glyph'] + '.png')
            rows.append(r)
            have.add(r['glyph'])
    print('加入', len(new), '张原图')


def main():
    with open(X.F_CATALOG, encoding='utf-8') as fh:
        rows = list(csv.DictReader(fh))
    if '--加入' in sys.argv:
        add_images(sys.argv[sys.argv.index('--加入') + 1], rows)

    ranks = {}
    for n in ('500', '2000'):
        for t in X.load_json(X.D_LIB / '字表' / f'常用{n}字.json')['targets']:
            if t.get('glyphId'):
                ranks.setdefault(t['glyphId'], {})[n] = t['rank']
    heads = {e['char'] for e in X.load_json(X.F_SW)}
    skel = set()
    with gzip.open(X.F_SKEL, 'rt', encoding='utf-8') as fh:
        for line in fh:
            skel.add(line.split('"', 4)[3])

    with zipfile.ZipFile(X.F_IMG) as z:
        members = {n[:-4] for n in z.namelist() if n.endswith('.png')}
        for r in rows:
            g = r['glyph']
            if g not in members:
                print('目录里有、zip 里没有：', g)
                continue
            with z.open(g + '.png') as fh:
                r['width'], r['height'] = png_size(fh.read(24))
            r['rank500'] = ranks.get(g, {}).get('500', '')
            r['rank2000'] = ranks.get(g, {}).get('2000', '')
            r['shuowen'] = int(r['char'] in heads)
            r['skeleton'] = int(g in skel)
    extra = members - {r['glyph'] for r in rows}
    for g in sorted(extra):
        print('zip 里有、目录里没有：', g)

    rows.sort(key=lambda r: r['glyph'][1:] + r['glyph'][0])
    with open(X.F_CATALOG, 'w', encoding='utf-8', newline='') as fh:
        wr = csv.DictWriter(fh, fieldnames=FIELDS)
        wr.writeheader()
        wr.writerows(rows)
    print('目录', len(rows), '行；常用500', sum(1 for r in rows if r['rank500'] != ''),
          '；有骨架', sum(int(r['skeleton']) for r in rows), '；有说文字头', sum(int(r['shuowen']) for r in rows))


if __name__ == '__main__':
    main()
