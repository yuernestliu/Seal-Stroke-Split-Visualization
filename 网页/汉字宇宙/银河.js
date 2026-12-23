/* 汉字宇宙 · 银河：用显卡（WebGL2）画整片星空。
   只管「画」：星在哪、多亮、写谁的字，由 星空.js 每一帧告诉它。

   Galaxy(canvas, { seeds, river }) → { resize, frame, lower, look, quality }，没有 WebGL2 时退回到 Flat（同样的接口，简单画法）
     seeds  真实的星 [{ x, y, w }]：星尘和辉光的疏密全由它们算出
     river  [河长, 倾斜, 弯度]，与 构建.py 的 银河() 一致：星尘顺着河走

   一帧分四步，亮度用高动态范围累加，最后像冲洗底片一样压到屏幕上，所以密处发亮但不会糊成一片白：
     1 辉光与尘埃暗带（云的纹理随河缓缓流动）
     2 远处的星 → 星尘 → 真实的星（逐颗算闪烁，都是锐利的光点）
     3 笔画（小篆的字、连线、尾迹），按矢量画，放多大都清楚
     4 光晕、压暗四角、加极细的颗粒，免得暗部出现色带

   外观常用的几个数都在 LOOK 里。 */
(function (root) {
  'use strict';

  const LOOK = {
    exposure: 1.0,        // 整体曝光
    glow: 1.0,            // 云的亮度
    dust: 1.0,            // 尘埃暗带的深浅
    bloom: 0.42,          // 亮处的光晕
    grains: 42000,        // 星尘粒数
    far: 2600,            // 远处的星
    flow: 2.2,            // 河水流动的快慢（世界坐标，每秒）
  };

  const HEAD = '#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';

  // ---------------------------------------------------------------- 着色器共用：河的坐标、星的疏密、云和暗带
  const RIVER = `
uniform vec4 uRiver;                       // cos, sin, 河长, 弯度
uniform vec4 uMap;                         // 疏密图的左上角和 1/宽、1/高
uniform sampler2D uDen, uNoise;
uniform float uT, uFlow, uDust;
vec2 toRiver(vec2 w){ vec2 q = vec2(w.x*uRiver.x + w.y*uRiver.y, w.y*uRiver.x - w.x*uRiver.y); q.y -= uRiver.w*uRiver.z*sin(q.x/uRiver.z*5.340708); return q; }
vec2 fromRiver(vec2 q){ float y = q.y + uRiver.w*uRiver.z*sin(q.x/uRiver.z*5.340708); return vec2(q.x*uRiver.x - y*uRiver.y, q.x*uRiver.y + y*uRiver.x); }
vec3 density(vec2 w){ return textureLod(uDen, (w - uMap.xy)*uMap.zw, 0.).rgb; }
// 返回 x 云的厚薄 0–1，y 暗带挡住多少光，z 冷暖的起伏
vec3 field(vec2 q, float d){
  vec2 p = q/vec2(1500., 760.); p.x -= uT*uFlow/1500.;
  vec2 a = N(p*vec2(1., .8) + vec2(.13, .31)).rg - .5;
  vec2 b = N(p*2.7 + a*.5 + vec2(.57, .11)).gr - .5;
  vec2 s = p + a*vec2(.12, .22) + b*vec2(.022, .038);
  float big = N(s*1.6 + vec2(.41, .77)).r, fine = N(s*4.3 + vec2(.11, .37)).a, tiny = N(s*11. + vec2(.71, .23)).a;
  float cloud = smoothstep(.22, .82, big*.56 + fine*.28 + tiny*.16);
  float r1 = N(s*vec2(.95, 1.25) + vec2(.23, .61)).b, r2 = N(s*vec2(2.7, 3.3) + vec2(.83, .19)).b;
  float n0 = (a.y*1.5 + b.x*.5)*230. + 26.*sin(q.x/230. + 1.3);            // 主暗带沿着河心蜿蜒
  float w = 6. + 40.*smoothstep(.40, .74, N(p*vec2(2.1, .7) + vec2(.9, .45)).r);
  float rift = smoothstep(1.25, .25, abs(q.y - n0)/w)*smoothstep(.30, .62, r2*.55 + fine*.55);
  float veins = smoothstep(.60, .92, r1*.72 + r2*.34);
  float lane = (rift*1.7 + veins*.95)*(.4 + 1.1*fine);
  return vec3(cloud, uDust*lane*smoothstep(.03, .4, d), big - .5 + a.x*.6);
}`;

  // 河里的光怎样被选中的字推开：选中处变暗，星让出位置
  const HOLE = `
uniform vec4 uHole; uniform float uF;
float clearing(vec2 w){ return 1. - uF*uHole.w*(1. - smoothstep(.62, 1.55, distance(w, uHole.xy)/max(uHole.z, 1.))); }`;

  const VS_FULL = HEAD + 'out vec2 vUV; void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUV = p; gl_Position = vec4(p*2. - 1., 0., 1.); }';

  // 噪声底图：可以无缝平铺，云、暗带都从它取
  const FS_NOISE = HEAD + `
in vec2 vUV; out vec4 o;
uint h(uvec2 p, uint s){ uint x = p.x*1597334673u ^ p.y*3812015801u ^ s*2798796415u; x ^= x >> 15; x *= 2246822519u; x ^= x >> 13; x *= 3266489917u; return x ^ (x >> 16); }
vec2 g(ivec2 p, int per, uint s){ p = ((p % per) + per) % per; float a = float(h(uvec2(p), s))*1.4629180792671596e-9; return vec2(cos(a), sin(a)); }
float gn(vec2 x, int per, uint s){
  ivec2 i = ivec2(floor(x)); vec2 f = fract(x), u = f*f*f*(f*(f*6. - 15.) + 10.);
  return mix(mix(dot(g(i, per, s), f), dot(g(i + ivec2(1, 0), per, s), f - vec2(1, 0)), u.x),
             mix(dot(g(i + ivec2(0, 1), per, s), f - vec2(0, 1)), dot(g(i + ivec2(1, 1), per, s), f - vec2(1, 1)), u.x), u.y)*1.5; }
float fbm(int per, int n, uint s, float k){ float a = .5, v = 0.; for (int i = 0; i < n; i++){ v += a*gn(vUV*float(per), per, s + uint(i)*17u); per *= 2; a *= k; } return clamp(.5 + v*.72, 0., 1.); }
float ridge(int per, int n, uint s){ float a = .5, v = 0., w = 1.; for (int i = 0; i < n; i++){ float r = 1. - abs(gn(vUV*float(per), per, s + uint(i)*31u))*1.55; r = max(r, 0.); r *= r; v += a*r*w; w = clamp(r*1.6, 0., 1.); per *= 2; a *= .55; } return clamp(v*.98, 0., 1.); }
void main(){ o = vec4(fbm(4, 8, 11u, .52), fbm(3, 7, 101u, .5), ridge(4, 7, 211u), fbm(10, 6, 307u, .56)); }`;

  // 1 辉光与暗带
  const FS_NEB = HEAD + '#define N(u) texture(uNoise, u)\n' + RIVER + HOLE + `
in vec2 vUV; out vec4 o;
uniform vec2 uView, uCam, uVC, uPar; uniform float uK, uGlow;
void main(){
  vec2 css = vec2(vUV.x, 1. - vUV.y)*uView;
  vec2 w = (css - uVC - uPar*-3.)/uK + uCam, q = toRiver(w);
  vec3 d = density(w);
  float D = d.r*.16 + d.g*.62 + d.b*1.0;
  if (D < .0006){ o = vec4(0., 0., 0., 1.); return; }
  vec3 f = field(q, D);
  float body = 1. - exp(-D*(.42 + 1.5*f.x*f.x));
  float core = smoothstep(.22, 1.15, d.g*.75 + d.b*.7)*smoothstep(.12, .8, f.x + .15);
  vec3 cool = vec3(.040, .125, .36), mid = vec3(.25, .21, .34), warm = vec3(1.0, .68, .39);
  vec3 col = mix(cool, mid, smoothstep(.10, .50, body + f.z*.35));
  col = mix(col, warm, core*(.72 + .5*f.z));
  float lum = body*(.17 + .86*body);
  vec3 c = col*lum*(.40 + .85*f.x);
  // 稀疏的发射星云：一点点朱砂红，只在云最厚的几处
  float hii = smoothstep(.70, .86, N(q/vec2(420., 300.) + vec2(.37, .52)).r)*smoothstep(.16, .5, body)*f.x;
  c += vec3(.62, .085, .06)*hii*.16;
  // 尘埃：蓝光挡得多、红光挡得少，所以暗带的边缘透出赭色
  c *= exp(-f.y*vec3(1.05, 1.45, 2.0));
  o = vec4(c*uGlow*clearing(w), 1.);
}`;

  // 2a 远处的星：屏幕上均匀铺开，移动时比银河慢，于是有了远近
  const VS_FAR = HEAD + `
in vec2 aP; in vec4 aR; out vec3 vC;
uniform vec2 uView, uCam, uVC, uPar; uniform float uK0, uZoom, uDpr, uT, uF, uIntro;
void main(){
  vec2 m = uView + 60.; float z = .10 + .22*aR.z;
  vec2 p = fract(aP - uCam*uK0*z/m)*m - 30.;
  p = (p - uVC)*mix(1., uZoom, .10 + .12*aR.z) + uVC + uPar*(6. + 9.*aR.z);
  float b = pow(aR.x, 11.), tw = .72 + .28*sin(uT*(.5 + 2.2*aR.y) + aR.z*60.)*sin(uT*(.31 + aR.w) + aR.x*90.);
  float I = (.016 + .035*aR.y + 1.15*b)*tw*mix(1., .55, uF)*smoothstep(aR.w*1.4, aR.w*1.4 + 1.2, uIntro);
  vec3 c = aR.w < .3 ? vec3(1., .80, .60) : aR.w < .62 ? vec3(1., .95, .90) : vec3(.70, .83, 1.);
  vC = c*I;
  gl_PointSize = (2.6 + 2.2*b)*uDpr;
  gl_Position = vec4(p.x/uView.x*2. - 1., 1. - p.y/uView.y*2., 0., 1.);
}`;

  // 2b 星尘：每一粒跟着附近真实的星，顺河慢慢漂，漂出一段就淡出、从上游重来
  const VS_GRAIN = HEAD + '#define N(u) textureLod(uNoise, u, 1.)\n' + RIVER + HOLE + `
in vec2 aP; in vec4 aR; out vec3 vC;
uniform vec2 uView, uCam, uVC, uPar; uniform float uK, uZoom, uDpr, uIntro, uDim;
void main(){
  float L = 200., ph = fract(uT*uFlow/L*(.75 + .5*aR.x) + aR.y);
  vec2 q = aP + vec2((ph - .5)*L, 0.), w = fromRiver(q);
  vec2 p = (w - uCam)*uK + uVC + uPar*(aR.z*9. - 5.);
  gl_Position = vec4(p.x/uView.x*2. - 1., 1. - p.y/uView.y*2., 0., 1.);
  vC = vec3(0.); gl_PointSize = 1.;
  if (abs(gl_Position.x) > 1.05 || abs(gl_Position.y) > 1.05) return;
  vec3 d = density(w); float D = d.r*.16 + d.g*.62 + d.b;
  vec3 f = field(q, D);
  float m = aR.w*aR.w; m *= m; m *= m;                                   // 少数亮、多数暗
  float I = (.050 + .62*m)*(.34 + 1.1*f.x)*exp(-f.y*1.7);
  I *= .74 + .26*sin(uT*(.8 + 2.6*aR.x) + aR.y*70.);
  float spark = pow(max(0., sin(uT*(.22 + .4*aR.z) + aR.x*80.)), 220.);    // 波光：偶尔一粒忽然一闪
  I += spark*(.12 + .75*aR.w*aR.w)*exp(-f.y*1.2);
  I *= smoothstep(0., .2, ph)*smoothstep(1., .8, ph)*clearing(w)*uDim;
  float far = abs(q.x)/uRiver.z*2.;
  I *= smoothstep(far*1.7, far*1.7 + 1.1, uIntro - aR.y*.5);
  float t = clamp(d.g*.8 + d.b*.5 + f.z*.5 + (aR.z - .5)*.9, 0., 1.);
  vC = mix(vec3(.62, .77, 1.), vec3(1., .80, .56), t)*I;
  gl_PointSize = (2.5 + 1.2*m + 1.6*spark)*uDpr*clamp(pow(uZoom, .22), .9, 1.5);
}`;
  const FS_POINT = HEAD + 'in vec3 vC; out vec4 o; void main(){ vec2 p = gl_PointCoord*2. - 1.; float r = dot(p, p); if (r > 1.) discard; o = vec4(vC*exp(-r*4.2)*(1. - r), 0.); }';

  // 2c 真实的星：白热的星核 + 有颜色的光晕 + 亮星的十字星芒
  const VS_STAR = HEAD + `
in vec4 iA; in vec4 iB; in vec3 iC;                                         // x y 核半径 晕半径 | r g b 亮度 | 晕强 星芒长 星芒强
out vec2 vP; flat out vec4 vA, vB; flat out vec3 vS;
uniform vec2 uView; uniform float uDpr;
void main(){
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1)*2. - 1.;
  float R = max(max(iA.z*4., iA.w), iC.y*iC.z > .001 ? iC.y : 0.) + 1.;
  vP = c*R; vA = iA; vB = iB; vS = iC;
  vec2 p = iA.xy + vP;
  gl_Position = vec4(p.x/uView.x*2. - 1., 1. - p.y/uView.y*2., 0., 1.);
}`;
  const FS_STAR = HEAD + `
in vec2 vP; flat in vec4 vA, vB; flat in vec3 vS; out vec4 o; uniform float uDpr;
void main(){
  float r = length(vP), s = max(vA.z, .52/uDpr);
  float core = exp(-r*r/(2.*s*s));
  float x = r/max(vA.w, .01), halo = x < 1. ? (1. - x)*(1. - x)/(1. + 26.*x*x) : 0.;
  vec3 c = mix(vB.rgb, vec3(1.), .55*core)*core + vB.rgb*halo*vS.x;
  if (vS.z > .001){
    vec2 a = abs(vP); float w = max(.42, .5/uDpr), L = vS.y;
    float h = exp(-a.y*a.y/(2.*w*w))*exp(-a.x*4.2/L)*max(0., 1. - a.x/L), v = exp(-a.x*a.x/(2.*w*w))*exp(-a.y*4.2/L)*max(0., 1. - a.y/L);
    c += mix(vB.rgb, vec3(1.), .3)*(h + v)*vS.z;
  }
  o = vec4(c*vB.a, 0.);
}`;

  // 字后面的一小片暗影，让笔画从密集的星里浮出来
  const VS_SHADE = HEAD + 'in vec4 iA; out vec2 vP; flat out float vK; uniform vec2 uView; void main(){ vP = vec2(gl_VertexID & 1, gl_VertexID >> 1)*2. - 1.; vK = iA.w; vec2 p = iA.xy + vP*iA.z; gl_Position = vec4(p.x/uView.x*2. - 1., 1. - p.y/uView.y*2., 0., 1.); }';
  const FS_SHADE = HEAD + 'in vec2 vP; flat in float vK; out vec4 o; void main(){ float r = length(vP); o = vec4(0., 0., 0., vK*smoothstep(1., .15, r)); }';

  // 3 笔画：每段一个圆头线段，取最大值叠加，接头处不会多出亮点
  const VS_SEG = HEAD + `
in vec4 iA; in vec4 iB; in vec3 iC;                                         // x0 y0 x1 y1 | 半宽 光晕 亮度0 亮度1 | r g b
out vec2 vP; flat out vec4 vA, vB; flat out vec3 vC;
uniform vec2 uView; uniform float uDpr;
void main(){
  vec2 a = iA.xy, b = iA.zw, d = b - a; float l = length(d); d = l > 1e-4 ? d/l : vec2(1., 0.);
  float R = iB.x + iB.y*2.6 + 1.5/uDpr; vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1)*2. - 1.;
  vP = mix(a, b, c.x*.5 + .5) + d*c.x*R + vec2(-d.y, d.x)*c.y*R;
  vA = iA; vB = iB; vC = iC;
  gl_Position = vec4(vP.x/uView.x*2. - 1., 1. - vP.y/uView.y*2., 0., 1.);
}`;
  const FS_SEG = HEAD + `
in vec2 vP; flat in vec4 vA, vB; flat in vec3 vC; out vec4 o; uniform float uDpr;
void main(){
  vec2 pa = vP - vA.xy, ba = vA.zw - vA.xy; float h = clamp(dot(pa, ba)/max(dot(ba, ba), 1e-6), 0., 1.);
  float d = length(pa - ba*h), px = .5/uDpr, I = mix(vB.z, vB.w, h);
  float line = smoothstep(vB.x + px, max(vB.x - px, 0.), d)*min(1., vB.x/px);
  float glow = vB.y > 0. ? .085*exp(-max(0., d - vB.x)/vB.y*1.6) : 0.;
  o = vec4(vC*I*max(line, glow), 0.);
}`;

  // 4 光晕：把几层越来越糊的星光叠起来，只在四分之一大小的画面上算
  const FS_GLOW = HEAD + `
in vec2 vUV; out vec4 o; uniform sampler2D uBloom;
vec3 soft(float l){ vec2 e = exp2(l)*.5/vec2(textureSize(uBloom, 0)); return (textureLod(uBloom, vUV + e, l).rgb + textureLod(uBloom, vUV - e, l).rgb + textureLod(uBloom, vUV + vec2(e.x, -e.y), l).rgb + textureLod(uBloom, vUV + vec2(-e.x, e.y), l).rgb)*.25; }
void main(){ o = vec4(soft(1.)*.30 + soft(2.)*.34 + soft(3.)*.42 + soft(4.)*.5 + soft(5.)*.5, 1.); }`;

  // 成片
  const FS_FINAL = HEAD + `
in vec2 vUV; out vec4 o;
uniform sampler2D uScene, uNeb, uGlowT; uniform vec2 uView; uniform float uExpo, uBloomK, uNebK, uT;
void main(){
  vec4 s = texture(uScene, vUV);
  vec3 c = s.rgb + texture(uNeb, vUV).rgb*uNebK*s.a;
  if (uBloomK > 0.) c += texture(uGlowT, vUV).rgb*uBloomK;
  vec2 v = (vUV - .5)*vec2(1.05, 1.); float vig = 1. - .62*smoothstep(.18, .86, dot(v, v)*2.);
  c = max(mix(vec3(dot(c, vec3(.25, .6, .15))), c, 1.24), 0.);
  c = c*uExpo*vig + vec3(.0009, .0013, .0031)*(.45 + .55*vig);
  c = 1. - exp(-c*1.35);
  c = pow(c, vec3(1./2.2));
  float n = fract(52.9829189*fract(dot(gl_FragCoord.xy + floor(mod(uT*12., 64.))*5.588238, vec2(.06711056, .00583715))));
  o = vec4(c + (n - .5)/255.*1.6, 1.);
}`;

  // 疏密图：把星点模糊成近、中、远三层，存成浮点，不会有台阶
  function density(seeds) {
    const cell = 9, pad = 420, xs = seeds.map(s => s.x), ys = seeds.map(s => s.y);
    const mx = Math.min(...xs) - pad, my = Math.min(...ys) - pad, mw = Math.ceil((Math.max(...xs) + pad - mx) / cell), mh = Math.ceil((Math.max(...ys) + pad - my) / cell);
    const raw = new Float32Array(mw * mh);
    for (const s of seeds) raw[Math.floor((s.y - my) / cell) * mw + Math.floor((s.x - mx) / cell)] += s.w;
    const blur = r => {
      const a = raw.slice(), b = new Float32Array(mw * mh);
      for (let pass = 0; pass < 3; pass++) {
        for (let y = 0; y < mh; y++) { let s = 0; for (let x = -r; x < mw; x++) { if (x + r < mw) s += a[y * mw + x + r]; if (x - r - 1 >= 0) s -= a[y * mw + x - r - 1]; if (x >= 0) b[y * mw + x] = s / (2 * r + 1); } }
        for (let x = 0; x < mw; x++) { let s = 0; for (let y = -r; y < mh; y++) { if (y + r < mh) s += b[(y + r) * mw + x]; if (y - r - 1 >= 0) s -= b[(y - r - 1) * mw + x]; if (y >= 0) a[y * mw + x] = s / (2 * r + 1); } }
      }
      return a;
    };
    const l = [blur(2), blur(6), blur(15)], den = new Float32Array(mw * mh * 4);
    for (let i = 0; i < mw * mh; i++) for (let j = 0; j < 3; j++) den[i * 4 + j] = Math.max(0, l[j][i]);
    return { den, cell, mx, my, mw, mh };
  }

  function Galaxy(canvas, { seeds, river }) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) return null;
    const [len, tilt, bend] = river, ct = Math.cos(tilt), st = Math.sin(tilt);
    const quality = { dpr: 2, neb: 0.5, grains: 1, bloom: true };
    let W = 0, H = 0, dpr = 1, res = null, nebAt = -1e9, nebKey = '';

    const { den, cell, mx, my, mw, mh } = density(seeds);

    // 可重复的随机数：每次打开都是同一片星空
    let seed = 20261222;
    const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.2832 * rnd());
    const grainData = new Float32Array(LOOK.grains * 6), farData = new Float32Array(LOOK.far * 6);
    for (let i = 0; i < LOOK.grains; i++) {
      const s = seeds[Math.floor(rnd() * seeds.length)], k = rnd() < 0.5 ? 20 : 58;
      const x = s.x * ct + s.y * st, y = s.y * ct - s.x * st - bend * len * Math.sin(x / len * 5.340708);
      grainData.set([x + gauss() * k * 1.3, y + gauss() * k, rnd(), rnd(), rnd(), rnd()], i * 6);
    }
    for (let i = 0; i < farData.length; i++) farData[i] = rnd();

    function build() {
      const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
      const prog = (vs, fs) => {
        const p = gl.createProgram(), a = sh(gl.VERTEX_SHADER, vs), b = sh(gl.FRAGMENT_SHADER, fs);
        gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error((gl.getShaderInfoLog(a) || '') + (gl.getShaderInfoLog(b) || '') + (gl.getProgramInfoLog(p) || ''));
        const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
        return { p, u };
      };
      const tex = (w, h, inner, fmt, type, data, wrap, filter) => {
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, fmt, type, data);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter || gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
        return t;
      };
      const inner = hdr ? gl.RGBA16F : gl.RGBA8, type = hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
      const target = (w, h, wrap, filter) => {
        const t = tex(w, h, inner, gl.RGBA, type, null, wrap || gl.CLAMP_TO_EDGE, filter), f = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        return { t, f, w, h, free() { gl.deleteTexture(t); gl.deleteFramebuffer(f); } };
      };
      const vao = (pr, layout, instanced) => {                  // layout: [[属性名, 分量数], …]，全部是浮点、交错排列
        const v = gl.createVertexArray(), b = gl.createBuffer(), stride = layout.reduce((s, l) => s + l[1], 0) * 4;
        gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, b);
        let off = 0;
        for (const [name, n] of layout) { const a = gl.getAttribLocation(pr.p, name); if (a >= 0) { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, n, gl.FLOAT, false, stride, off); if (instanced) gl.vertexAttribDivisor(a, 1); } off += n * 4; }
        gl.bindVertexArray(null);
        return { v, b };
      };
      const r = { hdr, target, P: {} };
      r.P.noise = prog(VS_FULL, FS_NOISE); r.P.neb = prog(VS_FULL, FS_NEB); r.P.glow = prog(VS_FULL, FS_GLOW); r.P.final = prog(VS_FULL, FS_FINAL);
      r.P.far = prog(VS_FAR, FS_POINT); r.P.grain = prog(VS_GRAIN, FS_POINT); r.P.star = prog(VS_STAR, FS_STAR);
      r.P.shade = prog(VS_SHADE, FS_SHADE); r.P.seg = prog(VS_SEG, FS_SEG);
      r.empty = gl.createVertexArray();
      r.far = vao(r.P.far, [['aP', 2], ['aR', 4]]); gl.bindBuffer(gl.ARRAY_BUFFER, r.far.b); gl.bufferData(gl.ARRAY_BUFFER, farData, gl.STATIC_DRAW);
      r.grain = vao(r.P.grain, [['aP', 2], ['aR', 4]]); gl.bindBuffer(gl.ARRAY_BUFFER, r.grain.b); gl.bufferData(gl.ARRAY_BUFFER, grainData, gl.STATIC_DRAW);
      r.star = vao(r.P.star, [['iA', 4], ['iB', 4], ['iC', 3]], true);
      r.seg = vao(r.P.seg, [['iA', 4], ['iB', 4], ['iC', 3]], true);
      r.shade = vao(r.P.shade, [['iA', 4]], true);
      r.den = tex(mw, mh, gl.RGBA16F, gl.RGBA, gl.FLOAT, den, gl.CLAMP_TO_EDGE);
      const size = 1024, n = target(size, size, gl.REPEAT, gl.LINEAR_MIPMAP_LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, n.f); gl.viewport(0, 0, size, size); gl.disable(gl.BLEND);
      gl.useProgram(r.P.noise.p); gl.bindVertexArray(r.empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_2D, n.t); gl.generateMipmap(gl.TEXTURE_2D);
      r.noise = n.t;
      return r;
    }

    function sizeTargets() {
      if (!res) return;
      for (const k of ['scene', 'neb', 'bloom', 'glow']) if (res[k]) res[k].free();
      const q = quality.neb * (dpr > 1.4 ? 1 : 1.5);              // 普通屏按 0.75 倍算云，高分屏按 0.5 倍（都接近逐点）
      res.scene = res.target(W, H);
      res.neb = res.target(Math.max(8, Math.round(W * q)), Math.max(8, Math.round(H * q)));
      res.bloom = quality.bloom ? res.target(Math.max(2, W >> 1), Math.max(2, H >> 1), 0, gl.LINEAR_MIPMAP_LINEAR) : null;
      res.glow = quality.bloom ? res.target(Math.max(2, W >> 2), Math.max(2, H >> 2)) : null;
      nebKey = '';
    }

    function resize(cw, ch) {
      dpr = Math.min(root.devicePixelRatio || 1, quality.dpr);
      const w = Math.max(8, Math.round(cw * dpr)), h = Math.max(8, Math.round(ch * dpr));
      if (w === W && h === H) return;
      W = canvas.width = w; H = canvas.height = h; sizeTargets();
    }

    const common = (pr, s) => {
      const u = pr.u;
      gl.useProgram(pr.p);
      if (u.uView) gl.uniform2f(u.uView, s.w, s.h);
      if (u.uDpr) gl.uniform1f(u.uDpr, dpr);
      if (u.uCam) gl.uniform2f(u.uCam, s.cam.x, s.cam.y);
      if (u.uVC) gl.uniform2f(u.uVC, s.vc.x, s.vc.y);
      if (u.uPar) gl.uniform2f(u.uPar, s.par[0], s.par[1]);
      if (u.uK) gl.uniform1f(u.uK, s.cam.k);
      if (u.uK0) gl.uniform1f(u.uK0, s.k0);
      if (u.uZoom) gl.uniform1f(u.uZoom, s.cam.k / s.k0);
      if (u.uT) gl.uniform1f(u.uT, s.t);
      if (u.uF) gl.uniform1f(u.uF, s.F);
      if (u.uIntro) gl.uniform1f(u.uIntro, s.intro);
      if (u.uDim) gl.uniform1f(u.uDim, s.dust);
      if (u.uFlow) gl.uniform1f(u.uFlow, LOOK.flow);
      if (u.uDust) gl.uniform1f(u.uDust, LOOK.dust);
      if (u.uRiver) gl.uniform4f(u.uRiver, ct, st, len, bend);
      if (u.uMap) gl.uniform4f(u.uMap, mx, my, 1 / (mw * cell), 1 / (mh * cell));
      if (u.uHole) gl.uniform4f(u.uHole, s.hole.x, s.hole.y, s.hole.r, s.hole.r > 0 ? 1 : 0);
      if (u.uDen) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, res.den); gl.uniform1i(u.uDen, 0); }
      if (u.uNoise) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, res.noise); gl.uniform1i(u.uNoise, 1); }
      return u;
    };
    const full = () => { gl.bindVertexArray(res.empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    const quads = (o, data, n, stride) => {
      if (!n) return;
      gl.bindVertexArray(o.v); gl.bindBuffer(gl.ARRAY_BUFFER, o.b);
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * stride), gl.DYNAMIC_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    };

    /* s: { w, h, cam:{x,y,k}, vc:{x,y}, k0, par:[x,y], t, F, hole:{x,y,r}, intro, neb, dust,
            stars, nStars（每颗 11 个数）, segs, nSegs（每段 11 个数）, shades, nShades（每片 4 个数） } */
    function frame(s) {
      if (!res || gl.isContextLost()) return;
      if (!res.scene) sizeTargets();
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      // 云变得很慢：镜头不动时每秒算十次就够
      const key = [s.cam.x, s.cam.y, s.cam.k, s.vc.x, s.vc.y, s.par[0] / 10, s.par[1] / 10, s.F, s.hole.x, s.hole.y, s.hole.r].map(v => v.toFixed(3)).join();
      if (key !== nebKey || Math.abs(s.t - nebAt) > 0.1) {
        nebKey = key; nebAt = s.t;
        gl.bindFramebuffer(gl.FRAMEBUFFER, res.neb.f); gl.viewport(0, 0, res.neb.w, res.neb.h);
        const u = common(res.P.neb, s); gl.uniform1f(u.uGlow, LOOK.glow); full();
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, res.scene.f); gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      common(res.P.far, s); gl.bindVertexArray(res.far.v); gl.drawArrays(gl.POINTS, 0, LOOK.far);
      common(res.P.grain, s); gl.bindVertexArray(res.grain.v); gl.drawArrays(gl.POINTS, 0, Math.floor(LOOK.grains * quality.grains));
      common(res.P.star, s); quads(res.star, s.stars, s.nStars, 11);
      if (res.bloom) {                                          // 光晕只取星光，不取笔画：字要干净，不要像霓虹灯
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, res.scene.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, res.bloom.f);
        gl.disable(gl.BLEND); gl.blitFramebuffer(0, 0, W, H, 0, 0, res.bloom.w, res.bloom.h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, res.bloom.t); gl.generateMipmap(gl.TEXTURE_2D);
        gl.bindFramebuffer(gl.FRAMEBUFFER, res.glow.f); gl.viewport(0, 0, res.glow.w, res.glow.h);
        const u = common(res.P.glow, s); gl.uniform1i(u.uBloom, 2); full();
        gl.bindFramebuffer(gl.FRAMEBUFFER, res.scene.f); gl.viewport(0, 0, W, H); gl.enable(gl.BLEND);
      }
      if (s.nShades) { gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA); common(res.P.shade, s); quads(res.shade, s.shades, s.nShades, 4); }
      if (s.nSegs) { gl.blendEquation(gl.MAX); common(res.P.seg, s); quads(res.seg, s.segs, s.nSegs, 11); gl.blendEquation(gl.FUNC_ADD); }
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
      const u = common(res.P.final, s);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, res.scene.t); gl.uniform1i(u.uScene, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, res.neb.t); gl.uniform1i(u.uNeb, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, res.glow ? res.glow.t : res.neb.t); gl.uniform1i(u.uGlowT, 2);
      gl.uniform1f(u.uExpo, LOOK.exposure); gl.uniform1f(u.uBloomK, res.bloom ? LOOK.bloom : 0); gl.uniform1f(u.uNebK, s.neb);
      full();
      gl.bindVertexArray(null);
    }

    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); res = null; });
    canvas.addEventListener('webglcontextrestored', () => { res = build(); sizeTargets(); });
    res = build();
    return {
      resize, frame, look: LOOK, quality,
      // 显卡吃力时降一档：先降分辨率，再减星尘，最后去掉光晕。返回还能不能再降
      lower() {
        if (dpr > 1.5) quality.dpr = 1.5; else if (quality.grains > 0.6) { quality.grains = 0.55; quality.neb = 0.34; } else if (dpr > 1) quality.dpr = 1; else if (quality.bloom) quality.bloom = false; else return false;
        W = 0; return true;
      },
    };
  }

  // 没有 WebGL2 的浏览器：只画一层淡淡的光、星点和笔画，没有云和星尘
  function Flat(canvas, { seeds }) {
    const g = canvas.getContext('2d'), mist = document.createElement('canvas'), { den, cell, mx, my, mw, mh } = density(seeds);
    {
      mist.width = mw; mist.height = mh;
      const m = mist.getContext('2d'), im = m.createImageData(mw, mh);
      for (let i = 0; i < mw * mh; i++) { const v = 1 - Math.exp(-(den[i * 4] * 0.16 + den[i * 4 + 1] * 0.62 + den[i * 4 + 2]) * 0.8), w = v * v; im.data.set([40 + 128 * w, 58 + 74 * w, 112 - 2 * w, 150 * v], i * 4); }   // 疏处偏蓝，密处偏暖
      m.putImageData(im, 0, 0);
    }
    let dpr = 1;
    const css = (c, o) => `rgb(${[0, 1, 2].map(i => Math.round(255 * Math.pow(Math.min(1, c[o + i]), 1 / 2.2))).join()})`;
    return {
      look: LOOK, quality: {}, lower: () => false,
      resize(cw, ch) { dpr = Math.min(root.devicePixelRatio || 1, 2); canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); },
      frame(s) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
        g.fillStyle = '#05070c'; g.fillRect(0, 0, s.w, s.h);
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, s.neb);
        g.drawImage(mist, (mx - s.cam.x) * s.cam.k + s.vc.x, (my - s.cam.y) * s.cam.k + s.vc.y, mw * cell * s.cam.k, mh * cell * s.cam.k);
        for (let i = 0; i < s.nStars; i++) {
          const o = i * 11, a = s.stars, I = a[o + 7];
          g.fillStyle = css(a, o + 4); g.globalAlpha = Math.min(1, Math.pow(I, 0.6) * 0.8);
          g.beginPath(); g.arc(a[o], a[o + 1], a[o + 2] * 1.1 + Math.min(1.4, I * 0.2), 0, 6.283); g.fill();
        }
        g.globalCompositeOperation = 'source-over'; g.lineCap = 'round';
        for (let i = 0; i < s.nSegs; i++) {
          const o = i * 11, a = s.segs;
          g.strokeStyle = css(a, o + 8); g.globalAlpha = Math.min(1, Math.pow((a[o + 6] + a[o + 7]) / 2, 0.6)); g.lineWidth = a[o + 4] * 2;
          g.beginPath(); g.moveTo(a[o], a[o + 1]); g.lineTo(a[o + 2], a[o + 3]); g.stroke();
        }
      },
    };
  }

  root.Galaxy = (canvas, data) => {
    try { const g = Galaxy(canvas, data); if (g) return g; } catch (e) { console.warn('显卡画法用不了，改用简单画法：', e.message); }
    const again = canvas.cloneNode(false);                    // 一块画布只能用一种画法，换一块新的
    if (canvas.parentNode) { canvas.replaceWith(again); }
    return Object.assign(Flat(again, data), { canvas: again });
  };
})(window);
