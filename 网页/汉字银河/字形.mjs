/* 字形：照《说文》原图描出每个字的笔画，并算出每一段属于哪个部件。写成 字形.json，供 写法.mjs 用。

   用法：node 网页/汉字银河/字形.mjs              只算有变动的字，几秒钟
         node 网页/汉字银河/字形.mjs --再分        笔画不动，颜色全部重分一遍
         node 网页/汉字银河/字形.mjs --全部        从头算，约四分钟
         node 网页/汉字银河/字形.mjs 湘松 出.json   只算这几个字，看看样子
   node 18 以上，不用装别的。先运行 拆分.py。

   两步：
   1. 理顺笔画。骨架图是一个个像素连成的，有锯齿，交叉处会歪。这里把穿过交叉点的两段接成一笔，
      沿笔画的垂直方向取原图墨色的中心，再抹平，得到光滑的中心线。理成标准写法是 写法.mjs 的事。
   2. 分笔画。一个字由 A、B 两个部件构成时，试各种分法（左右、上下、内外、不相连的几团…），
      看哪种分法分出来的两份，拉伸以后最像 A、B 单独成字时的样子，再一笔一笔微调。
      这是程序算的，没有人工核对；分得不像的，记下 fit（越小越像），页面可以据此挑选。 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIB = process.env.XZK_DIR || path.join(HERE, '..', '..', '小篆字库');

// ---------------------------------------------------------------- 读文件
function openZip(file) {
  const b = fs.readFileSync(file);
  let e = b.length - 22; while (b.readUInt32LE(e) !== 0x06054b50) e--;
  const n = b.readUInt16LE(e + 10), map = new Map();
  let p = b.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    const method = b.readUInt16LE(p + 10), size = b.readUInt32LE(p + 20), nl = b.readUInt16LE(p + 28), xl = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), off = b.readUInt32LE(p + 42);
    map.set(path.basename(b.toString('utf8', p + 46, p + 46 + nl)), () => { const o = off + 30 + b.readUInt16LE(off + 26) + b.readUInt16LE(off + 28), d = b.subarray(o, o + size); return method ? zlib.inflateRawSync(d) : d; });
    p += 46 + nl + xl + cl;
  }
  return map;
}
function png(b) {                                           // 8 位 RGB、RGBA、灰度；返回墨色 0–1
  let p = 8, w = 0, h = 0, type = 0; const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p), t = b.toString('latin1', p + 4, p + 8), d = b.subarray(p + 8, p + 8 + len);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); type = d[9]; } else if (t === 'IDAT') idat.push(d);
    p += len + 12;
  }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[type], raw = zlib.inflateSync(Buffer.concat(idat)), st = w * ch, out = new Uint8Array(st * h), ink = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)];
    for (let x = 0; x < st; x++) {
      const v = raw[y * (st + 1) + 1 + x], a = x >= ch ? out[y * st + x - ch] : 0, u = y ? out[(y - 1) * st + x] : 0, c = x >= ch && y ? out[(y - 1) * st + x - ch] : 0;
      let q = 0;
      if (f === 1) q = a; else if (f === 2) q = u; else if (f === 3) q = (a + u) >> 1; else if (f === 4) { const pa = Math.abs(u - c), pb = Math.abs(a - c), pc = Math.abs(a + u - 2 * c); q = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      out[y * st + x] = v + q;
    }
    for (let x = 0; x < w; x++) ink[y * w + x] = 1 - out[y * st + x * ch] / 255;
  }
  return { w, h, ink };
}

// ---------------------------------------------------------------- 1. 理顺笔画
const hyp = Math.hypot;
function resample(p, step) {
  const L = [0]; for (let i = 1; i < p.length; i++) L.push(L[i - 1] + hyp(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const T = L[L.length - 1], n = Math.max(1, Math.round(T / step)), out = [];
  for (let i = 0, j = 0; i <= n; i++) { const d = T * i / n; while (j < L.length - 2 && L[j + 1] < d) j++; const s = L[j + 1] - L[j] || 1, t = Math.min(1, (d - L[j]) / s); out.push([p[j][0] + (p[j + 1][0] - p[j][0]) * t, p[j][1] + (p[j + 1][1] - p[j][1]) * t]); }
  return out;
}
function blur(p, sigma, closed) {                             // 高斯抹平，两端不动
  const n = p.length, R = Math.ceil(sigma * 2.5), g = []; for (let i = 0; i <= R; i++) g.push(Math.exp(-i * i / 2 / sigma / sigma));
  const at = i => closed ? p[((i % (n - 1)) + n - 1) % (n - 1)] : i < 0 ? [2 * p[0][0] - p[Math.min(n - 1, -i)][0], 2 * p[0][1] - p[Math.min(n - 1, -i)][1]] : i >= n ? [2 * p[n - 1][0] - p[Math.max(0, 2 * n - 2 - i)][0], 2 * p[n - 1][1] - p[Math.max(0, 2 * n - 2 - i)][1]] : p[i];
  return p.map((_, i) => { let x = 0, y = 0, w = 0; for (let k = -R; k <= R; k++) { const q = at(i + k), a = g[Math.abs(k)]; x += q[0] * a; y += q[1] * a; w += a; } return [x / w, y / w]; });
}
function rdp(p, eps) {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p[p.length - 1]], dx = b[0] - a[0], dy = b[1] - a[1], L = hyp(dx, dy); let m = 0, k = 0;
  for (let i = 1; i < p.length - 1; i++) { const d = L < 1e-6 ? hyp(p[i][0] - a[0], p[i][1] - a[1]) : Math.abs((p[i][0] - a[0]) * dy - (p[i][1] - a[1]) * dx) / L; if (d > m) { m = d; k = i; } }
  return m <= eps ? [a, b] : [...rdp(p.slice(0, k + 1), eps).slice(0, -1), ...rdp(p.slice(k), eps)];
}
function clean(sk, img) {
  const sw = sk.sw || 4, half = sw / 2, { w, h, ink } = img;
  const val = (x, y) => { x -= 0.0; y -= 0.0; const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, g = (a, b) => a < 0 || b < 0 || a >= w || b >= h ? 0 : ink[b * w + a]; return g(i, j) * (1 - fx) * (1 - fy) + g(i + 1, j) * fx * (1 - fy) + g(i, j + 1) * (1 - fx) * fy + g(i + 1, j + 1) * fx * fy; };
  let edges = sk.edges.map(([a, b, p]) => ({ a, b, p: p.map(q => q.slice()) })).filter(e => e.p.length > 1);
  const len = e => { let s = 0; for (let i = 1; i < e.p.length; i++) s += hyp(e.p[i][0] - e.p[i - 1][0], e.p[i][1] - e.p[i - 1][1]); return s; };
  // 交叉处两个靠得很近的分叉点并成一个
  const root = sk.nodes.map((_, i) => i), find = i => root[i] === i ? i : (root[i] = find(root[i]));
  const deg = new Map(), count = () => { deg.clear(); for (const e of edges) for (const n of [find(e.a), find(e.b)]) deg.set(n, (deg.get(n) || 0) + 1); };
  count();
  edges = edges.filter(e => { if (find(e.a) !== find(e.b) && deg.get(find(e.a)) >= 3 && deg.get(find(e.b)) >= 3 && len(e) < sw * 0.95) { root[find(e.a)] = find(e.b); return false; } return true; });
  count();
  edges = edges.filter(e => { const a = deg.get(find(e.a)), b = deg.get(find(e.b)); return !(Math.min(a, b) === 1 && Math.max(a, b) >= 3 && len(e) < sw * 0.75); });      // 毛刺
  count();
  const pos = new Map(), num = new Map();
  sk.nodes.forEach((q, i) => { const r = find(i); const o = pos.get(r) || [0, 0]; pos.set(r, [o[0] + q[0], o[1] + q[1]]); num.set(r, (num.get(r) || 0) + 1); });
  for (const [r, q] of pos) { q[0] /= num.get(r); q[1] /= num.get(r); }
  // 每个分叉点：方向最接近一直线的两段接成一笔
  const ends = new Map();
  edges.forEach((e, i) => { e.a = find(e.a); e.b = find(e.b); for (const s of [0, 1]) { const n = s ? e.b : e.a; if (!ends.has(n)) ends.set(n, []); ends.get(n).push([i, s]); } });
  const next = new Map(), key = (i, s) => i * 2 + s;
  const dirOf = (i, s, c) => { const p = s ? edges[i].p.slice().reverse() : edges[i].p; let q = p[p.length - 1], d = 0; for (let k = 1; k < p.length; k++) { d += hyp(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]); if (d > sw * 2) { q = p[k]; break; } } const l = hyp(q[0] - c[0], q[1] - c[1]) || 1; return [(q[0] - c[0]) / l, (q[1] - c[1]) / l]; };
  for (const [n, list] of ends) {
    if (list.length < 2) continue;
    const d = list.map(([i, s]) => dirOf(i, s, pos.get(n))), pairs = [];
    for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) if (list[x][0] !== list[y][0] || list.length === 2) pairs.push([d[x][0] * d[y][0] + d[x][1] * d[y][1], x, y]);
    pairs.sort((a, b) => a[0] - b[0]); const used = new Set();
    for (const [c, x, y] of pairs) if ((c < -0.72 || list.length === 2 && c < 0.2) && !used.has(x) && !used.has(y)) { used.add(x); used.add(y); next.set(key(...list[x]), list[y]); next.set(key(...list[y]), list[x]); }
  }
  // 顺着接好的段走成一条条长笔
  const done = new Set(), chains = [];
  const walk = (i, s) => {                                  // 从第 i 段的 s 端进入
    const segs = []; let cur = [i, s];
    while (cur && !done.has(cur[0])) { done.add(cur[0]); segs.push(cur); cur = next.get(key(cur[0], 1 - cur[1])); }
    return { segs, closed: !!cur && cur[0] === i };
  };
  edges.forEach((e, i) => { for (const s of [0, 1]) if (!done.has(i) && !next.has(key(i, s))) chains.push(walk(i, s)); });
  edges.forEach((e, i) => { if (!done.has(i)) chains.push(walk(i, 0)); });
  const junc = [...ends].filter(([, l]) => l.length >= 3).map(([n]) => pos.get(n));
  const nearJ = (q, r) => junc.some(j => hyp(j[0] - q[0], j[1] - q[1]) < r);
  const curves = chains.map(({ segs, closed }) => {
    let p = []; const cut = [];
    segs.forEach(([i, s], k) => {
      const q = (s ? edges[i].p.slice().reverse() : edges[i].p.slice()), A = s ? edges[i].b : edges[i].a, B = s ? edges[i].a : edges[i].b;
      if ((ends.get(A) || []).length >= 3 || k) q[0] = pos.get(A).slice(); if ((ends.get(B) || []).length >= 3) q[q.length - 1] = pos.get(B).slice();
      p.push(...(k ? q.slice(1) : q)); cut.push(p.length - 1);
    });
    // 分叉点附近的骨架被旁边的笔带歪：穿过去的笔去掉这一小段，直接连过去
    const marks = cut.slice(0, -1).map(c => p[c]), keep = p.filter((q, k) => k === 0 || k === p.length - 1 || !marks.some(m => hyp(m[0] - q[0], m[1] - q[1]) < sw * 0.7)); if (keep.length > 2) p = keep;
    p = resample(p, 1); if (p.length < 4) return { p, segs, closed, marks };
    for (let it = 0; it < 4; it++) {
      p = blur(p, it ? 1.4 : 2.0, closed);
      p = p.map((q, k) => {                                 // 挪到墨色的中心
        const a = p[Math.max(0, k - 2)], b = p[Math.min(p.length - 1, k + 2)], l = hyp(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
        if (nearJ(q, sw * 1.1) || !closed && (k === 0 || k === p.length - 1)) return q;
        let s = 0, m = 0; for (let t = -half - 1; t <= half + 1.01; t += 0.5) { const v = val(q[0] + nx * t, q[1] + ny * t); s += v; m += v * t; }
        const d = s > 1 ? Math.max(-0.8, Math.min(0.8, m / s)) : 0; return [q[0] + nx * d * 0.8, q[1] + ny * d * 0.8];
      });
    }
    p = blur(p, 1.8, closed);
    const chord = hyp(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]);      // 本来就直的笔，拉直；接近横平竖直的，放正
    if (!closed && chord > 5) {
      const a = p[0], b = p[p.length - 1], dev = Math.max(...p.map(q => Math.abs((q[0] - a[0]) * (b[1] - a[1]) - (q[1] - a[1]) * (b[0] - a[0])) / chord));
      if (dev < 0.7) { let [ax, ay] = a, [bx, by] = b; if (Math.abs(bx - ax) < chord * 0.045) ax = bx = p.reduce((s, q) => s + q[0], 0) / p.length; else if (Math.abs(by - ay) < chord * 0.045) ay = by = p.reduce((s, q) => s + q[1], 0) / p.length; const n = p.length - 1; p = p.map((_, k) => [ax + (bx - ax) * k / n, ay + (by - ay) * k / n]); }
    }
    return { p, segs, closed, marks };
  });
  // 笔的一头顶在别的笔上：把这一头接到那一笔的中心线上
  curves.forEach((c, k) => {
    if (c.closed || c.p.length < 3) return;
    for (const s of [0, 1]) {
      const [i, side] = s ? c.segs[c.segs.length - 1] : c.segs[0], n = s ? (side ? edges[i].a : edges[i].b) : (side ? edges[i].b : edges[i].a);
      if ((ends.get(n) || []).length < 3) continue;
      const j = pos.get(n); let best = null, bd = sw * 1.3;
      curves.forEach((o, m) => { if (m !== k) for (const q of o.p) { const d = hyp(q[0] - j[0], q[1] - j[1]); if (d < bd) { bd = d; best = q; } } });
      if (!best) continue;
      let p = s ? c.p : c.p.slice().reverse(), cutN = 0; while (p.length - cutN > 3 && hyp(p[p.length - 1 - cutN][0] - best[0], p[p.length - 1 - cutN][1] - best[1]) < sw * 0.8) cutN++;
      p = [...p.slice(0, p.length - Math.max(1, cutN)), best.slice()]; c.p = s ? p : p.reverse();
    }
  });
  // 按原来的段切开：每一段各自归部件，段与段首尾相接
  const pieces = [];
  curves.forEach((c, ci) => {
    const p = c.p.length > 3 ? resample(c.p, 0.7) : c.p, at = [0]; let from = 0;
    for (const m of c.marks) { let bi = from, bd = 1e9; for (let k = from; k < p.length; k++) { const d = hyp(p[k][0] - m[0], p[k][1] - m[1]); if (d < bd) { bd = d; bi = k; } } at.push(bi); from = bi; }
    at.push(p.length - 1);
    for (let k = 0; k + 1 < at.length; k++) if (at[k + 1] > at[k]) pieces.push({ p: rdp(p.slice(at[k], at[k + 1] + 1), 0.13), chain: ci });
  });
  return { w: sk.w, h: sk.h, pieces };
}

// ---------------------------------------------------------------- 2. 分笔画
const GRID = 22;
function samples(p, step = 2.2) { const q = resample(p, step); return q; }
function shape(points) {                                      // 点集 → 放进单位框、带距离图的模板
  const b = bounds(points), q = norm(points, b), n = GRID + 1, D = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let m = 9; for (let k = 0; k < q.length; k += 2) { const d = (q[k] - i / GRID) ** 2 + (q[k + 1] - j / GRID) ** 2; if (d < m) m = d; } D[j * n + i] = Math.sqrt(m); }
  return { q, D, ratio: Math.log(b.w / b.h) };
}
const mould = ps => { let q = ps.flatMap(e => samples(e.p, 3)); if (q.length > 60) q = q.filter((_, i) => Math.floor(i * 60 / q.length) !== Math.floor((i - 1) * 60 / q.length)); return shape(q); };
function bounds(pts) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } const s = Math.max(x1 - x0, y1 - y0, 4), w = Math.max(x1 - x0, s * 0.16), h = Math.max(y1 - y0, s * 0.16); return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w, h, x0, y0, x1, y1 }; }
function norm(pts, b) { const q = new Float32Array(pts.length * 2); pts.forEach(([x, y], i) => { q[i * 2] = (x - b.cx) / b.w + 0.5; q[i * 2 + 1] = (y - b.cy) / b.h + 0.5; }); return q; }
/* pieces → 每一段属于第几个部件。tpl[i] 是第 i 个部件的几种样子：单独成字时的，加上它在别的字里常见的；一种都没有就是 null。 */
const TANGLE = 0.15;      // 两个部件缠在一起的代价。0.3 会把「企」「穴」这类本来就交叠的字分坏，0 则管不住东一笔西一笔
const REACH = 0.13, away = (spots, x, y) => (spots ? Math.max(0, Math.min(...spots.map(s => hyp(s[0] - x, s[1] - y))) - REACH) : 0);      // 离最近的常见位置有多远
function assign(pieces, tpl, usual = []) {
  const n = pieces.length, K = tpl.length; if (!n || !K) return { own: [], fit: 9 };
  if (n < K) return { own: pieces.map((_, i) => i % K), fit: 9 };
  const total = pieces.reduce((s, e) => { for (let i = 1; i < e.p.length; i++) s += hyp(e.p[i][0] - e.p[i - 1][0], e.p[i][1] - e.p[i - 1][1]); return s; }, 0), P = pieces.map(e => samples(e.p, Math.max(2.6, total / 80))), box = P.map(bounds), nodes = new Map();
  const F = P.map(l => Float32Array.from(l.flat())), buf = new Float32Array(F.reduce((s, f) => s + f.length, 0));
  pieces.forEach((e, i) => { for (const q of [e.p[0], e.p[e.p.length - 1]]) { let k = null; for (const [m] of nodes) { const [x, y] = m; if (hyp(x - q[0], y - q[1]) < 1.3) { k = m; break; } } if (!k) { k = q; nodes.set(k, []); } nodes.get(k).push(i); } });
  const touch = [...nodes.values()].filter(l => l.length > 1), memo = tpl.map(() => [new Map(), new Map()]);
  // 第 c 个部件拿这几段，与它的模板差多少。full 为假时只算一半（笔画落在模板外多远），它总不大于全算，用来先筛一遍
  const cost1 = (c, set, full = true) => {
    if (!set.length) return 3; const T = tpl[c]; if (!T) return 0.10;
    let k = 0; if (n < 53) for (const i of set) k += 2 ** i; else k = set.join();
    const known = memo[c][+full].get(k); if (known !== undefined) return known;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, m = 0; for (const i of set) { const b = box[i]; if (b.x0 < x0) x0 = b.x0; if (b.x1 > x1) x1 = b.x1; if (b.y0 < y0) y0 = b.y0; if (b.y1 > y1) y1 = b.y1; }
    const s = Math.max(x1 - x0, y1 - y0, 4), w = Math.max(x1 - x0, s * 0.16), h = Math.max(y1 - y0, s * 0.16), ox = 0.5 - (x0 + x1) / 2 / w, oy = 0.5 - (y0 + y1) / 2 / h, N = GRID + 1;
    for (const i of set) { const f = F[i]; for (let j = 0; j < f.length; j += 2) { buf[m++] = f[j] / w + ox; buf[m++] = f[j + 1] / h + oy; } }
    let best = 9; const lr = Math.log(w / h);
    for (const M of T) {
      let v = 0; for (let j = 0; j < m; j += 2) { const x = buf[j], y = buf[j + 1]; v += M.D[(((y < 0 ? 0 : y > 1 ? 1 : y) * GRID + 0.5) | 0) * N + (((x < 0 ? 0 : x > 1 ? 1 : x) * GRID + 0.5) | 0)]; }
      v = v / (m / 2) + (M.seen ? 0.05 : 0.02) * Math.min(2, Math.abs(lr - M.ratio)); if (v >= best) continue;
      if (full) { let r = 0; const q = M.q; for (let i = 0; i < q.length; i += 2) { const a = q[i], b = q[i + 1]; let d = 9; for (let j = 0; j < m; j += 2) { const dx = buf[j] - a, dy = buf[j + 1] - b, e = dx * dx + dy * dy; if (e < d) d = e; } r += Math.sqrt(d); } v += r / (q.length / 2); }
      if (v < best) best = v;
    }
    memo[c][+full].set(k, best); return best;
  };
  const whole = { x0: Math.min(...box.map(b => b.x0)), y0: Math.min(...box.map(b => b.y0)), x1: Math.max(...box.map(b => b.x1)), y1: Math.max(...box.map(b => b.y1)) };
  const stray = (c, set) => {                                 // 离它的常见位置太远，加一点代价；形状仍然说了算
    const u = usual[c]; if (!u || !set.length) return 0; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const i of set) { const b = box[i]; x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1); }
    return 0.16 * Math.min(0.6, away(u, ((x0 + x1) / 2 - whole.x0) / (whole.x1 - whole.x0 || 1), ((y0 + y1) / 2 - whole.y0) / (whole.y1 - whole.y0 || 1)));
  };
  // 两个部件互相伸进对方的框里：东一笔西一笔地混着，加一点代价。左右、上下、包在里面（門、囗、行）的，两边不会同时伸进去，不受罚
  const hull = set => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const i of set) { const b = box[i]; if (b.x0 < x0) x0 = b.x0; if (b.x1 > x1) x1 = b.x1; if (b.y0 < y0) y0 = b.y0; if (b.y1 > y1) y1 = b.y1; } return [x0 + 1, y0 + 1, x1 - 1, y1 - 1]; };
  const into = (set, b) => { let k = 0, m = 0; for (const i of set) { const f = F[i]; m += f.length; for (let j = 0; j < f.length; j += 2) if (f[j] > b[0] && f[j] < b[2] && f[j + 1] > b[1] && f[j + 1] < b[3]) k += 2; } return k / (m || 1); };
  const tangle = sets => { let s = 0; const H = sets.map(l => (l.length ? hull(l) : null)); for (let a = 0; a < sets.length; a++) for (let b = a + 1; b < sets.length; b++) if (H[a] && H[b] && H[a][0] < H[b][2] && H[b][0] < H[a][2] && H[a][1] < H[b][3] && H[b][1] < H[a][3]) s += Math.min(into(sets[a], H[b]), into(sets[b], H[a])); return s * TANGLE; };
  const cost = (own, cap = Infinity) => {
    const sets = tpl.map(() => []); for (let i = 0; i < n; i++) sets[own[i]].push(i);
    let cut = 0; for (const l of touch) for (const i of l) if (own[i] !== own[l[0]]) { cut++; break; } cut *= 0.012; for (let c = 0; c < K; c++) cut += stray(c, sets[c]); cut += tangle(sets);
    if (cap < Infinity) { let s = cut; for (let c = 0; c < K; c++) s += cost1(c, sets[c], false); if (s >= cap) return Infinity; }
    let s = cut; for (let c = 0; c < K; c++) s += cost1(c, sets[c]); return s;
  };
  // 不相连的几团
  const g = Array.from({ length: n }, (_, i) => i), find = i => g[i] === i ? i : (g[i] = find(g[i])); for (const l of touch) for (const i of l) g[find(i)] = find(l[0]);
  const lumps = [...new Set(g.map((_, i) => find(i)))].map(r => g.map((_, i) => i).filter(i => find(i) === r));
  const halves = idx => {                                     // 把一堆段分成两份的各种分法，返回其中一份
    const out = new Set(), add = s => { if (s.length && s.length < idx.length) out.add(s.slice().sort((a, b) => a - b).join()); };
    const all = bounds(idx.flatMap(i => P[i]));
    for (const f of [b => b.cx, b => b.cy, b => b.x0, b => b.x1, b => b.y0, b => b.y1, b => -Math.max(Math.abs(b.cx - all.cx) / all.w, Math.abs(b.cy - all.cy) / all.h), b => -Math.min(b.x0 - all.x0, all.x1 - b.x1, b.y0 - all.y0), b => b.cx + b.cy, b => b.cx - b.cy]) {
      const o = idx.slice().sort((a, b) => f(box[a]) - f(box[b])); for (let k = 1; k < o.length; k++) { add(o.slice(0, k)); add(o.slice(k)); }
    }
    const L = lumps.map(l => l.filter(i => idx.includes(i))).filter(l => l.length);
    if (L.length <= 8) for (let m = 1; m < (1 << L.length) - 1; m++) add(L.filter((_, k) => m >> k & 1).flat());
    return [...out].map(s => s.split(',').map(Number));
  };
  const seeds = [];
  const grow = (idx, left, own, sofar) => {
    if (left.length === 1) { const o = own.slice(); for (const i of idx) o[i] = left[0]; seeds.push([cost(o), o]); return; }
    const list = halves(idx), take = [];
    const cs = [...new Set(left.map(c => tpl[c] || c))].map(t => left.find(c => (tpl[c] || c) === t));      // 相同的部件只试一次
    const two = left.length === 2, rest = s => idx.filter(i => !s.includes(i)), both = (c, s, full) => cost1(c, s, full) + stray(c, s) + tangle([s, rest(s)]) + (two ? cost1(left.find(x => x !== c), rest(s), full) : 0);
    for (const c of cs) { if (!tpl[c] && left.some(x => tpl[x])) continue; for (const s of list) if (idx.length - s.length >= left.length - 1) take.push([both(c, s, false), c, s]); }      // 至少给后面每个部件留一段
    take.sort((a, b) => a[0] - b[0]); take.length = Math.min(take.length, 26); for (const x of take) x[0] = both(x[1], x[2], true);
    take.sort((a, b) => a[0] - b[0]);
    for (const [v, c, s] of take.slice(0, two ? 4 : K > 3 ? 3 : 6)) { const o = own.slice(); for (const i of s) o[i] = c; grow(idx.filter(i => !s.includes(i)), left.filter(x => x !== c), o, sofar + v); }
  };
  if (K === 1) return { own: pieces.map(() => 0), fit: cost(pieces.map(() => 0)) };
  grow(pieces.map((_, i) => i), tpl.map((_, i) => i), new Array(n).fill(0), 0);
  seeds.sort((a, b) => a[0] - b[0]);
  let best = null, bv = 1e9; const tried = new Set();
  for (const [v0, o0] of seeds) {
    if (tried.size >= 4) break; if (tried.has(o0.join())) continue; tried.add(o0.join());
    let o = o0, v = v0;
    for (let round = 0; round < 12; round++) {                // 一笔一笔换过去试
      let up = null;
      const groups = [...o.map((_, i) => [i]), ...lumps.filter(l => l.length > 1 && l.length < n)];
      for (const s of groups) for (let c = 0; c < K; c++) if (s.some(i => o[i] !== c)) { const t = o.slice(); for (const i of s) t[i] = c; const x = cost(t, v); if (x < v - 1e-4) { v = x; up = t; } }
      if (!up) break; o = up;
    }
    if (v < bv) { bv = v; best = o; }
  }
  return { own: best, fit: (bv - tpl.reduce((s, _, c) => s + stray(c, best.flatMap((o, i) => (o === c ? [i] : []))), 0)) / K, lumps: lumps.length };      // fit 只算形状，不含位置
}

// ---------------------------------------------------------------- 分工
// 三只隹叠在一起的字，原图（80 像素高）里已经糊成一团：改用「隹」自己的字形，照原来的位置放三次
const 重拼 = {
  雥: [['隹', 0, 0.26, 0, 0.76, 0.48], ['隹', 1, 0, 0.5, 0.47, 1], ['隹', 2, 0.53, 0.5, 1, 1]],
  集: [['隹', 0, 0.30, 0, 0.74, 0.34], ['隹', 0, 0, 0.33, 0.45, 0.68], ['隹', 0, 0.55, 0.33, 1, 0.68], ['木', 1, 0.24, 0.66, 0.76, 1]],
  焦: [['隹', 0, 0.30, 0, 0.74, 0.34], ['隹', 0, 0, 0.33, 0.45, 0.68], ['隹', 0, 0.55, 0.33, 1, 0.68], ['火', 1, 0.16, 0.70, 0.84, 1]],
};
// 程序分错颜色的几个字，直接指定：[第几个部件, 左, 上, 右, 下]，落在这一块里的笔画归它；都没落进的归没写到的那个部件
const 指定 = {
  尌: [[1, 0.55, 0, 1, 1]], 益: [[0, 0, 0, 1, 0.36]], 霸: [[0, 0.52, 0.42, 1, 1]], 梁: [[1, 0, 0, 0.36, 1], [0, 0.36, 0.5, 1, 1]], 妻: [[0, 0, 0, 1, 0.27], [1, 0, 0.27, 1, 0.5]], 拳: [[0, 0, 0.55, 1, 1]], 港: [[0, 0, 0, 0.3, 1]], 漂: [[0, 0, 0, 0.36, 1]],
  春: [[2, 0, 0.55, 0.6, 1], [1, 0.42, 0.2, 0.62, 0.3], [1, 0, 0.3, 1, 1]], 俄: [[0, 0, 0, 0.3, 1]], 像: [[0, 0, 0, 0.33, 1]], 識: [[0, 0, 0, 0.38, 1]], 讀: [[0, 0, 0, 0.38, 1]], 種: [[0, 0, 0, 0.42, 1]], 鏇: [[0, 0, 0, 0.42, 1]], 鍛: [[0, 0, 0, 0.42, 1]], 船: [[0, 0, 0, 0.42, 1]],
  首: [[0, 0, 0, 1, 0.36]], 兒: [[0, 0, 0, 1, 0.42]], 疋: [[0, 0, 0, 1, 0.33]], 巤: [[1, 0, 0.3, 1, 0.6]],
  聚: [[0, 0, 0.52, 1, 1]], 尞: [[0, 0, 0.66, 1, 1]], 老: [[1, 0, 0, 1, 0.42], [2, 0, 0.42, 0.5, 1]], 瀞: [[0, 0, 0, 0.34, 1]], 瀱: [[0, 0, 0, 0.32, 1]], 灂: [[0, 0, 0, 0.34, 1]],
  薄: [[0, 0, 0, 1, 0.2]], 設: [[0, 0, 0, 0.45, 1]], 誰: [[0, 0, 0, 0.45, 1]], 謙: [[0, 0, 0, 0.42, 1]],
};
const plan = JSON.parse(fs.readFileSync(path.join(HERE, '拆分.json'), 'utf8'));
const given = (c, n) => { const [g, o] = (plan.own?.[c] || '').split(':'); return o && g === plan.glyph[c] && o.length === n && new Set(o).size === plan.parts[c].length ? [...o].map(Number) : null; };      // 众人校正里的分色：字形编号对得上、每个部件都有笔画才算
const enc = v => { const k = Math.max(0, Math.min(8099, Math.round(v))); return String.fromCharCode(35 + (k / 90 | 0)) + String.fromCharCode(35 + k % 90); };   // 0–8099 → 两个可见字符
const esc = s => s.replace(/[\\]/g, '~');

// 字库里「屮」的那张图画的是左手，「云」画的是「雲」，「其」画的是「箕」，「𣥐」画的是「旅」……：从含有它们的字里裁出来（字, 左, 上, 右, 下）
const 借形 = { 屮: ['艸', 0, 0, 0.5, 1], 云: ['雲', 0, 0.56, 1, 1], 其: ['箕', 0, 0.3, 1, 1], 𣥐: ['者', 0, 0, 1, 0.52], 𣶒: ['淵', 0.27, 0, 1, 1], 互: ['䇘', 0, 0.34, 1, 1], 畾: ['儡', 0.36, 0, 1, 1],
  // 第二项是字串的，写明留哪几段（字形.json 里的次序），第三项是放宽多少，在别的字里只占半边的，单独写要宽一点；「翻」是左右翻过来；写自己的，是去掉骨架图多出来的一截
  𠂢: ['永', '翻'], 學: ['斆', '0-12,18-21,25-27', 1.4], 康: ['穅', '0-11,13-17,22-24', 1.28], 术: ['秫', '2-6,10-11', 1.25], 欮: ['厥', '0-4,7-16'], 隼: ['準', '0-19,24', 1.3], 殸: ['罄', '0-1,7-14,19-26'], 菐: ['僕', '0-23', 1.18], 厽: ['絫', '8-10'], 𠈇: ['宿', '0-5,9-12'], 𠳋: ['遣', '0,6-13,18-27,29-31', 1.3], 䨣: ['霸', '0-22'], 𢇍: ['斷', '1-5,7-18', 1.25], 㡭: ['斷', '1-5,7-18', 1.25, '翻'], 䙷: ['得', '0-5,9-12', 1.35], 躳: ['窮', '5-8,11-13,15-18'], 眘: ['尞', '0-1,4-9,11-12', 0.85], 炗: ['庶', '0-2,5-13'], 𠔾: ['冬', '2-7,9,13', 0.9], 岳: ['𩓥', '9-13,17-18', 1.3], 免: ['晚', '0-5,7-9', 1.2], 巢: ['巢', '0-13,15-17'], 審: ['瀋', '0-2,4-6,11-12,14-20', 1.35], 璽: ['䌳', '0-19,28-34,37-47', 1.28] };
function crop(g, [, x0, y0, x1, y1]) {
  const P = g.pieces.flatMap(e => e.p), X = P.map(p => p[0]), Y = P.map(p => p[1]), ax = Math.min(...X), ay = Math.min(...Y), bw = Math.max(...X) - ax, bh = Math.max(...Y) - ay, mean = (p, k) => p.reduce((s, q) => s + q[k], 0) / p.length;
  const keep = typeof x0 === 'string' && x0.split(',').map(r => r.split('-').map(Number)), at = i => keep.some(([a, b = a]) => i >= a && i <= b);
  const cut = x0 === '翻' ? g.pieces : keep ? g.pieces.filter((_, i) => at(i)) : g.pieces.filter(e => { const u = (mean(e.p, 0) - ax) / bw, v = (mean(e.p, 1) - ay) / bh; return u >= x0 && u <= x1 && v >= y0 && v <= y1; });
  const own = x0 === '翻' || x1 === '翻' ? cut.map(e => ({ ...e, p: e.p.map(([x, y]) => [-x, y]) })) : cut, Q = own.flatMap(e => e.p), mx = Math.min(...Q.map(p => p[0])) - 4, my = Math.min(...Q.map(p => p[1])) - 4;
  const k = keep && y0 || 1; return { ...g, from: own, w: (Math.max(...Q.map(p => p[0])) - mx + 4) * k, h: Math.max(...Q.map(p => p[1])) - my + 4, pieces: own.map(e => ({ ...e, p: e.p.map(([x, y]) => [(x - mx) * k, y - my]) })) };
}
// 骨架图把两个部件的笔画连成了一截的：切开.txt 里写着断开处的 [横, 纵]，在离它最近的地方切开，切下来的排在原来那段后面
const 切开 = Object.fromEntries(fs.readFileSync(path.join(HERE, '切开.txt'), 'utf8').split('\n').filter(l => l.includes('=') && l[0] !== '#').map(l => { const [c, v] = l.split('='); return [c.trim(), v.trim().split(/\s+/).map(p => p.split(',').map(Number))]; }));
function part(g, [u, v]) {
  const P = g.pieces.flatMap(e => e.p), X = P.map(p => p[0]), Y = P.map(p => p[1]), x = Math.min(...X) + u * (Math.max(...X) - Math.min(...X)), y = Math.min(...Y) + v * (Math.max(...Y) - Math.min(...Y)); let best = null, bd = 1e9;
  g.pieces.forEach((e, i) => { const p = resample(e.p, 0.7); p.forEach((q, k) => { const d = hyp(q[0] - x, q[1] - y); if (k > 3 && k < p.length - 4 && d < bd) { bd = d; best = [i, k, p]; } }); });
  if (best) { const [i, k, p] = best, e = g.pieces[i]; g.pieces.splice(i, 1, { ...e, p: rdp(p.slice(0, k + 1), 0.13) }, { ...e, p: rdp(p.slice(k), 0.13) }); }
}
function* skeletons(cs) {                                    // 逐行读，内存只留用得到的字
  const need = new Set(cs), lend = {}; for (const c of cs) if (借形[c]) (lend[借形[c][0]] ||= []).push(c);
  const ids = new Map([...cs.filter(c => !借形[c]), ...Object.keys(lend)].map(c => [plan.glyph[c], c])), zip = openZip(path.join(LIB, '0-字库-[冻结]', '原始字形.zip')), b = zlib.gunzipSync(fs.readFileSync(path.join(LIB, '2-字形', '骨架图.jsonl.gz')));
  for (let p = 0, e; p < b.length; p = e + 1) {
    e = b.indexOf(10, p); if (e < 0) e = b.length;
    const c = ids.get(b.toString('latin1', p + 12, p + 18)); if (!c) continue;
    const s = JSON.parse(b.toString('utf8', p, e)); if (!s.edges.length) continue;
    const g = clean(s, png(zip.get(plan.glyph[c] + '.png')()));
    for (const q of 切开[c] || []) part(g, q);
    for (const k of lend[c] || []) yield [k, crop(g, 借形[k])];
    if (need.has(c) && !借形[c]) yield [c, g];
  }
}

// 每个部件在字里的常见位置（水在左、鳥在右）：最多两处，各是中心的 [x, y]。只收位置稳的部件
const num = t => { const v = []; for (let i = 0; i < t.length; i += 2) v.push(((t[i] === '~' ? 92 : t.charCodeAt(i)) - 35) * 90 + (t[i + 1] === '~' ? 92 : t.charCodeAt(i + 1)) - 35); return v; };
function places(g) {                                          // 各部件的中心，按整个字的框归一
  const all = [1e9, 1e9, -1e9, -1e9], b = g.p.map(() => all.slice()), put = (q, v) => { for (let i = 0; i < v.length; i += 2) { q[0] = Math.min(q[0], v[i]); q[1] = Math.min(q[1], v[i + 1]); q[2] = Math.max(q[2], v[i]); q[3] = Math.max(q[3], v[i + 1]); } };
  g.s.map(num).forEach((v, i) => { put(all, v); put(b[g.o[i]], v); });
  return b.map(q => q[2] < q[0] ? null : [((q[0] + q[2]) / 2 - all[0]) / (all[2] - all[0] || 1), ((q[1] + q[3]) / 2 - all[1]) / (all[3] - all[1] || 1)]);
}
function mixed(g) {                                           // 部件之间切得干不干净：两边互相伸进对方的框里有多少
  const P = g.p.map(() => []); g.s.map(num).forEach((v, i) => { for (let k = 2; k < v.length; k += 2) { const n = Math.max(1, hyp(v[k] - v[k - 2], v[k + 1] - v[k - 1]) / 200 | 0); for (let j = 0; j < n; j++) P[g.o[i]].push([v[k - 2] + (v[k] - v[k - 2]) * j / n, v[k - 1] + (v[k + 1] - v[k - 1]) * j / n]); } });
  const B = P.map(bounds0), into = (p, b) => p.filter(([x, y]) => x > b[0] && x < b[2] && y > b[1] && y < b[3]).length / (p.length || 1); let m = 0;
  for (let a = 0; a < P.length; a++) for (let b = a + 1; b < P.length; b++) m += Math.min(into(P[a], B[b]), into(P[b], B[a]));
  return m;
}
const bounds0 = p => p.reduce((q, [x, y]) => [Math.min(q[0], x), Math.min(q[1], y), Math.max(q[2], x), Math.max(q[3], y)], [1e9, 1e9, -1e9, -1e9]);
function habits(out) {
  const seen = {}, usual = {};
  for (const g of Object.values(out)) if (g.o && g.p.length > 1 && new Set(g.p).size === g.p.length) { const pos = places(g); g.p.forEach((k, i) => pos[i] && (seen[k] ||= []).push(pos[i])); }
  for (const [k, all] of Object.entries(seen)) if (all.length >= 12) {      // 最常站的一两处（言：左边、底下）。两处合起来占七成五，才算数
    let rest = all; const spots = [];
    while (spots.length < 2 && rest.length >= Math.max(5, all.length * 0.08)) {
      let best = null, n = 0; for (const p of rest.length > 300 ? rest.filter((_, i) => i % 3 === 0) : rest) { const m = rest.filter(q => hyp(q[0] - p[0], q[1] - p[1]) < REACH).length; if (m > n) { n = m; best = p; } }
      if (n < Math.max(4, all.length * 0.08)) break; spots.push(best); rest = rest.filter(q => hyp(q[0] - best[0], q[1] - best[1]) >= REACH);
    }
    if (1 - rest.length / all.length >= 0.75) usual[k] = spots;
  }
  return usual;
}

/* 部件写进字里，样子会变：人站在左边是并排两竖，心到了左边立起来。从已经分好的字里给每个部件挑最常见的一两种样子。 */
function forms(out) {
  const seen = {}, res = {}, gap = (a, b) => { const N = GRID + 1, one = (q, D) => { let s = 0; for (let i = 0; i < q.length; i += 2) s += D[((q[i + 1] * GRID + 0.5) | 0) * N + ((q[i] * GRID + 0.5) | 0)]; return s / (q.length / 2); }; return one(a.q, b.D) + one(b.q, a.D) + 0.05 * Math.min(2, Math.abs(a.ratio - b.ratio)); };
  for (const g of Object.values(out)) if (g.o && g.p.length > 1 && !(mixed(g) > 0.08)) g.p.forEach((k, i) => { if ([...k].length === 1) (seen[k] ||= []).push([g, i]); });
  for (const [k, l] of Object.entries(seen)) {
    if (l.length < 8) continue; l.sort((a, b) => a[0].f - b[0].f); const good = l.slice(0, Math.ceil(l.length * 0.8)), pick = good.filter((_, i) => Math.floor(i * 48 / good.length) !== Math.floor((i - 1) * 48 / good.length));      // 分得最差的两成不看；最多取 48 个
    let S = pick.map(([g, i]) => mould(g.s.filter((_, j) => g.o[j] === i).map(s => { const v = num(s), p = []; for (let j = 0; j < v.length; j += 2) p.push([v[j] / 100, v[j + 1] / 100]); return { p }; })));
    const all = S.length; res[k] = [];
    while (res[k].length < 2 && S.length >= Math.max(5, all * 0.15)) {
      let best = null, near = []; for (const a of S) { const m = S.filter(b => gap(a, b) < 0.085); if (m.length > near.length) { near = m; best = a; } }
      if (near.length < Math.max(5, all * 0.15)) break; best.seen = near.length / all; res[k].push(best); S = S.filter(b => !near.includes(b));
    }
  }
  return res;
}

if (!isMainThread) {
  // 先理顺自己这一半的笔画，交出各部件的模板；拿到两边合起来的模板以后再分笔画
  const { load, jobs, parts, usual } = workerData, mine = new Map(), res = {}, mould1 = {};
  for (const [c, g] of skeletons(load)) {
    const k = 8000 / Math.max(g.w, g.h);
    res[c] = { g: plan.glyph[c], w: g.w, h: g.h, s: g.pieces.map(e => esc(e.p.map(([x, y]) => enc(x * k) + enc(y * k)).join(''))) };
    if (parts.has(c)) mould1[c] = mould(g.pieces);
    if (jobs.has(c)) mine.set(c, g.pieces.map(e => ({ p: e.p })));
  }
  parentPort.on('message', ([T, more1]) => {
    const looks = {}, tpl = c => (looks[c] !== undefined ? looks[c] : (looks[c] = T[c] ? [T[c], ...(more1[c] || [])] : null)); let n = 0;
    for (const [c, pieces] of mine) {
      const kids = plan.parts[c], r = assign(pieces, kids.map(tpl), usual ? kids.map(k => usual[k]) : []), more = {};
      if (指定[c]) { const l = 指定[c].map(([k, ...at]) => [k, new Set(crop({ pieces }, [0, ...at]).from)]), rest = kids.findIndex((_, k) => !l.some(q => q[0] === k)); r.own = pieces.map(e => (l.find(q => q[1].has(e)) || [rest])[0]); }
      if (given(c, pieces.length)) r.own = given(c, pieces.length);      // 玩的人一笔一笔涂过、又被采纳的，照它的
      kids.forEach((k, i) => {                                // 部件自己没有字形（如勞字头上的𤇾）：就在这个字里继续分
        if (!T[k] && plan.parts[k]) { const at = r.own.map((o, j) => o === i ? j : -1).filter(j => j >= 0), q = assign(at.map(j => pieces[j]), plan.parts[k].map(tpl)); if (q.fit < 2) more[i] = [at, q.own]; }
      });
      Object.assign(res[c], { p: kids, o: r.own, f: +r.fit.toFixed(3) }, Object.keys(more).length ? { m: more } : {});
      mine.delete(c); if (++n % 500 === 0) console.log('  已分', n, '/', n + mine.size);
    }
    parentPort.postMessage(res); process.exit(0);
  });
  parentPort.postMessage(mould1);
} else {
  // 平时只算拆分有变动的字。--再分：全部字重分一遍；--全部：连上次的结果也不看，从头算（先粗分一遍，学会各部件的样子和位置，再分一遍）；试几个字：node 字形.mjs 湘松 出.json
  const t0 = Date.now(), mode = process.argv[2], all = mode === '--全部', again = mode === '--再分', only = mode && !all && !again ? new Set(mode) : null, F = path.join(HERE, '字形.json');
  const last = !all && fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, 'utf8')) : null, old = !only && !again && last ? last : {}, same = c => old[c] && old[c].g === plan.glyph[c] && (old[c].p || []).join() === (plan.parts[c] || []).join() && (!plan.own?.[c] || plan.own[c].split(':')[0] !== plan.glyph[c] || old[c].o?.join('') === plan.own[c].split(':')[1]);
  const want = new Set(only || Object.keys(plan.glyph).filter(c => !same(c))), todo = [...want];
  for (const c of want) for (const k of plan.parts[c] || []) if (plan.glyph[k]) want.add(k); else for (const j of plan.parts[k] || []) if (plan.glyph[j]) want.add(j);
  async function work(want, todo, usual, looks = {}) {
    const load = [...want].filter(c => plan.glyph[c]), jobs = (only ? load : todo).filter(c => plan.parts[c]), kids = new Set(jobs.flatMap(c => plan.parts[c].flatMap(k => [k, ...(plan.glyph[k] ? [] : plan.parts[k] || [])])));
    const ws = [0, 1].map(k => { const l = load.filter((_, i) => i % 2 === k), s = new Set(l); return new Worker(fileURLToPath(import.meta.url), { workerData: { load: l, jobs: new Set(jobs.filter(c => s.has(c))), parts: kids, usual } }); });
    const heard = () => Promise.all(ws.map(w => new Promise((ok, no) => { w.once('message', ok); w.once('error', no); }))).then(r => Object.assign({}, ...r));
    const T = await heard(); console.log('理顺笔画', load.length, '字', ((Date.now() - t0) / 1000).toFixed(1), '秒');
    const got = heard(); for (const w of ws) w.postMessage([T, looks]); return got;
  }
  let split = await work(want, todo, last ? habits(last) : null, last ? forms(last) : {});
  if (all) split = await work(want, todo, habits(split), forms(split));
  const out = {}; for (const c of Object.keys(old)) if (plan.glyph[c] && same(c)) out[c] = old[c];
  for (const c of only ? want : todo) if (split[c]) out[c] = split[c];
  for (const [c, list] of Object.entries(重拼)) if (out[c] && list.every(l => out[l[0]])) {
    const s = [], o = [];
    for (const [k, part, x0, y0, x1, y1] of list) {
      const L = out[k].s.map(num), X = L.flatMap(v => v.filter((_, i) => i % 2 === 0)), Y = L.flatMap(v => v.filter((_, i) => i % 2)), ax = Math.min(...X), ay = Math.min(...Y), bx = Math.max(...X) - ax, by = Math.max(...Y) - ay;
      for (const v of L) { s.push(esc(v.map((q, i) => enc(i % 2 ? (y0 + (q - ay) / by * (y1 - y0)) * 7000 + 500 : (x0 + (q - ax) / bx * (x1 - x0)) * 5000 + 500)).join(''))); o.push(part); }
    }
    Object.assign(out[c], { s, o, w: 60, h: 80 });
  }
  fs.writeFileSync(only ? process.argv[3] : F, JSON.stringify(out));
  const fits = Object.values(split).filter(s => s.p).map(s => s.f).sort((a, b) => a - b), q = p => fits[Math.floor((fits.length - 1) * p)];
  console.log('分笔画', fits.length, '字', ((Date.now() - t0) / 1000).toFixed(1), '秒；差距中位', q(0.5), '九成以内', q(0.9), '最差', q(1));
}
