/* 截图、试操作用的常驻浏览器。画面真的画（没有显卡，一帧约一秒），动画的时钟由你拨。

   开：node 检查/浏览器.mjs 开 &            约五秒后印「好了」
   用：node 检查/浏览器.mjs '[["open","拆=湘"],["run",6],["shot","/tmp/湘.png"]]'
   关：node 检查/浏览器.mjs 关              用完就关，它占内存

   open 地址 {viewport,page…}：打开页面（地址是 # 后面那一段；page 换成别的本地网页）　run 秒：把动画往前拨　shot 文件：截图
   hit 选择器、click x y、move x y、wheel x y、drag x0 y0 x1 y1、key 键、type 字、fill 选择器 字、js 代码、size 宽 高、back、wait 毫秒 */
import http from 'node:http'; import path from 'node:path'; import { PAGE as DIR, chrome } from './路.mjs';
const PORT = +process.env.HZ_PORT || 9444, cmd = process.argv[2];
if (cmd !== '开') {
  const r = await fetch(`http://127.0.0.1:${PORT}/`, { method: 'POST', body: cmd === '关' ? '[["quit"]]' : cmd }).catch(() => null);
  console.log(r ? (await r.text()).trim() : '浏览器没开：先运行 node 检查/浏览器.mjs 开 &'); process.exit(r ? 0 : 1);
}
const PAGE = process.env.PAGE || path.join(DIR, 'index.html'), b = await chrome();
let ctx = null, p = null, log = [];
const init = () => {
  let now = 0, q = []; window.__skip = false; performance.now = () => now;
  window.requestAnimationFrame = f => { q.push(f); return q.length; }; window.cancelAnimationFrame = () => {};
  window.__run = (sec, dt = 40) => { const n = Math.ceil(sec * 1000 / dt); for (let i = 0; i < n; i++) { now += dt; window.__skip = i < n - 1; const a = q; q = []; for (const f of a) f(now); } window.__skip = false; };
  const P = WebGL2RenderingContext.prototype;
  for (const k of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced']) { const o = P[k]; P[k] = function (...a) { if (!window.__skip) return o.apply(this, a); }; }
};
async function fresh(opt) {
  if (ctx) await ctx.close(); ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, ...opt }); p = await ctx.newPage();
  p.on('pageerror', e => log.push('PAGEERROR ' + e.message + ' ' + (e.stack || '').split('\n')[1])); p.on('console', m => { if (m.type() === 'error' || m.type() === 'log') log.push('CONSOLE ' + m.text()); });
  p.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) log.push('REQUEST ' + r.method() + ' ' + decodeURI(r.url())); }); await p.addInitScript(init);
}
const url = (h, page) => (/^http/.test(page || PAGE) ? page || PAGE : 'file://' + encodeURI(page || PAGE)) + (h ? '#' + encodeURIComponent(h.replace(/^#/, '')).replace('%3D', '=') : '');
const DO = {
  open: async (h = '', opt = {}) => { const { page, ...o } = opt; await fresh(o); await p.goto(url(h, page)); await p.evaluate(() => document.fonts.ready.then(() => 1)); },
  run: async (s, dt) => { await p.evaluate(([s, dt]) => window.__run(s, dt), [s, dt || 40]); },
  js: async s => p.evaluate(s),
  move: async (x, y) => { await p.mouse.move(x, y); }, click: async (x, y) => { await p.mouse.click(x, y); }, tap: async (x, y) => { await p.touchscreen.tap(x, y); }, wheel: async (x, y) => { await p.mouse.wheel(x, y); },
  hit: async sel => { await p.locator(sel).first().click({ timeout: 4000 }); }, key: async k => { await p.keyboard.press(k); }, type: async t => { await p.keyboard.type(t); }, fill: async (sel, v) => { await p.locator(sel).first().fill(v); },
  drag: async (x0, y0, x1, y1) => { await p.mouse.move(x0, y0); await p.mouse.down(); for (let k = 1; k <= 6; k++) await p.mouse.move(x0 + (x1 - x0) * k / 6, y0 + (y1 - y0) * k / 6); await p.mouse.up(); },
  wait: async ms => new Promise(r => setTimeout(r, ms)), back: async () => { await p.goBack(); }, size: async (w, h) => { await p.setViewportSize({ width: w, height: h }); },
  shot: async f => { await p.evaluate(() => window.__run(0.04)); await new Promise(r => setTimeout(r, 250)); await p.screenshot({ path: f, timeout: 60000 }); return f; },
  offline: async v => { await ctx.setOffline(!!v); }, quit: async () => { setTimeout(() => b.close().then(() => process.exit(0)), 100); },
};
http.createServer((q, r) => { let s = ''; q.on('data', d => { s += d; }); q.on('end', async () => {
  const out = []; try { for (const [f, ...a] of JSON.parse(s)) { const v = await DO[f](...a); if (v !== undefined && v !== null) out.push(typeof v === 'string' ? v : JSON.stringify(v)); } } catch (e) { out.push('ERR ' + e.message.split('\n').slice(0, 4).join(' | ')); }
  out.push(...log.filter(l => !/^REQUEST .*8740/.test(l))); log = []; r.end(out.join('\n') + '\n'); }); }).listen(PORT, '127.0.0.1', () => console.log('好了'));
