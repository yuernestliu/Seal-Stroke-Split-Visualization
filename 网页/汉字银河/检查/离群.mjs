/* 离群：每个字里的每一块，跟同名部件在别的字里的样子比，最不像的排在前面，写进 离群.txt。字库换了图、加了字以后先跑它。
   用法：node 检查/离群.mjs　　每行：像不像（1 是一样，-1 是一笔也没分到）、字、部件、有几个可比 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { OUT, read } from './路.mjs';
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
const bad=[];let few=0;
for(const [p,l] of by){const L=l.filter(b=>b.f);for(const b of l){if(b.own)continue;if(!b.f){bad.push([-1,b.c,p]);continue}
  const t=[-1,-1,-1];let k=0;for(const a of L){if(a===b||a.c===b.c)continue;k++;let s=0;const A=a.f,B=b.f;for(let i=0;i<D;i++)s+=A[i]*B[i];if(s>t[0]){t[2]=t[1];t[1]=t[0];t[0]=s}else if(s>t[1]){t[2]=t[1];t[1]=s}else if(s>t[2])t[2]=s}
  if(!k){few++;continue}
  const m=k>=3?(t[0]+t[1]+t[2])/3:t[0];bad.push([m,b.c,p,k])}}
bad.sort((a,b)=>a[0]-b[0]);
fs.writeFileSync(path.join(OUT,'离群.txt'),bad.map(b=>b.join('\t')).join('\n'));
console.log('块',bad.length,'没有可比的',few);
