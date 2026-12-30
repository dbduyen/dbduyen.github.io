// The people in the picture, for the pieces that dress a body (robot, wings): which face goes with which body, their smoothed
// points, where the back is, which way everybody faces, and their outlines for the body mask. Pixels of 1280 x 720, y up.
const W = 1280, H = 720;
const SEEN = 0.5;            // a body point counts when MediaPipe's visibility for it is above this
const FACE_KEEP = 0.3;       // seconds the last face still counts after MediaPipe loses it
const HOLD = 0.35;           // seconds a new facing (front, side, back) must hold before it counts
const SIDE_ON = 0.3;         // side on: the shoulders look narrower than this share of their width square on
const LOST = 2.0;            // seconds without a body before its shape is dropped
const WIDE = 0.9;            // shoulder width / torso length facing the camera squarely
const BLADES = 0.24;         // the middle of the back this share of the torso below the shoulders
const FACE_IDS = [234, 454, 10, 152, 1];   // the sides of the face by the ears, top of the forehead, chin, nose tip
const FILTER = [1.2, 0.015, 1.0];          // 1 euro filter: cut-off when still (Hz), speed factor, cut-off for the speed
export const MOST = 3;       // people at once
export { SEEN, FACE_KEEP, FACE_IDS, FILTER, LOST };

// ---------- small vector helpers ----------
export const add = (a, b) => a.map((x, i) => x + b[i]);
export const sub = (a, b) => a.map((x, i) => x - b[i]);
export const scl = (a, k) => a.map(x => x * k);
export const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(...a);
export const unit = a => { const l = len(a) || 1; return a.map(x => x / l); };
export const mean = a => a.reduce((s, x) => s + x, 0) / a.length;

export const newFilter = x => ({ p: x.map(q => q.slice()), v: x.map(() => [0, 0, 0]) });
export function euro(f, x, dt, F) {
  // 1 euro filter (Casiez, Roussel, Vogel, CHI 2012) on a list of points [x, y, z]
  for (let i = 0; i < x.length; i++) for (let c = 0; c < 3; c++) {
    const v = (x[i][c] - f.p[i][c]) / dt;
    f.v[i][c] += (v - f.v[i][c]) / (1 + 1 / (2 * Math.PI * F[2] * dt));
    const cut = F[0] + F[1] * Math.abs(f.v[i][c]);
    f.p[i][c] += (x[i][c] - f.p[i][c]) / (1 + 1 / (2 * Math.PI * cut * dt));
  }
}
// follows a list of numbers smoothly; pos keeps them by name
export function follow(pos, name, v, dt, rate = 12) {
  const old = pos[name];
  pos[name] = !old || old.length !== v.length ? v.slice() : old.map((o, i) => o + (v[i] - o) * Math.min(1, dt * rate));
  return pos[name];
}
const turnTo = (a, b, k) => a + ((((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * k;
const wrapPi = a => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

export class Person {
  constructor(time) {
    Object.assign(this, { born: time, there: time, seen: -10, seen_face: -10, face_ok: false, face_pts: null, pose_raw: null, pose: null, pose_f: null, faceId: -1, bodyId: -1,
      size: null, wide: WIDE, span: null, facing: 0, face_t: 0, back: false, way: 1, yaw: 0, place: null, head: null, pos: {}, body: new Float32Array(10 * 4) });
  }

  // the face counts now: { pts } still fresh, or null
  face(time) { return this.face_pts && time - this.seen_face < FACE_KEEP ? this.face_pts : null; }

  // the frame round the face, or round the head when the face is turned away: [x, y middle, half width, half height], or null
  frame(time) {
    const f = this.face(time);
    if (f) return [(f[0][0] + f[1][0]) / 2, (f[2][1] + f[3][1]) / 2, Math.abs(f[1][0] - f[0][0]) / 2 * 1.15 + 6, Math.abs(f[2][1] - f[3][1]) / 2 * 1.1 + 6];
    if (!this.head || time - this.seen >= 0.3) return null;
    const r = this.head[2] * 1.3;
    return [this.head[0], this.head[1], r, r * 1.2];
  }

  step(dt, time) {
    if (this.face_ok) this.seen_face = time;
    if (this.face_ok || this.pose_raw) this.there = time;
    const raw = this.pose_raw;                                       // smooth the body points
    if (!raw) this.pose = null;
    else {
      const x = raw.map(q => q.slice(0, 3));
      if (!this.pose_f || !this.pose) this.pose_f = newFilter(x); else euro(this.pose_f, x, dt, FILTER);
      this.pose = raw.map((q, i) => [...this.pose_f.p[i], q[3]]);
    }
    if (this.turn(dt, this.pose, time - this.seen_face < FACE_KEEP)) this.seen = time;
    if (time - this.seen >= LOST) this.body[6 * 4] = 0;             // no body for a while: no body shape
  }

  // where the back is, which way this one faces
  turn(dt, pose, face) {
    if (!pose || pose[11][3] < SEEN || pose[12][3] < SEEN) return false;
    const sl = pose[11].slice(0, 2), sr = pose[12].slice(0, 2);
    const midS = scl(add(sl, sr), 0.5);
    const hips = pose[23][3] > SEEN && pose[24][3] > SEEN && Math.min(pose[23][1], pose[24][1]) > 0;
    const across = sl[0] - sr[0];
    const wide = Math.abs(across) / this.wide;
    let torso;
    if (hips) torso = len(sub(midS, scl(add(pose[23].slice(0, 2), pose[24].slice(0, 2)), 0.5)));
    else if (this.size === null || face) torso = wide;
    else torso = Math.max(this.size, wide);
    if (this.size !== null) torso = Math.min(Math.max(torso, this.size * 0.7), this.size * 1.4);
    this.size = this.size === null ? torso : this.size + (torso - this.size) * Math.min(1, dt * 1.2);
    const size = this.size;
    if (face && hips) this.wide = Math.max(Math.min(1.1, Math.abs(across) / size), this.wide - 0.01 * dt);
    this.span = this.span === null ? Math.abs(across) : Math.max(Math.abs(across), this.span * (1 - 0.05 * dt));
    let flip = across;
    if (hips) flip += 0.8 * (pose[23][0] - pose[24][0]);
    const want = Math.abs(across) < SIDE_ON * this.span ? 1 : (face ? 0 : (flip < 0 ? 2 : 0));
    if (want !== this.facing) {
      this.face_t += dt;
      if (this.face_t > HOLD) { this.facing = want; this.face_t = 0; }
    } else this.face_t = 0;
    this.back = this.facing === 2;
    if (this.facing === 1) this.way = pose[11][2] < pose[12][2] ? -1 : 1;
    const yaw = [0, this.way * Math.PI / 2, Math.PI][this.facing];
    this.yaw = wrapPi(turnTo(this.yaw, yaw, Math.min(1, dt * 5)));
    const v = sl[0] > sr[0] ? sub(sl, sr) : sub(sr, sl);
    const roll = Math.atan2(v[1], v[0]) * Math.min(1, Math.abs(across) / (0.4 * size));
    const down = sub(midS, scl([-Math.sin(roll), Math.cos(roll)], size * BLADES));
    this.place = follow(this.pos, 'place', [down[0], down[1], roll], dt, 10);
    this.outline(pose, size);
    return true;
  }

  // body_data: the outline for the mask (pixels, y up). Points not seen are put far away so they draw nothing.
  outline(pose, size) {
    const far = [-1e5, -1e5];
    const pt = i => (pose[i][3] > SEEN ? pose[i].slice(0, 2) : far);
    const sl = pose[11].slice(0, 2), sr = pose[12].slice(0, 2);
    let hl = pt(23), hr = pt(24);
    if (hl[0] < -1e4 || hr[0] < -1e4) { hl = sub(sl, [0, size * 1.2]); hr = sub(sr, [0, size * 1.2]); }
    const ears = [7, 8].filter(i => pose[i][3] > SEEN).map(i => pose[i].slice(0, 2));
    const head = ears.length ? scl(ears.reduce(add), 1 / ears.length)
      : (pose[0][3] > SEEN ? pose[0].slice(0, 2) : add(scl(add(sl, sr), 0.5), [0, size * 0.45]));
    const headR = Math.max(ears.length === 2 ? 0.62 * len(sub(ears[0], ears[1])) : 0, 0.2 * size);
    this.head = [head[0], head[1], headR];
    const put = (i, v) => this.body.set(v, i * 4);
    put(0, [...sl, ...sr]);
    put(1, [...pt(13), ...pt(14)]);
    put(2, [...pt(15), ...pt(16)]);
    put(3, [...hl, ...hr]);
    put(4, [head[0], head[1], headR, size]);
    put(5, [...pt(19), ...pt(20)]);
    put(6, [1, 0, 0, 0]);
    put(7, [...pt(25), ...pt(26)]);
    put(8, [...pt(27), ...pt(28)]);
  }
}

export class People {
  // stay: seconds somebody is kept after leaving (what they wore has to fade out)
  constructor(tracker, stay = LOST + 1) {
    Object.assign(this, { tracker, stay, frame: -1, time: 0, list: [] });
    this.bodies = new Float32Array(MOST * 10 * 4);                  // one row a person, for the body mask
  }

  step(dt) {
    this.time += dt;
    if (this.tracker.frame !== this.frame) { this.frame = this.tracker.frame; this.read(); }
    for (const p of this.list) p.step(dt, this.time);
    this.list = this.list.filter(p => this.time - p.there < this.stay);
    this.bodies.fill(0);
    this.list.filter(p => p.body[6 * 4] > 0).sort((a, b) => b.seen - a.seen).slice(0, MOST).forEach((p, k) => this.bodies.set(p.body, k * 40));
    return this.list;
  }

  read() {
    const { tracker } = this;
    const bodies = tracker.bodies.slice(0, MOST).map(b => ({ bodyId: b.id, pose: b.landmarks.slice(0, 33).map(q => [q.x * W, H - q.y * H, (q.z || 0) * W, q.visibility ?? 1]) }));
    const faces = tracker.faces.slice(0, MOST).map(f => ({ faceId: f.id, pts: FACE_IDS.map(k => [f.landmarks[k].x * W, H - f.landmarks[k].y * H, -(f.landmarks[k].z || 0) * W]) }));
    let found;
    if (faces.length <= 1 && bodies.length <= 1) found = faces.length || bodies.length ? [{ ...bodies[0], ...faces[0] }] : [];      // one person
    else {
      // every face goes to the nearest body whose nose it covers; the others are people without a body
      found = bodies.map(b => ({ ...b }));
      const pairs = [];
      for (const f of faces) for (const b of found) {
        const d = Math.hypot(f.pts[4][0] - b.pose[0][0], f.pts[4][1] - b.pose[0][1]) / Math.max(len(sub(f.pts[2], f.pts[3])), 1);
        if (d < 0.8) pairs.push([d, f, b]);
      }
      for (const [, f, b] of pairs.sort((x, y) => x[0] - y[0])) if (!b.pts && !f.taken) { f.taken = true; Object.assign(b, { faceId: f.faceId, pts: f.pts }); }
      for (const f of faces) if (!f.taken) found.push({ faceId: f.faceId, pts: f.pts });
      found = found.slice(0, MOST);
    }
    // the same people as before: by the number of their face or body, else the nearest one who has just gone missing
    const old = this.list.slice(), at = q => (q.pts ? q.pts[4] : q.pose[0]), was = p => p.last || [-1e4, -1e4];
    const take = p => { old.splice(old.indexOf(p), 1); return p; };
    const known = found.map(q => { const p = old.find(o => (q.faceId !== undefined && o.faceId === q.faceId) || (q.bodyId !== undefined && o.bodyId === q.bodyId)); return p ? take(p) : null; });
    found.forEach((q, i) => {
      let p = known[i];
      if (!p) {
        const near = old.filter(o => this.time - o.there < LOST).map(o => [Math.hypot(at(q)[0] - was(o)[0], at(q)[1] - was(o)[1]), o]).sort((a, b) => a[0] - b[0])[0];
        if (near && (near[0] < 0.2 * W || (found.length === 1 && this.list.length === 1))) p = take(near[1]);
      }
      if (!p) this.list.push(p = new Person(this.time));
      if (q.faceId !== undefined) p.faceId = q.faceId;
      if (q.bodyId !== undefined) p.bodyId = q.bodyId;
      p.pose_raw = q.pose || null;
      p.face_ok = !!q.pts;
      if (q.pts) p.face_pts = q.pts;
      p.last = at(q).slice(0, 2);
    });
    for (const p of old) { p.pose_raw = null; p.face_ok = false; }
  }
}

// A thin tracking frame that follows what it frames and flickers when it comes on. to: [x, y, half width, half height] or null.
export class Frame {
  constructor() { this.pos = {}; this.t = 0; this.had = false; this.at = [0, 0, 1, 1]; this.a = 0; }
  step(to, dt) {
    if (to && !this.had) this.t = 0;
    this.had = !!to;
    this.t += dt;
    if (to) this.at = follow(this.pos, 'at', to, dt, 12);
    this.a = !to ? 0 : this.t > 0.3 ? 1 : (Math.random() > 0.45 ? 1 : 0);
  }
}
