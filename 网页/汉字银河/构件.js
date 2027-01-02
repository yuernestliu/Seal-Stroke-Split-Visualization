/* 汉字银河 · 构件：所有不能再拆的基本构件，从银河里各自的星飞过来，按「画的是什么」排成九类。
   越亮的，用到它的字越多。底下的滑杆拖到「前 N 个」，银河里只靠这 N 个就拼得出的字一颗颗亮起来。

   Table({ info, groups, sky, star }) → 场景（接口见 星空.js 开头）
     groups   数据里的 table：[[类名, [字的编号…]]…]，每类里用得最多的在前
     show()、hide()
     size     一共几个构件；top(n) 只点亮用得最多的 n 个；first(n) 现在点亮了几个
     order    全部构件，用得最多的在前 */
(function () {
  'use strict';
  const light = hex => [1, 3, 5].map(i => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2)), GOLD = light('#ffdca8'), DIM = light('#c9b48f');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, ease = u => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
  const COLUMNS = [[0, 1, 2], [3, 4, 5, 6], [7, 8]];         // 宽屏上分三栏：自然、人、器物和记号

  function Table({ info, groups, sky, star }) {
    const cells = [], heads = groups.map(([name], k) => ({ name, k, x: 0, y: 0 }));
    groups.forEach(([, list], k) => list.forEach((i, j) => cells.push({ i, k, j, x: 0, y: 0, s: 30, t: 0, grow: 0, a: 1, no: 0 })));
    const order = cells.slice().sort((a, b) => info(b.i).used - info(a.i).used || a.i - b.i), most = Math.max(1,Math.log1p(info(order[0].i).used));
    order.forEach((c, n) => { c.no = n; c.lum = 0.36 + 0.74 * Math.log1p(info(c.i).used) / most; c.wait = 0.55 * ((c.i * 7919) % 97) / 97; });
    let open = 0, want = 0, clock = 0, hover = null, N = cells.length, laid = '', scroll = 0, high = 0, drag = null, slide = 0, B = { x: 0, y: 0, w: 1, h: 1 }, room = 1;

    // ------------------------------------------------------------ 摆放：宽屏三栏，刚好放进一屏；窄屏一栏，上下滑
    function layout(b) {
      const key = [b.w, b.h].join(); B = b; if (key === laid) return; laid = key;
      const narrow = b.w < 760, top = narrow ? 66 : 74, foot = narrow ? 104 : 112, cols = narrow ? [groups.map((_, k) => k)] : COLUMNS, gap = clamp(b.w * 0.045, 30, 76);
      const wide = Math.min(b.w * (narrow ? 0.93 : 0.9), 1360), w = (wide - gap * (cols.length - 1)) / cols.length, HEAD = narrow ? 48 : 46, fit = c => { const per = Math.floor(w / c); return Math.max(...cols.map(l => l.reduce((h, k) => h + HEAD + Math.ceil(groups[k][1].length / per) * c * 1.06, 0))); };
      let c = narrow ? w / Math.max(6, Math.round(w / 52)) : 60; room = b.h - top - foot; if (!narrow) while (c > 31 && fit(c) > room) c -= 0.5;
      const per = Math.floor(w / c + 1e-6), pad = (w - per * c) / 2; high = 0;
      cols.forEach((l, q) => {
        const x0 = b.x + (b.w - wide) / 2 + q * (w + gap) + pad; let y = b.y + top;
        for (const k of l) {
          if(!groups[k][1].length)continue;
          heads[k].x = x0 + c * 0.2; heads[k].y = y + HEAD * 0.64; y += HEAD;
          for (const m of cells) if (m.k === k) { m.x = x0 + (m.j % per + 0.5) * c; m.y = y + (Math.floor(m.j / per) + 0.5) * c * 1.06; m.s = c * 0.60; }
          y += Math.ceil(groups[k][1].length / per) * c * 1.06;
        }
        high = Math.max(high, y - b.y - top);
      });
      scroll = clamp(scroll, 0, Math.max(0, high - room));
    }

    function frame(pen, b, dt) {
      clock += dt; open += (want - open) * (1 - Math.exp(-dt * (want ? 4 : 5))); if (Math.abs(want - open) < 0.004) open = want;
      if (!open) return false;
      layout(b); const max = Math.max(0, high - room);
      if (slide) { scroll += slide * dt; slide *= Math.exp(-dt * 3.2); if (Math.abs(slide) < 8) slide = 0; }
      scroll = clamp(scroll, 0, max); let busy = open !== want || slide !== 0;
      const top = B.y + (B.w < 760 ? 64 : 0), low = B.y + B.h - (B.w < 760 ? 112 : 88), edge = y => (max ? clamp((y - top) / 26, 0, 1) * clamp((low - y) / 40, 0, 1) : 1);      // 滑出上下边的淡掉
      for (const h of heads) { if(!groups[h.k][1].length)continue; const y = h.y - scroll; pen.text(h.name, h.x, y, 14, 0.85 * open * open * edge(y), '#b9b09f', 'left'); }
      for (const c of cells) {
        c.t = clamp(c.t + dt * (want ? 0.78 : -1.5), 0, 1 + c.wait); const lead = c.wait * (want ? 1 : 0), u = c.t >= 1 + lead ? 1 : clamp(c.t - lead, 0, 1), e = ease(u); if (u < 1) busy = true; if (u <= 0) continue;
        const on = c.no < N, hot = c === hover, y1 = c.y - scroll, f = 1 - Math.exp(-dt * 8); c.grow += ((hot ? 1 : 0) - c.grow) * f; c.a += ((on ? 1 : 0.17) - c.a) * f; if (Math.abs(c.a - (on ? 1 : 0.17)) + Math.abs(c.grow - (hot ? 1 : 0)) > 0.01) busy = true;
        const from = u < 1 ? sky.where(star(c.i)) : null, x = from ? lerp(from.x, c.x, e) : c.x, y = from ? lerp(from.y, y1, e) - Math.sin(e * Math.PI) * 26 : y1, s = lerp(5, c.s, e) * (1 + 0.42 * c.grow), a = edge(y1);
        c.px = x; c.py = y; if (y < -40 || y > B.h + 40) continue;
        if (u >= 1) pen.shade(x, y, s * 1.25, (on ? 0.82 : 0.66) * a);      // 字后面压暗一点，银河亮起来时也看得清
        pen.write(info(c.i).g, x, y, s, s, Math.min(1, open * 1.4) * lerp(1.2, lerp(c.lum * c.a, 1.7, c.grow), e) * lerp(1, a, e), 1, on || hot ? GOLD : DIM, null, 1 / 24);
        if (u < 0.98) pen.spark(x, y, 1.8 * (1 - e) * Math.min(1, u * 6), 12, GOLD);
      }
      return busy;
    }

    const near = (x, y) => { let b = null, bd = 1; for (const c of cells) if (c.t >= 1) { const d = Math.hypot(x - c.px, y - c.py) / (c.s * 0.86); if (d < bd) { bd = d; b = c; } } return b; };
    return {
      get active() { return want > 0; }, get showing() { return open > 0.004; }, size: cells.length, order: order.map(c => c.i), first: () => N,
      show() { want = 1; laid = ''; for (const c of cells) c.t = 0; hover = null; }, hide() { want = 0; hover = null; for (const c of cells) c.t = Math.min(c.t, 1); }, top(n) { N = clamp(Math.round(n), 0, cells.length); },
      frame, hit: near, hover(c) { const v = c !== hover; hover = c; return v; }, wheel(d) { scroll += d; slide = 0; },
      down(x, y) { if (high <= room) return false; drag = { y, s: scroll, at: performance.now(), v: 0, last: y, moved: false, x }; slide = 0; return true; },
      move(x, y) { if (!drag) return; const now = performance.now(), g = Math.max(1, now - drag.at) / 1000; drag.v = lerp(drag.v, (drag.last - y) / g, 0.4); drag.last = y; drag.at = now; if (Math.abs(y - drag.y) > 6) drag.moved = true; if (drag.moved) scroll = drag.s - (y - drag.y); },
      up(x, y) { const d = drag; drag = null; if (!d) return; if (d.moved) { if (performance.now() - d.at < 80) slide = clamp(d.v, -2600, 2600); return; } return near(x, y); },
      peek: () => ({ cells: cells.length, n: N, scroll, high, room, first: cells.slice(0, 3).map(c => [Math.round(c.px), Math.round(c.py), Math.round(c.s)]) }), at: i => { const c = cells.find(q => q.i === i); return c && { x: c.px, y: c.py }; },
    };
  }
  window.Table = Table;
})();
