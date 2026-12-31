/* 页面测试：真的打开页面，点、拖、打字，看反应对不对。画面不画（没有显卡也跑得动），只查交互。

   用法：node 检查/页面测试.mjs            六组依次跑完，约两分钟
         node 检查/页面测试.mjs a          只跑一组：a 看字、存图、找字　b 合字　c 手机、减少动态、旧链接　d 构件表　e 校字、帮忙看看　f 介绍页　p 量快慢
   要一个无界面的 Chromium，见 路.mjs 里的 chrome()。一次只开一个浏览器：这台机器内存小。 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { spawnSync } from 'node:child_process'; import { PAGE, OUT, chrome } from './路.mjs';
if (!process.argv[2]) { let bad = 0; for (const k of 'abcdef') bad += spawnSync(process.execPath, [fileURLToPath(import.meta.url), k], { stdio: 'inherit' }).status ? 1 : 0; console.log(bad ? `有 ${bad} 组没通过` : '六组全部通过'); process.exit(bad ? 1 : 0); }
const page0 = path.join(PAGE, 'index.html'), b = await chrome();
const errs = []; let pass = 0, fail = 0; const ok = (n, v, x) => { v ? pass++ : fail++; console.log(v ? '  ok ' : 'FAIL ', n, x === undefined ? '' : JSON.stringify(x)); };
async function open(opt, hash = '') {
  const ctx = await b.newContext(opt), p = await ctx.newPage(); p.on('pageerror', e => { errs.push(e.message); }); p.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) errs.push('外部请求 ' + r.url()); });
  await p.addInitScript(() => { let now = 0, q = []; performance.now = () => now; window.requestAnimationFrame = f => { q.push(f); return q.length; }; window.cancelAnimationFrame = () => {};
    window.__run = (s, dt = 40) => { for (let i = 0; i < Math.ceil(s * 1000 / dt); i++) { now += dt; const a = q; q = []; for (const f of a) f(now); } };
    const P = WebGL2RenderingContext.prototype; for (const k of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced']) P[k] = function () {}; });
  await p.goto('file://' + encodeURI(page0) + hash); await p.evaluate(() => window.__run(4)); return p;
}
const run = (p, s) => p.evaluate(s => window.__run(s), s), ev = (p, f, a) => p.evaluate(f, a), st = p => ev(p, () => { const u = 汉字银河; return { mode: u.mode(), book: u.guide.active && u.guide.now, mend: u.mend.active, asking: u.mend.asking, roots: u.split.active ? u.split.roots.map(r => r.label).join('') : '', at: +u.split.at().toFixed(2), merging: u.merge.active, body: document.body.className, hash: decodeURIComponent(location.hash), r: +u.sky.state().r.toFixed(2) }; });
const nodeAt = (p, label) => ev(p, l => { const f = n => n.label === l ? n : n.kids.map(f).find(Boolean); const n = 汉字银河.split.roots.map(f).find(Boolean); return n && [n.x, n.y]; }, label);

const only = process.argv[2], tipText = p => ev(p, () => (document.querySelector('#tip').hidden ? '' : document.querySelector('#tip').textContent)), note = p => ev(p, () => (document.querySelector('#note').classList.contains('on') ? document.querySelector('#note').textContent : ''));
const find = (p, w) => ev(p, w => { const u = 汉字银河, i = u.find(w).list[0], n = u.sky.where({ hx: UNIVERSE.chars[i][4], hy: UNIVERSE.chars[i][5] }); return [n.x, n.y]; }, w), openW = (p, w) => ev(p, w => 汉字银河.open(汉字银河.find(w).list), w);
if (only === 'a') { // 桌面：看字
  const p = await open({ viewport: { width: 1440, height: 900 } }); await ev(p, () => { const m = 汉字银河.sky.mark; 汉字银河.sky.mark = (...q) => { window.__mark = q[0] ? q[0].length : 0; return m(...q); }; }); let s = await st(p); ok('开场在银河', s.mode === 'sky', s);
  const xy = await find(p, '木'); await p.mouse.move(xy[0], xy[1]); await run(p, 0.2); ok('悬停金星有提示和用量', /个字里有它/.test(await tipText(p)), await tipText(p)); await p.waitForTimeout(260); await run(p, 0.5); ok('用到它的字亮起来', await ev(p, () => window.__mark > 100), await ev(p, () => window.__mark));
  await p.mouse.click(xy[0], xy[1]); await run(p, 3); s = await st(p); ok('点星打开字', s.roots.length === 1, s); ok('打开后地址带字', /^#拆=/.test(s.hash));
  await openW(p, '湘'); await run(p, 6); s = await st(p); ok('湘全拆开', s.roots === '湘' && s.at === 1, s);
  let a = await nodeAt(p, '相'); await p.mouse.move(a[0], a[1]); await run(p, 0.2); ok('悬停部件有提示', !!(await tipText(p)), await tipText(p));
  await p.mouse.click(a[0], a[1]); await run(p, 5); s = await st(p); ok('点部件以它为中心', s.roots === '相', s);
  await p.goBack(); await run(p, 4); s = await st(p); ok('后退回到湘', s.roots === '湘', s); await p.goForward(); await run(p, 4); s = await st(p); ok('前进回到相', s.roots === '相', s); await p.goBack(); await run(p, 4);
  a = await nodeAt(p, '湘'); await p.mouse.click(a[0], a[1]); await run(p, 0.3); s = await st(p); ok('点上面的字重放', s.at < 0.5, s);
  await run(p, 5); await p.mouse.move(700, 600); await p.mouse.wheel(0, -400); await run(p, 0.2); s = await st(p); ok('滚轮往回合', s.at < 0.8, s.at);
  await p.fill('#scrub input', '0'); await run(p, 0.2); s = await st(p); ok('滑杆合拢', s.at < 0.02, s.at);
  await p.mouse.click(60, 700); await run(p, 3); s = await st(p); ok('点空白回银河', s.mode === 'sky' && s.r < 1.1, s);
  await p.keyboard.press('/'); await p.waitForTimeout(400); await p.keyboard.type('苏轼'); await run(p, 5); s = await st(p); ok('输入名字（简体）', s.roots === '蘇軾', s);
  await p.keyboard.press('Escape'); await run(p, 1); s = await st(p); ok('Esc 先收起输入框，字还在', s.roots === '蘇軾', s); await p.keyboard.press('Escape'); await run(p, 3); s = await st(p); ok('再按 Esc 回银河', s.mode === 'sky', s);
  await p.keyboard.press('/'); await p.waitForTimeout(300); await p.keyboard.type('刘她'); await run(p, 2); ok('今天的写法、没有的字都有说明', /刘|她/.test(await note(p)), await note(p)); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await run(p, 2);
  await openW(p, '水'); await run(p, 3); await p.waitForTimeout(500); await p.locator('#kin button').first().click(); await run(p, 5); s = await st(p); ok('从构件走到用它的字', s.roots && s.roots !== '水', s);
  const dl = p.waitForEvent('download'); await p.click('#save'); const f = await dl; await f.saveAs(path.join(OUT, '存图.png')); ok('存图', true, f.suggestedFilename());
  await openW(p, '苏东坡'); await run(p, 6); await ev(p, () => { window.__pic = 汉字银河.picture().toDataURL(); }); fs.writeFileSync(path.join(OUT, '存图2.png'), Buffer.from((await ev(p, () => window.__pic)).split(',')[1], 'base64'));
  await p.click('#close'); await run(p, 3); s = await st(p); ok('× 关掉', !s.roots, s); await p.context().close();
}
if (only === 'b') { // 合字
  const p = await open({ viewport: { width: 1440, height: 900 } }); let s;
  await p.click('#merge'); await run(p, 2.5); let m = await ev(p, () => 汉字银河.merge.peek()); ok('合字开局', m.have.length === 8 && m.ghost === '休', m);
  const tray = l => ev(p, l => { for (let y = 700; y < 900; y += 6) for (let x = 200; x < 1300; x += 8) { const h = 汉字银河.merge.hit(x, y); if (h && 汉字银河.info(h.i).label === l) return [h.x, h.y]; } }, l);
  let t = await tray('木'); await p.mouse.click(...t); t = await tray('人'); await p.mouse.click(...t); await run(p, 2.5); m = await ev(p, () => 汉字银河.merge.peek()); ok('点两个合成休', m.show === '休' && m.found === 1, m);
  await run(p, 6); for (const w of ['日木', '日木', '日木', '木木', '火火', '口口口']) { for (const c of w) { t = await tray(c); if (t) await p.mouse.click(...t); await run(p, 0.2); } await run(p, 3.2); m = await ev(p, () => 汉字银河.merge.peek()); console.log('     ', w, '→', m.show, m.found, m.have, '影子', m.ghost); }
  ok('同两个构件能合出几个字', m.found >= 5, m.found); ok('送来新构件', m.sent >= 1, m.sent);
  await run(p, 6); t = await tray('水'); await p.mouse.move(...t); await p.mouse.down(); await p.mouse.move(t[0], t[1] - 80, { steps: 4 }); await p.mouse.move(720, 330, { steps: 6 }); await p.mouse.up(); await run(p, 0.3); m = await ev(p, () => 汉字银河.merge.peek()); ok('拖进去也行', m.pot === '水', m.pot);
  t = await tray('口'); if (t) { await p.mouse.click(...t); await run(p, 4); m = await ev(p, () => 汉字银河.merge.peek()); ok('合不成会退回', m.pot === '', [m.pot, m.show]); }
  await p.reload(); await run(p, 4); m = await ev(p, () => 汉字银河.merge.peek()); ok('刷新后进度还在', m.found >= 5, m.found);
  await p.keyboard.press('Escape'); await run(p, 2); s = await st(p); ok('Esc 离开合字', !s.merging, s); await p.context().close();
}
if (only === 'c') { // 手机、减少动态、旧链接
  let p = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, '#' + encodeURIComponent('拆') + '=' + encodeURIComponent('薄')); await run(p, 9); let s = await st(p); ok('手机直达链接', s.roots === '薄' && s.at === 1, s);
  const o = await ev(p, () => { const out = [], f = n => { if (n.x < 8 || n.x > innerWidth - 8 || n.y + n.size / 2 > innerHeight - 56) out.push([n.label, Math.round(n.x), Math.round(n.y)]); n.kids.forEach(f); }; 汉字银河.split.roots.forEach(f); return out; }); ok('构件都在画面里', !o.length, o);
  const a = await nodeAt(p, '水'); await p.touchscreen.tap(a[0], a[1]); await run(p, 4); ok('手指点部件', (await st(p)).roots === '水', await st(p)); ok('没有横向滚动', await ev(p, () => document.documentElement.scrollWidth <= innerWidth));
  await openW(p, '湘'); await run(p, 6); await p.tap('#mendopen'); await run(p, 1); s = await st(p); ok('手机打开校字', s.mend, s); ok('校字面板没有横向溢出', await ev(p, () => { const m = document.querySelector('#mend .body'); return m.scrollWidth <= m.clientWidth + 1; }));
  const small = await ev(p, () => [...document.querySelectorAll('#mend button, #top button, #tools button')].filter(b => b.offsetParent && getComputedStyle(b).visibility !== 'hidden').map(b => [b.textContent.trim().slice(0, 6) || b.id || b.className, b.getBoundingClientRect().width | 0, b.getBoundingClientRect().height | 0]).filter(q => q[2] < 30)); ok('按钮都够手指点', !small.length, small); await p.context().close();
  p = await open({ viewport: { width: 1000, height: 640 }, reducedMotion: 'reduce' }, '#' + encodeURIComponent('字') + '=' + encodeURIComponent('松')); s = await st(p); ok('减少动态：直接到位，旧链接可用', s.roots === '松' && s.at === 1, s); await p.context().close();
}
if (only === 'd') { // 构件表
  const p = await open({ viewport: { width: 1440, height: 900 } }); await p.click('#parts'); await run(p, 3); let s = await st(p); ok('打开构件表', s.mode === 'parts' && s.hash === '#构件', s); ok('有一句话', /构件/.test(await note(p)), await note(p));
  for (let v = 270; v < 300; v++) { await p.fill('#scrub input', String(v)); await run(p, .3); if (/100 个/.test(await note(p))) break; } ok('滑杆：认得一百个', /100 个/.test(await note(p)), await note(p)); await p.fill('#scrub input', '1000'); await run(p, 1);
  const hit = l => ev(p, l => { for (let y = 60; y < 860; y += 5) for (let x = 20; x < 1420; x += 6) { const h = 汉字银河.table.hit(x, y); if (h && 汉字银河.info(h.i).label === l) return [x, y]; } }, l); const all = await ev(p, () => { const seen = new Set(); for (let y = 40; y < 880; y += 5) for (let x = 10; x < 1430; x += 5) { const h = 汉字银河.table.hit(x, y); if (h) seen.add(h.i); } return [seen.size, 汉字银河.table.size]; }); ok('每个构件都点得到', all[0] === all[1], all);
  const t = await hit('水'); await p.mouse.move(...t); await run(p, 0.3); ok('悬停说出用量', /个字里有它/.test(await tipText(p)), await tipText(p)); await p.mouse.click(...t); await run(p, 3); s = await st(p); ok('点构件去看它', s.roots === '水', s);
  await p.keyboard.press('Escape'); await run(p, 2); s = await st(p); ok('看完回到构件表', s.mode === 'parts', s); await p.keyboard.press('Escape'); await run(p, 2); s = await st(p); ok('Esc 回银河', s.mode === 'sky', s); await p.context().close();
}
if (only === 'e') { // 校字、帮忙看看（没连后台）
  const p = await open({ viewport: { width: 1440, height: 900 } }, '#' + encodeURIComponent('校') + '=' + encodeURIComponent('湘')); await run(p, 4); let s = await st(p); ok('链接直达校字', s.mend && s.roots === '湘', s); const peek = () => ev(p, () => 汉字银河.mend.peek());
  await p.click('#mend .send'); ok('没改动不让寄', /还没有改动/.test((await peek()).say), (await peek()).say);
  await p.locator('#mend .chip .cut').first().click(); await run(p, 0.2); let k = await peek(); ok('去掉一个构件', k.parts.length === 1 && /再加一个/.test(k.lead), k); await p.click('#mend .send'); ok('一个构件不让寄', /至少要两个/.test((await peek()).say), (await peek()).say);
  await p.click('#mend .plus'); await run(p, 0.2); await p.fill('#mend .pick input', '水'); await p.press('#mend .pick input', 'Enter'); await run(p, 0.3); k = await peek(); ok('打字加回一个', k.parts.join('') === '相水' || k.parts.length === 2, k);
  const n0 = k.own; const dot = await ev(p, () => { const e = document.querySelector('#mend .touch'), m = e.getPointAtLength(e.getTotalLength() / 2).matrixTransform(e.getScreenCTM()); return [m.x, m.y]; }); await p.mouse.click(...dot); await run(p, 0.2); k = await peek(); ok('点一笔换颜色', k.own !== n0, [n0, k.own]);
  await p.fill('#mend textarea', '试一试'); await p.fill('#mend input[placeholder^="名字"]', '某人'); await p.click('#mend .send'); await p.waitForTimeout(700); k = await peek(); ok('没连上时先存着', /还没连上/.test(k.say), k.say); ok('存在浏览器里', await ev(p, () => 汉字银河.mend.left === 1 && JSON.parse(localStorage.getItem('汉字银河.寄件'))[0].名 === '某人'), await ev(p, () => localStorage.getItem('汉字银河.寄件')));
  await p.keyboard.press('Escape'); await run(p, 1); s = await st(p); ok('Esc 先关面板', !s.mend && s.roots === '湘', s); await p.keyboard.press('Escape'); await run(p, 2); s = await st(p); ok('再 Esc 回银河', s.mode === 'sky', s);
  await openW(p, '木'); await run(p, 2); await p.click('#mendopen'); await run(p, 0.5); k = await peek(); ok('不能拆的字也能提', /不能再拆/.test(k.lead), k);  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await run(p, 1);
  await p.goto(p.url().split('#')[0] + '#' + encodeURIComponent('帮忙看看')); await p.reload(); await run(p, 4); s = await st(p); ok('帮忙看看出一个字', s.asking && s.roots.length === 1, s); const w0 = s.roots; await p.locator('#quiz button').first().click(); await p.waitForTimeout(100); await run(p, 3); s = await st(p); ok('点「对」换下一个', s.roots !== w0, [w0, s.roots]);
  await p.locator('#quiz button').nth(1).click(); await run(p, 1); s = await st(p); ok('点「不对」打开面板', s.mend, s); await p.keyboard.press('Escape'); await run(p, 0.5); s = await st(p); ok('Esc 关面板，还在问', !s.mend && s.asking, s); const xb = await ev(p, () => { const b = document.querySelector('#quiz button.x').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }); await p.mouse.click(...xb); await run(p, 2); s = await st(p); ok('× 结束', !s.asking && s.mode === 'sky', s); await p.context().close();
}
if (only === 'f') { // 介绍
  const p = await open({ viewport: { width: 1440, height: 900 } }); await p.click('#menu'); await run(p, 0.6); let s = await st(p); ok('菜单打开介绍', s.book === '这是什么', s); const pages = await ev(p, () => 汉字银河.guide.pages); ok('七页', pages.length === 7, pages);
  for (const n of pages) { await p.locator(`#book nav button[data-to="${n}"]`).click(); await run(p, 0.3); const q = await ev(p, () => { const a = [...document.querySelectorAll('#book article')].find(x => !x.hidden); return { page: a.dataset.page, empty: [...a.querySelectorAll('[data-n]')].filter(b => !b.textContent || /undefined|NaN/.test(b.textContent)).length, fig: [...a.querySelectorAll('figure')].map(f => f.children.length > 0 && f.getBoundingClientRect().height > 40), wide: document.querySelector('#book .page').scrollWidth - document.querySelector('#book .page').clientWidth }; }); ok('翻到 ' + n, q.page === n && !q.empty && q.fig.every(Boolean) && q.wide <= 1, q); }
  s = await st(p); ok('地址跟着翻', /^#页=/.test(s.hash), s.hash); await p.goBack(); await run(p, 0.3); s = await st(p); ok('后退翻回上一页', s.book === pages[5], s); await p.keyboard.press('Escape'); await run(p, 1); s = await st(p); ok('Esc 关介绍', !s.book, s);
  await p.click('#menu'); await run(p, 0.4); await p.locator('#book nav button').nth(3).click(); await p.locator('#book [data-open="薄"]').first().click(); await run(p, 4); s = await st(p); ok('页里点字就去拆', s.roots === '薄' && !s.book, s); await p.context().close();
}
if (only === 'p') { const p = await open({ viewport: { width: 1440, height: 900 } }); console.log(await ev(p, () => { const m = (n, f) => { f(); const t = Date.now(); window.__run(2.4); return n + ' 每帧 ' + ((Date.now() - t) / 60).toFixed(1) + ' 毫秒'; }; const nav = performance.getEntriesByType('navigation')[0]; return [ '载入 ' + Math.round(nav.loadEventEnd) + ' 毫秒', m('全景1', () => {}), m('全景2', () => {}), m('构件表', () => document.querySelector('#parts').click()), m('构件表2', () => {}), m('拆薄', () => 汉字银河.open(汉字银河.find('薄').list)), m('拆六个字', () => 汉字银河.open(汉字银河.find('薄傅蘭寒樹聽').list)), m('放大', () => { document.querySelector('#close').click(); window.__run(2); 汉字银河.sky.zoom(6); window.__run(1); }), m('再放大', () => { 汉字银河.sky.zoom(3); window.__run(1); }), m('回全景', () => { 汉字银河.sky.fit(); window.__run(2); }) ]; })); await p.context().close(); }
ok('没有报错、没有外部请求', !errs.filter(e => !/8740/.test(e)).length, errs.slice(0, 4)); console.log(`${only}：通过 ${pass}，失败 ${fail}`); await b.close(); process.exit(fail ? 1 : 0);
