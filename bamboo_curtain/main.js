// Bamboo curtain physics. Every strand is a long chain of bamboo pieces hanging from the top edge, twice as long as
// the picture is high (the lower half hangs out of sight). A hand going through turns the strands it meets aside: from
// the top down to the hand the strand runs straight, below the hand it droops and hangs down again. The strands are
// heavy and a little stiff, so they do not wobble or spring back like rubber: the pushed part is flung aside a little,
// and let go it sways back, sometimes a little past the middle, and settles. Because every strand is separate, the hand
// does not keep them all: now and then a strand slips off the hand (or is never caught) and falls back across the
// opening on its own, like a loose hair.
// Closing a hand into a fist grabs a bunch of strands: as many as fitted in the width of the open hand just before it
// closed. They are gathered into the fist and follow it, hanging down below it; opening the hand lets them go (a
// strand also slips out if the fist moves further than it can reach).
// Each frame: gravity and a faint breeze move the nodes; every hand (the smooth outline around the MediaPipe hand
// landmarks) moves the strands inside its outline sideways to the edge they first touched and drags them a little, but
// never faster than a strand can follow (a quick or clumsy hand slides past instead of tangling them, and a strand
// caught between both hands slips free); neighbouring strands keep a small gap (so pushed strands bunch up); then a
// pass from the top down puts every link back to its exact length (follow the leader, with the speed correction that
// keeps it stable). Neighbouring nodes share their speeds and small bends are smoothed out (no wobble).
// Key 1 straightens the curtain at once.
// It also counts the strands a hand has just met or just let slip, and how fast the curtain swings, for the rattle
// sound: it only ticks while strands are being met or knock back, a still curtain is silent.
// Units: picture height = 1, origin at the centre, y up. The strands texture holds one pixel per node (x = strand,
// y = node from the top), rgba = position x, position y, rest x, sideways speed.
import { Page } from '../lib/page.js';
import { Places } from '../lib/track.js';
import { topShader, matShader, pass, draw, mesh, texture, upload, imageTexture, target, begin, end, camera, normal } from '../lib/gl.js';
import { CURTAIN_MAT_VERTEX, CURTAIN_MAT_PIXEL, COMPOSE_PIXEL } from './shaders.js';

const N = 135;            // strands across the picture
const M = 41;             // nodes per strand (fewer, longer links = a firmer strand)
const LENGTH = 2.0;       // strand length (picture height = 1); the lower half hangs out of sight
const TOP = 0.505;        // where the strands hang from (just above the frame)
const GRAVITY = 4.5;
const DAMP = 0.98;        // share of the speed kept every substep (air friction; lower = heavier, calmer)
const SHARE = 0.9;        // how much neighbouring nodes along a strand share their speed (higher = no wobble)
const STIFF = 0.6;        // how much small bends are smoothed out every substep (higher = stiffer strands)
const FOLLOW_DAMP = 0.9;  // speed correction of the follow the leader pass (keeps it stable)
const SUBSTEPS = 2;
const GAP = 0.45;         // neighbouring strands keep at least this share of the strand spacing between them
const MARGIN = 0.15;      // the hand's outline is grown by this much (x palm length)
const STEADY = 0.5;       // how much of last frame's hand position is kept (steadies jittery tracking)
const SOFT = 0.9;         // share of the overlap with the hand removed every substep (the hand stays solid)
const KICK = 0.3;         // share of the hand's push that turns into speed (a light fling; the rest only moves the strand aside)
const DRAG = 0.15;        // share of the hand's sideways motion passed on to the strands it touches
const MAX_SPEED = 1.0;    // fastest a node may move (picture heights per second)
const MAX_PUSH = 0.012;   // most a hand moves a node aside in one substep; a faster hand slides past the strand
const MIN_DROP = 0.34;    // every link points down at least this much (no strand lies flat between two hands)
const FIST_CLOSE = 1.3;   // the hand counts as a fist when its fingertips come this close to the wrist (x palm length)
const FIST_OPEN = 1.55;   // and as open again beyond this
const GRAB_SHARE = 0.9;   // share of the open hand's width whose strands the fist grabs
const BUNCH = 0.15;       // how tightly the grabbed strands are gathered (share of their spread in the open hand)
const SLIP = 0.25;        // chance per second that a held strand slips off the hand
const MISS = 0.12;        // chance that the hand does not catch a strand it meets
const LOOSE = [1.0, 2.5]; // seconds a slipped strand stays loose before the hand can catch it again
const BREEZE = 0.15;      // sideways push of the breeze, strongest lower down
const TOUCH_FULL = 6;     // strands newly met by a hand (or slipping off it) in one frame for the full rattle
const SWING = [0.05, 0.25]; // average speed of the visible nodes (per second) where the loose clacks start and reach full volume
const HANDS = 6;          // three people
const D = LENGTH / (M - 1);
const VISIBLE = Math.floor((TOP + 0.5) / D) + 1;   // nodes inside the picture
const ASP = 16 / 9;

const uniform = (a, b) => a + Math.random() * (b - a);
const clampv = (x, a, b) => Math.min(b, Math.max(a, x));

function hull(pts) {
  // convex outline of a few points (monotone chain), counter clockwise
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  for (const q of pts.slice().reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

const page = new Page({
  title: 'Bamboo Curtain',
  about: 'A bamboo bead curtain painted with lilies hangs in front of you. Sweep it aside with your hands, grab a handful with your fist and let it swing back.',
  how: [
    'Move a hand through the curtain: the strands it touches swing aside and sway back once your hand has passed.',
    'Close a hand into a fist to grab the strands under it; open it to let them go.',
    'Press 1 to straighten the curtain.',
  ],
  track: { hands: true, numHands: 2, handConf: 0.2 },
  credits: 'Rattling sound made from recordings on Pixabay (Pixabay Content License): "beaded curtain" by ninebilly (Freesound), "Wood Beaded Curtains" by Kuzu420.',
});

page.run(async pg => {
  const gl = pg.gl;
  const sh = { curtain: matShader(gl, CURTAIN_MAT_VERTEX, CURTAIN_MAT_PIXEL), compose: topShader(gl, COMPOSE_PIXEL) };
  const tex = {
    cam: texture(gl, { w: 1280, h: 720, filter: 'mipmap' }),
    paint: await imageTexture(gl, 'picture.webp', { filter: 'mipmap' }),
    nodes: texture(gl, { w: N, h: M, format: 'rgba32f', filter: 'nearest' }),
  };
  const rt = { curtain: target(gl, 1280, 720, { msaa: 2, filter: 'mipmap' }) };
  const view = camera({ t: [0, 0, 5], ortho: 1, aspect: ASP, near: 0.1, far: 1000 });
  // the strip: a Grid SOP of 2 columns and 300 rows, 1 x 1, facing +z
  const sp = [], si = [];
  for (let j = 0; j < 300; j++) for (let i = 0; i < 2; i++) sp.push(i - 0.5, j / 299 - 0.5, 0);
  for (let j = 0; j < 299; j++) { const a = j * 2; si.push(a, a + 1, a + 3, a, a + 3, a + 2); }
  const strip = mesh(gl, { P: new Float32Array(sp), index: new Uint32Array(si) });
  await pg.sound.load('dense', 'rattle_dense.m4a');
  await pg.sound.load('sparse', 'rattle_sparse.m4a');
  const snd = { dense: null, sparse: null, touch: 0, swing: 0 };

  const S = {};
  const idx = (s, j) => (s * M + j) * 2;
  const reset = () => {
    const rest = new Float64Array(N);
    const pos = new Float64Array(N * M * 2);
    for (let s = 0; s < N; s++) {
      rest[s] = (s + 0.5) / N * ASP - ASP / 2;
      for (let j = 0; j < M; j++) { pos[idx(s, j)] = rest[s]; pos[idx(s, j) + 1] = TOP - j * D; }
    }
    Object.assign(S, { pos, vel: new Float64Array(N * M * 2), rest, frame: -1, hands: [], places: new Places(HANDS), who: new Array(HANDS).fill(-1), was: new Map(),
      key: false, touch: 0, swing: 0, side: Array.from({ length: HANDS }, () => new Int8Array(N)), held: new Uint8Array(N),
      loose_until: new Float64Array(N), inside: new Uint8Array(N), both: new Uint8Array(N),
      fist: new Array(HANDS).fill(false), grip: new Array(HANDS).fill(null), open_w: new Array(HANDS).fill(0.25), grabbed_now: 0, now: 0 });
  };
  reset();

  const readHands = () => {
    const tr = pg.tracker;
    if (tr.frame !== S.frame) {
      S.frame = tr.frame;
      const places = S.places.give(tr.hands.map(h => h.id));
      S.hands = tr.hands.map((h, i) => ({ id: h.id, place: places[i], p: h.landmarks.slice(0, 21).map(p => [p.x, p.y]) })).filter(h => h.place >= 0);
      for (const { id, place } of S.hands) if (S.who[place] !== id) { S.who[place] = id; S.open_w[place] = 0.25; S.side[place].fill(0); }   // a new hand
    }
    return S.hands;
  };

  const palmOf = p => { let x = 0, y = 0; for (const k of [0, 5, 9, 13, 17]) { x += p[k][0]; y += p[k][1]; } return [x / 5, y / 5]; };

  const outlines = () => {
    // every hand -> its smooth outline (the convex outline of the 21 landmarks, grown by a margin) as edges, and how
    // far the hand moved. The landmarks are steadied over a few frames, so the outline does not jitter.
    const shapes = [], now = new Map();
    for (const h of readHands()) {
      let p = h.p.map(q => [(q[0] - 0.5) * ASP, 0.5 - q[1]]);
      let palm = palmOf(p);
      let moved = [0, 0];
      const was = S.was.get(h.id);
      if (was && Math.hypot(was.palm[0] - palm[0], was.palm[1] - palm[1]) < 0.25) {
        const old = was.p;
        p = p.map((q, i) => [old[i][0] * STEADY + q[0] * (1 - STEADY), old[i][1] * STEADY + q[1] * (1 - STEADY)]);
        const np = palmOf(p);
        moved = [np[0] - was.palm[0], np[1] - was.palm[1]];
      }
      palm = palmOf(p);
      const size = Math.max(0.02, Math.hypot(p[0][0] - p[9][0], p[0][1] - p[9][1]));
      let hl = hull(p);
      const c = [hl.reduce((s, q) => s + q[0], 0) / hl.length, hl.reduce((s, q) => s + q[1], 0) / hl.length];
      hl = hl.map(q => { const ox = q[0] - c[0], oy = q[1] - c[1], l = Math.hypot(ox, oy) + 1e-9, g = 1 + MARGIN * size / l; return [c[0] + ox * g, c[1] + oy * g]; });
      const tips = [8, 12, 16, 20].reduce((s, t) => s + Math.hypot(p[t][0] - p[0][0], p[t][1] - p[0][1]), 0) / 4 / size;   // about 2 open, 1 in a fist
      const xs = hl.map(q => q[0]);
      const edges = hl.map((q, i) => [q[0], q[1], hl[(i + 1) % hl.length][0], hl[(i + 1) % hl.length][1]]);
      shapes.push({ place: h.place, edges, moved, info: { palm, open: tips, width: Math.max(...xs) - Math.min(...xs) } });
      now.set(h.id, { p, palm });
    }
    S.was = now;
    return shapes;
  };

  const follow = p => {
    // from the top down, put every node back at exactly one link from the node above; returns how far each moved and
    // never lets a link point sideways or up (strands always hang down)
    const d = new Float64Array(p.length);
    const side = Math.sqrt(1 - MIN_DROP * MIN_DROP);
    for (let s = 0; s < N; s++) {
      for (let j = 1; j < M; j++) {
        const a = idx(s, j - 1), b = idx(s, j);
        let vx = p[b] - p[a], vy = p[b + 1] - p[a + 1];
        const l = Math.hypot(vx, vy) + 1e-9;
        vx /= l; vy /= l;
        if (vy > -MIN_DROP) { vx = vx >= 0 ? side : -side; vy = -MIN_DROP; }
        const qx = p[a] + vx * D, qy = p[a + 1] + vy * D;
        d[b] = qx - p[b]; d[b + 1] = qy - p[b + 1];
        p[b] = qx; p[b + 1] = qy;
      }
    }
    return d;
  };

  const spacing = p => {
    const gap = GAP * ASP / N;
    const over = new Float64Array((N - 1) * M);
    for (let s = 0; s < N - 1; s++) for (let j = 0; j < M; j++) {
      const a = idx(s, j), b = idx(s + 1, j);
      if (Math.abs(p[b + 1] - p[a + 1]) < D * 0.6) over[s * M + j] = Math.max(0, gap - (p[b] - p[a])) * 0.5;   // only nodes at about the same height can touch
    }
    for (let s = 0; s < N - 1; s++) for (let j = 0; j < M; j++) {
      const o = over[s * M + j];
      if (o) { p[idx(s, j)] -= o; p[idx(s + 1, j)] += o; }
    }
  };

  const collide = (p, shapes, frac, loose) => {
    // nodes inside a hand's outline move sideways to the edge their strand first touched (never up over the hand) and
    // are dragged a little with the hand. Loose strands pass through. Returns the strands inside an outline (caught or
    // not) and the moves made.
    const insideAny = new Uint8Array(N), count = new Uint8Array(N), moves = [];
    shapes.forEach(sh => {
      const sides = S.side[sh.place], e = sh.edges;
      let lx = 1e9, ly = 1e9, hx = -1e9, hy = -1e9;
      for (const q of e) { lx = Math.min(lx, q[0]); ly = Math.min(ly, q[1]); hx = Math.max(hx, q[0]); hy = Math.max(hy, q[1]); }
      const hits = [];
      const acc = new Float64Array(N), hit = new Uint8Array(N);
      for (let s = 0; s < N; s++) for (let j = 0; j < M; j++) {
        const k = idx(s, j), x = p[k], y = p[k + 1];
        if (!(x > lx && x < hx && y > ly && y < hy)) continue;
        let xl = Infinity, xr = -Infinity;
        for (const [ax, ay, bx, by] of e) {
          if (Math.abs(by - ay) <= 1e-9 || y < Math.min(ay, by) || y > Math.max(ay, by)) continue;
          const xx = ax + (y - ay) / (by - ay) * (bx - ax);
          xl = Math.min(xl, xx); xr = Math.max(xr, xx);
        }
        if (!(x > xl && x < xr)) continue;
        insideAny[s] = 1;
        hit[s] = 1;
        acc[s] += x - 0.5 * (xl + xr);
        hits.push([s, j, xl, xr]);
      }
      if (!hits.length) return;
      for (let s = 0; s < N; s++) {
        count[s] += hit[s];
        // a strand keeps the side of this hand it first touched, so it is never split around the hand
        if (sides[s] === 0 && acc[s] !== 0) sides[s] = Math.sign(acc[s]);
        if (!hit[s]) sides[s] = 0;
      }
      for (const [s, j, xl, xr] of hits) {
        if (loose[s]) continue;
        const k = idx(s, j);
        const tgt = sides[s] >= 0 ? xr : xl;
        const cx = clampv((tgt - p[k]) * SOFT + sh.moved[0] * frac * DRAG, -MAX_PUSH, MAX_PUSH);
        p[k] += cx;
        moves.push([k, cx * (1 - KICK)]);
      }
    });
    for (let s = 0; s < N; s++) S.both[s] = count[s] > 1 ? 1 : 0;   // caught between two hands: let it slip
    return [insideAny, moves];
  };

  const grab = (i, info) => {
    // the fist takes the strands that pass through the width the open hand had, at the fist's height
    const palm = info.palm, pos = S.pos;
    const pick = [], xs = [];
    for (let s = 0; s < N; s++) {
      let bj = 0, bd = 1e9;
      for (let j = 0; j < M; j++) { const d = Math.abs(pos[idx(s, j) + 1] - palm[1]); if (d < bd) { bd = d; bj = j; } }
      const x = pos[idx(s, bj)];
      if (Math.abs(x - palm[0]) < S.open_w[i] * GRAB_SHARE / 2 && !S.grip.some((g, k) => g && k !== i && g.s.includes(s))) { pick.push(s); xs.push(x); }
    }
    if (!pick.length) { S.grip[i] = null; return; }
    S.grip[i] = { s: pick, off: xs.map(x => [(x - palm[0]) * BUNCH, normal() * 0.008]), palm };
    S.grabbed_now += pick.length;
  };

  const gripStep = shapes => {
    // fist closes -> grab, opens (or the hand is lost) -> let go; while open, remember how wide the hand is
    for (let i = 0; i < HANDS; i++) {
      const shape = shapes.find(sh => sh.place === i);
      if (shape) {
        const info = shape.info;
        if (!S.fist[i]) {
          if (info.open < FIST_CLOSE) { S.fist[i] = true; grab(i, info); }
          else if (info.open > FIST_OPEN) S.open_w[i] += (info.width - S.open_w[i]) * 0.3;   // only while clearly open
        } else if (info.open > FIST_OPEN) { S.fist[i] = false; S.grip[i] = null; }
        if (S.grip[i]) S.grip[i].palm = info.palm;
      } else { S.fist[i] = false; S.grip[i] = null; }
    }
  };

  const hold = p => {
    // grabbed strands run straight from their hanging point into the fist; below it they hang freely
    S.grip.forEach((g, i) => {
      if (!g) return;
      const keepS = [], keepO = [];
      g.s.forEach((s, k) => {
        const off = g.off[k];
        const dx = g.palm[0] + off[0] - S.rest[s], dy = g.palm[1] + off[1] - TOP;
        const dist = Math.hypot(dx, dy) + 1e-9;
        const jg = Math.ceil(dist / D);
        if (jg >= M - 2) { S.grabbed_now++; return; }   // out of reach: the strand slips out of the fist
        keepS.push(s); keepO.push(off);
        for (let j = 0; j <= jg; j++) {
          p[idx(s, j)] = S.rest[s] + dx / dist * D * j;
          p[idx(s, j) + 1] = TOP + dy / dist * D * j;
        }
      });
      if (keepS.length !== g.s.length) S.grip[i] = keepS.length ? { s: keepS, off: keepO, palm: g.palm } : null;
    });
  };

  const step = dt => {
    const pos = S.pos, vel = S.vel;
    const shapes = outlines();
    const h = dt / SUBSTEPS, now = S.now;
    const bt = Math.sin(now * 0.23 + 1.3);
    S.grabbed_now = 0;
    gripStep(shapes);
    const grabbed = new Uint8Array(N);
    for (const g of S.grip) if (g) for (const s of g.s) grabbed[s] = 1;
    const loose = new Uint8Array(N), skip = new Uint8Array(N);
    for (let s = 0; s < N; s++) { loose[s] = S.loose_until[s] > now ? 1 : 0; skip[s] = loose[s] | grabbed[s]; }
    const start = new Float64Array(N * VISIBLE * 2);
    for (let s = 0; s < N; s++) for (let j = 0; j < VISIBLE; j++) { start[(s * VISIBLE + j) * 2] = pos[idx(s, j)]; start[(s * VISIBLE + j) * 2 + 1] = pos[idx(s, j) + 1]; }
    const inside = new Uint8Array(N);
    const tmp = new Float64Array(M * 2);
    for (let it = 0; it < SUBSTEPS; it++) {
      const p = new Float64Array(pos.length);
      for (let s = 0; s < N; s++) {
        const breezeS = BREEZE * Math.sin(now * 0.5 + s * 0.21) * bt;
        const o = idx(s, 0);
        for (let k = 0; k < M * 2; k++) vel[o + k] *= DAMP;
        tmp.set(vel.subarray(o, o + M * 2));
        for (let j = 1; j < M - 1; j++) for (let c = 0; c < 2; c++) {
          const k = j * 2 + c;
          vel[o + k] += SHARE * (0.5 * (tmp[k - 2] + tmp[k + 2]) - tmp[k]);
        }
        for (let j = 0; j < M; j++) {
          const k = o + j * 2;
          vel[k] += breezeS * Math.min(1, 2 * j / (M - 1)) * h;
          vel[k + 1] -= GRAVITY * h;
          const v = Math.hypot(vel[k], vel[k + 1]), f = Math.min(1, MAX_SPEED / Math.max(v, 1e-9));
          vel[k] *= f; vel[k + 1] *= f;
          p[k] = pos[k] + vel[k] * h; p[k + 1] = pos[k + 1] + vel[k + 1] * h;
        }
        tmp.set(p.subarray(o, o + M * 2));
        for (let j = 1; j < M - 1; j++) for (let c = 0; c < 2; c++) {
          const k = j * 2 + c;
          p[o + k] += STIFF * (0.5 * (tmp[k - 2] + tmp[k + 2]) - tmp[k]);
        }
        tmp.set(p.subarray(o, o + M * 2));
        for (let j = 2; j < M - 2; j++) for (let c = 0; c < 2; c++) {   // wider: no sharp kinks
          const k = j * 2 + c;
          p[o + k] += STIFF * 0.5 * (0.5 * (tmp[k - 4] + tmp[k + 4]) - tmp[k]);
        }
      }
      spacing(p);
      const [ins, moves] = collide(p, shapes, 1 / SUBSTEPS, skip);
      for (let s = 0; s < N; s++) inside[s] |= ins[s];
      hold(p);
      for (let s = 0; s < N; s++) { p[idx(s, 0)] = S.rest[s]; p[idx(s, 0) + 1] = TOP; }
      const d = follow(p);
      for (let s = 0; s < N; s++) for (let j = 0; j < M; j++) for (let c = 0; c < 2; c++) {
        const k = idx(s, j) + c;
        vel[k] = (p[k] - pos[k]) / h - (j < M - 1 ? FOLLOW_DAMP * d[k + 2] / h : 0);
      }
      for (const [k, mv] of moves) vel[k] -= mv / h;   // the hand moves strands aside more than it speeds them up
      pos.set(p);
    }
    // separate strands: some slip off the hand, some are never caught
    let events = S.grabbed_now;
    for (let s = 0; s < N; s++) {
      const held = inside[s] && !loose[s] && !grabbed[s];
      const first = held && !S.held[s];
      const drop = (held && Math.random() < SLIP * dt) || (first && Math.random() < MISS) || (held && S.both[s]);
      if (drop) S.loose_until[s] = now + uniform(LOOSE[0], LOOSE[1]);
      else if (loose[s] && inside[s] && S.loose_until[s] <= now + dt) S.loose_until[s] = now + 0.3;   // a loose strand still inside the hand stays loose
      S.held[s] = held && !drop ? 1 : 0;
      if (inside[s] && !S.inside[s]) events++;
      if (drop) events++;
      S.inside[s] = inside[s];
    }
    S.touch += (Math.min(1, events / TOUCH_FULL) - S.touch) * 0.12;   // swell and fade, never jump (jumps click)
    let sum = 0;
    for (let s = 0; s < N; s++) for (let j = 0; j < VISIBLE; j++) {
      const k = (s * VISIBLE + j) * 2;
      sum += Math.hypot(pos[idx(s, j)] - start[k], pos[idx(s, j) + 1] - start[k + 1]);
    }
    S.swing = sum / (N * VISIBLE) / dt;
  };

  const data = new Float32Array(N * M * 4);
  const write = () => {
    for (let j = 0; j < M; j++) for (let s = 0; s < N; s++) {
      const k = idx(s, j), o = (j * N + s) * 4;
      data[o] = S.pos[k]; data[o + 1] = S.pos[k + 1]; data[o + 2] = S.rest[s]; data[o + 3] = S.vel[k];
    }
    upload(tex.nodes, data);
  };

  // the rattle: two loops whose loudness follows the strands met (dense) and the swing (sparse clacks)
  const sound = dt => {
    if (!snd.dense && pg.sound.ctx.state === 'running') {
      snd.dense = pg.sound.play('dense', { loop: true, gain: 0 });
      snd.sparse = pg.sound.play('sparse', { loop: true, gain: 0 });
    }
    const x = clampv((S.swing - SWING[0]) / (SWING[1] - SWING[0]), 0, 1);
    const lag = (v, goal) => v + (goal - v) * (1 - Math.exp(-dt / (goal > v ? 0.12 : 0.4)));
    snd.touch = lag(snd.touch, S.touch);
    snd.swing = lag(snd.swing, x * x * (3 - 2 * x));
    const t = pg.sound.ctx.currentTime;
    if (snd.dense) snd.dense.gain.gain.setTargetAtTime(snd.touch * 0.8, t, 0.02);
    if (snd.sparse) snd.sparse.gain.gain.setTargetAtTime(snd.swing, t, 0.02);
  };

  window.__curtain = S;

  return (time, rawDt) => {
    const down = !!pg.keys['1'];
    if (down && !S.key) reset();
    S.key = down;
    const dt = clampv(rawDt, 1 / 240, 1 / 30);
    S.now = time;
    step(dt);
    write();
    sound(dt);
    if (pg.tracker.ready) upload(tex.cam, pg.tracker.mirror);

    begin(gl, rt.curtain, [0, 0, 0, 0]);
    draw(sh.curtain, strip, { cam: view, instances: N, blend: 'premult', depthTest: false, depthWrite: false, uniforms: {
      sNodes: tex.nodes, sPaint: tex.paint, uStrand: [N, M, 2, 0.85 * 0.5 * ASP / N], uPic: [ASP, 0.505, 0, 0],
      uBead: [0.06, 0.0065, 0.22, 0.92], uLook: [0.12, 0.8, 0.97, 0.6] } });
    end(gl, rt.curtain);
    pass(sh.compose, null, [tex.cam, rt.curtain], { uComp: [0.3, 0.012, 2.5, 1] });
  };
});
