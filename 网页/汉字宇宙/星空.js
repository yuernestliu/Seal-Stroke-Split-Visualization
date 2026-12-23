/* 汉字宇宙 · 星空：管镜头、手势和星的运动，决定每一刻哪颗星多亮、哪些字被写出来。
   真正画到屏幕由 银河.js 负责。这里只管「星」，不懂字和部件的含义；选谁、拉谁过来由 宇宙.js 决定。

   Sky({ canvas, ink, nodes, river, glyph, view, onPick, onHover, onEmpty, onZoom, intro })
     canvas   画星空；ink 是盖在上面的透明画布，只写说明用的宋体小字
     nodes    每颗星 { type: 'char' | 'comp', label, x, y, mag: 0–1 亮度, big: 是否部首, drawable: 有没有像样的小篆 }
     glyph(n) 这颗星的小篆笔画（几何.js 的 strokes 的结果）；返回 null 就改写宋体
     view()   没有被侧栏挡住的区域 { cx, cy, w, h }（像素）
     onZoom(r) 镜头是全图的几倍
   返回 { focus, release, fit, zoom, glint, capacity, wake, state }

   手感和外观常用的几个数都在 TUNE 里；云、星尘、曝光在 银河.js 的 LOOK 里。 */
(function () {
  'use strict';

  const TUNE = {
    drift: 1.1,           // 平时每颗星漂动的幅度（像素）
    depth: 10,            // 鼠标移动时，近处和远处的星错开多少（像素）
    twinkle: 0.40,        // 闪烁的幅度
    flash: 1,             // 偶尔忽然一亮的强弱，0 关掉
    pull: 5.2,            // 拉过来的快慢，越大越快
    back: 3.6,            // 放回去的快慢
    dim: 0.24,            // 选中一个字时，其余的星暗到几成
    hold: 3.2,            // 星光写出一个字以后停几秒
    line: [1 / 31, 1 / 50],   // 笔画的粗细，字长边的几分之一：小字用前者，大字用后者（《说文》原图约 1/20）
  };
  const SERIF = getComputedStyle(document.documentElement).getPropertyValue('--serif') || 'serif';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const hash = n => { let h = Math.imul(Math.floor(n * 1000) ^ 0x9e3779b9, 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const light = hex => [1, 3, 5].map(i => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));   // 颜色 → 光的强度
  const INK = light('#fff1de'), GOLD = light('#ffdca8');

  function Sky({ canvas, ink, nodes, river, glyph, view, onPick, onHover, onEmpty, onZoom, intro }) {
    const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
    const pen = ink.getContext('2d');
    let cw = 0, ch = 0, dpr = 1;

    // ------------------------------------------------------------ 星的初始状态
    let [len, tilt, bend] = river;
    if (window.innerHeight > window.innerWidth * 1.15) {    // 竖屏：把银河转得更陡，填满窄长的画面
      const c = Math.cos(-0.72), s = Math.sin(-0.72);
      for (const n of nodes) [n.x, n.y] = [n.x * c - n.y * s, n.x * s + n.y * c];
      tilt -= 0.72;
    }
    nodes.forEach((n, i) => {
      const m = n.mag, r = hash(i + 0.5), q = hash(i + 7919);
      n.hx = n.tx = n.x; n.hy = n.ty = n.y; n.vx = n.vy = 0; n.px = n.py = -1e5;
      n.w = TUNE.back; n.wait = 0; n.moving = false;
      n.on = 0; n.ink = 0; n.held = false; n.size = 0; n.paint = null; n.color = null; n.g = null;   // on：0 普通的星，1 被拉过来；ink：字写到几成
      n.p1 = hash(i) * 6.283; n.p2 = q * 6.283; n.sp = 0.25 + hash(i + 104729) * 0.55;
      n.z = n.big ? 0.4 : hash(i + 271);
      n.u = (n.hx * Math.cos(tilt) + n.hy * Math.sin(tilt)) / len + 0.5;                          // 在河的上游还是下游，0–1
      if (n.big) { n.col = [1, 0.70, 0.36]; n.lum = 6; n.core = 1.2; n.halo = 30; n.haze = 0.2; }
      else if (n.type === 'comp') { n.col = [1, 0.64, 0.28]; n.lum = 0.16 + 2 * m * m; n.core = 0.5 + 0.3 * m; n.halo = 3 + 9 * m * m; n.haze = 0.12; }
      else { n.col = q < 0.18 ? [1, 0.86, 0.70] : q < 0.5 ? [0.95, 0.95, 1] : [0.60, 0.76, 1]; n.lum = 0.34 + 2.7 * Math.pow(m, 2.4) * (0.6 + 0.8 * r); n.core = 0.52 + 0.34 * m; n.halo = 3 + 13 * m * m; n.haze = 0.1 + 0.05 * m; }
    });
    const xs = nodes.map(n => n.hx).sort((a, b) => a - b), ys = nodes.map(n => n.hy).sort((a, b) => a - b);
    const pct = (arr, q) => arr[Math.floor((arr.length - 1) * q)];
    const ext = { x0: pct(xs, 0.004), x1: pct(xs, 0.996), y0: pct(ys, 0.004), y1: pct(ys, 0.996) };
    {                                                       // 每颗星离最近的邻居多远：越密的地方，要放得越大才写得下字
      const cell = 40, grid = new Map(), key = (a, b) => a * 100003 + b;
      for (const n of nodes) { const k = key(Math.floor(n.hx / cell), Math.floor(n.hy / cell)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); }
      for (const n of nodes) {
        const gx = Math.floor(n.hx / cell), gy = Math.floor(n.hy / cell);
        n.nn = cell;
        for (let a = gx - 1; a <= gx + 1; a++) for (let b = gy - 1; b <= gy + 1; b++) for (const o of grid.get(key(a, b)) || []) if (o !== n) n.nn = Math.min(n.nn, Math.hypot(o.hx - n.hx, o.hy - n.hy));
      }
    }

    const galaxy = window.Galaxy(canvas, { seeds: nodes.map(n => ({ x: n.hx, y: n.hy, w: n.type === 'char' ? 1 : 0.6 })), river: [len, tilt, bend] });
    canvas = galaxy.canvas || canvas;
    const heads = nodes.filter(n => n.big);

    // ------------------------------------------------------------ 镜头
    const cam = { x: 0, y: 0, k: 1 }, vc = { x: 0, y: 0 }, par = [0, 0], aim = [0, 0];
    let k0 = 1, kf = 1, F = 0, hole = { x: 0, y: 0, r: 0 }, focused = null, links = [], hoverNode = null;
    let flight = null, zooming = null, glide = null;
    const sx = x => (x - cam.x) * cam.k + vc.x, sy = y => (y - cam.y) * cam.k + vc.y;
    function fitCam() {
      const v = view(), foot = v.h > v.w ? 74 : 20;         // 下面给说明文字留一点地方
      return { x: (ext.x0 + ext.x1) / 2, y: (ext.y0 + ext.y1) / 2, k: Math.min(v.w / (ext.x1 - ext.x0), (v.h - foot * 2) / (ext.y1 - ext.y0)) * 0.96 };
    }
    function fly(to, D = 1200, out) {
      zooming = glide = null;
      if (RM.matches) { Object.assign(cam, to); wake(); return; }
      flight = { a: { ...cam }, to, t0: performance.now(), D, out }; wake();
    }
    function resize() {
      const v = view(), first = !cw;
      cw = window.innerWidth; ch = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      ink.width = Math.round(cw * dpr); ink.height = Math.round(ch * dpr);
      galaxy.resize(cw, ch);
      const was = k0; k0 = fitCam().k;
      if (first) { vc.x = v.cx; vc.y = v.cy; } else if (!focused && Math.abs(cam.k / was - 1) < 0.02) { flight = null; Object.assign(cam, fitCam()); }   // 看着全图时，窗口变了也保持全图
      wake();
    }

    // ------------------------------------------------------------ 拉过来、放回去
    const radius = () => { const v = view(); return Math.max(120, Math.min(v.w, v.h) / 2 - 30); };
    const scale = () => clamp(radius() / 390, 0.72, 1.12);
    const capacity = () => { const R = radius() / scale(); return clamp(Math.floor(Math.PI * (R * R - 130 * 130) / 3600 * 0.46), 10, 42); };

    /* groups: [{ node: 部件星或 null, color: '#rrggbb', items: [{ node, close: 0–1, part }] }]
       close 越大离中心越近、字越大；part 是这个字里与中心共用的那个部件（第几个），会染成这一组的颜色。
       node 是这一组共用的部件，放在中心和这一组之间。paint 是中心字各部件的颜色。 */
    function focus(center, groups, { stay = false, paint = null } = {}) {
      const R = radius(), u = scale(), rin = 84 * u;
      const cx = center.held && !stay ? center.tx : center.hx, cy = center.held && !stay ? center.ty : center.hy;
      const k = clamp(cam.k, k0 * 1.45, k0 * 6);
      const pos = [];                                       // 像素坐标，中心为原点
      const total = groups.reduce((s, g) => s + Math.max(3, g.items.length), 0) || 1;
      const lead = groups.reduce((a, g) => (!a || g.items.length > a.items.length ? g : a), null);
      const toward = g => (g && g.node ? Math.atan2(g.node.hy - cy, g.node.hx - cx) : -0.6);
      // 扇区：每组占的角度按字数分，最大的一组朝着它的部件本来所在的方向
      let ang = 0;
      const sector = new Map();
      for (const g of groups) { const w = groups.length === 1 ? 6.283 : 6.283 * Math.max(3, g.items.length) / total; sector.set(g, [ang + w / 2, w]); ang += w; }
      const turn = lead ? toward(lead) - sector.get(lead)[0] : 0;
      for (const g of groups) {
        const [mid, w] = sector.get(g), th = mid + turn, n = g.items.length, col = light(g.color);
        if (g.node) pos.push({ node: g.node, x: Math.cos(th) * (rin + 18 * u), y: Math.sin(th) * (rin + 18 * u), size: 30 * u, color: col, paint: [col, col, col, col], comp: true });
        const r0 = g.node ? rin + 68 * u : rin + 26 * u, rmax = Math.min(R, Math.sqrt(r0 * r0 + n * (60 * u) ** 2 * 2.6 / w));
        g.items.forEach((it, i) => {
          const r = Math.sqrt(r0 * r0 + (i + 0.5) / n * (rmax * rmax - r0 * r0));
          const a = th + (((i + 1) * 0.618034 + 0.17) % 1 - 0.5) * w * 0.9, tint = [];
          if (it.part >= 0) tint[it.part] = col.map((v, c) => lerp(v, INK[c], 0.16));
          pos.push({ node: it.node, x: Math.cos(a) * r, y: Math.sin(a) * r, size: (30 + 13 * it.close) * u, color: col, paint: tint, r });
        });
      }
      const v = view(), bx = v.w / 2 - 28, by = v.h / 2 - 40;
      for (let it = 0; it < 90; it++) {                     // 推开重叠，留出每个字的位置
        for (let i = 0; i < pos.length; i++) {
          const a = pos[i];
          for (let j = i + 1; j < pos.length; j++) {
            const b = pos[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, need = (a.size + b.size) * 0.5 + 24 * u;
            if (d < need) { const f = (need - d) / d * 0.3; a.x -= dx * f; a.y -= dy * f; b.x += dx * f; b.y += dy * f; }
          }
          const d = Math.hypot(a.x, a.y) || 1, lo = a.comp ? rin : rin + 12 * u;
          if (d < lo) { a.x *= lo / d; a.y *= lo / d; }
          a.x = clamp(a.x, -bx, bx); a.y = clamp(a.y, -by, by);
        }
      }
      const reach = pos.reduce((m, p) => Math.max(m, Math.hypot(p.x, p.y)), 110) + 30;

      const pulled = new Map(pos.map(p => [p.node, p]));
      pulled.set(center, { x: 0, y: 0, size: 104 * u, color: null, paint });
      const lens = reach / k * 0.78, far = lens * 5;
      nodes.forEach(n => {
        const p = pulled.get(n);
        n.g = null;
        if (p) {
          n.tx = cx + p.x / k; n.ty = cy + p.y / k; n.w = TUNE.pull * (0.85 + 0.3 * hash(n.p1)); n.held = true; n.size = p.size; n.color = p.color; n.paint = p.paint;
          n.wait = p.r ? 0.1 + (p.r / R) * 0.45 : 0;
        } else {                                            // 其余的星从中间让开
          const dx = n.hx - cx, dy = n.hy - cy, d = Math.hypot(dx, dy) || 0.01, l = lens * (0.78 + 0.75 * hash(n.p2 + 3) ** 2), f = d < far ? Math.sqrt(d * d + l * l * (1 - d / far) ** 2) / d : 1;   // 让开的远近各不相同，免得堆成一圈
          n.tx = cx + dx * f; n.ty = cy + dy * f; n.w = TUNE.back; n.held = false; n.wait = 0;
        }
        n.moving = true;
      });
      links = [];
      for (const g of groups) {
        const col = light(g.color);
        if (g.node) links.push({ a: center, b: g.node, color: col, main: true });
        for (const it of g.items) links.push({ a: g.node || center, b: it.node, color: col, main: false });
      }
      focused = center; kf = k; hole = { x: cx, y: cy, r: reach / k };
      if (RM.matches) settle();
      fly({ x: cx, y: cy, k });
    }

    function release() {
      if (!focused) return;
      focused = null;
      for (const n of nodes) { n.tx = n.hx; n.ty = n.hy; n.held = false; n.w = TUNE.back * (0.8 + 0.4 * hash(n.p2)); n.wait = 0; n.moving = true; }
      if (RM.matches) settle();
      wake();
    }
    function settle() { for (const n of nodes) { n.x = n.tx; n.y = n.ty; n.vx = n.vy = 0; n.moving = false; n.on = n.ink = n.held ? 1 : 0; } F = focused ? 1 : 0; }

    /* 一颗星亮起来，把自己写成一个小篆字，再变回星。u 是沿河的位置（0 上游 – 1 下游），返回选中的星。 */
    let recent = [];
    function glint(u, strength = 1) {
      if (RM.matches || focused || document.hidden || !cw || cam.k > k0 * 2.4 || age < 5) return null;
      const v = view(), m = Math.min(80, v.w * 0.12), busy = nodes.filter(n => n.g);
      if (busy.length > 5) return null;
      let best = null, bs = Infinity;
      for (const n of nodes) {
        if (n.type !== 'char' || !n.drawable || n.g || n.mag < 0.25 || n.px < m || n.px > v.w - m || n.py < 90 || n.py > v.h - 130) continue;
        if (busy.some(o => Math.hypot(o.px - n.px, o.py - n.py) < 120) || heads.some(o => Math.hypot(o.px + 18 - n.px, o.py + 16 - n.py) < 66)) continue;   // 不挤在一起，也不压住部首的名字
        const s = Math.abs(n.u - u) + Math.random() * 0.16 - n.mag * 0.06 + (recent.includes(n) ? 1 : 0);
        if (s < bs) { bs = s; best = n; }
      }
      if (!best) return null;
      best.g = { t0: clock, v: strength };
      recent = [best, ...recent].slice(0, 60); wake();
      return best;
    }

    // ------------------------------------------------------------ 每一帧
    let last = 0, lastDraw = 0, raf = 0, dirty = true, clock = 0, age = 0, slow = 0;
    function wake() { dirty = true; if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    function frame(now) {
      raf = 0;
      const gap = (now - last) / 1000, dt = clamp(gap, 0.001, 0.12), sub = Math.ceil(dt / 0.02), h = dt / sub; last = now;   // 掉帧时分几小步算，快慢不变
      clock += dt; age += dt;
      let busy = false;
      const v = view(), ease = RM.matches ? 1 : 1 - Math.exp(-dt * 7);
      if (Math.abs(v.cx - vc.x) + Math.abs(v.cy - vc.y) > 0.3) { vc.x += (v.cx - vc.x) * ease; vc.y += (v.cy - vc.y) * ease; busy = true; }
      if (flight) {
        const u = clamp((now - flight.t0) / flight.D, 0, 1), e = flight.out ? 1 - (1 - u) ** 4 : u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2, { a, to } = flight;
        cam.x = lerp(a.x, to.x, e); cam.y = lerp(a.y, to.y, e); cam.k = Math.exp(lerp(Math.log(a.k), Math.log(to.k), e));
        if (u >= 1) flight = null;
        busy = true;
      }
      if (zooming) {                                         // 滚轮缩放：平滑地追上去，鼠标指着的地方不动
        const z = zooming; cam.k *= Math.pow(z.k / cam.k, RM.matches ? 1 : 1 - Math.exp(-dt * 12));
        if (Math.abs(Math.log(z.k / cam.k)) < 0.002) { cam.k = z.k; zooming = null; }
        cam.x = z.wx - (z.px - vc.x) / cam.k; cam.y = z.wy - (z.py - vc.y) / cam.k; busy = true;
      }
      if (glide) {                                           // 拖动松手后滑一小段
        cam.x -= glide.x * dt / cam.k; cam.y -= glide.y * dt / cam.k;
        const s = Math.exp(-dt * 4.5); glide.x *= s; glide.y *= s;
        if (Math.hypot(glide.x, glide.y) < 6) glide = null;
        busy = true;
      }
      if (!focused && !flight) { cam.x = clamp(cam.x, ext.x0 - 60, ext.x1 + 60); cam.y = clamp(cam.y, ext.y0 - 60, ext.y1 + 60); }   // 不会拖丢
      if (!RM.matches) for (let i = 0; i < 2; i++) {         // 鼠标带动的远近错位；没有鼠标时也极慢地晃
        const d = (aim[i] + 0.22 * Math.sin(clock * (i ? 0.071 : 0.053) + i) - par[i]) * (1 - Math.exp(-dt * 2.4));
        par[i] += d; if (Math.abs(d) > 0.0012) busy = true;
      }
      const FT = focused ? 1 : 0;
      if (Math.abs(FT - F) > 0.002) { F += (FT - F) * (RM.matches ? 1 : 1 - Math.exp(-dt * 3.2)); busy = true; } else F = FT;
      for (const n of nodes) {
        const to = n.held ? 1 : 0;
        if (n.on !== to) { n.on += (to - n.on) * (1 - Math.exp(-dt * 4)); if (Math.abs(to - n.on) < 0.01) n.on = to; busy = true; }
        const w1 = n.held && n.on > 0.62 ? 1 : 0;             // 快到位时开始写
        if (n.ink !== w1 && (n.held ? w1 : 1)) { n.ink = clamp(n.ink + (w1 ? dt / 0.95 : -dt / 0.4), 0, 1); busy = true; }
        if (!n.moving) continue;
        busy = true;
        if (n.wait > 0) { n.wait -= dt; continue; }
        const w = n.w;                                       // 临界阻尼弹簧：起步有加速，到位不回弹
        for (let i = 0; i < sub; i++) {
          n.vx += ((n.tx - n.x) * w * w - 2 * w * n.vx) * h; n.vy += ((n.ty - n.y) * w * w - 2 * w * n.vy) * h;
          n.x += n.vx * h; n.y += n.vy * h;
        }
        if (Math.abs(n.tx - n.x) + Math.abs(n.ty - n.y) < 0.05 && Math.abs(n.vx) + Math.abs(n.vy) < 0.05) { n.x = n.tx; n.y = n.ty; n.vx = n.vy = 0; n.moving = false; }
      }
      // 显卡跟不上（每秒不到 28 帧）时自动降一档画质；省电模式的 30 帧不算
      if (busy && gap < 0.25) { slow += gap > 0.036 ? 1 : -0.5; slow = Math.max(0, slow); if (slow > 50) { slow = 0; if (galaxy.lower()) galaxy.resize(cw, ch); } }
      // 没有动作时只剩流动和闪烁，每秒 30 帧就够，省电
      if (busy || dirty || now - lastDraw > 30) { draw(clock); lastDraw = now; dirty = false; }
      if (!document.hidden && (busy || !RM.matches)) raf = requestAnimationFrame(frame);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

    // ------------------------------------------------------------ 把这一刻的星和字交给 银河.js
    const stars = new Float32Array(nodes.length * 11), shades = new Float32Array(400 * 4);
    let segs = new Float32Array(20000 * 11), ns = 0, ng = 0, nd = 0, texts = [], wrote = false;
    function seg(x0, y0, x1, y1, hw, glow, i0, i1, c) {
      const o = ng * 11;
      if (o + 11 > segs.length) { const a = new Float32Array(segs.length * 2); a.set(segs); segs = a; }
      segs[o] = x0; segs[o + 1] = y0; segs[o + 2] = x1; segs[o + 3] = y1; segs[o + 4] = hw; segs[o + 5] = glow; segs[o + 6] = i0; segs[o + 7] = i1; segs[o + 8] = c[0]; segs[o + 9] = c[1]; segs[o + 10] = c[2];
      ng++;
    }
    function shade(x, y, r, k) { if (nd < 400 && k > 0.01) shades.set([x, y, r, k], nd++ * 4); }
    function curve(x0, y0, x1, y1, bow, c, i0, i1, r0, r1) {
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (L < r0 + r1 + 4) return;
      const mx = (x0 + x1) / 2 - (y1 - y0) * bow, my = (y0 + y1) / 2 + (x1 - x0) * bow, ta = r0 / L, tb = 1 - r1 / L, N = bow ? 14 : 1;
      let px = 0, py = 0, pi = 0;
      for (let i = 0; i <= N; i++) {
        const t = lerp(ta, tb, i / N), u = 1 - t, x = u * u * x0 + 2 * u * t * mx + t * t * x1, y = u * u * y0 + 2 * u * t * my + t * t * y1, I = lerp(i0, i1, i / N);
        if (i) seg(px, py, x, y, 0.36, 0, pi, I, c);
        px = x; py = y; pi = I;
      }
    }
    // 写一个字：done 是写到几成。笔尖处更亮，写过的地方慢慢静下来
    function write(n, x, y, size, alpha, done, base, paint) {
      const g = n.drawable ? glyph(n) : null;
      if (!g) { texts.push([n.label, x, y, size * 0.7, alpha * done * 0.85, base, false]); return false; }
      const hw = Math.max(size * lerp(TUNE.line[0], TUNE.line[1], smooth(24, 110, size)) / 2, 0.42), glow = Math.min(3.2, size * 0.06);
      for (let i = 0; i < g.length; i += 8) {
        let x1 = g[i + 2], y1 = g[i + 3], i0 = alpha, i1 = alpha;
        if (done < 1) {
          const p = clamp((done - g[i + 6]) / 0.45, 0, 1), a = g[i + 4], b = g[i + 5];
          if (p <= a) continue;
          if (p < b) { const t = (p - a) / (b - a); x1 = lerp(g[i], x1, t); y1 = lerp(g[i + 1], y1, t); }
          const tip = 3.4 * smooth(1, 0.75, p);
          i0 *= 1 + tip * Math.exp(-(p - a) * 9); i1 *= 1 + tip * Math.exp(-(p - Math.min(p, b)) * 9);
        }
        seg(x + g[i] * size, y + g[i + 1] * size, x + x1 * size, y + y1 * size, hw, glow, i0, i1, (paint && paint[g[i + 7]]) || base);
      }
      return true;
    }

    function draw(t) {
      if (!cw) return;
      const k = cam.k, r = k / k0, still = RM.matches, W = cw, H = ch, D = TUNE.depth;
      onZoom(r);
      ns = ng = nd = 0; texts = [];
      // 画面小、星挤在一起时收一点光，免得过曝；画面大时星也大一点
      const zf = clamp(Math.pow(k / 0.52, 0.34), 0.72, 2.1), expo = clamp(Math.pow(k / 0.52, 1.15), 0.3, 1.25), dim = lerp(1, TUNE.dim, F), zk = clamp(k / kf, 0.45, 1.7), near = smooth(1.1, 1.5, r), start = still || !intro ? 99 : age;

      // 选中时的连线：中心 — 部件 — 共用这个部件的字
      if (F > 0.02) for (const l of links) {
        const a = l.a, b = l.b, i = l.b.ink * F;
        if (i < 0.02) continue;
        if (l.main) curve(sx(a.x), sy(a.y), sx(b.x), sy(b.y), 0, l.color, 0.55 * i, 0.55 * i, a.size * zk * 0.60, b.size * zk * 0.72);
        else curve(sx(a.x), sy(a.y), sx(b.x), sy(b.y), 0.09, l.color, 0.20 * i, 0.03 * i, a.size * zk * (a === focused ? 0.62 : 0.72), b.size * zk * 0.72);
      }

      for (const n of nodes) {
        const amp = still ? 0 : TUNE.drift * (1 - 0.6 * n.on), z = still ? 0 : D * n.z * (1 - n.on);
        const x = sx(n.x) + Math.sin(t * n.sp + n.p1) * amp + par[0] * z, y = sy(n.y) + Math.cos(t * n.sp * 0.83 + n.p2) * amp + par[1] * z;
        if (x < -90 || x > W + 90 || y < -90 || y > H + 90) { n.px = -1e5; continue; }
        n.px = x; n.py = y;

        // 闪烁：两个不同步的快慢叠在一起，偶尔忽然一亮
        const tw = still ? 1 : 1 + TUNE.twinkle * (0.6 * Math.sin(t * (0.8 + 1.8 * n.sp) + n.p2 * 5) + 0.4 * Math.sin(t * (2.6 + 4 * n.sp) + n.p1 * 7));
        const fl = still ? 0 : TUNE.flash * Math.pow(Math.max(0, Math.sin(t * (0.10 + 0.42 * n.sp) + n.p1 * 5)), 160);
        let I = n.lum * (n.big ? Math.sqrt(expo) : expo) * tw * (1 + 2.6 * fl), spike = n.big ? 0.32 * tw : fl > 0.05 && n.mag > 0.3 ? 0.3 * fl : 0, L = n.big ? 44 : 8 + 14 * fl, core = n.core, halo = n.halo, glyphOn = 0;
        if (start < 7) {                                     // 开场：从河心往两头，一颗颗点亮
          const d = Math.abs(n.u - 0.5) * 3.4 + n.z * 1.1, a = start - 0.5 - d;
          I *= smooth(0, 0.5, a) * (1 + 5 * Math.exp(-Math.max(0, a) * 2.6)); if (a > 0 && n.mag > 0.5) { spike = Math.max(spike, 0.4 * Math.exp(-a * 2.2)); L = Math.max(L, 20); }
        }
        if (n.g) {                                           // 被点到名：亮起 → 写成字 → 停一会儿 → 变回星
          const a = t - n.g.t0, out = 1.5 + TUNE.hold, e = a < 0.09 ? a / 0.09 : Math.exp(-(a - 0.09) / 0.75);
          const done = clamp((a - 0.16) / 1.35, 0, 1), al = 1 - smooth(out, out + 1.5, a);
          if (a > out + 1.6 || (focused && F > 0.6)) n.g = null;
          else {
            glyphOn = smooth(0, 0.35, done) * al * (1 - F);
            I = I * (1 - 0.85 * glyphOn) + 7 * e * n.g.v; spike = Math.max(spike, 0.5 * e); L = 18 + 46 * e * n.g.v; halo = Math.max(halo, 30 * e);
            const s = 50 * scale();
            shade(x, y, s * 1.25, 0.80 * glyphOn);
            write(n, x, y, s, 1.05 * al * (1 - F), done, INK, null);
            if (done > 0.6) texts.push([n.label, x, y + s * 0.5 + 13, 12.5, 0.9 * smooth(0.6, 1, done) * al * (1 - F), null, true]);
          }
        }

        const speed = Math.hypot(n.vx, n.vy) * k;
        if (n.held && speed > 80) {                          // 被拉过来的星拖一道光
          const l = Math.min(0.10, 74 / speed), a = clamp((speed - 80) / 420, 0, 0.9), c = n.color || INK;
          seg(x, y, x - n.vx * k * l, y - n.vy * k * l, 0.6, 0, a, 0, c);
        }

        const fade = Math.max(n.on, dim), room = Math.min(n.nn, 24) * k;
        const label = (n.big ? 1 : smooth(28, 38, room) * near) * (1 - n.on) * (n.g ? 0 : 1);     // 看得清的时候才化成字；全图里只有星
        if (n === hoverNode && n.on < 0.5) { I = Math.max(I * 1.8, 2.2); halo = Math.max(halo, 15); spike = Math.max(spike, 0.32); L = Math.max(L, 20); }
        const a = I * fade * (1 - 0.97 * n.ink) * (1 - (n.big ? 0 : 0.93) * label);
        if (a > 0.004) {
          const o = ns++ * 11;
          stars[o] = x; stars[o + 1] = y; stars[o + 2] = core * zf; stars[o + 3] = halo * zf; stars[o + 4] = n.col[0]; stars[o + 5] = n.col[1]; stars[o + 6] = n.col[2]; stars[o + 7] = a; stars[o + 8] = n.haze; stars[o + 9] = L * zf; stars[o + 10] = spike;
        }

        // 字：放大到写得下时，星就化成小篆；部首一直带着名字
        const gold = n.type === 'comp';
        if (n.on > 0.02 && n.ink > 0) {
          const s = n.size * zk, me = n === focused, al = me ? 1.15 : gold ? 1.0 : 0.78;
          shade(x, y, s * (me ? 1.1 : 0.95), 0.6 * n.ink);
          if (write(n, x, y, s, al, n.ink, gold && !n.color ? GOLD : INK, n.paint) && !me && s > 19) texts.push([n.label, x, y + s * 0.5 + 11, clamp(s * 0.31, 11.5, 15), 0.88 * smooth(0.7, 1, n.ink), null, true]);
        } else if (label > 0.02 && start > 2.4) {
          const show = label * (1 - F) * smooth(2.4, 4.4, start);
          if (n.big) {
            const s = 25 * clamp(zf, 1, 1.7), ox = x + s * 0.5 + 12, oy = y + s * 0.5 + 9;
            shade(ox, oy, s * 1.1, 0.6 * show);
            write(n, ox, oy, s, 1.5 * show, 1, GOLD, null);
            texts.push([n.label, ox + s * 0.5 + 9, oy + s * 0.5 - 6, 12.5, 0.95 * show, null, true]);
          } else {
            const s = clamp(room * 0.78, 20, 116), hot = n === hoverNode;
            if (s > 26) shade(x, y, s * 0.9, 0.35 * show);
            const drawn = write(n, x, y, s, (hot ? 1.8 : gold ? 0.75 : 0.72) * show, 1, gold ? GOLD : INK, null);
            if (drawn && s > 34) texts.push([n.label, x, y + s * 0.5 + 12, clamp(s * 0.2, 11, 16), 0.55 * show * smooth(34, 44, s), null, true]);
          }
        }
      }

      galaxy.frame({ w: W, h: H, cam, vc, k0, par: still ? [0, 0] : par, t, F, hole, intro: start, neb: lerp(1, 0.42, F) * lerp(1, 0.42, smooth(1.3, 4.6, r)) * smooth(0.2, 4, start), dust: lerp(1, 0.38, F) * lerp(1, 0.75, smooth(2, 7, r)) * Math.min(1, Math.pow(expo, 1.3)),
        stars, nStars: ns, segs, nSegs: ng, shades, nShades: nd });

      // 宋体小字：没有小篆写法的字，和小篆下面的释文
      if (texts.length || wrote) {
        pen.setTransform(dpr, 0, 0, dpr, 0, 0); pen.clearRect(0, 0, W, H);
        pen.textAlign = 'center'; pen.textBaseline = 'middle';
        for (const [s, x, y, size, a, c, note] of texts) {
          pen.globalAlpha = clamp(a, 0, 1); pen.font = `400 ${size.toFixed(1)}px ${SERIF}`;
          pen.fillStyle = note ? '#e6dccb' : c === GOLD ? '#ffd9a0' : '#fff3e2';
          pen.fillText(s, x, y);
        }
        pen.globalAlpha = 1; wrote = texts.length > 0;
      }
    }

    // ------------------------------------------------------------ 点选与手势
    function pick(px, py, touch) {
      let best = null, bd = 1;
      for (const n of nodes) {
        if (n.px < -1e4) continue;
        const s = n.on > 0.5 ? n.size * 0.62 : n.g ? 28 : clamp(Math.min(n.nn, 24) * cam.k * 0.5, n.big ? 20 : touch ? 20 : 12, 60);
        const d = Math.hypot(n.px - px, n.py - py) / Math.max(s, touch ? 22 : 12) * (n.on > 0.5 || n.g ? 0.6 : (F > 0.5 ? 1.6 : 1) * (n.big ? 0.7 : 1.3 - 0.6 * n.mag));   // 挨得近时，亮的星更容易点中
        if (d < bd) { bd = d; best = n; }
      }
      return best;
    }
    const ptrs = new Map();
    let drag = null, tap = { t: -1e9, x: 0, y: 0 };
    function zoomAt(px, py, f, now) {
      flight = glide = null;
      const k = clamp((zooming ? zooming.k : cam.k) * f, k0 * 0.6, k0 * 40);
      zooming = { px, py, wx: (px - vc.x) / cam.k + cam.x, wy: (py - vc.y) / cam.k + cam.y, k };
      if (now) { cam.k = k; cam.x = zooming.wx - (px - vc.x) / k; cam.y = zooming.wy - (py - vc.y) / k; zooming = null; }
      wake();
    }
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      glide = null;
      drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: drag ? drag.moved : false, pinch: null, vx: 0, vy: 0, lx: e.clientX, ly: e.clientY, lt: performance.now() };
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; drag.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, k: cam.k }; drag.moved = true; }
    });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerType !== 'touch') { aim[0] = -(e.clientX / cw - 0.5) * 2; aim[1] = -(e.clientY / ch - 0.5) * 2; }
      if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (drag && ptrs.size) {
        if (ptrs.size === 2 && drag.pinch) {
          const [a, b] = [...ptrs.values()];
          zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, drag.pinch.k * Math.hypot(a[0] - b[0], a[1] - b[1]) / drag.pinch.d / cam.k, true);
          return;
        }
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y, now = performance.now(), gap = Math.max(1, now - drag.lt) / 1000;
        drag.vx = lerp(drag.vx, (e.clientX - drag.lx) / gap, 0.4); drag.vy = lerp(drag.vy, (e.clientY - drag.ly) / gap, 0.4); drag.lx = e.clientX; drag.ly = e.clientY; drag.lt = now;
        if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 5) { drag.moved = true; flight = zooming = null; drag.cx = cam.x; drag.cy = cam.y; canvas.classList.add('dragging'); }
        if (drag.moved && !drag.pinch) { cam.x = drag.cx - dx / cam.k; cam.y = drag.cy - dy / cam.k; wake(); }
        hoverNode = null; onHover(null);
        return;
      }
      const n = pick(e.clientX, e.clientY, false);
      if (n !== hoverNode) { hoverNode = n; canvas.classList.toggle('hot', !!n); wake(); }
      onHover(n, e.clientX, e.clientY);
    });
    const up = e => {
      const was = ptrs.delete(e.pointerId);
      canvas.classList.remove('dragging');
      if (ptrs.size === 1) { const [p] = [...ptrs.values()]; drag = { x: p[0], y: p[1], cx: cam.x, cy: cam.y, moved: true, pinch: null, vx: 0, vy: 0, lx: p[0], ly: p[1], lt: performance.now() }; return; }
      const twice = performance.now() - tap.t < 320 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12;   // 双击只算一次
      if (was && drag && !drag.moved && e.type === 'pointerup' && !twice) { tap = { t: performance.now(), x: e.clientX, y: e.clientY }; const n = pick(e.clientX, e.clientY, e.pointerType === 'touch'); if (n) onPick(n); else onEmpty(); }
      else if (was && drag && drag.moved && !drag.pinch && !RM.matches && performance.now() - drag.lt < 60 && Math.hypot(drag.vx, drag.vy) > 90) { const s = Math.min(1, 1800 / Math.hypot(drag.vx, drag.vy)); glide = { x: drag.vx * s, y: drag.vy * s }; wake(); }
      if (!ptrs.size) drag = null;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => { if (!ptrs.size) { hoverNode = null; aim[0] = aim[1] = 0; onHover(null); } });
    canvas.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * (e.ctrlKey ? 0.01 : 0.0018))); }, { passive: false });

    window.addEventListener('resize', resize);
    resize();
    const home = fitCam();
    Object.assign(cam, home);
    if (intro && !RM.matches) { cam.k = home.k * 1.28; fly(home, 6000, true); } else age = 99;
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => wake());

    return {
      focus, release, capacity, wake, glint,
      fit: () => fly(fitCam()),
      zoom: f => zoomAt(vc.x, vc.y, f),
      state: () => ({ cam: { ...cam }, r: cam.k / k0, F, focused: focused && focused.label, moving: nodes.filter(n => n.moving).length, off: cam.k * nodes.reduce((m, n) => Math.max(m, Math.hypot(n.x - n.tx, n.y - n.ty)), 0), segs: ng, stars: ns, glints: nodes.filter(n => n.g).map(n => n.label), quality: galaxy.quality }),
    };
  }

  window.Sky = Sky;
})();
