// The paper snow tree toy (snowtree.toe). Pinch thumb and index together and the tea cup of water lifts from the table
// and tilts over the dish; the water inside stays level, and once it reaches the rim it pours over the lip into the dish
// (tilting more as the cup empties, like pouring by hand). Let go and the cup goes straight back to the table. The paper
// tree drinks the water, the wet creeps up the card, short green needles grow out of it with soft snow on top (branch tips
// first). Once the tree is covered, swipe a hand across the picture: the small lights come on and twinkle, and the star
// on top lights up with them. Press r to start again. The numbers and the shaders are the ones of the TouchDesigner version.
import { Page } from '../lib/page.js';
import { topShader, matShader, pass, draw, mesh, texture, upload, imageTexture, target, begin, end, camera, loadMesh,
  loadJSON, rectangle, mat4, normal } from '../lib/gl.js';
import * as SH from './shaders.js';

const PINCH = [0.32, 0.48];       // thumb tip to index tip, in palm lengths: pinched below the first, open again above the second
const LOST = 0.25;                // seconds without a hand before the cup is put back
const SWIPE = [0.22, 0.45, 0.8];  // a swipe: the palm crosses this part of the picture width within this many seconds; not
                                  // counted for the last number of seconds after letting go of the cup
const LIGHTS_IN = 2.0;            // seconds for all the lights to come on after the swipe
const MUG_SCALE = 1.2;            // the tea cup model is 3 units high: a small cup 3.6 cm high
const REST = [7.8, 1.2];          // x, z (cm) where the cup stands on the table
const LIP_AT = [2.2, 3.8, 1.2];   // x, y, z (cm) of the lip while pouring: above the dish, in front of the tree
const POUR_TO = [-0.8, 0.6];      // x, z: the way the cup pours, across to the left so the stream is in sight
const LIFT_SPEED = 4.0;           // how fast the cup is lifted and put back (per second)
const TILT_SPEED = 4.0;           // how fast it tilts (per second)
const TILT_BACK = 9.0;            // how fast it tilts back when let go (per second)
const TILT_MAX = 125.0;           // degrees: the most it tilts
const FILL0 = 0.8;                // the cup starts 80% full
const POUR_EPS = 0.06;            // how far above the rim the hand keeps the water: more is a faster pour
const POUR_K = 2.0;               // how fast water over the rim runs out
const POUR_MAX = 0.10;            // most of the cup that can pour out per second
const GAIN = 2.2;                 // cm the liquid in the dish would rise from a full cup
const SPEED = 10.0;               // cm per second the water leaves the lip
const RATE = 2600.0;              // drops per second at full pour
const GRAVITY = 981.0;            // cm per second squared
const DROPS = 384;
const ABSORB = 0.20;              // part of the liquid the card drinks per second
const FULL = 1.0;                 // cm of liquid drunk until the tree is covered
const FLAKES = 120;               // falling snow crystals behind the toy

const CAM = [10.9637, 9.19779, 22.979];
const KEY = [-0.44, 0.64, 0.63];  // toward the key light
const FILL_LIGHT = [0.79, 0.26, -0.55];
// the tea cup: matched by eye and by pixel values to the TouchDesigner render (PBR MAT, key and fill lights, room light,
// environment light); the room it reflects is a soft cool sky in place of the panorama that ships with TouchDesigner
const MUG_LOOK = { key: 4.3, fill: 0.8, room: 0.6, around: 0.2, rough: 0.6, shine: 1.0, sheen: 2.0, tint: [1.0, 1.07, 1.2] };

const DEG = Math.PI / 180;
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = x => x * x * (3 - 2 * x);

// like numpy.interp: xs rising (equal neighbours allowed), outside the ends the end values
function interp(x, xs, ys) {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= x) lo = m; else hi = m; }
  const dx = xs[hi] - xs[lo];
  return dx > 0 ? ys[lo] + (ys[hi] - ys[lo]) * (x - xs[lo]) / dx : ys[hi];
}

// a small seeded random, so the points inside the cup are the same each visit
function seeded(s) {
  return () => {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const page = new Page({
  title: 'Paper Snow Tree',
  about: 'The magic paper tree toy: a brown card tree standing in a little dish. Water it and it grows green needles and soft snow. ' +
    'The left screen shows the toy on its own; the right one shows your camera with the toy in front of you.',
  how: [
    'Pinch your thumb and index finger together to lift the tea cup and pour it into the dish.',
    'Open your fingers and the cup goes back to the table.',
    'When the tree is covered in snow, swipe a hand across the camera image: the lights and the star come on.',
    'Press r to start again.',
  ],
  track: { hands: true, numHands: 2, handConf: 0.2 },
  width: 2560,
  height: 720,
  credits: 'Tea cup: "Copeland Ceramic Tea Cup" by Arkify 3D (Sketchfab), CC BY-NC 4.0 (creativecommons.org/licenses/by-nc/4.0), ' +
    'rebuilt as a smooth model from the scan, keeping its own colours. Falling snow: snow crystals photographed by Wilson A. Bentley (public domain), ' +
    'from The Metropolitan Museum of Art and "Studies among the Snow Crystals" (1902).',
});

page.run(async pg => {
  const gl = pg.gl;
  const [INFO, MODELS, FLAKE_INFO] = await Promise.all([loadJSON('tree.json'), loadJSON('models/models.json'), loadJSON('flakes.json')]);
  const MUG = MODELS.mug;
  const DISH = INFO.dish;
  const TREE_H = INFO.tree_h;
  const LIQUID_MAX = INFO.liquid_max;

  // ---------- the cup: where its lip is, how much it holds at each tilt ----------
  const K = MUG_SCALE;
  const H_MUG = MUG.height;
  const LIP_L = [-MUG.rim_out, H_MUG, 0];                 // the lip in model units (pour side, opposite the handle)
  const LIP_IN = [-MUG.rim_in, H_MUG, 0];
  const pl = Math.hypot(...POUR_TO);
  const YAW = Math.atan2(POUR_TO[1] / pl, -POUR_TO[0] / pl) / DEG;   // the way the cup pours
  const inY = MUG.inside.map(p => p[0]), inR = MUG.inside.map(p => p[1]);

  // points spread evenly through the inside of the cup (model units): their share below a level is the volume
  const NPTS = 4000;
  const PTS = new Float32Array(NPTS * 2);                  // x and y are all the tilt needs
  {
    const r = seeded(3);
    let k = 0;
    while (k < NPTS) {
      const x = -MUG.rim_in + 2 * MUG.rim_in * r(), y = MUG.floor + (H_MUG - MUG.floor) * r(), z = -MUG.rim_in + 2 * MUG.rim_in * r();
      if (Math.hypot(x, z) < interp(y, inY, inR)) { PTS[2 * k] = x; PTS[2 * k + 1] = y; k++; }
    }
  }
  const relY = new Float32Array(NPTS);
  // height of every inside point above the outer lip (cm), the cup tilted by `tilt`; returns the height of the inner lip
  const relYAt = tilt => {
    const s = Math.sin(tilt * DEG), c = Math.cos(tilt * DEG);
    for (let i = 0; i < NPTS; i++) relY[i] = K * ((PTS[2 * i] - LIP_L[0]) * s + (PTS[2 * i + 1] - LIP_L[1]) * c);
    return K * ((LIP_IN[0] - LIP_L[0]) * s + (LIP_IN[1] - LIP_L[1]) * c);
  };
  const TILTS = [], FMAX = [];
  for (let t = 0; t <= TILT_MAX + 0.5; t += 1) {
    const yl = relYAt(t);
    let n = 0;
    for (let i = 0; i < NPTS; i++) if (relY[i] < yl) n++;
    TILTS.push(t); FMAX.push(n / NPTS);                    // the most it holds at each tilt
  }
  const NEG_FMAX = FMAX.map(f => -f);
  const fmax = tilt => interp(tilt, TILTS, FMAX);
  const tiltFor = f => interp(-f, NEG_FMAX, TILTS);        // the tilt at which the cup holds just f

  const rot = (tilt, v) => {                               // turn a vector by the tilt (z), then the pour direction (y)
    const a = tilt * DEG, b = YAW * DEG;
    const x1 = Math.cos(a) * v[0] - Math.sin(a) * v[1], y1 = Math.sin(a) * v[0] + Math.cos(a) * v[1], z1 = v[2];
    return [Math.cos(b) * x1 + Math.sin(b) * z1, y1, -Math.sin(b) * x1 + Math.cos(b) * z1];
  };
  const REST_LIP = [REST[0] + K * LIP_L[0], DISH.base_y + K * LIP_L[1], REST[1]];
  const lipPos = lift => {                                 // on the table at rest, over the dish while pouring, an arc between
    const e = smooth(lift);
    const p = REST_LIP.map((r, i) => r + (LIP_AT[i] - r) * e);
    p[1] += 1.5 * Math.sin(Math.PI * e);
    return p;
  };
  const dishR = y => {
    const t = Math.min(1, Math.max(0, (y - 0.12) / (DISH.rim_y - 0.16)));
    return DISH.floor_r + (DISH.top_r - DISH.wall - DISH.floor_r) * t;
  };
  const quantile = (a, q) => {                             // like numpy.quantile (linear)
    const s = Float32Array.from(a).sort();
    const p = q * (s.length - 1), lo = Math.floor(p), hi = Math.min(lo + 1, s.length - 1);
    return s[lo] + (s[hi] - s[lo]) * (p - lo);
  };

  // ---------- state ----------
  const S = {};
  const reset = () => {
    Object.assign(S, {
      time: 0, frame: -1, hands: [], fresh: false, held: false, was_held: false, seen: -9, freed: -9, tracks: [],
      lit_on: false, lit: 0, tilt: 0, lift: 0, fill: FILL0, level: 0, soak: 0, grow: 0, spawn: 0,
      pos: new Float32Array(DROPS * 3), vel: new Float32Array(DROPS * 3), alive: new Uint8Array(DROPS), next: 0,
      rip: [[0, 0, 9, 0], [0, 0, 9, 0], [0, 0, 9, 0], [0, 0, 9, 0]], rip_i: 0, star: 0, wet: 0, flow: 0, plane: 0,
    });
  };
  reset();
  pg.onKey = key => { if (key === 'r' || key === 'R') reset(); };

  // each hand MediaPipe sees: thumb tip to index tip in palm lengths, and where the palm is
  const readHands = () => {
    const tr = pg.tracker;
    S.fresh = tr.frame !== S.frame;
    if (!S.fresh) return S.hands;
    S.frame = tr.frame;
    const out = [];
    for (const h of tr.hands) {
      const lm = h.landmarks;
      if (!lm || lm.length < 21) continue;
      const p = lm.slice(0, 21).map(q => [q.x * 1280, q.y * 720]);
      const palm = Math.max(Math.hypot(p[0][0] - p[9][0], p[0][1] - p[9][1]), 1e-3);
      const mid = [0, 5, 9, 13, 17].reduce((m, i) => [m[0] + p[i][0] / 5, m[1] + p[i][1] / 5], [0, 0]);
      out.push({ gap: Math.hypot(p[4][0] - p[8][0], p[4][1] - p[8][1]) / palm, c: [mid[0] / 1280, mid[1] / 720] });
    }
    S.hands = out;
    return out;
  };

  // pinched: thumb and index tips together on any hand; open again, or no hand for LOST seconds, lets go at once
  const pinch = hands => {
    const g = hands.reduce((m, h) => Math.min(m, h.gap), 9);
    if (!S.held) { if (g < PINCH[0]) S.held = true; }
    else if (hands.length) { if (g > PINCH[1]) S.held = false; }
    else if (S.time - S.seen > LOST) S.held = false;
    if (!S.held && S.was_held) S.freed = S.time;
    S.was_held = S.held;
  };

  // a hand moving fast across the picture, once the tree is covered: the lights come on
  const swipe = hands => {
    const now = S.time;
    if (S.fresh) {
      for (const h of hands) {
        let best = null;
        for (const tr of S.tracks) {
          const last = tr[tr.length - 1];
          const dd = Math.hypot(h.c[0] - last[1], h.c[1] - last[2]);
          if (dd < 0.3 && (best === null || dd < best[0])) best = [dd, tr];
        }
        if (best === null) S.tracks.push([[now, h.c[0], h.c[1]]]);
        else best[1].push([now, h.c[0], h.c[1]]);
      }
    }
    S.tracks = S.tracks.map(tr => tr.filter(q => now - q[0] <= SWIPE[1])).filter(tr => tr.length);
    if (S.lit_on || S.grow < 1 || S.held || now - S.freed < SWIPE[2]) return;
    for (const tr of S.tracks) {
      const dx = tr[tr.length - 1][1] - tr[0][1], dy = tr[tr.length - 1][2] - tr[0][2];
      if (Math.abs(dx) >= SWIPE[0] && Math.abs(dx) > 1.5 * Math.abs(dy)) S.lit_on = true;
    }
  };

  // lift and tilt follow the pinch; water over the rim pours out; the level inside stays flat
  const mug = dt => {
    const safe = tiltFor(Math.min(S.fill + 0.03, 1));      // tilted this much it still holds what is left
    const e = smooth(S.lift);
    let target, speed;
    if (S.held) {
      S.lift = Math.min(1, S.lift + LIFT_SPEED * dt);
      target = S.lift >= 1 ? tiltFor(Math.max(S.fill - POUR_EPS, 0)) : safe * e;   // leans on the way over
      speed = TILT_SPEED;
    } else {
      S.lift = Math.max(0, S.lift - LIFT_SPEED * dt);       // back to the table at once, standing up as it goes
      target = Math.min(safe, S.tilt) * e;
      speed = TILT_BACK;
    }
    S.tilt += (Math.min(target, TILT_MAX) - S.tilt) * Math.min(1, dt * speed);
    const over = S.fill - fmax(S.tilt);
    const out = Math.min(POUR_MAX * dt, Math.max(0, over) * POUR_K * dt, S.fill);
    S.fill -= out;
    S.flow = out / Math.max(POUR_MAX * dt, 1e-9);
    relYAt(S.tilt);
    const lip = lipPos(S.lift);
    S.plane = lip[1] + (S.fill > 0.002 ? quantile(relY, Math.min(S.fill, 0.999)) : -99);
    return out;
  };

  const water = (dt, poured) => {
    const lp = lipPos(S.lift);
    const li = rot(S.tilt, [K * (LIP_IN[0] - LIP_L[0]), K * (LIP_IN[1] - LIP_L[1]), 0]);
    const lip = [lp[0] + li[0], lp[1] + li[1], lp[2] + li[2]];
    const across = rot(S.tilt, [0, 0, 1]);
    const out = rot(S.tilt, [-1, 0, 0]);
    S.spawn += RATE * S.flow * dt;
    const w = 0.05 + 0.10 * Math.sqrt(S.flow);              // one stream, wider when it pours faster
    const P = S.pos, V = S.vel, A = S.alive;
    while (S.spawn >= 1) {
      S.spawn -= 1;
      const i = S.next; S.next = (i + 1) % DROPS;
      const u = rand(-w, w), o = rand(0, 0.08);
      for (let k = 0; k < 3; k++) P[3 * i + k] = lip[k] + across[k] * u + out[k] * o;
      const d = [out[0] + normal() * 0.02, out[1] - 0.3 + normal() * 0.02, out[2] + normal() * 0.02];
      const l = Math.hypot(...d), sp = SPEED * rand(0.8, 1.1);
      for (let k = 0; k < 3; k++) V[3 * i + k] = d[k] / l * sp;
      A[i] = 1;
    }
    const lv = Math.max(S.level, 0.03);
    const rd = dishR(lv);
    let hits = 0;
    for (let i = 0; i < DROPS; i++) {
      if (A[i]) {
        V[3 * i + 1] -= GRAVITY * dt;
        for (let k = 0; k < 3; k++) P[3 * i + k] += V[3 * i + k] * dt;
        if (P[3 * i + 1] <= lv && Math.hypot(P[3 * i], P[3 * i + 2]) < rd) {
          if (hits < 2) { S.rip[S.rip_i] = [P[3 * i], P[3 * i + 2], 0, 1]; S.rip_i = (S.rip_i + 1) % 4; }
          hits++;
          A[i] = 0;
        }
      }
      if (P[3 * i + 1] < lv) A[i] = 0;                       // below the liquid: in it, or gone behind the rim
    }
    S.level = Math.min(LIQUID_MAX, S.level + poured * GAIN);  // what left the cup this frame reaches the dish
    for (const r of S.rip) r[2] += dt;
  };

  // ---------- drawing ----------
  const sh = {
    crystal: matShader(gl, SH.CRYSTAL_MAT_VERTEX, SH.CRYSTAL_MAT_PIXEL),
    dish: matShader(gl, SH.DISH_MAT_VERTEX, SH.DISH_MAT_PIXEL),
    drop: matShader(gl, SH.DROP_MAT_VERTEX, SH.DROP_MAT_PIXEL),
    flake: matShader(gl, SH.FLAKE_MAT_VERTEX, SH.FLAKE_MAT_PIXEL),
    light: matShader(gl, SH.LIGHT_MAT_VERTEX, SH.LIGHT_MAT_PIXEL),
    liquid: matShader(gl, SH.LIQUID_MAT_VERTEX, SH.LIQUID_MAT_PIXEL),
    mugWater: matShader(gl, SH.MUG_WATER_MAT_VERTEX, SH.MUG_WATER_MAT_PIXEL),
    paper: matShader(gl, SH.PAPER_MAT_VERTEX, SH.PAPER_MAT_PIXEL),
    mug: matShader(gl, SH.MUG_VERTEX, SH.MUG_PIXEL),
    backdrop: topShader(gl, SH.BACKDROP),
    over: topShader(gl, SH.OVER),
    star: topShader(gl, SH.STAR),
    split: topShader(gl, SH.SPLIT),
  };
  const near = { filter: 'nearest' };
  const bin = async url => new Float32Array(await (await fetch(url)).arrayBuffer());
  const [crystals, lights, treeTex, dishColor, dishNormal, flakeAtlas, mugColor, mDish, mMug, mWater] = await Promise.all([
    bin('crystals.bin'), bin('lights.bin'),
    imageTexture(gl, 'tree.png', near), imageTexture(gl, 'dish_color.png', near), imageTexture(gl, 'dish_normal.png', near),
    imageTexture(gl, 'flakes.png', near), imageTexture(gl, 'models/mug_color.jpg', { filter: 'mipmap' }),
    loadMesh('models/dish.bin'), loadMesh('models/mug.bin'), loadMesh('models/water.bin'),
  ]);
  const kinds = new Float32Array(FLAKE_INFO.grid * FLAKE_INFO.grid * 4);
  const code = { plate: 0, 'stellar plate': 0.5, dendrite: 1 };
  for (const c of FLAKE_INFO.flakes) kinds[c.cell * 4] = code[c.kind];
  const tex = {
    crystals: texture(gl, { w: INFO.cols, h: 3 * INFO.rows, data: crystals, format: 'rgba32f', filter: 'nearest' }),
    lights: texture(gl, { w: INFO.lights, h: 2, data: lights, format: 'rgba32f', filter: 'nearest' }),
    drops: texture(gl, { w: DROPS, h: 2, format: 'rgba32f', filter: 'nearest' }),
    kinds: texture(gl, { w: FLAKE_INFO.grid * FLAKE_INFO.grid, h: 1, data: kinds, format: 'rgba32f', filter: 'nearest' }),
    picture: texture(gl, { w: 1280, h: 720 }),
    cam: texture(gl, { w: 1280, h: 720 }),
  };
  const dropData = new Float32Array(DROPS * 2 * 4);
  const geo = {
    card: rectangle(gl, INFO.rect[0], INFO.rect[1]),
    cross: rectangle(gl, INFO.rect[1], INFO.rect[0]),      // card_b in TouchDesigner: a Grid SOP on yz, 8.4 deep and 6.4 high
    quad: rectangle(gl),
    dish: mesh(gl, mDish), mug: mesh(gl, mMug), water: mesh(gl, mWater),
  };
  {                                                          // the liquid: a flat disc of radius 1 (Circle SOP, 72 sides)
    const P = [0, 0, 0], index = [];
    for (let i = 0; i < 72; i++) { const a = 2 * Math.PI * i / 72; P.push(Math.cos(a), 0, Math.sin(a)); }
    for (let i = 0; i < 72; i++) index.push(0, 1 + i, 1 + (i + 1) % 72);
    geo.disc = mesh(gl, { P, N: P.map((_, i) => (i % 3 === 1 ? 1 : 0)), index });
  }
  const view = camera({ t: CAM, r: [-12, 20, 0], fov: 33, aspect: 16 / 9, near: 1, far: 200 });
  const rt = {
    render: target(gl, 1280, 720, { depth: true, msaa: 4 }),
    backdrop: target(gl, 1280, 720),
    scene: target(gl, 1280, 720),
    left: target(gl, 1280, 720),
    camScene: target(gl, 1280, 720),
    right: target(gl, 1280, 720),
  };
  const uCam = [...CAM, 0];
  const cardA = mat4.translate(0, INFO.rect[1] / 2, 0);
  const cardB = mat4.mul(cardA, mat4.rotY(90));

  return (now, dt) => {
    S.time += dt;
    const hands = readHands();
    if (hands.length) S.seen = S.time;
    pinch(hands);
    const poured = mug(dt);
    water(dt, poured);
    const drink = ABSORB * S.level * dt;                    // the card drinks the liquid
    S.level -= drink;
    S.soak += drink;
    S.grow = Math.min(1, S.soak / FULL);
    S.wet = S.level + (TREE_H + 0.4) * Math.min(1, S.soak / (0.18 * FULL)) ** 0.7;
    swipe(hands);
    if (S.lit_on) S.lit = Math.min(1, S.lit + dt / LIGHTS_IN);
    S.star = Math.min(1, S.lit * 2);                        // the star lights up with the lights, full in the first second

    for (let i = 0; i < DROPS; i++) {
      const a = 4 * i, b = 4 * (DROPS + i);
      dropData[a] = S.pos[3 * i]; dropData[a + 1] = S.pos[3 * i + 1]; dropData[a + 2] = S.pos[3 * i + 2]; dropData[a + 3] = S.alive[i];
      dropData[b] = S.vel[3 * i]; dropData[b + 1] = S.vel[3 * i + 1]; dropData[b + 2] = S.vel[3 * i + 2]; dropData[b + 3] = 0;
    }
    upload(tex.drops, dropData);

    // the cup: around its lip, turned by the tilt, then the pour direction, moved to where the lip is
    const lip = lipPos(S.lift);
    const mugWorld = mat4.mul(mat4.translate(...lip), mat4.mul(mat4.rotY(YAW), mat4.mul(mat4.rotZ(S.tilt),
      mat4.mul(mat4.scale(K), mat4.translate(-LIP_L[0], -LIP_L[1], -LIP_L[2])))));

    begin(gl, rt.render, [0, 0, 0, 0]);
    const opt = { cam: view };
    const glass = { cam: view, blend: 'premult', depthWrite: false };
    draw(sh.flake, geo.quad, { ...glass, instances: FLAKES, uniforms: { uFlakes: [now, FLAKE_INFO.count, 18, 0.95],
      uScreen: [1280, 720, 0, 0], uKinds: [0.9, 2, 2, 4.5], sInfo: tex.kinds, sAtlas: flakeAtlas } });
    draw(sh.mug, geo.mug, { ...opt, world: mugWorld, uniforms: { sColor: mugColor, uCam,
      uKey: [...KEY, MUG_LOOK.key], uFill: [...FILL_LIGHT, MUG_LOOK.fill], uRoom: [MUG_LOOK.room, MUG_LOOK.around, MUG_LOOK.rough, MUG_LOOK.shine],
      uSheen: [MUG_LOOK.sheen, ...MUG_LOOK.tint] } });
    const paper = { sTree: treeTex, uWet: [S.wet, S.level, S.grow, 0], uLight: [...KEY, 0.5], uDry: [0.66, 0.45, 0.24, 1], uDamp: [0.34, 0.19, 0.1, 1] };
    draw(sh.paper, geo.card, { ...opt, world: cardA, uniforms: paper });
    draw(sh.paper, geo.cross, { ...opt, world: cardB, uniforms: paper });
    draw(sh.dish, geo.dish, { ...opt, uniforms: { sColor: dishColor, sNormal: dishNormal, uCam, uLight: [...KEY, 0.42], uGlaze: [1, 0.35, 0.22, 0.4] } });
    draw(sh.crystal, geo.quad, { cam: view, blend: 'premult', instances: INFO.needles, uniforms: { sData: tex.crystals,
      uGrow: [S.grow, INFO.rows, 1, 1], uCam, uLight: [...KEY, 0.5], uGreen0: [0.1, 0.2, 0.12, 1], uGreen1: [0.17, 0.31, 0.19, 1],
      uGreen2: [0.29, 0.43, 0.27, 1], uLook: [0.92, 0, 0, 0] } });
    if (S.level > 0.01) {
      const r = dishR(S.level);
      draw(sh.liquid, geo.disc, { ...glass, world: mat4.mul(mat4.translate(0, S.level + 0.002, 0), mat4.scale(r, 1, r)),
        uniforms: { uCam, uRip0: S.rip[0], uRip1: S.rip[1], uRip2: S.rip[2], uRip3: S.rip[3], uSky: [0.99, 0.8924, 0.741, 0.75] } });
    }
    draw(sh.light, geo.quad, { ...glass, instances: INFO.lights, uniforms: { sLights: tex.lights,
      uLights: [0.55 + 0.42 * S.lit, now, 0.4, 1.4], uCam, uWarm: [1, 0.7, 0.35, 1] } });
    if (S.fill > 0.002) draw(sh.mugWater, geo.water, { ...glass, world: mugWorld, uniforms: { uWater: [S.plane, now, 0, 0], uCam } });
    draw(sh.drop, geo.quad, { ...glass, instances: DROPS, uniforms: { sDrops: tex.drops, uDrop: [0.07, 0.012, 0, 0], uCam } });
    end(gl, rt.render);

    pass(sh.backdrop, rt.backdrop, [tex.picture], { uTop: [0.99, 0.92, 0.78, 1], uBottom: [0.97, 0.77, 0.8, 1],
      uShadow: [528.951, 186.565, 169.377, 46.442], uShadow2: [876.243, 115.309, 194.868, 53.4315], uUse: [0, 1 - S.lift, 0, 0] });
    pass(sh.over, rt.scene, [rt.render, rt.backdrop]);
    if (pg.tracker.ready) upload(tex.cam, pg.tracker.mirror);
    pass(sh.over, rt.camScene, [rt.render, tex.cam]);       // the toy over your camera (mirrored, like the plugin)
    const star = { uStar: [521.29, 564.791, S.star, 60.0899], uTime: [now, 0, 0, 0] };
    pass(sh.star, rt.left, [rt.scene], star);
    pass(sh.star, rt.right, [rt.camScene], star);
    pass(sh.split, null, [rt.left, rt.right]);
  };
});
