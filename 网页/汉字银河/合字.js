/* 汉字银河 · 合字：手里有几个基本构件，中间浮着一个字的影子。点两个（或三个）构件，合得成就成了一个字，
   笔画各归各位，银河里它的那颗星亮起来；合出来的字又可以当构件，再去合更大的字。

   Merge({ info, count, start, unlock, sky, onFind, onState }) → 场景（接口同 拆字.js，见 星空.js 开头）
     start    一开始的构件；unlock 以后依次送来的构件（构建.py 按「能多合出多少常用字」排好）
     onFind(i, 是不是头一次)   合成了一个字；onState() 手里的东西变了
   不必照着影子来，随便合什么都行。进度存在浏览器里（localStorage），只在这台电脑上。 */
(function () {
  'use strict';
  const HUES = ['#ff8163', '#7fb8f7', '#ecba55', '#6fcfab'], light = hex => [1, 3, 5].map(i => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
  const PAINT = HUES.map(light), INK = light('#fff1de'), GOLD = light('#ffdca8');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const ease = u => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
  const KEY = '汉字银河.合字', EVERY = 3;                     // 每合出 3 个字，送来一个新构件
  const OLD = { key: '汉字宇宙.合字', less: '㐅㐰㑴㒫㔾㙶㡯㫺㬰䑞䫉䲷丗丣乞亏亾仌冄冋卝卪厹叡囘岳巛巵幸廩弍戼旣朮杀灋炗畗睆矩臯荂褎雟𠀒𠄎𠄢𠈃𠛹𠧢𠨧𠬞𠻝𠼡𠾂𡆧𡈹𡍬𡰥𡴀𡿮𢍮𢏚𢑚𢧤𢨋𣦵𣪊𣬈𤋯𤐫𦟀𨑒𨾀𩠐𩫏𪄿𪉷𪏯𪓑', more: '慎散畾𠃊𥄎' };      // 改名以前的进度存的是编号：把那时有、后来并掉的字补回来，后来才加的去掉，就能认出是哪个字
  const FIRST = '休東杲杳林旦品炎';                         // 头几个影子按这个次序：人靠着木；日在木中、木上、木下……

  function Merge({ info, count, start, unlock, sky, star, onFind, onState }) {
    const book = new Map(), uses = new Map();               // 配方：几个构件（排好序）→ 能合成的字
    for (let i = 0; i < count; i++) {
      const k = info(i).kids; if (k.length < 2 || k.length > 4 || k.some(x => typeof x !== 'number')) continue;
      const key = k.slice().sort((a, b) => a - b).join(); if (!book.has(key)) book.set(key, []); book.get(key).push(i);
      for (const x of new Set(k)) { if (!uses.has(x)) uses.set(x, []); uses.get(x).push(i); }
    }
    for (const l of book.values()) l.sort((a, b) => info(b).rank - info(a).rank || info(b).used - info(a).used);

    let have = [], found = new Set(), sent = 0, pot = [], gone = [], show = null, ghost = null, open = 0, want = 0, clock = 0, idle = 0, wait = 0, shake = 0, scroll = 0, hoverItem = null, drag = null, B = { x: 0, y: 0, w: 1, h: 1 };
    const item = i => ({ i, x: 0, y: 0, s: 0, born: clock, live: 0, glow: 0, set: false });
    const ready = i => !found.has(i) && info(i).kids.every(k => have.some(h => h.i === k));
    const moves = () => { const out = []; for (const l of book.values()) for (const i of l) if (ready(i)) out.push(i); return out; };

    function load() {
      const all = Array.from({ length: count }, (_, i) => info(i).label), id = new Map(all.map((c, i) => [c, i])); let s = null, l = [];
      try {
        s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) l = s.found;
        else if ((s = JSON.parse(localStorage.getItem(OLD.key) || 'null'))) { const was = [...all.filter(c => !OLD.more.includes(c)), ...OLD.less].map(c => [c.codePointAt(0), c]).sort((a, b) => a[0] - b[0]); l = s.found.map(i => was[i] && was[i][1]); }
      } catch (e) { /* 存不了就从头来 */ }
      found = new Set(l.filter(c => id.has(c)).map(c => id.get(c))); sent = s ? s.sent : 0;
      const got = [...start, ...unlock.slice(0, sent), ...found].filter(i => uses.has(i)); have = [...new Set(got)].map(item);
      for (const i of found) sky.lit(star(i)); tidy();
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify({ found: [...found].map(i => info(i).label), sent })); } catch (e) { /* 同上 */ } }
    function tidy() {                                         // 还能合出新字的排前面，用尽了的收走
      const now = moves(), live = new Set(now.flatMap(i => info(i).kids));
      have = have.filter(h => uses.get(h.i).some(i => !found.has(i)));
      for (const h of have) h.live = live.has(h.i) ? 1 : 0;
      have.sort((a, b) => b.live - a.live || b.born - a.born || info(b.i).rank - info(a.i).rank || a.i - b.i);
      if (!ghost || !ready(ghost)) {                          // 影子：现在合得出来的字里，最常用、有故事的
        const w = i => (FIRST.includes(info(i).label) ? 900 - 20 * FIRST.indexOf(info(i).label) : 0) + info(i).rank * 2 + (info(i).story ? 3 : 0) + (info(i).kids.length > 2 ? -1 : 0) + Math.random() * 1.6;
        ghost = now.map(i => [w(i), i]).sort((a, b) => b[0] - a[0]).map(x => x[1])[0]; if (ghost === undefined) ghost = null;
      }
      return now.length;
    }
    function give() { while (sent < unlock.length) { const i = unlock[sent++]; if (have.some(h => h.i === i) || !uses.has(i)) continue; have.push(item(i)); return true; } return false; }

    // ------------------------------------------------------------ 合
    function tryMerge() {
      const key = pot.map(p => p.i).sort((a, b) => a - b).join(), l = book.get(key) || [], i = l.find(x => x === ghost && !found.has(x)) ?? l.find(x => !found.has(x)) ?? l[0];
      const more = [...book.keys()].some(k => { const a = k.split(',').map(Number); if (a.length <= pot.length || !book.get(k).some(ready)) return false; for (const p of pot) { const q = a.indexOf(p.i); if (q < 0) return false; a.splice(q, 1); } return true; });
      if ((i === undefined || found.has(i)) && more && wait < 2.4) return;      // 也许还要再加一个
      if (i === undefined) { shake = 0.6; for (const p of pot) { p.back = true; gone.push(p); } pot = []; return; }
      const c = info(i), left = pot.slice(), first = !found.has(i), parts = c.kids.map((k, j) => { const p = left.splice(left.findIndex(x => x.i === k), 1)[0]; return { ...p, j, r: window.Geo.region(c.fine(), j), x0: p.x, y0: p.y }; });
      if (show) leave(); show = { i, c, g: c.fine(), parts, t: 0, first }; pot = []; idle = 0;
      if (first) { found.add(i); if (found.size % EVERY === 0) give(); if (uses.has(i) && !have.some(h => h.i === i)) have.push(item(i)); let n = tidy(); while (!n && give()) n = tidy(); save(); }
      onFind(i, first); onState();
    }
    function leave() { if (!show) return; gone.push({ fly: true, i: show.i, g: show.g, x: center().x, y: center().y, s: center().s, t: 0, first: show.first }); show = null; onState(); }

    // ------------------------------------------------------------ 摆放
    const tall = () => B.h > B.w * 1.15, center = () => ({ x: B.x + B.w / 2, y: B.y + B.h * (tall() ? 0.31 : 0.36), s: clamp(Math.min(B.h * 0.27, B.w * 0.46), 110, 250) });
    const grid = () => { const t = tall(), step = t ? clamp(B.w / 6.2, 54, 70) : 74, rows = t ? 3 : 2, cols = Math.max(1, Math.floor((B.w - 32) / step)); return { step, rows, cols, y: B.y + B.h - (t ? 74 : 60) - (rows - 1) * (step + 10), size: t ? 36 : 40 }; };
    function slots(dt) {
      const q = grid(), page = q.cols * q.rows, max = Math.max(0, Math.ceil(have.length / q.rows) - q.cols) * q.step; scroll = clamp(scroll, 0, max);
      const n = Math.min(have.length, page), across = Math.min(q.cols, Math.ceil(have.length / (have.length > page ? q.rows : Math.ceil(n / q.cols)))), rows = have.length > page ? q.rows : Math.ceil(have.length / q.cols), x0 = B.x + B.w / 2 - (Math.min(across, q.cols) - 1) * q.step / 2;
      have.forEach((h, k) => {
        const col = have.length > page ? Math.floor(k / rows) : k % q.cols, row = have.length > page ? k % rows : Math.floor(k / q.cols), x = x0 + col * q.step - (have.length > page ? scroll : 0), y = q.y + (q.rows - rows) * (q.step + 10) + row * (q.step + 10);
        if (!h.set) { h.x = x; h.y = y + 30; h.set = true; } const f = 1 - Math.exp(-dt * 9); h.x += (x - h.x) * f; h.y += (y - h.y) * f; h.s = q.size;
      });
      return q;
    }

    function frame(pen, box, dt) {
      B = box; clock += dt; open += (want - open) * (1 - Math.exp(-dt * 5)); if (Math.abs(want - open) < 0.004) open = want;
      if (!open) { pot = []; gone = []; show = null; return false; }
      const q = slots(dt), m = center(); idle += dt; shake = Math.max(0, shake - dt);
      // 中间的影子
      if (ghost !== null && !show) { const c = info(ghost), a = 0.15 * open * (pot.length ? 0.6 : 1) * (0.85 + 0.15 * Math.sin(clock * 1.3)); pen.write(c.fine(), m.x, m.y, m.s, m.s, a, 1, INK); pen.text(c.label, m.x, m.y + m.s * 0.5 * Math.max(0.5, c.fine().h) + 26, 17, 0.55 * open * (pot.length ? 0.6 : 1)); }
      // 手里的构件：正在找的那几个，等久了会轻轻发亮
      const hint = pot.length === 1 && wait > 1.4 ? new Set((uses.get(pot[0].i) || []).filter(ready).flatMap(i => { const k = info(i).kids.slice(); k.splice(k.indexOf(pot[0].i), 1); return k; })) : !pot.length && !show && ghost !== null && idle > 7 ? new Set(info(ghost).kids) : null;
      for (const h of have) {
        if (h.x < B.x - 60 || h.x > B.x + B.w + 60) continue;
        const edge = smooth(B.x - 10, B.x + 46, h.x) * smooth(B.x + B.w + 10, B.x + B.w - 46, h.x), fresh = Math.exp(-(clock - h.born) * 0.8), lift = hint ? (hint.has(h.i) ? 0.55 + 0.35 * Math.sin(clock * 3) : -0.35) : 0;
        h.glow += (lift - h.glow) * (1 - Math.exp(-dt * 4)); const a = (h.live ? 0.92 : 0.34) * (1 + h.glow) + 1.6 * fresh + (h === hoverItem ? 0.5 : 0), base = !info(h.i).kids.length ? GOLD : INK;
        if (drag && drag.h === h && drag.moved) { pen.write(info(h.i).g, h.x, h.y, h.s, h.s, 0.2 * open, 1, base); continue; }
        pen.shade(h.x, h.y, h.s * 0.9, 0.5 * open * edge); pen.write(info(h.i).g, h.x, h.y, h.s, h.s, a * open * edge, 1, base);
        pen.text(info(h.i).label, h.x, h.y + h.s * 0.5 + 13, 12, 0.62 * open * edge * (h.live ? 1 : 0.5));
      }
      // 放进中间的构件
      const gap = Math.min(m.s * 0.78, B.w / (pot.length + 0.6));
      pot.forEach((p, k) => { const x = m.x + (k - (pot.length - 1) / 2) * gap, f = 1 - Math.exp(-dt * 10); p.x += (x - p.x) * f; p.y += (m.y - p.y) * f; p.s += (Math.min(m.s * 0.56, gap * 0.8) - p.s) * f; pen.shade(p.x, p.y, p.s * 0.8, 0.5); pen.write(info(p.i).fine(), p.x, p.y, p.s, p.s, 1.05 * open, 1, PAINT[k % PAINT.length]); });
      if (drag && drag.moved) pen.write(info(drag.h.i).g, drag.x, drag.y, drag.h.s * 1.35, drag.h.s * 1.35, 1.2, 1, INK);
      if (pot.length > 1) { wait += dt; if (wait > 0.8) tryMerge(); } else if (pot.length) wait += dt;
      // 合成
      if (show) {
        show.t += dt; const u = clamp(show.t / 1.15, 0, 1), e = ease(u), flash = Math.exp(-Math.max(0, show.t - 1.0) * 3) * smooth(0.9, 1.05, show.t), calm = smooth(1.2, 2.2, show.t);
        pen.shade(m.x, m.y, m.s * 0.9, 0.55 * open);
        for (const p of show.parts) {
          const r = p.r; if (!r) continue; const k = smooth(0.35, 0.85, e), g = info(p.i).fine(), kx = g.w > 0.12 && r.w > 0.02 ? r.w / g.w : r.h / Math.max(g.h, 0.05), ky = g.h > 0.12 && r.h > 0.02 ? r.h / g.h : r.w / Math.max(g.w, 0.05);
          const x = lerp(p.x0, m.x + r.x * m.s, e), y = lerp(p.y0, m.y + r.y * m.s, e), sx = lerp(p.s, kx * m.s, e), sy = lerp(p.s, ky * m.s, e), col = PAINT[p.j % PAINT.length].map((v, c) => lerp(v, INK[c], calm * 0.35)), a = (1.0 + 2.6 * flash) * open;
          if (k < 1) pen.write(g, x, y, sx, sy, a * (1 - k), 1, col); if (k > 0) pen.part(show.g, p.j, r, x, y, sx / kx, sy / ky, a * k, col);
        }
        if (flash > 0.02) pen.spark(m.x, m.y, 5 * flash, m.s * 0.7, GOLD);
        if (show.t > 5.2) leave();
      }
      // 飞回银河里自己的那颗星；合不成的退回去
      gone = gone.filter(p => {
        p.t = (p.t || 0) + dt;
        if (p.back) { const u = p.t / 0.55; if (u > 1) return false; pen.write(info(p.i).g, p.x + Math.sin(p.t * 34) * 7 * (1 - u), p.y + u * u * 60, p.s, p.s, (1 - u) * 0.9, 1, INK); return true; }
        const u = clamp(p.t / 1.25, 0, 1), e = ease(u), at = sky.where(star(p.i)), x = lerp(p.x, at.x, e), y = lerp(p.y, at.y, e) - Math.sin(e * Math.PI) * 40, s = lerp(p.s, 5, e);
        pen.write(p.g, x, y, s, s, 1.0 * (1 - smooth(0.8, 1, u)) * open, 1, INK); pen.spark(x, y, 2.4 * e * open, 14 + 16 * e, GOLD);
        if (u >= 1) { sky.lit(star(p.i), p.first); return false; } return true;
      });
      return true;
    }

    const near = (x, y) => { let b = null, bd = 1; for (const h of have) { const d = Math.hypot(x - h.x, y - h.y) / Math.max(26, h.s * 0.8); if (d < bd) { bd = d; b = h; } } return b; };
    function add(h, x, y) { if (show) leave(); if (pot.length >= 4) return; pot.push({ i: h.i, x: x ?? h.x, y: y ?? h.y, s: h.s }); wait = idle = 0; onState(); }
    return {
      get active() { return want > 0; }, get showing() { return open > 0.004; }, get found() { return found.size; }, get now() { return show && show.t > 0.9 ? show : null; }, center,
      start() { load(); let n = tidy(); while (!n && give()) n = tidy(); want = 1; idle = 0; onState(); }, stop() { want = 0; if (show) leave(); pot = []; },
      reset() { for (const i of found) sky.lit(star(i), false); found = new Set(); sent = 0; have = start.map(item); pot = []; gone = []; show = null; ghost = null; save(); this.start(); },
      frame, hit: (x, y) => near(x, y), hover(h) { const c = h !== hoverItem; hoverItem = h; return c; },
      wheel(d) { scroll += d; },
      down(x, y) {
        const m = center(), p = pot.findIndex(q => Math.hypot(x - q.x, y - q.y) < q.s * 0.6); if (p >= 0) { pot.splice(p, 1); wait = 0; onState(); return true; }
        const h = near(x, y); if (h) { drag = { h, x, y, x0: x, y0: y, s0: scroll, moved: false }; return true; }
        if (y > grid().y - 50) { drag = { h: null, x, y, x0: x, y0: y, s0: scroll, moved: false }; return true; }
        if (show && Math.hypot(x - m.x, y - m.y) < m.s * 0.7) { leave(); return true; } return false;
      },
      move(x, y) { if (!drag) return; drag.x = x; drag.y = y; if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) > 8) { drag.moved = true; if (drag.h && Math.abs(x - drag.x0) > Math.abs(y - drag.y0) * 1.4) drag.h = null; } if (drag.moved && !drag.h) { drag.moved = true; scroll = drag.s0 - (x - drag.x0); } },
      up(x, y) { const d = drag; drag = null; if (!d || !d.h) return; if (!d.moved) add(d.h); else if (y < grid().y - 30) add(d.h, x, y); },
      peek: () => ({ have: have.map(h => info(h.i).label).join(''), pot: pot.map(p => info(p.i).label).join(''), ghost: ghost !== null && info(ghost).label, show: show && show.c.label, found: found.size, sent, moves: moves().length }),
      tap(label) { const h = have.find(x => info(x.i).label === label); if (h) add(h); return !!h; },
    };
  }
  window.Merge = Merge;
})();
