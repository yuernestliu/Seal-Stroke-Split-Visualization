/* 数字：README.md 和 为什么做.md 里引用的数，按现在的数据重新算一遍。重新生成以后跑一次，跟文档对一对。介绍页里的数是页面自己从数据里取的，不用管。
   用法：node 检查/数字.mjs */
import fs from 'node:fs'; import path from 'node:path'; import { PAGE, read } from './路.mjs';
const t = fs.readFileSync(path.join(PAGE, '数据.js'), 'utf8'), U = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)), C = U.chars, W = read('写法.json').chars, at = new Map(C.map((r, i) => [r[0], i])), pct = (a, b, n = 0) => `${a}（${(a / b * 100).toFixed(n)}%）`;
const blocks = L => { const b = L.flatMap(c => (W[c] || {}).a || []); return `${b.length} 块里 ${pct(b.filter(x => x.length > 1).length, b.length, 1)}用标准写法`; };
console.log('README「字形是怎么来的」　全部', blocks(Object.keys(W)), '；常用字', blocks(C.filter(r => r[6]).map(r => r[0])));
// 认得最常用的 k 个基本构件，能看懂多少字的全部构成
const order = U.table.flatMap(g => g[1]).sort((a, b) => C[b][7] - C[a][7]), place = new Map(order.map((i, n) => [i, n + 1])), need = new Uint16Array(C.length);
function want(i) { if (need[i]) return need[i]; const r = C[i]; if (!r[8].length) return need[i] = place.get(i) || 9999; let m = 0; need[i] = 9999; r[8].forEach((k, j) => { const l = typeof k === 'number' ? [k] : r[10] && r[10][j] ? r[10][j][0] : k[0] === '*' ? [] : [at.get([...k][0])]; for (const x of l) m = Math.max(m, typeof x === 'number' ? want(x) : x === undefined ? 9999 : 0); }); return need[i] = m || 9999; }
const all = C.map((_, i) => i).filter(i => C[i][8].length), com = all.filter(i => C[i][6]); console.log(`为什么做.md 的表　会拆的常用字 ${com.length}，会拆的字 ${all.length}，基本构件 ${order.length}`);
for (const k of [50, 100, 200, order.length]) console.log(`　认得 ${k} 个　常用字 ${pct(com.filter(i => want(i) <= k).length, com.length)}　全部 ${pct(all.filter(i => want(i) <= k).length, all.length)}`);
const memo = [], deep = i => memo[i] ??= C[i][8].length ? 1 + Math.max(0, ...C[i][8].map(k => typeof k === 'number' ? deep(k) : 0)) : 0, D = C.map((_, i) => deep(i)), use = new Map(); for (const r of C) for (const k of r[8]) if (typeof k === 'number') use.set(k, (use.get(k) || 0) + 1);
const both = [...use].filter(([i]) => C[i][8].length); console.log(`　不止拆一层的占 ${(D.filter(d => d > 1).length / all.length * 100).toFixed(0)}%，最深 ${Math.max(...D)} 层；既会拆、又是别的字的部件的 ${both.length} 个，一共被用 ${both.reduce((s, x) => s + x[1], 0)} 次`);
