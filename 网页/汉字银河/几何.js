/* 汉字银河 · 几何：把 数据.js 里的笔画解开，变成能一笔笔写、能按部件拆开的线段。

   数据里一个字的笔画是一串字符：笔与笔之间用 ! 隔开，每个坐标两个字符（90 进制，0–8099），x 向右、y 向下。
   一笔以 " 开头的，是首尾相接的几段三次曲线（起点，然后每段三个点）；没有 " 的是折线，直的一笔就只有两个点。
   解开以后，以字的中心为原点、长边为 1。返回 { segs, w, h }：
     segs  Float32Array，每段 8 个数：x0 y0 x1 y1、这一段在本笔里的起止 0–1、本笔什么时候开始写 0–0.55、属于第几个部件
     w, h  字的宽和高（长的一边是 1） */
(function (root) {
  'use strict';

  // fine 为真时把弯处切得很细，写大字用；星空里的小字切粗一点，省显卡
  function decode(s, own, fine) {
    if (!s) return [];
    return s.split('!').map((t, i) => {
      const q = t[0] === '"' ? 1 : 0, c = [], v = k => (d(t, k) - 35) * 90 + d(t, k + 1) - 35, part = own ? +own[i] : 0;
      for (let k = q; k < t.length; k += 4) c.push([v(k), v(k + 2)]);
      if (!q) return { p: fine ? smooth(c) : c, part };
      const p = [c[0]]; for (let k = 0; k + 3 < c.length; k += 3) bend(p, c[k], c[k + 1], c[k + 2], c[k + 3], fine);
      return { p, part };
    });
  }
  const d = (t, k) => { const c = t.charCodeAt(k); return c === 126 ? 92 : c; };   // ~ 代替反斜杠

  function bend(out, a, b, c, e, fine) {                    // 一段三次曲线 → 几小段；转得越多，切得越细
    const ax = b[0] - a[0], ay = b[1] - a[1], bx = c[0] - b[0], by = c[1] - b[1], cx = e[0] - c[0], cy = e[1] - c[1], turn = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)) + Math.abs(Math.atan2(bx * cy - by * cx, bx * cx + by * cy));
    const n = turn < 0.02 ? 1 : Math.max(2, Math.min(24, Math.ceil(turn / (fine ? 0.11 : 0.42))));
    for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t, A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t; out.push(i === n ? e : [A * a[0] + B * b[0] + C * c[0] + D * e[0], A * a[1] + B * b[1] + C * c[1] + D * e[1]]); }
  }

  function smooth(p) {                                      // 过每个点的光滑曲线（Catmull–Rom）
    const n = p.length; if (n < 3) return p;
    const shut = Math.hypot(p[0][0] - p[n - 1][0], p[0][1] - p[n - 1][1]) < 60, at = i => (i < 0 ? (shut ? p[n - 2] : p[0]) : i >= n ? (shut ? p[1] : p[n - 1]) : p[i]), out = [p[0]];
    for (let i = 0; i + 1 < n; i++) {
      const a = at(i - 1), b = p[i], c = p[i + 1], e = at(i + 2), L = Math.hypot(c[0] - b[0], c[1] - b[1]), m = Math.max(1, Math.min(6, Math.round(L / 260)));
      const k0 = Math.min(1, L / (Math.hypot(b[0] - a[0], b[1] - a[1]) || L)), k1 = Math.min(1, L / (Math.hypot(e[0] - c[0], e[1] - c[1]) || L));      // 长短悬殊的两段之间不甩出去
      for (let j = 1; j <= m; j++) {
        const t = j / m, t2 = t * t, t3 = t2 * t, h1 = 2 * t3 - 3 * t2 + 1, h2 = t3 - 2 * t2 + t, h3 = 3 * t2 - 2 * t3, h4 = t3 - t2;
        out.push([0, 1].map(q => h1 * b[q] + h2 * (c[q] - a[q]) * 0.5 * k0 + h3 * c[q] + h4 * (e[q] - b[q]) * 0.5 * k1));
      }
    }
    return out;
  }

  function build(lines) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
    for (const l of lines) { n += l.p.length - 1; for (const [x, y] of l.p) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, k = 1 / Math.max(x1 - x0, y1 - y0, 1e-6), segs = new Float32Array(Math.max(0, n) * 8);
    let o = 0;
    lines.forEach((l, i) => {
      const p = l.p, wait = 0.55 * i / Math.max(1, lines.length); let total = 0, at = 0;
      for (let j = 1; j < p.length; j++) total += Math.hypot(p[j][0] - p[j - 1][0], p[j][1] - p[j - 1][1]);
      for (let j = 1; j < p.length; j++) {
        const f0 = total ? at / total : 0; at += Math.hypot(p[j][0] - p[j - 1][0], p[j][1] - p[j - 1][1]);
        segs.set([(p[j - 1][0] - cx) * k, (p[j - 1][1] - cy) * k, (p[j][0] - cx) * k, (p[j][1] - cy) * k, f0, total ? at / total : 1, wait, l.part], o); o += 8;
      }
    });
    return { segs, w: (x1 - x0) * k, h: (y1 - y0) * k };
  }

  // 一个字；fine 为真时把转弯处补圆，写大字用
  const glyph = (s, own, fine) => build(decode(s, own, fine));

  // 字里属于第 part 个部件的那几笔，占着哪一块
  function region(g, part) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const s = g.segs;
    for (let i = 0; i < s.length; i += 8) if (s[i + 7] === part) { x0 = Math.min(x0, s[i], s[i + 2]); x1 = Math.max(x1, s[i], s[i + 2]); y0 = Math.min(y0, s[i + 1], s[i + 3]); y1 = Math.max(y1, s[i + 1], s[i + 3]); }
    return x1 < x0 ? null : { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  }
  // 把那几笔单独拿出来，当成一个字；own 给出它们各自再属于哪个更小的部件
  function pick(g, part, own) {
    const r = region(g, part); if (!r) return null;
    const k = 1 / Math.max(r.w, r.h, 1e-6), out = [], s = g.segs; let line = -1, last = -1;
    for (let i = 0; i < s.length; i += 8) if (s[i + 7] === part) { if (s[i + 6] !== last || s[i + 4] === 0) { line++; last = s[i + 6]; } out.push((s[i] - r.x) * k, (s[i + 1] - r.y) * k, (s[i + 2] - r.x) * k, (s[i + 3] - r.y) * k, s[i + 4], s[i + 5], s[i + 6], own ? +(own[line] || 0) : 0); }
    return { segs: Float32Array.from(out), w: r.w * k, h: r.h * k };
  }

  /* 分色有两种记法。页面上按「笔」：一笔归第几个部件。字形.mjs 里按「段」：原图的骨架在交叉处切开，一笔可能是好几段。
     数据里的 to 一段一个字符，写着这一段在第几笔上，两种记法靠它互换。校字寄出去的、别人寄来的，都按段记 */
  const toBits = (to, own) => (to ? Array.from(to, c => own[c.charCodeAt(0) - 35]).join('') : own.join ? own.join('') : own);
  function toLines(to, bits, n) {
    if (!to || !bits) return bits; const vote = Array.from({ length: n }, () => ({})); for (let i = 0; i < to.length; i++) { const v = vote[to.charCodeAt(i) - 35]; if (v) v[bits[i]] = (v[bits[i]] || 0) + 1; }
    return vote.map(v => Object.keys(v).sort((a, b) => v[b] - v[a])[0] || '0').join('');
  }

  const G = { decode, glyph, region, pick, smooth, toBits, toLines };
  if (typeof module !== 'undefined' && module.exports) module.exports = G; else root.Geo = G;
})(typeof window !== 'undefined' ? window : this);
