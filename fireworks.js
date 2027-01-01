// 烟花：八根手指八种，形状和颜色照伦敦跨年烟花的照片做。从指尖升起，开在人的背后
const R = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// 颜色
const SILVER = [1, .93, .85], GOLD = [1, .7, .27], PALE = [1, .9, .66], RED = [1, .13, .3], GREEN = [.2, 1, .55], ICE = [.66, .83, 1], MINT = [.82, 1, .9];
// stars 星数，drag 阻力，fall 下坠，life 寿命，head 星头（颜色、大小、样子），dust 掉落的火星（颜色、每秒数量、寿命、散开），wig 扭动
const STYLES = [
  { stars: 36, drag: 2.3, fall: .35, life: 1.25, head: [RED, 11, 0], dust: [SILVER, 170, .5, .05], wig: .5, glow: [1, .3, .45] },          // 红头银尾
  { stars: 64, drag: 3.2, fall: .2, life: .95, head: [PALE, 8, 0], dust: [GOLD, 190, .26, .015], wig: 0, glow: [1, .75, .4] },            // 金色长芒
  { stars: 44, drag: 2, fall: .85, life: 1.9, head: [GOLD, 5, 0], dust: [GOLD, 170, 1, .05], wig: .9, glow: [1, .7, .35] },                // 金色垂柳
  { stars: 84, drag: 1.9, fall: .22, life: 1.9, head: [MINT, 21, 1], dust: [[.6, .95, .85], 14, .5, .03], wig: 0, glow: [.6, 1, .88] },   // 白色闪星
  { stars: 58, drag: 2.7, fall: .3, life: 1.15, inner: .7, head: [RED, 11, 0], dust: [[1, .35, .25], 120, .13, .01], wig: 0, glow: [1, .25, .35], ring: [ICE, 8, 46] }, // 红心蓝圈
  { stars: 72, drag: 2.2, fall: .3, life: 1.45, head: [RED, 11, 0], head2: GREEN, dust: [GOLD, 46, .65, .05], wig: .4, glow: [1, .6, .5] }, // 红绿彩星
  { stars: 46, drag: 2.1, fall: 1.05, life: 1.9, head: [ICE, 7, 0], dust: [[.74, .87, 1], 160, .95, .05], wig: .7, glow: [.6, .78, 1] },   // 银蓝雨
  { stars: 15, drag: 2.6, fall: .25, life: .62, head: [PALE, 9, 0], dust: [GOLD, 200, .4, .03], wig: .2, glow: [1, .7, .35], split: 15 },  // 花中开花
];

const VS = `#version 300 es
layout(location=0) in vec4 aPos; layout(location=1) in vec4 aTime; layout(location=2) in vec4 aCol;
// aPos: 位置、速度  aTime: 出生、寿命、大小、样子  aCol: 颜色、随机数
uniform vec2 uSize; uniform highp float uNow, uDpr, uLive, uUnit;
out vec3 vCol; out float vA; flat out float vKind;
float rnd(float n){ return fract(sin(n)*43758.5453); }
void main(){
  float age=uNow-aTime.x, f=uLive>.5?1.-aTime.y:age/aTime.y, s=aCol.a;
  if(f>=1.||f<0.){ gl_Position=vec4(2.,2.,2.,1.); gl_PointSize=0.; return; }
  vec2 p=aPos.xy; float fl=1.;
  if(uLive<.5&&aTime.w<1.5){
    float e=(1.-exp(-3.*age))/3.;
    p+=aPos.zw*e; p.y+=uUnit*.16*(age-e); p.x+=sin(age*6.+s*40.)*age*uUnit*.006;      // 火星飘散、下坠、轻微晃动
    fl=.3+1.1*pow(rnd(floor(uNow*26.+s*90.)+s*311.),1.6);                              // 一粒粒地闪
  }
  vKind=aTime.w; vCol=aCol.rgb;
  vA=aTime.w>1.5?pow(1.-f,2.)*aPos.z:uLive>.5?min(1.,(1.-f)*3.):pow(1.-f,1.2)*fl;
  gl_Position=vec4(p/uSize*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  gl_PointSize=aTime.z*uDpr;
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vCol; in float vA; flat in float vKind; out vec4 o;
uniform sampler2D uMask; uniform vec4 uCover; uniform vec2 uRes; uniform float uHasMask, uLight, uLive;
void main(){
  vec2 q=gl_PointCoord*2.-1.; float d=length(q), core, halo;
  if(d>1.) discard;
  if(vKind>1.5){ core=0.; halo=pow(1.-d,2.2); }                                         // 一团柔光
  else if(vKind>.5){                                                                    // 带光芒的闪星
    vec2 a=abs(q); float ray=exp(-a.x*16.)*exp(-a.y*4.5)+exp(-a.y*16.)*exp(-a.x*4.5);
    core=exp(-d*d*70.); halo=(ray*.55+exp(-d*d*12.)*.3)*(1.-d); }
  else { core=exp(-d*d*(uLive>.5?22.:9.)); halo=exp(-d*d*3.2)*(uLive>.5?.85:.45)*(1.-d); }
  vec2 sc=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uRes, v=uCover.xy+sc*uCover.zw; v.x=1.-v.x;
  float body=uHasMask*smoothstep(.25,.6,texture(uMask,v).r);                            // 人身上不画，烟花就在人背后
  float i=min(1.,core+halo)*vA*(1.-body); if(i<.004) discard;
  vec3 deep=pow(vCol,vec3(1.7))*.92;                                                    // 背景很亮时用更深的颜色，才看得见
  vec3 c=mix(mix(vCol,vec3(1.),core*(uLive>.5?.6:.72)),deep,uLight);
  o=vec4(c*i,i*mix(.45,1.,uLight));
}`;

export function createFireworks(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const prog = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  const U = Object.fromEntries(['uSize', 'uNow', 'uDpr', 'uLive', 'uUnit', 'uMask', 'uCover', 'uRes', 'uHasMask', 'uLight'].map((n) => [n, gl.getUniformLocation(prog, n)]));
  const layer = (count) => {
    const data = new Float32Array(count * 12), vao = gl.createVertexArray(), buf = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16); }
    return { data, vao, buf, count };
  };
  const DUST = 36000, dust = layer(DUST), heads = layer(1200);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const t0 = performance.now();
  let next = 0, from = 0, added = 0; // 火星存成一圈，满了覆盖最旧的
  let shells = [], stars = [], lastDust = -1, dirty = false, light = 0, lightTo = 0;
  let mask = null, mw = 0, mh = 0;

  function grain(x, y, vx, vy, birth, life, size, kind, c) {
    dust.data.set([x, y, vx, vy, birth, life, size, kind, c[0], c[1], c[2], Math.random()], next * 12);
    next = (next + 1) % DUST; added++;
    lastDust = Math.max(lastDust, birth + life);
  }
  // 沿着走过的一小段路，均匀撒下火星
  function shed(o, x0, y0, x1, y1, t, dt, [c, rate, life, spread], unit, big = 1) {
    o.owe = (o.owe || 0) + rate * 1.5 * dt * (calm ? .4 : 1);
    for (; o.owe >= 1; o.owe--) {
      const k = Math.random(), a = R(0, 6.283), v = R(0, spread) * unit;
      grain(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, Math.cos(a) * v, Math.sin(a) * v, t - dt * (1 - k), life * R(.45, 1.25), R(3, 6.4) * Math.max(.75, unit / 1100) * big, 0, c);
    }
  }

  // 屏幕上某处被人挡住多少
  function covered(x, y, r, view) {
    if (!mask || !view.cover) return 0;
    let n = 0;
    for (let k = 0; k < 17; k++) {
      const a = k * 2.4, d = r * Math.sqrt(k / 17);
      const u = 1 - (view.cover[0] + (x + Math.cos(a) * d) / view.W * view.cover[2]), v = view.cover[1] + (y + Math.sin(a) * d) / view.H * view.cover[3];
      if (u >= 0 && u < 1 && v >= 0 && v < 1 && mask[Math.floor(v * mh) * mw + Math.floor(u * mw)] > 110) n++;
    }
    return n / 17;
  }

  return {
    get busy() { return shells.length > 0 || stars.length > 0; },
    setMask(m, w, h) {
      if (mask && mask.length === m.length) for (let i = 0; i < m.length; i++) m[i] = m[i] * .65 + mask[i] * .35; // 边缘不抖
      mask = m; mw = w; mh = h;
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, m);
    },
    // 返回升空要多久，声音跟着它走
    launch(i, start, view, brightness) {
      const style = STYLES[i], unit = view.H, r = Math.min(view.H * .19, view.W * .24) * (style.ring || style.stars > 60 ? 1 : 1.08);
      // 在指尖上方找一处没被人挡住的地方开花
      let best = null;
      for (const dy of [.34, .44, .26, .54]) for (const dx of [0, .1, -.1, .2, -.2, .32, -.32, .46, -.46]) {
        const x = clamp(start.x + dx * unit, r * .75, view.W - r * .75), y = Math.max(r * .8, start.y - dy * unit);
        const cost = covered(x, y, r * .8, view) * 3 + Math.abs(x - start.x) / unit * 1.3 + Math.abs(dy - .34) + (start.y - y < .1 * unit ? .4 : 0);
        if (!best || cost < best.cost) best = { x, y, cost };
      }
      const climb = .6;
      lightTo = brightness;
      if (!shells.length && !stars.length) light = brightness;
      shells.push({ style, r, unit, x0: start.x, y0: start.y, x1: best.x + R(-.02, .02) * unit, y1: best.y, at: (performance.now() - t0) / 1000, climb, px: start.x, py: start.y, seed: R(0, 6) });
      return { climb, x: best.x };
    },
    draw(dt, view) {
      const now = (performance.now() - t0) / 1000;
      if (!shells.length && !stars.length && now > lastDust) {
        if (dirty) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); dirty = false; }
        return;
      }
      dirty = true;
      light += (lightTo - light) * Math.min(1, dt * 5);
      const live = [];
      const head = (x, y, size, kind, c, left) => live.push(x, y, 0, 0, 0, left, size, kind, c[0], c[1], c[2], 0);

      shells = shells.filter((s) => {
        const f = (now - s.at) / s.climb;
        if (f >= 1) { burst(s, now); return false; }
        const e = 1 - (1 - f) ** 1.8, sway = Math.sin(f * 11 + s.seed) * Math.sin(f * Math.PI) * s.unit * .006;
        const x = s.x0 + (s.x1 - s.x0) * (e * .55 + e * e * .45) + sway, y = s.y0 + (s.y1 - s.y0) * e;
        shed(s, s.px, s.py, x, y, now, dt, [s.style.ring || s.style.stars === 46 ? [.8, .9, 1] : PALE, 420 * (1 - f * .6), .5, .045], s.unit);
        head(x, y, 20 * view.H / 1000 * (1 - f * .4), 0, PALE, 1);
        s.px = x; s.py = y;
        return true;
      });

      const born = [];
      for (const p of stars) {
        p.t += dt;
        const f = p.t / p.life;
        if (f >= 1) {
          if (p.split) for (let n = 0; n < p.split; n++) { const d = ball(); born.push({ x: p.x, y: p.y, vx: d[0] * p.r * 1.3, vy: d[1] * p.r * 1.3, t: 0, life: R(.3, .7), drag: 4.2, fall: .2 * p.r, unit: p.unit, c: n % 3 ? GOLD : RED, size: 6, kind: 0, dust: [PALE, 60, .22, .02], wig: 0, tw: R(0, 9) }); }
          if (p.split) grain(p.x, p.y, .3, 0, now, .22, p.r * .55, 2, GOLD);
          continue;
        }
        const k = Math.exp(-p.drag * dt), x0 = p.x, y0 = p.y, turn = p.wig * Math.sin(p.t * 17 + p.tw) * dt * 5; // 尾迹微微扭动
        const vx = p.vx * Math.cos(turn) - p.vy * Math.sin(turn), vy = p.vx * Math.sin(turn) + p.vy * Math.cos(turn);
        p.vx = vx * k; p.vy = vy * k + p.fall * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.dust) shed(p, x0, y0, p.x, p.y, now, dt, [p.dust[0], p.dust[1] * (1 - f * .6), p.dust[2], p.dust[3]], p.unit);
        // 闪星各按各的节奏明灭
        const on = p.kind ? (Math.sin(p.t * p.beat + p.tw) > -.1 || f < .25 ? 1 : .12) : 1;
        head(p.x, p.y, p.size * (p.kind ? 1.15 : 1.9) * view.H / 1000 * (1 - f * .35) * (.75 + .25 * on), p.kind, p.c, clamp((1 - f) * 1.6, 0, 1) * on);
      }
      stars = stars.filter((p) => p.t < p.life).concat(born);

      const dpr = Math.min(devicePixelRatio || 1, 2), cw = Math.round(view.W * dpr), ch = Math.round(view.H * dpr);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      gl.viewport(0, 0, cw, ch); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.uniform2f(U.uSize, view.W, view.H); gl.uniform2f(U.uRes, cw, ch); gl.uniform1f(U.uNow, now); gl.uniform1f(U.uDpr, dpr); gl.uniform1f(U.uUnit, view.H);
      gl.uniform1i(U.uMask, 0); gl.uniform1f(U.uHasMask, mask && view.cover ? 1 : 0); gl.uniform4fv(U.uCover, view.cover || [0, 0, 1, 1]); gl.uniform1f(U.uLight, light);
      // 只把新撒的火星传给显卡，之后怎么飘由显卡算
      gl.bindVertexArray(dust.vao); gl.bindBuffer(gl.ARRAY_BUFFER, dust.buf);
      if (added >= DUST || from + added > DUST) gl.bufferSubData(gl.ARRAY_BUFFER, 0, dust.data);
      else if (added) gl.bufferSubData(gl.ARRAY_BUFFER, from * 48, dust.data, from * 12, added * 12);
      from = next; added = 0;
      gl.uniform1f(U.uLive, 0); gl.drawArrays(gl.POINTS, 0, DUST);
      const n = Math.min(live.length / 12, heads.count);
      heads.data.set(live.length > heads.data.length ? live.slice(0, heads.data.length) : live);
      gl.bindVertexArray(heads.vao); gl.bindBuffer(gl.ARRAY_BUFFER, heads.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, heads.data, 0, n * 12);
      gl.uniform1f(U.uLive, 1); gl.drawArrays(gl.POINTS, 0, n);
    },
  };

  // 球面上的随机方向，投到屏幕上
  function ball() { const z = R(-1, 1), a = R(0, 6.283), q = Math.sqrt(1 - z * z); return [Math.cos(a) * q, Math.sin(a) * q]; }
  function burst(s, now) {
    const st = s.style, n = Math.round(st.stars * (calm ? .5 : 1));
    const add = (dx, dy, k, c, size, kind, extra = {}) => stars.push({ x: s.x1, y: s.y1, vx: dx * s.r * st.drag * k, vy: dy * s.r * st.drag * k, t: 0, life: st.life * R(.95, 1.3), drag: st.drag, fall: st.fall * s.r, unit: s.unit, c, size, kind, dust: st.dust, wig: st.wig, tw: R(0, 6.28), beat: R(16, 34), r: s.r, split: st.split, ...extra });
    for (let i = 0; i < n; i++) { const d = ball(), k = (st.inner || 1) * R(.88, 1.06); add(d[0], d[1], k, st.head2 && i % 2 ? st.head2 : st.head[0], st.head[1], st.head[2]); }
    if (st.ring) for (let i = 0; i < st.ring[2]; i++) { const a = i / st.ring[2] * 6.283 + R(-.03, .03); add(Math.cos(a), Math.sin(a), R(.98, 1.1), st.ring[0], st.ring[1], 0, { dust: [ICE, 90, .12, .01], split: 0 }); }
    grain(s.x1, s.y1, .55, 0, now, .28, s.r * 1.5, 2, st.glow);   // 炸开一瞬的亮光
    grain(s.x1, s.y1, .13, 0, now, 1.1, s.r * 2.6, 2, st.glow);   // 余光
  }
}
