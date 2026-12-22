"""画出匹配结果：每格是原图（放大）叠骨架，边按构件着色；旁边是第二个构件的单字骨架。"""
import gzip, json, os, sys
from PIL import Image, ImageDraw, ImageFont
G, RES, IMG, out = sys.argv[1:5]; chars = sys.argv[5]
recs = {}
by_char = {}
for l in gzip.open(G, 'rt', encoding='utf8'):
    r = json.loads(l); recs[r['glyphId']] = r; by_char.setdefault(r['char'], r)
res = {}
for l in open(RES, encoding='utf8'):
    x = json.loads(l); res.setdefault(x['char'], x)
COL = [(200, 30, 30), (30, 80, 200), (20, 150, 60), (200, 120, 0)]
S = 4
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 12) if os.path.exists('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf') else None
def draw(rec, parts):
    im = Image.open(os.path.join(IMG, rec['glyphId'] + '.png')).convert('L')
    im = im.resize((im.width * S, im.height * S)).point(lambda v: 255 - (255 - v) // 4).convert('RGB')
    d = ImageDraw.Draw(im)
    lab = {}
    for k, (name, es) in enumerate(parts):
        for e in es: lab[e] = k
    for i, (a, b, pts) in enumerate(rec['edges']):
        c = COL[lab[i] % 4] if i in lab else (120, 120, 120)
        if i in lab and parts[lab[i]][0] == '其余': c = (150, 150, 150)
        d.line([(x * S, y * S) for x, y in pts], fill=c, width=3)
    for x, y in rec['nodes']:
        d.ellipse([x * S - 3, y * S - 3, x * S + 3, y * S + 3], outline=(0, 0, 0))
    return im
cells = []
for ch in chars:
    x = res.get(ch)
    if not x: continue
    rec = recs[x['glyphId']]
    parts = x.get('parts', [])
    a = draw(rec, parts)
    tmpl = [c for c in x.get('components', []) if c != x['bu']]
    bs = [a]
    for c in tmpl[:2]:
        if c in by_char:
            t = by_char[c]; bs.append(draw(t, [[c, list(range(len(t['edges'])))]]))
    W = sum(b.width for b in bs) + 8 * len(bs); H = max(b.height for b in bs) + 18
    cell = Image.new('RGB', (W, H), 'white'); xo = 0
    for b in bs:
        cell.paste(b, (xo, 18)); xo += b.width + 8
    ImageDraw.Draw(cell).text((2, 2), f"{x['status'][:6]} {x.get('shape','')}", fill='black', font=font)
    cells.append(cell)
cols = int(sys.argv[6]) if len(sys.argv) > 6 else 4
rows = [cells[i:i + cols] for i in range(0, len(cells), cols)]
W = max(sum(c.width + 10 for c in r) for r in rows); H = sum(max(c.height for c in r) + 10 for r in rows)
sheet = Image.new('RGB', (W, H), 'white'); y = 0
for r in rows:
    x0 = 0
    for c in r: sheet.paste(c, (x0, y)); x0 += c.width + 10
    y += max(c.height for c in r) + 10
sheet.save(out)
print(sheet.size)
