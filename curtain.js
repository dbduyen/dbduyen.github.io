// A curtain of mint glass drops and small clear beads, like the one in the doorway of an old Japanese coffee house. It hangs from
// the top of the window and is parted in the middle: each half is swept to its side in a curve, tied there with a soft
// pink band, and falls down from the tie. Take a tie and pull hard: the strings slip out one after the other, come down slowly and cover that half of the
// window (everything behind can still be clicked). Press the band that is left at the edge to tie it again. Move the
// mouse and the strings sway. Sunlight falls across it.
// Inside every string there is a thin metal wire, so a string never ripples like a thread: it is always one long, smooth
// line. It knows three movements only: it comes down, it is tied up again, and it makes room for the mouse. From the top to where it is held (the tie, or the mouse) it runs almost straight, below that it hangs down. What
// moves is only where it is held, how far it leans and how its lower end trails behind, all heavy and damped.
// Where the mouse is, the strings are held aside, so that one can see and press what lies behind them.
// When everything is at rest nothing is drawn any more, and nothing is heard.
// Strings that move clack softly: the sound follows their own speed, so it does not matter what moved them.
// On a narrow window (a phone, or a tablet held upright) there is only one curtain: it hangs across the whole width, from left to
// right, and is tied on the right.
(() => {
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NODE = 28, GRAVITY = 3200, SLACK = 0.015, PINCH = 0.76, STEP = 1 / 120, TURNS = 8;
  const narrow = window.matchMedia('(max-width: 899px), (max-width: 1050px) and (orientation: portrait)');      // the same as in gallery.css
  const canvas = document.createElement('canvas');
  canvas.id = 'curtain';
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) return;
  document.body.appendChild(canvas);
  // the two halves: which way they are swept, and how it stands with their tie. hand: how far it is pulled, pull: how far it has followed; gather and loosen: 0 to 1 while it is tied again or let go
  const halves = [-1, 1].map(way => {
    const hook = document.createElement('button');
    hook.className = 'curtain-tie';
    hook.type = 'button';
    if (!still) document.body.appendChild(hook);
    return { way, hook, on: true, tie: [0, 0], tied: true, hand: [0, 0], pull: [0, 0], speed: [0, 0], held: false, gather: 1, loosen: 1, grab: null };
  });

  const SUN = `
    uniform vec2 uWindow;
    float sunAt(vec2 p) {                                                // two slanted beams with soft edges, 0 to 1
      vec2 q = p / uWindow.y; float wide = uWindow.x / uWindow.y;
      float a = (q.x - 0.27 * wide) * 0.88 + (q.y - 0.20) * 0.47, b = (q.x - 0.90 * wide) * 0.88 + (q.y - 0.24) * 0.47;
      return max(1.0 - smoothstep(0.02, 0.21, abs(a)), 1.0 - smoothstep(0.02, 0.17, abs(b)));
    }`;
  const VERTEX = `#version 300 es
    precision highp float; precision highp sampler2D;
    layout(location = 0) in vec2 aCorner; layout(location = 1) in vec4 aBead; layout(location = 2) in vec2 aMore;   // string, place along it, half width, kind; half height, turn
    uniform sampler2D uNodes; uniform float uNode, uLast;
    out vec2 vUv; out vec2 vAt; flat out float vKind; flat out float vSun;
    ${SUN}
    void main() {
      int s = int(aBead.x), last = int(uLast), j = int(aBead.y / uNode);
      vec2 a = texelFetch(uNodes, ivec2(j, s), 0).xy, b = texelFetch(uNodes, ivec2(j + 1, s), 0).xy;
      vec2 along = normalize(b - a + vec2(0.0, 1e-4)), across = vec2(along.y, -along.x);
      vec2 middle = mix(a, b, aBead.y / uNode - float(j));
      float kind = aBead.w, sun = sunAt(middle);
      vec2 p = middle + across * aCorner.x * aBead.z + along * aCorner.y * aMore.x;
      vec2 q = p / uWindow;
      gl_Position = vec4(q.x * 2.0 - 1.0, 1.0 - q.y * 2.0, 0.0, 1.0);
      float turn = mod(floor(aMore.y + texelFetch(uNodes, ivec2(last, s), 0).x), ${TURNS}.0);
      vec2 c = aCorner * 0.5 + 0.5;
      vUv = kind < 0.5 ? vec2((turn + c.x) / ${TURNS}.0, c.y * 0.5) : kind < 1.5 ? vec2((turn + c.x) / ${TURNS}.0, 0.625 + 0.25 * c.y) : aCorner;
      vAt = p; vKind = kind; vSun = sun;
    }`;
  const PIXEL = `#version 300 es
    precision highp float;
    uniform sampler2D uBeads; in vec2 vUv; in vec2 vAt; flat in float vKind; flat in float vSun; out vec4 colour;
    void main() {
      if (vKind > 1.5) { colour = vec4(0.74, 0.77, 0.70, 1.0) * 0.4 * smoothstep(1.0, 0.15, abs(vUv.x)); return; }      // the wire, with soft edges
      vec4 c = texture(uBeads, vUv);
      vec3 body = c.rgb / max(c.a, 0.004);                                                       // paler, so that many beads on top of each other stay mint
      c.rgb = mix(body, vec3(0.80, 0.945, 0.89), 0.60) * c.a;
      float shine = smoothstep(0.62, 0.95, min(c.r, min(c.g, c.b)));                             // the white glints of the glass
      vec3 lit = mix(c.rgb, vec3(0.88, 0.97, 0.935) * c.a, 0.26) + shine * vec3(0.5);            // the sun comes through: the same mint, only clearer and brighter
      colour = vec4(min(mix(c.rgb, lit, vSun), 1.0), c.a);
    }`;
  // the ribbon: place in the window, across (-1 to 1), along: -1 to 1 around the bundle, or 2 to 3 and 4 to 5 down the two ends that hang at the edge
  const CLOTH_VERTEX = `#version 300 es
    precision highp float;
    layout(location = 3) in vec4 aPlace; uniform vec2 uWindow, uShift; out vec2 vCloth;
    void main() {
      vec2 q = (aPlace.xy + uShift) / uWindow;
      gl_Position = vec4(q.x * 2.0 - 1.0, 1.0 - q.y * 2.0, 0.0, 1.0);
      vCloth = aPlace.zw;
    }`;
  const CLOTH_PIXEL = `#version 300 es
    precision highp float;
    uniform vec2 uShift; in vec2 vCloth; out vec4 colour;
    float ridge(float x, float wide) { return exp(-x * x / (wide * wide)); }
    float folds(float s, float l) {                                      // how high the soft cloth stands: a few long, shallow folds
      if (l > 1.5) { float t = fract(l * 0.5) * 2.0; return 0.55 * ridge(s + 0.30 - 0.25 * t, 0.34) + 0.45 * ridge(s - 0.55 + 0.15 * t, 0.26); }
      float deep = 0.55 + 0.45 * l * l;                                  // deeper where it goes around the sides
      return deep * (0.42 * ridge(s + 0.48 + 0.16 * sin(l * 2.3 + 0.7), 0.24) + 0.46 * ridge(s - 0.08 - 0.20 * sin(l * 1.9 - 0.6), 0.22) + 0.36 * ridge(s - 0.66 + 0.12 * sin(l * 2.8 + 1.4), 0.20));
    }
    void main() {
      if (uShift.y > 0.0) { float a = 0.10 * (1.0 - smoothstep(0.4, 1.0, abs(vCloth.x))); colour = vec4(vec3(0.16, 0.30, 0.27) * a, a); return; }       // its shadow on the beads
      float e = 0.03, slope = (folds(vCloth.x + e, vCloth.y) - folds(vCloth.x - e, vCloth.y)) / (2.0 * e);      // light from above
      float round = vCloth.y > 1.5 ? 0.0 : 0.42 * pow(abs(vCloth.y), 8.0);
      float dark = clamp(0.27 + 0.15 * slope + round, 0.0, 1.0);
      vec3 c = mix(vec3(0.998, 0.915, 0.932), vec3(0.915, 0.745, 0.795), dark);
      vec2 near = (1.0 - abs(vec2(vCloth.x, vCloth.y > 1.5 ? 0.0 : vCloth.y))) / max(fwidth(vCloth), vec2(1e-4));      // how many pixels to the edge: soft edges
      colour = vec4(c, 1.0) * clamp(near.x, 0.0, 1.0) * clamp(near.y, 0.0, 1.0);
    }`;
  const make = (type, code) => { const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); return s; };
  const link = (vertex, pixel) => {
    const p = gl.createProgram();
    gl.attachShader(p, make(gl.VERTEX_SHADER, vertex));
    gl.attachShader(p, make(gl.FRAGMENT_SHADER, pixel));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(p)); return null; }
    return p;
  };
  const program = link(VERTEX, PIXEL), clothProgram = link(CLOTH_VERTEX, CLOTH_PIXEL);
  if (!program || !clothProgram) { canvas.remove(); halves.forEach(h => h.hook.remove()); return; }
  const K = {};
  for (const n of ['uWindow', 'uShift']) K[n] = gl.getUniformLocation(clothProgram, n);
  gl.useProgram(program);
  const U = {};
  for (const n of ['uWindow', 'uNode', 'uLast', 'uNodes', 'uBeads']) U[n] = gl.getUniformLocation(program, n);
  const beadArray = gl.createVertexArray(), clothArray = gl.createVertexArray();
  gl.bindVertexArray(beadArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const beadBuffer = gl.createBuffer(), nodeTexture = gl.createTexture();
  gl.bindBuffer(gl.ARRAY_BUFFER, beadBuffer);
  for (const [at, n, from] of [[1, 4, 0], [2, 2, 16]]) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, n, gl.FLOAT, false, 24, from); gl.vertexAttribDivisor(at, 1); }
  const clothBuffer = gl.createBuffer();
  gl.bindVertexArray(clothArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, clothBuffer);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(beadArray);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const shake = n => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };   // the same curtain on every visit
  const smooth = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  let W = 0, H = 0, strings = [], bundle = 0, size = 1, many = 0, cols = 0, nodes = new Float32Array(0), awake = true;
  const part = { x: 0, y: 0, to: [0, 0], on: false, rush: 0, much: 0, near: false, low: 0 };      // the mouse holds the strings aside; much: 0 to 1, slowly; rush: 1 while it flies past, which hardly moves them; near and low: the same for what hangs under a ribbon, which also gives way when the mouse is on the ribbon

  // a small note beside the right ribbon only, like the assistants of old: it types two words, and is gone once somebody has
  // let a curtain down and tied it again. It can be pressed too
  const note = { box: document.createElement('div'), h: halves[1], typing: 0, done: false };
  note.box.className = 'curtain-note';
  note.box.setAttribute('aria-hidden', 'true');                          // the ribbon itself is the button for the keyboard
  note.box.innerHTML = '<span></span><i></i><s></s>';
  if (!still) document.body.appendChild(note.box);
  const say = (text, wait = 0) => {                                      // no text: it goes away
    clearTimeout(note.typing);
    note.box.classList.remove('on');
    if (!text || note.done) return;
    let n = 0;
    const type = () => {
      const [a, , b] = note.box.children;
      a.textContent = text.slice(0, n); b.textContent = text.slice(n);
      if (!n) { beside(); note.box.classList.add('on'); }
      if (n++ < text.length) note.typing = setTimeout(type, n === 1 ? 500 : 70);
    };
    note.typing = setTimeout(type, wait);
  };
  const beside = () => {
    const { tie, tied } = note.h, far = tied ? bundle * PINCH / 2 + 14 * size + W - tie[0] : 34 * size;
    Object.assign(note.box.style, { right: far + 'px', top: Math.round(tie[1] + (tied ? 7 : 26) * size) + 'px' });
  };
  const place = h => {                                                   // the part of the window where the ribbon can be taken
    const wide = h.tied ? Math.round(bundle + (W < 700 ? 22 : 56 * size)) : 44 * Math.max(1, size);
    Object.assign(h.hook.style, { display: h.on ? '' : 'none', height: (W < 700 ? 110 : 190) + 'px', left: (h.way > 0 ? W - wide : 0) + 'px', top: Math.round(h.tie[1] - 40) + 'px', width: wide + 'px' });
  };
  const build = () => {
    W = document.documentElement.clientWidth; H = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1), small = W < 700, big = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--big')) || 1,      // big: larger windows, as in gallery.css
      room = Math.max(0, (W / big - 1140) / 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    Object.assign(canvas.style, { width: W + 'px', height: H + 'px' });    // it keeps its shape when a phone hides its address bar
    gl.viewport(0, 0, canvas.width, canvas.height);
    const one = narrow.matches;
    halves[0].on = !one;
    size = small ? 0.8 : big;
    bundle = small ? 26 : big * Math.max(36, Math.min(58, room * 0.4));
    const n = 2 * Math.max(7, Math.round(W / (small ? 36 : 56 * big)));
    for (const h of halves) h.tie = [(h.way > 0 ? W : 0) - h.way * (bundle / 2 + (small ? 6 : 26 * big)), H * 0.43];
    const beads = [], glow = [], open = halves.filter(h => !h.tied);
    part.much = 0;
    for (const h of halves) { h.tied = true; h.gather = h.loosen = 1; h.hand = [0, 0]; h.pull = [0, 0]; h.speed = [0, 0]; }      // measured tied; an open half is opened again below
    strings = [];
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) / n * W, e = one ? n - 1 - i : Math.min(i, n - 1 - i), h = halves[!one && i < n / 2 ? 0 : 1], { way, tie } = h, u = one ? x / W : Math.abs(2 * x / W - 1);   // u: 0 where the curtain is furthest from its tie, 1 at the edge
      const at = [tie[0] + way * (u - 0.5) * bundle * PINCH, tie[1]];                // drawn together by the ribbon, and only there
      // the wire: a little longer than the way to the tie, the more so the more it leans
      const reach = Math.hypot(at[0] - x, at[1]), tight = reach * (1 + SLACK * ((at[0] - x) / reach) ** 2), hold = Math.max(3, Math.round(tight / NODE)), unit = tight / hold;
      const count = Math.ceil((hold * NODE + (H * 0.95 - at[1]) * (0.62 + 0.34 * smooth(u * 1.2))) / NODE) + 1;
      const s = {
        x, u, at, hold, unit, count, half: h, top: hold * unit, long: (count - 1) * unit, p: new Float64Array(count * 2), turn: shake(i) * TURNS, spin: 0, fast: 0,
        h: at.slice(), v: [0, 0], from: at.slice(),                      // where it is held, the speed of that point, and where it was when it was tied or let go
        flare: 0, tail: 0, tailSpeed: 0,                                           // how the part below leans
        off: 0, offSpeed: 0, spot: hold * unit * 0.5,                    // how far it is pushed aside, and at which place along the wire
        grip: 1, bend: 28                                                // grip: 1 while the tie holds it; bend: over how many pixels it turns downwards there
      };
      s.flare = s.tail = Math.atan((at[0] - tie[0]) * (1 / PINCH - 1) / Math.max(120, s.long - s.top));      // under the ribbon the strings open up again a little
      strings.push(s);
      // small beads all the way, and in every row three drops, each larger than the one above; the rows go up and down
      // from string to string, so together they make waves. Both halves are the same, and where the ribbon goes around
      // them there are only small beads
      const end = (s.count - 1) * NODE - 2, gap = 9.4 * size, ball = 4.2 * size, caught = hold * NODE, clear = small ? 60 : 110 * big;
      const drop = (a, r) => { beads.push(i, a, r * 1.1, 0, r * 2.2, shake(a + e * 3.3) * TURNS); };
      const small1 = a => beads.push(i, a, ball * 1.1, 1, ball * 1.1, shake(a * 1.7 + e) * TURNS);
      const wave = (0.5 - 0.5 * Math.cos(e / 6 * Math.PI)) * 112 * size;
      let a = 6, row = 34 + wave, under = false;
      while (a < end - 40 * size) {
        if (!under && a > caught) { under = true; row = caught + clear * 0.7 + wave; }
        if (a < row) { small1(a); a += gap; continue; }
        if (under ? e % 2 || a + 122 * size > end - 40 * size : a + 122 * size > caught - clear) { row = 1e9; continue; }      // no room left for a whole row
        for (const r of [5.6, 7.2, 9]) { drop(a + r * size * 2 - 5, r * size); a += r * size * 4 - 3; small1(a); a += gap; }
        row += 290 * size;
      }
      const last = Math.min(end - 14 * size, a + 10 * size);
      drop(last, 8.6 * size);
      for (let from = 0; from < last; from += NODE) {                     // the wire ends inside the last drop
        const to = Math.min(from + NODE, last);
        glow.push(i, (from + to) / 2, 1.0, 2, (to - from) / 2, 0);
      }
    }
    const k = strings.length;
    cols = Math.max(...strings.map(s => s.count)) + 1;
    nodes = new Float32Array(cols * k * 2);
    const all = new Float32Array([...glow, ...beads]);
    many = all.length / 6;
    gl.bindBuffer(gl.ARRAY_BUFFER, beadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, all, gl.STATIC_DRAW);
    gl.useProgram(clothProgram); gl.uniform2f(K.uWindow, W, H);
    gl.useProgram(program); gl.uniform2f(U.uWindow, W, H); gl.uniform1f(U.uNode, NODE); gl.uniform1f(U.uLast, cols - 1);
    gl.uniform1i(U.uNodes, 0); gl.uniform1i(U.uBeads, 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, nodeTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, cols, k, 0, gl.RG, gl.FLOAT, null);
    for (const [a, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, a, v);
    for (const s of strings) {                                           // how they hang at rest: tied, and open
      shape(s); s.home = s.p.slice();
      s.line = s.p.map((_, j) => j % 2 ? (j >> 1) * s.unit : s.x);
      if (open.includes(s.half)) { s.h = [s.x, s.top]; s.grip = 0; s.bend = 400; s.p.set(s.line); }
    }
    for (const h of open) h.tied = false;
    halves.forEach(place);
    beside();
    awake = true;
  };

  // the line of a wire, from the few numbers that describe it. It is built up from its direction, so it keeps its length
  const shape = s => {
    const { p, count: n, unit, half, h, long, grip, off, bend } = s, X = h[0] - s.x, far = Math.hypot(X, h[1]) || 1, lean = Math.atan2(X, h[1]);
    const top = Math.min(Math.max(s.top, far * 1.004), far * 1.07);      // pulled hard, it slides through the tie a little
    const bow = Math.sqrt(6 * Math.max(0, 1 - far / top)) * lean / (Math.abs(lean) + 0.12), trail = -s.tailSpeed * 0.10;
    let x = s.x, y = 0, ex = h[0], ey = h[1];
    p[0] = x; p[1] = y;
    for (let j = 0; j < n - 1; j++) {
      const a = (j + 0.5) * unit, t = Math.min(1, a / top), body = lean + bow * (2 * t - 1), k = smooth((a - top) / bend + 0.5);
      const way = body + (s.tail + trail * Math.max(0, (a - top) / (long - top || 1)) - body) * k, sx = Math.sin(way), sy = Math.cos(way), f = top / unit - j;
      if (f >= 0 && f < 1) { ex = x + sx * unit * f; ey = y + sy * unit * f; }
      x += sx * unit; y += sy * unit;
      p[j * 2 + 2] = x; p[j * 2 + 3] = y;
    }
    ex = (h[0] - ex) * grip; ey = (h[1] - ey) * grip;                    // the tie holds it exactly there
    const cx = Math.cos(lean), cy = -Math.sin(lean), spot = s.spot;
    for (let j = 1; j < n; j++) {
      const a = j * unit, f = Math.min(1, a / top), k = j * 2;
      p[k] += ex * f; p[k + 1] += ey * f;
      if (!off && !s.offSpeed) continue;
      // pushed aside: straight from the top to that place, and from there straight on to the tie, or hanging down
      const up = a / spot, down = Math.max(1e-3, 1 + (Math.max(0, top - a) / Math.max(1, top - spot) - 1) * grip), to = Math.pow(up ** -4 + down ** -4, -0.25);
      const d = off * to - s.offSpeed * 0.09 * (1 - grip) * (a / long) ** 2;
      p[k] += cx * d; p[k + 1] += cy * d - off * off / (2 * spot) * to * (1 - grip);
    }
  };
  // how far the mouse holds a string aside, and at which place along it: a string keeps the side of the mouse on which it
  // hangs at rest, those close by go furthest, those further away less, so they never pile up
  const aside = s => {
    const { count: n, half } = s, small = W < 700, open = small ? 40 : 62, reach = small ? 120 : 180;
    if (half.gather < 1 || half.loosen < 1) return null;
    const near = half.tied ? s.home : s.line;
    let best = 1e9, m = 0;
    for (let j = 1; j < n; j++) { const d = Math.hypot(near[j * 2] - part.x, near[j * 2 + 1] - part.y); if (d < best) { best = d; m = j; } }
    if (best > reach) return null;
    const a = Math.max(0, m - 1) * 2, b = Math.min(n - 1, m + 1) * 2, x = near[b] - near[a], y = near[b + 1] - near[a + 1], l = Math.hypot(x, y) || 1;
    const across = ((near[m * 2] - part.x) * y - (near[m * 2 + 1] - part.y) * x) / l, spot = Math.max(50, m * s.unit);
    if (half.tied && m > s.hold) return W > 1240 || !part.on ? { under: 0.5 * smooth(1 - Math.abs(across) / (bundle * 1.3)) } : { under: smooth(1 - Math.abs(across) / reach) };      // the part under the tie stays together: where it hangs over the page it makes room, all to the edge; beside the page it only gives way a little when it is touched
    return { spot: half.tied ? Math.min(spot, s.top - 40) : spot, off: (across < 0 ? -1 : 1) * Math.min(open * smooth(1 - Math.abs(across) / reach), spot * 0.5) };
  };
  // one moment of time. A swing: pulled to its place with strength w * w, and slowed down (still: 1 = it never swings past)
  const step = dt => {
    let most = 0;
    part.rush *= 1 - dt * 3;
    part.much += ((part.on ? 1 - 0.85 * part.rush : 0) - part.much) * Math.min(1, dt * (part.on ? 4 : 3));
    if (part.much < 0.002 && !part.on) part.much = 0;
    part.low += ((part.near ? 1 - 0.85 * part.rush : 0) - part.low) * Math.min(1, dt * (part.near ? 4 : 3));
    if (part.low < 0.002 && !part.near) part.low = 0;
    for (const [c, i] of [['x', 0], ['y', 1]]) part[c] += (part.to[i] - part[c]) * Math.min(1, dt * 7);
    for (const h of halves) {
      if (h.gather < 1) h.gather = Math.min(1, h.gather + dt / 2.6);
      if (h.loosen < 1) h.loosen = Math.min(1, h.loosen + dt / 3);
      const w = h.held ? 9 : 4.5;
      for (const c of [0, 1]) {
        h.speed[c] += (w * w * (h.hand[c] - h.pull[c]) - 2 * w * h.speed[c]) * dt;
        h.pull[c] += h.speed[c] * dt;
        most = Math.max(most, Math.abs(h.speed[c] * dt));
      }
    }
    for (const s of strings) {
      const { half, h, v, top, long } = s;
      // where it is held: at the tie, or on its way there or back, always in an arc around the point from which it hangs
      const f = half.tied ? smooth(half.gather * 1.4 - (1 - s.u) * 0.4) : smooth(half.loosen * 1.3 - s.u * 0.3);
      const to = half.tied ? [s.at[0] + half.pull[0], s.at[1] + half.pull[1]] : [s.x, top];
      let x = to[0], y = to[1];
      if (f < 1) {
        const a = Math.atan2(s.from[0] - s.x, s.from[1]), b = Math.atan2(to[0] - s.x, to[1]), ra = Math.hypot(s.from[0] - s.x, s.from[1]), rb = Math.hypot(to[0] - s.x, to[1]);
        x = s.x + Math.sin(a + (b - a) * f) * (ra + (rb - ra) * f); y = Math.cos(a + (b - a) * f) * (ra + (rb - ra) * f);
      }
      const vx = (x - h[0]) / dt, vy = (y - h[1]) / dt, push = (vx - v[0]) / dt;
      h[0] = x; h[1] = y; v[0] = vx; v[1] = vy;
      s.grip += ((half.tied ? 1 : 0) - s.grip) * Math.min(1, dt * 4);
      s.bend += ((half.tied && half.gather > 0.5 ? 28 : 400) - s.bend) * Math.min(1, dt * 2.5);
      const hand = part.much > 0 || part.low > 0 ? aside(s) : null;
      // the lower part: a heavy pendulum that trails a little behind; let go, it stays in line with the rest
      const under = Math.max(120, long - top), w = Math.sqrt(1.5 * GRAVITY / under), rest = half.tied ? (hand && hand.under ? half.way * 0.13 * hand.under * part.low : 0) + s.flare : Math.atan2(h[0] - s.x, h[1]) * 0.8 * smooth(half.loosen * 2.5);
      s.tailSpeed += (w * w * (rest - s.tail) - 1.9 * w * s.tailSpeed - Math.max(-2500, Math.min(2500, push)) * 0.18 / under) * dt;
      s.tail += s.tailSpeed * dt;
      // pushed aside by the mouse; let go, it swings back as one line and stays
      const held = hand && hand.spot, wo = held ? 5.5 : half.tied ? 5 : Math.sqrt(1.5 * GRAVITY / long), calm = held ? 1 : 0.9;
      if (held) s.spot += (hand.spot - s.spot) * (Math.abs(s.off) < 2 ? 1 : Math.min(1, dt * 7));
      else if (!half.tied) s.spot += (long - s.spot) * Math.min(1, dt * 1.6);
      s.offSpeed += (wo * wo * ((held ? hand.off * part.much : 0) - s.off) - 2 * calm * wo * s.offSpeed) * dt;
      s.off += s.offSpeed * dt;
      if (!held && Math.abs(s.off) < 0.05 && Math.abs(s.offSpeed) < 0.2) s.off = s.offSpeed = 0;
      most = Math.max(most, Math.abs(vx * dt), Math.abs(vy * dt), Math.abs(s.offSpeed * dt), Math.abs(s.tailSpeed * dt * under));
      s.spin += ((s.offSpeed + vx) * dt * 0.012 - s.spin) * 0.05;       // a swinging string also turns its beads
      s.turn += s.spin;
      s.fast = Math.hypot(vx, vy, s.offSpeed) + Math.abs(s.tailSpeed) * under;      // pixels per second
    }
    return most;
  };

  // the sound: single clacks out of a recording of a bead curtain, sixteen of them one after the other in one small file. A string that
  // moves lets them be heard, the faster the more often and the louder, on the side where it hangs. A browser allows sound
  // only after the first click on the page
  const CLACK = { from: 3, full: 260, often: 5, most: 45, loud: 0.55, slot: 0.12, kinds: 16 };      // speed (pixels per second) of the softest and the loudest, clacks a second of one string and of all
  const sound = { ctx: null, beads: null, sides: [], sleep: 0, free: false };      // free: the browser lets it be heard
  const hear = () => {
    if (!sound.beads) return;
    clearTimeout(sound.sleep);
    if (sound.free && sound.ctx.state === 'suspended') sound.ctx.resume();
  };
  const loadSound = async () => {
    try {
      const file = await fetch('curtain_beads.flac');
      if (!file.ok) return;
      const ctx = sound.ctx = new (window.AudioContext || window.webkitAudioContext)(), soft = ctx.createBiquadFilter();
      ctx.onstatechange = () => { if (ctx.state === 'running') sound.free = true; };
      soft.type = 'lowpass'; soft.frequency.value = 12000; soft.Q.value = 0.3;
      soft.connect(ctx.destination);
      sound.sides = [-0.8, -0.4, 0, 0.4, 0.8].map(x => { const p = ctx.createStereoPanner(); p.pan.value = x; p.connect(soft); return p; });
      sound.beads = await ctx.decodeAudioData(await file.arrayBuffer());
      for (const what of ['pointerdown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(what, () => { if (awake || !sound.free) ctx.resume(); }, { passive: true, capture: true });
    } catch (_) { sound.beads = null; }                                    // no sound then: the curtain hangs there all the same
  };
  const clatter = dt => {
    const { ctx, beads, sides } = sound;
    if (!beads || ctx.state !== 'running' || document.hidden) return;
    let all = 0;
    for (const s of strings) { s.loud = smooth((s.fast - CLACK.from) / (CLACK.full - CLACK.from)) ** 0.5; all += s.loud * CLACK.often; }
    const less = Math.min(1, CLACK.most / (all || 1));
    for (const s of strings) {
      if (Math.random() > s.loud * CLACK.often * less * dt) continue;
      const src = ctx.createBufferSource(), g = ctx.createGain(), drop = Math.random() < 0.25;
      src.buffer = beads;
      src.playbackRate.value = drop ? 0.66 + 0.12 * Math.random() : 0.8 + 0.28 * Math.random();      // light and dry like plastic beads; the drops clack lower
      g.gain.value = CLACK.loud * (0.2 + 0.8 * s.loud) * (0.35 + 0.65 * Math.random());
      src.connect(g).connect(sides[Math.max(0, Math.min(4, Math.floor(s.h[0] / W * 5)))]);
      src.start(ctx.currentTime + Math.random() * 0.03, Math.floor(Math.random() * CLACK.kinds) * CLACK.slot, CLACK.slot);
    }
  };

  // the band as strips of triangles. Tied it goes once around the bundle, over all its strings, with a few soft folds; untied it is a soft
  // strip of cloth that hangs over its hook at the edge
  const strip = (mesh, rows) => {                                        // rows: x, y, half width, direction across, shade, how much longer one side is
    const row = rows.map(([x, y, wide, u, v, shade, more = 0]) => [-1, 0, 1].map(t => [x + u * wide * t, y + v * wide * t + more * t, t, shade]));
    for (let i = 0; i < row.length - 1; i++) for (let j = 0; j < 2; j++) mesh.push(...row[i][j], ...row[i + 1][j], ...row[i][j + 1], ...row[i][j + 1], ...row[i + 1][j], ...row[i + 1][j + 1]);
  };
  const band = (mesh, { way, tie, pull, tied, gather, loosen }) => {
    const f = tied ? smooth(gather * 1.8 - 0.8) : 1 - smooth(loosen * 2.5), edge = way > 0 ? W : 0, rows = [];
    if (f < 1) for (const k of [0, 1]) {
      const long = (k ? 88 : 116) * size * (1 - f), strand = [];
      for (let i = 0; i <= 20; i++) {
        const t = i / 20, x = edge - way * (k ? 17 - 3 * t : 8 + 2.5 * Math.sin(t * 3.4)) * size + (k ? 1.6 : -1.2) * Math.sin(t * 5 + k) * t * size;
        strand.push([x, tie[1] - 6 + long * t, (3.6 + 3.2 * smooth(t * 1.6)) * size, 1, 0, 2 + k * 2 + t * 0.98, i === 20 ? (k ? -4 : 4) * size : 0]);
      }
      strip(mesh, strand);
    }
    if (f <= 0) return;
    // it goes around every string: as wide as they are there, beads included
    const high = 10 * size, y = tie[1] + pull[1] * f + high - 4 * size, x = edge - way * 9 + (tie[0] + pull[0] - edge + way * 9) * f, room = bundle * 0.5 + 8;
    let left = x - bundle * 0.3, right = x + bundle * 0.3;
    for (const s of strings) if (s.half.way === way) for (const at of [y - high + 4 * size, y, y + high]) {
      const { p } = s;
      let j = Math.max(1, s.hold - 4);
      while (j < s.count - 1 && p[j * 2 + 1] < at) j++;
      const f = Math.max(0, Math.min(1, (at - p[j * 2 - 1]) / (p[j * 2 + 1] - p[j * 2 - 1] || 1))), px = p[j * 2 - 2] + (p[j * 2] - p[j * 2 - 2]) * f;
      left = Math.min(left, Math.max(x - room, px)); right = Math.max(right, Math.min(x + room, px));
    }
    const wide = ((right - left) / 2 + 4.8 * size) * f, middle = x + ((left + right) / 2 - x) * f;
    for (let i = 0; i <= 32; i++) {
      const t = Math.sin((i / 16 - 1) * Math.PI / 2), soft = 0.5 * Math.sin(t * 3.3 + 0.8) + 0.3 * Math.sin(t * 6.1 + 2), turn = 0.80 + 0.20 * Math.sqrt(Math.max(0, 1 - t ** 6));      // soft cloth has no ruler straight edges, and is drawn in where it turns to the back
      rows.push([middle + t * wide, y + ((1 - t * t) * 2.4 + soft * 0.5) * size, (high - 1.6 * t * t * size + soft * 0.4 * size) * turn * Math.min(1, f * 2), 0, 1, t]);
    }
    strip(mesh, rows);
  };

  const draw = () => {
    const k = strings.length;
    for (let i = 0; i < k; i++) {
      const s = strings[i], o = i * cols * 2;
      shape(s);
      for (let j = 0; j < s.count * 2; j++) nodes[o + j] = s.p[j];
      nodes[o + (cols - 1) * 2] = ((s.turn % TURNS) + TURNS) % TURNS;
    }
    const mesh = [];
    for (const h of halves) if (h.on) band(mesh, h);
    gl.bindBuffer(gl.ARRAY_BUFFER, clothBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.DYNAMIC_DRAW);
    gl.activeTexture(gl.TEXTURE0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, k, gl.RG, gl.FLOAT, nodes);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program); gl.bindVertexArray(beadArray);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, many);
    gl.useProgram(clothProgram); gl.bindVertexArray(clothArray);
    for (const [x, y] of [[2, 4], [0, 0]]) { gl.uniform2f(K.uShift, x, y); gl.drawArrays(gl.TRIANGLES, 0, mesh.length / 4); }      // first its shadow
  };

  let running = false, last = 0, owed = 0, rest = 0;
  const frame = now => {
    const dt = Math.min(0.04, (now - last) / 1000);
    last = now; owed += dt;
    let most = 0;
    while (owed >= STEP) { most = Math.max(most, step(STEP)); owed -= STEP; }
    rest = most < 0.02 && most >= 0 && halves.every(h => h.gather >= 1 && h.loosen >= 1 && !h.held) ? rest + dt : 0;
    clatter(dt);
    if (rest > 0.5) { awake = false; rest = 0; if (sound.beads) { clearTimeout(sound.sleep); sound.sleep = setTimeout(() => sound.ctx.suspend(), 1500); } }
    draw();
    running = awake;
    if (running) requestAnimationFrame(frame);
  };
  const wake = () => { awake = true; hear(); if (!running && !still) { running = true; last = performance.now(); requestAnimationFrame(frame); } };
  const name = h => { h.hook.title = h.tied ? 'pull to close the curtain' : 'tie the curtain'; h.hook.setAttribute('aria-label', h.hook.title); h.hook.classList.toggle('tied', h.tied); place(h); };
  const keep = h => { for (const s of strings) if (s.half === h) s.from = s.h.slice(); };      // where the tie takes them from
  const open = h => { if (h === note.h) say('tie me back', 3000); keep(h); h.tied = false; h.hand = [0, 0]; h.loosen = 0; h.gather = 1; name(h); wake(); };
  const close = h => { keep(h); h.tied = true; if (note.h.tied) { say(''); note.done = true; } h.hand = [0, 0]; h.gather = 0; h.loosen = 1; name(h); wake(); };

  for (const h of halves) {
    const { hook, way } = h;
    hook.addEventListener('pointerdown', e => { h.grab = { x: e.clientX, y: e.clientY, was: h.tied, done: false, far: 0 }; h.held = h.tied; try { hook.setPointerCapture(e.pointerId); } catch (_) { } wake(); });
    hook.addEventListener('pointermove', e => {
      const g = h.grab;
      if (!g || g.done || !g.was) return;
      const x = way * Math.min(10, way * (e.clientX - g.x)), y = e.clientY - g.y, far = Math.hypot(x, y), most = Math.min(230, W * 0.32);
      const held = 0.32 * far / (1 + far / most) / (far || 1);           // it holds on: the further it is pulled, the harder it gets
      h.hand = [x * held, y * held];
      g.far = Math.max(g.far, far);
      if (far > 8 && h === note.h) note.box.classList.remove('on');
      if (far > most) { g.done = true; h.held = false; open(h); }     // pulled far enough: the strings slip out
      wake();
    });
    const letGo = e => {
      const g = h.grab;
      if (!g) return;
      h.grab = null; h.held = false;
      if (g.done) return;
      if (!g.was) { if (e.type !== 'pointercancel') close(h); }
      if (g.was && h === note.h) say(g.far > 30 ? 'pull harder' : 'pull me down', g.far > 30 ? 700 : 0);
      if (g.was) wake();                                                 // let go too early: it slides back
    };
    hook.addEventListener('pointerup', letGo);
    hook.addEventListener('pointercancel', letGo);
    hook.addEventListener('click', e => { if (e.detail === 0) { if (h.tied) open(h); else close(h); } });   // with the keyboard
  }

  note.box.addEventListener('click', () => { if (note.h.tied) open(note.h); else close(note.h); });
  const quiet = () => note.box.classList.toggle('quiet', W < 1300 && window.scrollY > 160);      // where there is no empty margin it does not follow the reader over the page
  window.addEventListener('scroll', quiet, { passive: true });

  const picture = new Image();
  picture.onload = () => {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [a, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, a, v);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    build(); halves.forEach(name); draw();
    let size = [W, H];
    window.addEventListener('resize', () => {
      const w = document.documentElement.clientWidth;
      if (w === size[0] && Math.abs(window.innerHeight - size[1]) < 120 && w < 700) return;               // a phone that hides its address bar
      size = [w, window.innerHeight];
      build(); draw(); wake();
    });
    if (still) return;
    quiet(); say('untie me', 1600);
    let at = null, later = 0;
    const onTie = (x, y) => halves.some(h => { const b = h.hook.getBoundingClientRect(); return x > b.left && x < b.right && y > b.top && y < b.bottom; });
    const moved = (x, y) => {
      if (at) part.rush = Math.min(1, part.rush + Math.hypot(x - at[0], y - at[1]) / 500);
      at = [x, y];
      if (part.much < 0.05) { part.x = x; part.y = y; }
      part.to = [x, y]; part.near = !halves.some(h => h.held); part.on = part.near && !onTie(x, y);
      wake();
    };
    window.addEventListener('mousemove', e => moved(e.clientX, e.clientY), { passive: true });
    window.addEventListener('touchstart', e => { clearTimeout(later); at = [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
    window.addEventListener('touchmove', e => moved(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
    const away = () => { at = null; part.on = part.near = false; wake(); };
    window.addEventListener('touchend', () => { clearTimeout(later); later = setTimeout(away, 1500); }, { passive: true });      // a finger is gone: leave time to look
    document.addEventListener('mouseleave', away);
    wake();
    if (document.readyState === 'complete') loadSound(); else window.addEventListener('load', loadSound);      // last of all
  };
  let tries = 0;
  picture.onerror = () => { if (tries++ < 4) setTimeout(() => { picture.src = 'img/curtain_beads.webp?again=' + tries; }, 1500 * tries); };      // a weak connection: ask again
  picture.src = 'img/curtain_beads.webp';
})();
