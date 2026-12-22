"""网页读小篆字库的唯一入口。各页面的构建脚本都从这里取数据，不自己写字库的路径。

  import 字库
  字库.分析('宇宙.json')      读 小篆字库/6-分析/宇宙.json

约定：网页只读字库，不往字库里写；只读 6-分析 的导出，不直接读 4-部件、5-拆字。
字库默认是与「网页」并排的「小篆字库」文件夹；放在别处时，用环境变量 XZK_DIR 指过去。
"""
import json
import os
import sys
from pathlib import Path

目录 = Path(os.environ.get('XZK_DIR') or Path(__file__).resolve().parent.parent / '小篆字库')


def 分析(name):
    p = 目录 / '6-分析' / name
    if not p.is_file():
        sys.exit(f'找不到 {p}\n先在小篆字库里运行：python 工具/生成分析.py；字库不在默认位置时，设环境变量 XZK_DIR')
    with open(p, encoding='utf-8') as fh:
        return json.load(fh)
