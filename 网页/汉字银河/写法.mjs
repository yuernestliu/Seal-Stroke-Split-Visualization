/* 写法：给每个部件定标准写法，再按「锚点＋拉伸」拼成每个字。读 字形.json 和 拆分.json，写成 写法.json，供 构建.py 用。

   用法：node 网页/汉字银河/写法.mjs              只重拼有变动的字，写法用上次归纳好的
         node 网页/汉字银河/写法.mjs --全部        重新归纳所有部件的写法，重拼所有的字，约七分钟
         node 网页/汉字银河/写法.mjs 湘松 出.json   只拼这几个字，看看样子 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
const HERE = process.env.YH_DIR || path.dirname(fileURLToPath(import.meta.url));

const hyp = Math.hypot, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), sub = (a, b) => [a[0] - b[0], a[1] - b[1]], unit = v => { const l = hyp(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; }, median = l => { const s = l.slice().sort((a, b) => a - b), n = s.length; return n & 1 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const code = (t, i) => { const c = t.charCodeAt(i); return (c === 126 ? 92 : c) - 35; };
const read = t => { const p = []; for (let i = 0; i < t.length; i += 4) p.push([(code(t, i) * 90 + code(t, i + 1)) / 8000, (code(t, i + 2) * 90 + code(t, i + 3)) / 8000]); return p; };
const bounds = P => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of P) for (const [x, y] of p) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } return { x0: a, y0: b, x1: c, y1: d, w: c - a, h: d - b, cx: (a + c) / 2, cy: (b + d) / 2 }; };
const length = p => { let s = 0; for (let i = 1; i < p.length; i++) s += hyp(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return s; };
const near = (q, P) => { let bd = 1e9, bi = 0; for (let i = 0; i < P.length; i++) { const d = (P[i][0] - q[0]) ** 2 + (P[i][1] - q[1]) ** 2; if (d < bd) { bd = d; bi = i; } } return [Math.sqrt(bd), bi]; };
function resample(p, n) {                                    // 等弧长取 n+1 个点
  const L = [0]; for (let i = 1; i < p.length; i++) L.push(L[i - 1] + hyp(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); const T = L[L.length - 1], out = [];
  for (let i = 0, j = 0; i <= n; i++) { const d = T * i / n; while (j < L.length - 2 && L[j + 1] < d) j++; const s = L[j + 1] - L[j] || 1e-9, t = clamp((d - L[j]) / s, 0, 1); out.push([p[j][0] + (p[j + 1][0] - p[j][0]) * t, p[j][1] + (p[j + 1][1] - p[j][1]) * t]); } return out;
}

// ---------------------------------------------------------------- 1. 把切碎的段接回一条条长笔
/* 在相接的地方，方向最顺的两段接成一条。一根分成左右两叉的（大、火的腿），三段都不接，免得一边是主干一边是枝 */
function chain(E, tol = 0.012) {
  const nodes = [], at = q => { for (const n of nodes) if (hyp(n.q[0] - q[0], n.q[1] - q[1]) < tol) return n; const n = { q, l: [] }; nodes.push(n); return n; };
  E.forEach((p, i) => { at(p[0]).l.push([i, 0]); at(p[p.length - 1]).l.push([i, 1]); });
  const dir = (i, s) => { const p = s ? E[i].slice().reverse() : E[i]; let q = p[1], d = 0; for (let k = 1; k < p.length; k++) { d += hyp(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]); q = p[k]; if (d > 0.05) break; } return unit(sub(q, p[0])); };
  const next = new Map(), key = (i, s) => i * 2 + s, done = new Set();
  for (const n of nodes) for (const [i, s] of n.l.slice()) if (!s && length(E[i]) < 2.5 * tol && n.l.some(q => q[0] === i && q[1])) { if (n.l.length > 2) done.add(i); n.l = n.l.filter(q => q[0] !== i); }      // 小得两头挨着的一点：在交叉处的不要，单独的算一点，都不算圈
  for (const { l } of nodes) {
    const D = l.map(([i, s]) => dir(i, s)), P = []; for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) P.push([D[a][0] * D[b][0] + D[a][1] * D[b][1], a, b]); P.sort((x, y) => x[0] - y[0]);
    if (l.length === 3 && P[1][0] < -0.55 && P[1][0] - P[0][0] < 0.2) continue;
    const used = new Set(); for (const [c, a, b] of P) if ((c < -0.72 || l.length === 2 && c < 0.3) && !used.has(a) && !used.has(b)) { used.add(a); used.add(b); next.set(key(...l[a]), l[b]); next.set(key(...l[b]), l[a]); }
  }
  const out = [];
  const walk = (i, s) => { let p = [], cur = [i, s]; const seg = []; while (cur && !done.has(cur[0])) { done.add(cur[0]); seg.push(cur[0]); const q = cur[1] ? E[cur[0]].slice().reverse() : E[cur[0]]; p = p.length ? p.concat(q.slice(1)) : q.slice(); cur = next.get(key(cur[0], 1 - cur[1])); } return { p, seg, closed: !!cur && cur[0] === i || length(p) > 0.05 && hyp(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < tol }; };
  E.forEach((_, i) => { for (const s of [0, 1]) if (!done.has(i) && !next.has(key(i, s))) out.push(walk(i, s)); }); E.forEach((_, i) => { if (!done.has(i)) out.push(walk(i, 0)); }); return out;
}

// ---------------------------------------------------------------- 2. 理成设计级的曲线
/* 在允许的偏差之内，找曲率变化最平缓的那条线：min Σ w|p-q|² + Σ l|Δ³p|²，七对角对称方程，LDLᵀ 直接解 */
function solve(Q, w, l) {
  const n = Q.length, A = [0, 1, 2, 3].map(() => new Float64Array(n)), c = [-1, 3, -3, 1];
  for (let i = 0; i < n; i++) A[0][i] = w[i];
  for (let i = 0; i + 3 < n; i++) for (let a = 0; a < 4; a++) for (let b = a; b < 4; b++) A[b - a][i + a] += l[i] * c[a] * c[b];
  const D = new Float64Array(n), L = [0, 1, 2, 3].map(() => new Float64Array(n));
  for (let j = 0; j < n; j++) { let d = A[0][j]; for (let k = 1; k <= 3 && j - k >= 0; k++) d -= L[k][j - k] ** 2 * D[j - k]; D[j] = d; for (let k = 1; k <= 3 && j + k < n; k++) { let s = A[k][j]; for (let m = 1; k + m <= 3 && j - m >= 0; m++) s -= L[k + m][j - m] * L[m][j - m] * D[j - m]; L[k][j] = s / d; } }
  return [0, 1].map(ax => { const y = new Float64Array(n); for (let i = 0; i < n; i++) { let s = w[i] * Q[i][ax]; for (let k = 1; k <= 3 && i - k >= 0; k++) s -= L[k][i - k] * y[i - k]; y[i] = s; } for (let i = 0; i < n; i++) y[i] /= D[i]; for (let i = n - 1; i >= 0; i--) for (let k = 1; k <= 3 && i + k < n; k++) y[i] -= L[k][i] * y[i + k]; return y; });
}
function fair(P, W, tol, closed, bend) {                      // P 等距；W 是每点的份量，大于 5 的要守住
  const n = P.length; if (n < 5) return P.map(q => q.slice()); let Q = P, w = W, b = bend, off = 0;
  if (closed) { const m = n - 1, r = Math.min(m, 40); off = r; Q = []; w = []; b = []; for (let i = -r; i <= m + r; i++) { const k = ((i % m) + m) % m; Q.push(P[k]); w.push(W[k]); b.push(bend[k]); } }
  let lo = -3, hi = 7, best = null; const free = W.filter(v => v <= 5).length || 1;
  for (let it = 0; it < 12; it++) { const mid = it ? (lo + hi) / 2 : hi, l = b.map(v => 10 ** mid * v), [x, y] = solve(Q, w, l), out = []; let e = 0, s = 0; for (let i = 0; i < n; i++) { const q = [x[i + off], y[i + off]]; out.push(q); const d = hyp(q[0] - P[i][0], q[1] - P[i][1]); e = Math.max(e, d); if (W[i] <= 5) s += d * d; } if (e <= tol && Math.sqrt(s / free) <= tol * 0.36) { best = out; if (!it) break; lo = mid; } else hi = mid; }
  if (!best) best = P.map(q => q.slice()); if (closed) best[n - 1] = best[0].slice(); return best;
}
function trace(P, runs, tol, closed, S) {                     // 直段之间的弯，单独理顺；两头各带三个直线上的点，保证相切
  const n = P.length - 1; if (!runs.length) { const W = P.map(() => 1); if (!closed) W[0] = W[n] = 4; return fair(P, W, tol, closed, bends(P, S, closed)); }
  let Q = P, R = runs.slice().sort((a, b) => a.a - b.a);
  if (closed) { const m = (R[0].a + R[0].b) >> 1, t = i => i - m; Q = [...P.slice(m), ...P.slice(1, m + 1)]; const f = R[0]; R = [{ ...f, a: 0, b: f.b - m }, ...R.slice(1).map(r => ({ ...r, a: r.a - m, b: r.b - m })), { ...f, a: f.a - m + n, b: n }]; R = R.map(r => ({ ...r, a: clamp(r.a, 0, n), b: clamp(r.b, 0, n) })); }
  Q = Q.map(q => q.slice()); for (const r of R) for (let i = r.a; i <= r.b; i++) Q[i][1 - r.ax] = r.v; const on = new Uint8Array(n + 1); for (const r of R) on.fill(1, r.a, r.b + 1);
  const b = bends(Q, S, false), out = []; let i = 0;
  while (i <= n) { if (on[i]) { out.push(Q[i]); i++; continue; } let j = i; while (j <= n && !on[j]) j++; const s = Math.max(0, i - 4), e = Math.min(n, j + 3), W = []; for (let k = s; k <= e; k++) W.push(on[k] ? 1e7 : k === 0 || k === n ? 4 : 1); const z = fair(Q.slice(s, e + 1), W, tol, false, b.slice(s, e + 1)); for (let k = i; k < j; k++) out.push(z[k - s]); i = j; }
  if (closed) out[n] = out[0].slice(); return out;
}
function bends(P, S, closed) {                                // 转得急的地方少抹一点，免得转角被抹塌、旁边又甩出去
  const n = P.length, step = length(P) / (n - 1), w = Math.max(1, Math.round(0.035 * S / step)), at = i => closed ? P[((i % (n - 1)) + n - 1) % (n - 1)] : P[clamp(i, 0, n - 1)];
  const k = P.map((_, i) => { const a = unit(sub(at(i), at(i - w))), b = unit(sub(at(i + w), at(i))); return (closed || i >= w && i < n - w) ? Math.acos(clamp(a[0] * b[0] + a[1] * b[1], -1, 1)) / (w * step / S) : 0; });
  return P.map((_, i) => { let m = 0; for (let j = -1; j <= 4; j++) m = Math.max(m, closed ? k[((i + j) % (n - 1) + n - 1) % (n - 1)] : k[clamp(i + j, 0, n - 1)]); return 1 / (1 + (m / 9) ** 4); });
}
function straight(P, S, o) {                                  // 横平竖直的长段
  const n = P.length, step = length(P) / (n - 1), runs = [];
  for (const ax of [0, 1]) { const k = 1 - ax; let i = 0; while (i < n - 2) { let j = i + 1, lo = P[i][k], hi = P[i][k]; while (j < n && Math.max(hi, P[j][k]) - Math.min(lo, P[j][k]) <= 2 * o.flat * S * (0.5 + 1.2 * Math.min(1, (j - i) * step / S))) { lo = Math.min(lo, P[j][k]); hi = Math.max(hi, P[j][k]); j++; } j--; if ((j - i) * step >= o.run * S && Math.abs(P[j][ax] - P[i][ax]) > 0.9 * (j - i) * step) { runs.push({ a: i, b: j, ax }); i = j; } else i++; } }
  return runs;
}
const gap = (A, B) => { let m = 0, s = 0; for (const q of A) { const d = near(q, B)[0]; s += d; if (d > m) m = d; } for (const q of B) { const d = near(q, A)[0]; s += d; if (d > m) m = d; } return [m, s / (A.length + B.length)]; };
function mirror(L, tol) {                                     // 找一条竖轴，左右能对上的配成对
  const Q = L.map(l => resample(l.p, 36)), len = Q.map(length), tot = len.reduce((a, b) => a + b, 0), B = Q.map(q => bounds([q])), b = bounds(Q);
  const pairs = c => { const cand = []; Q.forEach((q, i) => { let m = null; for (let j = i; j < Q.length; j++) { if (Math.min(len[i], len[j]) < 0.6 * Math.max(len[i], len[j]) || L[i].closed !== L[j].closed || Math.abs(2 * c - B[i].cx - B[j].cx) > tol || Math.abs(B[i].cy - B[j].cy) > tol) continue; m = m || q.map(([x, y]) => [2 * c - x, y]); const [mx, me] = gap(m, Q[j]); if (mx >= tol) continue;
      if (i === j) { const a = q[0], z = q[36], turn = Math.abs(a[0] + z[0] - 2 * c) * 2 + Math.abs(a[1] - z[1]) * 2 < Math.abs(a[0] - c) * 2 + Math.abs(z[0] - c) * 2; if (!L[i].closed && !turn && Math.max(...q.map(p => Math.abs(p[0] - c))) > 0.35 * tol) continue; }      // 自己对自己：要么左右两半对折（口的弯），要么就是中间一根直的竖；头连着身子一笔绕上去的（子）不算
      else { const dx = B[j].cx - B[i].cx, dy = B[j].cy - B[i].cy; if (me - gap(q.map(([x, y]) => [x + dx, y + dy]), Q[j])[1] > 0.12 * tol) continue; }      // 平移过去更像的（三根头发），是并排，不是对称
      cand.push([me, i, j]); } }); cand.sort((x, y) => x[0] - y[0]); const p = Q.map(() => -1); let got = 0, err = 0; for (const [e, i, j] of cand) if (p[i] < 0 && p[j] < 0) { p[i] = j; p[j] = i; const l = len[i] + (i === j ? 0 : len[j]); got += l; err += e * l; } return { c, p, got: got / tot, err: got ? err / got : 9 }; };
  const xs = [b.cx]; B.forEach((w, i) => { xs.push(w.cx); for (let j = i + 1; j < Q.length; j++) if (Math.abs(B[j].cy - w.cy) < tol && Math.abs(B[j].h - w.h) < tol * 2) xs.push((w.cx + B[j].cx) / 2); });
  let best = null; const seen = new Set(); for (const x of xs) { const k = Math.round(x / tol * 4); if (seen.has(k)) continue; seen.add(k); const t = pairs(x), v = t.got - t.err / tol * 0.35; if (!best || v > best.v) best = { ...t, v }; } return best;
}
function reflect(L, M) {                                      // 能对上的两条取平均再照镜子，自己对自己的也一样
  const c = M.c, N = 72, flip = p => p.map(([x, y]) => [2 * c - x, y]);
  M.p.forEach((j, i) => {
    if (j < i) return; const a = resample(L[i].p, N); let r = flip(resample(L[j].p, N));
    if (L[i].closed) {                                        // 圈：先转到同一个起点（最高处），再照
      const roll = p => { let k = 0; p.forEach((q, n) => { if (q[1] < p[k][1] - 1e-9) k = n; }); const m = p.slice(0, -1), q = [...m.slice(k), ...m.slice(0, k)]; q.push(q[0].slice()); return q; }, area = p => { let s = 0; for (let k = 1; k < p.length; k++) s += p[k - 1][0] * p[k][1] - p[k][0] * p[k - 1][1]; return s; };
      const A = roll(a); let R = roll(r); if (area(A) * area(R) < 0) R = R.reverse(); let bk = 0, bd = 1e9; for (let k = -8; k <= 8; k++) { let s = 0; for (let t = 0; t < N; t += 3) { const q = R[((t + k) % N + N) % N]; s += (q[0] - A[t][0]) ** 2 + (q[1] - A[t][1]) ** 2; } if (s < bd) { bd = s; bk = k; } }
      const avg = A.map((q, t) => { const z = R[((t + bk) % N + N) % N]; return [(q[0] + z[0]) / 2, (q[1] + z[1]) / 2]; }); L[i].p = avg; if (j !== i) L[j].p = flip(avg); return;
    }
    const d1 = hyp(a[0][0] - r[0][0], a[0][1] - r[0][1]) + hyp(a[N][0] - r[N][0], a[N][1] - r[N][1]), d2 = hyp(a[0][0] - r[N][0], a[0][1] - r[N][1]) + hyp(a[N][0] - r[0][0], a[N][1] - r[0][1]), rev = d2 < d1; if (rev) r = r.reverse();
    let avg = a.map((q, t) => [(q[0] + r[t][0]) / 2, (q[1] + r[t][1]) / 2]);
    if (j === i) { if (!rev) avg = avg.map(([, y]) => [c, y]); L[i].p = avg; } else { L[i].p = avg; const f = flip(avg); L[j].p = rev ? f.reverse() : f; }
  });
}
/* L：[{p, closed}]；S：偏差按多大的字算；T：对称允许差多少。返回 [{p, closed, line}]，p 是密密的点；.c 是对称轴 */
function single1(L, S, o) {                                   // 两笔叠在一起的，只留长的一笔
  const Q = L.map(l => resample(l.p, 40)), len = Q.map(length), out = L.map(() => true); L.forEach((_, i) => L.forEach((_, j) => { if (i === j || !out[i] || !out[j] || len[i] > len[j] || len[i] === len[j] && i < j) return; let n = 0; for (const q of Q[i]) if (near(q, Q[j])[0] < o * S) n++; if (n >= (o > 0.02 ? 33 : 37)) out[i] = false; })); return L.filter((_, i) => out[i]);
}
function design(L, S, T, o = {}) {
  o = { tol: 0.010, flat: 0.005, run: 0.22, near: 0.017, ...o }; const l = single1(L.filter(x => length(x.p) > 0.008 * S), S, o.near).map(x => ({ p: x.p.map(q => q.slice()), closed: !!x.closed, id: x.id })); for (const x of l) if (x.closed) x.p[x.p.length - 1] = x.p[0].slice();
  const J = joints(l, 0.022 * S); for (const t of o.touch || []) { const i = l.findIndex(x => x.id === t.i), j = l.findIndex(x => x.id === t.j); if (i >= 0 && j >= 0 && !J.some(x => x.i === i && x.s === t.s)) J.push({ ...t, i, j, wide: 0.13 * S }); }
  const M = l.length < 40 && !o.plain ? mirror(l, T) : null, sym = M && M.got >= 0.6 ? M : null; if (sym) reflect(l, sym);
  l.forEach(x => {
    const len = length(x.p), n = Math.max(8, Math.min(140, Math.round(len / S / 0.011))), P = resample(x.p, n), a = P[0], b = P[n], ch = hyp(b[0] - a[0], b[1] - a[1]);
    if (!x.closed) {
      const d = unit(sub(b, a)), dev = Math.max(...P.map(q => Math.abs((q[0] - a[0]) * d[1] - (q[1] - a[1]) * d[0])));
      const t = Math.atan2(Math.abs(d[1]), Math.abs(d[0])) * 180 / Math.PI;
      if (dev < (t < 20 ? Math.max(0.0095 * S, 0.028 * ch) : Math.max(0.009 * S, 0.02 * ch)) && ch > 0.85 * len) {      // 整条就是直的：横的放宽，竖的斜的从严，微微弯的要留住
        const lim = ch < 0.2 * S ? 12 : 7, my = P.reduce((s, q) => s + q[1], 0) / P.length, mx = P.reduce((s, q) => s + q[0], 0) / P.length;
        x.p = t < lim ? [[a[0], my], [b[0], my]] : t > 90 - lim ? [[mx, a[1]], [mx, b[1]]] : [a.slice(), b.slice()]; x.line = true; return;
      }
    }
    const runs = straight(P, S, o).map(r => { const k = 1 - r.ax, cut = Math.round((r.b - r.a) * 0.1), s = r.a === 0 && !x.closed ? 0 : r.a + cut, e = r.b === n && !x.closed ? n : r.b - cut; return { a: s, b: e, ax: r.ax, v: P.slice(s, e + 1).reduce((v, q) => v + q[k], 0) / (e - s + 1) }; }).filter(r => r.b > r.a);
    if (!x.closed && runs.length === 1) { const r = runs[0], k = 1 - r.ax, left = n - (r.b - r.a), off = Math.max(Math.abs(P[0][k] - r.v), Math.abs(P[n][k] - r.v)); if (left < n * 0.4 && off < 0.13 * S && Math.max(...P.map(q => Math.abs(q[k] - r.v))) < off + 0.01 * S) { if (off < 0.04 * S) { x.p = r.ax ? [[r.v, P[0][1]], [r.v, P[n][1]]] : [[P[0][0], r.v], [P[n][0], r.v]]; x.line = true; return; } runs.length = 0; } }
    x.p = trace(P, runs, o.tol * S, x.closed, S);
  });
  if (sym) { const again = mirror(l, T); if (again && again.got >= 0.6) { again.c = sym.c; const was = l.map(x => x.line); reflect(l, again); l.forEach((x, i) => { if (was[i] && x.p.length > 2) x.p = [x.p[0], x.p[x.p.length - 1]]; }); } l.c = sym.c; }
  weld(l, J, S); return l;
}
/* 一根分成左右两叉的（言 的上头、羊角、大 的腿），接笔时常把一臂跟主干连成一笔，另一臂成了搭上来的枝，画出来主干是歪的。
   拆开以后整个部件左右对得上的，就拆：主干立直，两臂取平均、互为镜像，交到一点；两臂平着相接的，接成一个弯。
   主干上只有一边长着别的枝的（戈），本来就不对称，不拆。more 是多出来几笔 */
function fork(L, S, T) {
  const lead = (p, d) => { let s = 0, k = 1; for (; k < p.length - 1; k++) { s += hyp(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]); if (s > d) break; } return unit(sub(p[k], p[0])); };
  const split = (i, s, j, t, z, id) => {                      // i 的 s 头搭在 j 的 t 处
    const R = resample(L[j].p, 100), k = Math.round(t * 100), part = [R.slice(0, k + 1).reverse(), R.slice(k)], b = s ? L[i].p.slice().reverse() : L[i].p.slice(), lb = length(b);
    for (const w of [0, 1]) {
      const arm = part[w], stem = part[1 - w], la = length(arm), e = stem[stem.length - 1], d = unit(sub(e, z)); if (Math.min(la, lb) < 0.05 * S || Math.min(la, lb) < 0.55 * Math.max(la, lb) || Math.abs(d[0]) > 0.25) continue;
      const up = -Math.sign(d[1]), u = sub(arm[arm.length - 1], z), v = sub(b[b.length - 1], z); if (u[0] * v[0] >= 0 || u[1] * up <= 0 || v[1] * up <= 0) continue;      // 两臂一左一右，都不在主干那一头
      const rest = L.filter((_, n) => n !== i && n !== j), M0 = rest.length ? mirror(rest, T) : null, xs = stem.map(q => q[0]), y = (z[1] + b[0][1]) / 2, sure = M0 && M0.got >= 0.6 ? M0.c : null;
      for (const c of [sure, xs.reduce((x, q) => x + q, 0) / xs.length, (u[0] + v[0]) / 2 + z[0]]) {
        if (c === null || Math.max(...xs.map(x => Math.abs(x - c))) > (c === sure ? 0.12 : 0.06) * S || stem.some(q => hyp(q[0] - z[0], q[1] - z[1]) > 0.2 * S && Math.abs(q[0] - c) > 0.06 * S)) continue;      // 离叉口老远还偏着的（耑 的头），是本来就弯
        let [A, B] = [arm, b].map(p => { const l = { p: resample(p, 40) }; pull(l, 0, [c, y]); return l.p; }); const r = B.map(([x, y]) => [2 * c - x, y]); if (gap(A, r)[0] > 1.7 * T) continue;
        A = A.map((q, n) => [(q[0] + r[n][0]) / 2, (q[1] + r[n][1]) / 2]); B = A.map(([x, y]) => [2 * c - x, y]); const flat = Math.abs(lead(A, 0.06 * S)[1]) < 0.45, main = { id: id + 2, closed: false, p: resample([[c, y], [c, e[1]]], 20) };
        const N = [...rest, ...(flat ? [{ id, closed: false, p: [...A.slice().reverse(), ...B.slice(1)] }] : [{ id, closed: false, p: A }, { id: id + 1, closed: false, p: B }]), main], M = mirror(N, T), a = rest.length;
        if (M && M.got >= 0.6 && Math.abs(M.c - c) < 0.02 * S && M.p[a] === (flat ? a : a + 1) && M.p[N.length - 1] === N.length - 1 && !rest.some((l, n) => M.p[n] < 0 && [l.p[0], l.p[l.p.length - 1]].some(([x, h]) => Math.abs(x - c) < 0.04 * S && (h - y) * (h - e[1]) < 0))) return Object.assign(N, { more: (L.more || 0) + !flat });
      }
    }
    return null;
  };
  for (let round = 0, id = 1000; round < 4; round++, id += 3) {
    let hit = null; const R = L.map(l => resample(l.p, 100));
    L.forEach((l, i) => { if (!l.closed) for (const s of [0, 1]) R.forEach((r, j) => { if (hit || j === i || L[j].closed) return; const q = s ? l.p[l.p.length - 1] : l.p[0], [d, k] = near(q, r); if (d < 0.03 * S && k >= 5 && k <= 95) hit = split(i, s, j, k / 100, r[k], id); }); });
    if (!hit) break; L = hit;
  }
  return L;
}
/* 理成设计级的曲线，连同立直叉开的主干。没理以前认不出叉的，理顺了再认一次 */
function shape(L, S, T, o = {}) {
  const more = F => joints(F, 0.04 * S).filter(q => F[q.i].id >= 1000 || F[q.j].id >= 1000).map(q => ({ ...q, i: F[q.i].id, j: F[q.j].id })), run = F => Object.assign(design(F, S, T, F.more === undefined ? o : { ...o, touch: [...(o.touch || []), ...more(F)] }), { more: F.more });
  const F = fork(L, S, T), D = run(F); if (F !== L) return D; const G = fork(D, S, T); return G === D ? D : run(G);
}
/* 哪条线的哪一头，顶在哪条线上 */
function joints(L, tol, ok = () => true) {
  const R = L.map(l => resample(l.p, 100)), out = []; L.forEach((l, i) => { if (l.closed) return; for (const s of [0, 1]) { const q = s ? l.p[l.p.length - 1] : l.p[0]; let bd = tol, hit = null; R.forEach((r, j) => { if (j === i || !ok(i, j, q)) return; const [d, k] = near(q, r); if (d < bd) { bd = d; hit = [j, k / 100]; } }); if (hit) out.push({ i, s, j: hit[0], t: hit[1], end: !L[hit[0]].closed && (hit[1] < 0.03 || hit[1] > 0.97) }); } }); return out;
}
function weld(L, J, S) {                                      // 顶着的，沿自己的方向伸到（或缩到）那条线上；两头碰着的，碰在一点
  const done = new Set(), cross = (a, d, p, q) => { const e = sub(q, p), D = d[0] * e[1] - d[1] * e[0]; if (Math.abs(D) < 1e-12) return null; const f = sub(p, a), t = (f[0] * e[1] - f[1] * e[0]) / D, u = (f[0] * d[1] - f[1] * d[0]) / D; return u >= -0.001 && u <= 1.001 ? t : null; };
  for (const { i, s, j, t, end, wide = 0 } of J) {
    const A = L[i], B = L[j], me = i + '/' + s; if (done.has(me)) continue; done.add(me); const p = s ? A.p : A.p.slice().reverse(), n = p.length, q = p[n - 1];
    if (end) { const o = t < 0.5 ? 0 : 1, it = j + '/' + o, z = o ? B.p[B.p.length - 1] : B.p[0]; if (hyp(z[0] - q[0], z[1] - q[1]) < Math.max(wide, 0.05 * S)) { const stiff = l => l.line && (Math.abs(l.p[0][0] - l.p[1][0]) < 1e-9 ? 0 : Math.abs(l.p[0][1] - l.p[1][1]) < 1e-9 ? 1 : -1), ka = stiff(A), kb = stiff(B), m = done.has(it) ? z.slice() : ka === 0 || ka === 1 || kb === 0 || kb === 1 ? [0, 1].map(k => (ka === k ? q[k] : kb === k ? z[k] : ka === 1 - k && kb !== k ? q[k] : kb === 1 - k && ka !== k ? z[k] : (q[k] + z[k]) / 2)) : L.c !== undefined && Math.abs((z[0] + q[0]) / 2 - L.c) < 0.02 * S ? [L.c, (z[1] + q[1]) / 2] : [(z[0] + q[0]) / 2, (z[1] + q[1]) / 2]; pull(A, s, m); pull(B, o, m); done.add(it); continue; } }
    const h = p[Math.max(0, n - 1 - Math.max(1, Math.round(n * 0.06)))], d = unit(sub(q, h)); let best = null;
    for (let k = 1; k < B.p.length; k++) { const c = cross(q, d, B.p[k - 1], B.p[k]); if (c !== null && Math.abs(c) < Math.max(wide, 0.06 * S) && (best === null || Math.abs(c) < Math.abs(best))) best = c; }
    if (best !== null) pull(A, s, [q[0] + d[0] * best, q[1] + d[1] * best]); else { const G = resample(B.p, 200), [dd, k] = near(q, G); if (dd < Math.max(wide, 0.05 * S)) pull(A, s, G[k]); }
  }
}
function pull(A, s, z) {                                      // 把一条线的一头挪到 z：越靠近这一头，跟着挪得越多
  const p = A.p, n = p.length - 1, e = s ? p[n] : p[0], v = sub(z, e);
  if (A.line || n < 2) { const o = s ? p[0] : p[n]; if (Math.abs(o[0] - e[0]) < 1e-9) z = [o[0], z[1]]; else if (Math.abs(o[1] - e[1]) < 1e-9) z = [z[0], o[1]]; p[s ? n : 0] = z.slice(); return; }      // 横平竖直的不许歪
  const R = Math.max(hyp(v[0], v[1]) * 6, length(p) * 0.12), idx = [...p.keys()]; if (s) idx.reverse(); let acc = 0, prev = null;
  for (const k of idx) { const q = p[k]; if (prev) acc += hyp(q[0] - prev[0], q[1] - prev[1]); prev = q; const u = clamp(1 - acc / R, 0, 1), g = u * u * (3 - 2 * u); p[k] = [q[0] + v[0] * g, q[1] + v[1] * g]; }
}

// ---------------------------------------------------------------- 3. 对齐：锚点＋拉伸
/* 点云：放进单位框；每点 x y 和方向 */
function cloud(lines, step = 0.045, most = 90) {
  const b = bounds(lines), S = Math.max(b.w, b.h) || 1, W = Math.max(b.w, S * 0.14), H = Math.max(b.h, S * 0.14), tot = lines.reduce((s, p) => s + length(p), 0) / S; step = Math.max(step, tot / most); const v = [], of = [];
  lines.forEach((p, li) => { const n = Math.max(2, Math.round(length(p) / S / step)), q = resample(p, n); for (let i = 0; i <= n; i++) { const a = q[Math.max(0, i - 1)], c = q[Math.min(n, i + 1)], l = hyp(c[0] - a[0], c[1] - a[1]) || 1; v.push((q[i][0] - b.cx) / W + 0.5, (q[i][1] - b.cy) / H + 0.5, (c[0] - a[0]) / l, (c[1] - a[1]) / l); of.push(li); } });
  return { v: Float64Array.from(v), of, n: of.length, W, H, b, S };
}
const LAM = 0.0036;
function closest(P, Q, r, D) { const N = Q.length, M = P.length; for (let i = 0, a = 0; i < M; i += 4, a++) { const x = P[i], y = P[i + 1], u = P[i + 2], w = P[i + 3]; let bd = 1e9, bi = 0; for (let j = 0, b = 0; j < N; j += 4, b++) { const dx = x - Q[j], dy = y - Q[j + 1], e = dx * dx + dy * dy; if (e >= bd) continue; const c = u * Q[j + 2] + w * Q[j + 3], d = e + LAM * Math.max(0, 1 - c * c); if (d < bd) { bd = d; bi = b; } } r[a] = bi; D[a] = bd; } }
/* 把 A 放到 B 上：x' = ax + sx·x，y' = ay + sy·y。e 是放好以后两边互相看的平均差距，m 是最差的一点 */
function fit(A, B, it = 6, from = [0, 0, 1, 1]) {
  let [ax, ay, sx, sy] = from; const na = A.n, nb = B.n, T = new Float64Array(na * 4), r = new Int32Array(na), D = new Float64Array(na), q = new Int32Array(nb), E = new Float64Array(nb), a = A.v, b = B.v;
  for (let k = 0; ; k++) {
    for (let i = 0; i < na * 4; i += 4) { const u = a[i + 2] * sx, v = a[i + 3] * sy, l = hyp(u, v) || 1; T[i] = ax + sx * a[i]; T[i + 1] = ay + sy * a[i + 1]; T[i + 2] = u / l; T[i + 3] = v / l; }
    closest(T, b, r, D); closest(b, T, q, E);
    if (k === it) { let m = 0, n = 0, x = 0; for (let i = 0; i < na; i++) { const d = Math.sqrt(D[i]); m += d; if (d > x) x = d; } for (let j = 0; j < nb; j++) { const d = Math.sqrt(E[j]); n += d; if (d > x) x = d; } return { ax, ay, sx, sy, e: m / na / 2 + n / nb / 2, m: x, r, q }; }
    let w0 = 0, X = 0, Y = 0, U = 0, V = 0, XX = 0, YY = 0, XU = 0, YV = 0;
    const put = (i, j, d) => { const w = 1 / (1 + d / 0.0025), x = a[i * 4], y = a[i * 4 + 1], u = b[j * 4], v = b[j * 4 + 1]; w0 += w; X += w * x; Y += w * y; U += w * u; V += w * v; XX += w * x * x; YY += w * y * y; XU += w * x * u; YV += w * y * v; };
    for (let i = 0; i < na; i++) put(i, r[i], D[i]); for (let j = 0; j < nb; j++) put(q[j], j, E[j]);
    const vx = XX - X * X / w0, vy = YY - Y * Y / w0; if (vx > 1e-3 * w0) sx = clamp((XU - X * U / w0) / vx, 0.6, 1.6); if (vy > 1e-3 * w0) sy = clamp((YV - Y * V / w0) / vy, 0.6, 1.6); ax = (U - sx * X) / w0; ay = (V - sy * Y) / w0;
  }
}

// ---------------------------------------------------------------- 4. 每一笔归哪个最小的部件
const J = JSON.parse(fs.readFileSync(path.join(HERE, '字形.json'), 'utf8')), plan = JSON.parse(fs.readFileSync(path.join(HERE, '拆分.json'), 'utf8')), raw = new Map(), memo = new Map();
/* 两笔的头碰在一起、骨架上连成一笔的：在急转回头的地方切开。src 记着每一段原来是第几段 */
function lines(c) {
  if (raw.has(c)) return raw.get(c); const out = [], src = [];
  J[c].s.map(read).forEach((p, j) => {
    const T = length(p), n = Math.round(T / 0.008); if (n < 30) { out.push(p); src.push(j); return; } const q = resample(p, n), w = 4; let at = -1, sharp = -0.72;
    for (let i = 10; i <= n - 10; i++) { const a = unit(sub(q[i - w], q[Math.max(0, i - w - 5)])), b = unit(sub(q[Math.min(n, i + w + 5)], q[i + w])), c = a[0] * b[0] + a[1] * b[1]; if (c < sharp) { sharp = c; at = i; } }
    if (at < 0) { out.push(p); src.push(j); } else { out.push(q.slice(0, at + 1), q.slice(at)); src.push(j, j); }
  });
  out.src = src; if (raw.size > 500) raw.clear(); raw.set(c, out); return out;
}
/* 有几个部件，自己单写时是三个叠着，到了别的字里总是省成一个（焦、集的隹，星的日，原的泉）。照这几个字里的样子对：[字, 部件, 各部件是哪几段] */
const 省写 = { 焦: [['樵', ['隹', '火'], [[0, 1, 2, 3, 4, 5, 6, 12, 13, 15, 16, 17, 18, 19, 23, 24], [14, 20, 21, 26, 27]]]], 集: [['鏶', ['隹', '木'], [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 27, 28], [15, 16, 17, 18, 19, 20]]], ['雜', ['隹', '木'], [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 21, 22, 23, 24, 25, 28, 29], [0, 11, 15, 16, 17, 19, 20]]]], 星: [['腥', ['日', '生'], [[13, 15, 16, 17], [0, 1, 2, 3, 4, 5, 6, 11, 12]]]], 原: [['願', ['厂', '泉'], [[16, 17], [12, 13, 14, 15]]]] };
for (const k in 省写) 省写[k].forEach(([c, p, S], n) => { const idx = S.flat().sort((a, b) => a - b); J[k + '/' + n] = { g: J[c].g, s: idx.map(i => J[c].s[i]), p, o: idx.map(i => S.findIndex(l => l.includes(i))) }; });
/* 小图里糊得分不清哪一笔归谁的几块：不再往下分，照原图的笔画理顺了画。不然标准的「又」「力」硬放进去，叠成一团 */
const WHOLE = { 戴: '異', 撥: '發', 脅: '劦', 縹: '票', 蘻: '繫', 滫: '脩', 燠: '奧', 趩: '異', 潩: '異', 鷞: '爽', 鹼: '僉', 䮔: '垂' };
/* 返回 { of: 每一段属于第几块, k: [每块是什么部件], top: [每块归哪个直接部件] }。部件自己还能拆的，照它单独成字时的样子对过来 */
function leaves(c, depth = 0) {
  if (memo.has(c)) return memo.get(c); const g = J[c], L = lines(c), n = L.length, mine = g.o && L.src.map(j => g.o[j]);
  let out; if (!g.p || g.p.length < 2 || !g.o || depth > 7) out = { of: L.map(() => 0), k: [c], top: [0] };
  else {
    out = { of: new Array(n).fill(0), k: [], top: [] };
    g.p.forEach((k, i) => {
      const at = []; mine.forEach((o, j) => { if (o === i) at.push(j); }); if (!at.length) return;
      const block = (idx, name, sub) => { const id = out.k.push(name) - 1; out.top.push(i); if (sub !== undefined) (out.sub ||= {})[id] = sub; for (const j of idx) out.of[j] = id; };
      const split = (idx, k, sub) => { const S = idx.map(j => L[j]), t = [k, ...(省写[k] || []).map((_, n) => k + '/' + n)].map(v => (J[v] && J[v].p ? carry(v, S, depth) : null)).filter(Boolean).sort((x, y) => x.e - y.e)[0]; if (!t) return block(idx, k, sub); const ids = [...new Set(t.of)]; for (const q of ids) block(idx.filter((_, x) => t.of[x] === q), t.k[q], sub); };
      if (!J[k] && g.m && g.m[i]) { const [idx, own] = g.m[i], of = L.src.map(j => own[idx.indexOf(j)]); [...new Set(own)].forEach(q => split(at.filter(j => of[j] === q), plan.parts[k][q], q)); } else if (WHOLE[c] === k) block(at, k); else split(at, k);
    });
  }
  memo.set(c, out); return out;
}
function carry(k, S, depth) {                                 // 把「相」自己的分法搬到「湘」里的「相」上
  const T = leaves(k, depth + 1); if (T.k.length < 2) return null; const A = cloud(lines(k)), B = cloud(S), one = f => { let s = 0; for (let i = 0; i < A.n; i++) { const j = f.r[i] * 4, dx = f.ax + f.sx * A.v[i * 4] - B.v[j], dy = f.ay + f.sy * A.v[i * 4 + 1] - B.v[j + 1]; s += Math.min(0.15, hyp(dx, dy)); } return s / A.n + f.e; };
  // 混进了旁边部件的一笔时，框会偏：偏了的话，把框的一边往里收一截再试
  let f = fit(A, B, 6); if (f.e > 0.035) for (const from of [[0.18, 0, 0.82, 1], [0, 0, 0.82, 1], [0, 0.18, 1, 0.82], [0, 0, 1, 0.82]]) { const g = fit(A, B, 6, from); if (one(g) < one(f)) f = g; } if (f.e > 0.09) return null;
  const vote = S.map(() => new Map()); for (let j = 0; j < B.n; j++) { const m = vote[B.of[j]], id = T.of[A.of[f.q[j]]]; m.set(id, (m.get(id) || 0) + 1); } let of = vote.map(m => [...m].sort((a, b) => b[1] - a[1])[0][0]);
  if (new Set(of).size !== T.k.length) return null;
  // 贴着边界、拿不准的一段，换给隔壁的部件试试：两个部件各按自己的框重比，都更像自己了才换
  const gap = S.map(() => T.k.map(() => 0)), cnt = S.map(() => 0); for (let j = 0; j < B.n; j++) { const d = T.k.map(() => 9), x = B.v[j * 4], y = B.v[j * 4 + 1]; for (let i = 0; i < A.n; i++) { const id = T.of[A.of[i]], e = hyp(f.ax + f.sx * A.v[i * 4] - x, f.ay + f.sy * A.v[i * 4 + 1] - y); if (e < d[id]) d[id] = e; } d.forEach((e, id) => { gap[B.of[j]][id] += e; }); cnt[B.of[j]]++; }
  const own = lines(k), was = T.k.map((_, id) => cloud(own.filter((_, j) => T.of[j] === id), 0.075, 46)), like = (id, o) => { const P = S.filter((_, j) => o[j] === id); return P.length ? fit(was[id], cloud(P, 0.075, 46), 3).e : 1; };
  for (let round = 0; round < 3; round++) {
    let best = null; const now = T.k.map(() => -1), at = id => (now[id] < 0 ? now[id] = like(id, of) : now[id]);
    S.forEach((_, j) => gap[j].forEach((d, id) => { const a = of[j]; if (id === a || (d - gap[j][a]) / cnt[j] > 0.09 || at(a) + at(id) < 0.06) return; const o = of.slice(); o[j] = id; if (!o.includes(a)) return; const x = like(a, o), y = like(id, o), gain = at(a) + at(id) - x - y; if (gain > 0.025 && x < at(a) + 0.004 && y < at(id) + 0.004 && (!best || gain > best.gain)) best = { gain, o }; }));
    if (!best) break; of = best.o; if (process.env.YH_MOVE) console.log('换', process.env.YH_MOVE, k, T.k.join(''), best.gain.toFixed(3));
  }
  return { of, k: T.k, e: f.e };
}

// ---------------------------------------------------------------- 5. 部件的标准写法
const NEAR = 0.045, BIN = 0.42;                               // 差距在这以内算同一种写法；宽窄差出 e^0.42≈1.5 倍的，分开归纳
/* list：[{lines}…] 同一个部件在各个字里的样子。返回 [{ L: 单位框里的线, r: 宽高比, n: 由几个样子归纳 }] */
const EVEN = new Set([...'䇂矢山火羊𢆉幺糸示酉革帝𦫳至八皿宁日米雨貝非桼大丵', '黃省']);      // 本来左右对称的：照镜子时放宽一点
const FIRM = new Set([...'䇂矢山火羊𢆉幺糸帝大心交魚冫入不岳至革貝皿酉米非示丵宁桼𦫳', '黃省']);          // 端正的写法跟原图差得稍远一点也用：歪的是小图和接笔，不是字
/* 左右只差一点的（帝 的左脚断了一截）：沿中轴剪开，留下画得全的那一半，照镜子补另一半 */
function halve(f, stem) {
  const W = f.r > 1 ? 1 : f.r, H = f.r > 1 ? 1 / f.r : 1, P = f.L.map(l => resample(l.p.map(([x, y]) => [x * W, y * H]), 80)), b = bounds(P), was = P.flatMap(p => resample(p, Math.max(2, Math.ceil(length(p) / 0.035)))); let best = null;
  for (let k = -6; k <= 6; k++) for (const s of [1, -1]) {
    const c = (f.c === undefined || f.c === null ? b.cx : f.c * W) + k * 0.004, flip = p => p.map(([x, y]) => [2 * c - x, y]), L = []; let ok = true;
    P.forEach((p, i) => {
      if (!ok) return; if (p.every(q => Math.abs(q[0] - c) < 0.03)) { L.push({ p: [[c, p[0][1]], [c, p[80][1]]], closed: false, line: true }); return; }
      if (stem && !f.L[i].closed) {                            // 一头是主干、一头拐出去的：主干立直留下，拐出去的那截接着剪
        const on = p.map((q, n) => Math.abs(q[0] - c) < 0.035 && Math.abs(p[Math.min(80, n + 2)][1] - p[Math.max(0, n - 2)][1]) > 1.2 * Math.abs(p[Math.min(80, n + 2)][0] - p[Math.max(0, n - 2)][0])); let a = 0, z = 80; while (a <= 80 && on[a]) a++; while (z >= 0 && on[z]) z--;
        const cut = a > 6 && a >= 80 - z ? [0, a - 1] : 80 - z > 6 ? [z + 1, 80] : null; if (cut) { const [u, v] = cut, left = u ? p.slice(0, u + 1) : p.slice(v); L.push({ p: [[c, p[u][1]], [c, p[v][1]]], closed: false, line: true }); if (left.length < 4) return; const arm = { p: resample(left, 40) }; pull(arm, u ? 1 : 0, [c, u ? p[u][1] : p[v][1]]); const rest = arm.p; if (length(rest) < 0.04) return; const side = rest.map(q => q[0] - c); if (Math.min(...side) < -0.02 && Math.max(...side) > 0.02) { ok = false; return; } if ((side[side.length >> 1]) * s <= 0) return; L.push({ p: rest, closed: false }, { p: flip(rest), closed: false }); return; }
      }
      let q = p; if (f.L[i].closed) { const a = p.findIndex((z, n) => n && (z[0] - c) * s >= 0 && (p[n - 1][0] - c) * s < 0); if (a > 0) q = [...p.slice(a - 1, 80), ...p.slice(0, a)]; }
      const runs = []; let run = null; q.forEach((z, n) => { const on = (z[0] - c) * s > 0; if (on) { if (!run) { run = { p: [], from: n, to: n }; if (n) run.p.push([c, z[1]]); runs.push(run); } run.p.push(z.slice()); run.to = n; } else if (run) { run.p.push([c, z[1]]); run.end = true; run = null; } });
      for (const r of runs) {
        if (length(r.p) < 0.03) continue; let along = 0; for (let j = 1; j < r.p.length; j++) if (Math.abs(r.p[j][0] - c) < 0.04 && Math.abs(r.p[j][1] - r.p[j - 1][1]) > Math.abs(r.p[j][0] - r.p[j - 1][0])) along += hyp(r.p[j][0] - r.p[j - 1][0], r.p[j][1] - r.p[j - 1][1]); if (along > 0.07) { ok = false; return; }      // 贴着中轴走的是主干，照出来会成两根
        const n = r.p.length - 1, flat = (a, d) => Math.abs(d[1] - a[1]) < 0.7 * Math.abs(d[0] - a[0]), lead = e => (e ? [r.p[n], r.p[Math.max(0, n - 4)]] : [r.p[0], r.p[Math.min(n, 4)]]), cut0 = r.from > 0, cut1 = !!r.end; if (cut0 && !flat(...lead(0)) || cut1 && !flat(...lead(1))) { ok = false; return; }
        const at = e => Math.abs((e ? r.p[n] : r.p[0])[0] - c) < 0.012 && flat(...lead(e)), A = cut0 || at(0), B = cut1 || at(1); if (A) r.p[0][0] = c; if (B) r.p[n][0] = c; const m = flip(r.p);
        if (A && B) L.push({ p: [...r.p, ...m.slice(0, -1).reverse()], closed: true }); else if (A) L.push({ p: [...m.slice(1).reverse(), ...r.p], closed: false }); else if (B) L.push({ p: [...r.p, ...m.slice(0, -1).reverse()], closed: false }); else L.push({ p: r.p, closed: false, line: f.L[i].line && !cut0 && !cut1 }, { p: m, closed: false, line: f.L[i].line && !cut0 && !cut1 });
      }
    });
    if (!ok || !L.length) continue; const [m, e] = gap(L.flatMap(l => resample(l.p, Math.max(2, Math.ceil(length(l.p) / 0.035)))), was); if (!best || m + 2 * e < best.v) best = { v: m + 2 * e, m, c, L };
  }
  if (!best) return null; const flat = l => { const [a, z] = [l.p[0], l.p[l.p.length - 1]]; return !l.closed && Math.max(...l.p.map(q => q[1])) - Math.min(...l.p.map(q => q[1])) < 0.008; };
  return { m: best.m, f: { ...f, c: best.c / W, L: best.L.map(l => { const q = l.line || flat(l) ? [l.p[0], l.p[l.p.length - 1]] : l.p; return { closed: l.closed, line: q.length === 2, p: q.map(([x, y]) => [x / W, y / H]) }; }) } };
}
/* 小图里叉口糊成一团，接笔会接歪：言 的上头连成一个圈，矢 的腿跟竖画连成一笔。同一个部件里有端正的写法，
   就拉到歪的那个框里比一比（上下各段的高低可以挪），差得不远的，换成端正的 */
function level(F, k) {
  const see = (L, r) => { const W = r > 1 ? 1 : r, H = r > 1 ? 1 / r : 1; return L.flatMap(l => { const p = l.p.map(([x, y]) => [x * W, y * H]); return resample(p, Math.max(2, Math.ceil(length(p) / 0.035))); }); };
  const tilt = f => { const P = see(f.L, f.r), b = bounds([P]); let m = 9; for (let k = -6; k <= 6; k++) m = Math.min(m, gap(P.map(([x, y]) => [2 * (b.cx + k * 0.005) - x, y]), P)[0]); return m; }, off = F.map(tilt), good = F.filter((f, i) => off[i] < 0.012 && f.c !== undefined && f.c !== null), way = [-0.12, -0.08, -0.04, 0, 0.04, 0.08, 0.12];
  return F.map((f, i) => {
    // 舊 头上的羊角，跟单独的 𦫳 写法不同，不借
    if (off[i] < 0.015) return f; const h = halve(f); if (h && h.m < 0.06) return h.f; if (k === '𦫳') { const h = halve(f, true); return h && h.m < 0.08 ? h.f : f; } const T = see(f.L, f.r); let best = null;
    for (const g of good) if (Math.max(g.r / f.r, f.r / g.r) < 3) for (const a of way) for (const b of way) { const L = g.L.map(l => ({ ...l, p: l.p.map(([x, y]) => [x, y + 6.75 * y * (1 - y) * (a * (1 - y) + b * y)]) })), [m, e] = gap(see(L, f.r), T); if (!best || m + 2 * e < best.v) best = { v: m + 2 * e, m, L, g }; }
    if (!best || best.m >= 0.11) return f; const got = { ...f, L: best.L, c: best.g.c, sign: best.g.sign };
    // 走势还差一点的（矢 的两臂张得多开），顺着歪的那个和它的镜像再弯一弯；弯完仍然端正，才用
    const u = 0.5, W = (f.r > 1 ? 1 : f.r) * u, H = (f.r > 1 ? 1 / f.r : 1) * u, own = f.L.map(l => l.p.map(([x, y]) => [x * W, y * H])), cx = got.c * W, both = dots([...own, ...own.map(p => p.map(([x, y]) => [2 * cx - x, y]))], 0.012), z = flex({ X: 0, Y: 0, sx: W, sy: H, F: got }, both, both, u); if (!z || z.G.c === undefined || z.G.length !== got.L.length) return got;
    const bent = { ...got, L: z.G.map(l => ({ p: l.p.map(([x, y]) => [x / W, y / H]), closed: l.closed, line: !!l.line })), c: z.G.c / W }; return tilt(bent) < 0.012 && gap(see(bent.L, f.r), T)[1] < gap(see(got.L, f.r), T)[1] * 0.85 ? bent : got;
  });
}
function forms(list, own, T) {
  const I = list.map(t => ({ ...cloud(t.lines), lines: t.lines, s: cloud(t.lines, 0.075, 46) })), out = []; let rest = I; const all = I.length;      // s 是粗一点的点云，归类时用，快四倍
  for (let kind = 0; kind < 5 && rest.length >= Math.max(4, all * 0.03); kind++) {
    const step = Math.max(1, Math.ceil(rest.length / 14)); let best = null, hit = []; const pool = rest.length > 80 ? rest.filter((_, i) => i % Math.ceil(rest.length / 80) === 0) : rest;
    for (let i = 0; i < rest.length; i += step) { const m = pool.filter(t => { const f = fit(rest[i].s, t.s, 3); return f.e < NEAR && f.m < 0.2; }); if (m.length > hit.length) { hit = m; best = rest[i]; } }
    if (hit.length < 3) break; const group = rest.filter(t => { const f = fit(best.s, t.s, 3); return f.e < NEAR * 1.1 && f.m < 0.22; }); rest = rest.filter(t => !group.includes(t)); if (group.length < 4) continue;
    const bins = new Map(); for (const t of group) { const k = Math.round(Math.log(t.W / t.H) / BIN); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(t); }
    for (const g of bins.values()) if (g.length >= Math.max(4, all * 0.02)) { const f = average(g, T); if (f) out.push(own ? rewire(own, f) : f); }
  }
  return out;
}
function snip(p, e, a) {                                      // 从一头剪掉 a 这么长；只挪端点的话，末端会折回来，成一个小疙瘩
  const step = () => hyp(p[1][0] - p[0][0], p[1][1] - p[0][1]); if (e) p.reverse(); while (p.length > 3 && step() <= a) { a -= step(); p.shift(); } const d = step(), t = d ? Math.min(0.9, a / d) : 0; p[0] = [p[0][0] + (p[1][0] - p[0][0]) * t, p[0][1] + (p[1][1] - p[0][1]) * t]; if (e) p.reverse();
}
/* 一组样子 → 一个平均的样子：挑最居中的一个打底，每个点沿垂直方向挪到大家的中间，笔的两头按大家的长短 */
const sign = (D, F) => [0, F.more || 0].map(n => D.length - n + '/' + D.filter(l => l.closed).length);       // 几笔、几个圈：拆叉以后的、以前的
function average(g, T = 0.05) {
  const pick = g.length > 40 ? g.filter((_, i) => Math.floor(i * 40 / g.length) !== Math.floor((i - 1) * 40 / g.length)) : g, C = pick.map(t => chain(t.lines)), cnt = new Map(); for (const c of C) cnt.set(c.length, (cnt.get(c.length) || 0) + 1); const usual = [...cnt].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  const seeds = pick.map((t, i) => [t, C[i]]).filter(q => q[1].length === usual).slice(0, 10); let base = null, bv = 1e9; for (const [t, c] of seeds) { let s = 0; for (const u of pick) s += fit(t.s, u.s, 3).e; if (s < bv) { bv = s; base = [t, c]; } }
  const [t0, c0] = base, r = Math.exp(median(g.map(t => Math.log(t.W / t.H)))), W = r > 1 ? 1 : r, H = r > 1 ? 1 / r : 1;      // 在真实的宽高比里归纳
  let L = c0.map((c, id) => ({ id, closed: c.closed, p: resample(c.p.map(([x, y]) => [(x - t0.b.cx) / t0.W * W, (y - t0.b.cy) / t0.H * H]), Math.max(6, Math.min(70, Math.round(length(c.p) / t0.S / 0.022)))) }));
  const touch = joints(L, 0.022);                               // 打底的那个样子里，哪一头顶着哪一笔：平均以后还得顶着
  for (let round = 0; round < 3; round++) {
    const v = [], A = { v: null, n: 0 }; for (const { p } of L) p.forEach((q, i) => { const d = unit(sub(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)])); v.push(q[0] / W + 0.5, q[1] / H + 0.5, d[0], d[1]); }); A.v = Float64Array.from(v); A.n = v.length / 4;
    const off = Array.from({ length: A.n }, () => []), tip = L.map(() => [[], []]);
    for (const t of pick) {
      const f = fit(A, t, 4), Q = []; for (let j = 0; j < t.n; j++) { const d = unit([t.v[j * 4 + 2] / f.sx * W, t.v[j * 4 + 3] / f.sy * H]); Q.push([((t.v[j * 4] - f.ax) / f.sx - 0.5) * W, ((t.v[j * 4 + 1] - f.ay) / f.sy - 0.5) * H, d[0], d[1]]); }
      let k = 0; L.forEach(({ p, closed }, li) => {
        const n = p.length - 1; p.forEach((q, i) => {
          const d = unit(sub(p[Math.min(n, i + 1)], p[Math.max(0, i - 1)])); let bd = 0.07 * 0.07, b = null; for (const z of Q) { const dx = z[0] - q[0], dy = z[1] - q[1], along = dx * d[0] + dy * d[1], c = d[0] * z[2] + d[1] * z[3], e = dx * dx + dy * dy + 0.01 * (1 - c * c); if (e < bd && Math.abs(along) < 0.035) { bd = e; b = dy * d[0] - dx * d[1]; } } if (b !== null) off[k + i].push(b);
          if (!closed && (i === 0 || i === n)) { const o = i ? 1 : -1; const on = []; for (const z of Q) { const dx = z[0] - q[0], dy = z[1] - q[1], a = (dx * d[0] + dy * d[1]) * o, c = Math.abs(dy * d[0] - dx * d[1]); if (Math.abs(a) < 0.09 && c < 0.03 && Math.abs(d[0] * z[2] + d[1] * z[3]) > 0.85) on.push(a); } if (on.length) { on.sort((x, y) => x - y); let far = on[0]; for (const a of on) { if (a - far > Math.max(0.03, 2.2 / t.n * 2) && a > 0.012) break; far = a; } tip[li][i ? 1 : 0].push(far); } }
        }); k += p.length;
      });
    }
    let k = 0; const need = Math.max(2, pick.length * 0.3), mid = a => { a.sort((x, y) => x - y); const c = Math.floor(a.length * 0.2), t = a.slice(c, a.length - c); return t.reduce((x, y) => x + y, 0) / t.length; };
    L = L.map(({ p, closed, id }, li) => {
      const n = p.length - 1, o = p.map(() => 0).map((_, i) => (off[k + i].length >= need ? mid(off[k + i]) : 0)); k += p.length; const s = o.map((x, i) => (closed ? (o[(i + n - 1) % n] + 2 * x + o[(i + 1) % n]) / 4 : i && i < n ? (o[i - 1] + 2 * x + o[i + 1]) / 4 : x));
      const m = p.map((q, i) => { const d = unit(sub(p[Math.min(n, i + 1)], p[Math.max(0, i - 1)])); return [q[0] - d[1] * s[i], q[1] + d[0] * s[i]]; });
      if (!closed) for (const e of [0, 1]) if (tip[li][e].length >= need) { const a = clamp(mid(tip[li][e]), -0.05, 0.05); if (a < 0) { snip(m, e, -a); continue; } const z = m.length - 1, q = e ? m[z] : m[0], d = unit(sub(q, e ? m[z - 1] : m[1])); m[e ? z : 0] = [q[0] + d[0] * a, q[1] + d[1] * a]; }
      if (closed) m[n] = m[0].slice();
      return { id, closed, p: resample(m, n) };
    });
  }
  const all = shape(L, 1, T, { tol: g.length > 12 ? 0.011 : 0.013, flat: 0.0075, run: 0.24, near: 0.03, touch }), un = ([x, y]) => [x / W + 0.5, y / H + 0.5];
  const D = Object.assign(all.filter((d, i) => all.length < 3 || length(d.p) > 0.052 || !all.some((o, j) => j !== i && length(o.p) > length(d.p) && d.p.some(q => near(q, resample(o.p, 120))[0] < 0.012))), { c: all.c });      // 贴在别的笔上的一丁点碎笔，是骨架图带出来的，不要
  return { L: D.map(d => ({ p: d.p.map(un), closed: d.closed, line: !!d.line })), r, n: g.length, sign: sign(D, all), c: D.c === undefined ? undefined : D.c / W + 0.5 };
}

/* 大家的平均样子，笔画未必接得对：小图里「豆」的圈和左腿糊在一起，会连成一笔。单独成字的那张图大，看得清，
   两边笔画数对不上时，拿它的笔画去就平均样子的走势；就得上就换成它的 */
function rewire(S1, f) {
  if (S1.sign.some((s, i) => s === f.sign[i])) return f; const k = 0.5, W = (f.r > 1 ? 1 : f.r) * k, H = (f.r > 1 ? 1 / f.r : 1) * k;
  const P = f.L.map(l => l.p.map(([x, y]) => [x * W, y * H])), b = bounds(P), mine = dots(P, 0.012), at = place(S1, mine, mine, { X: b.x0, Y: b.y0, sx: Math.max(b.w, 0.07), sy: Math.max(b.h, 0.07) }), g = flex({ ...at, F: S1 }, mine, mine, k);
  if (!g || g.far > 0.0085 || g.off > 0.03 || g.m > 0.055 || g.lost > 0.03) return f;
  return { L: g.G.map(l => ({ p: l.p.map(([x, y]) => [x / W, y / H]), closed: l.closed, line: !!l.line })), r: f.r, n: f.n, c: g.G.c === undefined ? undefined : g.G.c / W };
}

function single(k, T = 0.045) {                                          // 只有自己一个样子的
  const L = lines(k), b = bounds(L), S = Math.max(b.w, b.h), D = shape(chain(L), S, T * S), W = Math.max(b.w, S * 0.14), H = Math.max(b.h, S * 0.14); return { L: D.map(d => ({ p: d.p.map(([x, y]) => [(x - b.cx) / W + 0.5, (y - b.cy) / H + 0.5]), closed: d.closed, line: !!d.line })), r: W / H, n: 1, sign: sign(D, D), c: D.c === undefined ? undefined : (D.c - b.cx) / W + 0.5 };
}
// ---------------------------------------------------------------- 6. 拼成一个字
/* 一种写法的点云：u v 在单位框里，n 个点；真实宽高比下每 0.03 一点 */
const cloudOf = (F, thin) => (F[thin ? 'thin' : 'cloud'] ||= (() => { const v = [], W = F.r > 1 ? 1 : F.r, H = F.r > 1 ? 1 / F.r : 1; F.L.forEach(({ p }) => { const q0 = p.map(([x, y]) => [x * W, y * H]), n = Math.max(2, Math.round(length(q0) / (thin ? 0.075 : 0.034))), q = resample(q0, n); q.forEach((z, i) => { const a = q[Math.max(0, i - 1)], c = q[Math.min(n, i + 1)], l = hyp(c[0] - a[0], c[1] - a[1]) || 1; v.push(z[0] / W, z[1] / H, (c[0] - a[0]) / l, (c[1] - a[1]) / l); }); }); return { v: Float64Array.from(v), n: v.length / 4 }; })());
/* 字里的点云，用字的坐标：每 0.02 一点；of 是它在第几段 */
function dots(L, step = 0.02) { const v = [], of = []; L.forEach((p, li) => { const n = Math.max(2, Math.round(length(p) / step)), q = resample(p, n); q.forEach((z, i) => { const a = q[Math.max(0, i - 1)], c = q[Math.min(n, i + 1)], l = hyp(c[0] - a[0], c[1] - a[1]) || 1; v.push(z[0], z[1], (c[0] - a[0]) / l, (c[1] - a[1]) / l); of.push(li); }); }); return { v: Float64Array.from(v), of, n: of.length, long: L.reduce((s, p) => s + length(p), 0) }; }
const near2 = (W, b, m = 0.09) => { const v = []; for (let i = 0; i < W.v.length; i += 4) { const x = W.v[i], y = W.v[i + 1]; if (x > b.x0 - m && x < b.x1 + m && y > b.y0 - m && y < b.y1 + m) v.push(x, y, W.v[i + 2], W.v[i + 3]); } return { v: Float64Array.from(v), n: v.length / 4 }; };      // 只看部件周围的那些点
const FAR = 0.036;                                            // 差到这么远（字高的 3.6%，约三个像素）就算没对上
/* 把写法 F 放进字里：先照归它的那几段定个大概，再看整个字的笔画微调。锚点 X Y 是单位框左上角，拉伸 sx sy 是框的宽高 */
function place(F, mine, whole, box, it = 6, thin = false) {
  const A = cloudOf(F, thin), a = A.v, na = A.n, nb = mine.n, T = new Float64Array(na * 4), r = new Int32Array(na), D = new Float64Array(na), q = new Int32Array(nb), E = new Float64Array(nb); let { X, Y, sx, sy } = box; const sx0 = sx, sy0 = sy;
  for (let k = 0; ; k++) {
    for (let i = 0; i < na * 4; i += 4) { const u = a[i + 2] * sx, v = a[i + 3] * sy, l = hyp(u, v) || 1; T[i] = X + sx * a[i]; T[i + 1] = Y + sy * a[i + 1]; T[i + 2] = u / l; T[i + 3] = v / l; }
    const B = k < 3 ? mine : whole; closest(T, B.v, r, D); closest(mine.v, T, q, E);
    if (k === it) break; let w0 = 0, x1 = 0, y1 = 0, u1 = 0, v1 = 0, xx = 0, yy = 0, xu = 0, yv = 0;
    const put = (x, y, u, v, d) => { const w = 1 / (1 + (d / 0.0006) ** 1.5); w0 += w; x1 += w * x; y1 += w * y; u1 += w * u; v1 += w * v; xx += w * x * x; yy += w * y * y; xu += w * x * u; yv += w * y * v; };
    for (let i = 0; i < na; i++) put(a[i * 4], a[i * 4 + 1], B.v[r[i] * 4], B.v[r[i] * 4 + 1], D[i]); for (let j = 0; j < nb; j++) put(a[q[j] * 4], a[q[j] * 4 + 1], mine.v[j * 4], mine.v[j * 4 + 1], E[j]);
    const vx = xx - x1 * x1 / w0, vy = yy - y1 * y1 / w0; if (vx > 2e-3 * w0) sx = clamp((xu - x1 * u1 / w0) / vx, sx0 * 0.6, sx0 * 1.7); if (vy > 2e-3 * w0) sy = clamp((yv - y1 * v1 / w0) / vy, sy0 * 0.6, sy0 * 1.7); X = (u1 - sx * x1) / w0; Y = (v1 - sy * y1) / w0;
  }
  // 好不好：e、back 连方向一起算，用来挑写法；off、lost、m 只看位置，用来决定用不用
  let s = 0, far = 0, off = 0, m = 0; for (let i = 0; i < na; i++) { const d = hyp(T[i * 4] - whole.v[r[i] * 4], T[i * 4 + 1] - whole.v[r[i] * 4 + 1]); s += Math.min(Math.sqrt(D[i]), 0.1); far += Math.min(d, 0.1); if (d > FAR) off++; if (d > m) m = d; } let t = 0, lost = 0; for (let j = 0; j < nb; j++) { t += Math.min(Math.sqrt(E[j]), 0.1); if (hyp(mine.v[j * 4] - T[q[j] * 4], mine.v[j * 4 + 1] - T[q[j] * 4 + 1]) > FAR) lost++; }
  return { X, Y, sx, sy, e: s / na, far: far / na, off: off / na, m, back: t / nb, lost: lost / nb };
}
/* 放好以后还差一点的：让写法顺着原来的笔画弯一弯。几条笔画、怎么相接，都照写法；走势照原图。
   每个点看离它最近的原笔画（只看垂直方向，笔头才看长短），得到一串想挪的量，在 Σw|u-t|² + a·Σ|Δu|² + b·Σ|Δ²u|² 最小的意义下磨平，再一起挪；接在一起的点，挪得一样多 */
function smoothly(t, w, a, b) {                               // t：每点想挪多少；w：每点的份量
  const n = t.length, A = [0, 1, 2].map(() => new Float64Array(n)); for (let i = 0; i < n; i++) A[0][i] = w[i] + 1e-6;
  const add = (c, k) => { for (let i = 0; i + c.length <= n; i++) for (let x = 0; x < c.length; x++) for (let y = x; y < c.length; y++) A[y - x][i + x] += k * c[x] * c[y]; }; add([-1, 1], a); add([1, -2, 1], b);
  const D = new Float64Array(n), L = [0, 1, 2].map(() => new Float64Array(n)); for (let j = 0; j < n; j++) { let d = A[0][j]; for (let k = 1; k <= 2 && j - k >= 0; k++) d -= L[k][j - k] ** 2 * D[j - k]; D[j] = d; if (j + 1 < n) { let s = A[1][j]; if (j >= 1) s -= L[2][j - 1] * L[1][j - 1] * D[j - 1]; L[1][j] = s / d; } if (j + 2 < n) L[2][j] = A[2][j] / d; }
  const out = [0, 1].map(ax => { const y = new Float64Array(n); for (let i = 0; i < n; i++) { let s = w[i] * t[i][ax]; for (let k = 1; k <= 2 && i - k >= 0; k++) s -= L[k][i - k] * y[i - k]; y[i] = s; } for (let i = 0; i < n; i++) y[i] /= D[i]; for (let i = n - 1; i >= 0; i--) for (let k = 1; k <= 2 && i + k < n; k++) y[i] -= L[k][i] * y[i + k]; return y; }); return t.map((_, i) => [out[0][i], out[1][i]]);
}
/* 一串点 → 最贴近它们的一条直线；原来横平竖直的（d 是原来的方向），方向不变 */
function rule(p, d) {
  const n = p.length, x = p.reduce((s, q) => s + q[0], 0) / n, y = p.reduce((s, q) => s + q[1], 0) / n; if (Math.min(Math.abs(d[0]), Math.abs(d[1])) > 0.2) { let a = 0, b = 0, c = 0; for (const q of p) { a += (q[0] - x) ** 2; b += (q[0] - x) * (q[1] - y); c += (q[1] - y) ** 2; } const t = Math.atan2(2 * b, a - c) / 2, e = [Math.cos(t), Math.sin(t)]; d = e[0] * d[0] + e[1] * d[1] < 0 ? [-e[0], -e[1]] : e; }
  const at = q => { const k = (q[0] - x) * d[0] + (q[1] - y) * d[1]; return [x + d[0] * k, y + d[1] * k]; }; return [at(p[0]), at(p[n - 1])];
}
function flex(f, mine, whole, size) {
  const was = f.F.L.map(l => l.p.map(([x, y]) => [f.X + f.sx * x, f.Y + f.sy * y])), R = f.F.L.map((l, i) => { const p = was[i]; return { q: resample(p, clamp(Math.round(length(p) / 0.018), 3, 70)), closed: l.closed, line: !l.closed && l.p.length === 2, len: length(p) }; }), J = [], all = () => { const v = [], at = []; R.forEach((s, i) => s.q.forEach((z, k) => { const n = s.q.length - 1, a = s.q[Math.max(0, k - 1)], c = s.q[Math.min(n, k + 1)], l = hyp(c[0] - a[0], c[1] - a[1]) || 1; v.push(z[0], z[1], (c[0] - a[0]) / l, (c[1] - a[1]) / l); at.push([i, k]); })); return { v: Float64Array.from(v), at, n: at.length }; };
  R.forEach((s, i) => { if (!s.closed) for (const e of [0, 1]) { const q = e ? s.q[s.q.length - 1] : s.q[0]; let bd = 0.012, hit = null; R.forEach((o, j) => { if (j === i) return; const [d, k] = near(q, resample(o.q, 120)); if (d < bd) { bd = d; hit = { i, e, j, u: k / 120 }; } }); if (hit) J.push(hit); } });
  for (let it = 0; it < 10; it++) {
    const A = all(), B = it < 4 ? mine : whole, r = new Int32Array(A.n), D = new Float64Array(A.n), q = new Int32Array(mine.n), E = new Float64Array(mine.n), lim = 0.11 - it * 0.006, soft = 0.03, W = R.map(s => new Float64Array(s.q.length)), V = R.map(s => s.q.map(() => [0, 0])); closest(A.v, B.v, r, D); closest(mine.v, A.v, q, E);
    const pull = (x, dx, dy, c) => { const d = hyp(dx, dy); if (d > lim) return; const [i, k] = A.at[x], s = R[i], end = !s.closed && (k === 0 || k === s.q.length - 1), w = c / (1 + (d / soft) ** 2), u = A.v[x * 4 + 2], v = A.v[x * 4 + 3]; if (!end) { const m = -dx * v + dy * u; dx = -m * v; dy = m * u; } W[i][k] += w; V[i][k][0] += w * dx; V[i][k][1] += w * dy; };
    for (let x = 0; x < A.n; x++) { const b = r[x] * 4; pull(x, B.v[b] - A.v[x * 4], B.v[b + 1] - A.v[x * 4 + 1], Math.abs(A.v[x * 4 + 2] * B.v[b + 2] + A.v[x * 4 + 3] * B.v[b + 3]) > 0.6 ? 1 : 0.15); } for (let j = 0; j < mine.n; j++) { const a = q[j] * 4; pull(q[j], mine.v[j * 4] - A.v[a], mine.v[j * 4 + 1] - A.v[a + 1], Math.abs(A.v[a + 2] * mine.v[j * 4 + 2] + A.v[a + 3] * mine.v[j * 4 + 3]) > 0.6 ? 1 : 0.15); }
    const goal = V.map((v, i) => v.map((z, k) => (W[i][k] ? [z[0] / W[i][k], z[1] / W[i][k]] : [0, 0]))), b = [6000, 6000, 3000, 1500, 800, 500, 300, 200, 150, 120][it], a = it < 4 ? 4 : 1.5; let U = R.map((_, i) => smoothly(goal[i], W[i], a, b));
    for (let k = 0; k < 2; k++) { for (const { i, e, j, u } of J) { const x = e ? R[i].q.length - 1 : 0, y = Math.round(u * (R[j].q.length - 1)), m = [0, 1].map(z => (U[i][x][z] + U[j][y][z]) / 2); goal[i][x] = m; W[i][x] = 60; goal[j][y] = m; W[j][y] = 60; } if (J.length) U = R.map((_, i) => smoothly(goal[i], W[i], a, b)); }
    R.forEach((s, i) => { const p = s.q.map((z, k) => [z[0] + U[i][k][0], z[1] + U[i][k][1]]); if (s.line) { s.q = resample(rule(p, unit(sub(s.q[s.q.length - 1], s.q[0]))), p.length - 1); return; } if (s.closed) { const n = p.length - 1, m = [(p[0][0] + p[n][0]) / 2, (p[0][1] + p[n][1]) / 2]; p[0] = m; p[n] = m.slice(); } s.q = resample(p, p.length - 1); });
  }
  if (R.some(s => length(s.q) < 0.6 * s.len || length(s.q) > 1.65 * s.len)) return null; const touch = J.map(h => ({ i: h.i, s: h.e, j: h.j, t: h.u, end: !R[h.j].closed && (h.u < 0.03 || h.u > 0.97) })), G = design(R.map((s, id) => ({ id, p: s.q, closed: s.closed })), 1, Math.min(0.03, 0.07 * size), { tol: 0.007, touch, ...(size < 0.4 ? { run: 0.16 } : {}) }), A = dots(G.map(l => l.p)), r = new Int32Array(A.n), D = new Float64Array(A.n), q = new Int32Array(mine.n), E = new Float64Array(mine.n); if (G.length < R.length) return null; closest(A.v, whole.v, r, D); closest(mine.v, A.v, q, E);
  let far = 0, off = 0, m = 0, lost = 0, e = 0; for (let i = 0; i < A.n; i++) { const d = hyp(A.v[i * 4] - whole.v[r[i] * 4], A.v[i * 4 + 1] - whole.v[r[i] * 4 + 1]); far += d; e += Math.sqrt(D[i]); if (d > 0.03) off++; if (d > m) m = d; } for (let j = 0; j < mine.n; j++) { const d = hyp(mine.v[j * 4] - A.v[q[j] * 4], mine.v[j * 4 + 1] - A.v[q[j] * 4 + 1]); if (d > 0.03) lost++; }
  // 本来不挨着的笔头，弯完撞到了别的笔上：放错了地方，不要
  const tips = P => P.map((p, i) => (R[i].closed ? null : [p[0], p[p.length - 1]].map(q => Math.min(1, ...P.map((o, j) => (j === i ? 1 : near(q, resample(o, 80))[0])))))), t0 = tips(was), t1 = G.length === R.length ? tips(G.map(l => l.p)) : null;
  if (t1 && t0.some((t, i) => t && t.some((d, e) => d > 0.026 && d > 0.05 * size && t1[i][e] < 0.011))) return null;
  // bent：平均挪了多远（整体平移、伸缩不算弯）；twice：比原来的笔画长出多少（两笔叠在一处就会长）
  let bent = 0, k = 0; R.forEach((s, i) => { const o = resample(was[i], s.q.length - 1); s.q.forEach((z, j) => { bent += hyp(z[0] - o[j][0], z[1] - o[j][1]); k++; }); }); bent /= k * size; const twice = G.reduce((t, l) => t + length(l.p), 0) / mine.long - 1;
  return { ...f, G, far: far / A.n, off: off / A.n, m, lost: lost / mine.n, bent, twice, v: e / A.n + 0.4 * off / A.n + 0.4 * lost / mine.n + 0.15 * bent + 0.05 * Math.max(0, twice - 0.04) };
}
/* 左右翻过来的写法（門的右半边就是翻过来的戶）。编号加 1000；本来就左右对称的不用翻 */
const ring = F => F.ring ??= F.L.length === 1 && (F.L[0].closed || (() => { const W = F.r > 1 ? 1 : F.r, H = F.r > 1 ? 1 / F.r : 1, p = F.L[0].p.map(([x, y]) => [x * W, y * H]), a = p[0], b = p[p.length - 1]; return length(p) > 4.5 * Math.max(hyp(a[0] - b[0], a[1] - b[1]), 0.01); })());      // 只有一笔，绕成一圈或差不多一圈的（口）：压扁了就成了两道重叠的线，要跟多笔的一样管
const turn = F => F.turn || (F.turn = { r: F.r, n: F.n, L: F.L.map(l => ({ ...l, p: l.p.map(([x, y]) => [1 - x, y]).reverse() })) }), TURN = 1000;
/* 几笔：三笔的头交在一点的叉，是从两笔拆开来的，少算一笔 */
const count = F => (F.k ||= (() => { const W = F.r > 1 ? 1 : F.r, H = F.r > 1 ? 1 / F.r : 1, E = F.L.flatMap(l => (l.closed ? [] : [l.p[0], l.p[l.p.length - 1]].map(([x, y]) => [x * W, y * H]))); let n = 0; const used = new Set(); E.forEach((e, i) => { if (used.has(i)) return; const g = E.map((q, j) => (!used.has(j) && hyp(q[0] - e[0], q[1] - e[1]) < 0.02 ? j : -1)).filter(j => j >= 0); if (g.length === 3) { n++; for (const j of g) used.add(j); } }); return F.L.length - n; })());
function settle(c, L, T, whole, lib) {                       // 每个部件挑出放得下的几种写法，好的在前
  return T.k.map((k, id) => {
    const S = L.filter((_, j) => T.of[j] === id), b = bounds(S), size = Math.max(b.w, b.h), w = Math.max(b.w, size * 0.14), h = Math.max(b.h, size * 0.14), box = { X: b.cx - w / 2, Y: b.cy - h / 2, sx: w, sy: h }, mine = dots(S), few = dots(S, 0.055), round = near2(whole, b), all = lib[k] || [], total = all.reduce((s, F) => s + F.n, 0), dear = F => (F.n === 1 ? 0.006 : F.n < 6 && F.n < total * 0.12 ? 0.004 : 0);
    const gapy = w * h / S.reduce((t, p) => t + length(p), 0), loose = clamp((0.085 - gapy) / 0.04, 0, 1), lim = { far: 0.0135 + 0.0075 * loose, off: 0.05 + 0.12 * loose, m: 0.07 + 0.02 * loose, cover: 0.031 + 0.02 * loose }, wide = { far: 0.0185 + 0.0075 * loose, off: 0.12 + 0.1 * loose, m: 0.088 + 0.02 * loose, lost: 0.12 + 0.08 * loose };      // 笔画之间平均隔多远；挤成一团的小部件，原图（80 像素高）里已经糊了，宁可信标准写法
    // 太挤的不套：两笔以上的写法、绕成一圈的写法，压到不足字高的 4%，会叠成一个疙瘩；三笔以上的更早就会糊；压得走了形的也不算
    const tight = f => { const n = count(f.F), w = Math.min(f.sx, f.sy), r = f.sx / f.sy / f.F.r, v = f.sx < f.sy ? r : 1 / r; return (n > 1 || ring(f.F)) && (w < 0.04 || w < 0.055 && v < 0.7) || n > 2 && (w < 0.07 && v < 0.9 || w < 0.086 && v < 0.8 || n > 5 && w < 0.09); }, same = f => !tight(f) && (f.F.L.length < 2 && !ring(f.F) || Math.abs(Math.log(f.F.r / (f.sx / f.sy))) < 0.75);
    const look = process.env.YH_LOOK, tell = f => `[${f.n}] 差${f.e.toFixed(4)} 位${f.far.toFixed(4)} 出${f.off.toFixed(2)} 回${f.back.toFixed(4)} 漏${f.lost.toFixed(2)} 远${f.m.toFixed(3)}`, round4 = f => 0.006 * Math.abs(Math.log(f.F.r / (f.sx / f.sy))) + dear(f.F);
    const pick = list => {                                    // list：[写法, 编号]
      const quick = list.map(([F, n]) => { const f = { ...place(F, few, few, box, 3, true), F, n }; return { F, n, v: f.e + f.back + round4(f) }; }).sort((x, y) => x.v - y.v).slice(0, 3), cand = quick.map(({ F, n }) => { const f = { ...place(F, mine, round, box), F, n }; f.v = f.e + f.back + 0.4 * f.off + 0.25 * f.lost + round4(f); return f; }).sort((x, y) => x.v - y.v); if (look) console.log(c, k, cand.map(tell).join('  '));
      const stiff = cand.filter(f => f.far < lim.far && f.off < lim.off && f.m < lim.m && same(f));
      // 直接放不下的，弯一弯再看
      const soft = stiff.length && stiff[0].lost < 0.06 ? [] : cand.filter(f => f.far < 0.045 && same(f)).map(f => flex(f, mine, round, size)).filter(f => f && f.far < 0.0115 && f.off < 0.05 + 0.03 * loose && f.m < 0.065 && f.lost < 0.05 + 0.1 * loose).sort((x, y) => x.v - y.v);
      if (FIRM.has(k)) {                                      // 端正的写法：先用直接放的，差得稍远也算；弯一弯去贴原图的，排在后面
        const near = cand.filter(f => f.F.c !== undefined && f.F.c !== null && f.far < 0.03 && f.off < 0.2 && f.m < 0.1 && f.lost < 0.2 && same(f)).map(f => ({ ...f, cover: T.k.length === 1 ? 9 : clamp(0.1 * size, 0.05, 0.09) })); if (near.length) return { near: cand[0], cand: [...near, ...soft], good: near.length };
      }
      const rest = cand.filter(f => !stiff.includes(f) && f.far < wide.far && f.off < wide.off && f.m < wide.m && f.lost < wide.lost && same(f)).map(f => ({ ...f, cover: Math.min(0.031 + 0.045 * loose, Math.max(0.031, 0.12 * size)) }));
      return { near: cand[0], cand: [...stiff, ...soft, ...rest], good: stiff.length };
    };
    let got = pick(all.map((F, n) => [F, n])); const pair = T.k.some((q, o) => o !== id && q === k);
    if (!got.cand.length || pair) { const back = all.map((F, n) => [F, n]).filter(([F]) => F.c === undefined || F.c === null).map(([F, n]) => [turn(F), n + TURN]), g = back.length ? pick(back) : null; if (g && g.cand.length) got = got.cand.length ? { ...got, cand: [...got.cand, ...g.cand].sort((x, y) => !!x.G - !!y.G || x.v - y.v) } : g; }
    return { k, id, S, size, near: got.near, cover: lim.cover, cand: got.cand, at: 0 };
  });
}
/* 两组笔画互相看，最远差多少 */
function drift(P, S) { const a = dots(P, 0.015), b = dots(S, 0.015), far = (x, y) => { const r = new Int32Array(x.n), D = new Float64Array(x.n); closest(x.v, y.v, r, D); let m = 0; for (let i = 0; i < x.n; i++) { const j = r[i] * 4, d = hyp(x.v[i * 4] - y.v[j], x.v[i * 4 + 1] - y.v[j + 1]); if (d > m) m = d; } return m; }; return Math.max(far(a, b), far(b, a)); }
/* A 的点有几成落在 B 上（隔得近，方向也一样） */
function covered(A, B) { const r = new Int32Array(A.n), D = new Float64Array(A.n); closest(A.v, B.v, r, D); let n = 0; for (let i = 0; i < A.n; i++) { const a = i * 4, b = r[i] * 4; if (hyp(A.v[a] - B.v[b], A.v[a + 1] - B.v[b + 1]) < 0.026 && Math.abs(A.v[a + 2] * B.v[b + 2] + A.v[a + 3] * B.v[b + 3]) > 0.8) n++; } return n / A.n; }
/* 让开：原图里两块之间隔着一道缝，标准写法放上去却贴住、碰着了，就各往自己那头收一点（锚点和拉伸跟着改）。本来挨得更近的照原图。
   原图里就碰着的，上下的不管；左右并排、两边都用了标准写法的，多半是图小粘住了，也让开。成对的、中轴对着别人的，尽量不动，动旁边那块。返回让开了的几对 */
const SLACK = 0.065;                                          // 字高的 6.5%，原图上约五个像素；小部件按它自己的两成算
const SEAM = 0.05;                                             // 两笔的中线至少隔字高的 5%，约两笔的粗细
function apart(put, laid, own, still) {
  const near1 = (A, B, need) => { let s = 0, m = 1e9; for (let i = 0; i < A.length; i += 4) { let d = 1e9; for (let j = 0; j < B.length; j += 4) { const x = A[i] - B[j], y = A[i + 1] - B[j + 1], e = x * x + y * y; if (e < d) d = e; } d = Math.sqrt(d); if (d < m) m = d; if (d < need) s += need - d; } return [s * 0.02, m]; };
  const D = put.map(p => dots(laid(p).map(l => l.p)).v), O = put.map(p => dots(p.S).v), box = D.map(v => { const b = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < v.length; i += 4) for (const k of [0, 1]) { b[k] = Math.min(b[k], v[i + k]); b[k + 2] = Math.max(b[k + 2], v[i + k]); } return b; }), left = put.map(() => 1), pairs = [];
  for (let a = 0; a < put.length; a++) for (let b = a + 1; b < put.length; b++) { const gap = near1(O[a], O[b], 0)[1], p = put[a], q = put[b], u = bounds(p.S), w = bounds(q.S), beside = gap < 0.022 && p.cand[p.at] && q.cand[q.at] && Math.min(u.x1, w.x1) - Math.max(u.x0, w.x0) < 0.25 * Math.min(u.w, w.w) && Math.min(u.y1, w.y1) - Math.max(u.y0, w.y0) > 0.3 * Math.min(u.h, w.h); pairs.push({ a, b, beside, need: beside ? 0.8 * SEAM : gap < 0.022 ? 0 : Math.min(SEAM, gap * 0.95), was: near1(D[a], D[b], 0)[1] }); }
  const lack = (q, A, B) => { if (q.need) return near1(A, B, q.need)[0] + near1(B, A, q.need)[0]; return 0.1 * Math.max(0, near1(A, B, 0)[1] - q.was - 0.012); };      // 本来碰着的，别扯开
  const pinch = (v, k, at, s) => { const o = v.slice(); for (let i = k; i < o.length; i += 4) o[i] = at + (o[i] - at) * s; return o; }, skip = new Set();
  for (let round = 0; round < 6; round++) {
    const q = pairs.filter(q => q.need && !skip.has(q)).map(q => ({ q, v: lack(q, D[q.a], D[q.b]) })).sort((x, y) => y.v - x.v)[0]; if (!q || q.v < 0.0006) break;
    const { a, b } = q.q, others = pairs.filter(r => r !== q.q && (r.a === a || r.b === a || r.a === b || r.b === b)), sum = (A, B) => lack(q.q, A, B) + others.reduce((s, r) => s + lack(r, r.a === a ? A : r.a === b ? B : D[r.a], r.b === a ? A : r.b === b ? B : D[r.b]), 0), now = sum(D[a], D[b]); let best = null;
    for (const k of [0, 1]) {
      const way = box[a][k] + box[a][k + 2] - box[b][k] - box[b][k + 2]; if (Math.abs(way) < 0.1) continue; const far = [way < 0 ? box[a][k] : box[a][k + 2], way < 0 ? box[b][k + 2] : box[b][k]], size = [box[a][k + 2] - box[a][k], box[b][k + 2] - box[b][k]];
      for (const m of [0.012, 0.022, 0.032, 0.045, 0.06]) for (const share of [[1, 0], [0, 1], [0.5, 0.5]]) {
        const s = [0, 1].map(i => (size[i] < 0.08 ? (share[i] ? 0 : 1) : 1 - m * share[i] / size[i])); if (s[0] * left[a] < 0.82 || s[1] * left[b] < 0.82) continue;
        const v = sum(share[0] ? pinch(D[a], k, far[0], s[0]) : D[a], share[1] ? pinch(D[b], k, far[1], s[1]) : D[b]) + 0.03 * m + [a, b].reduce((z, id, i) => z + (share[i] ? (put[id].mate ? 0.004 : 0) + (!k && still.has(put[id]) ? 0.003 : 0) : 0), 0);
        if (!best || v < best.v) best = { v, k, s, far };
      }
    }
    if (!best || best.v > now - 0.35 * q.v) { skip.add(q.q); continue; }
    [a, b].forEach((id, i) => { const s = best.s[i], at = best.far[i], k = best.k; if (s === 1) return; D[id] = pinch(D[id], k, at, s); left[id] *= s; for (const j of [k, k + 2]) box[id][j] = at + (box[id][j] - at) * s;
      const p = put[id], f = p.cand[p.at], to = v => at + (v - at) * s, move = L => { for (const l of L) l.p = l.p.map(z => (k ? [z[0], to(z[1])] : [to(z[0]), z[1]])); if (!k && L.c !== undefined && L.c !== null) L.c = to(L.c); };
      if (f) { const g = p.cand[p.at] = { ...f }; if (k) { g.Y = to(f.Y); g.sy *= s; } else { g.X = to(f.X); g.sx *= s; } if (g.G) { const c = g.G.c; g.G = g.G.map(l => ({ ...l })); g.G.c = c; move(g.G); } } else move(own(p)); });
  }
  return new Set(pairs.filter(q => q.beside && near1(D[q.a], D[q.b], 0)[1] > 0.025).map(q => put[q.a].id + '/' + put[q.b].id));
}
function tidy(all, own) {                                     // 收尾：贴在别的笔上的一丁点碎笔去掉；太小的圈撑开一点，圈里要看得见空白
  const len = all.map(l => length(l.p)), loop = l => l.closed || length(l.p) > 4.5 * Math.max(hyp(l.p[0][0] - l.p[l.p.length - 1][0], l.p[0][1] - l.p[l.p.length - 1][1]), 0.01);
  all = all.filter((l, i) => len[i] > (own(l) ? 0.035 : 0.012) || all.filter(o => o.id === l.id).length < 2 || !all.some((o, j) => len[j] > len[i] && l.p.some(q => near(q, resample(o.p, 120))[0] < 0.015)));
  for (const l of all) {
    const b = bounds([l.p]), want = 0.055; if (Math.max(b.w, b.h) > 0.14 || Math.min(b.w, b.h) > want || Math.max(b.w, b.h) < 0.02 || !loop(l)) continue;
    const rest = all.filter(o => o !== l).flatMap(o => resample(o.p, 60)), clear = p => p.reduce((m, q) => Math.min(m, near(q, rest)[0]), 9), now = rest.length ? clear(l.p) : 9; if (now < 0.012) continue;      // 连着别的笔的不动
    for (const t of [1, 0.7, 0.4]) { const kx = 1 + t * Math.max(0, want / Math.max(b.w, 0.01) - 1), ky = 1 + t * Math.max(0, want / Math.max(b.h, 0.01) - 1), p = l.p.map(([x, y]) => [b.cx + (x - b.cx) * kx, b.cy + (y - b.cy) * ky]); if (!rest.length || clear(p) > Math.min(0.032, now)) { l.p = p; break; } }
  }
  return all;
}
/* 原图里一根直竖贯穿上下两块，两块各画各的，拼完中间少一截的几个字：断口那头的直竖伸过去接上。
   别的字不接：原图小，两块粘在一起的太多，接了反而糊 */
const THROUGH = new Set('葉䈎童蕫䫡');
function bridge(all, L, freed, c) {
  if (!THROUGH.has(c)) return all;
  const step = 0.008, line = p => { const n = Math.max(2, Math.round(length(p) / step)); return resample(p, n); }, way = (q, i) => unit(sub(q[Math.min(q.length - 1, i + 2)], q[Math.max(0, i - 2)])), F = all.map(l => line(l.p)), D = F.map(q => q.map((_, i) => way(q, i)));
  for (const s of chain(L)) {
    if (s.closed || length(s.p) < 0.14) continue; const Q = line(s.p), up = Q.map((_, i) => Math.abs(way(Q, i)[1]) > 0.96), on = Q.map((z, i) => up[i] && F.some((q, f) => q.some((w, k) => Math.abs(w[1] - z[1]) < 0.007 && Math.abs(w[0] - z[0]) < 0.04 && Math.abs(D[f][k][1]) > 0.8)));
    for (let i = 1; i < Q.length; i++) {
      if (on[i] || !on[i - 1] || !up[i]) continue; let j = i; while (j < Q.length && !on[j] && up[j]) j++; if (j >= Q.length || !on[j]) continue; let m = i - 1, n = j; while (m > 0 && on[m - 1]) m--; while (n < Q.length - 1 && on[n + 1]) n++; const gap = (j - i) * step, x0 = Q[m][0], x1 = Q[n][0]; if (gap < 0.02 || gap > 0.16 || (i - m) * step < 0.05 || (n - j) * step < 0.05 || Math.abs(x1 - x0) > 0.03) { i = j; continue; }
      const [top, low] = Q[i][1] < Q[j][1] ? [Q[i - 1], Q[j]] : [Q[j], Q[i - 1]], ends = [];      // 断口的上沿、下沿
      all.forEach((l, f) => { if (!l.closed) for (const e of [0, 1]) { const p = F[f], z = e ? p[p.length - 1] : p[0], b = e ? p[Math.max(0, p.length - 6)] : p[Math.min(5, p.length - 1)], d = unit(sub(z, b)); if (Math.abs(d[1]) < 0.97) continue; const lower = d[1] < 0, at = lower ? low : top; if (hyp(z[0] - at[0], z[1] - at[1]) < 0.045) ends.push({ f, e, z, lower }); } });
      const a = ends.find(x => x.lower), b = ends.find(x => !x.lower); let to = null, x = a || b; if (!x) { i = j; continue; }
      if (a && b) { if (Math.abs(a.z[0] - b.z[0]) < 0.016 && a.z[1] > b.z[1]) to = b.z[1]; x = a; }
      else {                                                  // 只有一头是笔头，另一头是拐了弯的：伸到它最近的地方
        let best = null; F.forEach((q, f) => { if (f !== x.f) q.forEach(w => { const d = x.lower ? x.z[1] - w[1] : w[1] - x.z[1]; if (Math.abs(w[0] - x.z[0]) < 0.012 && d > gap * 0.6 && d < gap + 0.05 && (!best || Math.abs(d - gap) < Math.abs(best.d - gap))) best = { d, y: w[1], f }; }); }); if (best) to = best.y;
      }
      const o = a && b ? all[b.f] : null; if (to === null || o && (freed.has(o.id + '/' + all[x.f].id) || freed.has(all[x.f].id + '/' + o.id))) { i = j; continue; }
      const l = all[x.f], mine = bounds(all.filter(o => o.id === l.id).map(o => o.p)), within = (x.lower ? to - mine.y0 : mine.y1 - to) > -0.012; if (length(l.p) < 0.1 || !within || Math.abs(x.z[0] - mine.cx) > 0.12 * Math.max(mine.w, 0.1)) { i = j; continue; } const p = l.p.map(z => z.slice()), z = x.e ? p[p.length - 1] : p[0]; if (l.line || p.length === 2) z[1] = to; else if (x.e) p.push([z[0], to]); else p.unshift([z[0], to]); l.p = p; F[x.f] = line(p); D[x.f] = F[x.f].map((_, k) => way(F[x.f], k)); if (process.env.YH_LOOK) console.log('接竖', c, gap.toFixed(3), x.z.map(v => v.toFixed(3)).join(), '→', to.toFixed(3), within ? '框内' : '出框', '长', length(l.p).toFixed(2), o ? '对头' : '搭上'); i = j;
    }
  }
  return all;
}
/* 本来左右对称、原图里却歪了糊了的部件：换成端正的写法，拉到它的框里。一个个对着原图定的；歪的若是整个一家都这样（咄崛朏的出、憂夏的頁头），那是字体本来的写法，不换。
   「除」是这个部件都换，只留下这几个字 */
const STAND = {
  心: { 除: '㥦㦣跽' }, 良: { 除: '' }, 豆: { 除: '' }, 魚: { 除: '' },
  囟: '思飄漂臘濃㺜儠勡嘌嫖幖擸獵罳蹮邋𧢄剽旚鏢鬣', 䇂: '障闢臂孼寴櫬繴蠥謘鸑𨷱擘薪謺瀙蔎黵辡𥌊瓣', 釆: '審翻奧㸋䊎瀵隩𤄫糞',
  火: '勳噍燋醮鐎蕉洸蔈熹爓爤𤒓粼', 禾: '菌季䆃痵逶', 羊: '樣漾鸃觲', 舛: '鄰麟', 口: '操競', 土: '𪋻譊戁', 屮: '菜', 木: '藉', 糸: '㪻', 鹵: '鹽', 玄: '滋', 𣏟: '魔', 𦥑: '濃', 𦃟省: '雞',
};
const stands = (k, c) => { const s = STAND[k]; return !!s && (typeof s === 'string' ? s.includes(c) : !s.除.includes(c)); };
/* 左右有多不对称：照了镜子以后，九成三的点离原来的笔画多远（占部件大小的几成） */
function skew(L) {
  const b = bounds(L), P = L.flatMap(p => resample(p, Math.max(2, Math.round(length(p) / 0.012)))); let best = 9;
  for (let k = -5; k <= 5; k++) { const x0 = 2 * (b.cx + k * 0.014 * b.w), D = P.map(([x, y]) => { let d = 9; for (const q of P) { const u = x0 - x - q[0], v = y - q[1], e = u * u + v * v; if (e < d) d = e; } return d; }).sort((x, y) => x - y); best = Math.min(best, D[Math.floor(D.length * 0.93)]); }
  return Math.sqrt(best) / Math.max(b.w, b.h, 0.01);
}
function upright(p, F, n, whole) {                            // 把端正的写法 F 放进这个部件的框；走了形的、压得太扁的不要
  const b = bounds(p.S), w = Math.max(b.w, p.size * 0.14), h = Math.max(b.h, p.size * 0.14), f = { ...place(F, dots(p.S), near2(whole, b), { X: b.cx - w / 2, Y: b.cy - h / 2, sx: w, sy: h }), F, n }, k = count(F), s = Math.min(f.sx, f.sy), r = Math.abs(Math.log(f.sx / f.sy / F.r));
  if (r > 1.1 || (k > 1 || ring(F)) && s < 0.045 || k > 2 && s < 0.06 || f.far > 0.06 || f.m > 0.2) return null;
  f.v = f.far + 0.1 * f.off + 0.1 * f.lost + 0.1 * f.m + 0.006 * r + (F.n < 3 ? 0.004 : 0); return f;
}
function compose(c, lib, plain) {
  let L = lines(c), whole = dots(L), T = leaves(c), put = null;
  /* 照原笔画描的部件。同一个直接部件里有好几块都是这样、合起来又左右对称的（具的两只手），合在一起理；否则各理各的 */
  const own = p => {
    const g = put.filter(q => !q.cand[q.at] && T.top[q.id] === T.top[p.id]), key = g.map(q => q.id).join(); if (p.key === key) return p.D;
    const lone = q => { if (!q.D0) { const o = q.size < 0.4 ? { run: 0.16 } : {}, t = Math.min(0.045, 0.09 * q.size), go = o => (o.plain ? design : shape)(chain(q.S), 1, t, o); q.D0 = go(o); const far = drift(q.D0.map(l => l.p), q.S); if (far > 0.045) { const D = go({ ...o, plain: true }); if (drift(D.map(l => l.p), q.S) < far * 0.75) q.D0 = D; } } return q.D0; }, copy = D => { const d = D.map(l => ({ ...l, p: l.p.map(z => z.slice()) })); d.c = D.c; return d; };
    if (g.length > 1 && !plain) { const all = g.flatMap(q => chain(q.S).map(l => ({ ...l, id: q.id }))), b = bounds(all.map(l => l.p)), size = Math.max(b.w, b.h), t = Math.min(0.045, 0.09 * size), M = all.length < 40 ? mirror(all, t) : null;
      if (M && M.got > 0.72) { const D = design(all, 1, t, size < 0.4 ? { run: 0.16 } : {}); if (drift(D.map(l => l.p), g.flatMap(q => q.S)) < 0.06) { for (const q of g) { const d = D.filter(l => l.id === q.id); q.D = d.length ? d : copy(lone(q)); q.D.c = d.length ? D.c : q.D.c; q.key = key; } return p.D; } } }
    // 成对的：挑画得好的一边，照搬或者翻过来搬到另一边
    const q = p.mate; if (q && !plain) {
      const a = bounds(p.S), b = bounds(q.S), one = (A, B, m, n) => { const W = Math.abs(Math.log(m.w / n.w)) < 0.12 ? (m.w + n.w) / 2 : 0, H = Math.abs(Math.log(m.h / n.h)) < 0.12 ? (m.h + n.h) / 2 : 0, cy = Math.abs(m.cy - n.cy) < 0.03 ? (m.cy + n.cy) / 2 : null, to = (z, s) => lone(A).map(l => ({ ...l, p: l.p.map(([x, y]) => [z.cx + s * (x - m.cx) * (W || z.w) / m.w, (cy === null ? z.cy : cy) + (y - m.cy) * (H || z.h) / m.h]) })); return [1, -1].map(s => { const E = to(n, s), D = to(m, 1); return { A, B, D, E, v: Math.max(drift(E.map(l => l.p), B.S), drift(D.map(l => l.p), A.S)) }; }); };
      const best = Math.min(a.w, a.h, b.w, b.h) > 0.03 ? [...one(p, q, a, b), ...one(q, p, b, a)].sort((x, y) => x.v - y.v)[0] : null; if (best && best.v < clamp(0.075 * p.size, 0.04, 0.06)) { best.A.D = best.D; best.B.D = best.E; p.key = q.key = key; return p.D; }
    }
    p.D = copy(lone(p)); p.key = key; return p.D;
  };
  const laid = p => { const f = p.cand[p.at]; return f && f.G ? f.G.map(l => ({ p: l.p.map(q => q.slice()), closed: l.closed, line: l.line, id: p.id })) : f ? f.F.L.map(l => ({ p: l.p.map(([x, y]) => [f.X + f.sx * x, f.Y + f.sy * y]), closed: l.closed, line: l.line, id: p.id })) : own(p).map(l => ({ p: l.p.map(q => q.slice()), closed: l.closed, line: l.line, id: p.id })); };
  const shift = (p, k, d) => { const f = p.cand[p.at]; if (f) { f[k ? 'Y' : 'X'] += d; if (f.G) for (const l of f.G) l.p = l.p.map(z => (k ? [z[0], z[1] + d] : [z[0] + d, z[1]])); if (f.G && !k && f.G.c !== undefined) f.G.c += d; } else { const D = own(p); for (const l of D) l.p = l.p.map(z => (k ? [z[0], z[1] + d] : [z[0] + d, z[1]])); if (!k && D.c !== undefined) D.c += d; } };
  /* 同一个部件在一个字里出现几次（林、艸、品）：挑一种大家都放得下的写法；大小差不多的，写成一般大小，并排的齐平，叠着的对正 */
  const twins = () => {
    // 正好两个、大小差不多的（門的两扇、林的两木）：一起挑，同一种写法，可以一个正写一个翻过来写；挑不出来又左右相对的，都照原笔画
    const two = new Map(); for (const p of put) { const key = (J[c].p ? J[c].p[T.top[p.id]] : '') + '/' + p.k; two.set(key, [...(two.get(key) || []), p]); }
    for (const g of two.values()) {
      if (g.length !== 2) continue; const [p, q] = g, a = bounds(p.S), b = bounds(q.S), close = (x, y) => Math.abs(Math.log(Math.max(x, 0.02) / Math.max(y, 0.02))) < 0.3; if (!close(a.w, b.w) || !close(a.h, b.h)) continue;
      const cat = f => (f.G ? 1 : f.cover ? 2 : 0), both = p.cand.flatMap(f => q.cand.filter(h => h.n % TURN === f.n % TURN && !h.G === !f.G).map(h => ({ f, h, c: Math.max(cat(f), cat(h)), v: f.v + h.v }))).sort((x, y) => x.c - y.c || x.v - y.v);
      if (both.length) {
        for (const x of both) { if (x.f.G) continue; const { f, h } = x, sx = (f.sx + h.sx) / 2, sy = (f.sy + h.sy) / 2, fix = r => ({ ...r, X: r.X + (r.sx - sx) / 2, Y: r.Y + (r.sy - sy) / 2, sx, sy }); x.f = fix(f); x.h = fix(h); for (const k of ['X', 'Y']) if (Math.abs(x.f[k] - x.h[k]) < 0.03) x.f[k] = x.h[k] = (x.f[k] + x.h[k]) / 2; }
        for (const x of both) for (const k of ['f', 'h']) x[k] = { ...x[k], cover: Math.max(x[k].cover || 0, p.cover, clamp(0.06 * p.size, 0.038, 0.058)) }; p.cand = both.map(x => x.f); q.cand = both.map(x => x.h);
      } else if (!p.cand.length !== !q.cand.length) {         // 一个有，一个没有：借过去，差得不远就用；差得远，两个都照原笔画
        const [A, B] = p.cand.length ? [p, q] : [q, p], b = bounds(B.S), w = Math.max(b.w, B.size * 0.14), h = Math.max(b.h, B.size * 0.14), mine = dots(B.S), round = near2(whole, b), lay = f => drift(f.F.L.map(l => l.p.map(([x, y]) => [f.X + f.sx * x, f.Y + f.sy * y])), A.S), most = clamp(0.085 * B.size, 0.045, 0.08), lent = A.cand.map(f => (f.G ? { ...f, G: undefined } : f)).filter(f => lay(f) < most).flatMap(f => [f.F, ...(f.F.c === undefined || f.F.c === null ? [f.n < TURN ? turn(f.F) : lib[p.k][f.n - TURN]] : [])].map((F, i) => { const g = { ...place(F, mine, round, { X: b.cx - w / 2, Y: b.cy - h / 2, sx: w, sy: h }), F, n: i ? (f.n < TURN ? f.n + TURN : f.n - TURN) : f.n }; return { f, g, d: drift(F.L.map(l => l.p.map(([x, y]) => [g.X + g.sx * x, g.Y + g.sy * y])), B.S) }; })).filter(x => x.d < most).sort((x, y) => x.d - y.d)[0];
        const set = x => { x.cover = Math.max(x.cover || 0, most); return [x]; }; if (lent) { A.cand = set({ ...lent.f }); B.cand = set(lent.g); } else p.cand = q.cand = [];
      }
      p.mate = q; q.mate = p;
    }
    const by = new Map(); for (const p of put) if (!p.mate && p.cand.length && !p.cand[0].G) by.set(p.k, [...(by.get(p.k) || []), p]);
    for (const g of by.values()) { if (g.length < 2) continue; const like = (a, b) => { const f = a.cand[0], h = b.cand[0]; return Math.abs(Math.log(f.sx / h.sx)) < 0.2 && Math.abs(Math.log(f.sy / h.sy)) < 0.2; }, done = new Set();
      for (const a of g) { if (done.has(a)) continue; const m = g.filter(b => !done.has(b) && like(a, b)); for (const b of m) done.add(b); if (m.length < 2) continue;
        let best = null; for (const f of m[0].cand) { const l = m.map(p => p.cand.find(q => q.n === f.n && !q.G)); if (f.G || l.some(q => !q)) continue; const v = l.reduce((s, q) => s + q.v, 0); if (!best || v < best.v) best = { v, l }; } if (!best) continue;
        const mean = k => best.l.reduce((s, q) => s + q[k], 0) / best.l.length, sx = mean('sx'), sy = mean('sy'), flat = (k, q) => { const v = q.map(z => z[k]); if (Math.max(...v) - Math.min(...v) < 0.03) { const w = v.reduce((x, y) => x + y, 0) / v.length; for (const z of q) z[k] = w; } };
        const q = best.l.map(f => ({ ...f, X: f.X + (f.sx - sx) / 2, Y: f.Y + (f.sy - sy) / 2, sx, sy })); if (m.length === 2 || m.length === 3) { flat('X', q); flat('Y', q); if (m.length === 3) for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) { flat('Y', [q[i], q[j]]); } }
        m.forEach((p, i) => { p.cand = [q[i], ...p.cand.filter(f => f.n !== q[i].n)]; }); } }
  };
  for (let pass = 0; ; pass++) {
    for (let round = 0; ; round++) {
      put = settle(c, L, T, whole, lib); if (round === 2 || T.k.length < 2 || put.every(p => p.cand.length && p.cand[0].lost < 0.04)) break;
      // 有没对上的：按离哪个部件近，把每一段重新认领一遍，再放一次
      const C = put.map(p => p.near && dots(p.near.F.L.map(l => l.p.map(([x, y]) => [p.near.X + p.near.sx * x, p.near.Y + p.near.sy * y])))), sum = L.map(() => C.map(() => 0)), cnt = L.map(() => 0); if (C.some(x => !x)) break;
      C.forEach((P, id) => { const r = new Int32Array(whole.n), D = new Float64Array(whole.n); closest(whole.v, P.v, r, D); for (let j = 0; j < whole.n; j++) sum[whole.of[j]][id] += Math.min(0.1, Math.sqrt(D[j])); }); for (const j of whole.of) cnt[j]++;
      const of = T.of.map((o, j) => { let b = o, v = sum[j][o] / cnt[j]; if (v < 0.02) return o; for (let id = 0; id < C.length; id++) if (sum[j][id] / cnt[j] < Math.min(0.022, v * 0.6)) { v = sum[j][id] / cnt[j]; b = id; } return b; });
      if (of.join() === T.of.join() || new Set(of).size < T.k.length) break; T = { ...T, of };
    }
    twins();
    /* 逐个部件挑写法，再整字核对：原来的笔画有没有哪一截没人盖住。没盖住的，换下一种写法，都不行就用自己的笔画。
       差得不多的两种不算：某一笔的末端多伸出去一点；挨着别的部件的一小截，多半是图小，两笔粘在了一起 */
    const ends = L.flatMap(p => [p[0], p[p.length - 1]]).filter((q, i, l) => !l.some((z, k) => k !== i && hyp(z[0] - q[0], z[1] - q[1]) < 0.012)), tail = j => ends.some(z => hyp(z[0] - whole.v[j * 4], z[1] - whole.v[j * 4 + 1]) < SLACK && near(z, L[whole.of[j]])[0] < 0.005);
    for (let round = 0; round < 12; round++) {
      const all = put.flatMap(laid), P = dots(all.map(l => l.p), 0.02), beside = (j, id) => { for (let i = 0; i < P.n; i++) if (all[P.of[i]].id !== id && hyp(P.v[i * 4] - whole.v[j * 4], P.v[i * 4 + 1] - whole.v[j * 4 + 1]) < 0.05) return true; return false; }, r = new Int32Array(whole.n), D = new Float64Array(whole.n); closest(whole.v, P.v, r, D); const lost = new Map(), stuck = new Map(); for (let j = 0; j < whole.n; j++) if (D[j] > 0.031 * 0.031) { const id = T.of[whole.of[j]], now = put[id].cand[put[id].at]; if (D[j] < (now && now.cover || put[id].cover) ** 2) continue; if (D[j] < clamp(0.2 * put[id].size, 0.031, SLACK) ** 2) { if (tail(j)) continue; if (beside(j, id)) { const n = (stuck.get(id) || 0) + 1; stuck.set(id, n); if (n <= 6) continue; } } lost.set(id, (lost.get(id) || 0) + 1); }
      const bad = [...lost].filter(([id, n]) => n >= 4 && put[id].cand[put[id].at]).sort((a, b) => b[1] - a[1])[0]; if (!bad) break; const p = put[bad[0]]; p.at++; if (p.mate) p.mate.at = p.at;
    }
    // 归错了的：这一段，别的部件的标准写法已经画上了，而它归的部件只是照原笔画描的 → 改归那个部件，重来一次。只有一头是别人的（两笔在图里粘成了一笔，拾 的手尖和「合」的屋檐），就从那里断开
    if (pass === 2) break; const cut = [], F = put.filter(p => p.cand[p.at]).map(p => ({ id: p.id, D: dots(laid(p).map(l => l.p), 0.015) })), ink = put.map(p => p.S.reduce((s, q) => s + length(q), 0)), of = T.of.slice();
    for (const p of put) { if (p.cand[p.at]) continue; let left = ink[p.id]; L.forEach((q, j) => { if (of[j] !== p.id) return; const d = dots([q], 0.015), [got, to] = F.map(f => [covered(d, f.D), f.id]).sort((x, y) => y[0] - x[0])[0] || [0]; if (got > 0.85 && left - length(q) > 0.35 * ink[p.id]) { of[j] = to; left -= length(q); return; }
        const R = resample(q, Math.max(2, Math.round(length(q) / 0.015))), n = R.length; if (got < 0.15 || n < 7) return; const E = F.find(f => f.id === to).D, on = R.map((z, i) => { const u = unit(sub(R[Math.min(n - 1, i + 1)], R[Math.max(0, i - 1)])); for (let k = 0; k < E.v.length; k += 4) if (hyp(E.v[k] - z[0], E.v[k + 1] - z[1]) < 0.022 && Math.abs(E.v[k + 2] * u[0] + E.v[k + 3] * u[1]) > 0.8) return true; return false; });
        for (const back of [false, true]) { const f = back ? on.slice().reverse() : on; let m = 0; while (m < n && (f[m] || f[m + 1])) m++; if (m * 0.015 < 0.045 || (n - m) * 0.015 < 0.045) continue; const P = back ? R.slice().reverse() : R; cut.push([j, P.slice(m - 1), P.slice(0, m), to]); break; } }); }
    if (!cut.length && of.join() === T.of.join()) break; if (cut.length) { const src = L.src; L = L.slice(); L.src = src; for (const [j, keep, off, to] of cut) { L[j] = keep; L.push(off); of.push(to); } whole = dots(L); } T = { ...T, of };
  }
  // 名单上的部件，照原笔画画出来是歪的，换成端正的写法；成对的两边一起换
  let stood = false;
  if (!plain) for (const p of put) {
    if (p.cand[p.at] || !stands(p.k, c)) continue; const g = p.mate && !p.mate.cand[p.mate.at] ? [p, p.mate] : [p]; if (Math.max(...g.map(q => skew(own(q).map(l => l.p)))) < 0.04) continue;
    const best = lib[p.k].map((F, n) => (F.c === undefined || F.c === null ? null : g.map(q => upright(q, F, n, whole)))).filter(l => l && l.every(Boolean)).sort((x, y) => x.reduce((s, f) => s + f.v, 0) - y.reduce((s, f) => s + f.v, 0))[0]; if (!best) continue;
    stood = true; g.forEach((q, i) => { q.cand = [best[i]]; q.at = 0; });
  }
  // 几个部件的中轴本来就对着的，对准
  const seen = new Set(), ax = put.map(p => { const f = p.cand[p.at]; return f && f.G ? (f.G.c === undefined ? null : { p, x: f.G.c, h: f.sy }) : f ? (f.F.c === undefined || f.F.c === null ? null : { p, x: f.X + f.sx * f.F.c, h: f.sy }) : own(p).c === undefined ? null : { p, x: own(p).c, h: p.size }; }).filter(Boolean);
  for (const a of ax) { if (seen.has(a)) continue; const m = ax.filter(b => !seen.has(b) && Math.abs(b.x - a.x) < 0.022); if (m.length < 2) continue; const w = m.reduce((s, q) => s + q.h, 0), x = m.reduce((s, q) => s + q.x * q.h, 0) / w; for (const q of m) { seen.add(q); shift(q.p, 0, x - q.x); } }
  // 同一条直线由两个部件接着画、叠着画的，对到一条线上（原图里隔着不到两个像素的两条线，只会是一条）
  for (const k of [0, 1]) {
    const rods = put.flatMap(p => laid(p).filter(l => l.line && Math.abs(l.p[0][k] - l.p[1][k]) < 1e-6).map(l => { const [a, b] = [l.p[0][1 - k], l.p[1][1 - k]].sort((x, y) => x - y); return { p, v: l.p[0][k], a, b }; })).filter(r => r.b - r.a > 0.08).sort((x, y) => y.b - y.a - x.b + x.a), done = new Set();
    rods.forEach((A, i) => { for (let j = i + 1; j < rods.length; j++) { const B = rods[j], d = A.v - B.v; if (A.p === B.p || done.has(B.p) || Math.abs(d) < 1e-6 || Math.abs(d) > 0.024 || Math.min(A.b, B.b) - Math.max(A.a, B.a) < -0.03) continue; done.add(A.p); done.add(B.p); shift(B.p, k, d); for (const r of rods) if (r.p === B.p) r.v += d; } });
  }
  const freed = apart(put, laid, own, new Set(ax.filter(a => ax.some(b => b !== a && Math.abs(b.p === a.p ? 1 : b.x - a.x) < 0.022)).map(a => a.p)));
  let all = put.flatMap(laid); const miss = put.filter(p => !p.cand[p.at]).length;
  // 两个部件把同一笔各画了一遍：短的那一笔去掉；它要是那个部件仅有的，就贴到长的那一笔上
  { const D = all.map(l => dots([l.p], 0.012)), len = all.map(l => length(l.p)), gone = new Set(), order = all.map((_, i) => i).sort((a, b) => len[a] - len[b]);
    for (const i of order) for (const j of order) { if (i === j || gone.has(i) || gone.has(j) || all[i].id === all[j].id || len[i] > len[j] || len[i] < 0.03 || covered(D[i], D[j]) < (len[i] < 0.16 && put[all[j].id].cand[put[all[j].id].at] && !put[all[i].id].cand[put[all[i].id].at] ? 0.55 : 0.9)) continue; const left = all.reduce((s, l, k) => s + (l.id === all[i].id && !gone.has(k) ? len[k] : 0), 0); if (left - len[i] > 0.3 * left) gone.add(i); else if (!all[i].closed) { const G = resample(all[j].p, 240); all[i].p = all[i].p.map(q => G[near(q, G)[1]].slice()); } break; }
    all = all.filter((_, i) => !gone.has(i)); }
  // 不同部件之间本来碰着的，仍旧碰着
  const touch = []; L.forEach((p, i) => { for (const q of [p[0], p[p.length - 1]]) for (let j = 0; j < L.length; j++) if (T.of[j] !== T.of[i] && (hyp(L[j][0][0] - q[0], L[j][0][1] - q[1]) < 0.012 || hyp(L[j][L[j].length - 1][0] - q[0], L[j][L[j].length - 1][1] - q[1]) < 0.012)) touch.push([q, T.of[i], T.of[j]]); });
  for (let i = touch.length - 1; i >= 0; i--) if (freed.has(touch[i][1] + '/' + touch[i][2]) || freed.has(touch[i][2] + '/' + touch[i][1])) touch.splice(i, 1);
  if (touch.length) weld(all, joints(all, 0.05, (i, j, q) => all[i].id !== all[j].id && touch.some(t => hyp(t[0][0] - q[0], t[0][1] - q[1]) < 0.06 && (t[1] === all[i].id && t[2] === all[j].id || t[2] === all[i].id && t[1] === all[j].id))), 1);
  all = tidy(all, l => !put[l.id].cand[put[l.id].at]);
  all = bridge(all, L, freed, c);
  // 与原来的笔画比：最远差多少
  const P = dots(all.map(l => l.p)), one = (a, b) => { let m = 0, s = 0; for (let i = 0; i < a.length; i += 4) { let d = 1e9; for (let j = 0; j < b.length; j += 4) { const x = a[i] - b[j], y = a[i + 1] - b[j + 1], e = x * x + y * y; if (e < d) d = e; } d = Math.sqrt(d); s += d; if (d > m) m = d; } return [m, s]; }, [m1, s1] = one(whole.v, P.v), [m2, s2] = one(P.v, whole.v);
  if (Math.max(m1, m2) > 0.095 && !plain && !stood) { const R = compose(c, lib, true); if (R.far < Math.max(m1, m2)) return R; }      // 差得太远，多半是照镜子照错了：不照，各理各的
  const corner = l => { const b = bounds(l); return b.x0 * 0.7 + b.y0 * 1.1; }, first = new Map(put.map(p => [p.id, corner(all.filter(l => l.id === p.id).map(l => l.p))])); for (const l of all) { const a = l.p[0], z = l.p[l.p.length - 1]; if (!l.closed && z[1] + z[0] * 0.6 < a[1] + a[0] * 0.6) l.p.reverse(); } const seat = new Map(all.map(l => [l, corner([l.p])]));
  all.sort((a, b) => first.get(a.id) - first.get(b.id) || a.id - b.id || seat.get(a) - seat.get(b));
  return { all, put: put.map(p => { const f = p.cand[p.at]; return f ? { k: p.k, n: f.n, X: f.X, Y: f.Y, sx: f.sx, sy: f.sy, bent: !!f.G } : { k: p.k, n: -1 }; }), T, miss, far: Math.max(m1, m2), mean: (s1 + s2) / (whole.n + P.n) };
}

// ---------------------------------------------------------------- 7. 存成几段三次曲线
const enc = v => { const k = clamp(Math.round(v), 0, 8099), a = 35 + (k / 90 | 0), b = 35 + k % 90; return String.fromCharCode(a === 92 ? 126 : a, b === 92 ? 126 : b); };
function curve(p, tol) {                                      // 密密的点 → 首尾相切的几段三次曲线
  const n = p.length - 1, T = p.map((_, i) => unit(sub(p[Math.min(n, i + 1)], p[Math.max(0, i - 1)]))), out = [], shut = hyp(p[0][0] - p[n][0], p[0][1] - p[n][1]) < 1e-6; if (shut) T[0] = T[n] = unit(sub(p[1], p[n - 1])); else { T[0] = unit(sub(p[1], p[0])); T[n] = unit(sub(p[n], p[n - 1])); }
  const go = (a, b, depth) => {
    const A = p[a], B = p[b], t0 = T[a], t1 = [-T[b][0], -T[b][1]], m = b - a; let u = [0]; for (let i = a + 1; i <= b; i++) u.push(u[u.length - 1] + hyp(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); const len = u[m]; u = u.map(v => v / (len || 1)); let bz = null, e = 0, at = 0;
    for (let it = 0; it < 4; it++) {
      let c00 = 1e-12, c01 = 0, c11 = 1e-12, x0 = 0, x1 = 0; for (let i = 0; i <= m; i++) { const t = u[i], v = 1 - t, b0 = v * v * v, b1 = 3 * v * v * t, b2 = 3 * v * t * t, b3 = t * t * t, q = p[a + i], rx = q[0] - A[0] * (b0 + b1) - B[0] * (b2 + b3), ry = q[1] - A[1] * (b0 + b1) - B[1] * (b2 + b3); c00 += b1 * b1; c01 += b1 * b2 * (t0[0] * t1[0] + t0[1] * t1[1]); c11 += b2 * b2; x0 += b1 * (t0[0] * rx + t0[1] * ry); x1 += b2 * (t1[0] * rx + t1[1] * ry); }
      const det = c00 * c11 - c01 * c01, lim = v => clamp(v, len * 0.08, len * 0.7), k0 = lim(det > 1e-12 ? (x0 * c11 - x1 * c01) / det : len / 3), k1 = lim(det > 1e-12 ? (c00 * x1 - c01 * x0) / det : len / 3); bz = [A, [A[0] + t0[0] * k0, A[1] + t0[1] * k0], [B[0] + t1[0] * k1, B[1] + t1[1] * k1], B];
      e = 0; const [[ax, ay], [bx, by], [cx, cy], [dx, dy]] = bz;
      for (let i = 1; i < m; i++) { const q = p[a + i], x = q[0], y = q[1]; let bt = u[i], bd = 1e9; for (let k = -3; k <= 3; k++) { const t = clamp(u[i] + k * 0.014, 0, 1), v = 1 - t, A3 = v * v * v, B3 = 3 * v * v * t, C3 = 3 * v * t * t, D3 = t * t * t, X = A3 * ax + B3 * bx + C3 * cx + D3 * dx - x, Y = A3 * ay + B3 * by + C3 * cy + D3 * dy - y, d = X * X + Y * Y; if (d < bd) { bd = d; bt = t; } } u[i] = bt; if (bd > e) { e = bd; at = a + i; } }
      if (e < tol * tol * 0.5) break;
    }
    if (Math.sqrt(e) > tol && m > 5 && depth < 6) { const k = clamp(at, a + Math.ceil(m * 0.25), b - Math.ceil(m * 0.25)); go(a, k, depth + 1); go(k, b, depth + 1); } else out.push(bz);
  };
  const flat = []; for (const ax of [0, 1]) { let i = 0; while (i < n) { let j = i; while (j < n && Math.abs(p[j + 1][ax] - p[i][ax]) < 0.6) j++; if (j - i >= 3 && Math.abs(p[j][1 - ax] - p[i][1 - ax]) > 250) flat.push([i, j]); i = Math.max(j, i + 1); } } flat.sort((a, b) => a[0] - b[0]);
  let at = 0; const bend = (a, b) => { if (b <= a) return; if (a === 0 && b === n && shut) { go(0, n >> 1, 0); go(n >> 1, n, 0); } else go(a, b, 0); };
  for (const [a, b] of flat) { if (a < at) continue; const d = unit(sub(p[b], p[a])); T[a] = d; T[b] = d; bend(at, a); out.push([0, 1, 2, 3].map(k => [0, 1].map(x => p[a][x] + (p[b][x] - p[a][x]) * k / 3))); at = b; }
  bend(at, n); return out;
}
function write(c, R) {
  const b = bounds(R.all.map(l => l.p)), k = 7600 / Math.max(b.w, b.h, 1e-6), X = x => (x - b.cx) * k + 4050, Y = y => (y - b.cy) * k + 4050, s = [], o = [];
  for (const l of R.all) { const q = l.p.map(([x, y]) => [X(x), Y(y)]); if (l.line || q.length < 3) s.push(enc(q[0][0]) + enc(q[0][1]) + enc(q[q.length - 1][0]) + enc(q[q.length - 1][1])); else { const B = curve(q, 11); s.push('"' + enc(B[0][0][0]) + enc(B[0][0][1]) + B.map(z => z.slice(1).map(([x, y]) => enc(x) + enc(y)).join('')).join('')); } o.push(R.T.top[l.id]); }
  // 原来的每一段对应现在的哪一笔：校字时涂的颜色要传回原来的段
  const G = R.all.map(l => resample(l.p, 60)), L = lines(c), to = J[c].s.map((_, n) => n).map(n => { const j = L.src.indexOf(n), p = L[j]; return [p, j]; }).map(([p, j]) => { const q = resample(p, 6), id = R.T.of[j]; let bd = 1e9, bi = 0; G.forEach((g, i) => { if (R.all[i].id !== id) return; let d = 0; for (const z of q) d += near(z, g)[0]; if (d < bd) { bd = d; bi = i; } }); return bi; });
  const out = { w: +(b.w / Math.max(b.w, b.h) * 100).toFixed(1), h: +(b.h / Math.max(b.w, b.h) * 100).toFixed(1), s, to, a: R.put.map(p => (p.n < 0 ? [p.k] : [p.k, p.n % TURN, ...(p.n < TURN ? [p.X, p.Y, p.sx, p.sy] : [p.X + p.sx, p.Y, -p.sx, p.sy]).map(v => +v.toFixed(4)), ...(p.bent ? [1] : [])])), far: +R.far.toFixed(3), mean: +R.mean.toFixed(4), miss: R.miss };
  if (J[c].p) { out.p = J[c].p; out.o = o; }
  if (R.T.sub) { const m = {}; R.all.forEach((l, i) => { const q = R.T.sub[l.id]; if (q !== undefined) { const t = (m[R.T.top[l.id]] ||= [[], []]); t[0].push(i); t[1].push(q); } }); out.m = m; }
  return out;
}

// ---------------------------------------------------------------- 分工
/* 一个字要不要重做，看它的笔画、分色，以及各级部件的笔画、分色变了没有 */
const marks = new Map(), hash = t => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
const mark = (c, d = 0) => { if (marks.has(c)) return marks.get(c); const g = J[c]; if (!g) return c; const m = hash([g.g, g.s.join('!'), (g.o || []).join(''), JSON.stringify(g.m || 0), ...(d > 7 ? [] : (g.p || []).map(k => mark(k, d + 1)))].join('|')); marks.set(c, m); return m; };
const gather = (list, most) => { list.sort((a, b) => a[2] - b[2]); const good = list.slice(0, Math.max(6, Math.ceil(list.length * 0.9))), pick = good.length <= most ? good : good.filter((_, i) => Math.floor(i * most / good.length) !== Math.floor((i - 1) * most / good.length)); return pick.map(([c, id]) => ({ c, lines: lines(c).filter((_, j) => leaves(c).of[j] === id) })); };
const jobs = {                                                // 三种活
  归属: (c, out) => { out[c] = leaves(c); },
  写法: (k, out, { by }) => { const T = EVEN.has(k) ? 0.085 : undefined, own = J[k] && leaves(k).k.length === 1 ? single(k, T) : null, f = by[k].length >= 4 && k[0] !== '*' ? forms(gather(by[k], 160), own, T) : []; if (own) f.push(own); out[k] = T || k === '心' ? level(f, k) : f; },
  拼字: (c, out, { lib }) => { try { out[c] = { ...write(c, compose(c, lib)), 记: mark(c) }; } catch (e) { const g = J[c], b = bounds(g.s.map(read)), k = Math.max(b.w, b.h) || 1; out[c] = { w: +(b.w / k * 100).toFixed(1), h: +(b.h / k * 100).toFixed(1), s: g.s, to: g.s.map((_, i) => i), a: (g.p || [c]).map(x => [x]), p: g.p, o: g.o, m: g.m, far: 0, mean: 0, miss: (g.p || [c]).length, 记: mark(c) }; console.log('拼不出，照原笔画', c, e.stack.split('\n').slice(0, 2).join(' ')); } },
};
if (!isMainThread) { let have = {}; parentPort.on('message', ({ know, step, list }) => { if (know) { have = { ...have, ...know }; for (const c in know.share || {}) memo.set(c, know.share[c]); if (know.share) delete have.share; return; } const out = {}; for (const x of list) jobs[step](x, out, have); parentPort.postMessage(out); }); }
else {
  const t0 = Date.now(), all = process.argv[2] === '--全部', only = !all && process.argv[2] ? [...new Set(process.argv[2])].filter(c => J[c]) : null, OUT = process.argv[3] || path.join(HERE, '写法.json'), LAST = process.env.YH_LAST || path.join(HERE, '写法.json'), say = (...a) => console.log(...a, ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
  const KEEP = process.env.YH_CACHE, limit = +(process.env.YH_LIMIT || 1e9) * 1000, load = f => (KEEP && fs.existsSync(KEEP + f) ? JSON.parse(fs.readFileSync(KEEP + f, 'utf8')) : {}), save = (f, v) => { if (KEEP) fs.writeFileSync(KEEP + f, JSON.stringify(v)); };
  const pack = lib => Object.fromEntries(Object.entries(lib).map(([k, F]) => [k, F.map(f => ({ n: f.n, r: +f.r.toFixed(3), c: f.c === undefined || f.c === null ? undefined : +f.c.toFixed(4), q: f.L.some(l => l.closed) ? f.L.map(l => +!!l.closed) : undefined, s: f.L.map(l => l.p.map(q => q.map(v => +v.toFixed(4)))) }))]));
  let ws = null; const crew = () => (ws ||= [0, 1].map(() => new Worker(fileURLToPath(import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 170, maxYoungGenerationSizeMb: 12 } }))), tell = know => { for (const w of crew()) w.postMessage({ know }); };
  /* 把 list 一小把一小把派给两个人，谁先做完谁接着领；done 里已经有的跳过 */
  const run = (step, list, size, done, file) => new Promise((ok, no) => { const todo = list.filter(x => !(x in done)); let at = 0, busy = 0, saved = Date.now(); if (!todo.length) return ok(done); const over = () => Date.now() - t0 > limit; for (const w of crew()) { w.removeAllListeners('message'); w.once('error', no); const next = () => { if (at >= todo.length || over()) { if (!busy) { save(file, done); if (at < todo.length) { say(step, '做到', at, '/', todo.length, '，先停'); process.exit(0); } ok(done); } return; } busy++; w.postMessage({ step, list: todo.slice(at, at += size) }); }; w.on('message', got => { busy--; Object.assign(done, got); if (Date.now() - saved > 20000) { save(file, done); saved = Date.now(); say(step, Math.min(at, todo.length), '/', todo.length); } next(); }); next(); } });
  const last = !all && fs.existsSync(LAST) ? JSON.parse(fs.readFileSync(LAST, 'utf8')) : null, everyone = Object.keys(J).filter(c => !c.includes('/')); let lib = last && last.forms && Object.fromEntries(Object.entries(last.forms).map(([k, F]) => [k, F.map(f => ({ n: f.n, r: f.r, c: f.c, L: f.s.map((p, i) => ({ p, closed: !!(f.q || [])[i], line: p.length === 2 })) }))]));
  if (!lib) {                                                 // 从头来：先查清每一笔归谁，再归纳写法
    const share = await run('归属', everyone, 200, load('归属.json'), '归属.json'); for (const c in share) memo.set(c, share[c]); say('归属', everyone.length, '字，');
    const by = {}, wrong = new Set([...fs.readFileSync(path.join(HERE, '新字.txt'), 'utf8').matchAll(/^!(.+?)=/gm)].map(m => m[1])); for (const c of everyone) { if (wrong.has(c)) continue; const f = J[c].f || 0; share[c].k.forEach((k, id) => (by[k] ||= []).push([c, id, f])); } tell({ share, by });
    lib = await run('写法', Object.keys(by).filter(k => by[k].length >= 2).sort((a, b) => by[b].length - by[a].length), 3, load('写法库.json'), '写法库.json'); say('标准写法', Object.keys(lib).length, '个部件', Object.values(lib).reduce((s, f) => s + f.length, 0), '种，');
  }
  if (process.argv[2] === '--全部' && process.env.YH_LIB) { fs.writeFileSync(OUT, JSON.stringify({ forms: pack(lib), chars: {} })); for (const w of ws || []) w.terminate(); process.exit(0); }
  const want = only || everyone.filter(c => !(last && last.chars[c] && last.chars[c].记 === mark(c))), out = only ? {} : load('拼字.json'); if (last && !only) for (const c of everyone) if (last.chars[c] && last.chars[c].记 === mark(c)) out[c] = last.chars[c];
  if (want.length > 60 && !process.env.YH_SOLO) { tell({ lib }); await run('拼字', want, 60, out, '拼字.json'); } else for (const c of want) jobs.拼字(c, out, { lib });
  for (const w of ws || []) w.terminate();
  fs.writeFileSync(OUT, JSON.stringify({ forms: pack(lib), chars: out }));
  const V = Object.values(out), q = (f, p) => { const s = V.map(f).sort((a, b) => a - b); return s[Math.floor((s.length - 1) * p)]; }, blocks = V.reduce((s, v) => s + v.a.length, 0), miss = V.reduce((s, v) => s + v.miss, 0); say('拼成', V.length, '字（这次做了', want.length, '个）；', blocks, '块里', blocks - miss, '块用标准写法；与原笔画最远差：中位', q(v => v.far, 0.5), '九成', q(v => v.far, 0.9), '最大', q(v => v.far, 1), '；');
}
