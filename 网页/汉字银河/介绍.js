/* 汉字银河 · 介绍：右上角三条线打开的那几页。文字都写在 index.html 的 <article data-page="…"> 里，想改字直接改那里。
   这个文件管翻页，和把文字里的空填上：
     <b data-n="构件">         从数据里现取的数
     <a data-open="湘">       点了就去拆这个字；<button data-do="parts"> 去玩某一样；<button data-page-to="一起校字"> 翻到另一页
     <figure data-fig="…">    小插图：拆（一个字拆到底）、河（九类在哪一段）、团（一团星怎么站）、比（几个字并排）、框（同一个部件放进几个字）

   Book({ el, U, info, find, svg, users, known, totals, size, act, onOpen }) → { open(哪一页), shut, active } */
(function () {
  'use strict';
  const HUES = ['#ff8163', '#7fb8f7', '#ecba55', '#6fcfab', '#c0a1f2'], WHITE = '#f1e9db', GOLD = '#ffd9a0', NS = 'http://www.w3.org/2000/svg';
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const line = (x0, y0, x1, y1, color, w) => { const e = document.createElementNS(NS, 'line'); for (const [k, v] of Object.entries({ x1: x0, y1: y0, x2: x1, y2: y1, stroke: color, 'stroke-width': w || 0.8 })) e.setAttribute(k, v); return e; };

  function Book({ el: root, U, info, find, svg, study, known, totals, act, onOpen }) {
    const nav = root.querySelector('nav'), page = root.querySelector('.page'), all = [...root.querySelectorAll('article')], at = c => find(c).list[0]; let on = false, now = all[0].dataset.page, ready = new Set();

    for (const a of all) { const b = el('button', '', a.dataset.page); b.addEventListener('click', () => turn(a.dataset.page)); b.dataset.to = a.dataset.page; nav.append(b); }
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-do], [data-open], [data-page-to], [data-level]'); if (!b) { if (e.target === root) shut(); return; }
      if(b.dataset.level!==undefined)act.level(+b.dataset.level); else if (b.dataset.do) act[b.dataset.do](); else if (b.dataset.open) act.open(b.dataset.open); else turn(b.dataset.pageTo);
    });
    for (const a of root.querySelectorAll('a[data-open]')) { a.tabIndex = 0; a.setAttribute('role', 'button'); a.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); a.click(); } }); }

    // ------------------------------------------------------------ 数
    const deep = {}, layers = i => deep[i] ?? (deep[i] = 0, deep[i] = info(i).kids.length ? 1 + Math.max(...info(i).kids.map(k => (typeof k === 'number' ? layers(k) : 0))) : 0);
    const NUM = {
      本层:()=>study.ids.length, 前百:()=>Math.min(100,study.groups.reduce((n,g)=>n+g[1].length,0)), 本层构件:()=>study.groups.reduce((n,g)=>n+g[1].length,0), 字: () => U.chars.length, 构件: () => U.table.reduce((n, g) => n + g[1].length, 0), 认得: n => known(+n), 会拆: () => study.drills.length,
      一层: () => study.drills.filter(i => layers(i) === 1).length, 两层: () => study.drills.filter(i => layers(i) === 2).length, 层数: c => '零一二三四五六七八九'[layers(at(c))], 故事: () => study.ids.filter(i => info(i).story).length, 日期: () => U.built,
    };
    const fill = a => { for (const b of a.querySelectorAll('[data-n]')) { const k = b.dataset.n, v = NUM[k] ? NUM[k](b.dataset.of) : U.stats[k]; b.textContent = v; } };

    // ------------------------------------------------------------ 插图
    const glyph = (i, size, color, tint, name) => { const s = el('span', 'g'), v = svg(i, tint); v.style.width = v.style.height = size + 'px'; s.style.color = color; s.append(v); if (name !== '') s.append(el('small', '', name || info(i).label)); return s; };
    const FIG = {
      拆(f) {                                               // 一个字拆到底：一层一行，颜色跟着笔画走
        let row = [[at(f.dataset.of), WHITE]];
        for (let n = 0; n < 5; n++) {
          const d = el('div', 'tier'), more = [];
          for (const [i, c, end] of row) {
            const tint = info(i).kids.map((_, j) => HUES[(j + n) % HUES.length]), kids = info(i).kids.map((k, j) => ({ k, c: tint[j], r: window.Geo.region(info(i).g, j) })).filter(q => typeof q.k === 'number' && q.r);
            kids.sort((a, b) => (Math.abs(a.r.x - b.r.x) > 0.16 ? a.r.x - b.r.x : a.r.y - b.r.y));      // 左右次序跟着它们在字里的位置
            d.append(glyph(i, n ? 58 : 104, c, kids.length > 1 ? tint : null, n ? undefined : ''));
            if (kids.length > 1) for (const q of kids) more.push([q.k, q.c]); else more.push([i, c, true]);
          }
          f.append(d); if (more.every(q => q[2])) break; row = more;
        }
      },
      比(f) { const say = f.dataset.say.split('|'); const d = el('div', 'tier'); [...f.dataset.of].forEach((c, k) => { const s = glyph(at(c), 92, WHITE, [HUES[0], HUES[1]], say[k]); d.append(s); }); f.append(d); },
      框(f) {                                               // 框是这个部件占的地方，左上角的点是锚点：同一种写法，换个位置和宽窄
        const o = at(f.dataset.of), d = el('div', 'tier'), box = (v, r) => { const e = document.createElementNS(NS, 'rect'), c = document.createElementNS(NS, 'circle'), m = 0.045, x = r.x - r.w / 2 - m, y = r.y - r.h / 2 - m; for (const [k, q] of Object.entries({ x, y, width: r.w + 2 * m, height: r.h + 2 * m })) e.setAttribute(k, q.toFixed(3)); e.setAttribute('class', 'frame'); c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('r', 0.022); c.setAttribute('class', 'pin'); v.append(e, c); };
        const one = glyph(o, 92, HUES[0]), g = info(o).g; box(one.querySelector('svg'), { x: 0, y: 0, w: g.w, h: g.h }); d.append(one);
        for (const c of f.dataset.with) { const i = at(c), n = info(i).kids.indexOf(o), r = window.Geo.region(info(i).g, n), s = glyph(i, 92, WHITE, info(i).kids.map((_, j) => (j === n ? HUES[0] : 'rgba(241,233,219,.42)'))); if (r) box(s.querySelector('svg'), r); d.append(s); }
        f.append(d);
      },
      团(f) {                                               // 真实的位置：中间是部首，每个字朝着另一半住的方向
        const o = at(f.dataset.of), W = 640, H = 270, C = U.chars, cx = W / 2, cy = H / 2, s = document.createElementNS(NS, 'svg'), put = (i, x, y, size, color) => { const v = svg(i); v.setAttribute('x', x - size / 2); v.setAttribute('y', y - size / 2); v.setAttribute('width', size); v.setAttribute('height', size); v.style.width = v.style.height = size + 'px'; v.style.color = color; return v; };
        const text = (t, x, y, a) => { const e = document.createElementNS(NS, 'text'); e.setAttribute('x', x); e.setAttribute('y', y); e.textContent = t; if (a) e.setAttribute('text-anchor', a); return e; };
        s.setAttribute('viewBox', `0 0 ${W} ${H}`); s.setAttribute('class', 'field'); const items = [...f.dataset.with].map(c => { const i = at(c), other = info(i).kids.find(k => k !== o); return { i, other, dx: C[i][4] - C[o][4], dy: C[i][5] - C[o][5], far: C[other][4] - C[o][4] }; });
        for (const side of [-1, 1]) {
          const l = items.filter(t => Math.sign(t.dx) === side).sort((a, b) => a.dy - b.dy); l.forEach((t, k) => {
            const y = cy + (k - (l.length - 1) / 2) * 62, x = cx + side * (74 + Math.abs(t.dx) * 1.55), end = cx + side * (W / 2 - 34); s.append(line(x + side * 24, y, end - side * 26, y, 'rgba(255,217,160,.35)'), put(t.i, x, y, 44, WHITE), put(t.other, end, y, 30, GOLD), text(info(t.i).label, x, y + 34, 'middle')); });
        }
        s.append(put(o, cx, cy, 72, GOLD)); f.append(s);
      },
      河(f) {                                               // 整条河缩成一张小图；指着哪一类，哪一段亮
        const cv = el('canvas'), g = cv.getContext('2d'), W = 640, H = 250, P = U.chars.map(r => [r[4], r[5]]), xs = P.map(p => p[0]).sort((a, b) => a - b), ys = P.map(p => p[1]).sort((a, b) => a - b), q = (l, t) => l[Math.floor((l.length - 1) * t)], k = Math.min((W - 30) / (q(xs, 0.997) - q(xs, 0.003)), (H - 14) / (q(ys, 0.992) - q(ys, 0.008))), mx = (q(xs, 0.003) + q(xs, 0.997)) / 2, my = (q(ys, 0.008) + q(ys, 0.992)) / 2, R = Math.min(2, window.devicePixelRatio || 1); cv.width = W * R; cv.height = H * R; g.scale(R, R);
        const names = el('div', 'names'), which = U.zone, still = window.matchMedia('(prefers-reduced-motion: reduce)'); let hot = null, held = false;
        const draw = () => { g.clearRect(0, 0, W, H); for (const pass of [0, 1]) for (let i = 0; i < P.length; i++) { const h = hot !== null && which[i] === String(hot); if (h !== !!pass) continue; g.fillStyle = h ? 'rgba(255,217,160,.95)' : hot === null ? `rgba(225,230,245,${0.34 + 0.4 * (info(i).rank ? 1 : 0)})` : 'rgba(225,230,245,.17)'; const s = h ? 1.5 : 1.15; g.fillRect(W / 2 + (P[i][0] - mx) * k - s / 2, H / 2 + (P[i][1] - my) * k - s / 2, s, s); } };
        const set = v => { hot = v; [...names.children].forEach((x, n) => x.classList.toggle('on', n === v)); draw(); };
        U.zones.forEach(([name], n) => { const b = el('button', '', name); for (const t of ['pointerenter', 'focus', 'click']) b.addEventListener(t, () => { held = true; set(n); }); names.append(b); });
        names.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') held = false; }); names.addEventListener('focusout', () => { held = false; });
        f.append(cv, names); draw();
        if (!still.matches) setInterval(() => { if (on && !held && !document.hidden && f.offsetParent) set(hot === null ? 0 : (hot + 1) % U.zones.length); }, 1700);      // 没人指着的时候，从上游到下游轮流亮
      },
    };

    // ------------------------------------------------------------ 翻页
    function turn(name, quiet) {
      const a = all.find(x => x.dataset.page === name) || all[0]; now = a.dataset.page; for (const x of all) x.hidden = x !== a; for (const b of nav.children) { if (b.dataset.to === now) { b.setAttribute('aria-current', 'page'); if (b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'center' }); } else b.removeAttribute('aria-current'); }
      fill(a); if (!ready.has(now)) { ready.add(now); for (const f of a.querySelectorAll('figure[data-fig]')) FIG[f.dataset.fig](f); }
      const t = a.querySelector('[data-total]'); if (t) { t.textContent = ''; totals().then(r => { if (r && r.人) t.textContent = `到现在，${r.人} 个人看过 ${r.字} 个字，提了 ${r.改} 条改法。`; }); }
      page.scrollTop = 0; if (on && !quiet) onOpen(true, now);
    }
    function open(name) { on = true; root.hidden = false; requestAnimationFrame(() => root.classList.add('on')); turn(name || now, true); onOpen(true, now); page.focus({ preventScroll: true }); }
    function shut(quiet) { if (!on) return; on = false; root.classList.remove('on'); setTimeout(() => { if (!on) root.hidden = true; }, 320); if (!quiet) onOpen(false); }
    return { open, shut, turn, get active() { return on; }, get now() { return now; }, pages: all.map(a => a.dataset.page) };
  }
  window.Book = Book;
})();
