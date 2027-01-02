/* 层内的字可以成为星、题目或检索结果。展开时一并载入它们实际引用的构件。 */
window.Study = function Study(U, D) {
  const titles = ['经典入门', '说文常用', '常用扩展', '项目全库'];
  const N = U.chars.length, vectors = N + U.made.length;
  const rows = U.chars.concat(U.made, D.archive.map(([c,g,raw,bu,draft]) =>
    [c,0,0,raw,0,0,0,0,[],'',0,'',draft ? '拆字初稿：'+draft+'。笔段归属待核。' : '原图骨架 · 拆法待核',0,g,5,0,'']));
  const at = new Map(rows.map((r,i)=>[r[0],i]));
  const order = Array.from(D.labels,c=>at.get(c)), modern = Array.from(D.modern);
  if (order.includes(undefined) || new Set(order).size !== rows.length) throw Error('请同步更新分层数据');
  const levels = new Map(order.map((i,j)=>[i,D.limits.findIndex(n=>j<n)]));
  const modernAt = new Map(modern.map((c,j)=>[c,order[j]]));
  const modernOf = new Map(modern.map((c,j)=>[order[j],c]));
  const by = rows.map(()=>[]);
  const children = rows.map((r,i)=>{
    const links = new Set();
    r[8].forEach((k,j)=>{
      if(Number.isInteger(k)) links.add(k);
      else if(r[10]?.[j]) { for(const x of r[10][j][0]) if(Number.isInteger(x)) links.add(x); }
      else if(at.has(k)) links.add(at.get(k));
    });
    for(const k of links) by[k].push(i);
    return [...links];
  });
  const key = '汉字银河.学习范围';
  let level=3, ids, set, deps, groups, drills;
  const uses = new Uint16Array(rows.length), representatives = new Map();
  function requested(){
    const preset = new URLSearchParams(location.search).get('layer');
    if (/^[1-4]$/.test(preset)) return Number(preset)-1;
    try { const v=localStorage.getItem(key); if (/^[0-3]$/.test(v)) return Number(v); } catch {}
    return 3;
  }
  function choose(n) {
    level=n; ids=order.slice(0,D.limits[n]); set=new Set(ids); deps=new Set(ids);
    representatives.clear(); uses.fill(0);
    for (const root of ids) {
      const seen=new Set([root]), stack=[root];
      while(stack.length) for(const x of children[stack.pop()]){
        if(seen.has(x)) continue;
        seen.add(x); stack.push(x); deps.add(x); uses[x]++;
        if(!representatives.has(x)) representatives.set(x,root);
      }
    }
    groups=U.table.map(([name,l])=>[name,l.filter(i=>deps.has(i)).sort((a,b)=>uses[b]-uses[a])]);
    drills=ids.filter(i=>rows[i][8].length>=2);
  }
  choose(requested());
  function matches(c,all=false) {
    // 同一个简体字可能同时对应原图和可拆的古字，字表保留两种选择。
    const list=new Set([at.get(c),U.note[c],modernAt.get(c),U.simp[c]]);
    return [...list].filter(i=>Number.isInteger(i)&&(all||set.has(i)));
  }
  const resolve=(c,all=false)=>matches(c,all)[0];
  function positions(nodes) {
    // 原有主图保留排布。新增字靠近同部或同构件的星，避开已有星点。
    const occupied=new Map(), cell=10, key=(x,y)=>Math.floor(x/cell)+':'+Math.floor(y/cell);
    function put(n) { const h=key(n.x,n.y); if(!occupied.has(h))occupied.set(h,[]); occupied.get(h).push(n); }
    nodes.slice(0,N).forEach(put);
    for (let i=N;i<nodes.length;i++){
      const n=nodes[i], bu=i>=vectors?D.archive[i-vectors][3]:null;
      const ref=[at.get(bu),...children[i]].find(x=>x<N);
      const anchor=nodes[ref ?? ((i*7919)%N)];
      let best=-1;
      for(let k=0;k<40;k++){
        const a=i*2.39996+k*2.4, d=12+Math.sqrt(k)*13;
        const x=anchor.x+Math.cos(a)*d,y=anchor.y+Math.sin(a)*d;
        let nearest=cell;
        for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){
          for(const v of occupied.get(key(x+dx*cell,y+dy*cell))||[])nearest=Math.min(nearest,Math.hypot(x-v.x,y-v.y));
        }
        if(nearest>best){best=nearest;n.x=x;n.y=y;}
        if(best>=8)break;
      }
      n.d=Math.max(5,Math.min(10,best)); put(n);
    }
  }
  return {titles, rows, at, by, uses, order, modernOf, levels, vectors, matches, resolve, positions, requested, choose,
    get level(){return level},get ids(){return ids},get set(){return set},get deps(){return deps},get groups(){return groups},get drills(){return drills},
    get name(){return titles[level]+' · '+ids.length.toLocaleString('en-US')+' 字'},
    persist(){try{localStorage.setItem(key,level)}catch{}},
    anchor:i=>set.has(i)?i:representatives.get(i)??ids[0],
    rank:i=>levels.get(i)<2?2:levels.get(i)===2?1:0,
    source:i=>i>=vectors?'原图待核':i>=N?'今人补拼':D.fixed.includes(rows[i][0])?'替换字形':rows[i][8].length?'可拆':'基本构件',
    pending:i=>D.pending.includes(rows[i][0])
  };
};
