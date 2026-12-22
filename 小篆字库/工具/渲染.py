"""把字的标准写法画出来：生成核对页（HTML），或逐字导出 SVG。

用法：
  python 工具/渲染.py 松 桂 柏                 指定的字（也可写字形ID）
  python 工具/渲染.py --部 木 --状态 auto       某部、某状态的全部字
  python 工具/渲染.py --最差 60                 偏差最大的 60 个字（读 6-分析/字表.json，先跑 生成分析.py）
  python 工具/渲染.py 松 --输出 核对/松.html    指定输出文件（默认 6-分析/核对.html）
  python 工具/渲染.py --部 木 --svg 输出目录    每个字导出一张标准写法 SVG（黑色，不带原图）

核对页每个字三幅：原图、标准写法叠在原图上、标准写法单独，下面列出部件、写法和拟合度。
核对页把原图嵌在页面里，双击打开即可，也可以单独拷给别人（原图未授权，只在团队内部传）。
"""
import base64
import html
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import xzlib as X  # noqa: E402

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')

ORIGIN_ZH = {'matched': '对上', 'variant': '变体', 'remainder': '推定', 'manual': '人工'}

CSS = """
:root{color-scheme:light dark;--bg:light-dark(#f6f4ef,#151412);--card:light-dark(#fff,#1f1d1a);--ink:light-dark(#1b1916,#ece7de);
--muted:light-dark(#77716a,#a39c91);--line:light-dark(#e2dcd2,#34302b);--accent:#b3261e;--warn:#a66a00;--ok:#2f6b3a}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 "Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif}
header{padding:28px max(4vw,16px) 8px}
h1{font:600 30px/1.1 "Noto Serif SC","Songti SC",serif;margin:0 0 6px}
header p{margin:0;color:var(--muted)}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px;padding:16px max(4vw,16px) 40px}
.g{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:12px}
.g h2{font:600 22px/1.2 "Noto Serif SC","Songti SC",serif;margin:0;display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.g h2 small{font:12px/1.4 sans-serif;color:var(--muted)}
.tri{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:10px 0}
.tri figure{margin:0;text-align:center}
.tri img,.tri svg{width:100%;height:120px;object-fit:contain;background:#fff;border-radius:4px;image-rendering:pixelated}
.tri figcaption{font-size:12px;color:var(--muted)}
ul{list-style:none;margin:0;padding:0;font-size:13px}
li{display:flex;gap:6px;align-items:center;padding:1px 0}
.chip{width:10px;height:10px;border-radius:2px;flex:none}
.o-remainder{color:var(--warn)} .o-manual{color:var(--ok)}
.fit{font-size:13px;margin-top:6px}.bad{color:var(--accent)}.mid{color:var(--warn)}.good{color:var(--ok)}
.st{font-size:12px;padding:1px 7px;border-radius:9px;background:var(--line)}
"""


def grade(v, good, bad, higher=False):
    if v is None:
        return ''
    ok = v >= good if higher else v <= good
    mid = v >= bad if higher else v <= bad
    return 'good' if ok else 'mid' if mid else 'bad'


def card(r, forms, skel, img_rel):
    W, H = r['canvas']
    sw = skel['sw'] if skel else max(W, H) / 14
    fit = X.fit_score(r, forms, skel)
    over = X.render_svg(r, forms, sw=sw, image_href=img_rel, image_opacity=0.35)
    alone = X.render_svg(r, forms, sw=sw, colored=False)
    parts = []
    for i, p in enumerate(r['parts']):
        col = X.PALETTE[i % len(X.PALETTE)]
        f = forms.get(p.get('form'))
        parts.append(
            f'<li><span class="chip" style="background:{col}"></span><b>{html.escape(p["component"])}</b>'
            f'<span>{html.escape(p.get("form") or "无写法")}{"·" + html.escape(f[1].get("name", "")) if f else ""}</span>'
            f'<span>{html.escape(p.get("role", ""))}</span>'
            f'<span class="o-{p.get("origin")}">{ORIGIN_ZH.get(p.get("origin"), "")}</span></li>')
    fit_html = ''
    if fit:
        fit_html = (f'<div class="fit">偏差 <span class="{grade(fit["dev"], 0.3, 0.5)}">{fit["dev"]:.2f}</span> 线宽 · '
                    f'覆盖 <span class="{grade(fit["cover"], 0.95, 0.85, True)}">{round(fit["cover"] * 100)}%</span></div>')
    return (f'<section class="g"><h2>{html.escape(r["char"])}<small>{html.escape(r["glyph"])}</small>'
            f'<span class="st">{X.STATUS_ZH.get(r["status"], r["status"])}</span></h2>'
            f'<div class="tri"><figure><img src="{html.escape(img_rel)}" alt="原图"><figcaption>原图</figcaption></figure>'
            f'<figure>{over}<figcaption>叠在原图上</figcaption></figure>'
            f'<figure>{alone}<figcaption>标准写法</figcaption></figure></div>'
            f'<ul>{"".join(parts)}</ul>{fit_html}</section>')


def pick(args, chai, catalog):
    names = [a for a in args if not a.startswith('--')]
    opt = {}
    i = 0
    while i < len(args):
        if args[i].startswith('--'):
            opt[args[i]] = args[i + 1] if i + 1 < len(args) and not args[i + 1].startswith('--') else True
            i += 2 if opt[args[i]] is not True else 1
        else:
            i += 1
    flags = {v for v in opt.values() if v is not True}
    names = [n for n in names if n not in flags]
    sel = []
    for n in names:
        if n in chai:
            sel.append(n)
        else:
            hit = [g for g, r in chai.items() if r['char'] == n]
            if not hit:
                print('没有拆字记录：', n)
            sel += hit
    if '--部' in opt or '--状态' in opt:
        for g, r in chai.items():
            if '--部' in opt and catalog.get(g, {}).get('bu') != opt['--部']:
                continue
            if '--状态' in opt and r['status'] != opt['--状态']:
                continue
            sel.append(g)
    if '--最差' in opt:
        table = X.load_json(X.D_ANA / '字表.json')
        ranked = sorted((t['fit']['dev'], g) for g, t in table.items() if t.get('fit'))
        sel += [g for _, g in ranked[::-1][:int(opt['--最差'])]]
    seen = set()
    return [g for g in sel if not (g in seen or seen.add(g))], opt


def main():
    catalog = X.load_catalog()
    comps = X.load_components()
    forms = X.form_index(comps)
    chai = X.load_chaizi()
    sel, opt = pick(sys.argv[1:], chai, catalog)
    if not sel:
        print(__doc__)
        sys.exit(1)
    if '--svg' in opt:
        out = Path(opt['--svg'])
        out.mkdir(parents=True, exist_ok=True)
        for g in sel:
            (out / f'{g}.svg').write_text(X.render_svg(chai[g], forms, colored=False), encoding='utf-8')
        print(f'写出 {len(sel)} 张 SVG 到 {out}')
        return
    out = Path(opt.get('--输出') or (X.D_ANA / '核对.html')).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    skel = X.load_skeletons(set(sel))
    cards = []
    for g in sel:
        rel = 'data:image/png;base64,' + base64.b64encode(X.read_image(g)).decode()   # 原图嵌进页面，页面可以单独拷走
        cards.append(card(chai[g], forms, skel.get(g), rel))
    title = f'标准写法核对（{len(sel)} 字）'
    out.write_text(
        f'<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">'
        f'<meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title>'
        f'<style>{CSS}</style></head><body><header><h1>{title}</h1>'
        f'<p>每个字三幅：原图、标准写法叠在原图上、标准写法单独。颜色对应下面列出的部件；「推定」是程序按《说文》猜的，要人看。'
        f'偏差以线宽为单位，越小越好；覆盖是原字骨架落在合成笔画附近的比例。</p></header>'
        f'<main>{"".join(cards)}</main></body></html>\n', encoding='utf-8')
    print(f'写出 {out}（{len(sel)} 字）')


if __name__ == '__main__':
    main()
