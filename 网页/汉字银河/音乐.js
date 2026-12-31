/* 汉字银河 · 音乐：现场合成的背景音乐，没有音频文件，也不重复。
   像一张在很空的地方弹的古琴：散音低而长，按音带一点滑和吟，泛音清亮；底下垫一层很轻的长音。
   只用宫商角徵羽五个音（宫 = F）。乐句是写好的，次序、变化和停顿每次现定。

   Music({ button, onNote }) → { toggle, on, chime }
     button   开关按钮；开关状态记在这台电脑上
     onNote(u, 强弱) 每响一个音调用一次，u 是音高（0 低 – 1 高）。没开音乐时照样按谱子调用，星空仍会一颗颗亮

   浏览器规定要等人点一下才能出声，所以第一次点页面任何地方时，音乐才慢慢起来。

   想换成自己的曲子：把音频文件放进这个文件夹，在下一行引号里写上文件名，例如 '流水.mp3'。 */
(function (root) {
  'use strict';

  const FILE = '';
  const VOLUME = 0.8;                                        // 总音量，0–1
  const BEAT = 0.94;                                         // 一拍几秒

  // ---------------------------------------------------------------- 音色：直接算出波形
  const hz = semi => 174.614 * Math.pow(2, semi / 12);       // 半音数，从宫音 F3 算起
  const RATE = 24000, SR = 44100;                            // 弦音、回声的采样率

  // 一条泛音：衰减的正弦，拆成快慢两段，慢的那段音高差一点点，余音里有轻微的起伏
  function ring(out, w1, w2, a, tau) {
    let x1 = 0, y1 = 1, x2 = 0, y2 = 1, e1 = a * 0.62, e2 = a * 0.38;
    const c1 = Math.cos(w1), s1 = Math.sin(w1), c2 = Math.cos(w2), s2 = Math.sin(w2), d1 = Math.exp(-1 / (tau * 0.42 * RATE)), d2 = Math.exp(-1 / (tau * 1.25 * RATE));
    for (let i = 0, end = Math.min(out.length, Math.ceil(tau * 1.25 * RATE * 11)); i < end; i++) {   // 衰减到听不见就不算了
      out[i] += x1 * e1 + x2 * e2;
      let t = x1 * c1 + y1 * s1; y1 = y1 * c1 - x1 * s1; x1 = t;
      t = x2 * c2 + y2 * s2; y2 = y2 * c2 - x2 * s2; x2 = t;
      e1 *= d1; e2 *= d2;
    }
  }

  // 一根弦：许多泛音叠起来，越高的衰减越快。每算完一条就 yield 一次，让出时间给画面
  function* pluck(f0, kind) {
    const harmonic = kind === 'fan', secs = harmonic ? 5.5 : f0 < 130 ? 7.5 : 6, n = Math.floor(secs * RATE), out = new Float32Array(n);
    let seed = Math.floor(f0 * 1000) + (harmonic ? 7 : 0);
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const count = harmonic ? 5 : Math.min(26, Math.floor(7600 / f0)), life = harmonic ? 1.25 : 1.5 * Math.pow(150 / f0, 0.35);
    for (let k = 1; k <= count; k++) {
      const f = f0 * k * Math.sqrt(1 + 0.00012 * k * k), a = harmonic ? [1, 0.24, 0.11, 0.035, 0.015][k - 1] : Math.abs(Math.sin(k * Math.PI * 0.19)) / Math.pow(k, 1.12) * Math.exp(-f / 3000);
      const tau = life / (1 + Math.pow(f / 1150, 1.15)), w1 = 6.2831853 * f / RATE, w2 = 6.2831853 * (f + 0.12 + 0.28 * rnd()) / RATE;
      ring(out, w1, w2, a, tau);
      yield;
    }
    // 指尖碰弦的一点声音
    let lp = 0, hp = 0;
    for (let i = 0; i < RATE * 0.05; i++) { const w = rnd() * 2 - 1; lp += (w - lp) * 0.34; hp += (lp - hp) * 0.12; out[i] += (lp - hp) * (harmonic ? 0.05 : 0.13) * Math.exp(-i / (RATE * 0.007)); }
    let peak = 0;
    const rise = RATE * (harmonic ? 0.005 : 0.0022), fall = RATE * 0.4;
    for (let i = 0; i < n; i++) { out[i] *= Math.min(1, i / rise) * Math.min(1, (n - 1 - i) / fall); peak = Math.max(peak, Math.abs(out[i])); }
    for (let i = 0; i < n; i++) out[i] /= peak;
    return out;
  }

  // 空旷处的回声（左右声道各算一次）：越往后越暗的一团噪声
  function* hall(rate, side) {
    const secs = 5.2, n = Math.floor(secs * rate);
    let seed = 1216 + side * 7919;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const h = new Float32Array(n);
    let a = 0, b = 0, low = 0;
    for (let i = Math.floor(rate * 0.018); i < n; i++) {
      const t = i / rate, k = 0.05 + 0.42 * Math.exp(-t * 1.5);
      a += ((rnd() * 2 - 1) - a) * k; b += (a - b) * k; low += (b - low) * 0.012;
      h[i] = (b - low) * Math.min(1, (t - 0.018) / 0.05) * Math.exp(-t * 6.9 / secs) / Math.sqrt(k) * Math.min(1, (secs - t) / 0.5);
      if (i % 16384 === 0) yield;
    }
    return h;
  }

  // 每种声音只算一次，存着反复用
  const store = new Map();
  const finish = job => { let r; do r = job.next(); while (!r.done); return r.value; };
  const keep = (key, make) => { if (!store.has(key)) store.set(key, finish(make())); return store.get(key); };
  const string = (semi, kind) => [kind + semi, () => pluck(hz(semi), kind)], space = (rate, side) => ['hall' + rate + side, () => hall(rate, side)];
  const note = (semi, kind) => keep(...string(semi, kind)), echo = (rate, side) => keep(...space(rate, side));
  // 打开页面后先悄悄算好，每次只算几毫秒：开场动画不受影响，第一次点击时也不会卡
  function warmUp(list) {
    let key = '', job = null;
    const slice = () => {
      const t0 = performance.now();
      do {
        if (!job) { const next = list.shift(); if (!next) return; key = next[0]; if (store.has(key)) continue; job = next[1](); }
        const r = job.next();
        if (r.done) { if (!store.has(key)) store.set(key, r.value); job = null; }
      } while (performance.now() - t0 < 4);
      setTimeout(slice, 10);
    };
    setTimeout(slice, 1200);
  }

  // ---------------------------------------------------------------- 乐器：在给定的音频环境里弹一个音（也能离线渲染，用来检查）
  function Qin(ctx) {
    const bank = new Map();
    const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14; limiter.ratio.value = 4; limiter.knee.value = 14; limiter.attack.value = 0.006; limiter.release.value = 0.3;
    limiter.connect(ctx.destination);
    const master = gain(0, limiter);
    const body = ctx.createBiquadFilter(), air = ctx.createBiquadFilter(), room = ctx.createConvolver();
    body.type = 'peaking'; body.frequency.value = 240; body.Q.value = 0.8; body.gain.value = 3;
    air.type = 'highshelf'; air.frequency.value = 3200; air.gain.value = -5;
    const ir = echo(ctx.sampleRate, 0), rb = ctx.createBuffer(2, ir.length, ctx.sampleRate); rb.copyToChannel(ir, 0); rb.copyToChannel(echo(ctx.sampleRate, 1), 1);
    room.buffer = rb; room.connect(gain(0.9, master));
    body.connect(air); air.connect(gain(0.62, master)); air.connect(gain(0.42, room));
    const pads = ctx.createBiquadFilter(); pads.type = 'lowpass'; pads.frequency.value = 620; pads.Q.value = 0.3;
    pads.connect(gain(0.5, master)); pads.connect(gain(0.6, room));

    function sample(semi, kind) {
      const key = kind + semi;
      if (!bank.has(key)) { const d = note(semi, kind), b = ctx.createBuffer(1, d.length, RATE); b.copyToChannel(d, 0); bank.set(key, b); }
      return bank.get(key);
    }
    // ev: { semi, kind: san 散音 | an 按音 | fan 泛音, vel, slide 从几个半音外滑进来, sway 吟 }
    function play(ev, t) {
      const src = ctx.createBufferSource(), g = ctx.createGain(), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      src.buffer = sample(ev.semi, ev.kind === 'fan' ? 'fan' : 'xian');
      g.gain.value = ev.vel * (ev.kind === 'fan' ? 0.20 : ev.kind === 'san' ? 0.30 : 0.27);
      const r = src.playbackRate;
      if (ev.slide || ev.sway) {                             // 绰注：滑进音位；吟：到位后手指轻轻摇
        const N = 72, T = 2.4, c = new Float32Array(N);
        for (let i = 0; i < N; i++) {
          const s = i / (N - 1) * T, a = ev.slide ? ev.slide * (s < 0.09 ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, (s - 0.09) / 0.2))) : 0;
          const b = ev.sway ? ev.sway * Math.sin(6.2832 * 4.6 * (s - 0.45)) * Math.max(0, Math.min(1, (s - 0.45) / 0.4)) * Math.exp(-Math.max(0, s - 1.1) * 1.6) : 0;
          c[i] = Math.pow(2, (a + b) / 12);
        }
        r.setValueCurveAtTime(c, t, T);
      }
      src.connect(g);
      if (pan) { pan.pan.value = Math.max(-0.5, Math.min(0.5, (ev.semi - 6) / 40)); g.connect(pan); pan.connect(body); } else g.connect(body);
      src.start(t);
      src.onended = () => { src.disconnect(); g.disconnect(); if (pan) pan.disconnect(); };
    }
    // 垫底的长音：两三个音的和声，慢慢浮上来、再沉下去
    function pad(semis, t, len) {
      const g = ctx.createGain(); g.connect(pads);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.046, t + len * 0.42); g.gain.linearRampToValueAtTime(0.0, t + len);
      semis.forEach((s, i) => [0, 1].forEach(j => {
        const o = ctx.createOscillator(), v = ctx.createGain();
        o.type = j ? 'triangle' : 'sine'; o.frequency.value = hz(s) + j * (0.11 + 0.05 * i); v.gain.value = [0.8, 0.7, 0.5][i] * (j ? 0.28 : 0.8);   // 两个振荡器差零点几赫兹，只留很慢的呼吸感
        o.connect(v); v.connect(g); o.start(t); o.stop(t + len + 0.1);
        o.onended = () => { o.disconnect(); v.disconnect(); if (!i && !j) g.disconnect(); };
      }));
    }
    return { play, pad, master };
  }

  // ---------------------------------------------------------------- 谱子
  //            0   1   2  3  4  5  6  7   8   9   10  11  12
  const SCALE = [-5, -3, 0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];        // 徵 羽 宫 商 角 徵 羽 宫 商 角 徵 羽 宫
  const SAY = [                                                          // 起句：[第几个音, 几拍]
    [[5, 1.5], [6, 0.5], [7, 2], [6, 1], [5, 3]],
    [[4, 1], [5, 1], [4, 0.5], [3, 0.5], [2, 3]],
    [[2, 1], [3, 1], [4, 2], [3, 1], [1, 3]],
    [[5, 0.75], [5, 0.75], [6, 0.5], [8, 2], [7, 3]],
    [[4, 1], [3, 0.5], [4, 0.5], [5, 2], [6, 3]],
    [[2, 1.5], [4, 0.5], [5, 1.5], [6, 0.5], [5, 3]],
    [[7, 1.5], [6, 0.5], [5, 1], [6, 3]],
  ];
  const ANSWER = [                                                       // 对句：落回宫、徵
    [[7, 1.5], [6, 0.5], [5, 1], [4, 1], [5, 3.5]],
    [[6, 1], [5, 1], [4, 1], [5, 0.5], [3, 0.5], [2, 3.5]],
    [[1, 1], [2, 1], [3, 1], [2, 3.5]],
    [[3, 1], [5, 1], [4, 0.5], [3, 0.5], [2, 1], [0, 3.5]],
    [[5, 1], [4, 1], [3, 1], [2, 3.5]],
    [[4, 1.5], [3, 0.5], [1, 1], [2, 3.5]],
  ];
  const CLEAR = [                                                        // 泛音句：高而清
    [[7, 1], [8, 1], [9, 2], [8, 1], [7, 3]],
    [[10, 1.5], [9, 0.5], [8, 1], [7, 3]],
    [[9, 1], [10, 1], [11, 2], [10, 3]],
    [[7, 0.75], [7, 0.75], [9, 0.5], [10, 2], [12, 3]],
    [[12, 1], [10, 1], [9, 1], [7, 3]],
  ];
  const BASS = { 0: [-17, -12], 1: [-15, -10], 2: [-12, -17], 3: [-10, -17], 4: [-15, -12] };      // 每个音底下配哪根空弦（按五声里的次序）
  const HARMONY = [[-12, -5, 2], [-15, -8, 0], [-17, -10, -3], [-10, -3, 4], [-12, -5, 4]];

  function Score(random) {
    const pick = a => a[Math.floor(random() * a.length)];
    let step = 0, said = null, chord = 0;
    // 下一段：{ notes: [{ at 拍, idx, semi, kind, vel, slide, sway }], pad, beats 总拍数 }
    function next() {
      const place = step++ % 4, notes = [];
      let line, kind = 'an';
      if (place === 0) line = said = pick(SAY);
      else if (place === 2 && random() < 0.55) line = said.map(([i, b], n) => (n && n < said.length - 1 && random() < 0.3 ? [Math.max(0, Math.min(12, i + (random() < 0.5 ? 1 : -1))), b] : [i, b]));   // 变着样再说一遍
      else if (place === 2 || random() < 0.16) { line = pick(CLEAR); kind = 'fan'; }
      else line = pick(ANSWER);
      let at = 0;
      line.forEach(([idx, beats], n) => {
        const long = beats >= 2, lastOne = n === line.length - 1, arc = Math.sin((n + 0.7) / line.length * Math.PI);
        notes.push({ at: at + (random() - 0.5) * 0.05, idx, semi: SCALE[idx], kind: kind === 'fan' ? 'fan' : idx <= 1 ? 'san' : 'an', vel: 0.58 + 0.3 * arc + 0.08 * random(),
          slide: kind === 'an' && random() < (long ? 0.42 : 0.12) ? -2 : 0, sway: kind === 'an' && long ? 0.16 + 0.1 * random() : 0 });
        if ((n === 0 && random() < 0.75) || (lastOne && random() < 0.6)) notes.push({ at: at + (n ? 0.5 : 0) + 0.02, idx: -1, semi: pick(BASS[(idx % 5 + 5) % 5]), kind: 'san', vel: 0.55 + 0.12 * random() });
        if (lastOne && kind === 'an' && idx > 4 && random() < 0.35) notes.push({ at: at + 0.03, idx: -1, semi: SCALE[idx] - 12, kind: 'san', vel: 0.45 });   // 撮：高低八度一起响
        at += beats * (1 + (random() - 0.5) * 0.07);
      });
      const rest = place === 3 ? 3.5 + 2.5 * random() : 1.2 + 1.6 * random();
      if (place % 2 === 0) chord = (chord + 1 + Math.floor(random() * 3)) % HARMONY.length;
      return { notes: notes.sort((a, b) => a.at - b.at), pad: place % 2 === 0 ? HARMONY[chord] : null, beats: at + rest };
    }
    return { next, begin() { step = 0; } };
  }

  // ---------------------------------------------------------------- 开关与调度
  function Music({ button, onNote }) {
    const AC = root.AudioContext || root.webkitAudioContext, KEY = '汉字银河·音乐', OLD = '汉字宇宙·音乐';
    const memory = v => { try { if (v === undefined) return localStorage.getItem(KEY) ?? localStorage.getItem(OLD); localStorage.setItem(KEY, v); } catch (e) { /* 有的浏览器不许本地页面存东西，忽略 */ } return null; };
    const score = Score(Math.random);
    let ctx = null, qin = null, tape = null, on = false, touched = false, at = 0, queue = [];
    let ramp = { from: 0, to: 0, t: 0, secs: 1 };             // 自己记着音量渐变到哪了：有的浏览器读不出渐变中的值
    const now = () => (on && ctx ? ctx.currentTime : performance.now() / 1000);

    function fade(v, secs) {
      if (tape) { const from = tape.volume, t0 = performance.now(), run = () => { const u = Math.min(1, (performance.now() - t0) / 1000 / secs); tape.volume = from + (v * VOLUME - from) * u; if (u < 1) setTimeout(run, 60); else if (!v) tape.pause(); }; run(); return; }
      const g = qin.master.gain, t = ctx.currentTime, from = ramp.from + (ramp.to - ramp.from) * Math.max(0, Math.min(1, (t - ramp.t) / ramp.secs));
      g.cancelScheduledValues(t); g.setValueAtTime(from, t); g.linearRampToValueAtTime(v * VOLUME, t + secs); ramp = { from, to: v * VOLUME, t, secs };
    }
    function start() {
      if (on) return;
      if (FILE) { tape = tape || Object.assign(new Audio(FILE), { loop: true, volume: 0 }); tape.play().catch(e => { console.warn(`音乐文件放不出来：${FILE}`, e.message); stop(); }); }
      else {
        if (!AC) return;
        if (!ctx) { try { ctx = new AC({ sampleRate: SR }); } catch (e) { ctx = new AC(); } qin = Qin(ctx); }
        ctx.resume();
      }
      on = true; at = now() + 0.6; queue = []; score.begin(); fade(1, 3.5); show();   // 总从起句开始，底下垫着长音
    }
    function stop() { if (!on) return; fade(0, 0.9); on = false; at = now() + 1.5; queue = []; if (ctx) setTimeout(() => { if (!on) ctx.suspend(); }, 1100); show(); }
    function set(v) { touched = true; if (v) start(); else stop(); memory(v ? '开' : '关'); }
    function show() { button.setAttribute('aria-pressed', on ? 'true' : 'false'); button.title = (on ? '关掉音乐' : '播放音乐') + '（按 M）'; }

    // 提前一两秒把下一段排好；到点时告诉星空
    function tick() {
      if (document.hidden) return;
      const t = now();
      if (at < t - 1) at = t + 0.3;                           // 从后台回来，接着往下弹
      while (at < t + 1.4) {
        const part = score.next();
        for (const n of part.notes) queue.push({ ...n, t: at + Math.max(0, n.at) * BEAT });
        if (part.pad && on && qin) qin.pad(part.pad, at, part.beats * BEAT * 2.1);
        at += part.beats * BEAT;
      }
      queue.sort((a, b) => a.t - b.t);
      while (queue.length && queue[0].t < t + 0.7) {
        const n = queue.shift(), late = Math.max(0, n.t - t);
        if (n.t < t - 0.5) continue;                          // 页面在后台时错过的音，不补
        if (on && qin) qin.play(n, Math.max(ctx.currentTime + 0.01, n.t));
        if (n.idx >= 0) setTimeout(() => { if (!document.hidden) onNote(n.idx / 12, n.vel); }, (late + (on && ctx && ctx.outputLatency || 0)) * 1000);
      }
    }
    setInterval(tick, 180);
    document.addEventListener('visibilitychange', () => {
      if (!on) return;
      if (tape) { if (document.hidden) tape.pause(); else tape.play().catch(() => {}); return; }
      if (document.hidden) { fade(0, 0.5); setTimeout(() => { if (document.hidden) ctx.suspend(); }, 700); } else { ctx.resume(); fade(1, 1.6); }
    });

    // 第一次点页面时开始（以前关掉过就不自动开）
    const first = e => {
      if (touched || button.contains(e.target) || e.code === 'KeyM') return;   // 按钮和 M 键自己会开
      touched = true;
      if (memory() !== '关') start();
    };
    for (const type of ['pointerup', 'keydown']) root.addEventListener(type, first, { capture: true });
    button.addEventListener('click', () => set(!on));
    show();
    if (AC && !FILE && memory() !== '关') warmUp([space(SR, 0), space(SR, 1), ...[...SCALE, -17, -15, -12, -10].map(s => string(s, 'xian')), ...SCALE.slice(5).map(s => string(s, 'fan'))]);

    return {
      toggle: () => set(!on), on: () => on,
      // 选中一个字：三四个泛音往上走，与正在弹的同一个调
      chime(u) {
        if (!on || !qin) return;
        const from = 5 + Math.round(Math.max(0, Math.min(1, u)) * 4), t = ctx.currentTime + 0.03;
        [0, 1, 2, 4].forEach((d, i) => { const idx = Math.min(12, from + d); qin.play({ semi: SCALE[idx], kind: 'fan', vel: 0.5 - 0.07 * i }, t + i * 0.13); });
      },
    };
  }

  root.Music = Music;
  root.Music.parts = { Qin, Score, BEAT, VOLUME, note, echo };       // 供离线渲染检查
})(window);
