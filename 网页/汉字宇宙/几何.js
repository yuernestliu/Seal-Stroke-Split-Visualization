/* 汉字宇宙 · 几何：写法路径的解码与放置。浏览器和 node 都能用（node 里 require 它做核对）。

   放置公式与 小篆字库/工具/xzlib.py 的 place_point 完全相同：
     字的画布宽 W、高 H 取原图像素；归一化坐标左下为原点、Y 向上。
     写法画在单位框里，u、v ∈ [0,1]，左下为原点、v 向上。
     P = A + R(rotationDeg)·(u·scaleX·W, v·scaleY·H)，A = (anchorX·W, anchorY·H)；
     画到屏幕（Y 向下）时 y = H − P.y。scaleX、scaleY 为负表示左右、上下翻转。 */
(function (root) {
  'use strict';

  // 'M500,0Q259,768,213,746L…' → [['M',0.5,0],['Q',0.259,0.768,0.213,0.746],…]
  function parse(str) {
    const out = [];
    const re = /([MLQC])([^MLQC]*)/g;
    let m;
    while ((m = re.exec(str))) out.push([m[1], ...m[2].split(',').map(v => +v / 1000)]);
    return out;
  }

  function placePoint(u, v, p, W, H) {
    const ax = p.anchorX * W, ay = p.anchorY * H;
    let dx = u * p.scaleX * W, dy = v * p.scaleY * H;
    const t = (p.rotationDeg || 0) * Math.PI / 180;
    if (t) {
      const c = Math.cos(t), s = Math.sin(t);
      [dx, dy] = [dx * c - dy * s, dx * s + dy * c];
    }
    return [ax + dx, H - (ay + dy)];
  }

  function placed(cmds, p, W, H) {
    return cmds.map(c => {
      const o = [c[0]];
      for (let i = 1; i < c.length; i += 2) o.push(...placePoint(c[i], c[i + 1], p, W, H));
      return o;
    });
  }

  function toD(pc) {
    return pc.map(c => c[0] + c.slice(1).map(v => (Math.round(v * 100) / 100)).join(' ')).join(' ');
  }

  // 单位框四角放进字以后的外框（屏幕坐标，Y 向下）
  function box(p, W, H) {
    const xs = [], ys = [];
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const [x, y] = placePoint(u, v, p, W, H);
      xs.push(x); ys.push(y);
    }
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }

  function lerp(a, b, t) {
    const o = {};
    for (const k of ['anchorX', 'anchorY', 'scaleX', 'scaleY', 'rotationDeg']) o[k] = (a[k] || 0) + ((b[k] || 0) - (a[k] || 0)) * t;
    return o;
  }

  /* 把一个字（或部件）的全部笔画变成短线段，供星空里逐笔「写」出来。
     list: [{ cmds, pl, part }]，cmds 是单位框里的路径，pl 是放置参数，part 是第几个部件（上色用）。
     返回 Float32Array，每段 8 个数：x0 y0 x1 y1（以字的中心为原点、长边为 1，Y 向下）、
     这一段在本笔里的起止 0–1、本笔什么时候开始写 0–0.55、部件序号。写法里没有笔顺，只按路径的先后错开。 */
  function strokes(list, W, H, fine) {
    const lines = [];
    for (const { cmds, pl, part } of list) {
      let cur = null, x = 0, y = 0;
      for (const c of placed(cmds, pl, W, H)) {
        if (c[0] === 'M') { cur = { part, p: [c[1], c[2]] }; lines.push(cur); }
        else if (c[0] === 'L') cur.p.push(c[1], c[2]);
        else {
          const q = c[0] === 'Q', x1 = c[1], y1 = c[2], x2 = q ? x1 : c[3], y2 = q ? y1 : c[4], x3 = c[c.length - 2], y3 = c[c.length - 1];
          const bend = Math.hypot(x - x1 - x2 + x3, y - y1 - y2 + y3) / Math.max(W, H), n = Math.max(1, Math.min(8, Math.ceil(Math.sqrt(bend * (fine || 60)))));
          for (let i = 1; i <= n; i++) {
            const t = i / n, u = 1 - t;
            if (q) cur.p.push(u * u * x + 2 * u * t * x1 + t * t * x3, u * u * y + 2 * u * t * y1 + t * t * y3);
            else cur.p.push(u ** 3 * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3, u ** 3 * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3);
          }
        }
        x = c[c.length - 2]; y = c[c.length - 1];
      }
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
    for (const l of lines) { n += Math.max(1, l.p.length / 2 - 1); for (let i = 0; i < l.p.length; i += 2) { x0 = Math.min(x0, l.p[i]); x1 = Math.max(x1, l.p[i]); y0 = Math.min(y0, l.p[i + 1]); y1 = Math.max(y1, l.p[i + 1]); } }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, k = 1 / Math.max(x1 - x0, y1 - y0, 1e-6), out = new Float32Array(n * 8);
    let o = 0;
    lines.forEach((l, i) => {
      const p = l.p, m = p.length / 2, wait = 0.55 * i / Math.max(1, lines.length);
      let total = 0, at = 0;
      for (let j = 1; j < m; j++) total += Math.hypot(p[j * 2] - p[j * 2 - 2], p[j * 2 + 1] - p[j * 2 - 1]);
      if (m === 1) { const a = (p[0] - cx) * k, b = (p[1] - cy) * k; out.set([a, b, a, b, 0, 1, wait, l.part], o); o += 8; }
      for (let j = 1; j < m; j++) {
        const d = Math.hypot(p[j * 2] - p[j * 2 - 2], p[j * 2 + 1] - p[j * 2 - 1]), f0 = total ? at / total : 0;
        at += d;
        out.set([(p[j * 2 - 2] - cx) * k, (p[j * 2 - 1] - cy) * k, (p[j * 2] - cx) * k, (p[j * 2 + 1] - cy) * k, f0, total ? at / total : 1, wait, l.part], o); o += 8;
      }
    });
    return out;
  }

  const G = { parse, placePoint, placed, toD, box, lerp, strokes };
  if (typeof module !== 'undefined' && module.exports) module.exports = G;
  else root.Geo = G;
})(typeof window !== 'undefined' ? window : this);
