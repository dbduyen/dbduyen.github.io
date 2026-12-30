// The water ring toss game. Pinching thumb and index together presses a button: a hand on the left of the picture
// presses the left button, on the right the right one. Each press pumps a jet of water up from that side; the rings
// tumble, sink slowly and can land on the two pegs. A press beeps like the key of an old phone. Everything is written into a small texture the game shader draws.
import { Page } from '../lib/page.js';
import { topShader, pass, texture, upload, imageTexture, target, makeBlur, normal, poisson, shuffle } from '../lib/gl.js';
import { GAME, MIST } from './shaders.js';

const LOOK = { case: 0.45, water: 1.0, gloss: 1.0, bubble: 1.0, glow: 0.12, glow_cam: 0.04 };
const PINCH = [0.32, 0.48];   // thumb tip to index tip, in palm lengths: pinched below the first, open again above the second
const W = 680.0, H = 222.0;   // inside of the water tank, pixels (same as TANK in "game")
const RINGS = 14;
const R = 17.0;               // ring radius, pixels
const SINK = 44.0;            // rings sink slowly through the water
const DRAG = 2.2;             // water slows everything down (per second)
const PUMP = 3800.0;          // push of one press in the jet right above the nozzle
const SWIRL = 0.42;           // the swirl a press sets off in its half of the tank, part of PUMP
const FLAT = 1.0;             // how fast a sinking ring turns flat (per second)
const FORCE = [0.6, 1.15];    // push of a slow squeeze and of a quick snap, part of PUMP
const FLOOR = 0.8;            // the swirl between the jet and the wall, part of PUMP
const BEEP = 0.5;             // how loud a pressed button beeps
const PUMP_LONG = 0.9;        // seconds one press keeps pushing
const NOZZLE = [0.2, 0.8];    // the two jets at the bottom, part of the tank width
const LEAN = 0.2;             // how much a jet leans toward the middle as it rises
const EDDY = 0.24;            // middle of the big swirl, from the nozzle toward the middle, part of the tank width
const PEGS = [0.37, 0.63];    // the two pegs, part of the tank width
const PEG_TOP = 0.6;          // peg height, part of the tank height
const HOOK = 0.72;            // a ring slides onto a peg only when lying this flat
const TUBE = 6.0;             // ring thickness
const PEG_R = 3.2;            // peg radius
const HOLE = R - TUBE / 2 - PEG_R;
const MAX_TILT = 1.0;         // radians: steepest a ring can hang on a peg
const WIN_RESET = 4.0;        // seconds after all rings are on the pegs before they all fall off again
const BUBBLES = 64;
const TANK_FISH = 7;
const FISH_TILES = 11;
const FISH_LEN = [54.0, 76.0];
const FLOATERS = 6;
const LANES = [[24.0, 214.0], [1066.0, 1256.0]];
const SEA_FISH = 5;

const rand = (a, b) => a + Math.random() * (b - a);
const choice = a => a[Math.floor(Math.random() * a.length)];
const sign = (v, s) => (s >= 0 ? Math.abs(v) : -Math.abs(v));

const page = new Page({
  title: 'Water Ring Toss',
  about: 'A handheld water ring toss toy from the 90s, in Aqua Splash blue. Pump water to throw the rings onto the pegs.',
  how: [
    'Pinch your thumb and index finger together to press a button.',
    'Your hand on the left side of the picture presses the left button; your hand on the right presses the right one.',
    'Each press shoots a jet of water. Try to land all 14 rings on the two pegs.',
  ],
  track: { hands: true, numHands: 2 },
  credits: 'Pictures from Pixabay (Pixabay Content License): sea 8959736, aquarium fish 284551, school of fish 2817329, rainbow colours 5324147, dolphins 906175, fish 1331812, 1331813, 1331807, 1331816, 1332205, 1332198, 9202567, 159645, 2027751, 5567484, splash 6668699. Button beep: "celular click" by milton. (https://freesound.org/s/244437/), CC0.',
});

page.run(async pg => {
  const gl = pg.gl;
  const sh = { game: topShader(gl, GAME), mist: topShader(gl, MIST) };
  const tex = {
    atlas: await imageTexture(gl, 'atlas.webp'),
    cam: texture(gl, { w: 1280, h: 720 }),
    data: texture(gl, { w: 64, h: 8, format: 'rgba32f', filter: 'nearest' }),
  };
  const rtGame = target(gl, 1280, 720);
  const blur = makeBlur(gl, 1280, 720, { preshrink: 1 });

  await pg.sound.load('key', 'key.flac');
  const S = { time: 0, hands: [], handFrame: -1, pinch: new Map(), pinched: [false, false], press_t: [-9, -9], force: [1, 1],
    win_t: null, bubbles: [], seg: new Map(), data: new Float32Array(8 * 64 * 4) };

  const scatter = () => {
    S.pos = Array.from({ length: RINGS }, () => [rand(R * 2, W - R * 2), rand(R, H * 0.3)]);
    S.vel = Array.from({ length: RINGS }, () => [0, 0]);
    S.n = Array.from({ length: RINGS }, () => {                       // each ring's axis (3D, y up, z toward you)
      const v = [normal(), normal(), normal()];
      const l = Math.hypot(...v);
      return v.map(x => x / l);
    });
    S.w = Array.from({ length: RINGS }, () => [normal() * 0.5, normal() * 0.5, normal() * 0.5]);   // tumbling
    S.col = Array.from({ length: RINGS }, (_, i) => i % 6);
    S.hook = new Array(RINGS).fill(-1);
    S.seg = new Map();
  };

  const readHands = () => {
    if (pg.tracker.frame === S.handFrame) return S.hands;
    S.handFrame = pg.tracker.frame;
    S.hands = pg.tracker.hands.filter(h => h.landmarks.length >= 21).map(h => {
      const p = h.landmarks.map(q => [q.x, q.y]);
      const palm = Math.max(Math.hypot(p[0][0] - p[9][0], p[0][1] - p[9][1]), 1e-3);
      const gap = Math.hypot(p[4][0] - p[8][0], p[4][1] - p[8][1]) / palm;
      const mid = [(p[4][0] + p[8][0]) / 2, (p[4][1] + p[8][1]) / 2];
      return { id: h.id, at: mid, gap, side: mid[0] < 0.5 ? 0 : 1 };
    });
    return S.hands;
  };

  const spray = side => {
    const x0 = NOZZLE[side] * W;
    for (let i = 0; i < 26; i++) {
      if (S.bubbles.length >= BUBBLES) S.bubbles.shift();
      S.bubbles.push({ x: x0 + rand(-10, 10), y: rand(2, 14), r: rand(1.5, 5.5), vy: rand(160, 380),
        vx: rand(-30, 30) + (side === 0 ? 55 : -55), ph: rand(0, 6.3) });
    }
  };
  const press = hands => {
    // a pinch on a side presses that side's button once; a quick snap pushes harder than a slow squeeze. Every hand presses for
    // itself, so two people can play on one side.
    S.pinched = [false, false];
    for (const { id, gap, side } of hands) {
      let q = S.pinch.get(id);
      if (!q || q.side !== side) S.pinch.set(id, q = { side, on: false, open: q ? q.open : S.time });
      q.seen = S.time;
      if (gap > PINCH[1]) q.open = S.time;
      if (!q.on && gap < PINCH[0]) {
        q.on = true;
        S.press_t[side] = S.time;
        const took = S.time - q.open;
        S.force[side] = FORCE[1] - (FORCE[1] - FORCE[0]) * Math.min(1, Math.max(0, (took - 0.08) / 0.45));
        spray(side);
        pg.sound.play('key', { gain: BEEP, pan: side ? 0.35 : -0.35 });
      } else if (q.on && gap > PINCH[1]) q.on = false;
      if (q.on) S.pinched[side] = true;
    }
    for (const [id, q] of S.pinch) if (S.time - q.seen > 0.6) S.pinch.delete(id);
  };
  const jet = side => {
    const k = S.time - S.press_t[side];
    if (k < 0 || k > PUMP_LONG) return 0;
    return S.force[side] * Math.min(1, k / 0.04) * Math.exp(-k / 0.3);
  };
  const stream = dt => {
    // while a jet pushes, a stream of small bubbles shoots up along it, so you see where the water goes
    for (const side of [0, 1]) {
      const J = jet(side);
      if (J < 0.12) continue;
      const x0 = NOZZLE[side] * W;
      for (let i = poisson(170 * J * dt); i > 0; i--) {
        if (S.bubbles.length >= BUBBLES) S.bubbles.shift();
        S.bubbles.push({ x: x0 + rand(-8, 8), y: rand(2, 10), r: rand(1.2, 4.0), vy: rand(220, 420) * J,
          vx: (side === 0 ? 65 : -65) * J + rand(-25, 25), ph: rand(0, 6.3) });
      }
    }
  };
  const jets = pos => {
    // one press = a burst of water from that side's nozzle: a jet leaning toward the middle, and a swirl in that half
    const acc = pos.map(() => [0, 0]);
    for (const side of [0, 1]) {
      const J = jet(side);
      if (J <= 0) continue;
      const s = side === 0 ? 1 : -1;
      const x0 = NOZZLE[side] * W;
      const cx = x0 + s * EDDY * W, cy = 0.5 * H;
      const edge = NOZZLE[0] * W;
      pos.forEach((p, i) => {
        const y = Math.max(p[1], 0);
        const xc = x0 + s * LEAN * y;
        const sig = 26 + 0.3 * y;
        const f = PUMP * J * Math.exp(-y / (0.8 * H)) * Math.exp(-((p[0] - xc) ** 2) / (2 * sig ** 2));
        acc[i][1] += f;
        acc[i][0] += f * (s * LEAN + 0.5 * (p[0] - xc) / sig);
        let rx = p[0] - cx, ry = p[1] - cy;
        let r = Math.hypot(rx, ry) + 1e-3;
        const k = PUMP * SWIRL * J * Math.exp(-r / (0.35 * W));
        acc[i][0] += k * s * ry / r;
        acc[i][1] += k * -s * rx / r;
        // the water between the jet and the wall turns the other way
        rx = p[0] - (x0 - s * 0.5 * edge); ry = p[1] - cy;
        r = Math.hypot(rx, ry) + 1e-3;
        const k2 = PUMP * FLOOR * J * Math.exp(-r / (0.6 * edge)) * ((p[0] - x0) * s < 0 ? 1 : 0);
        acc[i][0] += k2 * -s * ry / r;
        acc[i][1] += k2 * s * rx / r;
        const ch = (f + k + k2) * 0.25;                               // churning water
        acc[i][0] += normal() * ch;
        acc[i][1] += normal() * ch;
      });
    }
    return acc;
  };

  // ---------- fish ----------
  const freeTile = () => {
    const used = new Set([...(S.fish || []).map(f => f.tile), ...(S.floaters || []).map(b => b.tile)]);
    let free = [];
    for (let k = 0; k < FISH_TILES - 1; k++) if (!used.has(k)) free.push(k);
    if (!free.length) free = Array.from({ length: FISH_TILES - 1 }, (_, k) => k);
    return choice(free);
  };
  const floater = y => {
    const side = Math.random() < 0.5 ? 0 : 1;
    const [lo, hi] = LANES[side];
    const r = rand(58, 76);
    return { x: rand(lo + r, hi - r), y: y === undefined ? 720 + r + rand(0, 160) : y, r, vy: rand(18, 32), ph: rand(0, 6.3),
      tile: freeTile(), face: choice([-1, 1]) };
  };
  const seaFish = x => {
    const face = choice([-1, 1]);
    const L = rand(60, 92);
    return { x: x === undefined ? (face > 0 ? -L : 1280 + L) : x, y: rand(400, 690), face, L, v: rand(35, 75),
      tile: Math.floor(Math.random() * (FISH_TILES - 1)), ph: rand(0, 6.3) };
  };
  const fishInit = () => {
    S.fish = shuffle(Array.from({ length: FISH_TILES }, (_, k) => k)).slice(0, TANK_FISH).map(k => {
      const L = rand(...FISH_LEN) * (k === FISH_TILES - 1 ? 2 : 1);
      const face = choice([-1, 1]);
      return { x: rand(L, W - L), y: rand(30, H - 30), vx: face * 20, vy: 0, face, turn: face, tile: k, L,
        cruise: rand(22, 42) * (k === FISH_TILES - 1 ? 0.6 : 1), ty: rand(30, H - 30), ph: rand(0, 6.3), dash: 0 };
    });
    S.sea = Array.from({ length: SEA_FISH }, () => seaFish(rand(0, 1280)));
    S.floaters = [];
    for (let i = 0; i < FLOATERS; i++) S.floaters.push(floater(720 - i * (900 / FLOATERS) + rand(-40, 40)));
  };
  const swim = dt => {
    const F = S.fish;
    const acc = jets(F.map(f => [f.x, f.y])).map(a => [a[0] * 0.2, a[1] * 0.2]);
    F.forEach((f, i) => {
      const a = acc[i];
      if (Math.random() < dt * 0.15) f.ty = rand(26, H - 26);
      if (Math.random() < dt * 0.05) f.face *= -1;
      if (Math.hypot(...a) > 250) f.dash = 1;
      f.dash = Math.max(0, f.dash - dt * 0.8);
      const speed = f.cruise * (1 + 2.5 * f.dash);
      f.vx += (f.face * speed - f.vx) * 1.5 * dt + a[0] * dt;
      f.vy += ((f.ty - f.y) * 0.6 - f.vy) * 1.2 * dt + a[1] * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      const half = f.L * 0.5;
      if ((f.x < half + 6 && f.face < 0) || (f.x > W - half - 6 && f.face > 0)) f.face *= -1;
      f.x = Math.min(Math.max(f.x, half * 0.6), W - half * 0.6);
      f.y = Math.min(Math.max(f.y, 18), H - 18);
      f.turn += (f.face - f.turn) * Math.min(1, 5 * dt);
      f.ph += dt * (7 + Math.abs(f.vx) * 0.12);
    });
    S.sea.forEach((f, i) => {
      f.x += f.face * f.v * dt;
      f.y += Math.sin(f.ph * 0.15) * 6 * dt;
      f.ph += dt * 8;
      if (f.x < -f.L * 1.2 || f.x > 1280 + f.L * 1.2) S.sea[i] = seaFish();
    });
    S.floaters.forEach((b, i) => {
      b.y -= b.vy * dt;
      b.ph += dt;
      if (b.y < -b.r - 10) S.floaters[i] = floater();
    });
  };

  // ---------- rings on the pegs ----------
  const hookRing = (i, k) => {
    // the ring slides onto peg k keeping its tilt and its speed: from now on it is a stiff bar
    const n = S.n[i], vel = S.vel[i];
    let th = Math.atan2(n[1], n[0]) - Math.PI / 2;
    th = ((th + Math.PI / 2) % Math.PI + Math.PI) % Math.PI - Math.PI / 2;
    th = Math.max(-MAX_TILT, Math.min(MAX_TILT, th));
    const d = [Math.cos(th) * R, Math.sin(th) * R];
    const c = S.pos[i].slice();
    c[0] = PEGS[k] * W + Math.max(-HOLE, Math.min(HOLE, c[0] - PEGS[k] * W));
    const spin = rand(-2, 2) + vel[0] * 0.03;
    S.seg.set(i, { A: [c[0] - d[0], c[1] - d[1]], B: [c[0] + d[0], c[1] + d[1]], vA: [vel[0], vel[1] - spin * R],
      vB: [vel[0], vel[1] + spin * R], dz: sign(rand(0.18, 0.4), n[2] !== 0 ? n[2] : 1) });
    S.hook[i] = k;
  };
  const unhook = i => {
    const g = S.seg.get(i);
    S.seg.delete(i);
    S.pos[i] = [(g.A[0] + g.B[0]) / 2, (g.A[1] + g.B[1]) / 2];
    S.vel[i] = [(g.vA[0] + g.vB[0]) / 2, (g.vA[1] + g.vB[1]) / 2];
    S.hook[i] = -1;
  };
  const support = (x, below) => {
    // height the ring can rest on at x: the tank floor, or the top of a ring lower on the same peg
    let h = TUBE * 0.5;
    for (const g of below) {
      const a = g.A, b = g.B;
      const lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]);
      if (lo - TUBE * 0.5 <= x && x <= hi + TUBE * 0.5) {
        const u = Math.abs(b[0] - a[0]) < 1e-3 ? 0.5 : Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0])));
        h = Math.max(h, a[1] + (b[1] - a[1]) * u + TUBE * 0.95);
      }
    }
    return h;
  };
  const stack = (dt, acc) => {
    const top = PEG_TOP * H;
    for (const k of [0, 1]) {
      const px = PEGS[k] * W;
      const mine = [...S.seg.keys()].filter(i => S.hook[i] === k)
        .sort((a, b) => (S.seg.get(a).A[1] + S.seg.get(a).B[1]) - (S.seg.get(b).A[1] + S.seg.get(b).B[1]));
      mine.forEach((i, idx) => {
        const g = S.seg.get(i);
        if (!g) return;
        const old = { A: g.A.slice(), B: g.B.slice() };
        for (const e of ['A', 'B']) {
          const v = g['v' + e];
          v[0] = (v[0] + acc[i][0] * dt) * Math.exp(-DRAG * dt);
          v[1] = (v[1] + (acc[i][1] - SINK) * dt) * Math.exp(-DRAG * dt);
          g[e] = [g[e][0] + v[0] * dt, g[e][1] + v[1] * dt];
        }
        const below = mine.slice(0, idx).filter(j => S.seg.has(j)).map(j => S.seg.get(j));
        for (let it = 0; it < 6; it++) {
          let A = g.A, B = g.B;
          const c = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
          let d = [B[0] - A[0], B[1] - A[1]];
          const L = Math.hypot(...d) + 1e-6;
          d = [d[0] / L, d[1] / L];
          if (d[0] < 0) d = [-d[0], -d[1]];
          let ang = Math.atan2(d[1], d[0]);
          if (Math.abs(ang) > MAX_TILT) { ang = sign(MAX_TILT, ang); d = [Math.cos(ang), Math.sin(ang)]; }
          A = [c[0] - d[0] * R, c[1] - d[1] * R];
          B = [c[0] + d[0] * R, c[1] + d[1] * R];
          // the peg stays inside its hole
          if (Math.abs(d[0]) > 1e-3) {
            const off = (px - c[0]) / d[0];
            const lim = HOLE / Math.max(Math.abs(d[0]), 0.3);
            if (Math.abs(off) > lim) {
              const shift = (Math.abs(off) - lim) * (px - c[0] >= 0 ? 1 : -1) * Math.abs(d[0]);
              A = [A[0] + shift, A[1]];
              B = [B[0] + shift, B[1]];
            }
          }
          // rest on the floor or the rings below, at both ends and in between
          for (const u of [0, 0.25, 0.5, 0.75, 1]) {
            const q = [A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u];
            const dy = support(q[0], below) - q[1];
            if (dy > 0) {
              const w = 1 / ((1 - u) ** 2 + u ** 2);
              A = [A[0], A[1] + dy * (1 - u) * w];
              B = [B[0], B[1] + dy * u * w];
            }
          }
          g.A = A; g.B = B;
        }
        for (const e of ['A', 'B']) g['v' + e] = [(g[e][0] - old[e][0]) / dt, (g[e][1] - old[e][1]) / dt];
        if ((g.A[1] + g.B[1]) / 2 > top + R * 0.5) unhook(i);         // pushed up off the peg
      });
    }
  };

  const physics = dt => {
    const { pos, vel, n, w, hook } = S;
    const acc = jets(pos);
    const N = pos.length;
    for (let i = 0; i < N; i++) {
      const am = Math.hypot(...acc[i]);
      if (hook[i] < 0) {
        vel[i][0] = (vel[i][0] + acc[i][0] * dt) * Math.exp(-DRAG * dt);
        vel[i][1] = (vel[i][1] + (acc[i][1] - SINK) * dt) * Math.exp(-DRAG * dt);
        pos[i][0] += vel[i][0] * dt;
        pos[i][1] += vel[i][1] * dt;
      }
      for (let c = 0; c < 3; c++) w[i][c] += normal() * (am / PUMP) * 30 * dt;
      if (hook[i] < 0) {
        const [wx, wy, wz] = w[i], [nx, ny, nz] = n[i];
        n[i] = [nx + (wy * nz - wz * ny) * dt, ny + (wz * nx - wx * nz) * dt, nz + (wx * ny - wy * nx) * dt];
        // a ring sinking through calm water turns to fall flat, broad side down
        const calm = Math.exp(-am / (0.15 * PUMP));
        const up = [0, n[i][1] >= 0 ? 1 : -1, 0];
        n[i] = n[i].map((v, c) => v + (up[c] - v) * FLAT * dt * calm);
      }
      const l = Math.hypot(...n[i]);
      n[i] = n[i].map(v => v / l);
      w[i] = w[i].map(v => v * Math.exp(-1.2 * dt));
    }
    stack(dt, acc);
    for (const [i, g] of S.seg) pos[i] = [(g.A[0] + g.B[0]) / 2, (g.A[1] + g.B[1]) / 2];
    // rings push each other apart (not two rings that both sit on the pegs)
    const push = pos.map(() => [0, 0]);
    for (let i = 0; i < N; i++) {
      if (hook[i] >= 0) continue;
      for (let j = 0; j < N; j++) {
        if (i === j || hook[j] >= 0) continue;
        const dx = pos[i][0] - pos[j][0], dy = pos[i][1] - pos[j][1];
        const dist = Math.hypot(dx, dy);
        const over = Math.max(0, 2 * R * 0.8 - dist);
        if (over > 0 && dist > 0) { push[i][0] += dx / dist * over * 0.5; push[i][1] += dy / dist * over * 0.5; }
      }
    }
    for (let i = 0; i < N; i++) if (hook[i] < 0) { pos[i][0] += push[i][0]; pos[i][1] += push[i][1]; }
    // free rings and the pegs
    const top = PEG_TOP * H;
    const free = [];
    for (let i = 0; i < N; i++) if (hook[i] < 0) free.push(i);
    for (const i of free) {
      const [x, yv] = pos[i];
      for (let k = 0; k < 2; k++) {
        const px = PEGS[k] * W;
        if (Math.abs(x - px) < R + 3 && yv < top + R * 0.35) {
          if (Math.abs(n[i][1]) > HOOK && Math.abs(x - px) < R * 0.6 && vel[i][1] < 0 && yv > top - R * 0.4) {
            hookRing(i, k);                                            // lying flat enough over the tip: it slides on
            break;
          }
          if (yv < top) { pos[i][0] = px + sign(R + 3, x - px); vel[i][0] *= -0.3; }   // the peg is in the way
          else vel[i][0] += sign(60, x - px) * dt * 10;                // glances off the tip
        }
      }
      // free rings also land on top of the stacks
      for (const g of S.seg.values()) {
        const c = [(g.A[0] + g.B[0]) / 2, (g.A[1] + g.B[1]) / 2];
        if (Math.abs(pos[i][0] - c[0]) < R * 1.5 && pos[i][1] - c[1] > 0 && pos[i][1] - c[1] < TUBE * 1.5 && hook[i] < 0) {
          pos[i][1] = c[1] + TUBE * 1.5;
          vel[i][1] = Math.max(vel[i][1], 0);
        }
      }
    }
    // walls
    const ext = n.map(v => R * Math.sqrt(Math.min(1, Math.max(0, 1 - v[1] ** 2))) + 3);
    for (let i = 0; i < N; i++) {
      if (hook[i] >= 0) continue;
      if (pos[i][0] < R) { pos[i][0] = R; vel[i][0] = Math.abs(vel[i][0]) * 0.3; }
      if (pos[i][0] > W - R) { pos[i][0] = W - R; vel[i][0] = -Math.abs(vel[i][0]) * 0.3; }
      if (pos[i][1] < ext[i]) { pos[i][1] = ext[i]; vel[i][1] = Math.abs(vel[i][1]) * 0.2; w[i] = w[i].map(v => v * 0.9); }
      if (pos[i][1] > H - ext[i]) { pos[i][1] = H - ext[i]; vel[i][1] = -Math.abs(vel[i][1]) * 0.3; }
    }
  };

  const bubbles = dt => {
    S.bubbles = S.bubbles.filter(b => {
      b.vy = Math.min(b.vy + 120 * dt, 240);
      b.vx *= Math.exp(-2 * dt);
      b.y += b.vy * dt;
      b.x += (b.vx + 14 * Math.sin(S.time * 6 + b.ph)) * dt;
      return b.y < H - b.r - 2;
    });
  };
  const win = () => {
    if (S.win_t === null && S.hook.every(h => h >= 0)) { S.win_t = S.time; spray(0); spray(1); }
    if (S.win_t !== null && S.time - S.win_t > WIN_RESET) { S.win_t = null; scatter(); }
  };
  const write = hands => {
    const d = S.data;
    d.fill(0);
    const put = (row, col, a, b, c, e) => { const i = (row * 64 + col) * 4; d[i] = a; d[i + 1] = b; d[i + 2] = c; d[i + 3] = e; };
    S.pos.forEach((p, i) => {
      let nn = S.n[i];
      const g = S.seg.get(i);
      if (g) {
        const ang = Math.atan2(g.B[1] - g.A[1], g.B[0] - g.A[0]);
        const cz = Math.sqrt(Math.max(0, 1 - g.dz ** 2));
        nn = [-Math.sin(ang) * cz, Math.cos(ang) * cz, g.dz];
      }
      put(0, i, p[0], p[1], nn[0], nn[1]);
      put(1, i, nn[2], S.col[i], S.hook[i], 0);
    });
    S.bubbles.slice(0, BUBBLES).forEach((b, i) => put(2, i, b.x, b.y, b.r, 1));
    hands.slice(0, 6).forEach((h, i) => {
      const pinch = 1 - Math.min(1, Math.max(0, (h.gap - PINCH[0]) / (PINCH[1] - PINCH[0])));
      put(3, 8 + i, h.at[0], h.at[1], pinch, h.side);
    });
    const pr = [0, 1].map(s => Math.max(0, 1 - (S.time - S.press_t[s]) / 0.35));
    put(3, 2, pr[0], pr[1], jet(0), jet(1));
    put(3, 3, S.time, S.win_t === null ? 0 : S.time - S.win_t, S.hook.filter(h => h >= 0).length, S.pos.length);
    put(3, 4, hands.length, Math.min(S.bubbles.length, BUBBLES), S.pinched[0] ? 1 : 0, S.pinched[1] ? 1 : 0);
    S.fish.forEach((f, i) => { put(5, i, f.x, f.y, f.L, f.tile); put(6, i, f.turn, f.ph, 0, 0); });
    S.sea.forEach((f, i) => { put(4, i, f.x, f.y, f.L, f.tile); put(6, 32 + i, f.face, f.ph, 0, 0); });
    S.floaters.forEach((b, i) => { put(7, i, b.x + 10 * Math.sin(b.ph * 0.9), b.y, b.r, b.tile); put(6, 16 + i, b.face, b.ph * 4, 0, 0); });
  };

  scatter();
  fishInit();

  return (now, dt) => {
    dt = Math.min(1 / 20, Math.max(1 / 240, dt));
    S.time += dt;
    const hands = readHands();
    press(hands);
    stream(dt);
    physics(dt / 2);                                                  // two small steps per frame keep the rings steady
    physics(dt / 2);
    bubbles(dt);
    swim(dt);
    win();
    write(hands);
    upload(tex.data, S.data);
    if (pg.tracker.ready) upload(tex.cam, pg.tracker.mirror);
    pass(sh.game, rtGame, [tex.cam, tex.atlas, tex.data], { uLook: [LOOK.case, LOOK.water, LOOK.gloss, LOOK.bubble] });
    const glow = blur.run(rtGame, 20);
    pass(sh.mist, null, [rtGame, glow], { uGlow: [LOOK.glow, LOOK.glow_cam, 0, 0] });
  };
});
