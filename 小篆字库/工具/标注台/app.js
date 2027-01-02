/* 小篆字库 · 标注台（前端）
   放置公式与 工具/xzlib.py 的 place_point 相同：
     P = A + R(rotationDeg)·(u·scaleX·W, v·scaleY·H)，A = (anchorX·W, anchorY·H)，左下为原点、Y 向上；
     画到屏幕上时再换成 Y 向下：y_svg = H − P.y。
   scaleX / scaleY 为负表示左右 / 上下翻转。 */
{
  const $ = s => document.querySelector(s);
  const NS = 'http://www.w3.org/2000/svg';
  const PALETTE = ['#d8341e', '#2463a8', '#c98a00', '#1f8a4c', '#7b3fa0', '#11847a', '#a04000', '#38475a'];
  const ORIGIN_ZH = { matched: '程序对上：连接方式与写法相同', variant: '程序用变体对上',
                      remainder: '程序推定：剩余部分按《说文》', manual: '人工放置' };
  const KIND_ZH = { basic: '基本单元', compound: '合成', unknown: '未定' };
  const SVG_TAGS = new Set(['svg', 'g', 'path', 'rect', 'image', 'polyline', 'text', 'line', 'circle', 'title']);

  const S = {
    catalog: [], byId: new Map(), meta: {}, comps: {}, usage: {}, fits: {}, statuses: [], statusZh: {}, roles: [], kinds: [],
    filtered: [], cur: null, rec: null, saved: '', skel: null, shuowen: [], sel: -1, drag: null, fitTimer: 0,
    undo: [], redo: [], comp: null, isNew: false,
  };
  const me = () => $('#me').value.trim();
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const r4 = x => Math.round(x * 10000) / 10000;

  // ------------------------------------------------------------ 通用
  async function api(path, body) {
    const opt = body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    let res, data;
    try { res = await fetch(path, opt); data = await res.json(); }
    catch (e) { throw new Error('连不上标注台服务：请确认 python 工具/标注台.py 还开着'); }
    if (!res.ok) { const err = new Error((data.errors || [data.error]).join('；')); err.data = data; throw err; }
    return data;
  }
  function say(text, bad) {
    const m = $('#msg'); m.textContent = text; m.className = bad ? 'err' : ''; m.title = text;
    clearTimeout(say.t); say.t = setTimeout(() => (m.textContent = ''), bad ? 9000 : 4000);
  }
  function el(tag, attrs = {}, parent) {
    const e = SVG_TAGS.has(tag) ? document.createElementNS(NS, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    if (parent) parent.appendChild(e);
    return e;
  }
  function forms() { const idx = {}; for (const [n, c] of Object.entries(S.comps)) for (const f of c.forms) idx[f.id] = [n, f]; return idx; }
  const fitClass = { dev: v => v <= 0.3 ? 'good' : v <= 0.5 ? 'mid' : 'bad', cover: v => v >= 0.95 ? 'good' : v >= 0.85 ? 'mid' : 'bad' };

  // ------------------------------------------------------------ 几何
  function placePoint(u, v, p, W, H) {
    const ax = p.anchorX * W, ay = p.anchorY * H;
    let dx = u * p.scaleX * W, dy = v * p.scaleY * H;
    const t = (p.rotationDeg || 0) * Math.PI / 180;
    if (t) [dx, dy] = [dx * Math.cos(t) - dy * Math.sin(t), dx * Math.sin(t) + dy * Math.cos(t)];
    return [ax + dx, H - (ay + dy)];
  }
  function placedD(form, p, W, H) {
    return form.commands.map(c => {
      const out = [c[0]];
      for (let i = 1; i < c.length; i += 2) out.push(...placePoint(c[i], c[i + 1], p, W, H).map(v => v.toFixed(2)));
      return out.join(' ');
    }).join(' ');
  }
  function hasPlace(p) { return ['anchorX', 'anchorY', 'scaleX', 'scaleY'].every(k => typeof p[k] === 'number'); }
  function partBox(p, W, H) {            // → 屏幕坐标（Y 向下）的外框和翻转
    const xs = [], ys = [];
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const [x, y] = placePoint(u, v, p, W, H); xs.push(x); ys.push(y); }
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), fx: p.scaleX < 0, fy: p.scaleY < 0 };
  }
  function setBox(p, b, W, H) {           // 屏幕外框 → 放置参数（旋转归零）
    const X0 = b.x0 / W, X1 = b.x1 / W, Y0 = 1 - b.y1 / H, Y1 = 1 - b.y0 / H;
    p.anchorX = r4(b.fx ? X1 : X0); p.scaleX = r4(b.fx ? -(X1 - X0) : X1 - X0);
    p.anchorY = r4(b.fy ? Y1 : Y0); p.scaleY = r4(b.fy ? -(Y1 - Y0) : Y1 - Y0);
    delete p.rotationDeg;
  }
  function formSvg(form, h = 130) {
    const a = form.aspect || 1, H = 100, W = Math.max(8, 100 * a), sw = 100 / 14;
    const svg = el('svg', { viewBox: `${-sw} ${-sw} ${W + 2 * sw} ${H + 2 * sw}`, style: `height:${h}px` });
    el('rect', { x: 0, y: 0, width: W, height: H, fill: 'none', stroke: '#d9d9d6', 'stroke-dasharray': '3 3', 'vector-effect': 'non-scaling-stroke' }, svg);
    el('path', { d: placedD(form, { anchorX: 0, anchorY: 0, scaleX: 1, scaleY: 1 }, W, H), fill: 'none', stroke: '#17171a',
      'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
    return svg;
  }

  // ------------------------------------------------------------ 启动
  async function init() {
    $('#me').value = localStorage.getItem('xz-me') || '';
    $('#me').addEventListener('change', () => { localStorage.setItem('xz-me', me()); applyFilter(); updateApprove(); });
    const [d, fits] = await Promise.all([api('/api/init'), api('/api/fits').catch(() => ({}))]);
    Object.assign(S, { refs: d.refs, meta: d.meta, comps: d.components, usage: d.usage, fits, statuses: d.statuses, statusZh: d.statusZh, roles: d.roles, kinds: d.kinds });
    S.catalog = d.catalog.map(([glyph, char, source, bu, w, h, rank]) => ({ glyph, char, source, bu, w, h, rank: rank === '' ? null : +rank }));
    for (const r of S.catalog) S.byId.set(r.glyph, r);
    for (const s of S.statuses) {
      el('option', { value: s, text: S.statusZh[s] }, $('#fStatus'));
      el('option', { value: s, text: S.statusZh[s] }, $('#status'));
      el('option', { value: s, text: '写法：' + S.statusZh[s] }, $('#cStatus'));
    }
    const bus = {};
    for (const r of S.catalog) if (r.bu) bus[r.bu] = (bus[r.bu] || 0) + 1;
    for (const [b, n] of Object.entries(bus).sort((a, b) => b[1] - a[1])) el('option', { value: b, text: `${b}部（${n}）` }, $('#fBu'));
    for (const k of S.kinds) { el('option', { value: k, text: KIND_ZH[k] }, $('#cKind')); el('option', { value: k, text: KIND_ZH[k] }, $('#exKind')); }
    const saved = JSON.parse(localStorage.getItem('xz-filters') || '{}');
    for (const [id, v] of Object.entries(saved)) { const e = $('#' + id); if (e) e.type === 'checkbox' ? (e.checked = v) : (e.value = v); }
    $('#fRef').addEventListener('input', () => {
      if ($('#fRef').value) $('#fHas').checked = false;
    });
    refreshCompNames();
    for (const id of ['q', 'fStatus', 'fBu', 'fHas', 'fRef', 'f500', 'fMine', 'fSort']) $('#' + id).addEventListener('input', () => { rememberFilters(); applyFilter(); });
    for (const id of ['#cq', '#cKind', '#cStatus']) $(id).addEventListener('input', renderCompList);
    document.querySelectorAll('nav button').forEach(b => b.addEventListener('click', () => tab(b.dataset.tab)));
    $('#listToggle').addEventListener('click', () => toggleList());
    bindEditor();
    bindExtract();
    applyFilter();
    renderCompList();
    const h = decodeURIComponent(location.hash.slice(1));
    if (S.byId.has(h)) await openGlyph(h); else if (S.filtered.length) await openGlyph(S.filtered[0].glyph);
  }
  function rememberFilters() {
    const o = {};
    for (const id of ['fStatus', 'fBu', 'fHas', 'fRef', 'f500', 'fMine', 'fSort']) { const e = $('#' + id); o[id] = e.type === 'checkbox' ? e.checked : e.value; }
    localStorage.setItem('xz-filters', JSON.stringify(o));
  }
  function refreshCompNames() {
    const dl = $('#compNames'); dl.textContent = '';
    for (const n of Object.keys(S.comps).sort()) el('option', { value: n }, dl);
  }
  function tab(name) {
    document.querySelectorAll('nav button').forEach(b => { const on = b.dataset.tab === name; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    $('#tab-chai').hidden = name !== 'chai'; $('#tab-comp').hidden = name !== 'comp';
    $('#listToggle').hidden = name !== 'chai';
    if (name === 'chai') renderCanvas();
  }
  function toggleList(open) {
    const on = open ?? !document.body.classList.contains('listOpen');
    document.body.classList.toggle('listOpen', on);
    $('#listToggle').setAttribute('aria-expanded', on);
  }

  // ------------------------------------------------------------ 字表
  function applyFilter() {
    const q = $('#q').value.trim(), st = $('#fStatus').value, bu = $('#fBu').value, sort = $('#fSort').value;
    const has = $('#fHas').checked, only500 = $('#f500').checked, mine = $('#fMine').checked, who = me();
    const ref = $('#fRef').value;
    S.filtered = S.catalog.filter(r => {
      const info = S.refs[r.glyph];
      if (ref && (!info || !(ref === 'all' || ref === info[0] || ref === 'check' && info[1] || ref === 'gap' && info[2]))) return false;
      const m = S.meta[r.glyph];
      if (q && !(r.char.includes(q) || r.glyph.includes(q))) return false;
      if (has && !m) return false;
      if (st && (!m || m[0] !== st)) return false;
      if (bu && r.bu !== bu) return false;
      if (only500 && r.rank === null) return false;
      if (mine && (!m || !who || m[1] !== who)) return false;
      return true;
    });
    const F = g => S.fits[g];
    if (sort === 'rank') S.filtered.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9));
    else if (sort === 'dev') S.filtered.sort((a, b) => (F(b.glyph) ? F(b.glyph)[0] : -1) - (F(a.glyph) ? F(a.glyph)[0] : -1));
    else if (sort === 'cover') S.filtered.sort((a, b) => (F(a.glyph) ? F(a.glyph)[1] : 2) - (F(b.glyph) ? F(b.glyph)[1] : 2));
    renderList();
  }
  const LIMIT = 600;
  function renderList() {
    const ul = $('#glyphs'); ul.textContent = '';
    for (const r of S.filtered.slice(0, LIMIT)) ul.appendChild(listItem(r));
    $('#count').textContent = `${S.filtered.length} 个字形` + (S.filtered.length > LIMIT ? `，列出前 ${LIMIT} 个` : '');
  }
  function listItem(r) {
    const m = S.meta[r.glyph], f = S.fits[r.glyph];
    const li = el('li', { 'data-g': r.glyph, class: r.glyph === S.cur ? 'on' : null, onclick: () => { openGlyph(r.glyph); toggleList(false); } });
    el('span', { class: 'c', text: r.char }, li);
    const id = el('span', { class: 'id' }, li);
    el('b', { text: r.glyph + (r.rank ? `　常用 #${r.rank}` : '') }, id);
    id.append(r.bu ? r.bu + '部' : r.source);
    const flag = S.refs[r.glyph];
    if (flag) id.append(' · ' + (flag[1] ? '笔段待核' : flag[0]));
    if (f) el('span', { class: 'dev ' + fitClass.dev(f[0]), title: `偏差 ${f[0]} · 覆盖 ${Math.round(f[1] * 100)}%`, text: f[0].toFixed(2) }, li);
    el('span', { class: 'badge s-' + (m ? m[0] : 'none'), text: m ? S.statusZh[m[0]] : '未拆' }, li);
    return li;
  }
  function refreshListItem(g) {
    const old = [...document.querySelectorAll('#glyphs li')].find(li => li.dataset.g === g);
    if (old) old.replaceWith(listItem(S.byId.get(g)));
  }
  function stepGlyph(d) {
    const i = S.filtered.findIndex(r => r.glyph === S.cur), j = i + d;
    if (j >= 0 && j < S.filtered.length) {
      openGlyph(S.filtered[j].glyph).then(() => {
        const li = [...document.querySelectorAll('#glyphs li')].find(x => x.dataset.g === S.cur);
        if (li && li.scrollIntoView) li.scrollIntoView({ block: 'nearest' });
      });
    }
  }

  // ------------------------------------------------------------ 打开、撤销、保存
  const snap = () => JSON.stringify(S.rec);
  const dirty = () => !!S.rec && snap() !== S.saved;
  function updateDirty() {
    document.body.classList.toggle('dirty', dirty() || S.isNew);
    $('#undo').disabled = !S.undo.length; $('#redo').disabled = !S.redo.length;
  }
  function checkpoint() { S.undo.push(snap()); if (S.undo.length > 200) S.undo.shift(); S.redo = []; }
  function restore(from, to) {
    if (!from.length) return;
    to.push(snap()); S.rec = JSON.parse(from.pop());
    if (S.sel >= S.rec.parts.length) S.sel = -1;
    renderMeta(); renderAll();
  }
  async function openGlyph(g, force) {
    if (!force && g !== S.cur && dirty() && !confirm('这个字有没保存的改动。放弃改动，打开别的字吗？')) return;
    let d;
    try { d = await api('/api/glyph?id=' + encodeURIComponent(g)); } catch (e) { say(e.message, true); return; }
    S.cur = g; S.skel = d.skeleton; S.shuowen = d.shuowen; S.sel = -1; S.undo = []; S.redo = [];
    S.rec = d.chai || d.draft;
    S.ref = d.reference;
    S.picked = new Set();
    renderReference();
    S.isNew = !d.chai;
    S.saved = snap();
    history.replaceState(null, '', '#' + encodeURIComponent(g));
    document.querySelectorAll('#glyphs li').forEach(li => li.classList.toggle('on', li.dataset.g === g));
    const r = S.byId.get(g);
    $('#bigChar').textContent = r.char;
    $('#glyphId').textContent = `${g}　${r.source}${r.bu ? '‧' + r.bu + '部' : ''}　${r.w}×${r.h} 像素` + (S.isNew ? '　新建：按《说文》放了初始框' : '');
    $('#errors').textContent = '';
    renderSw(); renderMeta(); renderAll();
  }
  function renderReference() {
    const r = S.ref;
    $('#refPanel').hidden = !r;
    if (!r) return;
    const hasFit = r.strokes.some(s => s.fit);
    $('#fitLabel').hidden = !hasFit;
    const warnings = [...r.issues];
    const far = r.strokes.filter(s => s.gap > 5);
    if (far.length) warnings.push('标准化偏差较大 ' + far.map(s => s.sid).join('、'));
    const info = $('#refInfo');
    info.textContent = [r.source + ' · ' + r.strokes.length + ' 笔', '墨迹覆盖 ' + (r.cover * 100).toFixed(1) + '%', ...warnings].join('　');
    info.classList.toggle('bad', !!warnings.length);
    $('#refDetails').hidden = !$('#showRef').checked;
    const buttons = $('#refButtons');
    buttons.textContent = '';
    r.strokes.forEach((s, i) => {
      const b = el('button', { text: s.sid + (s.template ? ' · ' + s.template : hasFit ? ' · 待整理' : ''),
        title: s.gap != null ? '与标准笔画最大距离 ' + s.gap + ' 像素' : s.sid,
        'aria-pressed': String(S.picked.has(i)), style: 'border-bottom:3px solid ' + PALETTE[i % PALETTE.length] }, buttons);
      b.onclick = () => {
        if (S.picked.has(i)) S.picked.delete(i); else S.picked.add(i);
        b.setAttribute('aria-pressed', String(S.picked.has(i)));
        renderCanvas();
      };
    });
  }
  function useReference() {
    const p = S.rec?.parts[S.sel];
    if (!S.ref || S.ref.issues.length || !S.picked.size || !p || ['reviewed', 'done'].includes(S.rec.status)) return;
    const strokes = [...S.picked].map(i => S.ref.strokes[i]);
    const xy = strokes.flatMap(s => s.lines.flat());
    const x = xy.map(q => q[0]), y = xy.map(q => q[1]), h = swOf()/2;
    const [W,H] = S.rec.canvas;
    checkpoint();
    setBox(p, { x0: Math.max(0, Math.min(...x)-h), y0: Math.max(0, Math.min(...y)-h),
      x1: Math.min(W, Math.max(...x)+h), y1: Math.min(H, Math.max(...y)+h),
      fx: p.scaleX < 0, fy: p.scaleY < 0 }, W, H);
    p.origin = 'manual';
    (S.rec.history ||= []).push({ date: today(), by: me() || '未署名',
      what: p.component + ' 放框参考 ' + S.cur + ' 标准库 #' + S.ref.id + ' ' + strokes.map(s => s.sid).join('、') });
    S.picked.clear(); renderReference(); renderMeta(); touch(); renderAll();
  }
  function renderSw() {
    const box = $('#sw'); box.textContent = '';
    if (!S.shuowen.length) { box.textContent = '《说文》没有这个字头。'; return; }
    for (const e of S.shuowen) {
      const p = el('p', {}, box);
      el('span', { class: 'tag', text: `${e.bu}部 · ${e.kind}${e.fixed ? ' · 已勘误' : ''}` }, p);
      p.append(e.text);
      const comps = [...e.semantic.map(c => [c, '义']), ...e.phonetic.map(c => [c, '声'])];
      if (comps.length) {
        const div = el('div', { class: 'comps' }, box);
        div.append('构件');
        for (const [c, r] of comps) { el('b', { text: c }, div); div.append(`${r} `); }
      }
    }
  }
  function renderMeta() {
    $('#status').value = S.rec.status; $('#owner').value = S.rec.owner || ''; $('#reviewer').value = S.rec.reviewer || '';
    $('#note').value = S.rec.note || '';
    const b = $('#statusBadge'); b.className = 'badge s-' + S.rec.status; b.textContent = S.statusZh[S.rec.status] || S.rec.status;
    const h = $('#history'); h.textContent = '';
    for (const x of S.rec.history || []) el('li', { text: `${x.date} ${x.by}：${x.what}` }, h);
    updateApprove();
  }
  function updateApprove() {
    const r = S.rec;
    $('#approve').hidden = !(r && r.status === 'done' && me() && me() !== r.owner);
  }
  function touch() {                       // 有人改了：自动结果变成草稿
    if (S.rec.status === 'auto') { S.rec.status = 'draft'; renderMeta(); }
    updateDirty(); scheduleFit();
  }
  async function save() {
    if (!S.rec) return;
    const r = JSON.parse(snap());
    if (r.status !== 'auto' && !r.owner && me()) r.owner = me();
    r.history = r.history || [];
    const last = r.history[r.history.length - 1], who = me() || '未署名';
    if (!(last && last.by === who && last.date === today())) r.history.push({ date: today(), by: who, what: '标注台修改' });
    for (const p of r.parts) { if (!p.role) delete p.role; if (!p.note) delete p.note; }
    $('#save').disabled = true;
    try {
      const d = await api('/api/glyph', r);
      S.rec = r; S.saved = snap(); S.isNew = false;
      S.meta[r.glyph] = d.meta; Object.assign(S.usage, d.usage || {});
      if (d.fit) S.fits[r.glyph] = [d.fit.dev, d.fit.cover];
      refreshListItem(r.glyph); renderMeta(); updateDirty();
      showErrors([], d.warnings);
      say(`已保存 ${r.char}` + (d.warnings && d.warnings.length ? `（${d.warnings.length} 条提醒）` : ''));
    } catch (e) {
      showErrors(e.data ? e.data.errors : [e.message], e.data ? e.data.warnings : []);
      say('没有保存：' + e.message, true);
    } finally { $('#save').disabled = false; }
  }
  function showErrors(E = [], W = []) {
    const box = $('#errors'); box.textContent = '';
    for (const m of E) el('div', { class: 'e', text: '错误：' + m }, box);
    for (const m of W) el('div', { class: 'w', text: '提醒：' + m }, box);
  }

  // ------------------------------------------------------------ 编辑区
  function renderAll() { renderCanvas(); renderParts(); renderPreview(); updateDirty(); scheduleFit(); }
  function swOf() { return S.skel ? S.skel.sw : Math.max(...S.rec.canvas) / 14; }
  function screenUnit(svg) {               // 一个屏幕像素合多少画布单位
    const m = svg.getScreenCTM && svg.getScreenCTM();
    return m && m.a ? 1 / m.a : 0.15;
  }
  function renderCanvas() {
    const svg = $('#canvas');
    if (!S.rec) { svg.textContent = ''; return; }
    const [W, H] = S.rec.canvas, pad = 3;
    if (svg.dataset.g !== S.cur) {           // 换字时才重建底图，拖动时只重画上层，图片不闪
      svg.textContent = ''; svg.dataset.g = S.cur;
      svg.setAttribute('viewBox', `${-pad} ${-pad} ${W + 2 * pad} ${H + 2 * pad}`);
      svg.style.aspectRatio = `${W + 2 * pad} / ${H + 2 * pad}`;
      el('rect', { x: -pad, y: -pad, width: W + 2 * pad, height: H + 2 * pad, fill: '#fff' }, svg);
      el('image', { id: 'srcImg', href: '/img/' + encodeURIComponent(S.cur) + '.png', x: 0, y: 0, width: W, height: H,
        style: 'image-rendering:pixelated', 'pointer-events': 'none' }, svg);
      el('g', { id: 'ov' }, svg);
    }
    svg.querySelector('#srcImg').setAttribute('opacity', $('#opImg').value / 100);
    const ov = svg.querySelector('#ov'); ov.textContent = '';
    if ($('#showSkel').checked && S.skel) {
      const g = el('g', { stroke: '#555', 'stroke-width': 0.5, fill: 'none', 'pointer-events': 'none' }, ov);
      for (const e of S.skel.edges) el('polyline', { points: e[2].map(p => p.join(',')).join(' ') }, g);
    }
    const F = forms(), sw = swOf();
    if ($('#showComp').checked) {
      S.rec.parts.forEach((p, i) => {
        const f = F[p.form];
        if (!f || !hasPlace(p)) return;
        el('path', { d: placedD(f[1], p, W, H), fill: 'none', stroke: PALETTE[i % PALETTE.length], 'stroke-width': sw,
          'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: S.sel < 0 || i === S.sel ? 0.7 : 0.35, 'pointer-events': 'none' }, ov);
      });
    }
    if (S.ref) {
      const blocked = S.ref.issues.length || ['done', 'reviewed'].includes(S.rec.status);
      $('#useRef').disabled = !!blocked || S.sel < 0 || !S.picked.size;
      $('#useRef').textContent = blocked ? '仅供对照' : '按所选笔段放框' + (S.sel >= 0 ? ' · ' + S.rec.parts[S.sel].component : '');
      const layer = el('g', { fill: 'none', 'pointer-events': 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, ov);
      S.ref.strokes.forEach((s, i) => {
        const opacity = !S.picked.size || S.picked.has(i) ? 1 : 0.16;
        if ($('#showRef').checked) for (const line of s.lines) el('polyline', {
          points: line.map(q => q.join(',')).join(' '), stroke: PALETTE[i % PALETTE.length],
          'stroke-width': Math.max(0.6, sw * 0.42), opacity }, layer);
        if ($('#showFit').checked && s.fit) el('polyline', { points: s.fit.map(q => q.join(',')).join(' '),
          stroke: '#1b1b1b', 'stroke-width': 0.55, 'stroke-dasharray': '1.2 0.9', opacity }, layer);
      });
    }
    const unit = screenUnit(svg);
    if (!$('#showBox').checked) return;
    const order = S.rec.parts.map((_, i) => i).filter(i => i !== S.sel);
    if (S.sel >= 0) order.push(S.sel);
    for (const i of order) {
      const p = S.rec.parts[i];
      if (!hasPlace(p)) continue;
      const b = partBox(p, W, H), col = PALETTE[i % PALETTE.length], on = i === S.sel;
      el('rect', { x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0, fill: col, 'fill-opacity': on ? 0.07 : 0,
        stroke: col, 'stroke-width': on ? 2 : 1.2, 'vector-effect': 'non-scaling-stroke', 'stroke-dasharray': on ? null : '5 3',
        'pointer-events': 'all', 'data-i': i, style: 'cursor:move' }, ov);
      const label = p.component + (p.form ? '' : '·无写法') + (b.fx ? ' ⇋' : '') + (b.fy ? ' ⇅' : '');
      el('text', { x: b.x0 + unit * 3, y: b.y0 - unit * 4, 'font-size': unit * 15, fill: col, 'pointer-events': 'none',
        'font-family': 'Songti SC, STSong, Noto Serif CJK SC, serif', text: label }, ov);
      if (on) {
        const hs = unit * 10, mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2;
        const H8 = { nw: [b.x0, b.y0], n: [mx, b.y0], ne: [b.x1, b.y0], e: [b.x1, my], se: [b.x1, b.y1], s: [mx, b.y1], sw: [b.x0, b.y1], w: [b.x0, my] };
        for (const [k, [x, y]] of Object.entries(H8))
          el('rect', { x: x - hs / 2, y: y - hs / 2, width: hs, height: hs, fill: '#fff', stroke: col, 'stroke-width': 1.5,
            'vector-effect': 'non-scaling-stroke', 'data-h': k, style: `cursor:${k}-resize` }, ov);
      }
    }
  }
  function svgPoint(evt, svg) {
    const m = svg.getScreenCTM && svg.getScreenCTM();
    if (!m) return { x: evt.clientX, y: evt.clientY };
    const pt = svg.createSVGPoint(); pt.x = evt.clientX; pt.y = evt.clientY;
    return pt.matrixTransform(m.inverse());
  }
  function capture(svg, e) { try { svg.setPointerCapture(e.pointerId); } catch (_) { /* 有的环境不支持 */ } }
  function select(i) { if (i !== S.sel) { S.sel = i; renderCanvas(); renderParts(); } }

  function bindEditor() {
    const svg = $('#canvas');
    svg.addEventListener('pointerdown', e => {
      if (!S.rec) return;
      const t = e.target, [W, H] = S.rec.canvas;
      if (t.dataset.h !== undefined && S.sel >= 0) {
        S.drag = { mode: t.dataset.h, p0: svgPoint(e, svg), b0: partBox(S.rec.parts[S.sel], W, H), before: snap() };
      } else if (t.dataset.i !== undefined) {
        const i = +t.dataset.i;
        select(i);
        S.drag = { mode: 'move', p0: svgPoint(e, svg), b0: partBox(S.rec.parts[i], W, H), before: snap() };
      } else { select(-1); return; }
      capture(svg, e);
      e.preventDefault();
    });
    svg.addEventListener('pointermove', e => {
      const d = S.drag;
      if (!d) return;
      const p = svgPoint(e, svg), dx = p.x - d.p0.x, dy = p.y - d.p0.y, b = { ...d.b0 }, MIN = 1;
      if (!d.moved && Math.hypot(dx, dy) < 0.2) return;
      if (d.mode === 'move') { b.x0 += dx; b.x1 += dx; b.y0 += dy; b.y1 += dy; }
      else {
        if (d.mode.includes('w')) b.x0 = Math.min(d.b0.x0 + dx, b.x1 - MIN);
        if (d.mode.includes('e')) b.x1 = Math.max(d.b0.x1 + dx, b.x0 + MIN);
        if (d.mode.includes('n')) b.y0 = Math.min(d.b0.y0 + dy, b.y1 - MIN);
        if (d.mode.includes('s')) b.y1 = Math.max(d.b0.y1 + dy, b.y0 + MIN);
        if (e.shiftKey && d.mode.length === 2) {          // 拖角时按 Shift：保持原框宽高比
          const r = (d.b0.x1 - d.b0.x0) / (d.b0.y1 - d.b0.y0), w = b.x1 - b.x0, h = b.y1 - b.y0;
          if (w / h > r) { const nw = h * r; if (d.mode.includes('w')) b.x0 = b.x1 - nw; else b.x1 = b.x0 + nw; }
          else { const nh = w / r; if (d.mode.includes('n')) b.y0 = b.y1 - nh; else b.y1 = b.y0 + nh; }
        }
      }
      if (!d.moved) { S.undo.push(d.before); S.redo = []; d.moved = true; }
      const part = S.rec.parts[S.sel];
      setBox(part, b, ...S.rec.canvas);
      part.origin = 'manual';
      renderCanvas();
    });
    const end = () => { if (S.drag && S.drag.moved) { touch(); renderParts(); renderPreview(); } S.drag = null; };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    if (window.ResizeObserver) { const ro = new ResizeObserver(() => renderCanvas()); ro.observe(svg.parentElement); }
    else addEventListener('resize', () => renderCanvas());
    for (const id of ['#opImg', '#showSkel', '#showComp', '#showBox']) $(id).addEventListener('input', renderCanvas);
    $('#showRef').oninput = () => { renderReference(); renderCanvas(); };
    $('#showFit').oninput = renderCanvas;
    $('#clearRef').onclick = () => { S.picked.clear(); renderReference(); renderCanvas(); };
    $('#useRef').onclick = useReference;
    document.addEventListener('keydown', onKey);
    $('#undo').addEventListener('click', () => restore(S.undo, S.redo));
    $('#redo').addEventListener('click', () => restore(S.redo, S.undo));
    $('#addBtn').addEventListener('click', addPart);
    $('#addName').addEventListener('keydown', e => { if (e.key === 'Enter') addPart(); });
    $('#save').addEventListener('click', save);
    $('#next').addEventListener('click', () => stepGlyph(1));
    $('#revert').addEventListener('click', () => { if (S.cur && (!dirty() || confirm('放弃这个字没保存的改动？'))) openGlyph(S.cur, true); });
    $('#status').addEventListener('change', () => { checkpoint(); S.rec.status = $('#status').value; renderMeta(); updateDirty(); });
    for (const k of ['owner', 'reviewer', 'note']) $('#' + k).addEventListener('input', () => { S.rec[k] = $('#' + k).value.trim(); updateDirty(); updateApprove(); });
    $('#approve').addEventListener('click', () => { checkpoint(); S.rec.reviewer = me(); S.rec.status = 'reviewed'; renderMeta(); updateDirty(); });
    $('#extractBtn').addEventListener('click', () => {
      if (!S.rec) return;
      const p = S.rec.parts[S.sel];
      openExtract({ glyph: S.cur, component: p ? p.component : '', part: p ? S.sel : -1 });
    });
  }
  function onKey(e) {
    const mod = e.ctrlKey || e.metaKey, chai = !$('#tab-chai').hidden && !$('#extract').open;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (chai) save(); return; }
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if (!chai || typing || !S.rec) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? restore(S.redo, S.undo) : restore(S.undo, S.redo); return; }
    if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); restore(S.redo, S.undo); return; }
    if (e.key === 'Escape') { select(-1); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel >= 0) { e.preventDefault(); removePart(S.sel); return; }
    if (e.key === '[' || e.key === ']') { const n = S.rec.parts.length; if (n) select(((S.sel < 0 ? 0 : S.sel) + (e.key === ']' ? 1 : n - 1)) % n); return; }
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!mv) return;
    e.preventDefault();
    if (S.sel < 0 || e.altKey) { if (mv[1]) stepGlyph(mv[1]); return; }
    const st = e.shiftKey ? 2 : 0.5, p = S.rec.parts[S.sel], [W, H] = S.rec.canvas;
    if (!hasPlace(p)) return;
    const b = partBox(p, W, H);
    b.x0 += mv[0] * st; b.x1 += mv[0] * st; b.y0 += mv[1] * st; b.y1 += mv[1] * st;
    const last = S.undo[S.undo.length - 1];
    if (!(e.repeat && last)) checkpoint();                     // 按住方向键连续移动只记一步
    setBox(p, b, W, H); p.origin = 'manual'; touch(); renderCanvas(); renderPreview();
  }

  // ------------------------------------------------------------ 部件列表（右栏）
  function renderParts() {
    const ol = $('#parts'); ol.textContent = '';
    if (!S.rec) return;
    const F = forms();
    S.rec.parts.forEach((p, i) => {
      const li = el('li', { class: [i === S.sel ? 'on' : '', p.origin === 'remainder' ? 'remainder' : ''].join(' ').trim() || null,
        onclick: e => { if (!e.target.closest('select,button')) select(i); } }, ol);
      const top = el('div', { class: 'top' }, li);
      el('span', { class: 'dot', style: `background:${PALETTE[i % PALETTE.length]}` }, top);
      el('span', { class: 'name', text: p.component }, top);
      const sel = el('select', { class: 'form', title: '写法', 'aria-label': `${p.component} 的写法` }, top);
      el('option', { value: '', text: '（无写法）' }, sel);
      for (const f of (S.comps[p.component] || { forms: [] }).forms)
        el('option', { value: f.id, text: `${f.id} ${f.name || ''}${f.standard ? ' ★' : ''}` }, sel);
      sel.value = p.form || '';
      sel.addEventListener('change', () => {
        checkpoint();
        p.form = sel.value || null;
        if (p.form && !hasPlace(p)) Object.assign(p, defaultBox(F[p.form] ? F[p.form][1] : null));
        p.origin = 'manual'; touch(); renderAll();
      });
      const role = el('select', { class: 'role', title: '在字里的作用', 'aria-label': `${p.component} 的作用` }, top);
      el('option', { value: '', text: '作用' }, role);
      for (const r of S.roles) el('option', { value: r, text: r }, role);
      role.value = p.role || '';
      role.addEventListener('change', () => { checkpoint(); p.role = role.value; touch(); });
      el('button', { text: '⇋', title: '左右翻转（《说文》的「反」）', 'aria-label': '左右翻转', onclick: () => flip(i, 'x') }, top);
      el('button', { text: '⇅', title: '上下翻转', 'aria-label': '上下翻转', onclick: () => flip(i, 'y') }, top);
      el('button', { text: '×', title: '删除这个部件（Delete）', 'aria-label': '删除部件', onclick: () => removePart(i) }, top);
      const sub = el('div', { class: 'sub' }, li);
      if (p.origin === 'remainder') el('span', { class: 'flag warn', text: '待核' }, sub);
      if (!p.form) el('span', { class: 'flag bad', text: '无写法' }, sub);
      el('span', { text: (ORIGIN_ZH[p.origin] || p.origin || '') + (p.note ? '；' + p.note : '') + (p.rotationDeg ? `；旋转 ${p.rotationDeg}°` : '') }, sub);
    });
    if (!S.rec.parts.length) el('li', { class: 'muted small', text: '还没有部件。在下面输入部件名添加，或选「建一种新写法」。' }, ol);
  }
  function removePart(i) { checkpoint(); S.rec.parts.splice(i, 1); S.sel = -1; touch(); renderAll(); }
  function flip(i, axis) {
    const p = S.rec.parts[i], [W, H] = S.rec.canvas;
    if (!hasPlace(p)) return;
    checkpoint();
    const b = partBox(p, W, H);
    if (axis === 'x') b.fx = !b.fx; else b.fy = !b.fy;
    setBox(p, b, W, H); p.origin = 'manual'; touch(); renderAll();
  }
  function defaultBox(form) {
    const [W, H] = S.rec.canvas, h = 0.5 * H, w = Math.min(W * 0.9, h * (form ? form.aspect : 1));
    return { anchorX: r4((W - w) / 2 / W), anchorY: 0.25, scaleX: r4(w / W), scaleY: 0.5 };
  }
  function addPart() {
    const name = $('#addName').value.trim();
    if (!name || !S.rec) return;
    checkpoint();
    const c = S.comps[name], std = c && c.forms.find(f => f.standard);
    const p = { component: name, form: std ? std.id : null, ...defaultBox(std), origin: 'manual' };
    if (!c) p.note = '部件库里还没有这个部件，可用「建一种新写法」补上';
    S.rec.parts.push(p); S.sel = S.rec.parts.length - 1; $('#addName').value = '';
    touch(); renderAll();
  }
  function renderPreview() {
    const box = $('#preview'); box.textContent = '';
    if (!S.rec) return;
    const [W, H] = S.rec.canvas, F = forms(), sw = swOf();
    const svg = el('svg', { viewBox: `${-sw} ${-sw} ${W + 2 * sw} ${H + 2 * sw}`, 'aria-label': '标准写法预览' }, box);
    for (const p of S.rec.parts) {
      const f = F[p.form];
      if (f && hasPlace(p)) el('path', { d: placedD(f[1], p, W, H), fill: 'none', stroke: 'currentColor', 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, svg);
    }
  }
  function scheduleFit() {
    clearTimeout(S.fitTimer);
    S.fitTimer = setTimeout(async () => {
      if (!S.rec) return;
      const g = S.rec.glyph;
      const d = await api('/api/fit', S.rec).catch(() => null);
      if (!S.rec || S.rec.glyph !== g) return;
      const f = d && d.fit, box = $('#fit');
      box.textContent = '';
      if (!f) { box.textContent = S.skel ? '还没有可比的合成' : '没有骨架图，算不了拟合度'; return; }
      box.append('偏差 '); el('b', { class: fitClass.dev(f.dev), text: f.dev.toFixed(2) }, box);
      box.append(' 线宽 · 覆盖 '); el('b', { class: fitClass.cover(f.cover), text: Math.round(f.cover * 100) + '%' }, box);
    }, 250);
  }

  // ------------------------------------------------------------ 部件库
  function compUses(c) { return c.forms.reduce((n, f) => n + (S.usage[f.id] || 0), 0); }
  function renderCompList() {
    const q = $('#cq').value.trim(), kind = $('#cKind').value, st = $('#cStatus').value;
    const list = Object.values(S.comps).filter(c => (!q || c.component.includes(q)) && (!kind || c.kind === kind) && (!st || c.forms.some(f => f.status === st)))
      .sort((a, b) => compUses(b) - compUses(a));
    const ul = $('#comps'); ul.textContent = '';
    for (const c of list.slice(0, LIMIT)) {
      const li = el('li', { class: S.comp === c.component ? 'on' : null, onclick: () => openComp(c.component) }, ul);
      el('span', { class: 'c', text: c.component }, li);
      const id = el('span', { class: 'id' }, li);
      el('b', { text: KIND_ZH[c.kind] || c.kind }, id);
      id.append(`${c.forms.length} 种写法`);
      el('span', { class: 'badge s-none', text: compUses(c) + ' 字' }, li);
    }
    $('#ccount').textContent = `${list.length} 个部件` + (list.length > LIMIT ? `，列出前 ${LIMIT} 个` : '');
  }
  function openComp(name) {
    S.comp = name; tab('comp'); renderCompList();
    const c = JSON.parse(JSON.stringify(S.comps[name]));
    const view = $('#compView'); view.textContent = '';
    const head = el('div', { class: 'compHead' }, view);
    el('span', { class: 'big', text: name }, head);
    const kl = el('label', { text: '类别' }, head);
    const kind = el('select', { 'aria-label': '部件类别' }, kl);
    for (const k of S.kinds) el('option', { value: k, text: KIND_ZH[k] }, kind);
    kind.value = c.kind; kind.addEventListener('change', () => (c.kind = kind.value));
    const nl = el('label', { text: '备注' }, head);
    const note = el('input', { value: c.note || '', placeholder: '部件备注', size: 24 }, nl);
    note.addEventListener('input', () => (c.note = note.value));
    el('button', { class: 'primary', text: '保存部件', onclick: () => saveComp(c) }, head);
    el('button', { text: '从字形提取新写法', onclick: () => openExtract({ glyph: '', component: name, part: -1 }) }, head);
    el('p', { class: 'muted small', text: '红框是标准写法，给字添加这个部件时默认用它。每种写法画在自己的单位框里，放进字时由锚点和横、纵拉伸决定位置和大小。' }, view);
    const grid = el('div', { class: 'forms' }, view);
    c.forms.forEach((f, i) => {
      const card = el('div', { class: 'formCard' + (f.standard ? ' std' : '') }, grid);
      el('div', { class: 'pic' }, card).appendChild(formSvg(f, 140));
      const t = el('div', { class: 'row' }, card);
      el('strong', { text: f.id, style: 'align-self:center' }, t);
      const nm = el('input', { value: f.name || '', placeholder: '名称', 'aria-label': `${f.id} 的名称` }, t);
      nm.addEventListener('input', () => (f.name = nm.value));
      const stdL = el('label', { class: 'check small' }, card);
      const rb = el('input', { type: 'radio', name: 'std', checked: !!f.standard }, stdL);
      stdL.append('设为标准写法');
      rb.addEventListener('change', () => { c.forms.forEach(x => (x.standard = x === f)); grid.querySelectorAll('.formCard').forEach((x, k) => x.classList.toggle('std', c.forms[k].standard)); });
      const g3 = el('div', { class: 'grid3' }, card);
      const st = el('select', {}, el('label', { text: '状态' }, g3));
      for (const s of S.statuses) el('option', { value: s, text: S.statusZh[s] }, st);
      st.value = f.status; st.addEventListener('change', () => (f.status = st.value));
      const ow = el('input', { value: f.owner || '' }, el('label', { text: '负责人' }, g3));
      ow.addEventListener('input', () => (f.owner = ow.value.trim()));
      const rv = el('input', { value: f.reviewer || '' }, el('label', { text: '复核人' }, g3));
      rv.addEventListener('input', () => (f.reviewer = rv.value.trim()));
      const nt = el('input', { value: f.note || '', placeholder: '备注', 'aria-label': `${f.id} 的备注` }, card);
      nt.addEventListener('input', () => (f.note = nt.value));
      if (f.source && f.source.glyph) {
        const src = S.byId.get(f.source.glyph);
        el('button', { class: 'src', text: `来源：${src ? src.char : ''} ${f.source.glyph} 的第 ${f.source.edges.join('、')} 条边`,
          onclick: () => { tab('chai'); openGlyph(f.source.glyph); } }, card);
      }
      const n = S.usage[f.id] || 0;
      const uses = el('div', { class: 'uses' }, card);
      if (n) el('button', { text: `${n} 个字用到，列出`, onclick: async () => {
        const d = await api('/api/usage?form=' + encodeURIComponent(f.id)); uses.textContent = '';
        for (const [g, ch] of d.glyphs) el('button', { class: 'ch', text: ch, title: g, onclick: () => { tab('chai'); openGlyph(g); } }, uses);
      } }, uses);
      else {
        el('span', { class: 'muted', text: '没有字用到' }, uses);
        if (!f.standard) el('button', { text: '删除这种写法', onclick: () => { if (confirm(`删除写法 ${f.id}？`)) { c.forms.splice(i, 1); saveComp(c); } } }, uses);
      }
    });
  }
  async function saveComp(c) {
    try {
      const d = await api('/api/component', c);
      S.comps[c.component] = d.component; say('已保存部件 ' + c.component);
      refreshCompNames(); openComp(c.component);
      if (S.rec) renderAll();
    } catch (e) { say('部件没有保存：' + e.message, true); }
  }

  // ------------------------------------------------------------ 提取写法
  const EX = { glyph: null, skel: null, sel: new Set(), part: -1, drag: null };
  async function openExtract({ glyph, component, part }) {
    EX.part = part; EX.sel = new Set(); EX.skel = null; EX.glyph = null; $('#exErrors').textContent = '';
    $('#exComp').value = component || ''; $('#exNote').value = '';
    $('#exName').value = component && S.comps[component] ? (part >= 0 ? '组合形' : '变体') : '单字形';
    $('#exKind').value = 'unknown';
    $('#exGlyph').value = glyph || '';
    $('#exCanvas').textContent = ''; $('#exPreview').textContent = ''; $('#exInfo').textContent = '';
    $('#extract').showModal();
    if (!glyph) return;
    await loadExGlyph(glyph);
    if (glyph === S.cur && part >= 0 && EX.skel) {        // 预选框里的边
      const p = S.rec.parts[part], [W, H] = S.rec.canvas;
      if (hasPlace(p)) {
        const b = partBox(p, W, H);
        EX.skel.edges.forEach((e, k) => { const pts = e[2]; if (pts.filter(([x, y]) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1).length / pts.length >= 0.8) EX.sel.add(k); });
      }
      renderEx();
    }
  }
  async function loadExGlyph(q) {
    let g = q;
    if (!S.byId.has(g)) { const r = S.catalog.find(r => r.char === q && r.source === '說文') || S.catalog.find(r => r.char === q); g = r && r.glyph; }
    if (!g) { $('#exInfo').textContent = '找不到这个字形'; return; }
    const d = await api('/api/glyph?id=' + encodeURIComponent(g));
    EX.glyph = g; EX.skel = d.skeleton; EX.sel = new Set(); $('#exGlyph').value = g;
    renderEx();
  }
  function renderEx() {
    const svg = $('#exCanvas'); svg.textContent = '';
    const pv = $('#exPreview'); pv.textContent = '';
    if (!EX.skel) { $('#exInfo').textContent = '这个字形没有骨架图，不能提取'; return; }
    const { w: W, h: H } = EX.skel;
    svg.setAttribute('viewBox', `-2 -2 ${W + 4} ${H + 4}`);
    el('rect', { x: -2, y: -2, width: W + 4, height: H + 4, fill: '#fff' }, svg);
    el('image', { href: '/img/' + encodeURIComponent(EX.glyph) + '.png', x: 0, y: 0, width: W, height: H, opacity: 0.25, style: 'image-rendering:pixelated', 'pointer-events': 'none' }, svg);
    EX.skel.edges.forEach((e, k) => {
      const on = EX.sel.has(k), pts = e[2].map(p => p.join(',')).join(' ');
      el('polyline', { points: pts, fill: 'none', stroke: 'transparent', 'stroke-width': EX.skel.sw * 1.6, 'data-k': k, style: 'cursor:pointer' }, svg);
      el('polyline', { points: pts, fill: 'none', stroke: on ? '#d8341e' : '#666', 'stroke-width': on ? EX.skel.sw * 0.8 : 0.8,
        'stroke-linecap': 'round', 'pointer-events': 'none' }, svg);
    });
    const pts = [...EX.sel].flatMap(k => EX.skel.edges[k][2]);
    $('#exInfo').textContent = `${EX.glyph}：选了 ${EX.sel.size} 条边（共 ${EX.skel.edges.length} 条）`;
    if (!pts.length) return;
    const h = EX.skel.sw / 2, xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs) - h, x1 = Math.max(...xs) + h, y0 = Math.min(...ys) - h, y1 = Math.max(...ys) + h;
    pv.setAttribute('viewBox', `${x0 - 2} ${y0 - 2} ${x1 - x0 + 4} ${y1 - y0 + 4}`);
    el('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: 'none', stroke: '#ccc', 'stroke-dasharray': '2 2', 'vector-effect': 'non-scaling-stroke' }, pv);
    for (const k of EX.sel) el('polyline', { points: EX.skel.edges[k][2].map(p => p.join(',')).join(' '), fill: 'none', stroke: '#17171a', 'stroke-width': EX.skel.sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, pv);
  }
  function bindExtract() {
    const svg = $('#exCanvas');
    $('#exLoad').addEventListener('click', () => loadExGlyph($('#exGlyph').value.trim()));
    $('#exClear').addEventListener('click', () => { EX.sel = new Set(); renderEx(); });
    $('#exCancel').addEventListener('click', () => $('#extract').close());
    $('#exGlyph').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); loadExGlyph($('#exGlyph').value.trim()); } });
    svg.addEventListener('pointerdown', e => {
      if (!EX.skel) return;
      EX.drag = { p0: svgPoint(e, svg), moved: false, target: e.target };
      capture(svg, e);
    });
    svg.addEventListener('pointermove', e => {
      if (!EX.drag) return;
      const p = svgPoint(e, svg), d = EX.drag;
      if (Math.hypot(p.x - d.p0.x, p.y - d.p0.y) < 1.5 && !d.moved) return;
      d.moved = true; d.p1 = p;
      const r = svg.querySelector('.band') || el('rect', { class: 'band', fill: 'rgba(216,52,30,.08)', stroke: '#d8341e', 'vector-effect': 'non-scaling-stroke', 'stroke-dasharray': '3 2', 'pointer-events': 'none' }, svg);
      r.setAttribute('x', Math.min(d.p0.x, p.x)); r.setAttribute('y', Math.min(d.p0.y, p.y));
      r.setAttribute('width', Math.abs(p.x - d.p0.x)); r.setAttribute('height', Math.abs(p.y - d.p0.y));
    });
    svg.addEventListener('pointerup', () => {
      const d = EX.drag; EX.drag = null;
      if (!d || !EX.skel) return;
      if (d.moved) {
        const xa = Math.min(d.p0.x, d.p1.x), xb = Math.max(d.p0.x, d.p1.x), ya = Math.min(d.p0.y, d.p1.y), yb = Math.max(d.p0.y, d.p1.y);
        EX.skel.edges.forEach((e, k) => { const pts = e[2]; if (pts.filter(([x, y]) => x >= xa && x <= xb && y >= ya && y <= yb).length / pts.length >= 0.8) EX.sel.add(k); });
      } else if (d.target.dataset && d.target.dataset.k !== undefined) {
        const k = +d.target.dataset.k; EX.sel.has(k) ? EX.sel.delete(k) : EX.sel.add(k);
      }
      renderEx();
    });
    $('#exSave').addEventListener('click', async () => {
      const box = $('#exErrors'); box.textContent = '';
      try {
        const d = await api('/api/form/new', { component: $('#exComp').value.trim(), name: $('#exName').value.trim(), kind: $('#exKind').value,
          glyph: EX.glyph, edges: [...EX.sel].sort((a, b) => a - b), owner: me(), note: $('#exNote').value.trim() });
        S.comps[d.component.component] = d.component; refreshCompNames(); renderCompList();
        say(`已建写法 ${d.form}`);
        $('#extract').close();
        if (EX.glyph === S.cur && S.rec) {
          checkpoint();
          const p = EX.part >= 0 ? S.rec.parts[EX.part] : null;
          const np = { component: d.component.component, form: d.form, ...d.placement, origin: 'manual' };
          if (p) { Object.assign(p, np); delete p.note; delete p.rotationDeg; } else { S.rec.parts.push(np); S.sel = S.rec.parts.length - 1; }
          touch(); renderAll();
          say(`已建写法 ${d.form}，并用在这个字里（记得保存这个字）`);
        }
        if (S.comp === d.component.component) openComp(d.component.component);
      } catch (e) { for (const m of (e.data ? e.data.errors : [e.message])) el('div', { class: 'e', text: m }, box); }
    });
  }

  addEventListener('beforeunload', e => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });
  window.XZ = { S, placePoint, partBox, setBox, openGlyph, save, restore, openExtract, openComp, forms };
  init().catch(e => say('启动失败：' + e.message, true));
}
