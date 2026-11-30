// 상단의 삐약이들: 탁구공을 쫓아 좌우로 달리는 3D 캐릭터. 외부 라이브러리 없이 WebGL로 그린다.
// 화면 밖이거나 앱이 가려지면 멈추고, "동작 줄이기"를 켠 기기에서는 한 장면만 보여 준다.
(() => {
  const host = document.getElementById('chicks');
  if (!host) return;
  const cv = document.createElement('canvas');
  host.appendChild(cv);
  const gl = cv.getContext('webgl', { alpha: true, antialias: true, powerPreference: 'low-power' });
  if (!gl) { host.remove(); return; }

  // ---- 행렬 (열 우선) ----
  const mul = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
  const M = (...ms) => ms.reduce(mul);
  const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const S = (x, y = x, z = x) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
  const RX = a => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
  const RY = a => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
  const RZ = a => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
  // 법선 행렬 = 3x3 여인수 행렬
  const normalOf = m => { const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
    return [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d]; };
  const rgb = (hex, a = 1) => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255, a];

  // ---- 도형 ----
  function sphereData(t0 = 0, t1 = Math.PI, rows = 16, cols = 22) {
    const v = [], ix = [];
    for (let i = 0; i <= rows; i++) {
      const t = t0 + (t1 - t0) * i / rows;
      for (let j = 0; j <= cols; j++) { const p = Math.PI * 2 * j / cols, x = Math.sin(t) * Math.cos(p), y = Math.cos(t), z = Math.sin(t) * Math.sin(p); v.push(x, y, z, x, y, z); }
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = i * (cols + 1) + j, b = a + cols + 1; ix.push(a, a + 1, b, a + 1, b + 1, b); }
    return [v, ix];
  }
  function coneData(cols = 18) {
    const v = [], ix = [], k = Math.SQRT1_2;
    for (let j = 0; j < cols; j++) {
      const p0 = Math.PI * 2 * j / cols, p1 = Math.PI * 2 * (j + 1) / cols, pm = (p0 + p1) / 2, n = v.length / 6;
      v.push(Math.cos(p0), Math.sin(p0), 0, Math.cos(p0) * k, Math.sin(p0) * k, k, Math.cos(p1), Math.sin(p1), 0, Math.cos(p1) * k, Math.sin(p1) * k, k, 0, 0, 1, Math.cos(pm) * k, Math.sin(pm) * k, k);
      ix.push(n, n + 1, n + 2);
    }
    return [v, ix];
  }

  const VS = `attribute vec3 p;attribute vec3 n;uniform mat4 M;uniform mat3 N;uniform vec4 V;uniform float O;varying vec3 vN;
  void main(){vec3 nn=normalize(N*n);vec3 v=(M*vec4(p,1.)).xyz+nn*O-vec3(V.x,V.y,0.);float c=cos(V.w),s=sin(V.w);
  v=vec3(v.x,c*v.y-s*v.z,s*v.y+c*v.z);vN=vec3(nn.x,c*nn.y-s*nn.z,s*nn.y+c*nn.z);float d=V.z-v.z,a=V.z-140.,b=V.z+140.;
  gl_Position=vec4(v.x*V.z/V.x,v.y*V.z/V.y,((b+a)*d-2.*a*b)/(b-a),d);}`;
  const FS = `precision mediump float;varying vec3 vN;uniform vec4 C;uniform float F;
  void main(){vec3 col=C.rgb;if(F<.5){vec3 n=normalize(vN);vec3 l=normalize(vec3(-.45,.72,.55));float d=dot(n,l)*.5+.5;
  col=C.rgb*(.64+.46*d*d);col+=pow(max(dot(n,normalize(l+vec3(0.,0.,1.))),0.),28.)*.2;col+=vec3(1.,.82,.45)*pow(1.-clamp(n.z,0.,1.),3.)*.13;}
  gl_FragColor=vec4(min(col,vec3(1.))*C.a,C.a);}`;

  let U, mesh;
  function init() {
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(prog, 0, 'p'); gl.bindAttribLocation(prog, 1, 'n'); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    U = Object.fromEntries(['M', 'N', 'V', 'O', 'C', 'F'].map(k => [k, gl.getUniformLocation(prog, k)]));
    const buf = ([v, ix]) => {
      const vb = gl.createBuffer(), ib = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
      return { vb, ib, n: ix.length };
    };
    mesh = { ball: buf(sphereData()), cone: buf(coneData()), band: buf(sphereData(Math.PI * .255, Math.PI * .355, 4, 36)) };
    gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
    gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
  }

  const LINE = rgb('#86590f');
  function draw(shape, model, color, { line = 0, flat = false } = {}) {
    const m = mesh[shape];
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.uniformMatrix4fv(U.M, false, model); gl.uniformMatrix3fv(U.N, false, normalOf(model));
    if (line) { gl.cullFace(gl.FRONT); gl.uniform1f(U.O, line); gl.uniform1f(U.F, 1); gl.uniform4fv(U.C, LINE); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); }
    gl.cullFace(gl.BACK); gl.uniform1f(U.O, 0); gl.uniform1f(U.F, flat ? 1 : 0); gl.uniform4fv(U.C, color); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
  }

  // ---- 삐약이 ----
  const ORANGE = rgb('#ff8f1f'), DARK = rgb('#2a1c10'), WHITE = rgb('#ffffff'), PINK = rgb('#ff8f8a');
  const CAST = [
    { size: 1, body: '#ffd338', belly: '#ffe784', band: '#e5362f', z: 9, paddle: true },
    { size: .88, body: '#ffe066', belly: '#fff2ad', band: '#2f8a5b', z: -5 },
    { size: .76, body: '#ffc526', belly: '#ffdd72', band: '#3366cc', z: -15, sweat: true }
  ].map(c => ({ ...c, body: rgb(c.body), belly: rgb(c.belly), band: rgb(c.band) }));

  const GROUND = 7;
  function chick(c, x, yaw, ph, move) {
    const bob = Math.abs(Math.sin(ph)) * 3.4 * move, sq = 1 + .065 * Math.cos(ph * 2) * move;
    const root = M(T(x, GROUND, c.z), S(c.size), RY(yaw));
    const body = M(root, T(0, 17.5 + bob, 0), RX(.13 * move), RZ(Math.sin(ph) * .07 * move), S(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq)));
    const part = (shape, color, ms, opt) => draw(shape, M(body, ...ms), color, opt);
    // 발
    for (const side of [-1, 1]) {
      const a = ph + (side > 0 ? Math.PI : 0), fz = Math.sin(a) * 6.5 * move, fy = 1.7 + Math.max(0, Math.cos(a)) * 4.6 * move;
      draw('ball', M(root, T(side * 5.4, fy + 3, fz * .55), S(1.2, 3.6, 1.2)), ORANGE);
      draw('ball', M(root, T(side * 5.6, fy, fz + 2), S(3.5, 1.7, 4.8)), ORANGE, { line: .9 });
    }
    part('ball', c.body, [S(14.2, 14.4, 13)], { line: 1.15 });
    part('ball', c.belly, [T(0, -5, 6.9), S(9, 7.4, 6.6)]);
    for (const [a, len] of [[.5, 4.6], [-.15, 5.4]]) part('ball', c.body, [T(0, 12.8, -.5), RZ(a), T(0, len * .75, 0), S(1.7, len, 1.7)], { line: .8 });
    // 머리띠와 뒤로 날리는 매듭
    part('band', c.band, [S(14.65, 14.85, 13.45)]);
    for (const side of [-1, 1]) part('ball', c.band, [T(side * 1.5, 7.5, -12.6), RY(side * -.38), RX(.12 * side + Math.sin(ph * 1.5 + side) * .35 * move), T(0, 0, -5), S(1.9, 1.1, 5.4)]);
    // 얼굴
    const blink = move && (ph * .11 % 6) > 5.84 ? .15 : 1;
    for (const side of [-1, 1]) {
      part('ball', DARK, [T(side * 5.3, 2.6, 11.7), S(2.15, 2.65 * blink, 1.5)]);
      if (blink === 1) part('ball', WHITE, [T(side * 5.3 - .55, 3.6, 13.1), S(.82)], { flat: true });
      part('ball', PINK, [T(side * 8.9, -1.5, 9.9), RY(side * .65), S(2.7, 1.55, .9)]);
    }
    const open = Math.max(0, Math.sin(ph)) * .42 * move;
    part('cone', ORANGE, [T(0, .1, 12.2), RX(-.06), S(3.5, 2.1, 5.6)], { line: .7 });
    part('cone', rgb('#e9740f'), [T(0, -1.9, 12), RX(.3 + open), S(2.4, 1.2, 3.8)]);
    // 날개와 탁구채
    for (const side of [-1, 1]) {
      const flap = .5 + Math.sin(ph * 2 + side) * .55 * move;
      const arm = [T(side * 12.4, 0, 0), RZ(side * flap), T(side * 1.4, -5.2, 0)];
      part('ball', c.body, [...arm, S(2.9, 7.2, 6.4)], { line: .95 });
      if (c.paddle && side === (yaw >= 0 ? -1 : 1)) {
        const hold = [...arm, T(side * 1.2, -4.5, 5.5), RX(-.45 + Math.sin(ph) * .35 * move)];
        part('ball', rgb('#a9702f'), [...hold, S(1.5, 1.5, 4.2)], { line: .7 });
        part('ball', rgb('#d92d2a'), [...hold, T(0, 0, 8.6), RY(side * 1.15), S(6.4, 7, 1.15)], { line: .8 });
      }
    }
    // 땀방울
    if (c.sweat && move) for (let i = 0; i < 2; i++) {
      const t = (ph / 7 + i * .5) % 1, k = 1 - t * .7;
      draw('ball', M(root, T((i ? 1 : -1) * (11 + t * 9), 29 + bob + Math.sin(t * Math.PI) * 5 - t * 6, -3 - t * 7), S(1.5 * k, 2.3 * k, 1.5 * k)), rgb('#63bdf5'));
    }
  }
  const shadow = (x, z, r, a) => draw('ball', M(T(x, GROUND - 1.2, z), S(r, .35, r * .62)), rgb('#1e3524', a), { flat: true });

  // ---- 움직임 ----
  const PATH = .975; // 1에 가까울수록 끝에서 빠르게 돈다
  const along = v => Math.asin(PATH * Math.sin(v)) / Math.asin(PATH);
  const heading = v => Math.tanh(Math.cos(v) / Math.sqrt(1 - PATH * PATH * Math.sin(v) ** 2) * 3);
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let W = 0, H = 0, u = -.9, ph = 0, last = 0, raf = 0, seen = true;
  const omegaFor = () => Math.PI * 58 / Math.max(110, W - 48);

  function frame() {
    if (!W || !H || gl.isContextLost()) return;
    gl.viewport(0, 0, cv.width, cv.height);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform4f(U.V, W / 2, H / 2, 330, .2);
    const cast = CAST.slice(0, W < 150 ? 2 : CAST.length), n = cast.length;
    const lo = 24, hi = Math.max(lo + 1, W - 24), at = v => lo + (along(v) + 1) / 2 * (hi - lo), omega = omegaFor();
    const moving = !still.matches;
    const pos = cast.map((c, i) => {
      if (!moving) return { x: W - 28 - i * Math.min(46, (W - 56) / 2), yaw: -.35 };
      const v = u - i * omega * .78; return { x: at(v), yaw: heading(v) * 1.02 };
    });
    // 탁구공: 맨 앞 삐약이보다 앞서 튄다
    const bv = u + omega * .85, bx = moving ? at(bv) : Math.max(10, pos[n - 1].x - 36), hop = moving ? Math.abs(Math.sin(ph * .36)) : 0;
    gl.depthMask(false);
    pos.forEach((p, i) => shadow(p.x, cast[i].z, 13 * cast[i].size, .13));
    shadow(bx, 16, 5.5 - hop * 2, .16 - hop * .08);
    gl.depthMask(true);
    pos.forEach((p, i) => chick(cast[i], p.x, p.yaw, moving ? ph + i * 1.35 : 0, moving ? 1 : 0));
    draw('ball', M(T(bx, GROUND + 4 + hop * 26, 16), S(4.6)), rgb('#ff9a1f'), { line: 1 });
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    const dt = (now - last) / 1000;
    if (dt < 1 / 40) return; // 배터리를 위해 30프레임 안팎으로 그린다
    last = now;
    const step = Math.min(dt, .1);
    u += step * omegaFor(); ph += step * 12.5;
    frame();
  }
  function play() {
    const on = seen && !document.hidden && !still.matches && W > 0 && !gl.isContextLost();
    if (on && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
    if (!on) frame();
  }
  function size() {
    W = host.clientWidth; H = host.clientHeight;
    const r = Math.min(window.devicePixelRatio || 1, 2.5);
    cv.width = Math.round(W * r); cv.height = Math.round(H * r);
    frame(); play();
  }
  try { init(); } catch (e) { console.warn('chicks', e); host.remove(); return; }
  new ResizeObserver(size).observe(host);
  new IntersectionObserver(es => { seen = es[es.length - 1].isIntersecting; play(); }).observe(host);
  document.addEventListener('visibilitychange', play);
  still.addEventListener?.('change', play);
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); play(); });
  cv.addEventListener('webglcontextrestored', () => { init(); play(); });
})();
