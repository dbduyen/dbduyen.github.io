// Falling lotus petals over the page, like the falling snow scripts of old home pages. Only a few, large
// ones: each is a broad, shallow spoon that rocks like a little boat. A breeze with gusts carries them along, turns and tips them, and
// they start again at the top when they leave the window.
// The petals are traced from a photo of a lotus: their shapes are in petal_shapes.js, their colours and veins in img/lotus_petals.jpg.
(() => {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const NX = 12, NY = 28, POINTS = (NX + 1) * (NY + 1);
  const canvas = document.createElement('canvas');
  canvas.id = 'petals';
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:5';
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl) return;
  document.body.appendChild(canvas);

  const VERTEX = `
    attribute vec3 aPos; attribute vec3 aNormal; attribute vec2 aUv;
    uniform mat3 uTurn; uniform vec3 uPlace; uniform vec2 uWindow;       // place: x, y and size in pixels
    varying vec3 vNormal; varying vec2 vUv;
    void main() {
      vec3 p = uTurn * aPos;
      p.xy *= 1.0 + p.z * 0.22;                                          // what is nearer looks a little larger
      vec2 q = (uPlace.xy + vec2(p.x, -p.y) * uPlace.z) / uWindow;
      gl_Position = vec4(q.x * 2.0 - 1.0, 1.0 - q.y * 2.0, -p.z * 0.5, 1.0);
      vNormal = uTurn * aNormal; vUv = aUv;
    }`;
  const PIXEL = `
    precision mediump float;
    uniform sampler2D uColour; uniform float uShadow;                    // above 0: only the shadow on the page
    varying vec3 vNormal; varying vec2 vUv;
    void main() {
      if (uShadow > 0.0) { gl_FragColor = vec4(vec3(0.42, 0.50, 0.52) * uShadow, uShadow); return; }
      vec3 n = normalize(vNormal);
      float inside = step(0.0, n.z);                                     // the hollow side looks at us
      if (n.z < 0.0) n = -n;
      vec3 sun = normalize(vec3(-0.45, 0.72, 0.55));
      float lit = dot(n, sun) * 0.5 + 0.5, through = max(0.0, -dot(n, sun));
      vec3 colour = texture2D(uColour, vUv).rgb;
      vec3 shade = mix(vec3(0.93, 0.83, 0.86), vec3(1.05, 1.04, 1.04), smoothstep(0.20, 0.88, lit));
      shade = mix(shade, vec3(1.03, 0.92, 0.94), through * 0.7);         // light that comes through the thin petal
      colour *= shade * mix(0.97, 1.0, inside);
      colour += 0.10 * pow(1.0 - n.z, 3.0);                              // a pale rim where it bends away
      gl_FragColor = vec4(min(colour, 1.0), 1.0);
    }`;
  const make = (type, code) => { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); return s; };
  const program = gl.createProgram();
  gl.attachShader(program, make(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, make(gl.FRAGMENT_SHADER, PIXEL));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(program)); canvas.remove(); return; }
  gl.useProgram(program);
  const at = n => gl.getUniformLocation(program, n), U = { turn: at('uTurn'), place: at('uPlace'), window: at('uWindow'), shadow: at('uShadow') };

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(PETALS.flat()), gl.STATIC_DRAW);
  [['aPos', 3, 0], ['aNormal', 3, 12], ['aUv', 2, 24]].forEach(([name, n, from]) => {
    const a = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, n, gl.FLOAT, false, 32, from);
  });
  const index = [];
  for (let k = 0; k < PETALS.length; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const a = k * POINTS + j * (NX + 1) + i, b = a + NX + 1;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  let W = 0, H = 0, petals = [];
  const big = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--big')) || 1;      // larger windows, as in gallery.css
  const rnd = (a, b) => a + Math.random() * (b - a);
  const petal = top => ({
    x: rnd(0, W), y: top ? rnd(-260, -90) : rnd(-60, H), size: rnd(92, 142) * (W < 700 ? 0.62 : big), fall: rnd(62, 92), vx: 0, vy: 60, light: rnd(0.7, 1.25), tip: 0,
    sway: rnd(14, 34), rate: rnd(0.70, 1.15), phase: rnd(0, 6.28), rock: rnd(0.16, 0.32),
    lean: Math.random() < 0.3 ? rnd(2.7, 3.6) : rnd(-0.75, 0.30),       // most show their hollow side, some their round back
    turn: rnd(0, 6.28), spin: rnd(-0.16, 0.16), side: rnd(-0.35, 0.35), k: Math.floor(Math.random() * PETALS.length),
  });
  const resize = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const n = Math.max(3, Math.min(7, Math.round(W * H / 215000)));        // large petals, so only a few
    while (petals.length < n) petals.push(petal(false));
    petals.length = n;
  };
  window.addEventListener('resize', resize);
  resize();

  // turned in its own plane, then rocked to the sides, then leaned back (columns first, as WebGL wants it)
  const turned = (z, y, x) => {
    const cz = Math.cos(z), sz = Math.sin(z), cy = Math.cos(y), sy = Math.sin(y), cx = Math.cos(x), sx = Math.sin(x);
    const col = (a, b, c) => { const p = cy * a + sy * c, r = -sy * a + cy * c; return [p, cx * b - sx * r, sx * b + cx * r]; };
    return [...col(cz, sz, 0), ...col(-sz, cz, 0), ...col(0, 0, 1)];
  };
  // the wind at a place, in pixels a second: a steady breeze to the right, slow swells, and a gust now and then that crosses the page
  const wind = (t, x, y) => {
    const swell = Math.sin(t * 0.31) * 0.6 + Math.sin(t * 0.73 + y * 0.002 + 1.7) * 0.4;
    const gust = Math.max(0, Math.sin(t * 0.47 - x * 0.0011) * 0.65 + Math.sin(t * 0.19 + 2.1) * 0.5 - 0.35);
    return 26 + 34 * swell + 230 * gust;
  };

  let last = performance.now();
  const frame = now => {
    const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000;
    last = now;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(U.window, W, H);
    for (const p of petals) {
      const swing = Math.sin(t * p.rate + p.phase), speed = Math.cos(t * p.rate + p.phase);
      const push = wind(t, p.x, p.y) * p.light - p.vx;                   // what the petal feels of the wind
      p.vx += push * 1.3 * dt;
      p.vy += (p.fall * (0.75 + 0.5 * speed * speed) - Math.min(38, Math.abs(push) * 0.30) - p.vy) * 2.2 * dt;      // a gust holds it up for a moment
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.turn += (p.spin - push * 0.0050 * p.light) * dt;
      p.tip += (Math.max(-0.5, Math.min(0.5, push * 0.0055)) - p.tip) * 2.5 * dt;                // and tips it over
      if (p.y > H + 90 || p.x > W + 160 || p.x < -260) {
        Object.assign(p, petal(true));
        p.x = rnd(-0.25, 0.9) * W;                                       // the breeze will carry it in
      }
      const x = p.x + p.sway * swing, from = p.k * NX * NY * 6 * 2, many = NX * NY * 6;
      gl.uniformMatrix3fv(U.turn, false, turned(p.turn, p.side + p.rock * speed + p.tip, p.lean + 0.3 * p.rock * swing - 0.4 * Math.abs(p.tip)));
      gl.disable(gl.DEPTH_TEST);
      for (const [far, wide, dark] of [[7, 1.0, 0.035], [9, 1.04, 0.03], [11, 1.08, 0.025]]) {
        gl.uniform1f(U.shadow, dark);
        gl.uniform3f(U.place, x + far * 0.4, p.y + far, p.size * wide);
        gl.drawElements(gl.TRIANGLES, many, gl.UNSIGNED_SHORT, from);
      }
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(U.shadow, 0);
      gl.uniform3f(U.place, x, p.y, p.size);
      gl.drawElements(gl.TRIANGLES, many, gl.UNSIGNED_SHORT, from);
    }
    requestAnimationFrame(frame);
  };
  const img = new Image();
  img.onload = () => {
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    requestAnimationFrame(frame);
  };
  let tries = 0;
  img.onerror = () => { if (tries++ < 4) setTimeout(() => { img.src = 'img/lotus_petals.jpg?again=' + tries; }, 1500 * tries); };
  img.src = 'img/lotus_petals.jpg';
})();
