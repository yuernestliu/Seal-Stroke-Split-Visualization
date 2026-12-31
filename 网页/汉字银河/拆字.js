/* 汉字银河 · 拆字：一个字（或几个字，比如名字）立在上面，笔画按部件一层层落下来，最底下一排是不能再拆的基本构件。

   Split({ info, sky }) → 场景。info(i) 给出第 i 个字 { label, g, fine, kids, own, more }；
     show(list, from)   list 是字的编号；from 是它在星空里的位置（从那里飞出来）
     hide()             收起
     seek(t)            0 合拢 – 1 全拆开；at() 现在拆到哪里
     frame(pen, box, dt) 每一帧由 星空.js 调用；pen 见 星空.js 的 PEN
     hit(x, y)          鼠标下面是哪个构件
     still(pen, box)    画一张全拆开的静止图（存图用）

   颜色跟着笔画走：上面那个字里染成什么颜色的几笔，落下来的就是那种颜色的部件。 */
(function () {
  'use strict';
  const HUES = ['#ff8163', '#7fb8f7', '#ecba55', '#6fcfab', '#c0a1f2'], WHITE = '#fff1de';     // 朱砂、石青、赭石、石绿、藤紫
  const light = hex => [1, 3, 5].map(i => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
  const PAINT = HUES.map(light), INK = light(WHITE);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  const ease = u => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2), smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
  const WRITE = 1.15, STEP = 1.2;                           // 写出来、落一层，各几秒

  function Split({ info }) {
    let roots = [], all = [], T = 0, end = 1, playing = false, open = 0, want = 0, from = null, hover = null, laid = '', cap = 0, tight = false;

    // ------------------------------------------------------------ 把字展开成一棵树
    function node(label, i, g, kids, parent, part, hue) {
      const n = { label, i, g, parent, part, hue, kids: [], depth: parent ? parent.depth + 1 : 0, x: 0, y: 0, size: 10, t0: 0, warm: 0 };
      all.push(n);
      if (parent && g) {                                    // 它在上一层的字里占着哪一块：落下来时从那里出发
        const r = window.Geo.region(parent.g, part);
        n.r = r && { ...r, kx: g.w > 0.12 && r.w > 0.02 ? r.w / g.w : r.h / Math.max(g.h, 0.05), ky: g.h > 0.12 && r.h > 0.02 ? r.h / g.h : r.w / Math.max(g.w, 0.05) };
      }
      kids.forEach((k, j) => {
        const col = parent || kids.length > 1 ? (j === 0 && hue >= 0 ? hue : (Math.max(0, hue) + j + (hue >= 0 && n.depth > 1 ? 1 : 0)) % HUES.length) : 0;
        const c = child(n, k, j, col); if (c) n.kids.push(c);
      });
      if (n.kids.length < 2) { for (const c of n.kids) all.splice(all.indexOf(c), 1); n.kids = []; }
      return n;
    }
    function child(p, k, j, hue) {
      if (!window.Geo.region(p.g, j)) return null;
      if (typeof k === 'number') { const c = info(k); return node(c.label, k, c.fine(), p.depth > 7 ? [] : c.kids, p, j, hue); }
      const m = p.i !== null && info(p.i).more && info(p.i).more[j];      // 自己没有字形的部件：就用它在这个字里的样子
      return node(k, null, window.Geo.pick(p.g, j, m && m[2]), m ? m[0] : [], p, j, hue);
    }

    // ------------------------------------------------------------ 摆放：基本构件都落到最底下一排，中间的部件在它们上方
    function layout(b) {
      const key = [b.x, b.y, b.w, b.h, cap, roots.map(r => r.label).join('')].join(); if (key === laid) return; laid = key;
      const tall = b.h > b.w * 1.15, leaves = all.filter(n => !n.kids.length), deep = Math.max(...all.map(n => n.depth)), many = roots.length > 1;
      const gaps = roots.length - 1, slots = leaves.length + gaps * 0.7, step = Math.min(b.w * (tall ? 0.94 : 0.84) / Math.max(slots, 1), tall ? 92 : 148), low = clamp(step * 0.60, 20, tall ? 58 : 84);
      const top = clamp(Math.min(b.h * (tall ? 0.19 : deep > 4 ? 0.21 : 0.26), b.w * (many ? 0.62 / roots.length : 0.42)), 70, deep ? 230 : 300);
      const room = b.h - top - low - cap - (tall ? 170 : 150), drop = deep ? Math.min(room / deep, tall ? 150 : deep === 1 ? 200 : 165) : 0;      // 层与层的距离（从中心算）
      tight = drop > 0 && drop < 104;                        // 层数多、挨得紧：释文挪到字的右边，给连线让出地方
      const inner = clamp(Math.min(drop * (tight ? 0.56 : 0.62), step * 1.05, 104), 20, 104), first = deep ? top / 2 + drop - (deep > 1 ? inner : low) / 2 + 26 + cap : 0;
      const total = top + (deep ? first - top / 2 + (deep - 1) * drop + low / 2 : 0), y0 = b.y + (b.h - total) / 2 + top / 2 - (tall ? 24 : 4);
      let x = b.x + b.w / 2 - slots * step / 2;
      const put = n => {
        if (!n.kids.length) { n.x = x + step / 2; x += step; } else { n.kids.forEach(put); n.x = (n.kids[0].x + n.kids[n.kids.length - 1].x) / 2; }
        n.size = !n.parent ? top : n.kids.length ? inner : low;
        n.y = !n.parent ? y0 : y0 + first + ((n.kids.length ? n.depth : deep) - 1) * drop;
        n.turn = n.parent && !n.kids.length && n.depth < deep ? y0 + first + (n.depth - 1) * drop - inner * 0.5 - 8 : 0;      // 直落好几层的线：先在自己那一层拐好弯，再笔直下去，不从别的字上穿过
      };
      const order = n => { n.kids.sort((a, b2) => (Math.abs(a.r.x - b2.r.x) > 0.16 ? a.r.x - b2.r.x : a.r.y - b2.r.y)); n.kids.forEach(order); };      // 左右次序跟着它们在字里的位置，落下来不交叉
      roots.forEach((r, i) => { order(r); if (i) x += step * 0.7; put(r); });
      if (!many && deep) {                                  // 让上面的字居中，但两头的构件不出画面
        const edge = low / 2 + 10, l = Math.min(...leaves.map(n => n.x)), r = Math.max(...leaves.map(n => n.x)), dx = clamp(b.x + b.w / 2 - roots[0].x, Math.min(0, b.x + edge - l), Math.max(0, b.x + b.w - edge - r));
        for (const n of all) n.x += dx;
      }
    }
    function schedule() {
      const walk = (n, t) => { n.t0 = t; n.kids.forEach((k, i) => walk(k, t + (n.parent ? STEP : WRITE + 0.25) + i * 0.09)); };
      roots.forEach((r, i) => walk(r, i * 0.16)); end = Math.max(...all.map(n => n.t0)) + STEP;
    }
    const rise = n => clamp((T - n.t0) / (n.parent ? (n.kids.length ? STEP : STEP * 1.05) : WRITE), 0, 1);

    // ------------------------------------------------------------ 画
    function render(pen, on, full) {
      const near = hover && on > 0.5 ? hover : null, path = new Set();
      for (let a = near; a; a = a.parent) path.add(a);
      const kin = n => { for (let a = n; a; a = a.parent) if (a === near) return true; return path.has(n); };
      for (const n of all) {                                // 牵着上下两层的细线
        if (!n.parent) continue;
        const u = full ? 1 : rise(n), a = smooth(0.55, 1, u) * on * (near ? (kin(n) ? 1 : 0.25) : 1);
        if (a > 0.01) pen.line(n.parent.x + (n.r ? n.r.x : 0) * n.parent.size * 0.55, n.parent.y + n.parent.size * 0.5 * Math.max(0.3, n.parent.g.h) + (n.parent.parent ? (tight ? 5 : 22) : roots.length > 1 ? 34 : 12 + cap), n.x, n.y - n.size * 0.5 * Math.max(0.2, n.g.h) - (tight ? 5 : 10), PAINT[n.hue], 0.05 * a, 0.34 * a, n.turn);
      }
      for (const n of all) {
        const u = full ? 1 : rise(n); if (u <= 0) continue;
        const e = ease(u), p = n.parent, warm = near ? (kin(n) ? 1.12 : 0.2) : 1, leaf = !n.kids.length;
        let x = n.x, y = n.y, sx = n.size, sy = n.size;
        if (!p) {
          if (from && u < 1) { const q = ease(clamp(u * 1.25, 0, 1)); x = lerp(from.x, x, q); y = lerp(from.y, y, q); sx = sy = lerp(14, n.size, q); }
        } else if (n.r) {
          x = lerp(p.x + n.r.x * p.size, n.x, e); y = lerp(p.y + n.r.y * p.size, n.y, e);
          sx = lerp(n.r.kx * p.size, n.size, e); sy = lerp(n.r.ky * p.size, n.size, e);
        }
        const own = p ? PAINT[n.hue] : INK, base = (!p ? 1.0 : leaf ? 1.12 : 0.8) * on * warm;
        // 它的部件落下去的同时，自己的笔画染上对应的颜色
        const cols = n.kids.length ? [] : null, mask = near && path.has(n) && n !== near ? holds(n, near) : null;
        for (const k of n.kids) cols[k.part] = mix(own, PAINT[k.hue], full ? 1 : smooth(0, 0.35, rise(k)));
        pen.shade(x, y, Math.max(sx, sy) * 0.8, 0.5 * on);
        const paint = q => (cols && cols[q]) || own;
        if (!p) pen.write(n.g, x, y, sx, sy, base, u, paint, mask);
        else {
          const m = smooth(0.2, 0.75, e), a = base * smooth(0, 0.12, u);
          if (m < 1 && n.r) pen.part(p.g, n.part, n.r, x, y, sx / n.r.kx, sy / n.r.ky, a * (1 - m), own);     // 起先是上一层字里的那几笔
          if (m > 0) pen.write(n.g, x, y, sx, sy, a * m, 1, paint, mask);                                          // 渐渐变成它自己单独写的样子
        }
        const say = (roots.length > 1 || p) && (full || u > 0.75) ? smooth(0.75, 1, u) * on * (near && !kin(n) ? 0.25 : 1) : 0;
        if (say > 0.02) { const side = tight && p && n.kids.length; pen.text(name(n.label), side ? x + n.size * 0.5 * n.g.w + 13 : x, side ? y : y + n.size * 0.5 * Math.max(0.45, n.g.h) + 17, p ? 13 : 16, 0.8 * say); }
        n.px = x; n.py = y; n.ps = Math.max(sx, sy);
      }
    }
    const name = l => (l[0] === '*' ? (l.length > 1 ? `（${l.slice(1)}）` : '') : l);      // 带括号的是画出来的一笔，不是独立的字

    // 上面的字里，哪几笔最终属于下面的 leaf：先看属于哪个部件，再到那个部件里找离得最近的一笔
    function holds(n, leaf) {
      n.held = n.held || new Map(); if (n.held.has(leaf)) return n.held.get(leaf);
      let c = leaf; while (c.parent !== n) c = c.parent;
      const s = n.g.segs, out = new Uint8Array(s.length / 8), deep = c === leaf ? null : holds(c, leaf), q = c.g.segs;
      for (let i = 0; i < s.length; i += 8) {
        if (s[i + 7] !== c.part) continue; if (!deep) { out[i / 8] = 1; continue; }
        const x = ((s[i] + s[i + 2]) / 2 - c.r.x) / c.r.kx, y = ((s[i + 1] + s[i + 3]) / 2 - c.r.y) / c.r.ky; let bd = 1e9, bi = 0;
        for (let j = 0; j < q.length; j += 8) { const d = ((q[j] + q[j + 2]) / 2 - x) ** 2 + ((q[j + 1] + q[j + 3]) / 2 - y) ** 2; if (d < bd) { bd = d; bi = j / 8; } }
        out[i / 8] = deep[bi];
      }
      n.held.set(leaf, out); return out;
    }

    return {
      get active() { return want > 0; }, get showing() { return open > 0.004; }, get roots() { return roots; }, get simple() { return all.length === roots.length; },
      show(list, star) { all = []; roots = list.map(i => { const c = info(i); return node(c.label, i, c.fine(), c.kids, null, 0, -1); }); laid = ''; schedule(); T = 0; playing = true; want = 1; open = Math.max(open, 0.01); from = star || null; hover = null; },
      hide() { want = 0; hover = null; },
      seek(t) { playing = false; T = lerp(WRITE + 0.02, end, t); }, at: () => clamp((T - WRITE) / Math.max(0.01, end - WRITE), 0, 1), done() { T = end; playing = false; },
      replay() { T = WRITE; playing = true; from = null; },
      set cap(v) { cap = v; },                              // 字下面给释文留多高（窄屏上释文在字的正下方）
      place(b) { if (roots.length) layout(b); return roots[0]; },
      frame(pen, b, dt) {
        open += (want - open) * (1 - Math.exp(-dt * (want ? 5 : 7))); if (Math.abs(want - open) < 0.004) open = want;
        if (!open) { all = []; roots = []; return false; }
        layout(b); if (playing) { T += dt; if (T >= end) { T = end; playing = false; } }
        render(pen, open, false); return playing || open !== want;
      },
      still(pen, b) { const keep = laid; laid = ''; hover = null; layout(b); render(pen, 1, true); laid = keep && ''; },
      hit(x, y) { let best = null, bd = 1; for (const n of all) if (rise(n) > 0.9) { const d = Math.hypot(x - n.x, y - n.y) / Math.max(26, n.size * 0.62); if (d < bd) { bd = d; best = n; } } return best; },
      hover(n) { const c = n !== hover; hover = n; return c; },
    };
  }
  window.Split = Split;
})();
