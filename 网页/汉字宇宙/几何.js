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

  const G = { parse, placePoint, placed, toD, box, lerp };
  if (typeof module !== 'undefined' && module.exports) module.exports = G;
  else root.Geo = G;
})(typeof window !== 'undefined' ? window : this);
