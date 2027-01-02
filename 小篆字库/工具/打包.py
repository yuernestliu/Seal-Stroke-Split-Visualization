"""打包与解包：文件成千上万、又很少改动的文件夹存成一个 zip，搬运方便。

用法：
  python 工具/打包.py 检查                         列出文件太多、还没打包的文件夹
  python 工具/打包.py 解开 2-字形/标准字库.zip       解到同名文件夹（2-字形/标准字库/），用来修改包里的文件
  python 工具/打包.py 打包 2-字形/标准字库          把文件夹打回 zip，核对无误后删掉文件夹
  python 工具/打包.py 全部 [输出.zip]               整个仓库打成一个 zip，拷给别人或换电脑用

各工具只读 zip，不读解开的文件夹：改完要「打包」才生效。解开的文件夹写在 .gitignore 里，不会被误提交。
打出来的 zip 是确定的：同样的内容总得到同样的字节（文件按路径排序，时间戳固定），
所以解开、不改、再打包，git 看不到任何变化。PNG 不再压缩（本来就压过），其余文件用 deflate。

4-部件、5-拆字、2-字形/清理笔段、3-笔画-[暂缓]/1-单字 不打包：每个人只改自己认领的那几个文件，git 才能逐个文件合并；
打成一个包，任何一次保存都会改动整个包，两个人同时工作就一定冲突。
"""
import os
import shutil
import sys
import zipfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIMIT = 500                                    # 一个文件夹（连同子文件夹）超过这么多文件，就该考虑打包
# 逐个文件编辑、靠 git 合并的，不打包：拆字、部件、字形组的逐字清理笔段、笔画组的逐字笔画记录
KEEP_LOOSE = {'4-部件', '5-拆字', '2-字形/清理笔段', '3-笔画-[暂缓]/1-单字', '.git'}
FIXED_TIME = (1980, 1, 1, 0, 0, 0)

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')


def pack(folder, zpath=None):
    """文件夹 → 确定的 zip。返回写入的文件数。"""
    folder = Path(folder)
    zpath = Path(zpath) if zpath else folder.with_name(folder.name + '.zip')
    files = sorted((p for p in folder.rglob('*') if p.is_file() and '__pycache__' not in p.parts),
                   key=lambda p: p.relative_to(folder).as_posix())
    tmp = zpath.with_name(zpath.name + '.tmp')
    with zipfile.ZipFile(tmp, 'w') as z:
        for p in files:
            info = zipfile.ZipInfo(p.relative_to(folder).as_posix(), FIXED_TIME)
            info.external_attr = 0o644 << 16
            if p.suffix.lower() == '.png':
                info.compress_type = zipfile.ZIP_STORED
                z.writestr(info, p.read_bytes())
            else:
                info.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(info, p.read_bytes(), compresslevel=6)
    os.replace(tmp, zpath)
    return len(files)


def repack(zpath):
    """把已有的 zip 按确定的方式重写一遍（内容不变）。"""
    zpath = Path(zpath)
    with zipfile.ZipFile(zpath) as src:
        items = sorted((i.filename, src.read(i)) for i in src.infolist() if not i.is_dir())
    tmp = zpath.with_name(zpath.name + '.tmp')
    with zipfile.ZipFile(tmp, 'w') as z:
        for name, data in items:
            info = zipfile.ZipInfo(name, FIXED_TIME)
            info.external_attr = 0o644 << 16
            if name.lower().endswith('.png'):
                info.compress_type = zipfile.ZIP_STORED
                z.writestr(info, data)
            else:
                info.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(info, data, compresslevel=6)
    os.replace(tmp, zpath)
    return len(items)


def same_content(folder, zpath):
    folder, ok = Path(folder), True
    with zipfile.ZipFile(zpath) as z:
        names = set(z.namelist())
        files = {p.relative_to(folder).as_posix(): p for p in folder.rglob('*')
                 if p.is_file() and '__pycache__' not in p.parts}
        if names != set(files):
            return False
        for n, p in files.items():
            ok &= z.read(n) == p.read_bytes()
    return ok


def unpack(zpath):
    zpath = Path(zpath)
    folder = zpath.with_suffix('')
    if folder.exists():
        sys.exit(f'{folder} 已经存在：先把它打包回去或删掉，再解开')
    with zipfile.ZipFile(zpath) as z:
        z.extractall(folder)
    print(f'解开到 {folder.relative_to(ROOT)}（{sum(1 for p in folder.rglob("*") if p.is_file())} 个文件）。'
          f'改完运行：python 工具/打包.py 打包 {folder.relative_to(ROOT).as_posix()}')


def count_files(d):
    return sum(1 for p in d.rglob('*') if p.is_file() and '__pycache__' not in p.parts)


def crowded(limit=LIMIT):
    """文件太多、又不在例外里的文件夹：[(相对路径, 文件数)]。只报最上面的一层。"""
    out = []

    def walk(d):
        for sub in sorted(p for p in d.iterdir() if p.is_dir()):
            rel = sub.relative_to(ROOT).as_posix()
            if rel in KEEP_LOOSE or sub.name in ('__pycache__', '.git'):
                continue
            n = count_files(sub)
            if n > limit:
                deeper = [c for c in sub.iterdir() if c.is_dir() and count_files(c) > limit]
                if deeper:
                    walk(sub)
                else:
                    out.append((rel, n))
    walk(ROOT)
    return out


def pack_all(out):
    out = Path(out).resolve()
    n = 0
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for p in sorted(ROOT.rglob('*')):
            if p.is_file() and '__pycache__' not in p.parts and p != out:
                z.write(p, (Path(ROOT.name) / p.relative_to(ROOT)).as_posix())
                n += 1
    print(f'整个仓库 {n} 个文件 → {out}（{out.stat().st_size / 1e6:.1f} MB）')


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == '检查':
        bad = crowded()
        for rel, n in bad:
            print(f'{rel}：{n} 个文件，考虑打包（python 工具/打包.py 打包 {rel}）')
        print('没有需要打包的文件夹' if not bad else f'共 {len(bad)} 个')
        for rel in sorted(KEEP_LOOSE - {'.git'}):
            if (ROOT / rel).is_dir():
                print(f'（{rel}：{count_files(ROOT / rel)} 个文件，逐个编辑，按约定不打包）')
    elif cmd == '解开':
        unpack(ROOT / args[0])
    elif cmd == '打包':
        folder = (ROOT / args[0].rstrip('/')).resolve()
        zpath = folder.with_name(folder.name + '.zip')
        n = pack(folder, zpath)
        if not same_content(folder, zpath):
            sys.exit('打包后核对不一致，文件夹保留没删')
        shutil.rmtree(folder)
        print(f'{n} 个文件 → {zpath.relative_to(ROOT)}，核对一致，文件夹已删除')
    elif cmd == '全部':
        pack_all(args[0] if args else ROOT.parent / f'{ROOT.name}-{date.today().isoformat()}.zip')
    else:
        print(__doc__)


if __name__ == '__main__':
    main()
