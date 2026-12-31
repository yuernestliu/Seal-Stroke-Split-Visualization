/* 错名：一块笔画更像哪个别的部件，写进 错名.txt。能查出拆法写错了部件的（系/糸、日/曰、匕/𠤎 这种只差一点的，要整组摆开看）。
   用法：node 检查/错名.mjs（两路并行）　　每行：多像多少、跟它多像、跟自己多像、字、现在的部件、更像的部件、现在的部件一共几块、同一对一共几处 */
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { OUT, read, rows } from './路.mjs';
const K = process.argv[2] === undefined ? -1 : +process.argv[2];
if (K < 0) {                                              // 分成两半同时跑，合起来再数同一对一共几处
  await Promise.all([0, 1].map(k => new Promise((ok, no) => spawn(process.execPath, [fileURLToPath(import.meta.url), String(k)], { stdio: 'inherit' }).on('exit', c => c ? no(new Error('错名 没跑完')) : ok()))));
  const all = [0, 1].flatMap(k => rows(path.join(OUT, `错名-${k}.txt`))), cnt = new Map(); for (const o of all) if (o[0] > 0) { const p = o[4] + o[5]; cnt.set(p, (cnt.get(p) || 0) + 1); }
  all.sort((a, b) => b[0] - a[0]); const F = path.join(OUT, '错名.txt'); fs.writeFileSync(F, all.map(o => [...o, cnt.get(o[4] + o[5]) || 0].join('\t')).join('\n') + '\n');
  console.log('看了', all.length, '块；更像别的部件（多像 0.02 以上）的', all.filter(o => o[0] > .02).length, '块，写进', F); process.exit(0);
}
const d=read('字形.json'), P=read('拆分.json').parts;
const dec=s=>{s=s.replace(/~/g,'\\');const v=[];for(let i=0;i<s.length;i+=2)v.push((s.charCodeAt(i)-35)*90+s.charCodeAt(i+1)-35);const p=[];for(let i=0;i<v.length;i+=2)p.push([v[i],v[i+1]]);return p};
const N=12,Q=4,D=N*N*Q;
function feat(segs){
  let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9; for(const p of segs)for(const [x,y] of p){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
  const w=Math.max(x1-x0,(y1-y0)*.12,1),h=Math.max(y1-y0,(x1-x0)*.12,1),cx=(x0+x1)/2,cy=(y0+y1)/2,f=new Float32Array(D);
  for(const p of segs)for(let i=1;i<p.length;i++){const [ax,ay]=p[i-1],[bx,by]=p[i],dx=(bx-ax)/w,dy=(by-ay)/h,L=Math.hypot(dx,dy);if(!L)continue;
    const a=((Math.atan2(dy,dx)/Math.PI+2)%1)*Q,n=Math.max(1,Math.ceil(L*40));
    for(let k=0;k<n;k++){const t=(k+.5)/n,gx=((ax+(bx-ax)*t-cx)/w+.5)*(N-1),gy=((ay+(by-ay)*t-cy)/h+.5)*(N-1),x=Math.floor(gx),y=Math.floor(gy),u=gx-x,v=gy-y,q=Math.floor(a)%Q,r=a-Math.floor(a);
      for(const [ix,wx] of [[x,1-u],[x+1,u]])for(const [iy,wy] of [[y,1-v],[y+1,v]])if(ix>=0&&ix<N&&iy>=0&&iy<N){const m=L/n*wx*wy,o=(iy*N+ix)*Q;f[o+q]+=m*(1-r);f[o+(q+1)%Q]+=m*r}}}
  // 抹开一格，再开方、归一
  const g=new Float32Array(D);for(let y=0;y<N;y++)for(let x=0;x<N;x++)for(let q=0;q<Q;q++){let s=0;for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){const X=x+i,Y=y+j;if(X>=0&&X<N&&Y>=0&&Y<N)s+=f[(Y*N+X)*Q+q]*(i?.5:1)*(j?.5:1)}g[(y*N+x)*Q+q]=Math.sqrt(s)}
  let s=0;for(const z of g)s+=z*z;s=Math.sqrt(s)||1;for(let i=0;i<D;i++)g[i]/=s;return g}
const by=new Map();
for(const c in d){const ps=P[c];if(!ps||ps.length<2){const S=d[c].s.map(dec);(by.get(c)||by.set(c,[]).get(c)).push({c,own:1,f:feat(S)});continue}
  const o=d[c].o||[],S=d[c].s.map(dec);(by.get(c)||by.set(c,[]).get(c)).push({c,own:1,f:feat(S)});
  // 同名部件合在一起看（木木、火火）
  for(const p of new Set(ps)){const idx=ps.map((x,i)=>x===p?i:-1).filter(i=>i>=0);for(const i of idx){const seg=S.filter((_,k)=>o[k]===i);(by.get(p)||by.set(p,[]).get(p)).push({c,p,i,n:seg.length,f:seg.length?feat(seg):null})}}}

// 错名：每块跟各个部件的平均样子比，别的部件比自己像得多的挑出来
const cent=new Map();
for(const [p,l] of by){const L=l.filter(b=>b.f);if(!L.length)continue;const m=new Float32Array(D);for(const b of L)for(let i=0;i<D;i++)m[i]+=b.f[i];cent.set(p,{m,n:L.length})}
const used=new Set(Object.values(P).flat());               // 只跟当过部件的比
const names=[...cent].filter(([p,v])=>[...p].length===1&&used.has(p)&&(v.n>=3||d[p])).map(([p,v])=>{const g=new Float32Array(D);let s=0;for(const z of v.m)s+=z*z;s=Math.sqrt(s)||1;for(let i=0;i<D;i++)g[i]=v.m[i]/s;return [p,g,v.n]});
const out=[]; let turn=0;
for(const [p,l] of by){if([...p].length>1&&p[0]!=='*'&&!p.endsWith('省'))continue;const C=cent.get(p);if(!C)continue;for(const b of l){if(b.own||!b.f||(turn++&1)!==K)continue;
  let own=-1;if(C.n>1){let s=0,q=0;for(let i=0;i<D;i++){const v=C.m[i]-b.f[i];s+=v*b.f[i];q+=v*v}own=s/(Math.sqrt(q)||1)}
  let best=-1,who='';for(const [q,g] of names){if(q===p)continue;let s=0;for(let i=0;i<D;i++)s+=g[i]*b.f[i];if(s>best){best=s;who=q}}
  out.push([best-own,best,own,b.c,p,who,C.n])}}
fs.writeFileSync(path.join(OUT,`错名-${K}.txt`),out.map(o=>[...o.slice(0,3).map(x=>x.toFixed(3)),...o.slice(3)].join('\t')).join('\n')+'\n');
