"""把骨架图叠在放大的原图上，标出节点和边编号，供人工核对。

用法：python render_review.py <原图目录> <图目录> <输出PNG> 字1 字2 ...
"""
import json, os, sys
from PIL import Image, ImageDraw

S = 7
PALETTE = [(220, 60, 50), (40, 120, 220), (30, 160, 80), (200, 120, 20), (150, 60, 200),
           (0, 150, 160), (200, 40, 140), (110, 110, 30), (90, 90, 90), (230, 90, 0),
           (60, 60, 200), (0, 120, 60), (170, 30, 30), (30, 30, 140), (120, 60, 0), (80, 0, 120)]


def tile(src, gdir, c):
    g = json.load(open(os.path.join(gdir, f'{c}.graph.json'), encoding='utf8'))
    f = [x for x in os.listdir(src) if x.split('_')[1] == c][0]
    im = Image.open(os.path.join(src, f)).convert('L').point(lambda v: 255 - (255 - v) // 4)
    W, H = im.width * S, im.height * S
    canvas = Image.new('RGB', (W + 20, H + 40), 'white')
    canvas.paste(im.resize((W, H), Image.NEAREST).convert('RGB'), (10, 10))
    d = ImageDraw.Draw(canvas)
    sh = lambda p: (10 + (p[0] + 0.5) * S, 10 + (p[1] + 0.5) * S)
    for i, e in enumerate(g['edges']):
        col = PALETTE[i % len(PALETTE)]
        pts = [sh(p) for p in e['points']]
        d.line(pts, fill=col, width=3)
        m = pts[len(pts) // 2]
        d.text((m[0] + 4, m[1] - 6), e['id'], fill=col)
    for n in g['nodes']:
        x, y = sh((n['x'], n['y']))
        r = 5
        d.ellipse([x - r, y - r, x + r, y + r], outline='black', fill='yellow' if n['degree'] >= 3 else 'white')
        d.text((x + 6, y + 2), n['id'], fill='black')
    d.text((10, H + 18), f"{c}  {g['glyphId']}", fill='black')
    return canvas


def main():
    src, gdir, out = sys.argv[1:4]
    tiles = [tile(src, gdir, c) for c in sys.argv[4:]]
    W = sum(t.width for t in tiles); H = max(t.height for t in tiles)
    sheet = Image.new('RGB', (W, H), 'white'); x = 0
    for t in tiles:
        sheet.paste(t, (x, 0)); x += t.width
    sheet.save(out)


if __name__ == '__main__':
    main()
