"""网页读小篆字库的唯一入口。各页面的构建脚本都从这里取数据，不自己写字库的路径。

  import 字库
  字库.分析('宇宙.json')      读 小篆字库/6-分析-[自动]/宇宙.json
  字库.说文()                 《说文》逐字解析，已叠上勘误：{字: [条目…]}
  字库.文件('0-字库-[冻结]/目录.csv')  其余只读文件的路径

约定：网页只读字库，不往字库里写；不直接读 4-部件、5-拆字（要用时读 6-分析 的导出）。
原图、骨架图和《说文》解析在 6-分析 里没有导出，汉字银河 直接读它们，读法都写在这里和 字形.mjs 里。
字库默认是与「网页」并排的「小篆字库」文件夹；放在别处时，用环境变量 XZK_DIR 指过去。
"""
import csv
import json
import os
import sys
from pathlib import Path

目录 = Path(os.environ.get('XZK_DIR') or Path(__file__).resolve().parent.parent / '小篆字库')


def 文件(rel):
    if str(rel).startswith('0-字库/'):
        rel = '0-字库-[冻结]/' + str(rel).split('/', 1)[1]
    p = 目录 / rel
    if not p.is_file():
        sys.exit(f'找不到 {p}\n字库不在默认位置时，设环境变量 XZK_DIR')
    return p


def 分析(name):
    p = 目录 / '6-分析-[自动]' / name
    if not p.is_file():
        sys.exit(f'找不到 {p}\n先在小篆字库里运行：python 工具/生成分析.py；字库不在默认位置时，设环境变量 XZK_DIR')
    with open(p, encoding='utf-8') as fh:
        return json.load(fh)


def 说文():
    """与 小篆字库/工具/xzlib.py 的 load_shuowen 相同：解析.json 叠上 勘误.csv。"""
    with open(文件('1-说文/解析.json'), encoding='utf-8') as fh:
        entries = json.load(fh)
    fixes = {}
    with open(文件('1-说文/勘误.csv'), encoding='utf-8') as fh:
        for r in csv.DictReader(fh):
            if r.get('字') and r.get('字段'):
                fixes.setdefault((r['字'], r.get('部') or ''), []).append(r)
    by = {}
    for e in entries:
        for key in ((e['char'], ''), (e['char'], e['bu'])):
            for r in fixes.get(key, []):
                f, val = r['字段'], r['新值']
                if f == 'count':
                    e[f] = {k: int(n) for k, n in (x.split(':') for x in val.split())}
                elif isinstance(e.get(f), list):
                    e[f] = val.split()
                else:
                    e[f] = val
        by.setdefault(e['char'], []).append(e)
    return by


def 目录表():
    with open(文件('0-字库-[冻结]/目录.csv'), encoding='utf-8') as fh:
        return list(csv.DictReader(fh))


def 笔段参考():
    """旧字库的逐笔几何，仅用于最终展示，不改变自动骨架和拆字状态。"""
    f = 目录 / '2-字形' / '笔段核对.json'
    return json.loads(f.read_text(encoding='utf8')) if f.is_file() else {}
