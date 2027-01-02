/* 汉字银河：把数据、星空、拆字、构件、合字、校字、介绍、音乐连起来。
   数据来自 数据.js（由 构建.py 生成）。星空怎么动在 星空.js，怎么画在 银河.js；拆字、构件、合字、校字各一个文件。

   页面有四种样子（mode）：sky 银河，read 看一个字，parts 构件表，merge 合字。底下那根滑杆在每种样子里管一件事，见 DIAL。 */
{
  const U = window.UNIVERSE, G = window.Geo, $ = s => document.querySelector(s), body = document.body.classList;
  const word = $('#word'), kin = $('#kin'), tip = $('#tip'), scrub = $('#scrub input'), ends = document.querySelectorAll('#scrub span'), q = $('#q'), box = $('#search'), book = $('#book');
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)'), narrow = () => window.innerWidth <= 760, plain = () => location.pathname + location.search;

  // ---------------------------------------------------------------- 字
  const study=window.Study(U,window.STUDY_DATA), {rows,at,by}=study, stars=U.chars.length, cache=new Map();
  function info(i) {
    let c = cache.get(i);
    if (!c) {
      const r = rows[i]; let g = null, f = null;
      c = { i, label: r[0], raw: r[3], get rank(){return study.rank(i)}, get used(){return study.uses[i]}, kids: r[8], own: r[9], more: r[10] || null, story: r[11], old: r[12], code: r[14], from: r[15], fit: r[16], to: r[17], made: i >= stars && i < study.vectors,
        get g() { return g || (g = G.glyph(r[3], r[9])); }, fine() { return f || (f = G.glyph(r[3], r[9], true)); } };      // 用到时才解开
      cache.set(i, c);
    }
    return c;
  }
  function users(i) { const seen = new Set([i]), todo = [i]; while (todo.length) for (const j of by[todo.pop()] || []) if (!seen.has(j)) { seen.add(j); todo.push(j); } seen.delete(i); return [...seen].filter(k=>study.set.has(k)); }      // 用到它的字，隔几层都算
  const heads = new Set(U.heads);
  const nodes = rows.map((r, i) => {
    const gold = i<study.vectors && !r[8].length, used = Math.min(1, Math.log1p(r[7]) / (gold ? 6 : 4.1));
    return { i, label: r[0], x: r[4], y: r[5], d: r[13], gold, big: heads.has(i), mag: gold ? 0.12 + 0.88 * used : r[6] === 2 ? 0.92 : r[6] ? 0.56 : 0.08 + 0.42 * used };
  });

  study.positions(nodes);
  // ---------------------------------------------------------------- 场景
  const link = decodeURIComponent(location.hash.slice(1)).match(/^(?:(字|件|拆|校|页)=(.+)|合字|构件|帮忙看看)$/);
  const later = get => {                                    // 构件表和合字要等星空建好才能建，先占个位置
    const o = {}; for (const k of ['active', 'showing']) Object.defineProperty(o, k, { get: () => (get() ? get()[k] : false) });
    for (const k of ['frame', 'hit', 'hover', 'wheel', 'down', 'move', 'up']) o[k] = (...a) => get()[k] && get()[k](...a); return o;
  };
  let table = null, merge = null, mend = null, last = '', home = null, roll = 0;      // home：看完字回到哪里，'parts' 是构件表
  const split = window.Split({ info }), sheet = later(() => table), forge = later(() => merge);
  split.wheel = d => { roll = Math.max(0, Math.min(1, split.at() + d * 0.0016)); split.seek(roll); };
  const sky = window.Sky({
    canvas: $('#sky'), ink: $('#ink'), nodes, river: U.river, zones: U.zones, intro: !link, scenes: [split, sheet, forge],
    glyph: (n, fine) => (fine ? info(n.i).fine() : info(n.i).g),
    onPick(n, scene) {
      if (!scene) return open([n.i], n);
      if (scene === sheet) return open([n.i], null, { x: n.px, y: n.py });
      if (split.roots.length === 1 && split.roots[0] === n) return split.at() > 0.5 ? split.replay() : split.done();
      if (n.i !== null && n.i !== undefined) open([n.i], null, { x: n.px, y: n.py });
    },
    onHover: showTip, onZoom: r => body.toggle('zoomed', r > 1.3),
    onEmpty: scene => { if (!scene) closeSearch(); else if (scene === split) shut(); else if (scene === sheet) hideParts(); },
    onFrame: place,
  });
  const star = i => nodes[study.anchor(i)], mode = () => (split.active ? 'read' : merge && merge.active ? 'merge' : table && table.active ? 'parts' : 'sky');
  sky.select(study.ids,true);
  table = window.Table({ info, groups:study.groups, sky, star });
  merge = makeMerge();
  const music = window.Music({ button: $('#music'), onNote: (u, v) => sky.glint(0.06 + 0.88 * u, 0.6 + 0.6 * v) });

  // ---------------------------------------------------------------- 底下的滑杆
  const DIAL = {
    sky: { ends: ['远', '近'], label: '拉远与拉近', get: () => sky.level(), set(t) { sky.level(t); body.add('met'); } },
    read: { ends: ['合', '拆'], label: '合拢与拆开', get: () => split.at(), set: t => split.seek(t) },
    parts: { ends: ['少', '多'], label: '认得最常用的几个构件', get: () => table.first() / table.size, set: t => learn(Math.max(1, Math.round(t * table.size))) },
  };
  let dialed = '';
  function dial() {
    const m = mode(), d = DIAL[m]; if (m !== dialed) { dialed = m; $('#scrub').classList.toggle('off', !d); if (d) { d.ends.forEach((t, k) => { ends[k].textContent = t; }); scrub.setAttribute('aria-label', d.label); } }
    if (d && document.activeElement !== scrub) scrub.value = d.get() * 1000;
  }
  scrub.addEventListener('input', () => { const d = DIAL[mode()]; if (d) d.set(scrub.value / 1000); sky.wake(); }); scrub.addEventListener('change', () => scrub.blur());

  // ---------------------------------------------------------------- 看一个字（或几个字）
  function open(list, node, from) {
    if(!list.length)return;
    if (merge.active) endMerge();
    $('#tryWord').hidden=list.length!==1||!merge.can(list[0]);
    if (table.active) { home = 'parts'; table.hide(); sky.glow(null); body.remove('parting'); $('#parts').setAttribute('aria-pressed','false'); hint(''); } else if (!split.active) { home = null; sky.keep(); }
    const first = split.roots.length ? split.roots[0] : null; tip.hidden = true; relate(null); body.add('reading', 'met');
    const n = node || star(list[0]);
    if (!from) from = list.length > 1 ? null : first ? { x: window.innerWidth / 2, y: window.innerHeight * 0.3 } : sky.where(n);
    split.show(list, from); if (RM.matches) split.done(); if (!first) sky.near(n);
    music.chime(n.u); say(list); family(list);
    body.toggle('whole', split.simple); body.toggle('single', list.length === 1); body.toggle('made', list.length === 1 && info(list[0]).made); if (mend && mend.active && mend.at !== list[0]) mend.shut();
    const h = '#拆=' + encodeURIComponent(list.map(i => info(i).label).join('')); if (h !== last) { last = h; go(h); }
    sky.wake();
  }
  function shut(quiet) {
    if (!split.active) return; split.hide(); if (mend) { mend.shut(); mend.quiz(false); } word.className = ''; kin.className = ''; body.remove('reading', 'whole', 'single', 'made'); tip.hidden = true; last = ''; hint('');
    if (!quiet) { if (home === 'parts') showParts(); else { sky.back(); go(plain()); } } home = null; sky.wake();
  }
  function go(u) { try { if (decodeURI(new URL(u, location.href).href) !== decodeURI(location.href)) history.pushState(null, '', u); } catch (e) { /* 有的浏览器不许 file:// 页面改地址，忽略 */ } }
  window.addEventListener('popstate', () => route(true));

  // 释文和故事。没有写故事的，放一句《说文》原文
  const entry=$('#entry'), original=$('#original');
  original.onclick=()=>{
    const c=split.roots[0]?.label, record=window.STUDY_DATA.entries?.[c];
    if(!record)return;
    $('#entryTitle').textContent='《说文解字》 · '+c;
    entry.querySelector('p').textContent=record[0];
    entry.querySelector('small').textContent='首条说解 · 项目整理本 '+record[1];
    entry.showModal();
  };
  entry.querySelector('button').onclick=()=>entry.close();
  function say(list, mid) {
    const c = info(list[0]); word.className = mid ? 'mid' : '';
    original.hidden=!!mid || list.length!==1 || !window.STUDY_DATA.entries?.[c.label];
    if(list.length>1){word.querySelector('b').textContent=word.querySelector('p').textContent='';return;}
    word.querySelector('b').textContent = c.label; const p = word.querySelector('p');
    const tag=!study.set.has(c.i)?'本层所用构件':study.pending(c.i)?'繁简对应待核':study.source(c.i)==='替换字形'?'替换字形':'';
    p.textContent = (mid ? c.label + '　' : '') + (tag?tag+' · ':'') + (c.story || c.old); p.className = c.story ? '' : 'old'; word.dataset.at = mid ? 'mid' : 'side';
  }
  function place() {
    dial();
    if (split.active) {
      const b = sky.box(), small = b.w <= 760; split.cap = small && split.roots.length === 1 && !split.simple ? word.offsetHeight + 12 : 0;
      const r = split.place(b); if (!r || split.roots.length > 1) return;
      const w = word.offsetWidth, h = word.offsetHeight, x = small ? Math.max(12, Math.min(b.w - w - 12, r.x - w / 2)) : Math.min(b.w - w - 14, r.x + r.size * 0.5 * Math.max(0.5, r.g.w) + 46), y = small ? r.y + r.size * 0.5 * r.g.h + 14 : r.y - h / 2;
      word.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; word.classList.add('on');
    } else if (merge && merge.active) {
      const on = !!merge.now, m = merge.center(); word.classList.toggle('on', on);
      if (on) word.style.transform = `translate(${Math.round(m.x - word.offsetWidth / 2)}px, ${Math.round(m.y + m.s * 0.5 + 22)}px)`;
    }
  }
  // 基本构件已经拆到头了：下面轻轻放几个用到它的字，好接着逛
  let settle = 0;
  function family(list) {
    kin.textContent = ''; kin.className = ''; const i = list[0]; if (list.length > 1 || !split.simple) return;
    const l = (by[i] || []).filter(k=>study.set.has(k)).sort((a, b) => (info(b).story ? 2 : 0) + info(b).rank - (info(a).story ? 2 : 0) - info(a).rank);
    for (const k of l.slice(0, narrow() ? 7 : 11)) { const b = document.createElement('button'); b.title = info(k).label; b.setAttribute('aria-label', info(k).label); b.append(svg(k)); b.addEventListener('click', () => open([k], null, { x: b.getBoundingClientRect().x + 28, y: b.getBoundingClientRect().y + 30 })); kin.append(b); }
    if (l.length) { kin.className = 'on'; clearTimeout(settle); settle = setTimeout(() => { if (kin.className) kin.className = 'on live'; }, 450); }      // 等一下再能点：不然手指点构件的同一下会落到刚冒出来的按钮上
  }
  function svg(i, tint) {                                   // 小篆做成一张小图；给了 tint 就按部件上色
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), g = info(i).fine().segs, d = [];
    for (let j = 0; j < g.length; j += 8) { const k = tint ? g[j + 7] : 0; d[k] = (d[k] || '') + (g[j + 4] === 0 || !d[k] ? `M${g[j].toFixed(3)} ${g[j + 1].toFixed(3)}` : '') + `L${g[j + 2].toFixed(3)} ${g[j + 3].toFixed(3)}`; }
    d.forEach((v, k) => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', v); if (tint) p.style.stroke = tint[k % tint.length]; s.append(p); });
    s.setAttribute('viewBox', '-0.55 -0.55 1.1 1.1'); s.setAttribute('aria-hidden', 'true'); return s;
  }

  // ---------------------------------------------------------------- 停在一颗星上：是构件，用到它的字都亮；是合体字，它的构件亮起来、写出名字
  let hang = 0, held = null;
  function relate(n) {
    if (n === held) return; held = n; clearTimeout(hang);
    hang = setTimeout(() => {
      if (!n || mode() !== 'sky') return sky.mark(null);
      const l = [...new Set(info(n.i).kids.filter(k => typeof k === 'number'))]; sky.mark((l.length ? l.filter(i=>study.set.has(i)) : users(n.i)).map(star).concat(n), l.length ? '构' : '用');
    }, n ? 170 : 90);
  }
  function showTip(n, x, y, scene) {
    if (!scene) relate(n); const i = n && n.i; if (i === null || i === undefined || split.active && split.roots.length === 1 && split.roots[0] === n || merge.active && merge.now) { tip.hidden = true; return; }
    const c = info(i); tip.textContent = ''; const b = document.createElement('b'); b.textContent = c.label; tip.append(b, scene ? c.story || c.old : ''); tip.hidden = false;
    if (!c.kids.length && c.used && (!scene || scene === sheet)) { const s = document.createElement('small'); s.textContent = `${c.used} 个字里有它`; tip.append(s); }
    tip.style.left = Math.min(x + 18, window.innerWidth - tip.offsetWidth - 10) + 'px'; tip.style.top = Math.max(10, Math.min(y + 18, window.innerHeight - tip.offsetHeight - 10)) + 'px';
  }

  // ---------------------------------------------------------------- 找字、写名字：写着写着就拆开
  const searching = () => box.classList.contains('open');
  function find(s, global=false) {
    const list = [], none = [], old = [], made = [];
    for (const c of [...s.replace(/\s/g, '')].slice(0, 6)) {
      const i = study.resolve(c,global); if (i !== undefined) list.push(i); else if (/\p{Script=Han}/u.test(c)) none.push(c);
      if (i!==undefined && U.note[c]===i && info(i).label!==c) old.push(`「${c}」写作「${info(i).label}」`); else if (i!==undefined && info(i).made) made.push(info(i).label);
    }
    return { list, none, old, made };
  }
  const remark = r => [r.none.length && `当前范围未收「${r.none.join('')}」`, r.made.length && r.list.length > 1 && `「${r.made.join('')}」《说文》里没有，是照部件拼的`, r.old.length && `《说文》里，${r.old.join('，')}`].filter(Boolean).slice(0, 2).join('；');
  function openSearch() { if (merge.active) return choose('merge'); box.classList.add('open'); $('#qopen').setAttribute('aria-expanded', 'true'); q.tabIndex = 0; q.focus(); }
  function closeSearch() { if (!searching()) return; box.classList.remove('open'); $('#qopen').setAttribute('aria-expanded', 'false'); q.tabIndex = -1; q.value = ''; asked=''; q.blur(); hint(''); }
  function hint(s) { const h = $('#note'); h.textContent = s; h.classList.toggle('on', !!s); }
  let asked = '';
  function ask() {
    const r = find(q.value), key = r.list.join();
    if (r.list.length && key !== asked) open(r.list);
    if (!key && asked) { shut(true); sky.back(); go(plain()); }
    const levels=r.none.length===1 ? study.matches(r.none[0],true).map(i=>study.levels.get(i)) : [];
    hint(remark(r)+(levels.length?'，可在「'+study.titles[Math.min(...levels)]+'」查看':''));
    asked = key;
  }
  $('#ask').addEventListener('click', openSearch);
  $('#qopen').addEventListener('click', () => (searching() ? closeSearch() : openSearch()));
  q.addEventListener('input', e => { if (!e.isComposing) ask(); });
  q.addEventListener('compositionend', ask);
  q.addEventListener('keydown', e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter') { asked = ''; ask(); q.blur(); } if (e.key === 'Escape') closeSearch(); e.stopPropagation(); });

  // ---------------------------------------------------------------- 构件：所有的基本构件排成一张表
  let place0 = new Map(table.order.map((i, n) => [i, n + 1])), need = new Uint16Array(rows.length);      // need：最少要认得用得最多的前几个构件，才看得懂这个字
  function want(i) {
    if (need[i]) return need[i]; const c = info(i); if (!c.kids.length) return (need[i] = place0.get(i) || 9999);
    let m = 0; need[i] = 9999; c.kids.forEach((k, j) => { const l = typeof k === 'number' ? [k] : c.more && c.more[j] ? c.more[j][0] : k[0] === '*' ? [] : [at.get([...k][0])]; for (const x of l) m = Math.max(m, typeof x === 'number' ? want(x) : x === undefined ? 9999 : 0); });
    return (need[i] = m || 9999);
  }
  let known = null;
  function count() { if (known) return; known = new Uint16Array(table.size + 1); for (const i of study.ids) { const w = want(i); if (info(i).kids.length && w <= table.size) known[w]++; } for (let k = 1; k <= table.size; k++) known[k] += known[k - 1]; }
  function learn(n) {
    count(); const all = n >= table.size; table.top(n); sky.glow(all ? null : x => need[x.i] <= n);
    hint(all ? `本层用到 ${table.size} 个构件` : `认得最常用的 ${n} 个，就拆得开 ${known[n]} 个字`);
  }
  function showParts() {
    if (merge.active) endMerge(); shut(true); closeSearch(); home = null; relate(null); body.add('parting', 'met'); $('#parts').setAttribute('aria-pressed', 'true'); sky.fit(); table.show(); learn(table.size); go('#构件'); sky.wake();
  }
  function hideParts(quiet) { if (!table.active) return; table.hide(); sky.glow(null); body.remove('parting'); $('#parts').setAttribute('aria-pressed', 'false'); tip.hidden = true; hint(''); if (!quiet) go(plain()); sky.wake(); }
  $('#parts').addEventListener('click', () => (table.active ? hideParts() : showParts()));

  // ---------------------------------------------------------------- 合字
  function startMerge() { shut(true); hideParts(true); closeSearch(); relate(null); word.className = ''; body.add('merging'); $('#merge').setAttribute('aria-pressed', 'true'); sky.quest(true); sky.fit(); merge.start(); hint(''); go('#合字'); sky.wake(); }
  function endMerge() { merge.stop(); body.remove('merging'); $('#merge').setAttribute('aria-pressed', 'false'); sky.quest(false); word.className = ''; hint(''); sky.wake(); }
  $('#merge').addEventListener('click', () => { if (merge.active) { endMerge(); go(plain()); } else startMerge(); });

  // 每个层次有自己的星、题库和构件统计。合字成果按字共用。
  const layerSelect=$('#level'), picker=$('#picker'), pickQ=$('#pickQ'), pickFilter=$('#pickFilter');
  function button(label,action){
    const b=document.createElement('button'); b.textContent=label;b.onclick=action;return b;
  }
  function refreshPractice(){
    if(!merge)return;
    const title=$('#exercise'), choices=$('#choices'), part=merge.target, answer=merge.answer;
    $('#count').textContent='本层已合成 '+merge.found.toLocaleString('zh-CN')+' / '+merge.total.toLocaleString('zh-CN')+' 字 · 重复只计一次';
    $('#freePlay').setAttribute('aria-pressed',String(merge.free));
    $('#freePlay').textContent=merge.free?'找构件':'自由合字';
    title.replaceChildren();choices.replaceChildren();
    const sayText=document.createElement('strong');title.append(sayText);
    if(merge.choices.length){
      sayText.textContent='同一组构件可以合成几个字，选一个';
      for(const i of merge.choices)choices.append(button(info(i).label,()=>merge.choose(i)));
    }else if(merge.solved){
      sayText.textContent=merge.message;
      if(answer!=null)title.append(button('看拆法',()=>open([answer])));
      title.append(button(merge.free?'再拼一次':'下一题',()=>merge.free?merge.sandbox():merge.random()));
    }else{
      const progress=merge.picked.join(' ＋ ');
      sayText.textContent=merge.message || progress || (merge.free?'点下面的构件，可重复选':'合「'+info(part).label+'」 · 选 '+info(part).kids.length+' 个构件，可重复');
      if(progress)title.append(button('撤回',()=>merge.undo()));
      if(!merge.free)title.append(button('提示',()=>merge.hint()));
    }
  }
  function makeMerge(){
    return window.Merge({info,ids:study.ids,legacyCount:stars,sky,star,
      onFind(i,first){say([i],true);hint('');music.chime(first ? .5 : .2);body.add('met');},
      onState:refreshPractice});
  }
  function changeLayer(n,remember=true){
    if(n===study.level)return;
    const previous=mode(), current=split.active?split.roots.map(x=>x.i):[];
    if(picker.open)picker.close();
    if(entry.open)entry.close();
    if(mend.asking)mend.quiz(false);
    mend.shut();shut(true);hideParts(true);if(merge.active)endMerge();
    closeSearch();hint('');tip.hidden=true;relate(null);sky.mark(null);
    randomDeck=[];study.choose(n);layerSelect.value=n;
    if(remember){
      study.persist();
      try{const u=new URL(location.href);u.searchParams.set('layer',n+1);u.hash='';history.pushState(null,'',u);}catch{}
    }
    sky.select(study.ids);
    table=window.Table({info,groups:study.groups,sky,star});
    merge=makeMerge();place0=new Map(table.order.map((i,k)=>[i,k+1]));need.fill(0);known=null;
    if(!remember)return;
    if(previous==='merge')startMerge();
    else if(previous==='parts')showParts();
    else if(current.length && current.every(i=>study.set.has(i)))open(current);
    else if(current.length)hint('已切换至'+study.name+'，请在本层选字');
    sky.wake();
  }
  layerSelect.value=study.level;
  if(location.protocol!=='file:' && !new URLSearchParams(location.search).has('layer')){
    const u=new URL(location.href);u.searchParams.set('layer',study.level+1);history.replaceState(null,'',u);
  }
  layerSelect.onchange=()=>{changeLayer(+layerSelect.value);layerSelect.blur();};
  let pickMode='read',pickPage=0,pickHits=[],randomDeck=[];
  function choose(mode){
    pickMode=mode;pickPage=0;pickQ.value='';pickFilter.value=mode==='merge'?'merge':'all';
    pickFilter.hidden=mode==='piece';
    for(const o of pickFilter.options)o.disabled=mode==='merge'&&!['new','merge'].includes(o.value);
    $('#pickHeading').textContent=({merge:'搜字练习',read:'本层字表',piece:'选择构件'})[mode]+'　'+study.name;
    pickQ.placeholder=mode==='piece'?'输入构件名称':'输入简体、繁体或多个字';
    picker.showModal();pickQ.focus();pickWords();
  }
  function pickWords(){
    const filter=pickFilter.value,q=[...pickQ.value.trim()].filter(c=>!/\s/.test(c));
    const valid=i=>pickMode==='piece'?merge.pool.has(i):
      filter==='new'?merge.can(i)&&!merge.done(i):filter==='merge'?merge.can(i):
      filter==='split'?info(i).kids.length>=2:filter==='made'?info(i).made:filter==='raw'?i>=study.vectors:true;
    const list=pickMode==='piece'?[...merge.pool]:study.ids;
    pickHits=q.length?[...new Set(q.flatMap(c=>study.matches(c,pickMode==='piece')))].filter(valid):list.filter(valid);
    const help=$('#pickHelp');help.replaceChildren();
    if(!pickHits.length&&q.length){
      const i=study.resolve(q[0])??study.matches(q[0],true).sort((a,b)=>study.levels.get(a)-study.levels.get(b))[0];
      if(i!==undefined && !study.set.has(i) && pickMode!=='piece'){
        const level=study.levels.get(i);
        help.append('「'+q[0]+'」从'+study.titles[level]+'起收录。',button('切到这一层',()=>{
          picker.close();changeLayer(level); if(pickMode==='merge'&&merge.can(i))merge.task(i);else open([i]);
        }));
      }else if(i!==undefined&&pickMode==='merge'&&merge.can(i)&&merge.done(i)){
        help.append('这个字已经合成过。',button('再练一次',()=>{picker.close();merge.task(i);}));
      }else if(i!==undefined&&pickMode==='merge'&&!merge.can(i)){
        help.append('「'+info(i).label+'」'+(study.source(i)==='基本构件'?'是基本构件，可以直接看字形。':'还没有完整的合字拆法。'),button('看字形',()=>{picker.close();open([i]);}));
      }else help.textContent='当前条件没有匹配项，请换一个字或切换筛选。';
    }else help.textContent=pickHits.length.toLocaleString('zh-CN')+' 项 · '+(pickMode==='piece'?'点构件加入，左右滑动也能选':pickMode==='merge'?'点字开始练习，已合成的字也可以再练':'点字看拆法，再点「合这个字」可练习');
    pickPage=0;renderPage();
  }
  function renderPage(){
    const list=$('#pickList'),n=24,end=Math.ceil(pickHits.length/n);
    list.replaceChildren();
    for(const i of pickHits.slice(pickPage*n,pickPage*n+n)){
      const b=button('',()=>{picker.close();if(pickMode==='piece')merge.insert(i);else if(pickMode==='merge')merge.task(i);else open([i]);});
      const c=info(i), modern=study.modernOf.get(i);
      const label=document.createElement('span');label.textContent=c.label+(modern&&modern!==c.label?' · '+modern:'');
      const usage=document.createElement('small');
      usage.textContent=pickMode==='piece'?'加入':pickMode==='merge'?(merge.done(i)?'已合成':c.kids.length+' 个构件'):study.source(i)+(study.pending(i)?' · 待核':'');
      b.append(svg(i),label,usage);list.append(b);
    }
    list.scrollTop=0;$('#pickPage').textContent=(end?pickPage+1:0)+' / '+end;
    $('#prevWords').disabled=!pickPage;$('#nextWords').disabled=pickPage+1>=end;
  }
  $('#prevWords').onclick=()=>{pickPage--;renderPage();};
  $('#nextWords').onclick=()=>{pickPage++;renderPage();};
  pickQ.oninput=e=>{if(!e.isComposing)pickWords();};pickQ.oncompositionend=pickWords;pickFilter.onchange=pickWords;
  pickQ.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter'&&pickHits.length)$('#pickList button').click();};
  $('#dismiss').onclick=()=>picker.close();
  picker.onclick=e=>{if(e.target===picker){const r=picker.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)picker.close();}};
  $('#browse').onclick=()=>choose('read');
  $('#chooseWord').onclick=()=>choose('merge');
  $('#freePlay').onclick=()=>merge.free?choose('piece'):merge.sandbox();
  $('#drawOne').onclick=()=>merge.random();
  function drawRead(amount=1){
    const previous=new Set(split.active?split.roots.map(x=>x.i):[]), list=[];
    while(list.length<Math.min(amount,study.drills.length)){
      if(!randomDeck.length){
        randomDeck=study.drills.slice();
        for(let j=randomDeck.length-1;j>0;j--){
          const k=Math.floor(Math.random()*(j+1));
          [randomDeck[k],randomDeck[j]]=[randomDeck[j],randomDeck[k]];
        }
      }
      const next=randomDeck.pop();
      if(list.includes(next) || (previous.has(next)&&study.drills.length>=previous.size+amount))continue;
      list.push(next);
    }
    closeSearch();hint('');open(list);
  }
  $('#randomRead').onclick=$('#again').onclick=()=>drawRead();
  $('#batch').onclick=()=>drawRead(3);
  $('#tryWord').onclick=()=>{const i=split.roots[0]?.i;if(merge.can(i)){startMerge();merge.task(i);}};

  // ---------------------------------------------------------------- 校字
  mend = window.Mend({ panel: $('#mend'), bar: $('#quiz'), info, find: s => { const r = find(s,true); return { ...r, list: r.list.filter(k => k < stars&&study.deps.has(k)) }; }, svg, study, built: U.built, count: U.chars.length,
    onOpen(on) { body.toggle('mending', on); sky.inset(on && !narrow() ? [376, 0] : [0, 0]); },
    onShow(i) { if (i === null) return shut(); open([i]); split.done(); },
    onAsk(on) { body.toggle('asking', on); } });
  $('#mendopen').addEventListener('click', () => (mend.active ? mend.shut() : mend.open(split.roots[0].i)));

  // ---------------------------------------------------------------- 存图
  function picture() {
    const W = 1200, H = 1600, cv = document.createElement('canvas'), p = cv.getContext('2d'); cv.width = W; cv.height = H;
    const bg = p.createRadialGradient(W / 2, H * 0.4, 60, W / 2, H * 0.45, H * 0.75); bg.addColorStop(0, '#0d1320'); bg.addColorStop(1, '#04060a'); p.fillStyle = bg; p.fillRect(0, 0, W, H);
    for (let i = 0; i < 520; i++) { const a = Math.random() ** 3; p.fillStyle = `rgba(${Math.random() < 0.3 ? '255,220,170' : '225,232,255'},${0.12 + 0.6 * a})`; p.beginPath(); p.arc(Math.random() * W, Math.random() * H, 0.5 + 1.3 * a, 0, 7); p.fill(); }
    const css = (c, a) => `rgba(${c.map(v => Math.round(255 * Math.pow(Math.min(1, v), 1 / 2.2))).join()},${Math.min(1, a)})`, K = 2, B = { x: 0, y: 26, w: W / K, h: H / K - 96 };
    p.lineCap = p.lineJoin = 'round'; p.save(); p.scale(K, K);
    const run = (segs, hw, ok, col, a) => { let old = ''; p.lineWidth = hw * 2; for (let i = 0; i < segs.length; i += 1) { const s = segs[i]; if (!ok(s)) continue; const c = css(col(s), a); if (c !== old) { if (old) p.stroke(); p.strokeStyle = c; p.beginPath(); old = c; } p.moveTo(s[0], s[1]); p.lineTo(s[2], s[3]); } if (old) p.stroke(); };
    const list = (g, f) => { const o = []; for (let i = 0; i < g.segs.length; i += 8) o.push([...f(g.segs[i], g.segs[i + 1]), ...f(g.segs[i + 2], g.segs[i + 3]), g.segs[i + 7]]); return o; };
    split.still({
      shade() {}, part() {}, spark() {},
      write(g, x, y, sx, sy, a, done, paint) { const size = Math.max(sx * g.w, sy * g.h), col = s => (typeof paint === 'function' ? paint(s[4]) : paint), l = list(g, (u, v) => [x + u * sx, y + v * sy]); p.save(); p.shadowBlur = 16; p.shadowColor = 'rgba(255,214,170,.35)'; run(l, Math.max(size / 46, 0.9) / 2 * 1.25, () => true, col, a); p.restore(); },
      line(x0, y0, x1, y1, c, i0, i1, turn) { const low = y1; if (turn && turn > y0 + 8 && turn < y1 - 8) y1 = turn; const g = p.createLinearGradient(x0, y0, x1, y1), m = (y1 - y0) * 0.55; g.addColorStop(0, css(c, i0 * 1.6)); g.addColorStop(1, css(c, i1 * 1.6)); p.strokeStyle = g; p.lineWidth = 0.7; p.beginPath(); p.moveTo(x0, y0); p.bezierCurveTo(x0, y0 + m, x1, y1 - m, x1, y1); p.lineTo(x1, low); p.stroke(); },
      text(s, x, y, size, a) { p.fillStyle = `rgba(230,220,203,${a})`; p.font = `400 ${size}px ${getComputedStyle(document.body).fontFamily}`; p.textAlign = 'center'; p.textBaseline = 'middle'; p.fillText(s, x, y); },
    }, B);
    p.restore();
    p.font = `400 34px ${getComputedStyle(document.body).fontFamily}`; p.textAlign = 'center'; p.fillStyle = 'rgba(241,233,219,.92)';
    const c = info(split.roots[0].i), one = split.roots.length === 1, t = one ? c.label + '　' + (c.story || c.old) : ''; let line = '', y = H - 200;
    const made = split.roots.map(r => info(r.i)).filter(k => k.made).map(k => k.label); if (made.length && !one) { p.font = `400 24px ${getComputedStyle(document.body).fontFamily}`; p.fillStyle = 'rgba(149,142,130,.9)'; p.fillText(`「${made.join('')}」《说文》里没有，照部件拼成`, W / 2, H - 128); }
    if (t) { const L = []; for (const ch of t) { if (p.measureText(line + ch).width > W - 280 && !/[，。：；！？]/.test(ch)) { L.push(line); line = ''; } line += ch; } L.push(line); y -= (L.length - 1) * 28; for (const s of L) { p.fillText(s, W / 2, y); y += 58; } }
    p.font = `400 24px ${getComputedStyle(document.body).fontFamily}`; p.fillStyle = 'rgba(149,142,130,.9)'; p.fillText('汉　字　银　河', W / 2, H - 72);
    return cv;
  }
  $('#save').addEventListener('click', () => picture().toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = split.roots.map(r => r.label).join('') + '.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }));

  // ---------------------------------------------------------------- 介绍
  const guide = window.Book({ el: book, U, info, find:s=>find(s,true), svg, study, known: n => (count(), known[Math.min(n,table.size)]), totals: () => mend.totals(),
    act: { level(n){guide.shut();changeLayer(n);}, open(s) { guide.shut(); const r = find(s); if (r.list.length) open(r.list); else {choose('read');pickQ.value=s;pickWords();} }, parts() { guide.shut(); showParts(); }, merge() { guide.shut(); startMerge(); }, quiz() { guide.shut(); if (merge.active) endMerge(); hideParts(true); mend.quiz(true); go('#帮忙看看'); }, name() { guide.shut(); openSearch(); } },
    onOpen(on, page) { body.toggle('booking', on); $('#menu').setAttribute('aria-expanded', String(on)); sky.quiet(on); if (on) { tip.hidden = true; relate(null); closeSearch(); } go(on ? '#页=' + encodeURIComponent(page) : last || (table.active ? '#构件' : plain())); } });
  $('#menu').addEventListener('click', () => (guide.active ? guide.shut() : guide.open()));

  // ---------------------------------------------------------------- 其余按钮
  const back = () => { if (guide.active) return guide.shut(); if (mend.active) return mend.shut(); if (merge.active) { endMerge(); go(plain()); } closeSearch(); if (split.active) shut(); else hideParts(); };
  $('#close').addEventListener('click', back); $('h1').addEventListener('click', () => { home = null; mend.shut(); back(); sky.fit(); });
  document.addEventListener('keydown', e => {
    if (entry.open||picker.open||e.target===layerSelect||e.target === q || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') return back(); if (guide.active) return;
    if (e.key === '/' || e.code === 'Slash') { e.preventDefault(); openSearch(); }      // 用 e.code 认键位：开着中文输入法时，按 / 得到的可能是「、」
    if (e.key === '+' || e.key === '=') sky.zoom(1.6); if (e.key === '-') sky.zoom(1 / 1.6);
    if (e.code === 'KeyM' && !e.repeat) music.toggle();
  });
  let rest = 0;                                             // 在银河里放着不动，界面就淡去，只剩星空
  const stir = () => { if (body.contains('idle')) { body.remove('idle'); sky.quiet(false); } clearTimeout(rest); rest = setTimeout(() => { if (!picker.open && mode() === 'sky' && !searching() && !guide.active) { body.add('idle'); sky.quiet(true); } }, 14000); };
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown']) window.addEventListener(type, stir, { passive: true });
  stir();

  // 网址里 # 后面的：#拆=湘、#校=湘、#构件、#合字、#帮忙看看、#页=怎么玩
  function route(again) {
    if(again&&study.requested()!==study.level)changeLayer(study.requested(),false);
    if(entry.open)entry.close();
    const h = decodeURIComponent(location.hash.slice(1)), m = h.match(/^(字|件|拆|校|页)=(.+)$/); if (guide.active && !(m && m[1] === '页')) guide.shut(true);
    if (m && m[1] === '页') return guide.open(m[2]);
    if (m) { const r = find(m[2]); if (!r.list.length){shut(true);hint(remark(r));return;} if (r.list.length) { open(r.list); hint(remark(r)); if (m[1] === '校' && r.list.length === 1 && !info(r.list[0]).made) mend.open(r.list[0]); } return; }
    if (h === '构件') return table.active || showParts(); if (h === '合字') return merge.active || startMerge(); if (h === '帮忙看看') return mend.quiz(true);
    if (again) { shut(true); hideParts(true); if (merge.active) endMerge(); sky.fit(); }
  }
  if (link) route();
  window.汉字银河 = { sky, split, study, get merge(){return merge;}, get table(){return table;}, mend, guide, info, find, open, picture, mode, learn, users, known: n => { count(); return known[Math.min(n,table.size)]; } };       // 调试和自动检查用
}
