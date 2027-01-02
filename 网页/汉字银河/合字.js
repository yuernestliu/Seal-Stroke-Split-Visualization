/* 本层合字。进度按字保存，跨层去重。指定题目可重复练习，自由合字可在同一配方的不同结果中选择。 */
(function () {
  'use strict';
  const HUES = ['#ff8163', '#7fb8f7', '#ecba55', '#6fcfab'], light = hex => [1, 3, 5].map(i => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));
  const PAINT = HUES.map(light), INK = light('#fff1de'), GOLD = light('#ffdca8');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const ease = u => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
  const KEY = '汉字银河.合字';
  const OLD = { key: '汉字宇宙.合字', less: '㐅㐰㑴㒫㔾㙶㡯㫺㬰䑞䫉䲷丗丣乞亏亾仌冄冋卝卪厹叡囘岳巛巵幸廩弍戼旣朮杀灋炗畗睆矩臯荂褎雟𠀒𠄎𠄢𠈃𠛹𠧢𠨧𠬞𠻝𠼡𠾂𡆧𡈹𡍬𡰥𡴀𡿮𢍮𢏚𢑚𢧤𢨋𣦵𣪊𣬈𤋯𤐫𦟀𨑒𨾀𩠐𩫏𪄿𪉷𪏯𪓑', more: '慎散畾𠃊𥄎' };      // 改名以前的进度存的是编号：把那时有、后来并掉的字补回来，后来才加的去掉，就能认出是哪个字
  function Merge({ info, ids, legacyCount, sky, star, onFind, onState }) {
    const book = new Map(), targets=[], pool=new Set();
    for(const i of ids){
      const k=info(i).kids;
      if(k.length<2||k.length>6||!k.every(Number.isInteger)) continue;
      const key=signature(k);
      if(!book.has(key))book.set(key,[]);
      book.get(key).push(i); targets.push(i); k.forEach(x=>pool.add(x));
    }
    const targetSet=new Set(targets);
    const item=i=>({i,x:0,y:0,s:0,born:clock,live:1,glow:0,set:false});
    let have=[],found=new Set(),saved=new Set(),sent=0,pot=[],gone=[],show=null,ghost=null,open=0,want=0,clock=0,idle=0,wait=0,scroll=0,hoverItem=null,drag=null,B={x:0,y:0,w:1,h:1};
    let feedback='',hinted=false,free=false,solved=false,deck=[],choices=[];
    function signature(a) {return a.slice().sort((x,y)=>x-y).join();}
    function shuffle(a){
      for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[j],a[i]]=[a[i],a[j]];}
      return a;
    }
    function load(){
      let state=null;
      try{
        state=JSON.parse(localStorage.getItem(KEY)||'null');
        if(!state){
          const old=JSON.parse(localStorage.getItem(OLD.key)||'null');
          if(old){
            const was=Array.from({length:legacyCount},(_,i)=>info(i).label).filter(c=>!OLD.more.includes(c)).concat([...OLD.less]).sort((a,b)=>a.codePointAt(0)-b.codePointAt(0));
            state={found:old.found.map(i=>was[i]).filter(Boolean),sent:old.sent};
          }
        }
      }catch{}
      if(state&&Array.isArray(state.found)){saved=new Set(state.found);sent=state.sent||0;}
      found=new Set(targets.filter(i=>saved.has(info(i).label)));
      for(const i of found)sky.lit(star(i));
    }
    function save(){
      try{localStorage.setItem(KEY,JSON.stringify({found:[...saved],sent}));}catch{}
    }
    function clear(){
      if(show)sky.lit(star(show.i),true);
      pot=[];gone=[];show=null;drag=null;hoverItem=null;wait=scroll=idle=0;
      choices=[];feedback='';hinted=solved=false;
    }
    function task(i){
      if(!targetSet.has(i))return false;
      clear();free=false;ghost=i;
      const needed=new Set(info(i).kids);
      const others=shuffle([...pool].filter(x=>!needed.has(x))).slice(0,Math.max(0,8-needed.size));
      have=shuffle([...needed,...others]).map(item);
      onState();sky.wake();return true;
    }
    function random(){
      if(!deck.length)deck=shuffle(targets.filter(i=>!found.has(i)));
      if(!deck.length)deck=shuffle(targets.slice());
      if(deck.length>1 && deck.at(-1)===ghost)deck.unshift(deck.pop());
      else if(deck.length===1 && deck[0]===ghost && targets.length>1)deck=shuffle(targets.filter(i=>i!==ghost));
      task(deck.pop());
    }
    function sandbox(){
      clear();free=true;ghost=null;
      // 前几个构件至少能组成一个字，其余构件可滚动或按名称加入。
      const lead=targets[Math.floor(Math.random()*targets.length)];
      have=[...new Set([...info(lead).kids,...shuffle([...pool])])].map(item);
      onState();sky.wake();
    }
    function reject(message){
      feedback=message;
      for(const p of pot){p.back=true;gone.push(p);}
      pot=[];choices=[];wait=0;onState();
    }
    function tryMerge(selected){
      const key=signature(pot.map(p=>p.i));
      const matches=book.get(key)||[];
      if(!free){
        const parts=info(ghost).kids;
        if(pot.length<parts.length)return;
        if(!matches.includes(ghost))return reject('再试一次，或点「提示」看需要哪些构件');
      }else if(selected===undefined){
        const longer=wait<2.6 && targets.some(i=>{
          const a=info(i).kids.slice();
          if(a.length<=pot.length)return false;
          for(const p of pot){const j=a.indexOf(p.i);if(j<0)return false;a.splice(j,1);}
          return true;
        });
        if(longer)return;
        if(!matches.length)return reject('这组构件在本层没有对应的合字题');
        if(matches.length>1){ choices=matches;onState();return; }
      }
      const i=free?(selected??matches[0]):ghost;
      if(!matches.includes(i))return;
      const c=info(i), left=pot.slice(), first=!found.has(i);
      const parts=c.kids.map((k,j)=>{
        const p=left.splice(left.findIndex(x=>x.i===k),1)[0];
        return {...p,j,r:window.Geo.region(c.fine(),j),x0:p.x,y0:p.y};
      });
      show={i,c,g:c.fine(),parts,t:0,first};pot=[];choices=[];idle=0;solved=true;
      feedback=(first?'合成了「':'再次合成「')+c.label+'」';
      if(first){found.add(i);saved.add(c.label);deck=deck.filter(k=>k!==i);save();}
      onFind(i,first);onState();
    }
    function leave(){
      if(!show)return;
      gone.push({fly:true,i:show.i,g:show.g,x:center().x,y:center().y,s:center().s,t:0,first:show.first});
      show=null;onState();
    }
    // ------------------------------------------------------------ 摆放
    const tall = () => B.h > B.w * 1.15, center = () => ({ x: B.x + B.w / 2, y: B.y + B.h * (tall() ? 0.385 : 0.405), s: clamp(Math.min(B.h * 0.215, B.w * 0.46), 65, 210) });
    const grid = () => { const t = tall(), step = t ? clamp(B.w / 6.2, 54, 70) : 74, rows = t && B.h>805 && have.length>10 ? 3 : B.h<550 ? 1 : 2, cols = Math.max(1, Math.floor((B.w - 32) / step)); return { step, rows, cols, y: B.y + B.h - (t ? 58 : 54) - (rows - 1) * (step + 10), size: t ? 36 : 40 }; };
    function slots(dt) {
      const q = grid(), page = q.cols * q.rows, max = Math.max(0, Math.ceil(have.length / q.rows) - q.cols) * q.step; scroll = clamp(scroll, 0, max);
      const n = Math.min(have.length, page), across = Math.min(q.cols, Math.ceil(have.length / (have.length > page ? q.rows : Math.ceil(n / q.cols)))), rows = have.length > page ? q.rows : Math.ceil(have.length / q.cols), x0 = B.x + B.w / 2 - (Math.min(across, q.cols) - 1) * q.step / 2;
      have.forEach((h, k) => {
        const col = have.length > page ? Math.floor(k / rows) : k % across, row = have.length > page ? k % rows : Math.floor(k / across), x = x0 + col * q.step - (have.length > page ? scroll : 0), y = q.y + (q.rows - rows) * (q.step + 10) + row * (q.step + 10);
        if (!h.set) { h.x = x; h.y = y + 30; h.set = true; } const f = 1 - Math.exp(-dt * 9); h.x += (x - h.x) * f; h.y += (y - h.y) * f; h.s = q.size;
      });
      return q;
    }

    function frame(pen, box, dt) {
      B = box; clock += dt; open += (want - open) * (1 - Math.exp(-dt * 5)); if (Math.abs(want - open) < 0.004) open = want;
      if (!open) { pot = []; gone = []; show = null; return false; }
      const q = slots(dt), m = center(); idle += dt; 
      // 中间的影子
      if (ghost !== null && !show && !solved) { const c = info(ghost), a = 0.27 * open * (pot.length ? 0.6 : 1) * (0.85 + 0.15 * Math.sin(clock * 1.3)); pen.write(c.fine(), m.x, m.y, m.s, m.s, a, 1, INK); pen.text(c.label, m.x, m.y + m.s * 0.5 * Math.max(0.5, c.fine().h) + 26, 17, 0.55 * open * (pot.length ? 0.6 : 1)); }
      // 点提示后，题目需要的构件发亮
      const hint=hinted && ghost!==null && !solved ? new Set(info(ghost).kids) : null;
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
      if (drag?.h && drag.moved) pen.write(info(drag.h.i).g, drag.x, drag.y, drag.h.s * 1.35, drag.h.s * 1.35, 1.2, 1, INK);
      if (pot.length > 1 && !choices.length) { wait += dt; if (wait > 0.8) tryMerge(); } else if (pot.length) wait += dt;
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
        if (free && show.t > 5.2) leave();
      }
      // 飞回银河里自己的那颗星；合不成的退回去
      gone = gone.filter(p => {
        p.t = (p.t || 0) + dt;
        if (p.back) { const u = p.t / 0.55; if (u > 1) return false; pen.write(info(p.i).g, p.x + Math.sin(p.t * 34) * 7 * (1 - u), p.y + u * u * 60, p.s, p.s, (1 - u) * 0.9, 1, INK); return true; }
        const u = clamp(p.t / 1.25, 0, 1), e = ease(u), at = sky.where(star(p.i)), x = lerp(p.x, at.x, e), y = lerp(p.y, at.y, e) - Math.sin(e * Math.PI) * 40, s = lerp(p.s, 5, e);
        pen.write(p.g, x, y, s, s, 1.0 * (1 - smooth(0.8, 1, u)) * open, 1, INK); pen.spark(x, y, 2.4 * e * open, 14 + 16 * e, GOLD);
        if (u >= 1) { sky.lit(star(p.i), true); return false; } return true;
      });
      return true;
    }

    const near = (x, y) => { let b = null, bd = 1; for (const h of have) { const d = Math.hypot(x - h.x, y - h.y) / Math.max(26, h.s * 0.8); if (d < bd) { bd = d; b = h; } } return b; };
    function add(h, x, y) { if(!free && solved)task(ghost);
      if(show)leave();
      if(pot.length >= (free?6:info(ghost).kids.length))return;
      solved=false;choices=[];feedback=''; pot.push({ i: h.i, x: x ?? h.x, y: y ?? h.y, s: h.s }); wait = idle = 0; onState(); }
    load(); // 进入合字之前，字表的「还没合过」也要能读出已有进度。
    return {
      get active() { return want > 0; }, get showing() { return open > 0.004; }, get found() { return found.size; }, get now() { return show && show.t > 0.9 ? show : null; }, center,
      get total(){return targets.length;}, get targets(){return targets;}, get pool(){return pool;},
      get target(){return ghost;},get free(){return free;}, get solved(){return solved;},
      get answer(){return show?.i??ghost;},get choices(){return choices;},
      get picked(){return pot.map(p=>info(p.i).label);},
      get message(){return feedback || (hinted && !free? info(ghost).kids.map(x=>info(x).label).join(' ＋ '):'');},
      can:i=>targetSet.has(i), done:i=>found.has(i), random, task, sandbox,
      choose(i){if(choices.includes(i))tryMerge(i);},
      hint(){hinted=!hinted;feedback='';onState();sky.wake();},
      undo(){pot.pop();wait=0;feedback='';choices=[];onState();},
      insert(i){const h=have.find(x=>x.i===i);if(h){add(h,B.w/2,B.h-70);sky.wake();}},
      start(){load();want=1;deck=[];const first=targets.find(i=>!found.has(i));task(first??targets[0]);},
      stop(){want=0;if(show)leave();pot=[];drag=null;},
      reset(){for(const i of found){sky.lit(star(i),false);saved.delete(info(i).label);}save();this.start();},
      frame, hit: (x, y) => near(x, y), hover(h) { const c = h !== hoverItem; hoverItem = h; return c; },
      wheel(d) { scroll += d; },
      down(x, y) {
        const m = center(), p = pot.findIndex(q => Math.hypot(x - q.x, y - q.y) < q.s * 0.6); if (p >= 0) { pot.splice(p, 1); choices=[]; wait = 0; onState(); return true; }
        const h = near(x, y); if (h) { drag = { h, x, y, x0: x, y0: y, s0: scroll, moved: false }; return true; }
        if (y > grid().y - 50) { drag = { h: null, x, y, x0: x, y0: y, s0: scroll, moved: false }; return true; }
        if (free && show && Math.hypot(x - m.x, y - m.y) < m.s * 0.7) { leave(); return true; } return false;
      },
      move(x, y) { if (!drag) return; drag.x = x; drag.y = y; if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) > 8) { drag.moved = true; if (drag.h && Math.abs(x - drag.x0) > Math.abs(y - drag.y0) * 1.4) drag.h = null; } if (drag.moved && !drag.h) { drag.moved = true; scroll = drag.s0 - (x - drag.x0); } },
      up(x, y) { const d = drag; drag = null; if (!d || !d.h) return; if (!d.moved) add(d.h); else if (y < grid().y - 30) add(d.h, x, y); },
      peek: () => ({ have: have.map(h => info(h.i).label).join(''), pot: pot.map(p => info(p.i).label).join(''), ghost: ghost !== null && info(ghost).label, show: show && show.c.label, found: found.size, sent, moves: targets.length-found.size }),
      tap(label) { const h = have.find(x => info(x.i).label === label); if (h) add(h); return !!h; },
    };
  }
  window.Merge = Merge;
})();
