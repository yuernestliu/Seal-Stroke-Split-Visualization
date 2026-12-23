/* 汉字宇宙：数据、相近的字、搜索、侧栏，以及把音乐和星空连起来。星空怎么动在 星空.js，怎么画在 银河.js。
   数据来自 数据.js（由 构建.py 从 小篆字库/6-分析 生成），几何来自 几何.js。
   拼合演示用的放置公式见 几何.js，与 小篆字库/工具/xzlib.py 的 place_point 完全一致。 */
{
  const U = window.UNIVERSE, G = window.Geo;
  const $ = s => document.querySelector(s);
  const panel = $('#panel'), card = $('#card'), tip = $('#tip');
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)');
  const PART_COLORS = ['#ff7d5e', '#7db5f5', '#e8b550', '#66c8a4', '#b898ee', '#cfc6b6'];   // 朱砂、石青、赭石、石绿、藤紫、灰
  const LINE = 1 / 68;                                     // 侧栏里笔画的粗细：字长边的几分之一（《说文》原图约 1/20）
  const STATUS_ZH = { auto: '程序初稿，待人工核对', draft: '草稿', done: '待复核', reviewed: '已复核' };
  const KIND_ZH = { basic: '基本单元', compound: '合成部件', unknown: '类别未定' };
  const ORIGIN_ZH = { matched: '程序对上', variant: '程序用变体对上', remainder: '程序推定，待核', manual: '人工' };
  const BY_ZH = ['', '拆字', '《说文》'];

  // ---------------------------------------------------------------- 数据整理
  const comps = U.comps.map((c, i) => ({ i, label: c[0], kind: U.kinds[c[1]], uses: c[2], x: c[3], y: c[4],
    forms: c[5], by: c[6], kids: c[7], shown: c[3] !== null }));
  const chars = U.chars.map((c, k) => ({ k, label: c[0], glyph: c[1], status: U.status[c[2]], x: c[3], y: c[4],
    canvas: c[5], depth: c[7], bu: c[8] || '', common: c[9] > 0, drawable: c[10] === 1,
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

  // 星空里写的小篆：字由各部件的写法拼成，部件用它的标准写法。只在第一次用到时算
  const UNIT = { anchorX: 0, anchorY: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 }, seals = new Map();
  const standard = c => { const f = c.forms.find(f => f[2] && U.forms[f[0]]) || c.forms.find(f => U.forms[f[0]]); return f ? f[0] : null; };
  function seal(type, i) {
    const key = type + i;
    if (!seals.has(key)) {
      let s = null;
      if (type === 'char') { const c = chars[i]; s = G.strokes(c.parts.map((p, j) => ({ cmds: formCmds(p.form), pl: p.pl, part: j })), c.canvas[0], c.canvas[1]); }
      else { const id = standard(comps[i]); if (id) s = G.strokes([{ cmds: formCmds(id), pl: UNIT, part: 0 }], U.forms[id][0], 1); }
      seals.set(key, s);
    }
    return seals.get(key);
  }

  // ---------------------------------------------------------------- 相近的字
  // 每个字记成它的部件清单：直接用的部件算 1，再往下拆一层减半。两个字共用的部件越少见，越相近（与文本检索的 TF-IDF 余弦相同）。
  // 只能拉来几十个，所以还画不出小篆的字稍稍往后排。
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
    const rank = x => x.s * (chars[x.k].drawable ? 1 : 0.85);
    return [...score].map(([j, s]) => ({ k: j, s: s / norm[k] / norm[j] }))
      .sort((a, b) => rank(b) - rank(a) || chars[b.k].common - chars[a.k].common || a.k - b.k).slice(0, limit);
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

  // 字 k 的第几个部件里有 ci（或与 ci 共用下层的部件）：拉过来以后给它染色
  function partWith(k, ci) {
    const want = spread(ci, new Map());
    let best = -1, bs = 0;
    chars[k].parts.forEach((p, j) => {
      let s = 0;
      for (const [c, w] of spread(p.comp, new Map())) if (want.has(c)) s += w * want.get(c) * idf[c] ** 2;
      if (s > bs) { bs = s; best = j; }
    });
    return best;
  }

  // ---------------------------------------------------------------- 星空
  const related = chars.map(c => c.parts.reduce((s, p) => s + (galaxies.has(p.comp) ? 0 : users[p.comp].length - 1), 0));
  const compNode = new Map(), nodes = [];
  for (const c of comps) if (c.shown) {
    const n = { type: 'comp', i: c.i, label: c.label, x: c.x, y: c.y, big: galaxies.has(c.i), drawable: !!standard(c), mag: Math.min(1, Math.log1p(c.uses) / Math.log(10)) };
    compNode.set(c.i, n); nodes.push(n);
  }
  const charNode = chars.map(c => {
    const n = { type: 'char', i: c.k, label: c.label, x: c.x, y: c.y, big: false, drawable: c.drawable, mag: c.common ? 1 : 0.12 + 0.55 * Math.min(1, Math.log1p(related[c.k]) / Math.log(12)) };
    nodes.push(n); return n;
  });
  const narrow = () => window.innerWidth <= 760;
  const isOpen = () => !panel.classList.contains('empty');
  const link = decodeURIComponent(location.hash.slice(1)).match(/^(字|件)=(.+)$/);
  const sky = window.Sky({
    canvas: $('#sky'), ink: $('#ink'), nodes, river: U.river, intro: !link,
    glyph: n => seal(n.type, n.i),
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

  // 每响一个音，沿河相应的位置就有一颗星亮起来，把自己写成小篆：低音在上游，高音在下游
  const music = window.Music({ button: $('#music'), onNote: (u, v) => sky.glint(0.06 + 0.88 * u, 0.6 + 0.6 * v) });

  // 放着不动，界面就淡去，只剩星空
  let rest = 0;
  const stir = () => { document.body.classList.remove('idle'); clearTimeout(rest); rest = setTimeout(() => { if (!isOpen() && !searching()) document.body.classList.add('idle'); }, 14000); };
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown']) window.addEventListener(type, stir, { passive: true });
  stir();
  $('#zin').addEventListener('click', () => sky.zoom(1.6));
  $('#zout').addEventListener('click', () => sky.zoom(1 / 1.6));
  $('#zhome').addEventListener('click', () => { deselect(); sky.fit(); });

  const rgb = hex => [1, 3, 5].map(i => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));   // 与 星空.js 的 light 相同

  // 选中以后把谁拉过来。返回给侧栏用的说明 [{ label, color, n }]
  function pullChar(c, jump) {
    const list = similar(c.k, sky.capacity());
    const top = list.reduce((m, x) => Math.max(m, x.s), 0) || 1, comp = [...new Set(c.parts.map(p => p.comp))];
    const groups = comp.map((ci, n) => ({ node: compNode.get(ci) || null, color: PART_COLORS[c.parts.findIndex(p => p.comp === ci) % PART_COLORS.length], items: [], ci }));
    const own = { node: null, color: PART_COLORS[5], items: [], ci: null };
    const self = compByLabel.get(c.label);
    for (const { k, s } of list) { const g = sharedPart(c.k, k); (g < 0 ? own : groups[g]).items.push({ node: charNode[k], close: s / top, part: partWith(k, g < 0 ? self : comp[g]) }); }
    if (own.items.length) groups.push(own);
    sky.focus(charNode[c.k], groups, { stay: jump, paint: c.parts.map((p, j) => rgb(PART_COLORS[j % PART_COLORS.length])) });
    return groups.filter(g => g.items.length).map(g => {
      if (g.ci === null) return { label: c.label, color: g.color, own: true, n: g.items.length };
      const same = g.items.filter(it => vecs[it.node.i].has(g.ci)).length, below = new Set();     // 其余的字只与它下层的部件相同
      for (const it of g.items) if (!vecs[it.node.i].has(g.ci)) for (const j of spread(g.ci, new Map()).keys()) if (vecs[it.node.i].has(j)) below.add(comps[j].label);
      return { label: comps[g.ci].label, color: g.color, n: same, rest: g.items.length - same, below: [...below] };
    });
  }
  function pullComp(c, jump) {
    if (!c.shown) { sky.release(); return null; }
    const cap = sky.capacity(), kin = [...new Set([...c.kids, ...parents[c.i]])].filter(j => j !== c.i && comps[j].shown).slice(0, Math.max(6, cap - users[c.i].length));
    const us = users[c.i].slice().sort((a, b) => chars[b].common - chars[a].common || chars[b].drawable - chars[a].drawable || related[b] - related[a]).slice(0, cap - Math.min(kin.length, 12));
    const items = us.map((k, n) => ({ node: charNode[k], close: 1 - n / us.length * 0.75, part: chars[k].parts.findIndex(p => p.comp === c.i) }));
    const groups = [{ node: null, color: PART_COLORS[2], items }];
    if (kin.length) groups.push({ node: null, color: PART_COLORS[1], items: kin.slice(0, 12).map(j => ({ node: compNode.get(j), close: 0.5, part: 0 })) });      // 组成它的、里面有它的部件
    sky.focus(compNode.get(c.i), groups.filter(g => g.items.length), { stay: jump });
    return { chars: us.length, comps: Math.min(kin.length, 12) };
  }

  function showTip(n, x, y) {
    if (!n) { tip.hidden = true; return; }
    tip.textContent = '';
    const o = n.type === 'char' ? chars[n.i] : comps[n.i];
    if (n.on < 0.5 && n.drawable) tip.append(sealSvg(n.type, n.i));
    tip.append(el('b', { text: o.label }), n.type === 'char' ? `由 ${o.parts.map(p => comps[p.comp].label).join('、')} 组成` : '部件 · ' + (o.uses ? `${o.uses} 个字用到` : '没有字直接用它'));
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
      const b = el('button', {}, el('b', { text: o.label }), el('span', { text: h.type === 'char' ? '字' : o.uses ? `部件 · ${o.uses} 字` : '部件' }));
      b.addEventListener('click', () => { closeSearch(); select(h, true); });
      hits.append(b);
    }
    if (!out.length) hits.append(el('span', { class: 'more', text: '这批数据里没有' }));
    return out;
  }
  q.addEventListener('input', search);
  q.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;          // 输入法正在组字，这个回车是给它的
    if (e.key === 'Enter') { const r = search(); if (r.length) { closeSearch(); select(r[0], true); } }
    if (e.key === 'Escape') closeSearch();
  });
  document.addEventListener('keydown', e => {
    if (e.target === q || e.ctrlKey || e.metaKey || e.altKey) return;
    // 用 e.code 认键位：开着中文输入法时，按 / 得到的可能是「、」
    if (e.key === '/' || e.code === 'Slash') { e.preventDefault(); openSearch(); }
    if (e.key === 'Escape') deselect();
    if (e.key === '+' || e.key === '=') $('#zin').click();
    if (e.key === '-') $('#zout').click();
    if (e.code === 'KeyM' && !e.repeat) music.toggle();
  });

  // ---------------------------------------------------------------- 侧栏
  function el(tag, attrs = {}, ...kids) {
    const svg = ['svg', 'g', 'path', 'rect', 'circle', 'text', 'line'].includes(tag);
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
    const star = h.type === 'char' ? charNode[h.i] : compNode.get(h.i);
    if (star) music.chime(star.u);
    panel.classList.remove('empty'); document.body.classList.remove('nopanel'); document.body.classList.add('met');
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

  const ROLE_ZH = { 声: '声符', 义: '义符' };
  const title = (label, sub, code, pill) => el('div', { class: 'head' }, el('div', { class: 'big', text: label }),
    el('div', { class: 'meta' }, el('span', { class: 'sub', text: sub }), el('span', { class: 'gid', text: code }), pill || null));
  const dot = color => el('span', { class: 'dot', style: `background:${color}` });
  const fold = (name, ...kids) => el('details', { class: 'fold' }, el('summary', { text: name }), ...kids);

  function renderChar(c, pulled) {
    const asm = assembly(c);
    card.append(title(c.label, (c.glyph[0] === 'X' ? '小篆' : '《说文》') + (c.bu ? c.bu + '部' : ''), c.glyph, el('span', { class: 'pill ' + c.status, text: STATUS_ZH[c.status] })));
    const range = el('input', { type: 'range', min: 0, max: 1000, value: 1000, 'aria-label': '拆开与拼合' });
    const again = el('button', { class: 'again', title: '再拼一次', 'aria-label': '再拼一次' });
    again.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12a7 7 0 1 1-2.2-5.1"/><path d="M19.4 3.6v4h-4"/></svg>';
    card.append(el('div', { class: 'stage' }, asm.svg), el('div', { class: 'scrub' }, el('span', { text: '拆开' }), range, el('span', { text: '拼合' }), again));
    range.addEventListener('input', () => { cancelAnimationFrame(asm.raf); asm.write(1); asm.set(range.value / 1000); });
    again.addEventListener('click', () => {
      if (RM.matches) { const t = range.value > 500 ? 0 : 1; range.value = t * 1000; asm.set(t); return; }
      asm.play(range);
    });
    if (RM.matches) asm.set(1); else asm.play(range);

    const shown = new Set();
    card.append(el('div', { class: 'parts' }, ...c.parts.map((p, j) => {
      if (shown.has(p.comp + p.role)) return null;
      shown.add(p.comp + p.role);
      const b = el('button', { style: `--c:${PART_COLORS[j % PART_COLORS.length]}`, title: `看部件「${comps[p.comp].label}」` }, el('b', { text: comps[p.comp].label }), ROLE_ZH[p.role] ? el('span', { text: ROLE_ZH[p.role] }) : null);
      b.addEventListener('click', goComp(p.comp));
      return b;
    })));

    if (pulled.length) {
      card.append(el('h2', { text: '拉到身边的字' }));
      card.append(el('ul', { class: 'near' }, ...pulled.map(g => el('li', {}, dot(g.color),
        el('span', {}, ...(g.n ? [`${g.n} 个${g.own ? '含有' : '同有'}`, el('b', { text: `「${g.label}」` })] : []),
          ...(g.rest ? [g.n ? `，另 ${g.rest} 个同有它里面的` : `${g.rest} 个同有「${g.label}」里面的`, el('b', { text: `「${g.below.slice(0, 4).join('、')}」` })] : []))))));
      card.append(el('p', { class: 'small', text: '共用的部件染成同一种颜色。离得越近、字越大，就越相近。' }));
    }

    card.append(el('h2', { text: '一层层拆下去' }));
    const tree = el('ul', { class: 'tree' });
    const root = el('li', {}, el('span', { class: 'self', text: c.label }), el('span', { class: 'by cz', text: '拆字' }));
    root.append(subtree(c.parts.map(p => p.comp), 1, new Set([c.label])));
    tree.append(root);
    card.append(tree);

    const seen = new Set(), fams = [];
    for (const p of c.parts) {
      if (!fam[p.role] || seen.has(p.role + p.comp)) continue;
      seen.add(p.role + p.comp);
      const list = fam[p.role].get(p.comp).filter(k => k !== c.k);
      if (list.length) fams.push([p.role, p.comp, list]);
    }
    fams.sort((a, b) => a[2].length - b[2].length);           // 声符的字族小而紧，放前面
    for (const [role, ci, list] of fams) {
      card.append(el('h2', {}, `${role === '声' ? '同声符' : '同义符'}「${comps[ci].label}」`, el('small', { text: `另有 ${list.length} 字` })));
      card.append(chipList(list, role === '声' ? 60 : 36, k => chipButton(chars[k].label, goChar(k), 'sm')));
    }

    const f = v => (v === null || v === undefined) ? '—' : (+v).toFixed(3), tbody = el('tbody');
    c.parts.forEach((p, j) => tbody.append(el('tr', {},
      el('td', {}, dot(PART_COLORS[j % PART_COLORS.length]), comps[p.comp].label),
      el('td', { text: p.form || '无写法' }),
      el('td', { text: p.placed ? `${f(p.pl.anchorX)}, ${f(p.pl.anchorY)}` : '—' }),
      el('td', { text: p.placed ? `${f(p.pl.scaleX)}, ${f(p.pl.scaleY)}` : '—' }),
      el('td', { class: 'origin-' + p.origin, text: ORIGIN_ZH[p.origin] || '' }))));
    card.append(fold('怎样拼成：锚点与拉伸',
      el('p', { class: 'small', text: '每个部件的写法画在自己的单位框里。放进字时，锚点（框左下角的小点）定位置，横、纵两个拉伸定大小；拉伸为负就是翻转。' }),
      el('div', { class: 'tablewrap' }, el('table', { class: 'params' }, el('thead', {}, el('tr', {}, ...['部件', '写法', '锚点 x, y', '拉伸 x, y', '来源'].map(t => el('th', { text: t })))), tbody)),
      c.parts.some(p => p.origin === 'remainder') ? el('p', { class: 'small', text: '「程序推定」的部件：程序只找到了主部件，剩下的部分按《说文》认作另一个部件，放的是它单独成字时的写法，可能与原字不合。' }) : null,
      c.parts.some(p => !p.placed) ? el('p', { class: 'small', text: '没有放置框的部件只知道名字，还没在字形上找到位置。' }) : null,
      el('p', { class: 'small', text: '拆字层级里，红色「拆字」来自字形上的拆分标注；「《说文》」表示还没有拆字记录，暂按《说文》的分析。' })));
    card.append(foot());
  }

  function subtree(kids, depth, stack) {
    const ul = el('ul');
    for (const ci of kids) {
      const c = comps[ci];
      const kidsOf = c.kids.filter(k => k !== ci);           // 《说文》解析里个别条目指向自己，不画
      const li = el('li', {}, chipButton(c.label, goComp(ci), 'leaf'));
      if (kidsOf.length && depth < 8 && !stack.has(c.label)) {
        li.append(el('span', { class: 'by' + (c.by === 1 ? ' cz' : ''), text: BY_ZH[c.by] }));
        li.append(subtree(kidsOf, depth + 1, new Set([...stack, c.label])));
      }
      ul.append(li);
    }
    return ul;
  }

  function renderComp(c, pulled) {
    card.append(title(c.label, KIND_ZH[c.kind], users[c.i].length ? `${users[c.i].length} 个字用到它` : '没有字直接用它'));
    const main = standard(c);
    if (main) card.append(el('div', { class: 'stage' }, formSvg(main, formCmds(main), true)));
    if (pulled && pulled.chars + pulled.comps) {
      const all = users[c.i].length, line = (color, text) => el('li', {}, dot(color), el('span', { text }));
      card.append(el('h2', { text: '拉到身边的字' }), el('ul', { class: 'near' },
        pulled.chars ? line(PART_COLORS[2], pulled.chars < all ? `用到它的字，先拉来 ${pulled.chars} 个，共 ${all} 个` : `用到它的 ${all} 个字`) : null,
        pulled.comps ? line(PART_COLORS[1], `${pulled.comps} 个部件：组成它的，或里面有它的`) : null));
    }
    if (!c.shown) card.append(el('p', { class: 'small', text: '它只在拆字层级里出现，星图上不画。' }));
    if (c.forms.length > 1 || (c.forms.length && !main)) {
      card.append(el('h2', {}, '写法', el('small', { text: `${c.forms.length} 种，画出的是标准写法` })));
      const grid = el('div', { class: 'forms' });
      for (const [id, name, std, st, n] of c.forms) {
        const cmds = formCmds(id);
        grid.append(el('div', { class: 'form' + (std ? ' std' : '') }, cmds ? formSvg(id, cmds) : el('div', { class: 'nogeo', text: '没有字用到，这里不带几何' }),
          el('div', { class: 't' }, el('b', { text: name + (std ? ' · 标准' : '') }), ` ${id}`), el('div', { class: 't', text: `${n} 字 · ${U.status[st] === 'auto' ? '程序初稿' : STATUS_ZH[U.status[st]]}` })));
      }
      card.append(grid);
    }
    const own = c.kids.filter(k => k !== c.i);
    card.append(el('h2', {}, '它由什么组成', own.length ? el('small', { text: `依据：${BY_ZH[c.by]}` }) : null));
    if (own.length) card.append(chipList(own, 40, ci => chipButton(comps[ci].label, goComp(ci))));
    else card.append(el('p', { class: 'small', text: c.kind === 'basic' ? '基本单元，不再往下拆。' : '还没有它的拆分记录。' }));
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
    return el('p', { class: 'foot small', text: `《说文》十个部，${chars.length} 字、${comps.filter(c => c.shown).length} 个部件。数据是 2026-12-16 跑批的程序初稿，全部待人工核对；由 小篆字库/6-分析 导出，${U.built} 更新。` });
  }

  function formSvg(id, cmds, large) {
    const a = U.forms[id][0], H = 100, W = Math.max(10, 100 * a), pad = large ? 12 : 8, VW = large ? (H + 2 * pad) * 1.42 : W + 2 * pad;
    const svg = el('svg', { viewBox: `${(W - VW) / 2} ${-pad} ${VW} ${H + 2 * pad}`, role: 'img', 'aria-label': `写法 ${id}` });
    svg.append(el('rect', { x: 0, y: 0, width: W, height: H, class: 'unit' }));
    svg.append(el('path', { class: 'stroke', d: G.toD(G.placed(cmds, UNIT, W, H)), stroke: large ? '#ffd9a6' : '#efe8da', 'stroke-width': large ? 100 * LINE : 3 }));
    return svg;
  }

  // 提示框里的小篆
  function sealSvg(type, i) {
    const g = seal(type, i), svg = el('svg', { viewBox: '-0.56 -0.56 1.12 1.12', class: 'mini', 'aria-hidden': 'true' });
    let d = '';
    for (let j = 0; j < g.length; j += 8) d += (g[j + 4] === 0 ? `M${g[j].toFixed(3)} ${g[j + 1].toFixed(3)}` : '') + `L${g[j + 2].toFixed(3)} ${g[j + 3].toFixed(3)}`;
    svg.append(el('path', { d, class: 'stroke', stroke: type === 'comp' ? '#ffd9a6' : '#f6eddc', 'stroke-width': 0.034 }));
    return svg;
  }

  /* 拼合演示。拆开时，每个部件的写法在自己的单位框里一字排开；拼合时各自移到、拉伸到它在字里的框。
     拼好的字居中；框左下角的小点是锚点。 */
  function assembly(c) {
    const [W, H] = c.canvas, S = Math.max(W, H), VH = S * 1.26, VW = VH * 1.42, X0 = (W - VW) / 2, Y0 = (H - VH) / 2;
    const parts = c.parts.map((p, j) => ({ ...p, j })).filter(p => p.placed), n = Math.max(1, parts.length);
    const mid = p => { const b = G.box(p.pl, W, H); return b.x0 + b.x1 + (b.y0 + b.y1) * 0.2; };
    parts.sort((a, b) => mid(a) - mid(b));                    // 排开的次序跟着它们在字里的左右，移动时不交叉
    const svg = el('svg', { viewBox: `${X0} ${Y0} ${VW} ${VH}`, role: 'img', 'aria-label': `${c.label} 由 ${parts.map(p => comps[p.comp].label).join('、')} 拼成` });
    const items = parts.map((p, i) => {
      const col = PART_COLORS[p.j % PART_COLORS.length], cmds = p.form ? formCmds(p.form) : null;
      const a = cmds ? U.forms[p.form][0] : Math.abs(p.pl.scaleX * W) / Math.max(1e-6, Math.abs(p.pl.scaleY * H));
      const slot = VW / n;
      let hs = S * 0.62, ws = hs * a;
      if (ws > slot * 0.7) { ws = slot * 0.7; hs = ws / a; }
      const start = { anchorX: (X0 + slot * (i + 0.5) - ws / 2) / W, anchorY: (H / 2 - hs / 2) / H, scaleX: ws / W, scaleY: hs / H, rotationDeg: 0 };
      const box = el('rect', { class: 'unit', stroke: col }), pin = el('circle', { r: S * 0.013, fill: col });
      const path = el('path', { class: 'stroke', stroke: col, 'stroke-width': S * LINE, pathLength: 1 });
      const label = el('text', { fill: col, 'font-size': S / 13, 'text-anchor': 'middle', text: comps[p.comp].label + (cmds ? '' : '·无写法') });
      svg.append(box, pin, path, label);
      return { start, end: p.pl, cmds, box, pin, path, label, i };
    });
    const set = T => {
      const span = 0.18, dur = Math.max(0.3, 1 - span * (n - 1));
      for (const it of items) {
        const u = Math.max(0, Math.min(1, (T - it.i * span) / dur)), e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
        const pl = G.lerp(it.start, it.end, e), b = G.box(pl, W, H), [px, py] = G.placePoint(0, 0, pl, W, H);
        it.box.setAttribute('x', b.x0); it.box.setAttribute('y', b.y0);
        it.box.setAttribute('width', Math.max(0.01, b.x1 - b.x0)); it.box.setAttribute('height', Math.max(0.01, b.y1 - b.y0));
        it.box.setAttribute('stroke-opacity', 0.5 - e * 0.32);
        it.pin.setAttribute('cx', px); it.pin.setAttribute('cy', py); it.pin.setAttribute('opacity', 0.9 - e * 0.55);
        if (it.cmds) it.path.setAttribute('d', G.toD(G.placed(it.cmds, pl, W, H)));
        it.label.setAttribute('x', (b.x0 + b.x1) / 2); it.label.setAttribute('y', b.y1 + S * 0.115); it.label.setAttribute('opacity', 1 - e);
      }
    };
    const write = w => { for (const it of items) { if (w >= 1) it.path.removeAttribute('stroke-dasharray'); else { it.path.setAttribute('stroke-dasharray', '1 1'); it.path.setAttribute('stroke-dashoffset', 1 - w); } } };
    const api = { svg, set, write, raf: 0 };
    api.play = range => {                                     // 先在单位框里写出来，再拼到一起
      cancelAnimationFrame(api.raf);
      const t0 = performance.now(), A = 750, B = 1900;
      const step = now => {
        const t = now - t0 - 150, w = Math.max(0, Math.min(1, t / A)), T = Math.max(0, Math.min(1, (t - A) / B));
        write(w * w * 0.6 + w * 0.4); set(T); range.value = T * 1000;
        if (T < 1) api.raf = requestAnimationFrame(step);
      };
      write(0.001); set(0); range.value = 0;
      api.raf = requestAnimationFrame(step);
    };
    set(1);
    return api;
  }

  // ---------------------------------------------------------------- 启动
  document.body.classList.add('nopanel');
  if (link && link[1] === '字' && charsByLabel.has(link[2])) select({ type: 'char', i: charsByLabel.get(link[2])[0] }, true);
  else if (link && link[1] === '件' && compByLabel.has(link[2])) select({ type: 'comp', i: compByLabel.get(link[2]) }, true);
}
