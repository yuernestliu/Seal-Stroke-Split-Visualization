/* 汉字宇宙：数据、相近的字、搜索和侧栏。星空怎么画、怎么动在 星空.js。
   数据来自 数据.js（由 构建.py 从 小篆字库/6-分析 生成），几何来自 几何.js。
   拼合演示用的放置公式见 几何.js，与 小篆字库/工具/xzlib.py 的 place_point 完全一致。 */
{
  const U = window.UNIVERSE, G = window.Geo;
  const $ = s => document.querySelector(s);
  const SERIF = getComputedStyle(document.documentElement).getPropertyValue('--serif');
  const panel = $('#panel'), card = $('#card'), tip = $('#tip');
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
  const PART_COLORS = ['#e8553a', '#5b9be6', '#c98f1f', '#2fa583', '#a77be0', '#b9b2a4'];
  const STATUS_ZH = { auto: '程序初稿，待人工核对', draft: '草稿', done: '待复核', reviewed: '已复核' };
  const KIND_ZH = { basic: '基本单元', compound: '合成部件', unknown: '类别未定' };
  const ORIGIN_ZH = { matched: '程序对上', variant: '程序用变体对上', remainder: '程序推定，待核', manual: '人工' };
  const BY_ZH = ['', '拆字', '《说文》'];

  // ---------------------------------------------------------------- 数据整理
  const comps = U.comps.map((c, i) => ({ i, label: c[0], kind: U.kinds[c[1]], uses: c[2], x: c[3], y: c[4],
    forms: c[5], by: c[6], kids: c[7], shown: c[3] !== null }));
  const chars = U.chars.map((c, k) => ({ k, label: c[0], glyph: c[1], status: U.status[c[2]], x: c[3], y: c[4],
    canvas: c[5], depth: c[7], bu: c[8] || '', common: c[9] > 0,
    parts: c[6].map(p => ({ form: p[0], comp: p[1], placed: p[2] !== null,
      pl: { anchorX: p[2], anchorY: p[3], scaleX: p[4], scaleY: p[5], rotationDeg: p[6] }, role: p[7], origin: U.origins[p[8]] })) }));
  const galaxies = new Set(U.galaxies);
  const users = comps.map(() => []), parents = comps.map(() => []);
  const fam = { 声: new Map(), 义: new Map() };
  for (const ch of chars) for (const p of ch.parts) {
    if (!users[p.comp].includes(ch.k)) users[p.comp].push(ch.k);
    if (fam[p.role]) { const m = fam[p.role]; if (!m.has(p.comp)) m.set(p.comp, []); m.get(p.comp).push(ch.k); }
  }
  for (const c of comps) for (const kid of c.kids) if (kid !== c.i && !parents[kid].includes(c.i)) parents[kid].push(c.i);
  const charsByLabel = new Map(), compByLabel = new Map();
  for (const ch of chars) { if (!charsByLabel.has(ch.label)) charsByLabel.set(ch.label, []); charsByLabel.get(ch.label).push(ch.k); }
  for (const c of comps) compByLabel.set(c.label, c.i);
  const formCache = new Map();
  const formCmds = id => { if (!formCache.has(id)) formCache.set(id, U.forms[id] ? G.parse(U.forms[id][1]) : null); return formCache.get(id); };

  // ---------------------------------------------------------------- 相近的字
  // 每个字记成它的部件清单：直接用的部件算 1，再往下拆一层减半。两个字共用的部件越少见，越相近（与文本检索的 TF-IDF 余弦相同）。
  const LEVEL = [1, 0.5, 0.25, 0.12];
  function spread(ci, into, depth = 0, path = []) {
    if (depth >= LEVEL.length || path.includes(ci)) return into;
    into.set(ci, Math.max(into.get(ci) || 0, LEVEL[depth]));
    for (const k of comps[ci].kids) spread(k, into, depth + 1, [...path, ci]);
    return into;
  }
  const vecs = chars.map(c => {
    const v = new Map();
    for (const p of c.parts) spread(p.comp, v);
    const self = compByLabel.get(c.label);                 // 字本身也能作部件：林 与用到「林」的字相近
    if (self !== undefined) v.set(self, 1);
    return v;
  });
  const having = comps.map(() => []);
  vecs.forEach((v, k) => { for (const c of v.keys()) having[c].push(k); });
  const idf = having.map(l => Math.log(1 + chars.length / Math.max(1, l.length)));
  const norm = vecs.map(v => Math.sqrt([...v].reduce((s, [c, w]) => s + (w * idf[c]) ** 2, 0)) || 1);
  function similar(k, limit) {
    const score = new Map();
    for (const [c, w] of vecs[k]) for (const j of having[c]) if (j !== k) score.set(j, (score.get(j) || 0) + w * vecs[j].get(c) * idf[c] ** 2);
    return [...score].map(([j, s]) => ({ k: j, s: s / norm[k] / norm[j] }))
      .sort((a, b) => b.s - a.s || chars[b.k].common - chars[a.k].common || a.k - b.k).slice(0, limit);
  }
  // 两个字主要因为哪个部件相近：返回它是第几个部件，-1 表示因为字本身就是对方的部件
  function sharedPart(k, j) {
    const parts = [...new Set(chars[k].parts.map(p => p.comp))];
    let best = -1, bs = 0;
    const self = compByLabel.get(chars[k].label);
    if (self !== undefined && vecs[j].has(self)) bs = vecs[j].get(self) * idf[self] ** 2 * 1.01;
    parts.forEach((ci, n) => {
      let s = 0;
      for (const [c, w] of spread(ci, new Map())) if (vecs[j].has(c)) s += w * vecs[j].get(c) * idf[c] ** 2;
      if (s > bs) { bs = s; best = n; }
    });
    return best;
  }

  // ---------------------------------------------------------------- 星空
  const related = chars.map(c => c.parts.reduce((s, p) => s + (galaxies.has(p.comp) ? 0 : users[p.comp].length - 1), 0));
  const compNode = new Map(), nodes = [];
  for (const c of comps) if (c.shown) {
    const n = { type: 'comp', i: c.i, label: c.label, x: c.x, y: c.y, big: galaxies.has(c.i), mag: Math.min(1, Math.log1p(c.uses) / Math.log(10)) };
    compNode.set(c.i, n); nodes.push(n);
  }
  const charNode = chars.map(c => {
    const n = { type: 'char', i: c.k, label: c.label, x: c.x, y: c.y, big: false, mag: c.common ? 1 : 0.12 + 0.55 * Math.min(1, Math.log1p(related[c.k]) / Math.log(12)) };
    nodes.push(n); return n;
  });
  const narrow = () => window.innerWidth <= 760;
  const isOpen = () => !panel.classList.contains('empty');
  const sky = window.Sky({
    canvas: $('#sky'), nodes,
    view: () => {
      const W = window.innerWidth, H = window.innerHeight, w = W - (isOpen() && !narrow() ? panel.offsetWidth : 0), h = H - (isOpen() && narrow() ? panel.offsetHeight : 0);
      return { cx: w / 2, cy: h / 2, w, h };
    },
    onPick: n => select({ type: n.type, i: n.i }),
    onHover: showTip,
    onZoom: r => document.body.classList.toggle('zoomed', r > 1.3),
    onEmpty: () => { if (searching()) closeSearch(); else deselect(); },
  });
  new ResizeObserver(() => sky.wake()).observe(panel);
  $('#zin').addEventListener('click', () => sky.zoom(1.6));
  $('#zout').addEventListener('click', () => sky.zoom(1 / 1.6));
  $('#zhome').addEventListener('click', () => { deselect(); sky.fit(); });

  // 选中以后把谁拉过来。返回给侧栏用的说明 [{ label, color, n }]
  function pullChar(c, jump) {
    const list = similar(c.k, sky.capacity());
    const top = list.length ? list[0].s : 1, comp = [...new Set(c.parts.map(p => p.comp))];
    const groups = comp.map((ci, n) => ({ node: compNode.get(ci) || null, color: PART_COLORS[c.parts.findIndex(p => p.comp === ci) % PART_COLORS.length], items: [], ci }));
    const own = { node: null, color: PART_COLORS[5], items: [], ci: null };
    for (const { k, s } of list) { const g = sharedPart(c.k, k); (g < 0 ? own : groups[g]).items.push({ node: charNode[k], close: s / top }); }
    if (own.items.length) groups.push(own);
    sky.focus(charNode[c.k], groups, { stay: jump });
    return groups.filter(g => g.items.length).map(g => {
      if (g.ci === null) return { label: c.label, color: g.color, own: true, n: g.items.length };
      const same = g.items.filter(it => vecs[it.node.i].has(g.ci)).length, below = new Set();     // 其余的字只与它下层的部件相同
      for (const it of g.items) if (!vecs[it.node.i].has(g.ci)) for (const j of spread(g.ci, new Map()).keys()) if (vecs[it.node.i].has(j)) below.add(comps[j].label);
      return { label: comps[g.ci].label, color: g.color, n: same, rest: g.items.length - same, below: [...below] };
    });
  }
  function pullComp(c, jump) {
    if (!c.shown) { sky.release(); return 0; }
    const cap = sky.capacity(), kin = [...new Set([...c.kids, ...parents[c.i]])].filter(j => j !== c.i && comps[j].shown).slice(0, Math.max(6, cap - users[c.i].length));
    const us = users[c.i].slice().sort((a, b) => chars[b].common - chars[a].common || related[b] - related[a]).slice(0, cap - Math.min(kin.length, 12));
    const items = us.map((k, n) => ({ node: charNode[k], close: 1 - n / us.length * 0.75 }));
    const groups = [{ node: null, color: '#d9a441', items }];
    if (kin.length) groups.push({ node: null, color: PART_COLORS[1], items: kin.slice(0, 12).map(j => ({ node: compNode.get(j), close: 0.5 })) });
    sky.focus(compNode.get(c.i), groups.filter(g => g.items.length), { stay: jump });
    return us.length;
  }

  function showTip(n, x, y) {
    if (!n) { tip.hidden = true; return; }
    tip.textContent = '';
    const o = n.type === 'char' ? chars[n.i] : comps[n.i];
    tip.append(el('b', { text: o.label }), n.type === 'char' ? `由 ${o.parts.map(p => comps[p.comp].label).join('、')} 组成` : `部件 · ${o.uses} 个字用到`);
    tip.hidden = false;
    tip.style.left = Math.min(x + 14, window.innerWidth - tip.offsetWidth - 8) + 'px'; tip.style.top = Math.min(y + 14, window.innerHeight - tip.offsetHeight - 8) + 'px';
  }

  // ---------------------------------------------------------------- 搜索
  const q = $('#q'), hits = $('#hits'), box = $('#search'), qopen = $('#qopen');
  const searching = () => box.classList.contains('open');
  function openSearch() { box.classList.add('open'); qopen.setAttribute('aria-expanded', 'true'); q.tabIndex = 0; q.focus(); }
  function closeSearch() { box.classList.remove('open'); qopen.setAttribute('aria-expanded', 'false'); q.tabIndex = -1; q.value = ''; hits.textContent = ''; q.blur(); }
  qopen.addEventListener('click', () => (searching() ? closeSearch() : openSearch()));
  function search() {
    const s = q.value.trim();
    hits.textContent = '';
    if (!s) return [];
    const out = [];
    for (const chr of [...s].slice(0, 6)) {
      for (const k of charsByLabel.get(chr) || []) out.push({ type: 'char', i: k });
      const ci = compByLabel.get(chr);
      if (ci !== undefined) out.push({ type: 'comp', i: ci });
    }
    for (const h of out.slice(0, 8)) {
      const o = h.type === 'char' ? chars[h.i] : comps[h.i];
      const b = el('button', {}, el('b', { text: o.label }), el('span', { text: h.type === 'char' ? '字' : `部件 · ${o.uses} 字` }));
      b.addEventListener('click', () => { closeSearch(); select(h, true); });
      hits.append(b);
    }
    if (!out.length) hits.append(el('span', { class: 'more', text: '这批数据里没有' }));
    return out;
  }
  q.addEventListener('input', search);
  q.addEventListener('keydown', e => {
    if (e.key === 'Enter') { const r = search(); if (r.length) { closeSearch(); select(r[0], true); } }
    if (e.key === 'Escape') closeSearch();
  });
  document.addEventListener('keydown', e => {
    if (e.target === q) return;
    if (e.key === '/') { e.preventDefault(); openSearch(); }
    if (e.key === 'Escape') deselect();
    if (e.key === '+' || e.key === '=') $('#zin').click();
    if (e.key === '-') $('#zout').click();
  });

  // ---------------------------------------------------------------- 侧栏
  function el(tag, attrs = {}, ...kids) {
    const svg = ['svg', 'g', 'path', 'rect', 'text', 'line'].includes(tag);
    const e = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    for (const [a, v] of Object.entries(attrs)) {
      if (a === 'text') e.textContent = v; else if (v !== undefined && v !== null && v !== false) e.setAttribute(a, v);
    }
    for (const c of kids) if (c !== null && c !== undefined) e.append(c);
    return e;
  }
  function chipButton(label, onClick, cls) { const b = el('button', { class: cls || '', text: label }); b.addEventListener('click', onClick); return b; }
  const goChar = k => () => select({ type: 'char', i: k }, true);
  const goComp = i => () => select({ type: 'comp', i }, true);
  function chipList(list, limit, make) {
    const box = el('div', { class: 'chips' });
    for (const x of list.slice(0, limit)) box.append(make(x));
    if (list.length > limit) box.append(el('span', { class: 'more', text: `还有 ${list.length - limit} 个` }));
    return box;
  }

  // jump：从搜索或侧栏跳过去，回到这个字在银河里的本来位置；在星空里直接点，就在它现在的位置展开
  function select(h, jump) {
    const o = h.type === 'char' ? chars[h.i] : comps[h.i];
    tip.hidden = true;
    panel.classList.remove('empty'); document.body.classList.remove('nopanel');
    card.textContent = '';
    if (h.type === 'char') renderChar(o, pullChar(o, jump)); else renderComp(o, pullComp(o, jump));
    panel.scrollTop = 0;
    setHash('#' + (h.type === 'char' ? '字=' : '件=') + encodeURIComponent(o.label));
  }
  function deselect() {
    if (!isOpen()) return;
    panel.classList.add('empty'); document.body.classList.add('nopanel');
    sky.release(); sky.fit(); setHash(location.pathname);
  }
  function setHash(u) { try { history.replaceState(null, '', u); } catch (e) { /* 有的浏览器不许 file:// 页面改地址，忽略 */ } }
  $('#close').addEventListener('click', deselect);

  function renderChar(c, pulled) {
    const placed = c.parts.filter(p => p.placed);
    card.append(el('div', { class: 'head' },
      el('div', { class: 'big', text: c.label }),
      el('div', { class: 'meta' },
        el('span', { class: 'pill ' + c.status, text: STATUS_ZH[c.status] }),
        el('span', { class: 'gid', text: `${c.glyph}　${c.glyph[0] === 'X' ? '小篆' : '說文'}${c.bu ? '‧' + c.bu + '部' : ''}` }))));
    card.append(el('p', { text: `由 ${c.parts.map(p => comps[p.comp].label).join('、')} 组成，往下最多拆 ${c.depth} 层。` }));
    if (pulled.length) {
      card.append(el('ul', { class: 'near' }, ...pulled.map(g => el('li', {}, el('span', { class: 'chip-dot', style: `background:${g.color}` }),
        el('span', {}, ...(g.n ? [g.own ? '含有' : '同有', el('b', { text: `「${g.label}」` }), `的字，拉来 ${g.n} 个`] : []),
          ...(g.rest ? [g.n ? '；' : '', `另有 ${g.rest} 个与「${g.label}」里的`, el('b', { text: `「${g.below.slice(0, 4).join('、')}」` }), '相同'] : []))))));

      card.append(el('p', { class: 'small', text: '离得越近、字越大，就越相近：共用的部件更多，或者更少见。' }));
    }

    card.append(el('h2', { text: '部件模块怎样拼成这个字' }));
    card.append(el('p', { text: '每个部件的写法画在自己的单位框里。放进字时，锚点定位置，横、纵两个拉伸定大小；拉伸为负就是翻转。' }));
    const stage = el('div', { class: 'stage' });
    const asm = assembly(c);
    stage.append(asm.svg);
    card.append(stage);
    const range = el('input', { type: 'range', min: 0, max: 1000, value: 1000, 'aria-label': '拆开与拼合' });
    const btn = el('button', { text: RM.matches ? '拆开' : '再拼一次' });
    card.append(el('div', { class: 'scrub' }, el('span', { text: '拆开' }), range, el('span', { text: '拼合' }), btn));
    range.addEventListener('input', () => { cancelAnimationFrame(asm.raf); asm.set(range.value / 1000); });
    btn.addEventListener('click', () => {
      if (RM.matches) { const t = range.value > 500 ? 0 : 1; range.value = t * 1000; asm.set(t); btn.textContent = t ? '拆开' : '拼合'; return; }
      asm.play(range);
    });
    if (RM.matches) asm.set(1); else asm.play(range);

    const tbody = el('tbody');
    c.parts.forEach((p, j) => {
      const comp = comps[p.comp], col = PART_COLORS[j % PART_COLORS.length];
      const f = v => (v === null || v === undefined) ? '—' : (+v).toFixed(3);
      tbody.append(el('tr', {},
        el('td', {}, el('span', { class: 'chip-dot', style: `background:${col}` }), comp.label + (p.role ? `（${p.role}）` : '')),
        el('td', { text: p.form || '无写法' }),
        el('td', { text: p.placed ? `${f(p.pl.anchorX)}, ${f(p.pl.anchorY)}` : '—' }),
        el('td', { text: p.placed ? `${f(p.pl.scaleX)}, ${f(p.pl.scaleY)}` : '—' }),
        el('td', { class: 'origin-' + p.origin, text: ORIGIN_ZH[p.origin] || '' })));
    });
    card.append(el('div', { class: 'tablewrap' }, el('table', { class: 'params' },
      el('thead', {}, el('tr', {}, ...['部件', '写法', '锚点 x, y', '拉伸 x, y', '来源'].map(t => el('th', { text: t })))), tbody)));
    if (c.parts.some(p => p.origin === 'remainder')) card.append(el('p', { class: 'small', text: '「程序推定」的部件：程序只找到了主部件，剩下的部分按《说文》认作另一个部件，放的是它单独成字时的写法，可能与原字不合。' }));
    if (placed.length < c.parts.length) card.append(el('p', { class: 'small', text: '没有放置框的部件只知道名字，还没在字形上找到位置。' }));

    card.append(el('h2', { text: '一层层拆下去' }));
    card.append(el('p', { class: 'small', text: '红色「拆字」：这一层来自字形上的拆分标注。「《说文》」：还没有拆字记录，暂按《说文》的分析。' }));
    const tree = el('ul', { class: 'tree' });
    const root = el('li', {}, el('span', { class: 'big', style: 'font-size:28px', text: c.label }), el('span', { class: 'by cz', text: '拆字' }));
    root.append(subtree(c.parts.map(p => p.comp), 1, new Set([c.label])));
    tree.append(root);
    card.append(tree);

    card.append(el('h2', { text: '同一个部件连起来的字' }));
    let any = false;
    const seen = new Set();
    for (const p of c.parts) {
      if (!fam[p.role] || seen.has(p.role + p.comp)) continue;
      seen.add(p.role + p.comp);
      const list = fam[p.role].get(p.comp).filter(k => k !== c.k);
      if (!list.length) continue;
      any = true;
      card.append(el('p', { text: `${p.role === '声' ? '同声符' : '同义符'}「${comps[p.comp].label}」，另有 ${list.length} 字` }));
      card.append(chipList(list, p.role === '声' ? 60 : 48, k => chipButton(chars[k].label, goChar(k), 'sm')));
    }
    if (!any) card.append(el('p', { class: 'small', text: '这批数据里没有别的字与它共用声符或义符。' }));
    card.append(foot());
  }

  function subtree(kids, depth, stack) {
    const ul = el('ul');
    for (const ci of kids) {
      const c = comps[ci];
      const kidsOf = c.kids.filter(k => k !== ci);           // 《说文》解析里个别条目指向自己，不画
      const li = el('li', {}, el('span', { class: 'chips', style: 'display:inline-flex' }, chipButton(c.label, goComp(ci))));
      if (kidsOf.length && depth < 8 && !stack.has(c.label)) {
        li.append(el('span', { class: 'by' + (c.by === 1 ? ' cz' : ''), text: BY_ZH[c.by] }));
        li.append(subtree(kidsOf, depth + 1, new Set([...stack, c.label])));
      }
      ul.append(li);
    }
    return ul;
  }

  function renderComp(c, shownN) {
    card.append(el('div', { class: 'head' },
      el('div', { class: 'big', text: c.label }),
      el('div', { class: 'meta' },
        el('span', { class: 'pill', text: KIND_ZH[c.kind] }),
        el('span', { class: 'gid', text: `${users[c.i].length} 个字用到它` + (c.shown ? '' : '（星图上不画，只在层级里出现）') }))));
    if (shownN && shownN < users[c.i].length) card.append(el('p', { class: 'small', text: `星空里先拉来其中 ${shownN} 个：常用的，和关联多的。全部列在下面。` }));
    if (c.forms.length) {
      card.append(el('h2', { text: '写法' }));
      card.append(el('p', { class: 'small', text: '同一个部件可以有几种固定写法：单字形、偏旁形、组合形。红框是标准写法。' }));
      const grid = el('div', { class: 'forms' });
      for (const [id, name, std, st, n] of c.forms) {
        const box = el('div', { class: 'form' + (std ? ' std' : '') });
        const cmds = formCmds(id);
        box.append(cmds ? formSvg(id, cmds) : el('div', { class: 'nogeo', text: '没有字用到，这里不带几何' }));
        box.append(el('div', { class: 't' }, el('b', { text: id }), ` ${name}${std ? ' · 标准' : ''}`));
        box.append(el('div', { class: 't', text: `${U.status[st] === 'auto' ? '程序初稿' : STATUS_ZH[U.status[st]]} · ${n} 字` }));
        grid.append(box);
      }
      card.append(grid);
    }
    card.append(el('h2', { text: '它由什么组成' }));
    const own = c.kids.filter(k => k !== c.i);
    if (own.length) {
      card.append(el('p', { text: `依据：${BY_ZH[c.by]}` }));
      card.append(chipList(own, 40, ci => chipButton(comps[ci].label, goComp(ci))));
    } else card.append(el('p', { class: 'small', text: c.kind === 'basic' ? '基本单元，不再往下拆。' : '还没有它的拆分记录。' }));
    if (parents[c.i].length) {
      card.append(el('h2', { text: '哪些部件里有它' }));
      card.append(chipList(parents[c.i], 60, ci => chipButton(comps[ci].label, goComp(ci), 'sm')));
    }
    if (users[c.i].length) {
      card.append(el('h2', { text: '用到它的字' }));
      card.append(chipList(users[c.i], 160, k => chipButton(chars[k].label, goChar(k), 'sm')));
    }
    card.append(foot());
  }

  function foot() {
    return el('div', { class: 'foot' }, el('p', { class: 'small',
      text: `数据：《说文》十个部 ${chars.length} 字、${comps.filter(c => c.shown).length} 个部件的程序初稿（2026-12-16 跑批），全部待人工核对。由 网页/汉字宇宙/构建.py 于 ${U.built} 从 小篆字库/6-分析 生成。` }));
  }

  function formSvg(id, cmds) {
    const a = U.forms[id][0], H = 100, W = Math.max(10, 100 * a), sw = 7;
    const svg = el('svg', { viewBox: `${-sw} ${-sw} ${W + 2 * sw} ${H + 2 * sw}`, role: 'img', 'aria-label': `写法 ${id}` });
    svg.append(el('rect', { x: 0, y: 0, width: W, height: H, fill: 'none', stroke: '#2a2d34', 'stroke-dasharray': '3 3' }));
    svg.append(el('path', { d: G.toD(G.placed(cmds, { anchorX: 0, anchorY: 0, scaleX: 1, scaleY: 1 }, W, H)), fill: 'none',
      stroke: '#efe8da', 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    return svg;
  }

  // 拼合演示：每个部件从左边的「模块盘」里的单位框，移到并拉伸到它在字里的框
  function assembly(c) {
    const [W, H] = c.canvas, sw = Math.max(W, H) / 16;
    const parts = c.parts.map((p, j) => ({ ...p, j })).filter(p => p.placed);
    const n = Math.max(1, parts.length), TW = 0.62 * W, gap = 0.16 * W, pad = sw * 1.2;
    const svg = el('svg', { viewBox: `${-gap - TW - pad} ${-pad} ${TW + gap + W + 2 * pad} ${H + 2 * pad}`, role: 'img',
      'aria-label': `${c.label} 由 ${parts.map(p => comps[p.comp].label).join('、')} 拼成` });
    svg.append(el('rect', { x: 0, y: 0, width: W, height: H, fill: 'rgba(239,232,218,0.03)', stroke: '#2a2d34', 'stroke-width': 0.6 }));
    svg.append(el('rect', { x: -gap - TW, y: 0, width: TW, height: H, fill: 'none', stroke: '#1f2228', 'stroke-width': 0.6, 'stroke-dasharray': '2 2' }));
    const items = parts.map((p, idx) => {
      const col = PART_COLORS[p.j % PART_COLORS.length];
      const cmds = p.form ? formCmds(p.form) : null;
      const a = cmds ? U.forms[p.form][0] : Math.abs(p.pl.scaleX * W) / Math.max(1e-6, Math.abs(p.pl.scaleY * H));
      let hs = H / n * 0.74, ws = hs * a;
      if (ws > TW * 0.92) { ws = TW * 0.92; hs = ws / a; }
      const yc = H * (idx + 0.5) / n;
      const start = { anchorX: (-gap - TW + (TW - ws) / 2) / W, anchorY: (H - (yc + hs / 2)) / H, scaleX: ws / W, scaleY: hs / H, rotationDeg: 0 };
      const tb = G.box(p.pl, W, H);
      svg.append(el('rect', { x: tb.x0, y: tb.y0, width: tb.x1 - tb.x0, height: tb.y1 - tb.y0, fill: 'none', stroke: col, 'stroke-opacity': 0.45, 'stroke-width': 0.5, 'stroke-dasharray': '1.5 1.5' }));
      const sb = G.box(start, W, H);
      svg.append(el('rect', { x: sb.x0, y: sb.y0, width: sb.x1 - sb.x0, height: sb.y1 - sb.y0, fill: 'none', stroke: '#2a2d34', 'stroke-width': 0.5, 'stroke-dasharray': '1.5 1.5' }));
      const box = el('rect', { fill: 'none', stroke: col, 'stroke-width': 0.6 });
      const path = el('path', { fill: 'none', stroke: col, 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
      const label = el('text', { fill: col, 'font-size': Math.max(W, H) / 11, 'font-family': SERIF, text: comps[p.comp].label + (cmds ? '' : '·无写法') });
      svg.append(box, path, label);
      return { start, end: p.pl, cmds, box, path, label, idx };
    });
    const set = T => {
      const span = 0.22, dur = Math.max(0.3, 1 - span * (n - 1));
      for (const it of items) {
        const u = Math.max(0, Math.min(1, (T - it.idx * span) / dur));
        const e = u < .5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
        const pl = G.lerp(it.start, it.end, e);
        const b = G.box(pl, W, H);
        it.box.setAttribute('x', b.x0); it.box.setAttribute('y', b.y0);
        it.box.setAttribute('width', Math.max(0.01, b.x1 - b.x0)); it.box.setAttribute('height', Math.max(0.01, b.y1 - b.y0));
        it.box.setAttribute('stroke-opacity', 1 - e * 0.75);
        if (it.cmds) it.path.setAttribute('d', G.toD(G.placed(it.cmds, pl, W, H)));
        it.label.setAttribute('x', b.x0); it.label.setAttribute('y', b.y0 - sw * 0.5);
        it.label.setAttribute('opacity', 1 - e);
      }
    };
    const api = { svg, set, raf: 0 };
    api.play = range => {
      cancelAnimationFrame(api.raf);
      const t0 = performance.now(), D = 2000;
      const step = now => {
        const T = Math.min(1, (now - t0 - 250) / D);
        set(Math.max(0, T)); range.value = Math.max(0, T) * 1000;
        if (T < 1) api.raf = requestAnimationFrame(step);
      };
      set(0); range.value = 0;
      api.raf = requestAnimationFrame(step);
    };
    set(1);
    return api;
  }

  // ---------------------------------------------------------------- 启动
  const m = decodeURIComponent(location.hash.slice(1)).match(/^(字|件)=(.+)$/);
  document.body.classList.add('nopanel');
  if (m && m[1] === '字' && charsByLabel.has(m[2])) select({ type: 'char', i: charsByLabel.get(m[2])[0] }, true);
  else if (m && m[1] === '件' && compByLabel.has(m[2])) select({ type: 'comp', i: compByLabel.get(m[2]) }, true);
}
