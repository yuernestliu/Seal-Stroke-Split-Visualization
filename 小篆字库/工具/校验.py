"""检查 4-部件 和 5-拆字 的格式与相互引用。提交前、合并前都跑一遍。

用法：
  python 工具/校验.py                 检查全部
  python 工具/校验.py 5-拆字/S13118.json 4-部件/U+6728.json   只检查这几个文件（引用关系仍对照全库）
  python 工具/校验.py --严格          提醒也算失败

有错误时退出码为 1，GitHub 上的检查会因此标红。
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import xzlib as X  # noqa: E402

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    strict = '--严格' in sys.argv
    only = {Path(a).resolve() for a in args} if args else None

    catalog = X.load_catalog()
    comps = X.load_components()
    forms = X.form_index(comps)
    need_skel = set()
    for c in comps.values():
        for f in c.get('forms', []):
            if (f.get('source') or {}).get('glyph'):
                need_skel.add(f['source']['glyph'])
    skel = X.load_skeletons(need_skel)

    errors, warns, n = [], [], 0
    # 文件名必须是代号：部件 U+码位.json，拆字 字形代号.json
    for p in sorted(X.D_COMP.iterdir()):
        if p.name == 'README.md':
            continue
        if not p.name.startswith('U+') or p.suffix != '.json':
            errors.append((p, '4-部件 里只放「部件代号.json」（如 U+6728.json）'))
            continue
        try:
            name = X.load_json(p).get('component', '')
        except ValueError as e:
            errors.append((p, f'不是合法的 JSON：{e}'))
            continue
        if name and p.stem != X.comp_code(name):
            errors.append((p, f'部件「{name}」的文件名应为 {X.comp_code(name)}.json'))
    for p in sorted(X.D_CHAI.iterdir()):
        if p.name != 'README.md' and (p.suffix != '.json' or p.stem not in catalog):
            errors.append((p, '5-拆字 里只放「字形代号.json」（如 S13118.json），代号要在 0-字库-[冻结]/目录.csv 里'))
    seen_ids = {}
    for name, c in comps.items():
        path = X.comp_path(name)
        for f in c.get('forms', []):
            if f.get('id') in seen_ids and seen_ids[f['id']] != name:
                errors.append((path, f'写法编号 {f["id"]} 与 {seen_ids[f["id"]]} 重复'))
            seen_ids[f.get('id')] = name
        if only and path.resolve() not in only:
            continue
        n += 1
        E, W = X.check_component(name, c, catalog, skel)
        errors += [(path, e) for e in E]
        warns += [(path, w) for w in W]

    used = set()
    for p in sorted(X.D_CHAI.glob('*.json')):
        try:
            r = X.load_json(p)
        except ValueError as e:
            errors.append((p, f'不是合法的 JSON：{e}'))
            continue
        used |= {q.get('form') for q in r.get('parts', [])}
        if only and p.resolve() not in only:
            continue
        n += 1
        E, W = X.check_chaizi(p.stem, r, catalog, forms)
        errors += [(p, e) for e in E]
        warns += [(p, w) for w in W]

    if not only:
        import 打包                                     # 文件太多的文件夹该打包：只提醒，不算错误
        for rel, k in 打包.crowded():
            warns.append((X.ROOT / rel, f'有 {k} 个文件，考虑打包：python 工具/打包.py 打包 {rel}'))
        for fid, (name, f) in forms.items():
            if fid not in used and not f.get('standard'):
                warns.append((X.comp_path(name), f'写法 {fid} 没有被任何字用到'))

    for p, m in errors:
        print('错误', p.relative_to(X.ROOT), m)
    if strict or len(warns) <= 30:
        for p, m in warns:
            print('提醒', p.relative_to(X.ROOT), m)
    else:
        print(f'（提醒共 {len(warns)} 条，加 --严格 全部列出）')
    print(f'检查了 {n} 个文件：错误 {len(errors)}，提醒 {len(warns)}')
    sys.exit(1 if errors or (strict and warns) else 0)


if __name__ == '__main__':
    main()
