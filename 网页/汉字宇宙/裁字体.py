"""把思源宋体裁到汉字宇宙用得到的字，内嵌成 网页/汉字宇宙/字体.css，生僻字在任何电脑上都能显示。

用法：python 网页/汉字宇宙/裁字体.py 原字体文件夹

字库里新增了字、或者改了页面文字以后才需要重跑；不重跑也能用，缺的字会退回系统字体。
原字体文件夹里要有（都可以免费下载，不放进项目，免得文件夹太大）：
  NotoSerifSC-Regular.otf   思源宋体，SIL OFL 1.1。https://github.com/notofonts/noto-cjk/tree/main/Serif/SubsetOTF/SC
  Jigmo.ttf Jigmo2.ttf Jigmo3.ttf   字雲，CC0 公有领域，补思源宋体没有的扩展区汉字。https://kamichikoichi.github.io/jigmo/
需要 pip install fonttools brotli。
"""
import base64
import io
import json
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

HERE = Path(__file__).resolve().parent
页面 = ['index.html', '宇宙.js', '星空.js', '宇宙.css']


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = Path(sys.argv[1])
    js = (HERE / '数据.js').read_text(encoding='utf-8')
    uni = json.loads(js[js.index('{'):js.rindex(';')])
    need = {c for r in uni['chars'] + uni['comps'] for c in r[0]} | {c for r in uni['chars'] for c in r[8]}
    for name in 页面:                                    # 页面文字：去掉注释再取，免得把说明里的字也带上
        t = (HERE / name).read_text(encoding='utf-8')
        t = re.sub(r'/\*.*?\*/|<!--.*?-->', '', t, flags=re.S)
        need |= set(re.sub(r'(?<![:"\'])//.*', '', t))
    need |= {chr(i) for i in range(0x20, 0x7f)} | set('，。、；：？！「」『』（）《》〈〉…—·‧“”‘’　')
    need = {ord(c) for c in need if ord(c) >= 0x20}

    out, left = [], need
    for name in ['NotoSerifSC-Regular.otf', 'Jigmo.ttf', 'Jigmo2.ttf', 'Jigmo3.ttf']:
        if not left:
            break
        font = TTFont(src / name, lazy=True)
        take = left & set(font.getBestCmap())
        if not take:
            continue
        opt = subset.Options(flavor='woff2', layout_features=[], hinting=False, name_IDs=[0, 13, 14], notdef_outline=False, desubroutinize=False)
        s = subset.Subsetter(opt)
        s.populate(unicodes=take)
        s.subset(font)
        font.flavor = 'woff2'
        buf = io.BytesIO()
        font.save(buf)
        left = left - take
        rng = ''
        if out:                                          # 补字的字体只管它那几个字
            rng = 'unicode-range:' + ','.join(f'U+{c:X}' for c in sorted(take)) + ';'
        out.append(f'@font-face{{font-family:"字宙宋";font-weight:400;font-display:block;{rng}src:url(data:font/woff2;base64,{base64.b64encode(buf.getvalue()).decode()}) format("woff2")}}')
        print(f'{name}：{len(take)} 字，{len(buf.getvalue()) // 1024} KB')
    note = ('/* 由 裁字体.py 生成，不要手改。字宙宋 = 思源宋体 Noto Serif SC（© Adobe，SIL Open Font License 1.1，https://openfontlicense.org ）的子集，\n'
            '   缺字由 Jigmo 字雲（Kamichi Koichi，CC0 1.0）补。 */\n')
    (HERE / '字体.css').write_text(note + '\n'.join(out) + '\n', encoding='utf-8')
    print(f'字体.css {(HERE / "字体.css").stat().st_size // 1024} KB；两种字体都没有的 {len(left)} 个：{"".join(map(chr, sorted(left)))[:60]}')


if __name__ == '__main__':
    main()
