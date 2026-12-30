// Dandelion garden. A field of dandelion clocks stands in front of the camera. Pinch a flower head between thumb
// and index finger to pick it: it follows the fingers. Blow on it (microphone, with pursed lips) and its seeds
// fly off on the breath and drift on the air; then they gather into a galloping horse drawn in characters,
// which runs off to the right while characters peeling off its tail turn back into seeds. Let go of a flower
// and it falls; the garden grows a new one in its place.
// The wind you hear is the flowers themselves: the more they sway, the more it rustles, never more than a breeze.
// Key 1 resets the garden, key 2 blows (to try it without a microphone).
// Units: picture height = 1, origin at the centre, y up.
import { Page } from '../lib/page.js';
import { topShader, matShader, pass, draw, mesh, texture, upload, imageTexture, loadImage, target, begin, end, camera,
  makeBlur, normal, shuffle } from '../lib/gl.js';
import * as SH from './shaders.js';

const ROWS = [[-0.20, 0.24, 0.45, 46], [-0.27, 0.36, 0.60, 34], [-0.36, 0.52, 0.78, 26], [-0.46, 0.70, 0.90, 20],
  [-0.57, 0.88, 1.0, 14]];      // base y, scale, brightness, count; back to front
const STEM = [0.26, 0.36];      // stem length (x scale); the tallest heads stay below about 2/5 of the picture
const HEAD_R = 0.065;           // head radius (x scale)
const HOLD_MOST = 3;             // flowers held at once: one for every person
const GRID_N = 112;             // seeds texture is GRID_N x GRID_N: the first half holds positions, the second the looks
const MAX_SEEDS = GRID_N * GRID_N / 2;
const SEEDS_PER_HEAD = 800;     // seeds a picked head lets go of in all
const RELEASE = 700;            // seeds per second at a full blow
const PINCH_ON = 0.55, PINCH_OFF = 0.85;   // thumb to index distance (x palm length): pinched below, open again above
const REACH = 3.0;              // a pinch takes a flower whose head or upper stem is within this many head radii
const LET_GO = 0.25;            // the fingers must stay open this long to let go (tracking flickers)
const BLOW_MIC = [3.0, 8.0];    // microphone level, as times the room's usual noise, where a blow starts and is full
const PUCKER = [0.25, 0.45];    // lips pursed this much (mouthPucker or mouthFunnel): a blow starts, a full blow
const BLOW_HOLD = 0.08;         // a blow has to last this long before seeds fly
const FACE_KEEP = 0.7;          // seconds the last face is kept when the hand and flower hide it
const BURST = 60;               // seeds that leave at once when a blow starts, so the flower answers at once
const BLOW_NEAR = 0.35;         // the picked flower has to be this close to the mouth (picture heights) to be blown
const PICK_GRACE = 0.3;         // seconds after picking before a blow counts
const HOLD_LOST = 2.0;          // seconds a picked flower stays in the hand when the hand is lost (e.g. in front of the face)
const SHAKE = [0.5, 1.6];       // speed of the hand holding a flower (picture heights per second, smoothed): seeds
                                // start to fall off, and fall off fastest
const SHAKE_RATE = 160;         // seeds per second at the hardest shake
const STRIP = 0.7;              // share of a garden head's seeds blown off per second at a full blow (all gone in about 2 s)
const GARDEN_SEEDS = 20;        // seeds that fly from one garden head
const REFILL = [4.0, 5.0];      // a bare garden head starts to fill again after this many seconds, and is full after that many more
const GUST = 0.05;              // how far the passing gusts bend the flowers
const TREMBLE = 0.015;          // how far each flower sways by itself
const BLOWN = 0.09;             // how far a full blow shakes the garden
const RUSTLE = { still: 0.015, most: 0.24, soft: 0.03, loud: 0.20, dull: 2200, bright: 4000, from: 0.25, long: 10 };   // sway of the flowers (radians per second) from
                                // almost still to blown at, how loud and how bright (Hz) the wind in them is then; the recordings loop from, for how long (seconds)
const RUN = 9.0;                // longest the horse gallops before it is gone
const HORSE_H = 0.62;           // height of the horse frame (picture heights)
const GALLOP_FPS = 16;          // 12 frames are one stride: 1.3 strides a second
const STRIDE = 0.55;            // ground covered per stride (x horse frame height): the view follows the horse,
                                // so it drifts on slowly while the dust streams back
const RECEDE = 0.10;            // how fast the horse shrinks into the distance (per second)
const DUST = 25.0;              // characters per second flying off the galloping horse
const REGROW = 6.0;             // seconds for a new flower to grow where one was picked
const GW = 88, GH = 44;         // characters across and down one horse frame (cells shaped like a character)
const FRAMES = 12, COLS = 4, FW = 320, FH = 200;   // horse_frames.webp layout
const N_DENSE = 30;             // glyphs.png: 30 characters from the lightest to the densest, then the line characters
const [LINE_F, LINE_B, LINE_V, LINE_H_BOTTOM, LINE_PAREN_L, LINE_PAREN_R, LINE_H_TOP, LINE_WAVE] = [0, 1, 2, 3, 4, 5, 6, 7].map(i => N_DENSE + i);
const DENSE_GLYPHS = [20, 23, 26, 29];   // a few dense characters for seeds that turn into dust
const VARY = 3;                 // characters vary this many places around the right weight, and change now and then
const LINE_SHARE = 0.4;         // share of outline characters drawn as lines (the rest are light characters)
const JITTER = 0.18;            // characters sit up to this share of a cell off the grid
const ASP = 16 / 9;

const uniform = (a, b) => a + Math.random() * (b - a);
const randint = (a, b) => a + Math.floor(Math.random() * (b - a + 1));   // a..b inclusive
const choice = a => a[Math.floor(Math.random() * a.length)];
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clampv = (x, a, b) => Math.min(b, Math.max(a, x));
const pic = p => [(p[0] - 0.5) * ASP, 0.5 - p[1]];

// the microphone: low-passed (400 Hz), its loudness each frame, risen quickly and fallen slowly
class Mic {
  constructor(ctx) { this.ctx = ctx; this.level = 0; this.ok = false; }
  async start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const src = this.ctx.createMediaStreamSource(stream);
      const low = this.ctx.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 400;
      this.an = this.ctx.createAnalyser();
      this.an.fftSize = 1024;
      this.buf = new Float32Array(this.an.fftSize);
      src.connect(low).connect(this.an);
      this.ok = true;
    } catch (e) { console.warn('No microphone: blowing works with pursed lips only.', e); }
  }
  read(dt) {
    if (!this.ok) return 0;
    this.an.getFloatTimeDomainData(this.buf);
    let s = 0;
    for (const x of this.buf) s += x * x;
    const rms = Math.sqrt(s / this.buf.length);
    const lag = rms > this.level ? 0.03 : 0.25;
    this.level += (rms - this.level) * (1 - Math.exp(-dt / lag));
    return this.level;
  }
}

// the wind in the grass, recorded in a lull and in a gust: once for the left half of the garden and once for the right. The more the
// flowers there sway, the more the lull turns into the gust. It swells quickly enough to follow them and dies down slowly. Nothing below 600 Hz: the microphone
// listens for a breath down there and must not take the wind for one.
class Breeze {
  constructor(sound) {
    this.sound = sound; this.on = false; this.u = [0, 0];
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.hush(); });
  }
  start() {
    const { ctx, buffers, out } = this.sound;
    const thin = [0, 1].map(() => { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 600; return f; });
    thin[0].connect(thin[1]).connect(out);
    this.sides = [-0.65, 0.65].map((pan, i) => {
      const soft = ctx.createBiquadFilter(), g = ctx.createGain(), p = ctx.createStereoPanner();
      soft.type = 'lowpass';
      soft.Q.value = 0.3;
      g.gain.value = 0;
      p.pan.value = pan;
      soft.connect(g).connect(p).connect(thin[0]);
      const layers = ['calm', 'breeze'].map(name => {
        const src = ctx.createBufferSource(), much = ctx.createGain();
        src.buffer = buffers[name];
        src.loop = true;
        src.loopStart = RUSTLE.from;
        src.loopEnd = RUSTLE.from + RUSTLE.long;
        src.playbackRate.value = [1, 0.94][i];
        much.gain.value = 0;
        src.connect(much).connect(soft);
        src.start(0, RUSTLE.from + RUSTLE.long * [0.1, 0.6][i]);
        return much;
      });
      return { soft, g, layers };
    });
    this.on = true;
  }
  hush() { if (this.on) for (const { g } of this.sides) g.gain.setTargetAtTime(0, this.sound.ctx.currentTime, 0.2); }
  follow(sway, dt) {                                     // sway: left and right, radians per second
    const { ctx } = this.sound;
    if (ctx.state !== 'running' || document.hidden) return;
    if (!this.on) this.start();
    sway.forEach((v, i) => {
      const goal = clampv((v - RUSTLE.still) / (RUSTLE.most - RUSTLE.still), 0, 1) ** 0.6;
      this.u[i] += (goal - this.u[i]) * (1 - Math.exp(-dt / (goal > this.u[i] ? 0.45 : 1.3)));
      const u = this.u[i], { soft, g, layers } = this.sides[i];
      layers.forEach((l, k) => l.gain.setTargetAtTime(k ? Math.sin(u * Math.PI / 2) : Math.cos(u * Math.PI / 2), ctx.currentTime, 0.08));
      g.gain.setTargetAtTime(RUSTLE.soft + (RUSTLE.loud - RUSTLE.soft) * u, ctx.currentTime, 0.08);
      soft.frequency.setTargetAtTime(RUSTLE.dull * (RUSTLE.bright / RUSTLE.dull) ** u, ctx.currentTime, 0.08);
    });
  }
}

// the horse frames cut into character cells: for every frame the filled cells as (u, v) in 0..1 (v up), the weight of
// each (light along the outline, inside as dense as the coat is bright) and, along the outline, the line character that
// follows the edge. Read from horse_frames.webp (red = horse, green = light and shade).
function areaResize(src, w, h, W2, H2) {
  // like cv2.resize INTER_AREA: each new pixel is the average of the old pixels it covers (partly covered ones weighted)
  const out = new Float32Array(W2 * H2), sx = w / W2, sy = h / H2;
  for (let y = 0; y < H2; y++) {
    const y0 = y * sy, y1 = y0 + sy;
    for (let x = 0; x < W2; x++) {
      const x0 = x * sx, x1 = x0 + sx;
      let s = 0;
      for (let j = Math.floor(y0); j < Math.ceil(y1); j++) {
        const wy = Math.min(y1, j + 1) - Math.max(y0, j);
        for (let i = Math.floor(x0); i < Math.ceil(x1); i++) s += src[j * w + i] * wy * (Math.min(x1, i + 1) - Math.max(x0, i));
      }
      out[y * W2 + x] = s / (sx * sy);
    }
  }
  return out;
}

function makeCells(img) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const cells = [];
  for (let f = 0; f < FRAMES; f++) {
    const x0 = (f % COLS) * FW, y0 = Math.floor(f / COLS) * FH;   // from the top of the sheet
    const red = new Float32Array(FW * FH), grn = new Float32Array(FW * FH);
    for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {   // rows from the bottom up
      const k = ((y0 + FH - 1 - y) * c.width + x0 + x) * 4;
      red[y * FW + x] = d[k] / 255;
      grn[y * FW + x] = d[k + 1] / 255;
    }
    const cov = areaResize(red, FW, FH, GW, GH), lumA = areaResize(grn, FW, FH, GW, GH);
    const at = (x, y) => (x < 0 || y < 0 || x >= GW || y >= GH ? 0 : cov[y * GW + x]);
    const uv = [], dens = [], line = [];
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const c0 = cov[y * GW + x];
      if (!(c0 > 0.35)) continue;
      const ex = at(x + 1, y) - at(x - 1, y), ey = at(x, y + 1) - at(x, y - 1);   // up
      const lum = lumA[y * GW + x] / Math.max(c0, 0.05);
      const edge = Math.hypot(ex, ey) > 0.45 && c0 < 0.85;
      if (edge) {                                     // the outline: light characters, softly
        dens.push(0.08 + 0.3 * c0);
        const ang = ((Math.atan2(ey, ex) * 180 / Math.PI) % 180 + 180) % 180;   // direction across the edge
        if (ang < 22.5 || ang >= 157.5) line.push(LINE_V);                    // an upright edge
        else if (ang < 67.5) line.push(LINE_B);                               // backslash (normal up and right)
        else if (ang < 112.5) line.push(ey > 0 ? LINE_H_TOP : LINE_H_BOTTOM);
        else line.push(LINE_F);                                                // slash
      } else {                                        // inside: as dense as the coat is bright
        dens.push(0.35 + 0.65 * Math.min(1, lum) ** 0.8);
        line.push(-1);
      }
      uv.push([(x + 0.5) / GW, (y + 0.5) / GH]);
    }
    cells.push({ uv, dens, line });
  }
  return cells;
}

function gridMesh(gl, cols, rows) {
  // like a Grid SOP of size 1 x 1 facing +z: cols points across (x), rows points up (y)
  const P = [], idx = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) P.push(i / (cols - 1) - 0.5, j / (rows - 1) - 0.5, 0);
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
    idx.push(a, b, d, a, d, c);
  }
  return mesh(gl, { P: new Float32Array(P), index: new Uint32Array(idx) });
}

const BRIGHT_PIXEL = `// The bright parts only: pixels darker than the black level go black.
uniform vec4 uBloom;   // x black level
out vec4 fragColor;
void main() {
	vec3 c = texture(sTD2DInputs[0], vUV.st).rgb;
	float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
	fragColor = vec4(c * smoothstep(uBloom.x - 0.05, uBloom.x + 0.05, l), 1.0);
}
`;

const GLOW_PIXEL = `// Two spreads of the bright parts mixed, the darkest cut away, then scaled.
uniform vec4 uBloom;   // x threshold, y intensity
out vec4 fragColor;
void main() {
	vec3 c = 0.5 * (texture(sTD2DInputs[0], vUV.st).rgb + texture(sTD2DInputs[1], vUV.st).rgb);
	fragColor = vec4(max(c - uBloom.x, 0.0) * uBloom.y, 1.0);
}
`;

const page = new Page({
  title: 'Dandelion Horses',
  about: 'A field of dandelion clocks grows in front of you. Pick one and blow: its seeds ride away on your breath and gather into a galloping horse drawn in letters.',
  how: [
    'Pinch a flower head between thumb and index finger to pick it; it follows your fingers.',
    'Hold it near your mouth and blow (the microphone hears it), or purse your lips as if blowing.',
    'Shake the flower to knock seeds off; open your fingers to drop it.',
    'Blow at the garden with no flower in your hand and all the clocks lose their seeds.',
    'Press 1 to reset the garden, or 2 to blow without a microphone.',
  ],
  track: { hands: true, numHands: 2, face: true, handConf: 0.2 },
  credits: 'Horse cut out of Eadweard Muybridge\u2019s galloping horse photographs, Animal Locomotion plate 624 (1887), public domain, via Wikimedia Commons. Characters set in Courier New Bold. Wind: "Dry grass rustling in the wind" by felix.blume (https://freesound.org/s/146436/), CC0.',
});

page.run(async pg => {
  const gl = pg.gl;
  const sh = {
    grass: matShader(gl, SH.GRASS_MAT_VERTEX, SH.GRASS_MAT_PIXEL),
    stem: matShader(gl, SH.STEM_MAT_VERTEX, SH.STEM_MAT_PIXEL),
    head: matShader(gl, SH.HEAD_MAT_VERTEX, SH.HEAD_MAT_PIXEL),
    seed: matShader(gl, SH.SEED_MAT_VERTEX, SH.SEED_MAT_PIXEL),
    bright: topShader(gl, BRIGHT_PIXEL),
    glow: topShader(gl, GLOW_PIXEL),
    compose: topShader(gl, SH.COMPOSE_PIXEL),
  };
  const N = ROWS.reduce((s, r) => s + r[3], 0), SLOTS = N + 2 * HOLD_MOST;   // garden flowers; then the ones in the hands and the ones that fall
  const tex = {
    cam: texture(gl, { w: 1280, h: 720 }),
    glyphs: await imageTexture(gl, 'glyphs.png', { filter: 'mipmap' }),
    flowers: texture(gl, { w: SLOTS, h: 4, format: 'rgba32f', filter: 'nearest' }),
    seeds: texture(gl, { w: GRID_N, h: GRID_N, format: 'rgba32f', filter: 'nearest' }),
  };
  const cells = makeCells(await loadImage('horse_frames.webp'));
  const geo = { grass: gridMesh(gl, 2, 6), stem: gridMesh(gl, 2, 24), card: gridMesh(gl, 2, 2) };
  const rt = { flowers: target(gl, 1280, 720, { msaa: 2 }), bright: target(gl, 640, 360), glow: target(gl, 640, 360) };
  const blurA = makeBlur(gl, 640, 360, { preshrink: 1 }), blurB = makeBlur(gl, 640, 360, { preshrink: 2 });
  const view = camera({ t: [0, 0, 5], ortho: 1, aspect: ASP, near: 0.1, far: 1000 });
  const mic = new Mic(pg.sound.ctx);
  let micAsked = false;
  await Promise.all([pg.sound.load('calm', 'grass_calm.m4a'), pg.sound.load('breeze', 'grass_breeze.m4a')]);
  const breeze = new Breeze(pg.sound);

  const ftex = new Float32Array(SLOTS * 4 * 4);
  const stex = new Float32Array(GRID_N * GRID_N * 4);
  const S = {};
  const F32 = () => new Float32Array(MAX_SEEDS);

  const reset = () => {
    const fl = [];
    for (const [y0, sc, br, n] of ROWS) {
      for (let k = 0; k < n; k++) {
        const x = -ASP / 2 + 0.08 + (ASP - 0.16) * k / (n - 1) + uniform(-0.04, 0.04) * sc;
        const s = sc * uniform(0.88, 1.12);
        fl.push({ x, y: y0 + uniform(-0.03, 0.03), s, L: s * uniform(...STEM), lean: uniform(-0.22, 0.22),
          curve: uniform(-0.12, 0.12), ph: uniform(0, 6.28), br: br * uniform(0.9, 1.05), state: 0, t: 0, full: 1, bald: 0, acc: 0 });
      }
    }
    Object.assign(S, { fl, hands: [], hframe: -1, ffr: -1, people: new Map(), nobody: { id: -1, face: null, here: true, t: 0, blow_t: 0, blow: 0 },
      keys: [false, false], pinch: new Map(), helds: [], falls: [], horses: [], count: 0, top: 0, blow: 0, floor: 1e-3,
      pos: new Float32Array(2 * MAX_SEEDS), vel: new Float32Array(2 * MAX_SEEDS), age: F32(), life: F32(),
      kind: new Int8Array(MAX_SEEDS), size: F32(), rot: F32(), spin: F32(), morph: F32(), glyph: F32(),
      rank: F32().map(() => Math.random()), alpha: F32(), tall: F32().fill(1), owner: new Int32Array(MAX_SEEDS), lock: new Uint8Array(MAX_SEEDS),
      vary: F32().map(() => randint(-VARY, VARY)), jit: new Float32Array(2 * MAX_SEEDS).map(() => uniform(-JITTER, JITTER)) });
  };
  reset();

  // ---------- reading MediaPipe (only when the camera gave a new picture) ----------
  const readHands = () => {
    const tr = pg.tracker;
    if (tr.frame === S.hframe) return S.hands;
    S.hframe = tr.frame;
    S.hands = tr.hands.map(h => ({ id: h.id, p: h.landmarks.slice(0, 21).map(p => [p.x, p.y]) })).sort((a, b) => a.p[0][0] - b.p[0][0]);
    return S.hands;
  };
  // everybody whose mouth is known: { face: { mouth, pucker }, t: how long ago it was seen, blow: how hard this one blows }; when
  // there is nobody, somebody without a face, who can only be heard
  const readPeople = dt => {
    const tr = pg.tracker;
    if (tr.frame !== S.ffr) {
      S.ffr = tr.frame;
      for (const q of S.people.values()) q.here = false;
      for (const { id, landmarks: lm, shapes } of tr.faces) {
        let q = S.people.get(id);
        if (!q) S.people.set(id, q = { id, blow_t: S.nobody.blow_t, blow: 0 });
        q.here = true;
        q.face = { mouth: pic([(lm[13].x + lm[14].x) / 2, (lm[13].y + lm[14].y) / 2]), pucker: Math.max(shapes.mouthPucker || 0, shapes.mouthFunnel || 0) };
      }
    }
    for (const [id, q] of S.people) {
      q.t = q.here ? 0 : q.t + dt;                      // the hand and the flower often hide the mouth: the last face is kept a while
      if (q.t >= FACE_KEEP) { S.people.delete(id); S.nobody.blow_t = q.blow_t; }
    }
    return S.people.size ? [...S.people.values()] : [S.nobody];
  };

  const blowLevels = (dt, people) => {
    const lvl = S.keys[1] ? 0 : Math.max(mic.read(dt), 1e-6);
    // the room's usual noise: follows quiet moments quickly and loud ones only slowly
    if (!S.keys[1]) S.floor += (lvl - S.floor) * (lvl > S.floor ? Math.min(1, dt * 0.3) : Math.min(1, dt * 3.0));
    const m = ss(BLOW_MIC[0], BLOW_MIC[1], lvl / Math.max(S.floor, 1e-6));
    S.blow = 0;
    for (const q of people) {
      let raw = m;
      if (S.keys[1]) raw = 1;
      else if (q.face) {
        const pk = q.face.pucker;
        const lips = ss(PUCKER[0], PUCKER[1], pk);      // clearly pursed lips are a blow (a laptop mic hears a breath poorly)
        raw = Math.max(lips * 0.9, m * ss(0.06, 0.2, pk));   // the mic counts with lips even a little rounded (talking is flat)
      }
      q.blow_t = raw > 0.1 ? q.blow_t + dt : 0;
      q.blow = q.blow_t >= BLOW_HOLD ? raw : 0;
      S.blow = Math.max(S.blow, q.blow);                // the wind over the garden
    }
  };

  const lean = (f, t, wind) => {                       // how far a garden flower leans now, radians
    const gust = 0.6 * Math.sin(f.x * 1.4 - t * 0.9) + 0.4 * Math.sin(f.x * 3.3 - t * 1.7 + 1.0);   // waves of wind crossing the garden
    return [f.lean + GUST * gust + TREMBLE * Math.sin(t * 1.3 + f.ph) + wind * BLOWN * Math.sin(t * 2.7 + f.ph * 1.3), gust];
  };

  const flower = (f, t, wind) => {
    // head, stem control point and base of a garden flower (a picked one keeps a short broken stem)
    const [a, gust] = lean(f, t, wind);
    let grow = 1;
    if (f.state === 1 || f.state === 2) grow = 0.32;
    else if (f.state === 3) grow = 0.32 + 0.68 * ss(0, 1, f.t / REGROW);
    const L = f.L * grow;
    const head = [f.x + L * Math.sin(a), f.y + L * Math.cos(a)];
    const ctrl = [f.x + 0.35 * L * Math.sin(a) + f.curve * L - 0.5 * GUST * gust * L, f.y + 0.55 * L];   // stems bow
    const full = f.state === 0 ? f.full : (f.state === 3 ? ss(0.6, 1.0, f.t / REGROW) : 0);
    return [head, ctrl, full];
  };

  const spawn = (n, center, radius, dirn, strength, kind, owner = -1) => {
    for (let i = 0; i < MAX_SEEDS && n > 0; i++) {
      if (S.alpha[i] > 0) continue;
      n--;
      const th = uniform(0, 6.283), rr = radius * uniform(0.5, 0.95);
      const ring = [Math.cos(th) * rr, Math.sin(th) * rr];
      S.pos[2 * i] = center[0] + ring[0];
      S.pos[2 * i + 1] = center[1] + ring[1];
      const sp = (0.15 + 0.35 * strength) * uniform(0.5, 1.4);
      const turn = normal() * 0.45;                    // the breath spreads out in a cone
      const cone = [dirn[0] * Math.cos(turn) - dirn[1] * Math.sin(turn), dirn[0] * Math.sin(turn) + dirn[1] * Math.cos(turn)];
      S.vel[2 * i] = cone[0] * sp + ring[0] * 1.5 + normal() * 0.03;
      S.vel[2 * i + 1] = cone[1] * sp + ring[1] * 1.5 + normal() * 0.03;
      S.age[i] = 0;
      S.life[i] = { 1: 7.0, 2: 4.5, 3: 2.6 }[kind] * uniform(0.8, 1.2);
      S.kind[i] = kind;
      S.size[i] = radius * uniform(0.22, 0.32);
      S.rot[i] = -Math.atan2(S.vel[2 * i], S.vel[2 * i + 1]);
      S.spin[i] = uniform(-1.5, 1.5);
      S.morph[i] = 0;
      S.glyph[i] = choice(DENSE_GLYPHS);
      S.alpha[i] = 1e-3;
      S.tall[i] = 1;
      S.owner[i] = owner;
      S.lock[i] = 0;
      S.top = Math.max(S.top, i + 1);
    }
  };

  const psi = (x, y, t) => Math.sin(x * 2.1 + t * 0.6) * Math.cos(y * 1.7 - t * 0.4) + 0.5 * Math.sin((x + y) * 3.3 + t * 0.9);
  const curl = (x, y, t) => {
    const e = 0.01;
    return [(psi(x, y + e, t) - psi(x, y - e, t)) / (2 * e), -(psi(x + e, y, t) - psi(x - e, y, t)) / (2 * e)];
  };

  const heldGeo = h => {
    // head above the fingers, the rest of the stem hanging below them; the curve passes through the fingers
    const up = 0.36 * h.L, down = 0.5 * h.L;
    const p = [h.pt[0] + h.off[0], h.pt[1] + h.off[1]];
    const head = [p[0] + up * Math.sin(h.th), p[1] + up * Math.cos(h.th)];
    const base = [p[0] + down * Math.sin(h.tb), p[1] - down * Math.cos(h.tb)];
    const ctrl = [2 * p[0] - 0.5 * (head[0] + base[0]), 2 * p[1] - 0.5 * (head[1] + base[1])];
    return [head, ctrl, base];
  };

  const land = f => { S.fl[f.i].state = 3; S.fl[f.i].t = 0; };   // the place of a flower that fell starts to grow again
  const drop = h => {
    S.helds = S.helds.filter(q => q !== h);
    if (S.falls.length >= S.most) land(S.falls.shift());      // a flower still falling
    S.falls.push({ ...h, v: [0, 0], t: 0 });
  };

  const heldMotion = (h, dt, t, blow) => {
    // the picked flower is held by its stem: the part above the fingers (with the head) and the part hanging below them
    // each lean on soft springs, so the stem stays bowed, sways gently, lags behind the hand and wobbles when the hand
    // stops or shakes; a blow pushes the head away
    const vx = (h.vel || [0, 0])[0];
    const bd = h.blow_dir || [0, 1];
    let tgt = h.rest_h - 0.30 * vx + 0.05 * Math.sin(t * 1.4 + h.ph) + 0.25 * blow * bd[0];
    h.thv += (40 * (tgt - h.th) - 3.2 * h.thv) * dt;
    h.th = clampv(h.th + h.thv * dt, -1, 1);
    tgt = h.rest_b + 0.45 * vx + 0.04 * Math.sin(t * 1.1 + h.ph * 2);
    h.tbv += (22 * (tgt - h.tb) - 2.2 * h.tbv) * dt;
    h.tb = clampv(h.tb + h.tbv * dt, -1.2, 1.2);
    const k = Math.exp(-5 * dt);
    h.off = [h.off[0] * k, h.off[1] * k];
  };

  const handsStep = (dt, t) => {
    const hands = readHands().map(({ id, p: q }) => {
      const p = q.map(pic);
      const palm = Math.max(1e-3, Math.hypot(p[0][0] - p[9][0], p[0][1] - p[9][1]));
      const d = Math.hypot(p[4][0] - p[8][0], p[4][1] - p[8][1]) / palm;
      const was = S.pinch.get(id) || {};
      const now = d < (was.on ? PINCH_OFF : PINCH_ON), pt = [(p[4][0] + p[8][0]) / 2, (p[4][1] + p[8][1]) / 2];
      S.pinch.set(id, { on: now, t });
      return { id, now, pt };
    });
    for (const [id, q] of S.pinch) if (t - q.t > 0.6) S.pinch.delete(id);
    // a hand that was lost and comes back with a flower still waiting for it takes that flower again
    for (const h of S.helds) {
      if (hands.some(q => q.id === h.hand)) continue;
      const free = hands.filter(q => !S.helds.some(o => o.hand === q.id)), far = q => Math.hypot(q.pt[0] - h.pt[0], q.pt[1] - h.pt[1]);
      const next = free.sort((a, b) => far(a) - far(b))[0];
      if (next && (S.most === 1 || far(next) < 0.5)) h.hand = next.id;
    }
    for (const { id, now, pt } of hands) {
      let held = S.helds.find(q => q.hand === id);
      if (now && !held && S.helds.length < S.most) {   // pinched fingers take the first flower they touch
        let best = -1, bd = 1e9;
        S.fl.forEach((f, k) => {
          if (f.state !== 0) return;
          const [hd, ct] = flower(f, t, S.blow);
          const r = HEAD_R * f.s;
          const lo = [hd[0] + 0.7 * (ct[0] - hd[0]), hd[1] + 0.7 * (ct[1] - hd[1])];   // the upper part of the stem
          const ax = lo[0] - hd[0], ay = lo[1] - hd[1];
          const u = clampv(((pt[0] - hd[0]) * ax + (pt[1] - hd[1]) * ay) / Math.max(ax * ax + ay * ay, 1e-9), 0, 1);
          const dist = Math.hypot(hd[0] + u * ax - pt[0], hd[1] + u * ay - pt[1]) / r;
          if (dist < REACH && dist - f.s < bd) { best = k; bd = dist - f.s; }   // front flowers win a close call
        });
        if (best >= 0) {
          const f = S.fl[best];
          f.state = 1; f.t = 0;
          const bend = (Math.random() < 0.5 ? 1 : -1) * uniform(0.16, 0.3);
          held = { no: S.count++, i: best, hand: id, s: f.s, L: f.L, ph: f.ph, br: 1, full: f.full, pt, swing: 0, age: 0, lost: 0,
            rest_h: bend, rest_b: bend * 0.7, th: bend, thv: 0, tb: bend * 0.7, tbv: 0, off: [0, 0],
            acc: 0, shake_acc: 0, quiet: 0, blowing: false, blow: 0, blow_dir: null };
          S.helds.push(held);
          const [hd] = flower(f, t, S.blow);
          const [h0] = heldGeo(held);
          held.off = [hd[0] - h0[0], hd[1] - h0[1]];        // the flower slides from where it stood into the hand
        }
      }
      if (held) {
        held.seen = t;
        held.open_t = now ? 0 : (held.open_t || 0) + dt;
        if (now || held.open_t < LET_GO) {
          // with several people the hands are looked at less often: the flower glides from one place to the next
          const to = pg.tracker.crowd ? [0, 1].map(c => held.pt[c] + (pt[c] - held.pt[c]) * (1 - Math.exp(-dt * 22))) : pt;
          held.swing += ((to[0] - held.pt[0]) * 6 - held.swing) * Math.min(1, dt * 6);
          const v = [(to[0] - held.pt[0]) / Math.max(dt, 1e-3), (to[1] - held.pt[1]) / Math.max(dt, 1e-3)];
          const hv = held.vel || [0, 0], kk = Math.min(1, dt * 10);
          held.vel = [hv[0] + (v[0] - hv[0]) * kk, hv[1] + (v[1] - hv[1]) * kk];
          const sp = Math.hypot(v[0], v[1]);                 // raw speed: a quick shake is fast but goes nowhere
          held.shake = (held.shake || 0) + (sp - (held.shake || 0)) * Math.min(1, dt * 6);
          held.pt = to;
        } else drop(held);
      }
    }
    for (const h of S.helds) {
      h.lost = h.seen === t ? 0 : h.lost + dt;
      if (h.lost > HOLD_LOST) drop(h);
    }
  };

  const horsesStep = (dt, t) => {
    for (const h of S.helds) if (S.horses.length < S.most && !S.horses.some(H => H.from === h)) saddle(h);
    for (const H of S.horses) horseStep(H, dt, t);
    S.horses = S.horses.filter(H => !H.gone);
  };
  const saddle = held => {
    // the seeds blown off the flower fly away as the horse: as soon as the first seeds leave, a horse starts to gallop
    // off in the direction of the breath (the frames are mirrored when blowing to the left); every seed is given its own
    // character cell of that running horse, puffs out on the breath, then is drawn into its place and turns into that
    // character. Characters fly off the back and turn into seeds again.
    let fresh = false;
    for (let i = 0; i < S.top; i++) if (S.kind[i] === 1 && S.owner[i] === held.no && S.alpha[i] > 0 && S.age[i] < 0.3) { fresh = true; break; }
    if (!fresh) return;
    const [head] = heldGeo(held);
    const bd = held.blow_dir || [1, 0.5];
    const sgn = Math.abs(bd[0]) > 0.3 ? (bd[0] > 0 ? 1 : -1) : (head[0] < 0.15 ? 1 : -1);   // blown to one side: run that way; else to the side with more room
    const need = Math.max(...cells.map(c => c.uv.length));
    const scale = S.most > 1 ? 0.7 * HORSE_H : HORSE_H;    // smaller when several may run at once
    const half = 0.8 * scale;
    const x = clampv(head[0] + sgn * 0.35 * scale, -ASP / 2 + half, ASP / 2 - half);
    S.horses.push({ from: held, t: 0, o: [x, clampv(head[1] + 0.05, -0.02, 0.16)], dir: sgn, scale, frame: 0, members: [],
      claimed: [], need, perm: shuffle([...Array(need).keys()]), alpha: 1, reveal: 1, dust: 0, v: 0 });
  };
  const horseStep = (H, dt, t) => {
    const held = S.helds.includes(H.from) ? H.from : null;
    H.t += dt;
    // claim fresh seeds until every cell has one; when the blowing stops, the last seeds leave the flower and join
    if (H.members.length < H.need) {
      if (held && (held.quiet > 0.15 || H.t > 0.4) && H.t > 0.15 && held.full > 0) {
        const [head] = heldGeo(held);
        spawn(H.need - H.members.length, head, HEAD_R * held.s, held.blow_dir || [1, 0.5], 0.4, 1, held.no);
        held.full = 0;
      }
      for (let i = 0; i < S.top && H.members.length < H.need; i++) {
        if (S.kind[i] === 1 && S.owner[i] === H.from.no && S.alpha[i] > 0 && S.age[i] < 0.6) { S.kind[i] = 4; H.members.push(i); H.claimed.push(H.t); }
      }
    }
    const keepM = [], keepC = [];
    H.members.forEach((i, k) => { if (S.kind[i] === 4) { keepM.push(i); keepC.push(H.claimed[k]); } });
    H.members = keepM; H.claimed = keepC;
    const m = H.members;
    // the gallop: legs at a steady pace, the horse speeds up to its run and shrinks into the distance
    const run = STRIDE * H.scale * GALLOP_FPS / FRAMES;
    H.v = run * (0.15 + 0.85 * ss(0.7, 2.2, H.t));       // nearly in place while it takes shape (1 s), then away
    H.o[0] += H.dir * H.v * dt;
    H.o[1] += 0.03 * dt;
    if (H.t > 2) H.scale *= Math.exp(-RECEDE * dt);
    H.frame = (H.frame + GALLOP_FPS * dt) % FRAMES;
    const { uv, dens, line } = cells[Math.floor(H.frame)];
    if (m.length && uv.length) {
      const cw = 1.6 * H.scale / GW, ch = H.scale / GH;
      const hv = [H.dir * H.v, 0.03];
      const lockedList = [];
      m.forEach((i, k) => {
        const slot = H.perm[k % H.need];
        const idx = Math.min(Math.floor(slot * uv.length / H.need), uv.length - 1);
        const u = H.dir > 0 ? uv[idx][0] : 1 - uv[idx][0];
        const tx = H.o[0] + (u - 0.5) * 1.6 * H.scale + S.jit[2 * i] * cw;
        const ty = H.o[1] + (uv[idx][1] - 0.5) * H.scale + S.jit[2 * i + 1] * ch;
        // every character varies around the right weight and now and then changes; part of the outline is lines
        if (Math.random() < 0.9 * dt) S.vary[i] = randint(-VARY, VARY);
        let g = clampv(Math.round(dens[idx] * (N_DENSE - 1)) + S.vary[i], 0, N_DENSE - 1);
        let ln = line[idx];
        if (H.dir < 0) ln = ln === LINE_F ? LINE_B : (ln === LINE_B ? LINE_F : ln);   // mirrored: the slashes swap
        if (ln >= 0 && S.rank[i] < LINE_SHARE) g = ln;
        if (!S.lock[i]) {
          const age = H.t - H.claimed[k];
          const kk = 14 + 90 * clampv((age - 0.03) / 0.3, 0, 1) ** 1.5;
          const px = S.pos[2 * i], py = S.pos[2 * i + 1];
          const [cx, cy] = curl(px * 1.8, py * 1.8, t * 0.25);
          const sw = 0.2 * (1 - clampv(age / 1.2, 0, 1));
          const ax = kk * (tx - px) - 1.6 * Math.sqrt(kk) * (S.vel[2 * i] - hv[0]) + cx * sw;
          const ay = kk * (ty - py) - 1.6 * Math.sqrt(kk) * (S.vel[2 * i + 1] - hv[1]) + cy * sw;
          S.vel[2 * i] += ax * dt;
          S.vel[2 * i + 1] += ay * dt;
          S.pos[2 * i] = px + S.vel[2 * i] * dt;
          S.pos[2 * i + 1] = py + S.vel[2 * i + 1] * dt;
          const dist = Math.hypot(tx - S.pos[2 * i], ty - S.pos[2 * i + 1]);
          S.morph[i] = Math.max(S.morph[i], clampv(1 - dist / 0.09, 0, 1) * clampv(age / 0.5, 0, 1));
          if (dist < 0.04 || age > 0.5) S.lock[i] = 1;   // legs move fast: after a while they just take their place
        } else {
          S.pos[2 * i] = tx; S.pos[2 * i + 1] = ty;      // in place: the character simply is that cell of the horse
          S.vel[2 * i] = hv[0]; S.vel[2 * i + 1] = hv[1];
          S.morph[i] = 1;
          lockedList.push(i);
        }
        S.glyph[i] = g;
        S.rot[i] *= 0.85;
        S.alpha[i] = H.alpha;
        S.tall[i] = H.scale / HORSE_H;
      });
      // characters fly off the back and turn into seeds again
      H.dust += DUST * dt * Math.min(1, lockedList.length / Math.max(1, 0.5 * H.need));
      let n = Math.floor(H.dust);
      H.dust -= n;
      const spare = [];
      for (let i = 0; i < MAX_SEEDS && spare.length < n; i++) if (S.alpha[i] <= 0) spare.push(i);
      if (spare.length && lockedList.length) {
        const back = lockedList.slice().sort((a, b) => H.dir * S.pos[2 * a] - H.dir * S.pos[2 * b]).slice(0, Math.max(spare.length * 4, 1));
        for (const i of spare) {
          const src = choice(back);
          S.pos[2 * i] = S.pos[2 * src]; S.pos[2 * i + 1] = S.pos[2 * src + 1];
          S.vel[2 * i] = -H.dir * (0.3 + 0.3 * Math.random()); S.vel[2 * i + 1] = 0.02 + 0.12 * Math.random();
          S.kind[i] = 3; S.age[i] = 0; S.life[i] = 2.2;
          S.size[i] = HEAD_R * 0.3 * uniform(0.7, 1.0);
          S.rot[i] = 0; S.spin[i] = uniform(-1.5, 1.5);
          S.morph[i] = 1; S.glyph[i] = S.glyph[src];
          S.alpha[i] = H.alpha; S.tall[i] = H.scale / HORSE_H;
          S.top = Math.max(S.top, i + 1);
        }
      }
    }
    const edge = H.dir * H.o[0] - 0.8 * H.scale;
    if (edge > ASP / 2 || H.t > RUN) {
      for (const i of m) { S.alpha[i] = 0; S.kind[i] = 0; S.lock[i] = 0; }
      H.gone = true;
    }
  };

  const seedsStep = (dt, t) => {
    const damp = Math.exp(-0.9 * dt);
    while (S.top > 0 && !(S.alpha[S.top - 1] > 0)) S.top--;
    for (let i = 0; i < S.top; i++) {
      if (!(S.alpha[i] > 0) || S.kind[i] === 4) continue;
      const px = S.pos[2 * i], py = S.pos[2 * i + 1];
      const [cx, cy] = curl(px * 1.8, py * 1.8, t * 0.25);
      S.vel[2 * i] = S.vel[2 * i] * damp + cx * 0.18 * dt;
      S.vel[2 * i + 1] = S.vel[2 * i + 1] * damp + (cy * 0.18 + 0.035) * dt;
      S.pos[2 * i] = px + S.vel[2 * i] * dt;
      S.pos[2 * i + 1] = py + S.vel[2 * i + 1] * dt;
      S.rot[i] += S.spin[i] * dt * (1 - S.morph[i]);
      S.age[i] += dt;
      const age = S.age[i], life = S.life[i];
      let a = clampv(age / 0.15, 0, 1) * clampv((life - age) / 1.0, 0, 1);
      if (S.kind[i] === 3) S.morph[i] = clampv(1 - age / 1.4, 0, 1);
      if (Math.abs(S.pos[2 * i]) > ASP / 2 + 0.2 || S.pos[2 * i + 1] > 0.75 || age >= life) a = 0;
      S.alpha[i] = a;
      if (a <= 0) S.kind[i] = 0;
    }
  };

  const write = t => {
    const n = S.fl.length, W = SLOTS;
    const set = (r, i, v) => ftex.set(v, (r * W + i) * 4);
    S.fl.forEach((f, i) => {
      const [head, ctrl, full] = flower(f, t, S.blow);
      set(0, i, [head[0], head[1], HEAD_R * f.s, full]);
      set(1, i, [f.x, f.y, ctrl[0], ctrl[1]]);
      set(2, i, [f.br, 0.0035 * f.s, full > 0.01 ? 1 : 0, 1]);
      set(3, i, [f.ph, 0, 0, 0]);
    });
    for (let k = 0; k < 2 * HOLD_MOST; k++) {
      const held = k < S.helds.length, h = held ? S.helds[k] : S.falls[k - S.helds.length], at = n + k;
      if (!h) { set(2, at, [0, 0, 0, 0]); continue; }
      const [head, ctrl, base] = heldGeo(h);
      const fade = held ? 1 : Math.max(0, 1 - h.t / 1.2);
      set(0, at, [head[0], head[1], HEAD_R * h.s, h.full]);
      set(1, at, [base[0], base[1], ctrl[0], ctrl[1]]);
      set(2, at, [fade, 0.0035 * h.s, fade > 0 ? 1 : 0, fade > 0 ? 1 : 0]);
      set(3, at, [h.ph, 0, 0, 0]);
    }
    const half = GRID_N * GRID_N / 2 * 4;
    for (let i = 0; i < S.top; i++) {
      const a = i * 4, b = half + a;
      stex[a] = S.pos[2 * i]; stex[a + 1] = S.pos[2 * i + 1]; stex[a + 2] = S.size[i]; stex[a + 3] = S.alpha[i];
      stex[b] = S.morph[i]; stex[b + 1] = S.glyph[i]; stex[b + 2] = S.rot[i]; stex[b + 3] = S.tall[i];
    }
    upload(tex.flowers, ftex);
    upload(tex.seeds, stex);
  };

  const listen = (dt, t) => {                          // how much the flowers sway on the left and on the right; near ones count more
    const sum = [0, 0], all = [0, 0], gone = Math.max(t - (S.heard ?? t), 1e-3);
    S.heard = t;
    const add = (x, much, v) => {
      const right = clampv(x / ASP + 0.5, 0, 1);
      [1 - right, right].forEach((k, i) => { sum[i] += k * much * Math.min(v, 0.6); all[i] += k * much; });
    };
    for (const f of S.fl) {
      const [a] = lean(f, t, S.blow);
      if (f.leant !== undefined) add(f.x, f.s, Math.abs(a - f.leant) / gone);
      f.leant = a;
    }
    for (const h of S.helds) add(h.pt[0], 12, 0.25 * Math.abs(h.thv));   // the ones in the hands
    breeze.follow(sum.map((v, i) => v / Math.max(all[i], 1e-6)), dt);
  };

  const step = (dt, now) => {
    const keys = [!!pg.keys['1'], !!pg.keys['2']];
    if (keys[0] && !S.keys[0]) reset();
    S.keys = keys;
    const people = readPeople(dt);
    S.most = people.length > 1 || pg.tracker.crowd ? HOLD_MOST : Math.max(1, S.helds.length);   // one flower for one person
    blowLevels(dt, people);
    handsStep(dt, now);
    const far = (q, at) => (q.face ? Math.hypot(at[0] - q.face.mouth[0], at[1] - q.face.mouth[1]) : 0);
    const busy = new Set();                             // people with a flower that still has seeds
    for (const held of S.helds) {
      held.age += dt;
      let [head] = heldGeo(held);
      const q = people.reduce((a, b) => (far(b, head) < far(a, head) ? b : a)), { face } = q;     // it is blown at by the nearest mouth
      held.blow = q.blow;
      if (held.full > 0.005) busy.add(q);
      if (far(q, head) < BLOW_NEAR && held.age > PICK_GRACE && q.blow > 0.08 && held.full > 0.005) {
        let d = face ? [head[0] - face.mouth[0], head[1] - face.mouth[1]] : [0.55, 0];
        let l = Math.hypot(d[0], d[1]) + 1e-6;
        d = [d[0] / l, d[1] / l + 0.6];
        l = Math.hypot(d[0], d[1]);
        d = [d[0] / l, d[1] / l];
        held.blow_dir = d;
        held.acc += RELEASE * q.blow * dt + (held.blowing ? 0 : BURST);
        held.blowing = true;
        const n = Math.min(Math.floor(held.acc), Math.floor(held.full * SEEDS_PER_HEAD) + 1);
        held.acc -= n;
        spawn(n, head, HEAD_R * held.s, d, q.blow, 1, held.no);
        held.full = Math.max(0, held.full - n / SEEDS_PER_HEAD);
        held.quiet = 0;
      } else {
        held.quiet += dt;
        held.blowing = false;
      }
      if (held.full > 0.005 && held.age > PICK_GRACE) {         // shaking the flower: seeds fall off
        const shk = ss(SHAKE[0], SHAKE[1], held.shake || 0);
        if (shk > 0) {
          held.shake_acc += SHAKE_RATE * shk * dt;
          const n = Math.min(Math.floor(held.shake_acc), Math.floor(held.full * SEEDS_PER_HEAD) + 1);
          held.shake_acc -= n;
          if (n) {
            [head] = heldGeo(held);
            const hv = held.vel || [0, 0], l = Math.hypot(hv[0], hv[1]) + 1e-6;
            spawn(n, head, HEAD_R * held.s, [0.6 * hv[0] / l, 0.6 * hv[1] / l - 0.5], 0.25 * shk, 2);
            held.full = Math.max(0, held.full - n / SEEDS_PER_HEAD);
          }
        }
      }
    }
    for (const q of people) {                                   // blowing at the garden: every flower loses its seeds
      if (busy.has(q) || q.blow <= 0.12) continue;
      const mouth = q.face ? q.face.mouth : [0, 0.25];
      for (const f of S.fl) {
        if (f.state !== 0 || f.full <= 0) continue;
        const [hd] = flower(f, now, S.blow);
        const dx = hd[0] - mouth[0], dy = hd[1] - mouth[1];
        const rate = STRIP * q.blow * (0.55 + 0.45 * Math.exp(-(dx * dx + dy * dy) / 0.3));   // nearest go first
        const loss = Math.min(f.full, rate * dt);
        f.full -= loss;
        f.bald = 0;
        f.acc += loss * GARDEN_SEEDS;
        const n = Math.floor(f.acc);
        f.acc -= n;
        if (n) {
          const l = Math.hypot(dx, dy) + 1e-6;
          let d = [dx / l, dy / l + 0.9];
          const m = Math.hypot(d[0], d[1]);
          spawn(n, hd, HEAD_R * f.s, [d[0] / m, d[1] / m], q.blow * 0.7, 2);
        }
      }
    }
    for (const f of S.fl) {                                     // bare heads fill again after a while
      if (f.state === 0 && f.full < 1) {
        f.bald += dt;
        if (f.bald > REFILL[0]) f.full = Math.min(1, f.full + dt / REFILL[1]);
      }
    }
    for (const h of S.helds) heldMotion(h, dt, now, h.blow);
    for (const f of S.falls) {
      heldMotion(f, dt, now, S.blow);
      f.t += dt;
      f.v[1] -= 0.6 * dt;
      f.pt = [f.pt[0] + f.v[0] * dt, f.pt[1] + f.v[1] * dt];
      if (f.t > 1.2) land(f);
    }
    S.falls = S.falls.filter(f => f.t <= 1.2);
    for (const f of S.fl) {
      if (f.state === 3) {
        f.t += dt;
        if (f.t >= REGROW) { f.state = 0; f.t = 0; }
      }
    }
    horsesStep(dt, now);
    seedsStep(dt, now);
    listen(dt, now);
    write(now);
  };

  window.__dandelion = S;

  return (time, rawDt) => {
    if (!micAsked && pg.running && !pg.tracker.remote) { micAsked = true; mic.start(); }
    const dt = clampv(rawDt, 1 / 240, 1 / 30);
    step(dt, time);
    if (pg.tracker.ready) upload(tex.cam, pg.tracker.mirror);

    // the garden (grass, stems, flower heads), the seeds and the horse: drawn over each other, premultiplied
    begin(gl, rt.flowers, [0, 0, 0, 0]);
    const opt = { cam: view, blend: 'premult', depthTest: false, depthWrite: false };
    draw(sh.grass, geo.grass, { ...opt, instances: 2400, uniforms: { uGrass: [2400, time, ASP, S.blow] } });
    draw(sh.stem, geo.stem, { ...opt, instances: SLOTS, uniforms: { sFlowers: tex.flowers } });
    draw(sh.head, geo.card, { ...opt, instances: SLOTS, uniforms: { sFlowers: tex.flowers } });
    if (S.top) draw(sh.seed, geo.card, { ...opt, instances: S.top, uniforms: { sSeeds: tex.seeds, sGlyphs: tex.glyphs,
      uSeed: [HORSE_H / 44, GRID_N, 0, 0] } });
    end(gl, rt.flowers);

    // their glow (like a Bloom TOP: the bright parts, spread wide and soft, a quarter as strong)
    pass(sh.bright, rt.bright, [rt.flowers], { uBloom: [0.55, 0, 0, 0] });
    const a = blurA.run(rt.bright, 18), b = blurB.run(rt.bright, 60);
    pass(sh.glow, rt.glow, [a, b], { uBloom: [0.01, 0.25, 0, 0] });

    pass(sh.compose, null, [tex.cam, rt.flowers, rt.glow]);
  };
});
