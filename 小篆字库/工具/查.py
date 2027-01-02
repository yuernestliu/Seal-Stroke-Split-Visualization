"""字和代号互查：文件名都用代号，这个命令告诉你某个字的文件在哪里。

用法：
  python 工具/查.py 松            松 的字形代号、原图、拆字文件，以及 松 作部件时的文件
  python 工具/查.py S13118        这个字形代号是哪个字
  python 工具/查.py U+516C        这个部件代号是哪个部件
  python 工具/查.py 松 柏 公       一次查几个

字形代号：說文来源 S+原编号，小篆来源 X+原编号（原图原来的文件名记在 0-字库-[冻结]/目录.csv 的 original 列）。
部件代号：部件名的 Unicode 码位。
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import xzlib as X  # noqa: E402

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')


def rel(p):
    return p.relative_to(X.ROOT).as_posix()


def show_glyph(r):
    g = r['glyph']
    where = f"{r['source']}‧{r['bu']}部" if r['bu'] else r['source']
    chai = X.chai_path(g)
    print(f"  字形 {g}  {r['char']}  {where}  {r['width']}×{r['height']}  原名 {r['original']}")
    print(f"       原图 0-字库-[冻结]/原始字形.zip 里的 {g}.png；拆字 {rel(chai) if chai.exists() else '（还没有）'}")


def show_comp(name):
    p = X.comp_path(name)
    if p.exists():
        c = X.load_json(p)
        forms = '、'.join(f['id'] + ('★' if f.get('standard') else '') for f in c.get('forms', []))
        print(f"  部件 {name}  {rel(p)}  写法 {forms}")


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return
    catalog = X.load_catalog()
    by_char = {}
    for r in catalog.values():
        by_char.setdefault(r['char'], []).append(r)
    for q in sys.argv[1:]:
        print(q)
        if q in catalog:
            show_glyph(catalog[q])
            show_comp(catalog[q]['char'])
        elif q.upper().startswith('U+'):
            try:
                name = X.comp_name(q.upper())
            except ValueError:
                print('  不是部件代号')
                continue
            print(f'  部件代号 {q} 是「{name}」')
            show_comp(name)
            for r in by_char.get(name, []):
                show_glyph(r)
        else:
            for r in by_char.get(q, []):
                show_glyph(r)
            show_comp(q)
            if q not in by_char and not X.comp_path(q).exists():
                print('  字库和部件库里都没有')


if __name__ == '__main__':
    main()
