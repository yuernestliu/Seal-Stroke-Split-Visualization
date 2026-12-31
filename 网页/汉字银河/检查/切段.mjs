/* 切段：两个部件的笔画在小图里粘成了一段，颜色就会串过去。试着把每一段从中间断开，半截换给它碰着的另一个部件；
   断开以后两边都更像「同名部件在别的字里的样子」，就报出来。

   用法：node 检查/切段.mjs              全部看一遍（两路并行，约半分钟），没看过的写进 切段.txt
         node 检查/切段.mjs 0 1 湘松     只看这几个字，直接印出来
   每行：增益、字、从部件、到部件、从第几个、到第几个、第几段、哪半截给人（1 后半，0 前半）、断开处的横、纵、是不是拐角、各部件的像不像
   报出来的大约六成是真粘连，要对着原图看（看字.py），定了用 改色.py 写进去。 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { OUT, read, halves } from './路.mjs';
if (!process.argv[2]) { await halves(fileURLToPath(import.meta.url), '切段', '切'); process.exit(0); }
const d=read('字形.json'), P=read('拆分.json').parts;
const K=+process.argv[2]||0, M=+process.argv[3]||1, ONLY=process.argv[4]?new Set(process.argv[4]):null, CAP=40;
const dec=s=>{s=s.replace(/~/g,'\\');const v=[];for(let i=0;i<s.length;i+=2)v.push((s.charCodeAt(i)-35)*90+s.charCodeAt(i+1)-35);const p=[];for(let i=0;i<v.length;i+=2)p.push([v[i],v[i+1]]);return p};
const N=12,Q=4,D=N*N*Q;
function feat(segs){
  let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9; for(const p of segs)for(const [x,y] of p){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
  const w=Math.max(x1-x0,(y1-y0)*.12,1),h=Math.max(y1-y0,(x1-x0)*.12,1),cx=(x0+x1)/2,cy=(y0+y1)/2,f=new Float32Array(D);
  for(const p of segs)for(let i=1;i<p.length;i++){const [ax,ay]=p[i-1],[bx,by]=p[i],dx=(bx-ax)/w,dy=(by-ay)/h,L=Math.hypot(dx,dy);if(!L)continue;
    const a=((Math.atan2(dy,dx)/Math.PI+2)%1)*Q,n=Math.max(1,Math.ceil(L*24)),q=Math.floor(a)%Q,r=a-Math.floor(a);
    for(let k=0;k<n;k++){const t=(k+.5)/n,gx=((ax+(bx-ax)*t-cx)/w+.5)*(N-1),gy=((ay+(by-ay)*t-cy)/h+.5)*(N-1),x=Math.floor(gx),y=Math.floor(gy),u=gx-x,v=gy-y;
      for(let e=0;e<4;e++){const ix=x+(e&1),iy=y+(e>>1),m=L/n*(e&1?u:1-u)*(e>>1?v:1-v);if(m&&ix>=0&&ix<N&&iy>=0&&iy<N){const o=(iy*N+ix)*Q;f[o+q]+=m*(1-r);f[o+(q+1)%Q]+=m*r}}}}
  const h1=new Float32Array(D),g=new Float32Array(D),W=N*Q;       // 先横后竖抹开一格
  for(let i=0;i<D;i++){const x=(i/Q|0)%N;h1[i]=f[i]+(x?f[i-Q]*.5:0)+(x<N-1?f[i+Q]*.5:0)}
  let s=0;for(let i=0;i<D;i++){const v=h1[i]+(i>=W?h1[i-W]*.5:0)+(i<D-W?h1[i+W]*.5:0);g[i]=Math.sqrt(v);s+=v}
  s=Math.sqrt(s)||1;for(let i=0;i<D;i++)g[i]/=s;return g}
const by=new Map(),put=(p,c,f)=>(by.get(p)||by.set(p,[]).get(p)).push({c,f});
for(const c in d){const ps=P[c],S=d[c].s.map(dec);put(c,c,feat(S));if(!ps||ps.length<2)continue;const o=d[c].o||[];ps.forEach((p,i)=>{const seg=S.filter((_,k)=>o[k]===i);if(seg.length)put(p,c,feat(seg))})}
// 样子太多的部件挑出 CAP 个互相不同的，省时间
const lib=new Map();for(const [p,l] of by)lib.set(p,l);
const near=(p,c,f)=>{const L=lib.get(p);if(!L)return null;const t=[-1,-1,-1];let k=0;const st=L.length>CAP*4?Math.ceil(L.length/(CAP*4)):1;for(let j=0;j<L.length;j+=st){const a=L[j];if(a.c===c)continue;k++;const A=a.f;let s=0;for(let i=0;i<D;i++)s+=A[i]*f[i];if(s>t[0]){t[2]=t[1];t[1]=t[0];t[0]=s}else if(s>t[1]){t[2]=t[1];t[1]=s}else if(s>t[2])t[2]=s}
  return k?k>=3?(t[0]+t[1]+t[2])/3:t[0]:null};
const out=[],T0=Date.now();let done=0;const list=Object.keys(d).filter(c=>(P[c]||[]).length>1&&d[c].o&&(!ONLY||ONLY.has(c)));
const hyp=Math.hypot,fine=p=>{const o=[p[0]];for(let i=1;i<p.length;i++){const [ax,ay]=p[i-1],[bx,by]=p[i],n=Math.max(1,Math.ceil(hyp(bx-ax,by-ay)/40));for(let k=1;k<=n;k++)o.push([ax+(bx-ax)*k/n,ay+(by-ay)*k/n])}return o};
for(let z=0;z<list.length;z++){if(!ONLY&&z%M!==K)continue;const c=list[z],ps=P[c],S0=d[c].s.map(dec),o=d[c].o,n=S0.length;done++;
  if(new Set(o).size<2)continue;
  let X0=1e9,X1=-1e9,Y0=1e9,Y1=-1e9;for(const p of S0)for(const [x,y] of p){X0=Math.min(X0,x);X1=Math.max(X1,x);Y0=Math.min(Y0,y);Y1=Math.max(Y1,y)}
  const base=ps.map((_,i)=>{const seg=S0.filter((_,k)=>o[k]===i);return seg.length?near(ps[i],c,feat(seg)):-1});
  const res=[];
  for(let s=0;s<n;s++){const i=o[s],f=fine(S0[s]),m=f.length;let len=[0];for(let k=1;k<m;k++)len.push(len[k-1]+hyp(f[k][0]-f[k-1][0],f[k][1]-f[k-1][1]));const L=len[m-1];if(L<650)continue;
    for(const end of [0,1]){const E=end?f[m-1]:f[0],J=new Set();for(let k=0;k<n;k++){if(k===s||o[k]===i)continue;for(const q of S0[k].length?fine(S0[k]):[])if(hyp(q[0]-E[0],q[1]-E[1])<230){J.add(o[k]);break}}
      if(!J.size)continue;
      // 断点：拐弯的地方，加上几个等分点
      const cand=[];for(const r of [.2,.35,.5,.65,.8]){const k=len.findIndex(v=>v>=L*r);if(k>0)cand.push(k)}
      for(let k=2;k<m-2;k++){let a=k,b=k;while(a>0&&len[k]-len[a]<260)a--;while(b<m-1&&len[b]-len[k]<260)b++;const u=[f[k][0]-f[a][0],f[k][1]-f[a][1]],v=[f[b][0]-f[k][0],f[b][1]-f[k][1]],cs=(u[0]*v[0]+u[1]*v[1])/((hyp(...u)*hyp(...v))||1);if(cs<.75)cand.push([k,cs])}
      const cor=cand.filter(Array.isArray).sort((a,b)=>a[1]-b[1]),pk=[];for(const [k] of cor)if(!pk.some(q=>Math.abs(len[q]-len[k])<400))pk.push(k);
      const pts=[...new Set([...cand.filter(k=>!Array.isArray(k)),...pk])].filter(k=>len[k]>=250&&L-len[k]>=250);
      for(const j of J){if(base[i]===null&&base[j]===null)continue;
        for(const k of pts){const give=end?f.slice(k):f.slice(0,k+1),keep=end?f.slice(0,k+1):f.slice(k);
          const A=S0.filter((_,q)=>q!==s&&o[q]===i).concat([keep]),Bb=S0.filter((_,q)=>o[q]===j).concat([give]);
          const g=(base[i]===null?0:near(ps[i],c,feat(A))-base[i])+(base[j]===null?0:near(ps[j],c,feat(Bb))-base[j]);
          if(g>.012)res.push([g,i,j,s,end,(f[k][0]-X0)/(X1-X0||1),(f[k][1]-Y0)/(Y1-Y0||1),pk.includes(k)?1:0])}}}}
  if(res.length){res.sort((a,b)=>b[0]-a[0]);const used=new Set();let cnt=0;for(const r of res){if(used.has(r[3])||cnt>=2)continue;used.add(r[3]);cnt++;out.push([r[0].toFixed(4),c,ps[r[1]],ps[r[2]],r[1],r[2],r[3],r[4],r[5].toFixed(4),r[6].toFixed(4),r[7],base.map(v=>v===null?'—':v.toFixed(3)).join('/')])}}
  if(done%500===0)console.log(done,'/',Math.ceil(list.length/M),((Date.now()-T0)/1000|0)+'秒');}
out.sort((a,b)=>b[0]-a[0]);fs.writeFileSync(path.join(OUT,(ONLY?'切段-试':'切段-'+K)+'.txt'),out.map(x=>x.join('\t')).join('\n'));console.log('看了',done,'字，报出',out.length,((Date.now()-T0)/1000).toFixed(1)+'秒');
if(ONLY)console.log(out.map(x=>x.join(' ')).join('\n'));
