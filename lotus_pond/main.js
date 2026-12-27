// The lotus pond (lotus_pond.toe). The picture is water and you are mirrored in it. Your fingers make small waves; keep a finger tip
// still for a moment, or push it at the screen, and a lotus rises there. Touch a lotus and its temple bell or wooden fish sounds.
// A mouse or a touch screen does the same. Key 1 empties the pond. sounds.js has the bells, the shaders are the ones of the
// TouchDesigner version.
import { Page } from '../lib/page.js';
import { topShader, matShader, pass, draw, mesh, texture, upload, imageTexture, target, begin, end, camera, loadMesh, makeBlur, clamp } from '../lib/gl.js';
import { Bells, VOICES, FILES } from './sounds.js';
import * as SH from './shaders.js';

const W = 1280, H = 720;
const MOST = 9;               // how many plants the pond holds; one more and the oldest closes and goes under
const STILL = 0.28;           // seconds a finger tip stays in one place before it counts as touching the water
const AWAY = 0.09;            // how far the finger moves (in picture widths) before it can call up the next plant
const PUSH = 1.10;            // a hand that comes this much closer in a fifth of a second is a push at the screen
const RING = 2.4;             // seconds a touched lotus keeps shining
const WAVES = 1.0;            // how strong the waves are
const ORDER = ['flower', 'leaf', 'flower', 'bud', 'flower', 'seeds', 'leaf', 'flower'];       // what rises, one after the other
const RISE = 3.4;             // seconds a plant takes to come up
const OPEN = { flower: 8.5, leaf: 6.5, seeds: 1.0, bud: 1.0 };      // seconds it takes to open
const SINK = 3.2;             // seconds it takes to close, and again to go under
// No two neighbours look the same: size, how far it opens (1 = wide open), colour (0 the pink of the scan, 1 the deepest pink), how
// broad the petals are, how long, how far the tips bend down (below 0: up)
const LOOKS = {
  flower: [[1.16, 1.00, 0.00, 1.00, 1.00, 0.00], [0.96, 0.50, 0.90, 1.12, 1.00, -0.10], [1.12, 0.80, 0.65, 1.22, 0.98, -0.24], [0.78, 1.00, 0.45, 0.82, 0.96, 0.32],
    [1.14, 0.60, 0.10, 1.04, 1.06, 0.00], [0.90, 0.92, 1.00, 0.92, 1.00, 0.18], [0.88, 0.46, 0.85, 1.05, 1.00, 0.10]],
  // size, open, colour (below 0 younger, above 0 deeper green), how long, 1, how much the edge stands up
  leaf: [[0.70, 1, 0.45, 1.00, 1, 0.03], [0.46, 1, -0.80, 0.94, 1, 0.20], [0.82, 1, 0.90, 1.06, 1, 0.00], [0.58, 1, 0.0, 0.90, 1, 0.12]],
  seeds: [[1.12, 1, 0.0, 1, 1, 0], [0.92, 1, 0.8, 1, 1, 0], [1.22, 1, -0.7, 1, 1, 0]],
  bud: [[1.02, 0, 0.45, 1, 1, 0], [0.84, 0, 0.85, 1, 1, 0], [0.94, 0, 0.65, 1, 1, 0]],
};
const REACH = { flower: [0.42, 0.84, 0.72], leaf: [0.0, 1.25, 0.95], seeds: [0.55, 0.46, 0.62], bud: [0.55, 0.42, 0.66] };     // where you can touch it: height of its middle, half width, half height (times its size)
const KIND = { flower: 0, bud: 0, leaf: 1, seeds: 2 };
const TILT = { flower: 0.34, bud: 0.26, seeds: 0.22, leaf: 0.06 };
const DEEP = { flower: 1.45, bud: 1.45, leaf: 0.95, seeds: 1.25 }, BASE = { flower: 0.02, bud: -0.10, leaf: 0.05, seeds: 0.10 };
const LOOK = { own: 0.42, edge: 0.30, sound: 1.0, through: 0.55, bend: 0.070, waves: 0.62, air: 0.95, mirror: 0.55 };

// the same camera as in the shaders
const DOWN = 50 * Math.PI / 180, FAR = 17.4, WIDE = 0.287, ASPECT = 0.5625, SIN = Math.sin(DOWN), COS = Math.cos(DOWN);

const page = new Page({
  title: 'Lotus pond',
  about: 'The screen is a pond and you are mirrored in the water. Touch the water and a lotus slowly rises. Touch the lotus and it rings like a temple bell.',
  how: ['Move your fingers in front of the camera and small waves follow them.',
    'Hold a fingertip still for a moment, or push it toward the screen, and a lotus rises there. It can be a flower, a leaf, a bud or a seed head.',
    'Touch a lotus to hear it. Flowers and leaves ring like bells, buds and seed heads knock like a wooden fish.',
    'You can also click with a mouse or tap a touch screen.', 'Press 1 to clear the pond. Turn your sound on for this one.'],
  track: { hands: true, numHands: 2 },
  credits: 'Lotus: "CC0 Indian Lotus, Nelumbo nucifera" by ffish.asia / floraZia.com (Sketchfab), CC0, changed: made lighter, every petal can move and close to a bud, edges softer, other sizes and colours. '
    + 'Sounds from freesound.org, cut, cleaned and tuned: "Buddhist bell 01" by miduno (https://freesound.org/s/671260/) and "Tiny Hand Bell Ding" by tosha73 (https://freesound.org/s/862762/), CC BY 4.0; "Singing Bowl - Single Strike with Fade-Out" by Fumbananana420, '
    + '"TIBETAN BOWL - 5" by SamuelGremaud, "Tingsha Cymbal" by steffcaffrey, "Temple Blocks (5pcs) - Hard Wood Mallets" by sazanami12 and "Mokugyo" by jonopodmore, CC0. '
    + 'Hand tracking: MediaPipe by Google, Apache 2.0.',
});

let seed = 8;
function rnd() {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const ease = v => { const x = clamp(v); return x * x * x * (x * (x * 6 - 15) + 10); };

// a place in the picture (0..1, y down) on the water
function toWater(x, y) {
  const a = (x * 2 - 1) * WIDE, b = (1 - y * 2) * WIDE * ASPECT, dy = -SIN + b * COS, dz = -COS - b * SIN, t = -FAR * SIN / dy;
  return [a * t, FAR * COS + dz * t];
}
// a place in the pond in the picture (0..1, y down), and how large one unit is there
function toPicture(x, y, z) {
  const q1 = y - FAR * SIN, q2 = z - FAR * COS, deep = -q1 * SIN - q2 * COS, b = q1 * COS - q2 * SIN;
  return [0.5 + x / deep / WIDE / 2, 0.5 - b / deep / WIDE / ASPECT / 2, 1 / deep / WIDE / 2];
}

page.run(async pg => {
  const { gl, tracker, canvas } = pg;
  const [flower, leaf, pod, petals, points] = await Promise.all([loadMesh('flower.bin'), loadMesh('leaf.bin'), loadMesh('pod.bin'),
    fetch('petals.bin').then(r => r.arrayBuffer()), imageTexture(gl, 'points.png', { filter: 'nearest' }), ...FILES.map(n => pg.sound.load(n, 'sounds/' + n + '.m4a'))]);
  const bells = new Bells(pg.sound);

  const S = { time: 0, seen: -1, hands: [], plants: [], drops: [], many: [0, 0, 0], turn: 0, pointers: new Map(), pass: 0, owe: 0, count: { rise: 0, ring: 0 },
    items: new Float32Array(12 * 12 * 4), touches: new Float32Array(24 * 4), pushing: 0 };
  pg.state = S;

  // ---------- your hands ----------
  function read() {
    if (tracker.frame === S.seen) return null;
    S.seen = tracker.frame;
    upload(tex.cam, tracker.mirror);
    return tracker.hands.filter(q => q.landmarks.length >= 21).map(q => {
      const p = q.landmarks.map(a => [a.x, a.y * ASPECT]);
      const palm = (dist(p[0], p[5]) + dist(p[0], p[9]) + dist(p[0], p[13]) + dist(p[0], p[17]) + dist(p[5], p[17])) / 5;
      const up = [5, 9, 13, 17].map(a => dist(p[a + 3], p[0]) > 1.15 * dist(p[a + 1], p[0]));
      return { tips: [p[8], p[4], p[12], p[16], p[20]], up: [up[0], up.filter(Boolean).length >= 3, up[1], up[2], up[3]], palm: Math.max(palm, 1e-3), at: p[9] };
    });
  }

  // follows each hand from picture to picture, so its finger tips move smoothly between two looks of the camera
  function follow(dt) {
    const found = read();
    if (found) {
      const left = [...S.hands];
      for (const n of found) {
        let near = null;
        for (const h of left) if (!near || dist(h.at, n.at) < dist(near.at, n.at)) near = h;
        if (near && dist(near.at, n.at) < 0.22) {
          left.splice(left.indexOf(near), 1);
          Object.assign(near, { goal: n.tips, up: n.up, at: n.at, gone: 0 });
          near.palms = [...near.palms.filter(q => S.time - q[0] < 0.22), [S.time, n.palm]];
        } else {
          S.hands.push({ goal: n.tips, tips: n.tips.map(q => [...q]), speed: n.tips.map(() => [0, 0]), up: n.up, at: n.at, gone: 0, palms: [[S.time, n.palm]],
            still: 0, last: null, rest: 0, age: 0, home: [...n.tips[0]] });
        }
      }
      for (const h of left) h.gone += 1e-6;
    }
    const k = 1 - Math.exp(-dt * 16), s = Math.min(1, dt * 20);
    for (const h of S.hands) {
      if (h.gone > 0) h.gone += dt;
      h.tips.forEach((q, i) => {
        for (let c = 0; c < 2; c++) {
          const step = (h.goal[i][c] - q[c]) * k;
          q[c] += step;
          h.speed[i][c] += (step / Math.max(dt, 1e-3) - h.speed[i][c]) * s;
        }
      });
      h.age += dt;
      h.rest = Math.max(0, h.rest - dt);
    }
    S.hands = S.hands.filter(h => h.gone < 0.35);
  }

  // ---------- the water ----------
  // something falls on the water: a few rings, one inside the other
  function drop(x, z, wide = 0.16, strong = 1, beats = 2.2) { S.drops.push({ x, z, wide, strong, age: 0, beats }); }

  function water(dt) {
    const out = [];
    for (const h of S.hands) for (let k = 0; k < 5; k++) {
      if (!h.up[k]) continue;
      const x = h.tips[k][0], y = h.tips[k][1] / ASPECT;
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) continue;
      const v = Math.hypot(...h.speed[k]);
      let strong = Math.min(1, v / 0.7) * (k ? 0.0016 : 0.0042);
      if (!k) strong += 0.0008 * Math.sin(S.time * 9) * Math.max(0, 1 - v * 6);          // a finger that rests in the water still trembles a little
      if (Math.abs(strong) > 1e-4) out.push([...toWater(x, y), 0.23, -strong * WAVES]);
    }
    for (const d of S.drops) {
      d.age += dt;
      out.push([d.x, d.z, d.wide, -d.strong * Math.sin(d.age * 2 * Math.PI * d.beats) * Math.exp(-d.age * 3.6) * 0.030 * WAVES]);
    }
    S.drops = S.drops.filter(d => d.age < 1.3).slice(-12);
    S.pushing = Math.min(24, out.length);
    S.touches.fill(0);
    for (let i = 0; i < S.pushing; i++) S.touches.set(out[i], i * 4);
  }

  // ---------- the plants ----------
  // a lotus rises from the water at this place in the picture
  function rise(x, y, kind = null) {
    kind ||= ORDER[S.turn++ % ORDER.length];
    const here = S.plants.filter(p => !p.going);
    if (here.length >= MOST) here[0].going = true;
    const [wx, wz] = toWater(x, y), voices = VOICES[kind].map((_, i) => i), n = S.count[kind] || 0;
    let free = voices.filter(i => !here.some(p => p.kind === kind && p.voice === i));
    if (!free.length) free = voices;
    S.count[kind] = n + 1;
    const voice = free[n < voices.length ? 0 : Math.floor(rnd() * free.length)], look = LOOKS[kind][n % LOOKS[kind].length], tilt = TILT[kind];
    const p = { kind, x: wx, z: wz, look, size: look[0] * (0.95 + 0.10 * rnd()), turn: rnd() * 6.283, up: 0, open: 0, light: 0, going: false, inside: true, out: 0,
      voice, lean: [(rnd() - 0.5) * tilt, (rnd() - 0.5) * tilt], own: rnd(), seen: false };
    S.plants.push(p);
    drop(wx, wz, 0.32, 0.26);
    S.count.rise++;
    return p;
  }

  // is this place in the picture on the plant? below 1 it is
  function reach(p, x, y) {
    const [up, w, h] = REACH[p.kind], [cx, cy, unit] = toPicture(p.x, up * p.size, p.z), k = p.size * unit * (0.35 + 0.65 * p.up);
    return Math.hypot((x - cx) / (w * k), (y - cy) * ASPECT / (h * k));
  }
  function on(x, y) {
    let best = null, q = 1;
    for (const p of S.plants) if (!p.going) { const r = reach(p, x, y); if (r < q) { q = r; best = p; } }
    return best;
  }

  // the plant is touched: its bell sounds, it shines, and rings run over the water around it
  function ring(p) {
    p.light = 1;
    bells.play(p.kind, p.voice, toPicture(p.x, 0, p.z)[0] * 2 - 1);
    drop(p.x, p.z, 0.34 * p.size, 0.24);
    S.count.ring++;
  }

  // one touch on the picture: a lotus there rings, free water lets a new one rise
  function touch(x, y) {
    const p = on(x, y);
    if (p) {
      if (p.up > 0.5) { ring(p); p.inside = true; }
      return p;
    }
    if (S.plants.some(q => !q.going && reach(q, x, y) < 1.45)) { drop(...toWater(x, y), 0.16, 0.5); return null; }          // too close to another one: only the water moves
    return rise(x, y);
  }

  function clear() {
    for (const p of S.plants) p.going = true;
    S.turn = 0;
  }

  function touches(dt) {
    const inside = new Set();
    for (const h of S.hands) {
      if (h.gone > 0) continue;
      h.tips.forEach((q, k) => { if (h.up[k]) inside.add(on(q[0], q[1] / ASPECT)); });
      if (!h.up[0]) { h.still = 0; continue; }
      const tip = h.tips[0], v = Math.hypot(...h.speed[0]), x = tip[0], y = tip[1] / ASPECT;
      if (!(x > 0.02 && x < 0.98 && y > 0.03 && y < 0.97)) { h.still = 0; continue; }
      if (dist(tip, h.home) > 0.014) { h.home = [...tip]; h.still = 0; } else h.still += dt;
      const grown = h.palms[h.palms.length - 1][1] / Math.min(...h.palms.map(q => q[1]));
      const push = grown > PUSH && v < 0.55 && h.age > 0.3, far = !h.last || dist(tip, h.last) > AWAY;
      if (h.rest <= 0 && (push || (h.still > STILL && far))) {
        if (push || !on(x, y)) touch(x, y);
        h.last = [...tip]; h.rest = 0.55; h.still = 0;
        h.palms = h.palms.slice(-1);
      }
    }
    for (const q of S.pointers.values()) inside.add(on(...q));
    for (const p of S.plants) {
      if (inside.has(p)) {
        if (!p.inside && p.up > 0.6 && !p.going) ring(p);
        p.inside = true; p.out = 0;
      } else {
        p.out += dt;
        if (p.out > 0.16) p.inside = false;
      }
    }
  }

  // a mouse or a touch screen does the same
  const place = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', e => {
    if (!pg.running || e.button) return;
    const q = place(e), p = touch(...q);
    if (p) p.inside = true;
    S.pointers.set(e.pointerId, q);
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* a pointer that has already gone */ }
  });
  canvas.addEventListener('pointermove', e => {
    const was = S.pointers.get(e.pointerId), q = place(e);
    if (!was || dist(q, was) <= 0.004) return;
    drop(...toWater(...q), 0.15, 0.10);
    S.pointers.set(e.pointerId, q);
  });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, e => S.pointers.delete(e.pointerId));
  pg.onKey = key => { if (pg.running && key === '1') clear(); };
  Object.assign(pg, { rise, clear, touch });

  function grow(dt) {
    for (const p of S.plants) {
      if (p.going) {
        p.open = Math.max(0, p.open - dt / SINK);
        if (p.open < 0.35 || p.kind === 'bud' || p.kind === 'seeds') p.up = Math.max(0, p.up - dt / SINK);
      } else {
        p.up = Math.min(1, p.up + dt / RISE);
        if (p.up > 0.62) p.open = Math.min(1, p.open + dt / OPEN[p.kind]);
        if (p.up > 0.36 && !p.seen) { p.seen = true; drop(p.x, p.z, 0.36, 0.12); }        // it comes through the surface
      }
      p.light = Math.max(0, p.light - dt / RING);
    }
    S.plants = S.plants.filter(p => !(p.going && p.up <= 0));
    const a = S.items, n = [0, 0, 0], t = S.time;
    a.fill(0);
    for (const p of S.plants) {
      const k = KIND[p.kind], i = n[k];
      if (i >= 12) continue;
      const u = ease(p.up), o = p.open ** 2 * (3 - 2 * p.open), [, goal, tint, wide, tall, droop] = p.look, sway = Math.sin(t * 0.55 + p.own * 6.3), nod = Math.sin(t * 0.43 + p.own * 17);
      const row = r => ((k * 4 + r) * 12 + i) * 4;
      a.set([p.x, p.z, p.size * (0.40 + 0.60 * u), p.turn + 0.03 * sway - 0.6 * (1 - 0.5 * u - 0.5 * o)], row(0));
      a.set([BASE[p.kind] - DEEP[p.kind] * p.size * (1 - u), goal * o, p.light ** 1.6, p.own], row(1));
      a.set([p.lean[0] + 0.018 * sway, p.lean[1] + 0.014 * nod, tint, wide], row(2));
      a.set([droop, tall, 0, t], row(3));
      n[k]++;
    }
    S.many = n;
  }

  // ---------- the picture ----------
  const smoothFloat = gl.getExtension('OES_texture_float_linear') && gl.getExtension('EXT_color_buffer_float');
  const wave = () => target(gl, 448, 298, { format: smoothFloat ? 'rgba32f' : 'rgba16f' }), half = { format: 'rgba16f' };
  const tex = {
    cam: texture(gl, { w: 2, h: 2, data: new Uint8Array(16), wrap: 'mirror' }),
    items: texture(gl, { w: 12, h: 12, format: 'rgba32f', filter: 'nearest', data: S.items }), touches: texture(gl, { w: 24, h: 1, format: 'rgba32f', filter: 'nearest', data: S.touches }),
    petals: texture(gl, { w: 256, h: 351, format: 'rgba16f', filter: 'nearest', data: new Uint16Array(petals) }),
  };
  const sh = { water: topShader(gl, SH.WATER), lotus: matShader(gl, SH.ITEM_VERTEX, SH.ITEM_PIXEL, { colorBuffers: 2 }), mirror: matShader(gl, SH.ITEM_VERTEX, SH.ITEM_PIXEL),
    light: topShader(gl, SH.LIGHT), compose: topShader(gl, SH.COMPOSE) };
  const rt = { water: [wave(), wave()], lotus: target(gl, W, H, { ...half, depth: true, msaa: 4, buffers: 2, wrap: 'mirror' }), mirror: target(gl, W, H, { ...half, depth: true, msaa: 2, wrap: 'mirror' }),
    light: target(gl, 320, 180, half) };
  const glowNear = makeBlur(gl, 320, 180, { preshrink: 0, ...half }), glowWide = makeBlur(gl, 320, 180, { preshrink: 1, ...half });
  const models = [flower, leaf, pod].map(m => mesh(gl, m));
  const view = camera({ t: [0, FAR * SIN, FAR * COS], r: [-50, 0, 0], fov: 2 * Math.atan(WIDE * ASPECT) * 180 / Math.PI, near: 5, far: 40 });
  const uLight = [LOOK.own, LOOK.edge, LOOK.sound, LOOK.through];

  function plants(shader, out, mirrored) {
    begin(gl, out, [0, 0, 0, 0]);
    models.forEach((m, i) => {
      if (S.many[i]) draw(shader, m, { cam: view, blend: 'premult', instances: S.many[i],
        uniforms: { sPoints: points, sItems: tex.items, sWater: rt.water[0], sPetals: tex.petals, uMirror: [mirrored, 0, 0, 0], uLight } });
    });
    end(gl, out);
  }

  // the water takes 180 steps a second, whatever the screen does
  function waves(dt) {
    S.owe += Math.abs(dt * 60 - 1) < 0.1 ? 3 : dt * 180;
    let n = Math.min(9, Math.floor(S.owe + 1e-6));
    S.owe = Math.min(1, S.owe - n);
    for (; n > 0; n--) {
      pass(sh.water, rt.water[1], [rt.water[0], tex.touches], { uCount: [S.pushing, 0, 0, 0], uTDPass: S.pass });
      rt.water.reverse();
      S.pass = (S.pass + 1) % 3;
    }
  }

  const paint = pg.paint = () => {
    upload(tex.items, S.items);
    plants(sh.lotus, rt.lotus, 0);
    plants(sh.mirror, rt.mirror, 1);
    pass(sh.light, rt.light, [rt.lotus.extra[0]]);
    pass(sh.compose, null, [tex.cam, rt.water[0], rt.lotus, rt.mirror, glowNear.run(rt.light, 5.33), glowWide.run(rt.light, 15.33)],
      { uTime: [S.time % 3600, 0, 0, 0], uLook: [LOOK.bend, LOOK.waves, LOOK.air, LOOK.mirror] });
  };

  S.many = [1, 1, 1];                                              // one hidden picture, so the first real one is not late
  waves(1 / 60);
  paint();
  S.many = [0, 0, 0];

  return (now, frameTime) => {
    const dt = clamp(frameTime, 0, 0.05);
    S.time += dt;
    follow(dt);
    touches(dt);
    water(dt);
    grow(dt);
    upload(tex.touches, S.touches);
    waves(dt);
    paint();
  };
});
