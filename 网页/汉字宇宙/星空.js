/* 汉字宇宙 · 星空：画银河、管镜头和手势，把选中的字与相近的字拉到一起。
   只管「星」，不懂字和部件的含义；选谁、拉谁过来由 宇宙.js 决定。

   Sky({ canvas, nodes, view, onPick, onHover, onEmpty, onZoom })
     nodes  每颗星 { type: 'char' | 'comp', label, x, y, mag: 0–1 亮度, big: 是否部首 }
     view() 返回没有被侧栏挡住的区域 { cx, cy, w, h }（像素）
     onZoom(r) 镜头是全图的几倍
   返回 { focus, release, fit, zoom, capacity, resize, wake, state }

   手感和外观常用的几个数都在 TUNE 里。 */
(function () {
  'use strict';

  const TUNE = {
    nebula: 1,            // 银河辉光的强度，0 关掉
    dust: 0.62,           // 暗带的深浅，0 没有暗带
    drift: 1.3,           // 平时每颗星漂动的幅度（像素）
    twinkle: 0.28,        // 闪烁的幅度
    pull: 5.2,            // 拉过来的快慢，越大越快
    back: 3.6,            // 放回去的快慢
    dim: 0.3,             // 选中一个字时，其余的星暗到几成
  };
  const INK = '239,232,218';
  const SERIF = getComputedStyle(document.documentElement).getPropertyValue('--serif') || 'serif';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const hash = n => { let h = Math.imul(Math.floor(n * 1000) ^ 0x9e3779b9, 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

  function Sky({ canvas, nodes, view, onPick, onHover, onEmpty, onZoom }) {
    const ctx = canvas.getContext('2d');
    const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
    let cw = canvas.clientWidth, ch = canvas.clientHeight, dpr = 1;

    // ------------------------------------------------------------ 星的初始状态
    if (ch > cw * 1.15) {                                   // 竖屏：把银河转得更陡，填满窄长的画面
      const c = Math.cos(-0.72), s = Math.sin(-0.72);
      for (const n of nodes) [n.x, n.y] = [n.x * c - n.y * s, n.x * s + n.y * c];
    }
    nodes.forEach((n, i) => {
      n.hx = n.tx = n.x; n.hy = n.ty = n.y; n.vx = n.vy = 0;
      n.w = TUNE.back; n.wait = 0; n.moving = false;
      n.on = 0; n.held = false; n.size = 0; n.color = null;  // on：0 普通的星，1 被拉过来、写出字
      n.p1 = hash(i) * 6.283; n.p2 = hash(i + 7919) * 6.283; n.sp = 0.25 + hash(i + 104729) * 0.55;
    });
    const xs = nodes.map(n => n.hx).sort((a, b) => a - b), ys = nodes.map(n => n.hy).sort((a, b) => a - b);
    const pct = (arr, q) => arr[Math.floor((arr.length - 1) * q)];
    const ext = { x0: pct(xs, 0.004), x1: pct(xs, 0.996), y0: pct(ys, 0.004), y1: pct(ys, 0.996) };
    nearest(nodes);

    function nearest(list) {                                // 每颗星离最近邻居多远：越密的地方，要放得越大才写得下字
      const cell = 40, grid = new Map(), key = (a, b) => a * 100003 + b;
      for (const n of list) { const k = key(Math.floor(n.hx / cell), Math.floor(n.hy / cell)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(n); }
      for (const n of list) {
        const gx = Math.floor(n.hx / cell), gy = Math.floor(n.hy / cell), ds = [];
        for (let a = gx - 1; a <= gx + 1; a++) for (let b = gy - 1; b <= gy + 1; b++) for (const m of grid.get(key(a, b)) || []) if (m !== n) ds.push(Math.hypot(m.hx - n.hx, m.hy - n.hy));
        ds.sort((a, b) => a - b);
        n.nn = ds.length ? ds[0] : cell;
        n.dense = clamp(ds.filter(d => d < 34).length / 22, 0, 1);
      }
    }

    // ------------------------------------------------------------ 银河的辉光：由星的真实疏密算出
    const nebula = TUNE.nebula ? makeNebula() : null;
    function makeNebula() {
      const cell = 9, pad = 420;
      const x0 = xs[0] - pad, y0 = ys[0] - pad, x1 = xs[xs.length - 1] + pad, y1 = ys[ys.length - 1] + pad;
      const W = Math.ceil((x1 - x0) / cell), H = Math.ceil((y1 - y0) / cell);
      const raw = new Float32Array(W * H);
      for (const n of nodes) raw[Math.floor((n.hy - y0) / cell) * W + Math.floor((n.hx - x0) / cell)] += n.type === 'char' ? 1 : 0.6;
      const blur = r => {                                   // 三次方框模糊，近似高斯
        let a = raw.slice(), b = new Float32Array(W * H);
        for (let pass = 0; pass < 3; pass++) {
          for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x < W; x++) { if (x + r < W) s += a[y * W + x + r]; if (x - r - 1 >= 0) s -= a[y * W + x - r - 1]; if (x >= 0) b[y * W + x] = s / (2 * r + 1); } }
          for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y < H; y++) { if (y + r < H) s += b[(y + r) * W + x]; if (y - r - 1 >= 0) s -= b[(y - r - 1) * W + x]; if (y >= 0) a[y * W + x] = s / (2 * r + 1); } }
        }
        return a;
      };
      const fine = blur(2), mid = blur(7), wide = blur(19);
      const val = (x, y, s) => {                            // 平滑噪声
        const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
        const h = (a, b) => hash(a * 7919 + b * 104729 + s * 1299709);
        return lerp(lerp(h(ix, iy), h(ix + 1, iy), u), lerp(h(ix, iy + 1), h(ix + 1, iy + 1), u), v);
      };
      const fbm = (x, y, s) => 0.5 * val(x, y, s) + 0.27 * val(x * 2.1, y * 2.1, s + 1) + 0.15 * val(x * 4.3, y * 4.3, s + 2) + 0.08 * val(x * 8.7, y * 8.7, s + 3);
      const STOPS = [[0, 18, 24, 58], [0.25, 44, 56, 118], [0.5, 96, 92, 158], [0.72, 182, 146, 180], [0.88, 234, 198, 196], [1, 255, 236, 226]];
      const tilt = Math.atan2(nodes.reduce((s, n) => s + n.hx * n.hy, 0), nodes.reduce((s, n) => s + n.hx * n.hx, 0)), tc = Math.cos(tilt), ts = Math.sin(tilt);   // 河的走向
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const g = cv.getContext('2d'), img = g.createImageData(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const d = fine[i] * 0.5 + mid[i] * 1.5 + wide[i] * 1.5;
        if (d < 1e-4) continue;
        const along = x * tc + y * ts, across = y * tc - x * ts;
        const wx = along / 46 + 1.3 * val(x / 30, y / 30, 5), wy = across / 19 + 1.3 * val(x / 30, y / 30, 9);
        const cloud = 0.5 + 1.0 * fbm(wx * 1.5, wy * 1.2, 21);
        const ridge = 1 - smooth(0, 0.1, Math.abs(fbm(wx * 0.8, wy * 0.8, 40) - 0.5));         // 尘埃暗带：噪声的等值线，顺着河的方向拉长
        const t = (1 - Math.exp(-d * 1.35 * cloud)) * (1 - TUNE.dust * ridge * smooth(0.12, 0.5, d));
        let k = 1; while (k < STOPS.length - 1 && t > STOPS[k][0]) k++;
        const A = STOPS[k - 1], B = STOPS[k], u = clamp((t - A[0]) / (B[0] - A[0]), 0, 1);
        img.data[i * 4] = lerp(A[1], B[1], u); img.data[i * 4 + 1] = lerp(A[2], B[2], u); img.data[i * 4 + 2] = lerp(A[3], B[3], u);
        img.data[i * 4 + 3] = 255 * clamp(Math.pow(t, 1.3) * 0.7, 0, 1);
      }
      g.putImageData(img, 0, 0);
      return { cv, x0, y0, w: W * cell, h: H * cell };
    }

    // 星点贴图：中心亮、往外晕开
    const sprite = (r, g, b, core) => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const q = c.getContext('2d'), gr = q.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(core, `rgba(${r},${g},${b},0.95)`);
      gr.addColorStop(core * 2.1, `rgba(${r},${g},${b},0.26)`); gr.addColorStop(0.62, `rgba(${r},${g},${b},0.05)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
      q.fillStyle = gr; q.fillRect(0, 0, 64, 64);
      return c;
    };
    const COOL = sprite(190, 208, 255, 0.17), WARM = sprite(255, 232, 214, 0.17), GOLD = sprite(255, 176, 92, 0.2);

    // ------------------------------------------------------------ 镜头
    const cam = { x: 0, y: 0, k: 1 }, vc = { x: 0, y: 0 };
    let k0 = 1, kf = 1, F = 0, hole = null, focused = null, links = [], flight = null, hoverNode = null;
    const sx = x => (x - cam.x) * cam.k + vc.x, sy = y => (y - cam.y) * cam.k + vc.y;
    function fitCam() {
      const v = view();
      return { x: (ext.x0 + ext.x1) / 2, y: (ext.y0 + ext.y1) / 2, k: Math.min(v.w / (ext.x1 - ext.x0), v.h / (ext.y1 - ext.y0)) * 0.96 };
    }
    function fly(to, D = 1100) {
      if (RM.matches) { Object.assign(cam, to); wake(); return; }
      flight = { a: { ...cam }, to, t0: performance.now(), D }; wake();
    }
    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      cw = canvas.clientWidth; ch = canvas.clientHeight;
      canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
      k0 = fitCam().k; wake(true);
    }

    // ------------------------------------------------------------ 拉过来、放回去
    const radius = () => { const v = view(); return Math.max(120, Math.min(v.w, v.h) / 2 - 34); };
    const capacity = () => clamp(Math.floor(Math.PI * radius() ** 2 / 46 ** 2 * 0.42), 12, 46);

    /* groups: [{ node: 部件星或 null, color, items: [{ node, close: 0–1 }] }]
       close 越大离中心越近、字越大。node 是这一组共用的部件，放在中心和这一组之间。 */
    function focus(center, groups, { stay = false } = {}) {
      const R = radius(), rin = 62;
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
        const [mid, w] = sector.get(g), th = mid + turn, n = g.items.length;
        if (g.node) pos.push({ node: g.node, x: Math.cos(th) * (rin + 14), y: Math.sin(th) * (rin + 14), size: 22, color: g.color, comp: true });
        const r0 = g.node ? rin + 48 : rin + 14, rmax = Math.min(R, Math.sqrt(r0 * r0 + n * 47 * 47 * 2.7 / w));
        g.items.forEach((it, i) => {
          const r = Math.sqrt(r0 * r0 + (i + 0.5) / n * (rmax * rmax - r0 * r0));
          const a = th + (((i + 1) * 0.618034 + 0.17) % 1 - 0.5) * w * 0.9;
          pos.push({ node: it.node, x: Math.cos(a) * r, y: Math.sin(a) * r, size: 16 + 11 * it.close, color: g.color, r });
        });
      }
      const v = view(), bx = v.w / 2 - 22, by = v.h / 2 - 30;
      for (let it = 0; it < 70; it++) {                     // 推开重叠，留出每个字的位置
        for (let i = 0; i < pos.length; i++) {
          const a = pos[i];
          for (let j = i + 1; j < pos.length; j++) {
            const b = pos[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 0.01, need = (a.size + b.size) * 0.62 + 10;
            if (d < need) { const f = (need - d) / d * 0.3; a.x -= dx * f; a.y -= dy * f; b.x += dx * f; b.y += dy * f; }
          }
          const d = Math.hypot(a.x, a.y) || 1, lo = a.comp ? rin : rin + 6;
          if (d < lo) { a.x *= lo / d; a.y *= lo / d; }
          a.x = clamp(a.x, -bx, bx); a.y = clamp(a.y, -by, by);
        }
      }
      const reach = pos.reduce((m, p) => Math.max(m, Math.hypot(p.x, p.y)), 90) + 26;

      const pulled = new Map(pos.map(p => [p.node, p]));
      pulled.set(center, { x: 0, y: 0, size: 50, color: null });
      const lens = reach / k * 0.78, far = lens * 5;
      nodes.forEach(n => {
        const p = pulled.get(n);
        if (p) {
          n.tx = cx + p.x / k; n.ty = cy + p.y / k; n.w = TUNE.pull * (0.85 + 0.3 * hash(n.p1)); n.held = true; n.size = p.size; n.color = p.color;
          n.wait = p.r ? 0.1 + (p.r / R) * 0.45 : 0;
        } else {                                            // 其余的星从中间让开
          const dx = n.hx - cx, dy = n.hy - cy, d = Math.hypot(dx, dy) || 0.01, l = lens * (0.78 + 0.75 * hash(n.p2 + 3) ** 2), f = d < far ? Math.sqrt(d * d + l * l * (1 - d / far) ** 2) / d : 1;   // 让开的远近各不相同，免得堆成一圈
          n.tx = cx + dx * f; n.ty = cy + dy * f; n.w = TUNE.back; n.held = false; n.wait = 0;
        }
        n.moving = true;
      });
      links = [];
      for (const g of groups) {
        if (g.node) links.push({ a: center, b: g.node, color: g.color, main: true });
        for (const it of g.items) links.push({ a: g.node || center, b: it.node, color: g.color, main: false });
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
    function settle() { for (const n of nodes) { n.x = n.tx; n.y = n.ty; n.vx = n.vy = 0; n.moving = false; n.on = n.held ? 1 : 0; } F = focused ? 1 : 0; }

    // ------------------------------------------------------------ 每一帧
    let last = 0, lastDraw = 0, raf = 0, dirty = true;
    function wake() { dirty = true; if (!raf && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    function frame(now) {
      raf = 0;
      const dt = clamp((now - last) / 1000, 0.001, 0.12), sub = Math.ceil(dt / 0.02), h = dt / sub; last = now;   // 掉帧时分几小步算，快慢不变
      let busy = false;
      if (flight) {
        const u = clamp((now - flight.t0) / flight.D, 0, 1), e = u < .5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2, { a, to } = flight;
        cam.x = lerp(a.x, to.x, e); cam.y = lerp(a.y, to.y, e); cam.k = Math.exp(lerp(Math.log(a.k), Math.log(to.k), e));
        if (u >= 1) flight = null;
        busy = true;
      }
      const v = view(), ease = RM.matches ? 1 : 1 - Math.exp(-dt * 7);
      if (Math.abs(v.cx - vc.x) + Math.abs(v.cy - vc.y) > 0.3) { vc.x += (v.cx - vc.x) * ease; vc.y += (v.cy - vc.y) * ease; busy = true; }
      const FT = focused ? 1 : 0;
      if (Math.abs(FT - F) > 0.002) { F += (FT - F) * (RM.matches ? 1 : 1 - Math.exp(-dt * 3.2)); busy = true; } else F = FT;
      for (const n of nodes) {
        const to = n.held ? 1 : 0;
        if (n.on !== to) { n.on += (to - n.on) * (1 - Math.exp(-dt * 4)); if (Math.abs(to - n.on) < 0.01) n.on = to; busy = true; }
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
      // 没有动作时只剩漂动和闪烁，降到每秒约 24 帧，省电
      if (busy || dirty || now - lastDraw > 40) { draw(now / 1000); lastDraw = now; dirty = false; }
      if (!document.hidden && (busy || !RM.matches)) raf = requestAnimationFrame(frame);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

    function draw(t) {
      if (!cw) return;
      const k = cam.k, still = RM.matches, M = 40;
      onZoom(k / k0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, cw, ch);
      if (nebula) {
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = TUNE.nebula * lerp(1, 0.42, F) * lerp(1, 0.2, smooth(k0 * 1.6, k0 * 6, k));
        ctx.drawImage(nebula.cv, sx(nebula.x0), sy(nebula.y0), nebula.w * k, nebula.h * k);
        if (F > 0.01 && hole) {                              // 选中的字周围，辉光也让开
          const x = sx(hole.x), y = sy(hole.y), r = hole.r * k * 1.35, g = ctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, 'rgba(0,0,0,0.92)'); g.addColorStop(0.6, 'rgba(0,0,0,0.75)'); g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = F; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); ctx.globalCompositeOperation = 'source-over';
        }
      }
      // 选中时才有连线：中心—部件—共用这个部件的字
      if (F > 0.02 && links.length) {
        ctx.lineCap = 'round';
        for (const l of links) {
          const x0 = sx(l.a.x), y0 = sy(l.a.y), x1 = sx(l.b.x), y1 = sy(l.b.y);
          ctx.strokeStyle = l.color; ctx.globalAlpha = (l.main ? 0.85 : 0.2) * l.b.on * F; ctx.lineWidth = l.main ? 1.6 : 1;
          ctx.beginPath(); ctx.moveTo(x0, y0);
          if (l.main) ctx.lineTo(x1, y1); else ctx.quadraticCurveTo((x0 + x1) / 2 - (y1 - y0) * 0.09, (y0 + y1) / 2 + (x1 - x0) * 0.09, x1, y1);
          ctx.stroke();
        }
      }

      // 星：叠加发光，密的地方自然更亮
      ctx.globalCompositeOperation = 'lighter';
      const expo = clamp(Math.pow(k / 0.52, 0.75), 0.45, 1);   // 画面小、星挤在一起时收一点光，免得过曝
      const zf = clamp(Math.pow(k / k0, 0.45), 0.85, 2.6) * lerp(0.75, 1, expo), dim = lerp(1, TUNE.dim, F), text = [];
      for (const n of nodes) {
        let x = sx(n.x), y = sy(n.y);
        if (x < -M || x > cw + M || y < -M || y > ch + M) continue;
        const amp = still ? 0 : TUNE.drift * (1 + n.on * 0.8);
        x += Math.sin(t * n.sp + n.p1) * amp; y += Math.cos(t * n.sp * 0.83 + n.p2) * amp;
        n.px = x; n.py = y;
        const v = Math.hypot(n.vx, n.vy) * k;
        if (n.on > 0.05 && v > 90) {                         // 被拉过来的星拖一道尾迹
          const L = Math.min(0.09, 60 / v);
          ctx.globalAlpha = clamp((v - 90) / 500, 0, 0.5); ctx.strokeStyle = n.color || `rgb(${INK})`; ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - n.vx * k * L, y - n.vy * k * L); ctx.stroke();
        }
        const room = Math.min(n.nn, 13) * k, label = n.big ? 1 : smooth(15, 21, room) * (n.type === 'comp' && n.mag < 0.2 ? 0.8 : 1);
        const tw = still ? 1 : 1 - TUNE.twinkle * (0.5 + 0.5 * Math.sin(t * (0.7 + n.sp * 2.2) + n.p2 * 3));
        const fade = Math.max(n.on, dim);
        const r = (n.big ? 5.2 : n.type === 'comp' ? 0.7 + 2.9 * n.mag : 0.95 + 1.9 * n.mag) * zf;
        const a = (n.big ? 1 : n.type === 'comp' ? 0.2 + 0.72 * n.mag : 0.42 + 0.58 * n.mag) * (n.big ? 1 : expo) * tw * fade * (1 - 0.92 * n.on) * (1 - (n.big ? 0 : 0.8) * label);
        if (a > 0.015) { ctx.globalAlpha = a; const s = r * 5; ctx.drawImage(n.type === 'comp' ? GOLD : n.dense > 0.5 ? WARM : COOL, x - s / 2, y - s / 2, s, s); }
        if (n.big && n.on < 0.5) {                           // 部首是最亮的星，带十字星芒
          const len = r * 4.2 * (0.85 + 0.15 * tw);
          ctx.globalAlpha = 0.5 * fade; ctx.strokeStyle = 'rgb(255,214,160)'; ctx.lineWidth = 0.8;
          ctx.beginPath(); ctx.moveTo(x - len, y); ctx.lineTo(x + len, y); ctx.moveTo(x, y - len); ctx.lineTo(x, y + len); ctx.stroke();
        }
        if (n.on > 0.02 || label > 0.02 || n === hoverNode) text.push([n, x, y, label, room, fade]);
      }

      // 字
      ctx.globalCompositeOperation = 'source-over'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      const zk = clamp(k / kf, 0.45, 1.7);
      for (const [n, x, y, label, room, fade] of text) {
        const near = clamp(room * 0.62, 11, 26), size = n.on > 0.02 ? lerp(near, n.size * zk, n.on) : n.big ? 17 * clamp(zf, 0.9, 1.7) : near;
        const alpha = Math.max(n.on, label * (n.big ? 0.9 : n.type === 'comp' ? 0.95 : 0.8) * lerp(1, 0.22, F));
        if (alpha < 0.02) continue;
        const gold = n.type === 'comp', off = n.big && n.on < 0.5 ? r0(n, zf) : 0;
        ctx.globalAlpha = alpha; ctx.font = `${n.big || n === focused ? 700 : 500} ${size.toFixed(1)}px ${SERIF}`;
        if (n.on > 0.3 || n.big) { ctx.strokeStyle = 'rgba(7,8,13,0.75)'; ctx.lineWidth = 4; ctx.strokeText(n.label, x + off, y + off * 0.7); }
        ctx.fillStyle = n === focused ? '#fff6ea' : n === hoverNode ? '#ffffff' : gold ? (n.on > 0.3 && n.color ? n.color : n.big ? '#ffe6c2' : '#f3c98b') : `rgb(${INK})`;
        ctx.fillText(n.label, x + off, y + off * 0.7);
        if (n.on > 0.3 && n.color && !gold) { ctx.fillStyle = n.color; ctx.beginPath(); ctx.arc(x, y + size * 0.74, 1.8, 0, 6.283); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
    }
    const r0 = (n, zf) => 9 + 4 * zf;

    // ------------------------------------------------------------ 点选与手势
    function pick(px, py, touch) {
      let best = null, bd = 1;
      for (const n of nodes) {
        const x = sx(n.x), y = sy(n.y);
        const hit = n.on > 0.5 ? Math.max(touch ? 22 : 17, n.size * 0.7) : (n.big ? 20 : touch ? 20 : 12);
        const d = Math.hypot(x - px, y - py) / hit * (n.on > 0.5 ? 0.6 : F > 0.5 ? 1.6 : 1);
        if (d < bd) { bd = d; best = n; }
      }
      return best;
    }
    const ptrs = new Map();
    let drag = null;
    function zoomAt(px, py, f) {
      flight = null;
      const nk = clamp(cam.k * f, k0 * 0.5, k0 * 40), wx = (px - vc.x) / cam.k + cam.x, wy = (py - vc.y) / cam.k + cam.y;
      cam.k = nk; cam.x = wx - (px - vc.x) / nk; cam.y = wy - (py - vc.y) / nk;
      wake();
    }
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      drag = { x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: drag ? drag.moved : false, pinch: null };
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; drag.pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, k: cam.k }; drag.moved = true; }
    });
    canvas.addEventListener('pointermove', e => {
      if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (drag && ptrs.size) {
        if (ptrs.size === 2 && drag.pinch) {
          const [a, b] = [...ptrs.values()];
          zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, drag.pinch.k * Math.hypot(a[0] - b[0], a[1] - b[1]) / drag.pinch.d / cam.k);
          return;
        }
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 5) { drag.moved = true; flight = null; drag.cx = cam.x; drag.cy = cam.y; canvas.classList.add('dragging'); }
        if (drag.moved && !drag.pinch) { cam.x = drag.cx - dx / cam.k; cam.y = drag.cy - dy / cam.k; wake(); }
        onHover(null);
        return;
      }
      const n = pick(e.clientX, e.clientY, false);
      if (n !== hoverNode) { hoverNode = n; canvas.classList.toggle('hot', !!n); wake(); }
      onHover(n, e.clientX, e.clientY);
    });
    const up = e => {
      const was = ptrs.delete(e.pointerId);
      canvas.classList.remove('dragging');
      if (ptrs.size === 1) { const [p] = [...ptrs.values()]; drag = { x: p[0], y: p[1], cx: cam.x, cy: cam.y, moved: true, pinch: null }; return; }
      if (was && drag && !drag.moved && e.type === 'pointerup') { const n = pick(e.clientX, e.clientY, e.pointerType === 'touch'); if (n) onPick(n); else onEmpty(); }
      if (!ptrs.size) drag = null;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => { if (!ptrs.size) { hoverNode = null; onHover(null); } });
    canvas.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); }, { passive: false });

    window.addEventListener('resize', resize);
    { const v = view(); vc.x = v.cx; vc.y = v.cy; }
    Object.assign(cam, fitCam());
    resize();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => wake());

    return {
      focus, release, capacity, resize, wake,
      fit: () => fly(fitCam()),
      zoom: f => zoomAt(vc.x, vc.y, f),
      state: () => ({ cam: { ...cam }, F, focused: focused && focused.label, moving: nodes.filter(n => n.moving).length }),
    };
  }

  window.Sky = Sky;
})();
