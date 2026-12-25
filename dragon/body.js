// The dragon's body: where every bone is, 60 times a second. It is a body with weight, not a film: the wings push it up on every
// down stroke, it leans into its turns, the neck leads, the legs swing, and the tail is a rope of 15 links that is dragged along.
// Units are the model's own (each wing is about 22 long); in the picture everything is SIZE times larger. x to the right of the
// picture, y up, z toward the camera; the person stands at z = 0. The same numbers as in the TouchDesigner version.

export const SIZE = 3.3;                 // how large the dragon is
export const FLIGHT = 2.2 / 3.3;         // in flight it is this much smaller: it passes close to the camera, and all of it should be seen
const G = 24.0;                          // gravity, units per second per second
const UP = [0, 1, 0];
const PI = Math.PI, TAU = 2 * Math.PI;

// hanging in the air, coming at the camera: head, chest and fore legs first, hind legs and tail behind; the wings are turned so
// that they show; aside: how far to the left or right of the person, nod: how much it bows its head, tuck: how much more the wing at
// the edge of the picture is folded
export const HOVER = { at: [0.0, -0.9, -7.25], aside: 5.3, nod: 0.36, tuck: 0.30, pitch: 0.26, twist: 0.80, reach: 0.55, spread: 0.75,
  drift: [0.30, 0.17], beat: 0.62, stroke: 0.24, lift: 0.34, tilt: 0.45, fold: 0.26 };
export const HOVER_Y = HOVER.at[1];
const EDGE = { x: 7.0, y: 3.1, z: 0.6, time: 6.6 };                       // once along the edge of the picture: half width, half height, how near
const FLY = { rx: 8.6, rz: 3.4, low: -2.0, time: 6.4, beat: 0.95, stroke: 0.60, lift: 0.16, tilt: 0.12 };      // once around the person
const FIRE = { breath: 0.85, sweep: 2.9, end: 0.95, side: 1.05, out: 0.45, back: 0.42 };   // breathing in, the sweep, coming back (seconds); how far the head turns (radians), how far the neck pulls back
const BODY = { move: [0.85, 0.9], turn: [1.0, 0.85] };                    // springs: how fast (times a second) and how damped the body follows
const HEAVE = 9.0;                                                        // how strongly a down stroke lifts the body

// ---------- vectors [x, y, z] and 3 x 3 matrices (nine numbers, row after row) ----------
const { sin, cos, sqrt, min, max, abs } = Math;
const clip = (x, a, b) => min(b, max(a, x));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => sqrt(dot(a, a));
const norm = v => mul(v, 1 / max(1e-9, len(v)));
const smooth = (a, b, x) => { const k = clip((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

const mm = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8]];
const mv = (a, v) => [a[0] * v[0] + a[1] * v[1] + a[2] * v[2], a[3] * v[0] + a[4] * v[1] + a[5] * v[2], a[6] * v[0] + a[7] * v[1] + a[8] * v[2]];
const flip = a => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
const column = (a, i) => [a[i], a[i + 3], a[i + 6]];

// turn vector -> matrix
function turns(rv) {
  const a = len(rv) + 1e-9, x = rv[0] / a, y = rv[1] / a, z = rv[2] / a, s = sin(a), c = 1 - cos(a);
  const xx = x * x, yy = y * y, zz = z * z;
  return [1 - c * (yy + zz), c * x * y - s * z, c * x * z + s * y,
    c * x * y + s * z, 1 - c * (xx + zz), c * y * z - s * x,
    c * x * z - s * y, c * y * z + s * x, 1 - c * (xx + yy)];
}
const turn = (axis, angle) => turns(mul(axis, angle));

// the smallest turn from direction a to direction b
function between(a, b) {
  const v = cross(a, b), c = dot(a, b);
  if (c < -0.9999) return turn(norm(cross(a, [0.01, 1.01, 0.01])), PI);
  const K = [0, -v[2], v[1], v[2], 0, -v[0], -v[1], v[0], 0], KK = mm(K, K), f = 1 / (1 + c);
  return [1 + KK[0] * f, K[1] + KK[1] * f, K[2] + KK[2] * f, K[3] + KK[3] * f, 1 + KK[4] * f, K[5] + KK[5] * f,
    K[6] + KK[6] * f, K[7] + KK[7] * f, 1 + KK[8] * f];
}

// turn matrix -> turn vector
function vec(R) {
  const c = clip((R[0] + R[4] + R[8] - 1) / 2, -1, 1), a = Math.acos(c);
  const v = [R[7] - R[5], R[2] - R[6], R[3] - R[1]];
  if (a > 3.1) {                                                 // nearly half way around: the axis comes from the matrix itself
    const S = [R[0] - c, (R[1] + R[3]) / 2, (R[2] + R[6]) / 2, (R[1] + R[3]) / 2, R[4] - c, (R[5] + R[7]) / 2, (R[2] + R[6]) / 2, (R[5] + R[7]) / 2, R[8] - c];
    const i = S[0] > S[4] ? (S[0] > S[8] ? 0 : 2) : (S[4] > S[8] ? 1 : 2), k = norm(column(S, i));
    return mul(k, a * (dot(k, v) >= 0 ? 1 : -1));
  }
  return mul(v, a < 1e-4 ? 0.5 : a / (2 * sin(a)));
}

// a body that looks along forward with its back toward up (the model looks along -z, back +y)
function frame(forward, up) {
  const f = norm(forward), r = norm(cross(f, up)), u = cross(r, f);
  return [r[0], u[0], -f[0], r[1], u[1], -f[1], r[2], u[2], -f[2]];
}

function quat(x, y, z, w) {
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}

// small errors add up: back to a true turn (the nearest one)
function tidy(R) {
  for (let k = 0; k < 3; k++) {
    const a = [R[4] * R[8] - R[5] * R[7], R[5] * R[6] - R[3] * R[8], R[3] * R[7] - R[4] * R[6]];
    const b = [R[2] * R[7] - R[1] * R[8], R[0] * R[8] - R[2] * R[6], R[1] * R[6] - R[0] * R[7]];
    const c = [R[1] * R[5] - R[2] * R[4], R[2] * R[3] - R[0] * R[5], R[0] * R[4] - R[1] * R[3]];
    const d = R[0] * a[0] + R[1] * a[1] + R[2] * a[2];
    const T = [...a, ...b, ...c];
    R = R.map((x, i) => 0.5 * (x + T[i] / d));
  }
  return R;
}

// A value with weight that is pulled to a goal: hz = how fast, damp = 1 no overshoot, below 1 it swings past.
class Spring {
  constructor(value, hz, damp) { this.x = value; this.v = 0; this.w = TAU * hz; this.d = damp; }
  to(goal, dt, push = 0) {
    this.v += (this.w * this.w * (goal - this.x) - 2 * this.d * this.w * this.v + push) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}
class Spring3 {
  constructor(value, hz, damp) { this.x = [...value]; this.v = [0, 0, 0]; this.w = TAU * hz; this.d = damp; }
  to(goal, dt) {
    const ww = this.w * this.w, dw = 2 * this.d * this.w;
    this.v = this.v.map((v, i) => v + (ww * (goal[i] - this.x[i]) - dw * v) * dt);
    this.x = this.x.map((x, i) => x + this.v[i] * dt);
    return this.x;
  }
}

export class Dragon {
  constructor(data) {
    this.names = data.names; this.parent = data.parent; this.pivot = data.pivot;
    this.poses = data.poses;                                     // 0 threatening in the air, 1 gliding, 2 at rest (wings folded), 3 roaring
    const n = this.n = this.names.length, names = this.names, parent = this.parent, pivot = this.pivot;
    const ix = this.ix = {};
    names.forEach((k, i) => { ix[k] = i; });
    const depth = parent.map(() => 0);
    this.levels = [];
    for (let i = 0; i < n; i++) {
      depth[i] = parent[i] < 0 ? 0 : depth[parent[i]] + 1;
      if (depth[i] > 0) (this.levels[depth[i] - 1] ||= []).push(i);
    }
    this.order = this.levels.flat();                             // every bone after the one it hangs on
    this.offset = parent.map((p, i) => (p >= 0 ? sub(pivot[i], pivot[p]) : [0, 0, 0]));
    this.side = names.map(k => (k.endsWith('.R') ? 1 : k.endsWith('.L') ? -1 : 0));
    const pick = t => names.map((k, i) => (t(k) ? i : -1)).filter(i => i >= 0);
    this.group = {
      wing: pick(k => k.startsWith('wing')),
      leg: pick(k => !k.startsWith('wing') && ['upperArm.', 'forearm.', 'foot', 'toe', 'thigh', 'lowerLeg', 'ankle'].some(s => k.includes(s))),
      neck: pick(k => k.startsWith('neck') || k === 'head'),
      mouth: pick(k => k.startsWith('jaw') || k.startsWith('tongue')),
      eye: pick(k => k.startsWith('eye')),
      tail: pick(k => k.startsWith('tail')),
      trunk: pick(k => ['chest', 'spine1', 'spine2', 'pelvis'].includes(k)),
    };
    this.hind = this.group.leg.filter(i => ['thigh', 'lowerLeg', 'ankle', 'foot_back'].includes(names[i].split('.')[0]) || (names[i].includes('toe') && names[i].includes('back')));
    this.onHead = this.order.filter(i => /^(jaw|tongue|eye)/.test(names[i]));
    this.neck = ['neck1', 'neck2', 'neck3', 'neck4', 'head'].map(k => ix[k]);
    this.tail = Array.from({ length: 15 }, (_, k) => ix['tail' + (k + 1)]);
    const t = this.tail.map(i => pivot[i]);
    const links = t.slice(1).map((q, k) => sub(q, t[k]));        // bind direction and length of every tail link
    links.push(mul(sub(t[14], t[13]), 2.6));
    this.linklen = links.map(len);
    this.linkdir = links.map((q, k) => mul(q, 1 / this.linklen[k]));
    this.along = links.map((_, k) => k / (links.length - 1));
    // wing fingers: which way each bone runs, to bend it across its own length
    this.run = parent.map(() => [0, 0, 0]);
    for (const i of this.group.wing) {
      const k = parent.indexOf(i);
      const d = k >= 0 ? sub(pivot[k], pivot[i]) : sub(pivot[i], pivot[parent[i]]);
      this.run[i] = norm([d[0], 0, d[2]]);
    }
    const arm = { wing_upperArm: 0.0, wing_forearm: 0.30, wing_hand: 0.50 };
    this.outer = names.map(k => arm[k.slice(0, -2)] ?? (k.startsWith('wing') && /\d/.test(k[k.length - 3]) ? 0.6 + 0.12 * +k[k.length - 3] : 0));      // how far out on the wing a bone sits: it follows this much later
    this.out = new Float32Array(n * 12);
    this.reset();
  }

  reset(x = 0.0, hx = null) {
    this.t = 0.0; this.x0 = x;                                   // x0: where the person is
    this.hx = this.hx_goal = hx === null ? HOVER.aside : hx;     // where it hangs, beside the person: to the right (+) or left
    this.mode = 'hover'; this.since = 0.0; this.way = 1.0; this.edge = false;
    this.trail = [];                                             // where its hips have been, for the tail
    this.pos = new Spring3(this._hover_at(), ...BODY.move);
    this.R = this._hover_turn();
    this.spin = [0, 0, 0];
    this.phase = 0.0; this.beat = HOVER.beat; this.stroke = HOVER.stroke;
    this.lift = HOVER.lift; this.tilt = HOVER.tilt;
    this.fold = new Spring(HOVER.fold, 1.1, 0.75); this.foldgoal = 0.0;
    this.flying = new Spring(0.0, 0.8, 1.0);
    this.small = new Spring(1.0, 0.7, 1.0);
    this.heave = new Spring(0.0, 0.55, 0.45);
    this.look = new Spring3([0, 0, 1], 1.5, 0.72);
    this.coil = new Spring(0.0, 1.9, 0.6);
    this.jaw = new Spring(0.0, 3.2, 0.6);
    this.legs = new Spring3([0, 0, 0], 1.0, 0.35);
    this.acc = [0, 0, 0];
    this.rope = null;
    this.flame = 0.0;                                            // how hard it breathes fire now, 0..1
    this.charge = 0.0;                                           // the glow that rises through chest and throat before the fire
    this.alpha = 0.0; this.speed = 0.0;
    this.beats = 0;                                              // down strokes so far
    this.pose();
  }

  get lean() { return clip(this.hx / 2.7, -1, 1); }

  // how many units of the picture's space one unit of the model is, now
  get world() { return SIZE * this.small.x; }

  // ---------- what it can be told to do ----------
  // once around the person, or (edge) once along the edge of the picture. way 1: to the right first
  fly(way = 1.0, edge = false) {
    if (this.mode === 'hover' || (this.mode === 'fire' && this.t - this.since < FIRE.breath * 0.8)) {
      Object.assign(this, { mode: 'fly', since: this.t, way, alpha: 0.0, speed: 0.0, edge });
      if (this.rope) {                                           // the tail starts from where it hangs now
        const end = add(this.Tw[this.ix.tail15], mul(this.rope[14], this.linklen[14]));
        this.trail = [end, ...[...this.tail].reverse().map(i => [...this.Tw[i]]), [...this.Tw[this.ix.pelvis]]];
      }
      return true;
    }
    return false;
  }

  fire(side = 1.0) {
    if (this.mode !== 'hover') return false;
    this.mode = 'fire'; this.since = this.t; this.way = side;
    return true;
  }

  _hover_at() {
    const t = this.t, a = HOVER.at;
    return [this.hx + HOVER.drift[0] * sin(t * 0.53), a[1] + HOVER.drift[1] * sin(t * 0.71 + 1.0), a[2] + 0.33 * sin(t * 0.37)];
  }

  _hover_turn(more = 0.0) {
    const a = HOVER.pitch + more;
    const sway = 0.10 * sin(this.t * 0.53 + 0.6) - 0.24 * this.lean;               // turned to the camera from where it hangs
    return frame([sin(sway) * cos(a), sin(a), cos(sway) * cos(a)], [0.0, cos(a), -sin(a)]);      // chest up, belly to the camera
  }

  _path(a) {
    if (this.edge) {                                             // two straight lines and two half circles, starting at the middle of the top
      const h = EDGE.y, w = EDGE.x - EDGE.y, whole = 4 * w + TAU * h;
      let q = (a / TAU) % 1;
      if (q < 0) q += 1;
      const s = q * whole;
      let x, y;
      if (s < w) { x = s; y = h; }
      else if (s < w + PI * h) { q = (s - w) / h; x = w + h * sin(q); y = h * cos(q); }
      else if (s < 3 * w + PI * h) { x = w - (s - w - PI * h); y = -h; }
      else if (s < 3 * w + TAU * h) { q = (s - 3 * w - PI * h) / h; x = -w - h * sin(q); y = -h * cos(q); }
      else { x = -w + (s - 3 * w - TAU * h); y = h; }
      const z = HOVER.at[2] + (EDGE.z - HOVER.at[2]) * smooth(0.25, 1.7, a) * (1 - smooth(TAU - 1.7, TAU - 0.25, a));      // from behind the person to the front and back again
      const k = 1 - z * SIZE * FLIGHT / 46.0;                    // the same place in the picture, however far it is
      const p = [this.way * x * k, (y - 0.5) * k, z];
      return add(p, mul(sub(this._hover_at(), p), 1 - smooth(0.0, 0.7, a) + smooth(TAU - 0.9, TAU - 0.1, a)));
    }
    const s = sin(a), c = cos(a), back = HOVER.at[1] + 1.8, hz = HOVER.at[2];
    const y = back + (FLY.low - back) * (1 - c) / 2;
    const z = c < 0 ? -FLY.rz * c : hz * c * (1 + 0.25 * s * s);
    const p = [this.x0 + this.way * FLY.rx * s, y, z];
    return add(p, mul(sub(this._hover_at(), p), 1 - smooth(0.0, 0.9, a) + smooth(TAU - 1.0, TAU - 0.1, a)));
  }

  step(dt) {
    dt = clip(dt, 1e-4, 0.05);
    const m = max(1, Math.ceil(dt / 0.0085));
    for (let i = 0; i < m; i++) this._move(dt / m);
    this.pose();
    this._swing_tail(dt, m);
  }

  _move(dt) {
    this.t += dt;
    this.hx += (this.hx_goal - this.hx) * min(1.0, dt * 0.9);
    const el = this.t - this.since;
    let goal = this._hover_at(), wantR = this._hover_turn();
    let { beat, stroke, lift, tilt, fold } = HOVER, fly = 0.0;
    let coil = 0.05 * sin(this.t * 0.9);
    let jaw = 0.06 + 0.05 * max(0.0, sin(this.t * 0.8)), charge = 0.0;
    this.flame = 0.0;
    const eye = this.head;
    const ahead = norm([0.25 * sin(this.t * 0.43) - eye[0] * 0.8, -eye[1] * 0.9, 46.0 / this.world - eye[2]]);                    // into the camera, looking about a little
    let look = norm(add(ahead, [0.16 * sin(this.t * 0.61) + 0.07 * sin(this.t * 1.7), 0.05 * sin(this.t * 0.9) - HOVER.nod, 0.0]));
    if (this.mode === 'fly') {
      const T = this.edge ? EDGE.time : FLY.time;
      const crouch = 0.42;                                       // it gathers itself, then goes
      const want = TAU / (T - 1.0) * smooth(crouch, crouch + 1.0, el) * (1 - 0.55 * smooth(TAU * 0.80, TAU, this.alpha));
      this.speed += (want - this.speed) * min(1.0, dt * 5);
      this.alpha += this.speed * dt;
      const a = min(this.alpha, TAU);
      goal = this._path(a);
      if (el < crouch + 0.25) goal = add(goal, mul([-this.way * 1.4, -1.8, 0.0], sin(PI * min(1.0, el / (crouch + 0.25)))));
      const leave = smooth(0.25, 1.15, el), land = smooth(TAU * 0.80, TAU * 0.985, this.alpha);
      fly = leave * (1 - land);
      const v = this.pos.v;
      const tan = sub(this._path(min(a + 0.35, TAU + 0.3)), this._path(a - 0.05));
      let f = norm(add(norm(tan), mul(v, 0.5 / 14.0)));
      const up = this.edge ? norm(add(mul(this.acc, 0.55), [0, G, 15.0])) : norm(add(mul(this.acc, 0.85), [0, G, 0]));     // leans so that its own weight and the turn pull straight down through it
      f = norm(add(f, mul(up, 0.10)));
      const flight = frame(f, up);
      if (fly > 0.5 || land < 0.5) wantR = leave > 0.35 ? flight : this._hover_turn(-0.35);
      if (land > 0.5) wantR = this._hover_turn(0.30 * (1 - smooth(TAU * 0.93, TAU, this.alpha)));           // rears up to brake
      if (fly > 0.3) look = norm(add(sub(this._path(min(a + 0.75, TAU)), this._path(a)), [0, 1.5, 0]));
      const climb = max(0.0, v[1]) / 6.0;
      const push = !this.edge ? 1.0 - 0.75 * smooth(TAU * 0.30, TAU * 0.42, this.alpha) + 0.75 * smooth(TAU * 0.56, TAU * 0.64, this.alpha)
        : 1.0 - 0.6 * smooth(1.0, 5.0, -v[1]);                   // glides past in front, beats again to climb
      stroke = FLY.stroke * (0.12 + 0.88 * push) * (1 + 0.25 * min(1.0, climb));
      beat = FLY.beat * (0.7 + 0.3 * push + 0.35 * land);
      lift = FLY.lift + 0.10 * (1 - push); tilt = FLY.tilt;
      fold = 0.12 + 0.10 * push + 0.42 * (1 - push);             // and with half closed wings, so they do not sweep through the camera
      if (el < crouch) { lift = 0.62; stroke = 0.12; }           // wings up, ready
      if (land > 0.3) { stroke = 0.50; lift = 0.42; tilt = HOVER.tilt; fold = HOVER.fold * 0.6; }
      if (this.alpha >= TAU && el > T * 0.6) { this.mode = 'hover'; this.since = this.t; }
    } else if (this.mode === 'fire') {
      const b = FIRE.breath, s = FIRE.sweep, e = FIRE.end;
      let k = smooth(0.0, 1.0, (el - b) / s);
      k += 0.15 * sin(TAU * k);                                  // slower through the middle, straight at the camera
      const face = Math.atan2(-eye[0], 46.0 / this.world - eye[2]);                    // where the camera is from here
      const lim = q => (q * this.lean > 0 ? FIRE.out : FIRE.side);                     // it turns less toward the near edge of the picture
      const a0 = this.way * lim(this.way), a1 = -this.way * lim(-this.way);
      let side = k < 0.5 ? a0 * (1 - 2 * k) : a1 * (2 * k - 1);
      if (el < b) side = a0 * smooth(0.0, b * 0.8, el);
      else if (el > b + s) side = a1 * (1 - smooth(0.0, e * 0.8, el - b - s));
      const down = 0.02 + 0.10 * cos(side * 1.5);
      look = norm([sin(side + face), -down, cos(side + face)]);
      const breath = smooth(0.0, b, el) * (1 - smooth(b, b + 0.22, el));
      coil = FIRE.back * breath - 0.26 * smooth(b, b + 0.25, el) * (1 - smooth(b + s, b + s + 0.5, el));
      jaw = 1.0 * smooth(b * 0.78, b * 1.02, el) * (1 - smooth(b + s, b + s + 0.35, el)) + 0.12 * breath;
      this.flame = smooth(b * 0.98, b + 0.18, el) * (1 - smooth(b + s - 0.15, b + s + 0.12, el));
      charge = smooth(0.05, b, el) * (1 - smooth(b + s, b + s + 0.6, el));
      wantR = mm(turn(UP, 0.30 * side), this._hover_turn(0.16 * breath - 0.10 * this.flame));               // the shoulders go along with the head
      goal = add(goal, [0.0, 0.6 * breath, -1.6 * this.flame + 0.6 * breath]);
      lift = 0.30 + 0.20 * breath; stroke = 0.30; beat = 0.62 + 0.2 * this.flame;
      if (el > b + s + e) { this.mode = 'hover'; this.since = this.t; }
    }
    this.charge += (charge - this.charge) * min(1.0, dt * 9);
    const q = min(1.0, dt * 4.5);
    this.beat += (beat - this.beat) * q;
    this.stroke += (stroke - this.stroke) * q;
    this.lift += (lift - this.lift) * q;
    this.tilt += (tilt - this.tilt) * q;
    this.flying.to(fly, dt);
    this.small.to(1.0 + (FLIGHT - 1.0) * (this.mode === 'fly' && this.alpha < TAU * 0.86 ? 1.0 : 0.0), dt);
    this.fold.to(max(fold, this.foldgoal), dt);
    const ph = this.phase;
    this.phase = (ph + dt * TAU * this.beat * (sin(ph) > 0 ? 1.12 : 0.90)) % TAU;      // down a little faster than up
    if (this.phase < ph) this.beats++;
    // the down stroke pushes the body up, then its weight takes it down again
    this.heave.to(0.0, dt, HEAVE * (this.stroke / 0.45) * (sin(this.phase) + 0.12));
    const v = this.pos.v;
    this.pos.to(goal, dt);
    const m = min(1.0, dt * 6);
    this.acc = this.acc.map((x, i) => x + ((this.pos.v[i] - v[i]) / dt - x) * m);
    // the body turns like something heavy
    const w = TAU * (BODY.turn[0] + 0.7 * clip(this.flying.x, 0, 1)), d = BODY.turn[1];
    const e = vec(mm(wantR, flip(this.R)));
    this.spin = this.spin.map((x, i) => x + (w * w * e[i] - 2 * d * w * x) * dt);
    this.R = tidy(mm(turn(norm(this.spin), len(this.spin) * dt), this.R));
    this.look.to(look, dt);
    this.coil.to(coil, dt);
    this.jaw.to(jaw, dt);
    const local = mv(flip(this.R), this.acc);
    this.legs.to(local.map(x => clip(-x * 0.035, -0.5, 0.5)), dt);
  }

  pose() {
    const { ix, group: g, names, n, poses } = this, f = clip(this.flying.x, 0, 1), h = 1 - f;
    const w = [0, 1, 2, 3].map(() => new Float64Array(n));
    const ph = this.phase, A = this.stroke;
    const up = max(0.0, -sin(ph - 0.35));                        // half folded on the way up, open on the way down
    const fo = clip(clip(this.fold.x, 0, 1) + (0.10 + 0.34 * f) * up * min(1.0, A / 0.4), 0, 1);
    for (const i of g.wing) {
      const x = clip(fo + HOVER.tuck * h * clip(-this.side[i] * this.lean, 0, 1), 0, 1);
      w[1][i] = 1 - x; w[2][i] = x;
    }
    for (const i of g.trunk) w[1][i] = 1.0;
    for (const i of g.leg) { w[1][i] = f; w[2][i] = 0.35 * h; w[0][i] = 0.65 * h; }
    for (const i of this.hind) { w[1][i] = 1.0; w[2][i] = 0.0; w[0][i] = 0.0; }        // hind legs always trail behind
    for (const i of g.neck) { w[0][i] = h; w[1][i] = f; }
    const j = clip(this.jaw.x, 0, 1.15);
    for (const i of g.mouth) { w[2][i] = 1 - j; w[3][i] = j; }
    for (const i of g.eye) w[2][i] = 1.0;
    for (const i of g.tail) w[1][i] = 1.0;
    const D = [], rv = [];
    for (let i = 0; i < n; i++) {
      const q = [0, 1, 2, 3].map(c => w[0][i] * poses[0][i][c] + w[1][i] * poses[1][i][c] + w[2][i] * poses[2][i][c] + w[3][i] * poses[3][i][c]);
      const l = Math.hypot(...q);
      D.push(quat(q[0] / l, q[1] / l, q[2] / l, q[3] / l));
      rv.push([0, 0, 0]);
    }
    const more = (k, x, y, z) => { const r = rv[ix[k]]; r[0] += x; r[1] += y; r[2] += z; };
    // wings: the arm swings about a tilted hinge, everything farther out follows later and bends against the air
    for (const i of g.wing) {
      const late = this.outer[i], rate = sin(ph - late * 1.15);  // > 0 on the way down: the air bends the wing up
      const across = cross(mv(D[i], this.run[i]), UP);
      const bend = A * (late > 0.55 ? 0.20 : late > 0 ? 0.34 : 0.0) * rate - (late > 0.55 ? 0.05 : 0) + (late === 0.30 ? 0.05 : 0);
      rv[i] = mul(across, bend / (len(across) + 1e-6));
    }
    for (const [s, k] of [[1.0, '.R'], [-1.0, '.L']]) {
      const i = ix['wing_upperArm' + k];
      const th = this.lift + A * cos(ph) + 0.03 * sin(this.t * 1.3 + s);
      const pro = -0.30 * A * sin(ph) * (0.5 + 0.5 * f) + HOVER.twist * h;             // front edge down on the way down
      D[i] = mm(mm(turn([0.0, sin(this.tilt) * s, cos(this.tilt) * s], th), turn([1, 0, 0], pro)), D[i]);
    }
    // legs hang and swing
    const [lx, ly, lz] = this.legs.x;
    for (const [k, much] of [['thigh', 1.0], ['lowerLeg', 0.8], ['upperArm', 0.8], ['forearm', 0.6]]) {
      for (const s of ['.R', '.L']) more(k + s, (lz - ly * 0.5) * much + 0.04 * sin(this.t * 1.1 + much * 3), 0.0, lx * much * 0.5);
    }
    // in front of the camera the fore legs reach out to both sides of the person, claws first; the hind legs lie back along the tail
    for (const [s, k] of [[1.0, '.R'], [-1.0, '.L']]) {
      more('upperArm' + k, HOVER.reach * h, 0.0, s * HOVER.spread * h);
      more('forearm' + k, -0.35 * HOVER.reach * h, 0.0, -s * 0.25 * HOVER.spread * h);
      more('foot_front' + k, -0.30 * HOVER.reach * h, 0.0, -s * 0.55 * HOVER.spread * h);
    }
    // neck: pulled back like a bow, or thrown forward
    [1.0, 0.8, -0.5, -0.8, -0.5].forEach((k, i) => { rv[this.neck[i]][0] += this.coil.x * k; });
    more('spine2', -0.05 * sin(ph) * A, 0, 0);
    rv[ix.chest] = [0, 0, 0];
    for (let i = 0; i < n; i++) D[i] = mm(turns(rv[i]), D[i]);
    const R = new Array(n), T = new Array(n), { parent, offset } = this;
    R[ix.chest] = this.R;
    T[ix.chest] = add(this.pos.x, [0.0, this.heave.x, 0.0]);
    const hang = i => { const p = parent[i]; R[i] = mm(R[p], D[i]); T[i] = add(T[p], mv(R[p], offset[i])); };
    this.order.forEach(hang);
    // the neck turns the head to where it looks: all its bones share the turn
    const head = ix.head;
    const roll = norm(add(mul(UP, 0.9), mul(column(this.R, 1), 0.15 + 0.6 * f)));
    let e = vec(mm(frame(norm(this.look.x), roll), flip(R[head])));
    const a = len(e);
    if (a > 2.5) e = mul(e, 2.5 / a);
    let share = 0;
    [0.16, 0.20, 0.22, 0.20, 0.22].forEach((part, k) => {
      share += part;
      const i = this.neck[k], p = parent[i];
      T[i] = add(T[p], mv(R[p], offset[i]));
      R[i] = mm(turns(mul(e, share)), R[i]);
    });
    this.onHead.forEach(hang);
    this.D = D; this.Rw = R; this.Tw = T;
    this.head = T[head];
    this.mouth = add(T[ix.jaw], mv(R[head], [0.0, -0.05, -1.35]));
    this.aim = mul(column(R[head], 2), -1);
    if (!this.rope) this._swing_tail(0.01, 1);
  }

  // The tail's own curve. In the air in front of the camera it hangs, sweeps to one side and rises at its end; in flight it is nearly straight.
  _curls(f) {
    const t = this.t, h = 1 - f;
    return this.along.map((s, k) => turns([
      h * (0.02 - 0.10 * s) + 0.030 * sin(t * 1.25 - k * 0.45) * (0.5 + 0.8 * s),
      h * (0.06 + 0.25 * sin(clip(s * 1.25 - 0.08, 0, 1) * PI) * (1 + 0.12 * sin(t * 0.33)) - 0.42 * clip(s - 0.72, 0, 1)) + 0.035 * sin(t * 0.83 - k * 0.38) * (0.4 + s),
      0]));
  }

  // Fifteen links with weight: each is pulled to where the one before it points, but it is late, swings past, is dragged back by the
  // air and by every push the body gets. So a turn or a jolt runs down the tail like down a whip.
  _swing_tail(dt, m) {
    const b = this.ix.pelvis, f = clip(this.flying.x, 0, 1), s = this.along, n = s.length;
    const D = this.tail.map(i => this.D[i]), C = this._curls(f).map((c, k) => mm(c, D[k]));
    const R0 = this.Rw[b], hip = this.Tw[b];
    if (this.mode !== 'fly' && f < 0.02) this.trail = [];
    else {
      const last = this.trail[this.trail.length - 1], d = last && sub(hip, last);
      if (!last || dot(d, d) > 0.04) { this.trail = this.trail.slice(-260); this.trail.push([...hip]); }
    }
    let back = null;
    const follow = f * 0.9;
    if (this.trail.length > 3 && follow > 0.02) {                // in flight it goes where the hips have been
      const q = [...this.trail].reverse(), far = [0];
      for (let i = 1; i < q.length; i++) far.push(far[i - 1] + len(sub(q[i], q[i - 1])));
      const end = far[far.length - 1];
      let at = 0, seg = 0;
      const place = x => {
        x = min(x, end);
        while (seg < far.length - 2 && far[seg + 1] < x) seg++;
        const w = far[seg + 1] > far[seg] ? clip((x - far[seg]) / (far[seg + 1] - far[seg]), 0, 1) : 0;
        return add(q[seg], mul(sub(q[seg + 1], q[seg]), w));
      };
      let p = place(0);
      back = this.linklen.map(l => {
        at += l;
        const p2 = place(at), d = sub(p2, p), k = len(d);
        p = p2;
        return k > 0.2 ? mul(d, 1 / k) : [0, 0, 0];
      });
    }
    const start = !this.rope;
    if (start) { this.rope = s.map(() => [0, 0, 0]); this.ropev = s.map(() => [0, 0, 0]); m = 1; }
    const v = this.pos.v, air = [-v[0] * 0.045 - this.acc[0] * 0.022, -v[1] * 0.045 - this.heave.v * 0.10 - this.acc[1] * 0.022 - 0.10 * (1 - f), -v[2] * 0.045 - this.acc[2] * 0.022];
    const e = dt / m;
    const { rope, ropev, linkdir } = this;
    for (let r = 0; r < m; r++) {
      let R = R0;
      for (let k = 0; k < n; k++) {
        let want = mv(mm(R, C[k]), linkdir[k]);
        if (back) want = add(mul(want, 1 - follow), mul(back[k], follow));
        if (start) rope[k] = want;
        else {
          const w = TAU * (2.3 - 1.25 * s[k]);
          let goal = add(want, mul(air, 0.15 + 0.85 * s[k]));
          goal = mul(goal, 1 / len(goal));
          ropev[k] = ropev[k].map((x, i) => x + (w * w * (goal[i] - rope[k][i]) - 2 * 0.42 * w * x) * e);
          const d = add(rope[k], mul(ropev[k], e));
          rope[k] = mul(d, 1 / len(d));
        }
        R = mm(R, D[k]);
        R = mm(between(mv(R, linkdir[k]), rope[k]), R);
      }
    }
    let R = R0, x = add(hip, mv(R0, this.offset[this.tail[0]]));
    this.tail.forEach((i, k) => {
      R = mm(R, D[k]);
      R = mm(between(mv(R, linkdir[k]), rope[k]), R);
      this.Rw[i] = R; this.Tw[i] = x;
      x = add(x, mul(rope[k], this.linklen[k]));
    });
  }

  // Three texels a bone: a point p of the model goes to M (3 x 3) p + the fourth column, in the picture's space (SIZE times larger, less in flight).
  bones() {
    const o = this.out, Z = this.world;
    for (let i = 0; i < this.n; i++) {
      const R = this.Rw[i], T = sub(this.Tw[i], mv(R, this.pivot[i]));
      for (let r = 0; r < 3; r++) {
        o[i * 12 + r * 4] = R[r * 3] * Z; o[i * 12 + r * 4 + 1] = R[r * 3 + 1] * Z; o[i * 12 + r * 4 + 2] = R[r * 3 + 2] * Z;
        o[i * 12 + r * 4 + 3] = T[r] * Z;
      }
    }
    return o;
  }
}
