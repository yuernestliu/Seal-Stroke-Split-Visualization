/* 汉字银河 · 校字：觉得哪个字拆得不对，在这里改。换构件、点笔画换颜色、写句话，寄给整理的人。
   另有「帮忙看看」：一个字一个字地问「这样拆，对吗」，点一下就寄出一票。

   Mend({ panel, bar, info, find, svg, study, built, count, onOpen, onShow, onAsk })
     panel、bar   放面板、放问答条的元素
     groups       构件分类表（数据里的 table），打不出来的构件从这里挑
     onOpen(开着吗)  面板开合时，页面给它让地方；onShow(i)  「帮忙看看」要看第 i 个字；onAsk(开着吗)
   返回 { open(i), shut, active, quiz(开关), asking, box, totals, flush }

   寄出去的一条意见（后台的检查见 网页/意见箱/后台.py）：
     { 号, 字, 形: 字形编号, 类: 改 | 对, 原: 现在的拆法, 拆: 他的拆法（空的是「不能再拆」）, 归: 每段归第几个构件（段见 几何.js）, 话, 名, 联, 人: 这台电脑的随机编号, 版 }
   没连上后台时先存在浏览器里（localStorage），以后打开页面、连上了，自动补寄；号是唯一的，补寄多少次都只算一条。 */
(function () {
  'use strict';
  const HUES = ['#ff8163', '#7fb8f7', '#ecba55', '#6fcfab', '#c0a1f2', '#ff9ec4', '#b7d56a', '#9ad7e6'], NS = 'http://www.w3.org/2000/svg', LIMIT = 8;
  const SET = (window.设置 && window.设置.收件) || '', BASE = SET ? SET.replace(/\/+$/, '') : /^https?:$/.test(location.protocol) ? '' : 'http://127.0.0.1:8740';
  const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem('汉字银河.' + k) || 'null'); localStorage.setItem('汉字银河.' + k, JSON.stringify(v)); } catch (e) { /* 存不了就算了 */ } return null; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
  const code = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));      // file:// 页面里有的浏览器没有 randomUUID

  async function ask(path, body) {                          // 6 秒没回音就当没连上
    const c = new AbortController(), t = setTimeout(() => c.abort(), 6000);
    try { return await fetch(BASE + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: c.signal } : { signal: c.signal }); } finally { clearTimeout(t); }
  }

  function Mend({ panel, bar, info, find, svg, study, built, count, onOpen, onShow, onAsk }) {
    let i = null, parts = [], own = [], was = null, solid = false, queue = store('寄件') || [], going = Promise.resolve();
    const me = store('编号') || code(); store('编号', me);
    const seen = new Set(store('看过') || []), full = l => (l[0] === '*' ? l.slice(1) || '其余的笔画' : l);

    // ------------------------------------------------------------ 寄
    async function empty() {
      for (const m of queue.slice()) {
        let r; try { r = await ask('/意见', m); } catch (e) { break; }      // 没连上：留着下次
        const bad = r.status === 400 || r.status === 413;                     // 写坏的一条，再寄多少次也不会收，别让它堵着后面的
        if (r.ok || r.status === 409 || bad) { queue = queue.filter(x => x !== m); store('寄件', queue); if (bad) console.warn('意见箱没收下这一条', m, await r.text().catch(() => '')); } else break;
      }
      return queue.length;
    }
    const flush = () => (going = going.then(empty, empty));  // 把没寄出的都寄出去，前一次寄完再寄下一次；返回还剩几条
    function post(m) { queue.push({ 号: code(), 人: me, 版: built, ...m }); store('寄件', queue); seen.add(m.字); store('看过', [...seen].slice(-3000)); return flush(); }
    const others = async c => { try { const r = await ask('/意见?字=' + encodeURIComponent(c)); return r.ok ? await r.json() : null; } catch (e) { return null; } };
    const totals = async () => { try { const r = await ask('/意见/总数'); return r.ok ? await r.json() : null; } catch (e) { return null; } };

    // ------------------------------------------------------------ 面板
    const head = el('header'), title = el('h2'), x = el('button', 'x'); x.setAttribute('aria-label', '关上'); x.textContent = '×'; x.addEventListener('click', () => shut()); head.append(title, x);
    const pad = document.createElementNS(NS, 'svg'), lead = el('p', 'lead'), row = el('div', 'row'), pick = el('div', 'pick'), say = el('p', 'say'), crowd = el('div', 'crowd'); pick.hidden = true; pad.setAttribute('class', 'pad'); say.setAttribute('aria-live', 'polite');
    const only = el('label', 'only'), tick = el('input'); tick.type = 'checkbox'; only.append(tick, '它是一个整体，不能再拆');
    const words = el('textarea'), name = el('input'), reach = el('input'), send = el('button', 'send', '寄出');
    words.rows = 2; words.maxLength = 500; words.placeholder = '为什么这样拆？（可以不写）'; name.maxLength = 40; name.placeholder = '名字（可以不写）'; name.autocomplete = 'name'; reach.maxLength = 100; reach.placeholder = '微信或邮箱（可以不写）'; words.setAttribute('aria-label', '为什么这样拆'); name.setAttribute('aria-label', '你的名字'); reach.setAttribute('aria-label', '联系方式');
    const who = el('div', 'who'); who.append(name, reach); const small = el('p', 'small', '名字和联系方式只有整理的人看得到。');
    const body = el('div', 'body'); body.append(pad, lead, row, pick, only, words, who, small, send, say, crowd); panel.append(head, body);
    for (const e of [words, name, reach]) e.addEventListener('keydown', ev => { if (ev.key !== 'Escape') ev.stopPropagation(); });

    function open(k) {
      const c = info(k); i = k; parts = c.kids.map(p => (typeof p === 'number' ? { i: p, l: info(p).label } : { i: null, l: p })); own = [...c.own].map(Number); solid = false; tick.checked = false; pick.hidden = true; brush = -1; before = [];
      was = JSON.stringify([parts.map(p => p.l), own.join('')]); title.textContent = `「${c.label}」该怎么拆？`; words.value = ''; const id = store('我') || {}; name.value = id.名 || ''; reach.value = id.联 || ''; tell('');
      const strokes = c.raw.split('!').length; if (own.length !== strokes) own = Array(strokes).fill(parts.length ? 0 : -1);
      panel.hidden = false; draw(); crowd.textContent = ''; onOpen(true); others(c.label).then(r => r && i === k && opinions(r));
    }
    function shut() { if (panel.hidden) return; panel.hidden = true; i = null; onOpen(false); }
    const tell = (s, more) => { say.textContent = s; if (more) say.append(more); };

    // 大字：一笔一条线。手里拿着一种颜色（brush）时，点到哪笔、划过哪笔，就归那个构件，再点一下还回去；没拿颜色时，点一下换下一个构件
    let brush = -1, trail = null, before = [];
    const bare = () => parts.map((_, n) => n).filter(n => !own.includes(n));      // 还没有笔画的构件
    function tidy() {
      const l = bare(); if (l.length === 1 && own.includes(-1)) { const b = l.pop(); own = own.map(k => (k < 0 ? b : k)); }
      if (l.length && !l.includes(brush)) brush = l[0];
    }
    function draw() {
      const c = info(i), lines = window.Geo.decode(c.raw, '', true).map(l => l.p), P = lines.flat(), X = P.map(p => p[0]), Y = P.map(p => p[1]), x0 = Math.min(...X), y0 = Math.min(...Y), w = Math.max(...X) - x0, h = Math.max(...Y) - y0, k = Math.max(w, h);
      pad.textContent = ''; pad.setAttribute('viewBox', `${x0 - (k * 1.16 - w) / 2} ${y0 - (k * 1.16 - h) / 2} ${k * 1.16} ${k * 1.16}`);
      const show = [], touch = [];
      lines.forEach((p, n) => {
        const d = 'M' + p.map(q => q.map(v => v.toFixed(0)).join(' ')).join('L');
        for (const [list, width] of [[show, 1 / 30], [touch, 1 / 9]]) { const e = document.createElementNS(NS, 'path'); e.setAttribute('d', d); e.setAttribute('stroke-width', (k * width).toFixed(0)); if (list === show) e.style.stroke = solid || !parts.length || own[n] < 0 ? '#e9dfcd' : HUES[own[n] % HUES.length]; else { e.dataset.k = n; e.setAttribute('class', 'touch'); } list.push(e); }
      });
      pad.append(...show, ...touch); pad.classList.toggle('can', !solid && parts.length > 1);
      const b = bare()[0];
      lead.textContent = solid ? '' : !parts.length ? '现在当它不能再拆。能拆的话，加上它的构件。' : parts.length < 2 ? '再加一个构件。' : b !== undefined ? `哪几笔是「${full(parts[b].l)}」？点一点，或者划过去。` : '颜色分错了，点那一笔就换。';
      chips();
    }
    function hit(e) { const t = document.elementFromPoint(e.clientX, e.clientY); return t && t.dataset && t.dataset.k !== undefined && pad.contains(t) ? +t.dataset.k : -1; }
    pad.addEventListener('pointerdown', e => {
      const n = hit(e); if (n < 0 || solid || parts.length < 2) return; e.preventDefault(); pad.setPointerCapture(e.pointerId);
      trail = brush >= 0 && own[n] !== brush ? brush : brush >= 0 && before[n] >= 0 && before[n] !== brush ? before[n] : (own[n] + 1) % parts.length; paint(n);
    });
    const paint = n => { before[n] = own[n]; own[n] = trail; draw(); };
    pad.addEventListener('pointermove', e => { if (trail === null) return; const n = hit(e); if (n >= 0 && own[n] !== trail) paint(n); });
    for (const t of ['pointerup', 'pointercancel']) pad.addEventListener(t, () => { if (trail !== null) { trail = null; const b = brush; tidy(); if (b !== brush) draw(); } });

    // 构件：一片一个，× 去掉，＋ 再加
    function chips() {
      row.textContent = ''; row.hidden = solid; if (solid) { pick.hidden = true; return; }
      parts.forEach((p, n) => {
        const c = el('span', 'chip' + (n === brush ? ' on' : '')), h = el('button', 'hold'), b = el('button', 'cut', '×'); c.style.color = HUES[n % HUES.length]; if (p.i !== null) h.append(svg(p.i)); h.append(el('b', '', full(p.l))); h.setAttribute('aria-pressed', String(n === brush)); h.title = '拿起这种颜色，去点字上的笔画';
        h.addEventListener('click', () => { brush = brush === n ? -1 : n; tidy(); draw(); }); b.setAttribute('aria-label', `去掉 ${full(p.l)}`);
        b.addEventListener('click', () => { parts.splice(n, 1); own = own.map(k => (k === n ? -1 : k > n ? k - 1 : k)); before = []; brush = -1; tidy(); draw(); }); c.append(h, b); row.append(c);
      });
      if (parts.length < LIMIT) { const b = el('button', 'plus', '＋ 构件'); b.setAttribute('aria-expanded', String(!pick.hidden)); b.addEventListener('click', () => { pick.hidden = !pick.hidden; if (!pick.hidden) picker(); b.setAttribute('aria-expanded', String(!pick.hidden)); }); row.append(b); }
    }
    let list = null;
    function picker() {
      if (!list) {
        const f = el('input'), g = el('div', 'grid'); f.placeholder = '打一个字，或在下面挑'; f.maxLength = 8; f.setAttribute('aria-label', '加哪个构件');
        const take = () => { const v = f.value.trim(); if (!v) return; const r = find(v); if (r.list.length) add(r.list[0], info(r.list[0]).label); else if (/^\p{Script=Han}$/u.test(v)) add(null, v); else return; f.value = ''; };
        f.addEventListener('keydown', e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') take(); if (e.key !== 'Escape') e.stopPropagation(); }); f.addEventListener('compositionend', () => setTimeout(take, 0));
        const often = []; for (let k = 0; k < count; k++) if (study.deps.has(k) && info(k).kids.length && info(k).used > 24) often.push(k); often.sort((a, b) => info(b).used - info(a).used);
        for (const [t, l] of [['常见的合体构件', often.slice(0, 48)], ...study.groups]) { g.append(el('h3', '', t)); const box = el('div', 'set'); for (const k of l) { const b = el('button'); b.title = info(k).label; b.setAttribute('aria-label', info(k).label); b.append(svg(k)); b.addEventListener('click', () => add(k, info(k).label)); box.append(b); } g.append(box); }
        pick.append(f, g); list = f;
      }
      if (window.innerWidth > 760) list.focus();
    }
    function add(k, l) { if (parts.length >= LIMIT) return; parts.push({ i: k, l }); pick.hidden = true; brush = -1; tidy(); draw(); }
    tick.addEventListener('change', () => { solid = tick.checked; draw(); });

    send.addEventListener('click', async () => {
      const c = info(i), said = words.value.trim(), l = parts.map(p => p.l), same = !solid && JSON.stringify([l, own.join('')]) === was, whole = solid || !l.length;
      if (same && !said) return tell('还没有改动。换一换构件，点一点笔画，或者写句话。');
      if (!whole && l.length < 2) return tell('至少要两个构件。它要是不能再拆，就勾上面那一格。');
      const sure = !whole && own.every(k => k >= 0) && new Set(own).size === l.length; store('我', { 名: name.value.trim(), 联: reach.value.trim() });
      await mail({ 字: c.label, 形: c.code, 类: '改', 原: c.kids.map(p => (typeof p === 'number' ? info(p).label : p)), 拆: whole ? [] : l, 归: sure ? window.Geo.toBits(c.to, own) : '', 话: said, 名: name.value.trim(), 联: reach.value.trim() });
    });
    async function mail(m) {
      const at = i; send.disabled = true; tell('正在寄……'); const left = await post(m); send.disabled = false; if (i !== at) return;
      if (!left) { tell('收到了，谢谢你。'); others(m.字).then(r => r && i === at && opinions(r)); was = JSON.stringify([parts.map(p => p.l), own.join('')]); words.value = ''; }
      else { const b = el('button', 'link', '存成文件'); b.addEventListener('click', save); tell('还没连上意见箱，先存在这台电脑上了，连上以后自动寄出。也可以', b); }
      if (asking) next(700);
    }
    function save() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([queue.map(m => JSON.stringify(m)).join('\n') + '\n'], { type: 'application/x-ndjson' })); a.download = `校字-${new Date().toISOString().slice(0, 10)}.jsonl`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }

    // 别人怎么看
    function opinions(r) {
      crowd.textContent = ''; if (!r.人) return;
      crowd.append(el('p', '', `${r.人} 个人看过${r.对 ? `，${r.对} 个人说现在这样就对` : ''}${r.改.length ? '。有人这样拆：' : '。'}`));
      for (const o of r.改.slice(0, 4)) { const d = el('div', 'other'), tint = o.归 ? window.Geo.toLines(info(i).to, o.归, own.length) : '', mine = JSON.stringify([o.拆, tint || own.join('')]) === was, b = mine ? el('small', '', '你也这么看') : el('button', 'link', '我也这么看'); d.append(el('span', '', `${o.拆.length ? o.拆.map(full).join(' ＋ ') : '不能再拆'}　${o.人数} 人`), b); b.addEventListener('click', () => { solid = tick.checked = !o.拆.length; parts = o.拆.map(l => { const f = find(l); return { i: l.length <= 2 && f.list.length ? f.list[0] : null, l }; }); own = tint.length === own.length ? [...tint].map(Number) : own.map(() => -1); brush = -1; before = []; draw(); mail({ 字: info(i).label, 形: info(i).code, 类: '改', 原: info(i).kids.map(p => (typeof p === 'number' ? info(p).label : p)), 拆: o.拆, 归: o.归 || '', 话: '', 名: name.value.trim(), 联: reach.value.trim() }); }); crowd.append(d); }
    }

    // ------------------------------------------------------------ 帮忙看看：挑程序最没把握、又比较常用的字来问
    let asking = false, now = null, done = 0, deck = [], timer = 0;
    const line = el('span'), yes = el('button', '', '对'), no = el('button', '', '不对'), skip = el('button', '', '说不准'), stop = el('button', 'x', '×'); stop.setAttribute('aria-label', '不看了'); bar.append(line, yes, no, skip, stop);
    function deal() {
      const l = []; for (let k = 0; k < count; k++) { const c = info(k); if (!study.set.has(k) || !c.kids.length || c.from === 1 || !c.rank || seen.has(c.label)) continue; const gap = c.kids.some(p => typeof p === 'string'); l.push([c.fit + (gap ? 6 : 0) + (c.kids.length > 2 ? 3 : 0) + Math.random() * 9, k]); }
      return l.sort((a, b) => b[0] - a[0]).slice(0, 60).map(q => q[1]);
    }
    function next(wait) { clearTimeout(timer); timer = setTimeout(() => { if (!asking) return; shut(); if (!deck.length) deck = deal(); now = deck.shift(); if (now === undefined) { quiz(false); return; } line.textContent = done ? `已经看了 ${done} 个。这样拆，对吗？` : '这样拆，对吗？'; onShow(now); }, wait || 0); }
    function quiz(on) { if (on === asking) return; asking = on; bar.hidden = !on; onAsk(on); clearTimeout(timer); if (on) { done = 0; deck = deal(); next(); } else now = null; }
    yes.addEventListener('click', () => { const c = info(now); done++; post({ 字: c.label, 形: c.code, 类: '对', 原: c.kids.map(p => (typeof p === 'number' ? info(p).label : p)), 拆: c.kids.map(p => (typeof p === 'number' ? info(p).label : p)), 归: window.Geo.toBits(c.to, c.own), 话: '', 名: '', 联: '' }); next(); });
    no.addEventListener('click', () => { done++; open(now); }); skip.addEventListener('click', () => { seen.add(info(now).label); next(); }); stop.addEventListener('click', () => { quiz(false); onShow(null); });

    setTimeout(() => { if (queue.length) flush(); }, 2500); window.addEventListener('online', flush);
    return { open, shut, quiz, totals, flush, save, get active() { return !panel.hidden; }, get asking() { return asking; }, get left() { return queue.length; }, get at() { return i; }, get now() { return now; }, base: BASE,
      peek: () => ({ parts: parts.map(p => p.l), own: own.join(''), say: say.textContent, lead: lead.textContent }), add, seenCount: () => seen.size };
  }
  window.Mend = Mend;
})();
