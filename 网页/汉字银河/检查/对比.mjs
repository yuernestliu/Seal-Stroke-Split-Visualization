/* 对比：改了 写法.mjs、分色或拆法以后，看哪些字画得跟以前不一样，有没有变坏的。先把旧的 写法.json 复制一份，再重新生成。

   用法：node 检查/对比.mjs 旧写法.json 出.html          挑变化最大的、离原图变远最多的，一共六十来个
         node 检查/对比.mjs 旧写法.json 出.html 湘松     只看这几个字
   一格三个：原图描出来的骨架｜旧｜新。退步多半是某个小部件缩成一团、挤扁，或者标准写法硬套歪了；这样的，把「字: 部件」加进 写法.mjs 的 WHOLE，那一块就照原图画。
   新写法用当前的 写法.json。 */
import fs from 'node:fs'; import { read } from './路.mjs';
const [, , OLD, HTML, say] = process.argv; if (!HTML) { console.log('用法：node 检查/对比.mjs 旧写法.json 出.html [字串]'); process.exit(1); }
const A = JSON.parse(fs.readFileSync(OLD, 'utf8')).chars, B = read('写法.json').chars, J = read('字形.json'), COL = ['#ff7f5e', '#7fb3ff', '#e8b64a', '#5ed0a8', '#b99cf0', '#f0a0c0'];
const v = c => (c === 126 ? 92 : c) - 35, num = t => { const o = []; for (let i = 0; i + 3 < t.length; i += 4) o.push([(v(t.charCodeAt(i)) * 90 + v(t.charCodeAt(i + 1))) / 8000, (v(t.charCodeAt(i + 2)) * 90 + v(t.charCodeAt(i + 3))) / 8000]); return o; };
const line = s => { if (s[0] !== '"') return num(s); const p = num(s.slice(1)), P = [p[0]]; for (let i = 1; i + 2 < p.length; i += 3) { const [a, b, c, d] = [p[i - 1], p[i], p[i + 1], p[i + 2]]; for (let k = 1; k <= 12; k++) { const t = k / 12, u = 1 - t; P.push([0, 1].map(j => u * u * u * a[j] + 3 * u * u * t * b[j] + 3 * u * t * t * c[j] + t * t * t * d[j])); } } return P; };
const fit = L => { let a = 9, b = 9, c = -9, d = -9; for (const p of L) for (const [x, y] of p) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } const m = Math.max(c - a, d - b) || 1; return L.map(p => p.map(([x, y]) => [0.5 + (x - (a + c) / 2) / m, 0.5 + (y - (b + d) / 2) / m])); };
const dots = L => L.flatMap(p => p.flatMap((q, i) => { if (!i) return [q]; const r = p[i - 1], n = Math.max(1, Math.ceil(Math.hypot(q[0] - r[0], q[1] - r[1]) / 0.012)); return Array.from({ length: n }, (_, k) => [r[0] + (q[0] - r[0]) * (k + 1) / n, r[1] + (q[1] - r[1]) * (k + 1) / n]); }));
const far = (p, q) => p.map(a => { let b = 9; for (const c of q) b = Math.min(b, (a[0] - c[0]) ** 2 + (a[1] - c[1]) ** 2); return Math.sqrt(b); }).sort((x, y) => x - y)[Math.floor(p.length * 0.98)];
const out = []; for (const c in B) { if (!A[c] || JSON.stringify(A[c].s) === JSON.stringify(B[c].s)) continue; const p = dots(fit(A[c].s.map(line))), q = dots(fit(B[c].s.map(line))); out.push({ c, d: Math.max(far(p, q), far(q, p)), f: (B[c].far || 0) - (A[c].far || 0) }); }
out.sort((x, y) => y.d - x.d); const worse = out.slice().sort((x, y) => y.f - x.f).filter(o => o.f > 0.02);
console.log(`画得不一样的 ${out.length} 个字；一半的字变动不到字宽的 ${((out[out.length >> 1]?.d || 0) * 100).toFixed(1)}%；离原图变远的 ${worse.length} 个，最多的：${worse.slice(0, 20).map(o => o.c).join('')}`);
const list = say ? [...say] : [...new Set([...worse.slice(0, 34), ...out.slice(0, 34)].map(o => o.c))], z = 120;
const svg = (S, o) => `<svg width=${z} height=${z} viewBox="-.04 -.04 1.08 1.08">` + fit(S.map(line)).map((p, i) => `<path d="M${p.map(q => q.map(x => x.toFixed(3)).join(' ')).join('L')}" stroke="${COL[((o || [])[i] || 0) % 6]}"/>`).join('') + '</svg>';
fs.writeFileSync(HTML, '<meta charset=utf-8><style>body{margin:0;background:#0a0d14;color:#bbb;font:12px sans-serif;display:flex;flex-wrap:wrap}div{margin:2px 10px 6px 2px;border-right:1px solid #333}svg{fill:none;stroke-width:.03;stroke-linecap:round;stroke-linejoin:round}</style>' + list.filter(c => J[c] && A[c] && B[c]).map(c => `<div>${svg(J[c].s, J[c].o)}${svg(A[c].s, A[c].o)}${svg(B[c].s, B[c].o)}<br>${c}</div>`).join('')); console.log(list.length, '个字 →', HTML);
