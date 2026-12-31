/* 整理意见：看大家说哪个字拆得不对，采纳或不采纳，然后重新生成页面。
   数据从 后台.py 的 /管理/清单 来，字形从 汉字银河 的 数据.js 来。别人写的话一律用 textContent 放进页面，不当网页代码看。 */
(function () {
  'use strict';
  const $ = s => document.querySelector(s), HUES = ['#ff8163', '#7fb8f7', '#ecba55', '#6fcfab', '#c0a1f2', '#ff9ec4', '#b7d56a', '#9ad7e6'], NS = 'http://www.w3.org/2000/svg', at = new Map(UNIVERSE.chars.map((r, i) => [r[0], i]));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
  const full = l => (l[0] === '*' ? l.slice(1) || '其余的笔画' : l), parts = l => (l.length ? l.map(full).join(' ＋ ') : '不能再拆');
  let key = '', data = null, tab = '待看', word = '', count = -1;

  // 钥匙写在网址的 # 后面：# 后面的东西不会发给服务器。读过就从地址栏拿掉
  const keep = v => { try { if (v !== undefined) sessionStorage.setItem('钥匙', v); return sessionStorage.getItem('钥匙') || ''; } catch (e) { return v || ''; } };
  if (location.hash.length > 1) { key = keep(decodeURIComponent(location.hash.slice(1))); history.replaceState(null, '', location.pathname); } else key = keep();

  async function call(path, body, raw) {
    const r = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-Key': key }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    if (r.status === 403 || r.status === 429) { lock(r.status === 429 ? '试得太多了，过几分钟再来。' : key ? '这把钥匙不对。' : ''); throw new Error('钥匙'); }
    if (raw && r.ok) return r; const j = await r.json(); if (!r.ok) throw new Error(j.错 || r.status); return j;
  }
  function lock(why) { $('header').hidden = $('#tabs').hidden = true; $('#ask').hidden = false; $('#wrong').textContent = why; $('#list').textContent = ''; $('#key').focus(); }
  $('#key').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.value.trim()) { key = keep(e.target.value.trim()); e.target.value = ''; load(); } });
  let gone = 0; function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(gone); gone = setTimeout(() => t.classList.remove('on'), 3200); }

  // 一个字的小篆，按「每笔归谁」上色
  function glyph(c, own) {
    const s = document.createElementNS(NS, 'svg'), i = at.get(c); s.setAttribute('viewBox', '-0.55 -0.55 1.1 1.1'); s.setAttribute('aria-hidden', 'true'); if (i === undefined) return s;
    const r = UNIVERSE.chars[i], g = Geo.glyph(r[3], own ? Geo.toLines(r[17], own, r[3].split('!').length) : '').segs, d = []; for (let j = 0; j < g.length; j += 8) { const k = own ? g[j + 7] : 0; d[k] = (d[k] || '') + (g[j + 4] === 0 || !d[k] ? `M${g[j].toFixed(3)} ${g[j + 1].toFixed(3)}` : '') + `L${g[j + 2].toFixed(3)} ${g[j + 3].toFixed(3)}`; }
    d.forEach((v, k) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', v); if (own) p.style.stroke = HUES[k % HUES.length]; s.append(p); }); return s;
  }

  const waits = w => w.改.some(o => !o.办 && !o.相同), said = w => w.改.some(o => o.相同 && o.信.some(m => m.话));
  const TABS = {
    待看: w => waits(w) || said(w) && !w.改.some(o => o.相同 && o.办), 已采纳: w => w.改.some(o => o.办 === '采纳'), 没采纳: w => w.改.some(o => o.办 === '不采纳'), 都说对: w => !w.改.length && w.对 > 0, 全部: () => true,
  };
  async function load(quiet) {
    let j; try { j = await call('/管理/清单'); } catch (e) { if (!quiet && e.message !== '钥匙') toast('连不上意见箱'); return; }
    const more = count >= 0 ? j.总数.改 - count : 0; count = j.总数.改; if (quiet && more <= 0 && JSON.stringify(j.重建) === JSON.stringify(data.重建)) return;
    data = j; $('#ask').hidden = true; $('header').hidden = $('#tabs').hidden = false; if (quiet && more > 0) toast(`新到 ${more} 条`); draw();
  }
  function draw() {
    const t = data.总数, todo = data.字.reduce((n, w) => n + w.改.filter(o => o.等重建).length, 0); $('#sum').textContent = t.人 ? `${t.人} 个人看过 ${t.字} 个字，提了 ${t.改} 条改法${data.坏行 ? `；${data.坏行} 行读不出来` : ''}` : '';
    $('#build').disabled = data.重建.在跑; $('#build').textContent = todo ? `重新生成页面（${todo} 处改动）` : '重新生成页面';
    const tabs = $('#tabs'), typing = document.activeElement && document.activeElement.id === 'find', box = $('#find') || el('input'); tabs.textContent = '';
    for (const [k, f] of Object.entries(TABS)) { const b = el('button', '', `${k} ${data.字.filter(f).length}`); b.setAttribute('aria-pressed', String(k === tab)); b.addEventListener('click', () => { tab = k; draw(); }); tabs.append(b); }
    if (!box.id) { box.id = 'find'; box.placeholder = '找一个字'; box.setAttribute('aria-label', '找一个字'); box.addEventListener('input', e => { if (!e.isComposing) { word = box.value.trim(); draw(); } }); box.addEventListener('compositionend', () => { word = box.value.trim(); draw(); }); } tabs.append(box); if (typing) box.focus();
    const l = data.字.filter(w => (word ? word.includes(w.字) : TABS[tab](w))).sort((a, b) => Math.max(0, ...b.改.map(o => (o.办 ? 0 : o.人数))) - Math.max(0, ...a.改.map(o => (o.办 ? 0 : o.人数))) || (a.时 < b.时 ? 1 : -1));
    $('#list').textContent = ''; for (const w of l.slice(0, 200)) $('#list').append(card(w));
    $('#empty').hidden = !!l.length; $('#empty').textContent = data.字.length ? '这里没有了。' : '还没有人寄来意见。'; run(data.重建);
  }
  function card(w) {
    const box = el('section', 'word'), side = el('aside'), body = el('div'), h = el('h2'), a = el('a', '', w.字); a.href = '/#拆=' + encodeURIComponent(w.字); a.target = '_blank'; a.rel = 'noopener'; a.title = '在银河里看这个字'; h.append(a);
    side.append(glyph(w.字, w.现归), h, el('div', 'small', parts(w.现)), el('div', 'small', w.对 ? `${w.对} 个人说对` : '')); if (w.人工) side.append(el('div', 'small', '字库里人工改过，以那边为准；要改请到标注台'));
    for (const o of w.改) body.append(idea(w, o)); if (!w.改.length) body.append(el('p', 'small', '没有人想改。')); box.append(side, body); return box;
  }
  function idea(w, o) {
    const d = el('div', 'idea' + (o.办 === '不采纳' ? ' off' : '')), t = el('div'), act = el('div', 'do'), same = o.相同, tint = o.形 === w.形 ? o.归 : '';
    const paint = !o.拆.length || tint ? tint : same ? w.现归 : ''; d.append(glyph(w.字, paint)); t.append(el('b', '', same ? '没改拆法，只留了话' : parts(o.拆)), document.createElement('br'));
    const only = !same && String(o.拆) === String(w.现); t.append(el('small', '', `${o.人数} 个人${o.处数 && o.处数 < o.人数 ? `，来自 ${o.处数} 处` : ''}${only ? '。拆法一样，笔画分得不一样' : ''}${!same && o.拆.length && !tint ? '。没说哪一笔归谁，由程序来分' : ''}`));
    const say = (what, text, cls) => { const b = el('button', cls || 'btn', text); b.addEventListener('click', async () => { b.disabled = true; try { await call('/管理/办', { 字: w.字, 拆: o.拆, 办: what }); await load(); } catch (e) { toast(e.message); b.disabled = false; } }); return b; };
    if (o.办 === '采纳') act.append(el('span', 'done', o.等重建 ? '已采纳，等着重新生成' : '已采纳'), say('撤回', '撤回', 'link')); else if (o.办 === '不采纳') act.append(el('span', 'small', same ? '看过了' : '没有采纳'), say('撤回', '重新考虑', 'link')); else if (same) act.append(say('不采纳', '看过了')); else act.append(say('采纳', '采纳', 'btn main'), say('不采纳', '不采纳'));
    d.append(t, act);
    for (const m of o.信) {
      if (!m.话 && !m.名 && !m.联) continue; const p = el('p', 'note', m.话 ? m.话 + '\n' : ''); p.append(el('small', '', [m.名 || '没留名字', m.联, m.时.slice(0, 16).replace('T', ' ')].filter(Boolean).join('　')));
      if (m.名 || m.联) { const b = el('button', 'link', '抹掉名字和联系方式'); b.addEventListener('click', async () => { if (!window.confirm('这台电脑寄来的所有意见，都会抹掉名字和联系方式，意见本身留着。抹掉以后找不回来。')) return; const r = await call('/管理/抹掉', { 人: m.人 }); toast(`抹掉了 ${r.抹掉} 条里的`); load(); }); p.append('　', b); }
      d.append(p);
    }
    return d;
  }

  // 重新生成
  let clock = 0, asked = false;
  function run(s) { const r = $('#run'); r.hidden = !(s.在跑 || s.成了 === false || asked); r.querySelector('span').textContent = s.在跑 ? '正在重新生成，通常不到一分钟……' : s.成了 ? '好了。刷新汉字银河就能看到。' : s.成了 === false ? '没有跑成，页面还是原来的样子。' : ''; r.querySelector('pre').textContent = s.说.join('\n'); }
  async function follow() { const s = await call('/管理/重建'); run(s); $('#build').disabled = s.在跑; if (s.在跑) { clearTimeout(clock); clock = setTimeout(follow, 1200); } else if (s.成了) { toast('好了'); setTimeout(() => location.reload(), 1500); } }
  $('#build').addEventListener('click', async () => { asked = true; $('#build').disabled = true; try { await call('/管理/重建', {}); follow(); } catch (e) { toast(e.message); } });

  $('#save').addEventListener('click', async () => { const r = await call('/管理/导出', undefined, true), a = el('a'); a.href = URL.createObjectURL(await r.blob()); a.download = `汉字银河-意见-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); });
  $('#take').addEventListener('click', () => $('#file').click());
  $('#file').addEventListener('change', async e => { for (const f of e.target.files) { try { const r = await call('/管理/收', await f.text()); toast(`${f.name}：收下 ${r.收下} 条，已有 ${r.已有} 条，不合格 ${r.不合格} 条`); } catch (x) { toast(x.message); } } e.target.value = ''; load(); });

  if (key) load(); else lock('');
  setInterval(() => { if (!document.hidden && data && !data.重建.在跑 && $('#ask').hidden) load(true); }, 15000);
  window.整理 = { load, get data() { return data; } };
})();
