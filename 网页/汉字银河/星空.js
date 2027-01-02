/* 汉字银河 · 星空：管镜头、手势和每一颗星，决定每一刻哪颗星多亮、哪些字被写出来。
   真正画到屏幕由 银河.js 负责。星空前面可以摆一个场景（拆字.js 或 合字.js），场景用这里给的画笔 PEN 写字。

   远看只有几十个大部首，写得粗；越往近处，字越多、越细。谁先写成字，看它离「更要紧的星」有多远（排布.py 算好的 d）：
   放大到 k 倍，d×k 够得上 TUNE.gap 那么多像素，它就从光点变成字。所以不管放多大，一屏里的字总是疏密合适。

   Sky({ canvas, ink, nodes, river, zones, glyph, scenes, onPick, onHover, onEmpty, onZoom, onFrame, intro })
     canvas   画星空；ink 是盖在上面的透明画布，只写宋体小字
     nodes    每颗星 { i, label, x, y, d, mag: 0–1 亮度, gold: 是不是基本构件, big: 是不是大部首 }
     zones    河的九段 [名字, x, y]，全图时淡淡写在河边
     glyph(n, fine) 这颗星的小篆（几何.js 的 glyph 的结果）；fine 为真时要转弯更圆的，写大字用
     scenes   场景数组，每个有 frame(PEN, box, dt) → 还在动吗、showing、active、hit(x, y)、hover(n)
     onFrame(dt) 每一帧画完以后，页面上的文字跟着场景摆位置
   返回 { fit, zoom, level, near, keep, back, inset, glint, wake, state, lit, where, box, pen, mark, glow, quiet }
     level(t)       镜头远近 0（全图）– 1（最近）；不给 t 就是问现在多远
     mark(list, w)  把这几颗星点亮，别的暗下去：w 为 '用' 是用到它的字，只提亮；为 '构' 是它的构件，连字一起写出来
     glow(f)        f(n) 为真的星亮起来（「构件」里用），给 null 就恢复
     quiet(on)      界面淡去时，河边的类名也淡去
     keep()、back() 记住镜头现在的位置；飞回去。inset([右, 下]) 右边、下边让给面板多少像素

   PEN：write(g, x, y, sx, sy, 亮度, 写到几成, 第几个部件 → 颜色, 只写哪些段, 笔画粗细)，part(g, 部件, 它占的那一块, …) 只写一个部件的笔画，
        line 细线，shade 压暗一块底，text 宋体小字，spark 一颗亮星

   手感和外观常用的几个数都在 TUNE 里；云、星尘、曝光在 银河.js 的 LOOK 里。 */
(function () {
  'use strict';

  const TUNE = {
    drift: 1.1,           // 平时每颗星漂动的幅度（像素）
    depth: 10,            // 鼠标移动时，近处和远处的星错开多少（像素）
    twinkle: 0.40,        // 闪烁的幅度
    flash: 1,             // 偶尔忽然一亮的强弱，0 关掉
    dim: 0.20,            // 看一个字时，星空暗到几成（中间更暗）
    hold: 3.2,            // 星光写出一个字以后停几秒
    line: [1 / 31, 1 / 50],   // 笔画的粗细，字长边的几分之一：小字用前者，大字用后者（《说文》原图约 1/20）
    gap: [60, 45],            // 两个字至少隔多少像素：全图时、放大以后
    bold: 1 / 17,             // 全图里那几十个字的笔画粗细
    near: 40,                 // 最多放大到全图的几倍
  };
  const SERIF = getComputedStyle(document.documentElement).getPropertyValue('--serif') || 'serif';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const hash = n => { let h = Math.imul(Math.floor(n * 1000) ^ 0x9e3779b9, 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const light = hex => [1, 3, 5].map(i => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));   // 颜色 → 光的强度
  const INK = light('#fff1de'), GOLD = light('#ffdca8');

  function Sky({ canvas, ink, nodes, river, zones = [], glyph, scenes = [], onPick, onHover, onEmpty, onZoom, onFrame, intro }) {
    const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
    const pen = ink.getContext('2d');
    let cw = 0, ch = 0, dpr = 1;
    const view = () => ({ cx: window.innerWidth / 2, cy: window.innerHeight / 2, w: window.innerWidth, h: window.innerHeight });

    // ------------------------------------------------------------ 星的初始状态
    let [len, tilt, bend] = river;
    if (window.innerHeight > window.innerWidth * 1.15) {    // 竖屏：把银河转得更陡，填满窄长的画面
      const c = Math.cos(-0.72), s = Math.sin(-0.72);
      for (const n of nodes) [n.x, n.y] = [n.x * c - n.y * s, n.x * s + n.y * c];
      zones = zones.map(([name, x, y]) => [name, x * c - y * s, x * s + y * c]);
      tilt -= 0.72;
    }
    nodes.forEach((n, i) => {
      const m = n.mag, r = hash(i + 0.5), q = hash(i + 7919);
      n.hx = n.x; n.hy = n.y; n.px = n.py = -1e5; n.g = null; n.lit = 0; n.mk = n.gw = n.s = 0; n.want = false;
      n.p1 = hash(i) * 6.283; n.p2 = q * 6.283; n.sp = 0.25 + hash(i + 104729) * 0.55;
      n.z = n.big ? 0.4 : hash(i + 271);
      n.u = (n.hx * Math.cos(tilt) + n.hy * Math.sin(tilt)) / len + 0.5;                          // 在河的上游还是下游，0–1
      if (n.big) { n.col = n.gold ? [1, 0.70, 0.36] : [0.92, 0.95, 1]; n.lum = 5; n.core = 1.2; n.halo = 26; n.haze = 0.2; }
      else if (n.gold) { n.col = [1, 0.64, 0.28]; n.lum = 0.3 + 2.6 * m * m; n.core = 0.5 + 0.34 * m; n.halo = 3 + 11 * m * m; n.haze = 0.12; }
      else { n.col = q < 0.18 ? [1, 0.86, 0.70] : q < 0.5 ? [0.95, 0.95, 1] : [0.60, 0.76, 1]; n.lum = 0.34 + 2.7 * Math.pow(m, 2.4) * (0.6 + 0.8 * r); n.core = 0.52 + 0.34 * m; n.halo = 3 + 13 * m * m; n.haze = 0.1 + 0.05 * m; }
    });
    const xs = nodes.map(n => n.hx).sort((a, b) => a - b), ys = nodes.map(n => n.hy).sort((a, b) => a - b);
    const pct = (arr, q) => arr[Math.floor((arr.length - 1) * q)];
    const ext = { x0: pct(xs, 0.006), x1: pct(xs, 0.994), y0: pct(ys, 0.008), y1: pct(ys, 0.992) };
    {                                                       // 每颗星离最近的邻居多远：越密的地方，要放得越大才写得下字
      const cell = 40, grid = new Map(), key = (a, b) => a * 100003 + b;
      for (const n of nodes) { const k = key(Math.floor(n.hx / cell), Math.floor(n.hy / cell)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); }
      for (const n of nodes) {
        const gx = Math.floor(n.hx / cell), gy = Math.floor(n.hy / cell);
        n.nn = cell;
        for (let a = gx - 1; a <= gx + 1; a++) for (let b = gy - 1; b <= gy + 1; b++) for (const o of grid.get(key(a, b)) || []) if (o !== n) n.nn = Math.min(n.nn, Math.hypot(o.hx - n.hx, o.hy - n.hy));
      }
    }

    const allNodes = nodes, original = nodes.map(n => [n.x,n.y,n.d]), bounds = {...ext}, allZones = zones;
    let classic = false;
    const galaxy = window.Galaxy(canvas, { seeds: nodes.map(n => ({ x: n.hx, y: n.hy, w: 0.62 })), river: [len, tilt, bend] });
    canvas = galaxy.canvas || canvas;
    let shown = [], marked = null, MK = 0, glowing = false, GW = 0, hush = 0, hushTo = 0;      // 眼前写成了字的星；悬停时点亮的一群

    // ------------------------------------------------------------ 镜头
    const cam = { x: 0, y: 0, k: 1 }, vc = { x: 0, y: 0 }, par = [0, 0], aim = [0, 0];
    let k0 = 1, F = 0, hole = { x: 0, y: 0, r: 0 }, hoverNode = null, quest = false;
    let flight = null, zooming = null, glide = null;
    const sx = x => (x - cam.x) * cam.k + vc.x, sy = y => (y - cam.y) * cam.k + vc.y;
    function fitCam() {
      if(classic)return {x:0,y:0,k:1}; const v = view(), foot = v.h > v.w ? 84 : 40;         // 下面给说明文字留一点地方
      return { x: (ext.x0 + ext.x1) / 2, y: (ext.y0 + ext.y1) / 2, k: Math.min(v.w / (ext.x1 - ext.x0), (v.h - foot * 2) / (ext.y1 - ext.y0)) * (v.h > v.w ? 0.86 : 0.925) };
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
      if(classic) arrange24(); const was = k0; k0 = fitCam().k;
      if (first) { vc.x = v.cx; vc.y = v.cy; } else if (Math.abs(cam.k / was - 1) < 0.02) { flight = null; Object.assign(cam, fitCam()); }   // 看着全图时，窗口变了也保持全图
      wake();
    }

    /* 一颗星亮起来，把自己写成一个小篆字，再变回星。u 是沿河的位置（0 上游 – 1 下游），返回选中的星。 */
    let recent = [];
    function glint(u, strength = 1) {
      if (classic || RM.matches || front() || document.hidden || !cw || cam.k > k0 * 2.4 || age < 5) return null;
      const v = view(), m = Math.min(80, v.w * 0.12), busy = nodes.filter(n => n.g);
      if (busy.length > 5) return null;
      let best = null, bs = Infinity;
      for (const n of nodes) {
        if (n.s || n.g || n.mag < 0.5 || n.px < m || n.px > v.w - m || n.py < 90 || n.py > v.h - 130) continue;
        if (busy.some(o => Math.hypot(o.px - n.px, o.py - n.py) < 120) || shown.some(o => Math.hypot(o.px - n.px, o.py - n.py) < 62)) continue;   // 不挤在一起，也不压住已经写着的字
        const s = Math.abs(n.u - u) + Math.random() * 0.16 - n.mag * 0.06 + (recent.includes(n) ? 1 : 0);
        if (s < bs) { bs = s; best = n; }
      }
      if (!best) return null;
      best.g = { t0: clock, v: strength };
      recent = [best, ...recent].slice(0, 60); wake();
      return best;
    }

    let kept = null, lend = [0, 0], room2 = [0, 0];      // lend：右边、下边让给面板多少，慢慢让过去
    const front = () => scenes.find(s => s.active) || null, box = () => ({ x: 0, y: 0, w: cw - Math.round(room2[0]), h: ch - Math.round(room2[1]) });

    // ------------------------------------------------------------ 每一帧
    let last = 0, lastDraw = 0, raf = 0, dirty = true, clock = 0, age = 0, slow = 0;
    function wake() { dirty = true; if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    function frame(now) {
      raf = 0;
      const gap = (now - last) / 1000, dt = clamp(gap, 0.001, 0.12), sub = Math.ceil(dt / 0.02), h = dt / sub; last = now;   // 掉帧时分几小步算，快慢不变
      clock += dt; age += dt;
      let busy = false;
      const v = view(), ease = RM.matches ? 1 : 1 - Math.exp(-dt * 7);
      hole = { x: (cw / 2 - vc.x) / cam.k + cam.x, y: (ch / 2 - vc.y) / cam.k + cam.y, r: Math.min(cw, ch) * 0.42 / cam.k };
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
      if (!flight) { cam.x = clamp(cam.x, ext.x0 - 60, ext.x1 + 60); cam.y = clamp(cam.y, ext.y0 - 60, ext.y1 + 60); }   // 不会拖丢
      if (!RM.matches) for (let i = 0; i < 2; i++) {         // 鼠标带动的远近错位；没有鼠标时也极慢地晃
        const d = (aim[i] + 0.22 * Math.sin(clock * (i ? 0.071 : 0.053) + i) - par[i]) * (1 - Math.exp(-dt * 2.4));
        par[i] += d; if (Math.abs(d) > 0.0012) busy = true;
      }
      for (let i = 0; i < 2; i++) if (room2[i] !== lend[i]) { room2[i] += (lend[i] - room2[i]) * (RM.matches ? 1 : 1 - Math.exp(-dt * 9)); if (Math.abs(lend[i] - room2[i]) < 1) room2[i] = lend[i]; busy = true; }
      const FT = scenes.some(s => s.active) ? 1 : 0;
      if (Math.abs(FT - F) > 0.002) { F += (FT - F) * (RM.matches ? 1 : 1 - Math.exp(-dt * 3.2)); busy = true; } else F = FT;
      // 显卡跟不上（每秒不到 28 帧）时自动降一档画质；省电模式的 30 帧不算
      if (busy && gap < 0.25) { slow += gap > 0.036 ? 1 : -0.5; slow = Math.max(0, slow); if (slow > 50) { slow = 0; if (galaxy.lower()) galaxy.resize(cw, ch); } }
      // 没有动作时只剩流动和闪烁，每秒 30 帧就够，省电
      if (busy || dirty || now - lastDraw > 30) { busy = draw(clock, Math.min(0.12, (now - lastDraw) / 1000)) || busy; lastDraw = now; dirty = false; }
      if (!document.hidden && (busy || !RM.matches)) raf = requestAnimationFrame(frame);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

    // ------------------------------------------------------------ 把这一刻的星和字交给 银河.js
    const stars = new Float32Array((nodes.length + 200) * 11), room = nodes.length + 200, shades = new Float32Array(400 * 4);
    let segs = new Float32Array(20000 * 11), ns = 0, ng = 0, nd = 0, texts = [], wrote = false;
    function seg(x0, y0, x1, y1, hw, glow, i0, i1, c) {
      const o = ng * 11;
      if (o + 11 > segs.length) { const a = new Float32Array(segs.length * 2); a.set(segs); segs = a; }
      segs[o] = x0; segs[o + 1] = y0; segs[o + 2] = x1; segs[o + 3] = y1; segs[o + 4] = hw; segs[o + 5] = glow; segs[o + 6] = i0; segs[o + 7] = i1; segs[o + 8] = c[0]; segs[o + 9] = c[1]; segs[o + 10] = c[2];
      ng++;
    }
    function shade(x, y, r, k) { if (nd < 400 && k > 0.01) shades.set([x, y, r, k], nd++ * 4); }
    // 写一个字：done 是写到几成。笔尖处更亮，写过的地方慢慢静下来
    function write(g, x, y, sx, sy, alpha, done, paint, mask, thick) {
      const s = g.segs, size = Math.max(sx * g.w, sy * g.h), hw = Math.max(size * (thick || lerp(TUNE.line[0], TUNE.line[1], smooth(24, 110, size))) / 2, 0.42), glow = Math.min(3.2, size * 0.06);
      for (let i = 0; i < s.length; i += 8) {
        let x1 = s[i + 2], y1 = s[i + 3], i0 = alpha, i1 = alpha;
        if (mask && !mask[i / 8]) i0 = i1 = alpha * 0.18;
        if (done < 1) {
          const p = clamp((done - s[i + 6]) / 0.45, 0, 1), a = s[i + 4], b = s[i + 5];
          if (p <= a) continue;
          if (p < b) { const t = (p - a) / (b - a); x1 = lerp(s[i], x1, t); y1 = lerp(s[i + 1], y1, t); }
          const tip = 3.4 * smooth(1, 0.75, p);
          i0 *= 1 + tip * Math.exp(-(p - a) * 9); i1 *= 1 + tip * Math.exp(-(p - Math.min(p, b)) * 9);
        }
        seg(x + s[i] * sx, y + s[i + 1] * sy, x + x1 * sx, y + y1 * sy, hw, glow, i0, i1, typeof paint === 'function' ? paint(s[i + 7]) : paint);
      }
    }
    // 只写字里属于第 k 个部件的几笔。r 是那几笔占的一块（几何.js 的 region），x、y 是这一块的中心
    function part(g, k, r, x, y, sx, sy, alpha, color) {
      const s = g.segs, size = Math.max(sx * r.w, sy * r.h), hw = Math.max(size * lerp(TUNE.line[0], TUNE.line[1], smooth(24, 110, size)) / 2, 0.42), glow = Math.min(3.2, size * 0.06);
      if (alpha > 0.004) for (let i = 0; i < s.length; i += 8) if (s[i + 7] === k) seg(x + (s[i] - r.x) * sx, y + (s[i + 1] - r.y) * sy, x + (s[i + 2] - r.x) * sx, y + (s[i + 3] - r.y) * sy, hw, glow, alpha, alpha, color);
    }
    const PEN = {
      write, part, shade: (x, y, r, k) => shade(x, y, r, k),
      line(x0, y0, x1, y1, c, i0, i1, turn) {                // 上下两头竖直、中间斜过去的细线；给了 turn 就在那个高度以前拐完弯
        if (turn && turn > y0 + 8 && turn < y1 - 8) { const im = lerp(i0, i1, 0.6); seg(x1, turn, x1, y1, 0.36, 0, im, i1, c); y1 = turn; i1 = im; }
        let px = x0, py = y0; const m = (y1 - y0) * 0.55; if (y1 - y0 < 3) return;
        for (let i = 1; i <= 16; i++) { const t = i / 16, u = 1 - t, x = u * u * u * x0 + 3 * u * u * t * x0 + 3 * u * t * t * x1 + t * t * t * x1, y = u * u * u * y0 + 3 * u * u * t * (y0 + m) + 3 * u * t * t * (y1 - m) + t * t * t * y1; seg(px, py, x, y, 0.36, 0, lerp(i0, i1, (i - 1) / 16), lerp(i0, i1, t), c); px = x; py = y; }
      },
      text: (s, x, y, size, a, c, side) => texts.push([s, x, y, size, a, c || null, side || 'center']),
      spark(x, y, power, size, c) { if (ns >= room) return; const o = ns++ * 11; stars.set([x, y, 1.1, size, ...(c || GOLD), power, 0.15, size * 1.6, 0.5], o); },
    };

    function draw(t, dt) {
      if (!cw) return false;
      const k = cam.k, r = k / k0, still = RM.matches, W = cw, H = ch, D = TUNE.depth;
      onZoom(r);
      ns = ng = nd = 0; texts = [];
      // 画面小、星挤在一起时收一点光，免得过曝；画面大时星也大一点
      const zf = clamp(Math.pow(k / 0.52, 0.34), 0.72, 2.1), expo = clamp(Math.pow(k / 0.52, 1.15), 0.3, 1.25), dim = lerp(1, TUNE.dim, F), start = still || !intro ? 99 : age;
      const far = 1 - smooth(0, 1, Math.log(Math.max(1, r)) / Math.log(10)), gap = lerp(TUNE.gap[1], TUNE.gap[0], far) * (W < 700 ? 0.84 : 1), thick = far > 0.02 ? lerp(TUNE.line[0], TUNE.bold, far) : 0, step = v => 1 - Math.exp(-dt * v);

      let busy = false;
      const area = box(), mk = marked ? 1 : 0, gw = glowing ? 1 : 0; MK += (mk - MK) * step(9); GW += (gw - GW) * step(4); hush += (hushTo - hush) * step(2); if (Math.abs(mk - MK) + Math.abs(gw - GW) + Math.abs(hush - hushTo) > 0.01) busy = true;
      shown = [];
      for (const n of nodes) {
        const amp = still ? 0 : TUNE.drift, z = still ? 0 : D * n.z;
        const x = sx(n.x) + Math.sin(t * n.sp + n.p1) * amp + par[0] * z, y = sy(n.y) + Math.cos(t * n.sp * 0.83 + n.p2) * amp + par[1] * z;
        n.s = 0; if (x < -90 || x > W + 90 || y < -90 || y > H + 90) { n.px = -1e5; continue; }
        n.px = x; n.py = y;
        if (MK > 0.01) { n.mk += ((marked && marked.has(n) ? 1 : 0) - n.mk) * step(9); } else n.mk = 0;
        if (GW > 0.01) { n.gw += ((n.want ? 1 : 0) - n.gw) * step(3.5); } else n.gw = 0;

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
          if (a > out + 1.6 || F > 0.6) n.g = null;
          else {
            glyphOn = smooth(0, 0.35, done) * al * (1 - F);
            I = I * (1 - 0.85 * glyphOn) + 7 * e * n.g.v; spike = Math.max(spike, 0.5 * e); L = 18 + 46 * e * n.g.v; halo = Math.max(halo, 30 * e);
            const s = 50 * clamp(Math.min(W, H) / 800, 0.76, 1.12);
            shade(x, y, s * 1.25, 0.80 * glyphOn);
            write(glyph(n), x, y, s, s, 1.05 * al * (1 - F), done, n.gold ? GOLD : INK);
            if (done > 0.6) texts.push([n.label, x, y + s * 0.5 + 13, 12.5, 0.9 * smooth(0.6, 1, done) * al * (1 - F), null, true]);
          }
        }

        const dark = F > 0.01 ? 1 - F * 0.86 * (1 - smooth(0.7, 1.7, Math.hypot(x - W / 2, (y - H / 2) * 0.9) / (Math.min(W, H) * 0.5))) : 1, tie = quest ? (n.lit ? 1 : 0.42) : 1;   // 场景后面的星更暗；玩合字时，还没合出来的字先暗着
        let fade = dim * dark * tie; const wide = n.d * k, room = Math.min(n.nn, 24) * k;
        const label = classic ? 1 : Math.max(smooth(gap * 0.94, gap * 1.12, wide), marked && marked.why === '构' ? n.mk : 0) * (n.g ? 0 : 1);     // 周围空出的地方够写一个字，才化成字
        if (MK > 0.01) { fade *= lerp(1, n.mk > 0.5 ? 1 : 0.42, MK); I = I * (1 + 1.4 * n.mk) + (0.75 + 0.5 * tw) * n.mk; halo = Math.max(halo, 11 * n.mk); spike = Math.max(spike, 0.12 * n.mk); }
        if (GW > 0.01) { fade = lerp(fade * lerp(1, 0.5, GW), 0.42, n.gw * GW); I = I * (1 + 0.5 * n.gw) + 0.42 * tw * n.gw; halo = Math.max(halo, 7 * n.gw); }
        if (n === hoverNode && F < 0.5) { I = Math.max(I * 1.8, 2.2); halo = Math.max(halo, 15); spike = Math.max(spike, 0.32); L = Math.max(L, 20); }
        if (quest && n.lit) { const w = 0.5 + 0.5 * Math.sin(t * 1.7 + n.p1); I = Math.max(I, 1.5 + 0.8 * w + 9 * Math.exp(-(t - n.lit) * 1.1)); halo = Math.max(halo, 13); spike = Math.max(spike, 0.18 + 0.12 * w); L = Math.max(L, 17); }
        const a = I * fade * (1 - 0.93 * label * smooth(2.4, 4.4, start));
        if (a > 0.004) {
          const o = ns++ * 11;
          stars[o] = x; stars[o + 1] = y; stars[o + 2] = core * zf; stars[o + 3] = halo * zf; stars[o + 4] = n.col[0]; stars[o + 5] = n.col[1]; stars[o + 6] = n.col[2]; stars[o + 7] = a; stars[o + 8] = n.haze; stars[o + 9] = L * zf; stars[o + 10] = spike;
        }

        // 字：周围写得下时，星就化成小篆。远处的粗，近处的细
        if (label > 0.02 && start > 2.4 && F < 0.98) {
          const show = label * (1 - F) * smooth(2.4, 4.4, start), hot = n === hoverNode, tone = n.gold || quest && n.lit ? GOLD : INK;
          const s = classic ? clamp(wide*.46,16,86) : Math.min(116, clamp(wide * 0.62, gap * 0.6, Math.max(gap * 0.84, room * 0.8))) * (n.mk > 0.5 && marked && marked.why === '构' ? 1.12 : 1);
          n.s = s; shown.push(n);
          shade(x, y, s * lerp(0.95, 1.1, far), lerp(0.4, 0.62, far) * show);
          write(glyph(n, s > 80), x, y, s, s, (hot ? 1.8 : lerp(n.gold ? 0.82 : 0.74, n.gold ? 1.25 : 1.1, far)) * show * lerp(1, n.mk > 0.5 || hot ? 1.25 : 0.5, MK), 1, tone, null, thick);
          const say = classic ? 1 : Math.max(smooth(34, 44, s) * smooth(1.9, 2.8, r), hot ? 1 : 0, marked && marked.why === '构' ? n.mk : 0);
          if (say > 0.02) texts.push([n.label, x, y + s * 0.5 + (classic?9:12), clamp(s * 0.2, 11.5, 16), 0.58 * show * say, null, true]);
        }
      }
      const where = (1 - smooth(1.3, 2.1, r)) * (1 - F) * (1 - hush) * smooth(4.5, 7, start) * (1 - 0.6 * MK);      // 河的九段各是什么：全图时淡淡写在河边
      if (where > 0.02) for (const [name, x, y] of zones) texts.push([[...name].join('\u2009'), clamp(sx(x) + par[0] * 4, 26, W - 26), sy(y) + par[1] * 4 + 20, W < 700 ? 12 : 14, 0.72 * where, '#b9b09f', true]);
      for (const s of scenes) if (s.active || s.showing) busy = s.frame(PEN, area, dt || 0) || busy;

      galaxy.frame({ w: W, h: H, cam, vc, k0, par: still ? [0, 0] : par, t, F, hole, intro: start, neb: lerp(0.9, 0.26, F) * lerp(1, 0.55, smooth(1.3, 4.6, r)) * smooth(0.2, 4, start), dust: lerp(1, 0.16, F) * lerp(1, 0.75, smooth(2, 7, r)) * Math.min(1, Math.pow(expo, 1.3)),
        stars, nStars: ns, segs, nSegs: ng, shades, nShades: nd });

      // 宋体小字：没有小篆写法的字，和小篆下面的释文
      if (texts.length || wrote) {
        pen.setTransform(dpr, 0, 0, dpr, 0, 0); pen.clearRect(0, 0, W, H);
        pen.textAlign = 'center'; pen.textBaseline = 'middle';
        for (const [s, x, y, size, a, c, side] of texts) {
          pen.textAlign = side === 'left' ? 'left' : 'center';
          pen.globalAlpha = clamp(a, 0, 1); pen.font = `400 ${size.toFixed(1)}px ${SERIF}`;
          pen.fillStyle = c || '#e6dccb';
          pen.fillText(s, x, y);
        }
        pen.globalAlpha = 1; wrote = texts.length > 0;
      }
      if (onFrame) onFrame(dt || 0);
      return busy;
    }

    // ------------------------------------------------------------ 点选与手势
    function pick(px, py, touch) {
      let best = null, bd = 1;
      for (const n of nodes) {
        if (n.px < -1e4) continue;
        const s = n.g ? 28 : n.s ? n.s * 0.6 : clamp(Math.min(n.nn, 24) * cam.k * 0.5, touch ? 20 : 12, 60);
        const d = Math.hypot(n.px - px, n.py - py) / Math.max(s, touch ? 22 : 12) * (n.g ? 0.6 : n.s ? 0.6 : 1.3 - 0.6 * n.mag);   // 挨得近时，写成了字的、亮的星更容易点中
        if (d < bd) { bd = d; best = n; }
      }
      return best;
    }
    const ptrs = new Map(); let grip = null;                 // grip：手指正拖着场景里的东西
    let drag = null, tap = { t: -1e9, x: 0, y: 0 };
    function zoomAt(px, py, f, now) {
      flight = glide = null;
      const k = clamp((zooming ? zooming.k : cam.k) * f, k0 * 0.8, k0 * TUNE.near);
      zooming = { px, py, wx: (px - vc.x) / cam.k + cam.x, wy: (py - vc.y) / cam.k + cam.y, k };
      if (now) { cam.k = k; cam.x = zooming.wx - (px - vc.x) / k; cam.y = zooming.wy - (py - vc.y) / k; zooming = null; }
      wake();
    }
    canvas.addEventListener('pointerdown', e => {
      const f = front(); if (f && f.down && f.down(e.clientX, e.clientY)) { grip = f; canvas.setPointerCapture(e.pointerId); return; }
      canvas.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      glide = null;
      drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: drag ? drag.moved : false, pinch: null, vx: 0, vy: 0, lx: e.clientX, ly: e.clientY, lt: performance.now() };
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; drag.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, k: cam.k }; drag.moved = true; }
    });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerType !== 'touch') { aim[0] = -(e.clientX / cw - 0.5) * 2; aim[1] = -(e.clientY / ch - 0.5) * 2; }
      if (grip) { grip.move(e.clientX, e.clientY); wake(); return; }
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
      const f = front(), n = f ? f.hit(e.clientX, e.clientY) : pick(e.clientX, e.clientY, false);
      if (f) { if (f.hover(n)) { canvas.classList.toggle('hot', !!n); wake(); } onHover(n, e.clientX, e.clientY, f); return; }
      if (n !== hoverNode) { hoverNode = n; canvas.classList.toggle('hot', !!n); wake(); }
      onHover(n, e.clientX, e.clientY);
    });
    const up = e => {
      if (grip) { const g = grip, n = (grip = null, g.up(e.clientX, e.clientY)); if (n && n.i !== undefined && e.type === 'pointerup') onPick(n, g); wake(); return; }      // 场景里没拖动就松手：返回点中的那一个
      const was = ptrs.delete(e.pointerId);
      canvas.classList.remove('dragging');
      if (ptrs.size === 1) { const [p] = [...ptrs.values()]; drag = { x: p[0], y: p[1], cx: cam.x, cy: cam.y, moved: true, pinch: null, vx: 0, vy: 0, lx: p[0], ly: p[1], lt: performance.now() }; return; }
      const twice = performance.now() - tap.t < 320 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12;   // 双击只算一次
      if (was && drag && !drag.moved && e.type === 'pointerup' && !twice) { tap = { t: performance.now(), x: e.clientX, y: e.clientY }; const f = front(), n = f ? f.hit(e.clientX, e.clientY) : pick(e.clientX, e.clientY, e.pointerType === 'touch'); if (n) onPick(n, f); else onEmpty(f); }
      else if (was && drag && drag.moved && !drag.pinch && !RM.matches && performance.now() - drag.lt < 60 && Math.hypot(drag.vx, drag.vy) > 90) { const s = Math.min(1, 1800 / Math.hypot(drag.vx, drag.vy)); glide = { x: drag.vx * s, y: drag.vy * s }; wake(); }
      if (!ptrs.size) drag = null;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => { if (!ptrs.size) { hoverNode = null; aim[0] = aim[1] = 0; const f = front(); if (f) f.hover(null); onHover(null); wake(); } });
    canvas.addEventListener('wheel', e => { e.preventDefault(); const f = front(); if (f) { if (f.wheel) { f.wheel(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240)); wake(); } return; } zoomAt(e.clientX, e.clientY, Math.exp(-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * (e.ctrlKey ? 0.01 : 0.0018))); }, { passive: false });

    window.addEventListener('resize', resize);
    resize();
    function arrange24() {
      // 入门层每个字都有独立的位置，在全景就能读出字形。
      const cols=cw<540?4:cw<970?6:8, lines=24/cols;
      const dx=Math.min(142,(cw-40)/cols), dy=Math.min(150,(ch-196)/lines);
      for(const [j,n] of nodes.entries()){
        const row=Math.floor(j/cols), col=j%cols;
        n.hx=n.x=(col-(cols-1)/2)*dx;
        n.hy=n.y=(row-(lines-1)/2)*dy;
        n.d=Math.min(dx,dy); n.nn=n.d;
      }
      Object.assign(ext,{x0:-cw*.45,x1:cw*.45,y0:-ch*.35,y1:ch*.35});
    }
    function select(ids, initial=false) {
      for (const n of nodes) {
        const [x,y,d]=original[n.i]; n.x=n.hx=x; n.y=n.hy=y; n.d=d;
        n.nn=n.originalNN??n.nn; n.g=null; n.mk=n.gw=n.lit=n.s=0; n.px=-1e5;
      }
      nodes=ids.map(i=>allNodes[i]); classic=ids.length===24;
      for(const n of nodes) n.originalNN??=n.nn;
      zones=classic?[]:allZones;
      Object.assign(ext,bounds);
      if(classic) arrange24();
      else if(nodes.length<3000) for(const n of nodes) n.d=Math.min(n.d*(nodes.length===500?2.3:1.35),185);
      hoverNode=marked=grip=glide=zooming=kept=null; recent=[]; MK=GW=0; glowing=false;
      const target=fitCam(); k0=target.k;
      if(!initial || classic) {flight=null;age=99;Object.assign(cam,target);}
      wake();
    }
    const home = fitCam();
    Object.assign(cam, home);
    if (intro && !RM.matches) { cam.k = home.k * 1.28; fly(home, 6000, true); } else age = 99;
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => wake());

    // 飞近一颗星，但不放得太大，免得背景乱
    function near(n) { fly({ x: n.hx, y: n.hy, k: clamp(cam.k, k0 * 1.25, k0 * 4) }, 1500); }
    return {
      select, near, wake, glint, keep() { kept = { x: cam.x, y: cam.y, k: cam.k }; }, back() { fly(kept || fitCam()); }, inset(v) { lend = v; wake(); }, pen: PEN, box, fit: () => fly(fitCam()), zoom: f => zoomAt(vc.x, vc.y, f),
      level(t) {
        const top = Math.log(TUNE.near), v = zooming ? zooming.k : flight ? flight.to.k : cam.k;
        if (t === undefined) return clamp(Math.log(v / k0) / top, 0, 1);
        if (t < 0.012) fly(fitCam(), 700); else zoomAt(vc.x, vc.y, k0 * Math.exp(t * top) / v); return t;
      },
      mark(list, why) { marked = list && list.length ? Object.assign(new Set(list), { why }) : null; wake(); },
      glow(f) { glowing = !!f; if (f) for (const n of nodes) n.want = !!f(n); wake(); }, quiet(on) { hushTo = on ? 1 : 0; wake(); },
      where: n => ({ x: sx(n.hx), y: sy(n.hy) }), size: () => ({ w: cw, h: ch }),
      lit(n, at) { n.lit = at ? clock : 0.001; wake(); }, quest(on) { quest = on; hoverNode = null; wake(); },
      state: () => ({ layerSize:nodes.length, r: cam.k / k0, F, segs: ng, stars: ns, texts: texts.map(x => x[0]).slice(0, 40), shown: shown.map(n => n.label), glints: nodes.filter(n => n.g).map(n => n.label), quality: galaxy.quality }),
    };
  }

  window.Sky = Sky;
})();
