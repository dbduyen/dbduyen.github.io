// Cybercore robot (the angel wings piece without its wings). MediaPipe finds your body, your face and your hands.
// Headphones sit on your head; robot armour covers your hands; a robot heart beats between your hands when you hold
// them side by side at your chest. Keys 2 to 4 turn the headphones, the robot hands and the heart on or off.
import { Page } from '../lib/page.js';
import { topShader, matShader, pass, draw, mesh, texture, upload, imageTexture, target, begin, end, camera, loadMesh } from '../lib/gl.js';
import * as SH from './shaders.js';

const W = 1280, H = 720;
const SEEN = 0.5;            // a body point counts when MediaPipe's visibility for it is above this
const FACE_KEEP = 0.3;       // seconds the last face still counts after MediaPipe loses it
const HOLD = 0.35;           // seconds a new facing (front, side, back) must hold before it counts
const SIDE_ON = 0.3;         // side on: the shoulders look narrower than this share of their width square on
const LOST = 2.0;            // seconds without a body before its shape is dropped
const WIDE = 0.9;            // shoulder width / torso length facing the camera squarely
const BLADES = 0.24;         // the middle of the back this share of the torso below the shoulders
const GLITCH = [3.0, 7.0];   // seconds between two glitches
const GEAR = [1.0];
const FACE_IDS = [234, 454, 10, 152, 1];   // the sides of the face by the ears, top of the forehead, chin, nose tip
const EAR_FACE = 1.05;
const CUP_SPREAD = [1.12, 1.4];
const HAIR = [0.3, 0.6];
const FILTER = [1.2, 0.015, 1.0];          // 1 euro filter: cut-off when still (Hz), speed factor, cut-off for the speed
const FILTER_HAND = [1.3, 0.025, 1.0];
const HAND_SHOW = [0.1, 0.7, 0.3];
const GEAR_SHOW = [1.0, 1.2, 0.35];
const START = 1.5;
const HEART = [0.3, 1.0, 0.5, 1.2];

// robot hands
const CHAINS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const FINGER_W = [0.48, 0.42, 0.44, 0.41, 0.36];
const TAPER = [1.0, 0.94, 0.88, 0.88];
const EXT = 0.8;
const SCALE = 1.0;
const DEG = Math.PI / 180;
const LIMITS = [[-10 * DEG, 90 * DEG], [0, 105 * DEG], [0, 85 * DEG]];
const SPREAD = 30 * DEG;
const THUMB_SIDE = 1.0;
const ROWS = 45;             // rows per hand: 15 bones, 5 tips, 20 hinges, the back of the hand, 3 wrist lames, the forearm

// ---------- small vector helpers ----------
const add = (a, b) => a.map((x, i) => x + b[i]);
const sub = (a, b) => a.map((x, i) => x - b[i]);
const scl = (a, k) => a.map(x => x * k);
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(...a);
const unit = a => { const l = len(a) || 1; return a.map(x => x / l); };
const clampv = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const rand = (a, b) => a + Math.random() * (b - a);
const smooth01 = x => { x = clampv(x, 0, 1); return x * x * (3 - 2 * x); };
const median = a => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;

const page = new Page({
  title: 'Cybercore Robot',
  about: 'Liquid chrome robot armour on your hands, silver headphones on your head, and a robot heart that beats between your hands.',
  how: [
    'Sit or stand so the camera sees your head, shoulders and hands.',
    'Robot armour appears on your hands, and the headphones slowly fill in on your head.',
    'Hold both hands side by side at your chest, palms facing each other, for the robot heart.',
    'Keys 2 to 4 turn the headphones, robot hands and heart on or off.',
  ],
  track: { hands: true, numHands: 2, face: true, pose: true, handConf: 0.2, poseConf: 0.335 },
  credits: 'Models (Sketchfab, CC BY 4.0), adapted for this piece: "Robotic Heart" by Truogannn; "Robotic Hand" by Jackal04. The headphones and robot sounds were made for this piece.',
});

page.run(async pg => {
  const gl = pg.gl;
  pg.say('Loading the models');
  const MB = 2;   // colour buffers of the render: 0 the picture, 1 what glows
  const sh = {
    mask: topShader(gl, SH.BODY_MASK_PIXEL),
    aux: topShader(gl, SH.AUX_PIXEL),
    compose: topShader(gl, SH.COMPOSE_PIXEL),
    gear: matShader(gl, SH.GEAR_VERTEX, SH.GEAR_PIXEL, { colorBuffers: MB }),
    heart: matShader(gl, SH.HEART_VERTEX, SH.HEART_PIXEL, { colorBuffers: MB }),
    robot: matShader(gl, SH.ROBOT_VERTEX, SH.ROBOT_PIXEL, { colorBuffers: MB }),
  };
  const M = {};
  await Promise.all(['gear_all', 'heart_all', 'hand_all', 'arm_all'].map(async n => {
    M[n] = mesh(gl, await loadMesh('models/' + n + '.bin'));
  }));
  const img = (f, o) => imageTexture(gl, 'models/' + f, o);
  const tex = {
    robotColor: await img('atlas_color.jpg', { filter: 'nearest', wrap: 'repeat' }),
    robotNormal: await img('atlas_normal.png', { filter: 'nearest', wrap: 'repeat' }),
    robotMetal: await img('atlas_metal.png', { filter: 'nearest', wrap: 'repeat' }),
    cam: texture(gl, { w: 1280, h: 720, filter: 'mipmap' }),
    body: texture(gl, { w: 10, h: 1, format: 'rgba32f', filter: 'nearest' }),
    robot: texture(gl, { w: 3, h: 2 * ROWS, format: 'rgba32f', filter: 'nearest' }),
  };
  const rt = {
    mask: target(gl, 640, 360, { wrap: 'repeat' }),
    render: target(gl, 1280, 720, { depth: true, buffers: MB, filter: 'mipmap' }),
    aux: target(gl, 640, 360, { filter: 'mipmap' }),
  };
  const view = camera({ t: [640, 360, 2000], fov: 2 * Math.atan(360 / 2000) / DEG, aspect: 16 / 9, near: 50, far: 6000 });
  for (const s of ['gear_on', 'hand_on', 'heart_on', 'heart_beat']) pg.sound.load(s, 'sound/' + s + '.m4a');

  // the camera made small (160 x 90) for reading where your hair ends
  const small = document.createElement('canvas');
  small.width = 160; small.height = 90;
  const sctx = small.getContext('2d', { willReadFrequently: true });

  const S = { time: 0, frames: -1, pos: {}, seen_face: -10, face_ok: false, seen: -10, back: false, wide: WIDE, size: null, yaw: 0,
    glitch: 0, glitch_at: 2, glitch_len: 0.2, gear: 0, seed: 0,
    robot: new Float32Array(2 * ROWS * 3 * 4), body: new Float32Array(10 * 4),
    facing: 0, face_t: 0, span: null, way: 1, head: null, hand: null, ankle: null,
    boxes: [0, 1, 2].map(() => ({ on: false, until: rand(0.5, 2), a: 0, t: 0 })),
    on: { gear: true, hand: true, heart: true }, snd_last: {} };

  const sound = (what, kind = 'on') => {
    const key = what + kind;
    if (S.time - (S.snd_last[key] ?? -9) < 0.3) return;
    S.snd_last[key] = S.time;
    pg.sound.play(what + '_' + kind, { gain: 0.7 });
  };

  // ---------- reading MediaPipe ----------
  const euro = (f, x, dt, F) => {
    // 1 euro filter (Casiez, Roussel, Vogel, CHI 2012) on a list of points [x, y, z]
    for (let i = 0; i < x.length; i++) for (let c = 0; c < 3; c++) {
      const v = (x[i][c] - f.p[i][c]) / dt;
      f.v[i][c] += (v - f.v[i][c]) / (1 + 1 / (2 * Math.PI * F[2] * dt));
      const cut = F[0] + F[1] * Math.abs(f.v[i][c]);
      f.p[i][c] += (x[i][c] - f.p[i][c]) / (1 + 1 / (2 * Math.PI * cut * dt));
    }
  };
  const newFilter = x => ({ p: x.map(q => q.slice()), v: x.map(() => [0, 0, 0]) });

  const read = dt => {
    if (pg.tracker.frame !== S.frames) {
      S.frames = pg.tracker.frame;
      const b = pg.tracker.body;
      S.pose_raw = b && b.landmarks.length >= 33
        ? b.landmarks.slice(0, 33).map(q => [q.x * W, H - q.y * H, (q.z || 0) * W, q.visibility ?? 1]) : null;
      const f = pg.tracker.faceInfo;
      S.face_ok = !!f;
      S.face_pts = f && f.landmarks.length >= 468 ? FACE_IDS.map(k => [f.landmarks[k].x * W, H - f.landmarks[k].y * H, -(f.landmarks[k].z || 0) * W]) : null;
      const hands = pg.tracker.hands.filter(h => h.landmarks.length >= 21)
        .map(h => h.landmarks.slice(0, 21).map(q => [q.x * W, H - q.y * H, -(q.z || 0) * W]));
      hands.sort((a, c) => a[0][0] - c[0][0]);                         // left to right in the picture: each keeps its slot
      S.hands_raw = hands;
    }
    if (S.face_ok) S.seen_face = S.time;
    // smooth the body points
    const raw = S.pose_raw;
    if (!raw) S.pose = null;
    else if (!S.pose_f || !S.pose) {
      S.pose_f = newFilter(raw.map(q => q.slice(0, 3)));
      S.pose = raw.map((q, i) => [...S.pose_f.p[i], q[3]]);
    } else {
      euro(S.pose_f, raw.map(q => q.slice(0, 3)), dt, FILTER);
      S.pose = raw.map((q, i) => [...S.pose_f.p[i], q[3]]);
    }
    return [S.pose, S.time - S.seen_face < FACE_KEEP];
  };

  const move = (name, v, dt, rate = 12) => {
    const old = S.pos[name];
    S.pos[name] = !old || old.length !== v.length ? v.slice() : old.map((o, i) => o + (v[i] - o) * Math.min(1, dt * rate));
    return S.pos[name];
  };
  const turnTo = (a, b, k) => a + ((((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * k;
  const wrapPi = a => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

  // ---------- your body: where the back is, which way you face ----------
  const body = (dt, pose, face) => {
    if (!pose || pose[11][3] < SEEN || pose[12][3] < SEEN) return false;
    const sl = pose[11].slice(0, 2), sr = pose[12].slice(0, 2);
    const midS = scl(add(sl, sr), 0.5);
    const hips = pose[23][3] > SEEN && pose[24][3] > SEEN && Math.min(pose[23][1], pose[24][1]) > 0;
    const across = sl[0] - sr[0];
    const wide = Math.abs(across) / S.wide;
    let torso;
    if (hips) torso = len(sub(midS, scl(add(pose[23].slice(0, 2), pose[24].slice(0, 2)), 0.5)));
    else if (S.size === null || face) torso = wide;
    else torso = Math.max(S.size, wide);
    if (S.size !== null) torso = Math.min(Math.max(torso, S.size * 0.7), S.size * 1.4);
    S.size = S.size === null ? torso : S.size + (torso - S.size) * Math.min(1, dt * 1.2);
    const size = S.size;
    if (face && hips) S.wide = Math.max(Math.min(1.1, Math.abs(across) / size), S.wide - 0.01 * dt);
    S.span = S.span === null ? Math.abs(across) : Math.max(Math.abs(across), S.span * (1 - 0.05 * dt));
    let flip = across;
    if (hips) flip += 0.8 * (pose[23][0] - pose[24][0]);
    const want = Math.abs(across) < SIDE_ON * S.span ? 1 : (face ? 0 : (flip < 0 ? 2 : 0));
    if (want !== S.facing) {
      S.face_t += dt;
      if (S.face_t > HOLD) { S.facing = want; S.face_t = 0; }
    } else S.face_t = 0;
    S.back = S.facing === 2;
    if (S.facing === 1) S.way = pose[11][2] < pose[12][2] ? -1 : 1;
    const yaw = [0, S.way * Math.PI / 2, Math.PI][S.facing];
    S.yaw = wrapPi(turnTo(S.yaw, yaw, Math.min(1, dt * 5)));
    const v = sl[0] > sr[0] ? sub(sl, sr) : sub(sr, sl);
    const roll = Math.atan2(v[1], v[0]) * Math.min(1, Math.abs(across) / (0.4 * size));
    const down = sub(midS, scl([-Math.sin(roll), Math.cos(roll)], size * BLADES));
    S.place = move('place', [down[0], down[1], roll], dt, 10);
    outline(pose, size);
    return true;
  };

  const outline = (pose, size) => {
    // body_data: your outline for the mask (pixels, y up). Points not seen are put far away so they draw nothing.
    const far = [-1e5, -1e5];
    const pt = i => (pose[i][3] > SEEN ? pose[i].slice(0, 2) : far);
    const sl = pose[11].slice(0, 2), sr = pose[12].slice(0, 2);
    let hl = pt(23), hr = pt(24);
    if (hl[0] < -1e4 || hr[0] < -1e4) { hl = sub(sl, [0, size * 1.2]); hr = sub(sr, [0, size * 1.2]); }
    const ears = [7, 8].filter(i => pose[i][3] > SEEN).map(i => pose[i].slice(0, 2));
    const head = ears.length ? scl(ears.reduce(add), 1 / ears.length)
      : (pose[0][3] > SEEN ? pose[0].slice(0, 2) : add(scl(add(sl, sr), 0.5), [0, size * 0.45]));
    const headR = Math.max(ears.length === 2 ? 0.62 * len(sub(ears[0], ears[1])) : 0, 0.2 * size);
    S.head = [head[0], head[1], headR];
    const d = S.body;
    const put = (i, v) => d.set(v, i * 4);
    put(0, [...sl, ...sr]);
    put(1, [...pt(13), ...pt(14)]);
    put(2, [...pt(15), ...pt(16)]);
    put(3, [...hl, ...hr]);
    put(4, [head[0], head[1], headR, size]);
    put(5, [...pt(19), ...pt(20)]);
    put(6, [1, 0, 0, 0]);
    put(7, [...pt(25), ...pt(26)]);
    put(8, [...pt(27), ...pt(28)]);
  };

  // ---------- the headphones ----------
  const smoothSet = (key, x, dt) => {
    const f = S[key];
    if (!f || f.p.length !== x.length) { S[key] = newFilter(x); return S[key].p; }
    euro(f, x, dt, FILTER);
    return f.p;
  };
  const hairEdges = f => {
    // where your hair ends on each side at the height of your ears, read from the camera made small (rows from the
    // bottom, like the TD picture); null when that is not clear
    S.hair_n = (S.hair_n || 0) + 1;
    if ((S.hair_n % 3 === 0 || !S.cam_l) && pg.tracker.ready) {
      sctx.drawImage(pg.tracker.mirror, 0, 0, 160, 90);
      const px = sctx.getImageData(0, 0, 160, 90).data;
      const l = new Float32Array(160 * 90);
      for (let r = 0; r < 90; r++) for (let c = 0; c < 160; c++) {
        const i = ((89 - r) * 160 + c) * 4;
        l[r * 160 + c] = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 255;
      }
      S.cam_l = l;
    }
    const lum = S.cam_l;
    if (!lum) return null;
    const rows = 90, cols = 160, sx = cols / W, sy = rows / H;
    const fh = Math.abs(f[2][1] - f[3][1]);
    const earY = (f[0][1] + f[1][1]) / 2;
    const r0 = Math.floor(Math.max(0, (earY - 0.1 * fh) * sy)), r1 = Math.floor(Math.min(rows - 1, (earY + 0.1 * fh) * sy));
    if (r1 < r0) return null;
    const band = new Array(cols).fill(0);
    for (let r = r0; r <= r1; r++) for (let c = 0; c < cols; c++) band[c] += lum[r * cols + c] / (r1 - r0 + 1);
    const faceL = Math.min(f[0][0], f[1][0]), faceR = Math.max(f[0][0], f[1][0]);
    const fw = faceR - faceL;
    const mid = band.slice(Math.floor((faceL + 0.15 * fw) * sx), Math.floor((faceR - 0.15 * fw) * sx) + 1);
    if (!mid.length) return null;
    const skin = median(mid);
    const out = [];
    for (const [edge, step] of [[faceL, -1], [faceR, 1]]) {
      const c = Math.floor(edge * sx);
      const near = [1, 2, 3].map(k => c + step * k).filter(cc => cc >= 0 && cc < cols).map(cc => band[cc]);
      if (!near.length) return null;
      const hair = median(near);
      if (hair > HAIR[1] * skin) return null;
      const thr = (hair + skin) / 2;
      let last = null;
      for (let k = 1; k <= Math.floor(HAIR[0] * fw * sx); k++) {
        const cc = c + step * k;
        if (cc < 0 || cc >= cols) break;
        if (band[cc] < thr) last = cc;
        else if (k - Math.abs((last !== null ? last : c) - c) > 1) break;
      }
      if (last === null) return null;
      out.push((last + (step > 0 ? 1 : 0)) / sx);
    }
    return [Math.min(out[0], faceL), Math.max(out[1], faceR)];
  };
  const headPose = (dt, pose) => {
    let f = S.face_pts && S.time - S.seen_face < FACE_KEEP ? S.face_pts : null;
    let x, up, mid, width, spread;
    if (f) {
      f = smoothSet('face_f', f, dt);
      const acr = sub(f[1], f[0]);
      width = len(acr) * EAR_FACE;
      up = sub(f[2], f[3]);
      x = scl(acr, 1 / Math.max(len(acr), 1e-6));
      up = unit(sub(up, scl(x, dot(up, x))));
      const z = cross(x, up);
      mid = sub(scl(add(f[0], f[1]), 0.5), scl(z, width * 0.2));
      spread = CUP_SPREAD[0];
      const edges = hairEdges(f);
      let hs = S.hair_s;
      if (edges) {
        const half = (edges[1] - edges[0]) / 2 / Math.max(Math.abs(x[0]), 0.5) / Math.max(width, 1);
        const want = Math.min(Math.max((half + 0.1) / 0.6, CUP_SPREAD[0]), CUP_SPREAD[1]);
        hs = hs === undefined || hs === null ? CUP_SPREAD[0] : hs;
        hs += (want - hs) * Math.min(1, dt * 3);
      } else if (hs !== undefined && hs !== null) hs += (CUP_SPREAD[0] - hs) * Math.min(1, dt * 0.5);
      S.hair_s = hs;
      if (hs !== undefined && hs !== null) spread = hs;
    } else {
      if (!pose || Math.max(pose[7][3], pose[8][3]) < 0.3) return false;
      const w3 = i => [pose[i][0], pose[i][1], -pose[i][2]];
      const acr = sub(w3(7), w3(8));
      width = len(acr);
      if (width < 8) return false;
      x = scl(acr, 1 / width);
      if (S.span) { const ref = 0.42 * S.span; width = Math.min(Math.max(width, 0.8 * ref), 1.25 * ref); }
      up = sub(scl(add(w3(2), w3(5)), 0.5), scl(add(w3(9), w3(10)), 0.5));
      const neck = sub(scl(add(w3(7), w3(8)), 0.5), scl(add(w3(11), w3(12)), 0.5));
      up = add(scl(unit(up), 0.6), scl(unit(neck), 0.4));
      up = unit(sub(up, scl(x, dot(up, x))));
      mid = scl(add(w3(7), w3(8)), 0.5);
      spread = CUP_SPREAD[0];
    }
    const old = S.head_w;
    if (!f && old !== undefined && Math.abs(width - old) > 0.3 * old) width = old + (width - old) * 0.1;
    S.head_w = old === undefined ? width : old + (width - old) * Math.min(1, dt * 1.5);
    const h = move('head', [mid[0], mid[1], ...x, ...up], dt, 14);
    const hx = unit(h.slice(2, 5));
    let hu = h.slice(5, 8);
    hu = unit(sub(hu, scl(hx, dot(hu, hx))));
    S.head_pose = [h[0], h[1], S.head_w * GEAR[0], hx, hu, spread];
    return true;
  };

  // ---------- the robot hands ----------
  const learnLen = (st, key, x, dt, upR = 2, downR = 0.2) => {
    const old = st[key];
    if (old === undefined) st[key] = x;
    else {
      x = Math.min(Math.max(x, 0.6 * old), 1.6 * old);
      st[key] = old + (x - old) * Math.min(1, dt * (x > old ? upR : downR));
    }
    return st[key];
  };
  const placeArmour = (P, wrist, elbow, st, dt, reveal) => {
    const palm = len(sub(P[9], P[0]));
    const span = learnLen(st, 'span', Math.max(len(sub(P[5], P[17])), 0.62 * palm, 1), dt, 1.5, 0.15);
    // the back of the hand: kept on the same side of the hand as it turns
    const nraw = unit(cross(sub(P[5], P[0]), sub(P[17], P[0])));
    const prev = st.n;
    let side = st.side !== undefined ? st.side : (nraw[2] >= 0 ? 1 : -1);
    if (prev && dot(scl(nraw, side), prev) < 0) side = -side;
    let ev = 0, cnt = 0;
    for (const ch of CHAINS.slice(1)) {
      const a = unit(sub(P[ch[1]], P[ch[0]])), b = unit(sub(P[ch[3]], P[ch[1]]));
      if (dot(a, b) < 0.4) { ev += dot(b, scl(nraw, side)); cnt++; }
    }
    st.wrong = cnt >= 2 && ev / cnt > 0.35 ? (st.wrong || 0) + dt : 0;
    if (st.wrong > 0.25) { side = -side; st.wrong = 0; }
    st.side = side;
    let n = scl(nraw, side);
    n = prev ? unit(add(prev, scl(sub(n, prev), Math.min(1, dt * 12)))) : n;
    st.n = n;
    const K = add(scl(add(P[5], P[17]), 0.25), scl(P[9], 0.5));      // the middle of the knuckles
    const KP = sub(K, P[0]);
    const Zp = unit(sub(KP, scl(n, dot(KP, n))));
    const Xp = cross(n, Zp);
    const segs = [], exts = [], hinges = [];
    CHAINS.forEach((ch, k) => {
      const L = [0, 1, 2].map(i => learnLen(st, 'bone' + k + i, len(sub(P[ch[i + 1]], P[ch[i]])) || 1e-3, dt));
      const dm = [0, 1, 2].map(i => unit(sub(P[ch[i + 1]], P[ch[i]])));
      const w = FINGER_W[k] * span;
      let J, ups, dirs, bend, hingeDirs, hingeUps;
      if (k === 0) {                                                  // the thumb: its own bones, bends limited
        J = [P[ch[0]].slice()]; ups = [];
        let dPrev = null;
        for (let i = 0; i < 3; i++) {
          let d = dm[i];
          if (dPrev) {
            const c = clampv(dot(dPrev, d), -1, 1);
            if (c < Math.cos(80 * DEG)) {
              const perp = unit(sub(d, scl(dPrev, c)));
              d = add(scl(dPrev, Math.cos(80 * DEG)), scl(perp, Math.sin(80 * DEG)));
            }
          }
          J.push(add(J[J.length - 1], scl(d, L[i])));
          const up = sub(n, scl(d, dot(n, d)));
          ups.push(len(up) > 0.2 ? unit(up) : (ups.length ? ups[ups.length - 1] : n));
          dPrev = d;
        }
        dirs = [0, 1, 2].map(i => unit(sub(J[i + 1], J[i])));
        bend = 0;
        hingeDirs = [dirs[0], unit(add(dirs[0], dirs[1])), unit(add(dirs[1], dirs[2])), dirs[2]];
        hingeUps = [ups[0], ups[0], ups[1], ups[2]];
      } else {                                                        // a finger: angles measured, limited, smoothed
        let ab = clampv(Math.atan2(dot(dm[0], Xp), dot(dm[0], Zp)), -SPREAD, SPREAD);
        let fwd = add(scl(Zp, Math.cos(ab)), scl(Xp, Math.sin(ab)));
        const a1 = Math.atan2(-dot(dm[0], n), Math.hypot(dot(dm[0], Xp), dot(dm[0], Zp)));
        const a2 = Math.atan2(-dot(dm[1], n), dot(dm[1], fwd));
        const a3 = Math.atan2(-dot(dm[2], n), dot(dm[2], fwd));
        const t1 = clampv(a1, ...LIMITS[0]);
        const t2 = clampv(a2 - t1, ...LIMITS[1]);
        const t3 = clampv(0.5 * (a3 - t1 - t2) + 0.5 * 0.75 * t2, LIMITS[2][0], Math.min(LIMITS[2][1], t2 + 10 * DEG));
        const want = [ab, t1, t2, t3];
        const old = st['ang' + k];
        const ang = old ? old.map((o, i) => o + (want[i] - o) * Math.min(1, dt * 30)) : want;
        st['ang' + k] = ang;
        const [b0, b1, b2, b3] = ang;
        fwd = add(scl(Zp, Math.cos(b0)), scl(Xp, Math.sin(b0)));
        const dirf = a => sub(scl(fwd, Math.cos(a)), scl(n, Math.sin(a)));
        const upf = a => add(scl(fwd, Math.sin(a)), scl(n, Math.cos(a)));
        const phis = [b1, b1 + b2, b1 + b2 + b3];
        J = [P[ch[0]].slice()];
        for (let i = 0; i < 3; i++) J.push(add(J[i], scl(dirf(phis[i]), L[i])));
        dirs = phis.map(dirf);
        ups = phis.map(upf);
        bend = b2 + b3;
        const mids = [b1 / 2, b1 + b2 / 2, b1 + b2 + b3 / 2, phis[2]];
        hingeDirs = mids.map(dirf);
        hingeUps = mids.map(upf);
      }
      const Lm = (L[1] + L[2]) / 2;
      const endP = add(J[3], scl(dirs[2], EXT * Lm * Math.max(0.15, 1 - bend / (170 * DEG))));
      for (let i = 0; i < 3; i++) segs.push([J[i], w * TAPER[i], J[i + 1], ups[i]]);
      exts.push([J[3], w * TAPER[3], endP, ups[2]]);
      for (let i = 0; i < 4; i++) {
        const hw = i < 3 ? w * TAPER[i] : 0;
        hinges.push([J[i], hw, add(J[i], scl(hingeDirs[i], Math.max(hw, 1))), hingeUps[i]]);
      }
    });
    const rows = [...segs, ...exts, ...hinges];
    const hl = learnLen(st, 'hand', len(sub(K, P[0])) || 1, dt);
    const knuckles = add(P[0], scl(Zp, hl));
    rows.push([P[0], span * SCALE, knuckles, n]);                     // back of the hand
    const wr = P[0].slice();
    let d, fl;
    if (wrist && elbow) {
      d = sub(elbow, wr);
      fl = learnLen(st, 'arm', Math.min(Math.max(len(d), 2.6 * span), 4.5 * span), dt, 0.8, 0.1);
    } else {
      d = sub(wr, knuckles); d[2] = 0;
      fl = st.arm ?? 3.6 * span;
    }
    let fd = st.fdir;
    fd = fd ? unit(add(fd, scl(sub(unit(d), fd), Math.min(1, dt * 6)))) : unit(d);
    st.fdir = fd;
    for (let k = 0; k < 3; k++) {                                     // three lames at the wrist
      const z0 = (-0.12 + 0.2 * k) * span;
      rows.push([add(wr, scl(fd, z0)), span * SCALE, add(wr, scl(fd, z0 + 0.27 * span)), n]);
    }
    const z0 = 0.15 * span;
    rows.push([add(wr, scl(fd, z0)), span * SCALE, add(wr, scl(fd, Math.max(z0 + 0.6 * span, 0.86 * fl))), n]);
    const mirror = Math.sign(dot(sub(P[1], P[0]), Xp)) !== THUMB_SIDE ? 2 : 1;
    const out = new Float32Array(ROWS * 12);
    rows.forEach(([a, wa, b, up], i) => out.set([...a, wa, ...b, mirror, ...up, reveal], i * 12));
    return out;
  };

  const handsStep = (dt, pose) => {
    const raw = S.hands_raw || [];
    const out = S.robot;
    out.fill(0);
    for (let k = 0; k < 2; k++) {
      const key = 'hand' + k;
      let rev = S['rev' + k] || 0;
      if (k >= raw.length) {                                          // lost: fade out where it was last seen
        delete S[key];
        S['hand_t' + k] = 0;
        if (S['armour' + k]) { delete S['armour' + k].n; delete S['armour' + k].fdir; }
        rev = Math.max(0, rev - dt / HAND_SHOW[2]);
        S['rev' + k] = rev;
        const last = S['last' + k];
        if (last && rev > 0) {
          for (let i = 0; i < ROWS; i++) last[i * 12 + 11] = rev;
          out.set(last, k * ROWS * 12);
        }
        continue;
      }
      S['hand_t' + k] = (S['hand_t' + k] || 0) + dt;
      const on = S['hand_t' + k] > HAND_SHOW[0] && S.time > START && S.on.hand;
      if (on && rev <= 0) sound('hand');
      rev = on ? Math.min(1, rev + dt / HAND_SHOW[1]) : Math.max(0, rev - dt / HAND_SHOW[2]);
      S['rev' + k] = rev;
      const x = raw[k];
      if (!S[key]) S[key] = newFilter(x);
      else euro(S[key], x, dt, FILTER_HAND);
      const P = S[key].p;
      let wrist = null, elbow = null;
      if (pose) {                                                     // the forearm: the body's wrist nearest this hand
        const dist = i => Math.hypot(pose[i][0] - P[0][0], pose[i][1] - P[0][1]);
        const best = dist(15) <= dist(16) ? 15 : 16;
        if (pose[best][3] > SEEN && pose[best - 2][3] > SEEN && dist(best) < 2.5 * Math.hypot(P[5][0] - P[17][0], P[5][1] - P[17][1])) {
          wrist = P[0].slice();
          elbow = [pose[best - 2][0], pose[best - 2][1], P[0][2]];
        }
      }
      if (!S['armour' + k]) S['armour' + k] = {};
      const rows = placeArmour(P, wrist, elbow, S['armour' + k], dt, rev);
      S['last' + k] = rows.slice();
      out.set(rows, k * ROWS * 12);
    }
  };

  // ---------- the robot heart ----------
  const heartStep = (dt, pose) => {
    const h0 = S.hand0, h1 = S.hand1;
    let ok = false, near = false;
    if (h0 && h1) {
      const A = h0.p, B = h1.p;
      const avg = Q => scl([0, 5, 9, 13, 17].map(i => Q[i]).reduce(add), 1 / 5);
      const ca = avg(A), cb = avg(B);
      const span = 0.5 * (((S.armour0 || {}).span ?? 80) + ((S.armour1 || {}).span ?? 80));
      const na = cross(sub(A[5], A[0]), sub(A[17], A[0])), nb = cross(sub(B[5], B[0]), sub(B[17], B[0]));
      const sideOn = Math.abs(na[0]) > 0.5 * len(na) && Math.abs(nb[0]) > 0.5 * len(nb);
      const gap = Math.abs(ca[0] - cb[0]), level = Math.abs(ca[1] - cb[1]);
      near = 0.4 * span < gap && gap < 4 * span && level < 1.6 * span;
      const mid = scl(add(ca, cb), 0.5);
      let chest = true;
      if (pose && pose[11][3] > SEEN && pose[12][3] > SEEN) {
        const sw = Math.hypot(pose[11][0] - pose[12][0], pose[11][1] - pose[12][1]);
        const c = [(pose[11][0] + pose[12][0]) / 2, (pose[11][1] + pose[12][1]) / 2 - 0.35 * sw];
        chest = Math.hypot(mid[0] - c[0], mid[1] - c[1]) < sw;
      } else if (S.face_pts && S.time - S.seen_face < FACE_KEEP) {
        const f = S.face_pts;
        chest = mid[1] < f[3][1] && Math.abs(mid[0] - mean(f.map(q => q[0]))) < 2.5 * Math.hypot(f[1][0] - f[0][0], f[1][1] - f[0][1]);
      }
      ok = sideOn && near && chest;
      S.heart_at = move('heart', [mid[0], mid[1], Math.min(Math.max(gap * 1.05, 1.6 * span), 3 * span)], dt, 8);
    }
    S.heart_t = ok ? (S.heart_t || 0) + dt : 0;
    const rev = S.heart_rev || 0;
    const show = (S.heart_t > HEART[0] || (rev > 0.3 && near)) && S.on.heart;
    if (show && rev <= 0) sound('heart');
    S.heart_rev = show ? Math.min(1, rev + dt / HEART[1]) : Math.max(0, rev - dt / HEART[2]);
    const oldPh = S.heart_ph || 0;
    S.heart_ph = (oldPh + dt * HEART[3]) % 1;
    const ph = S.heart_ph;
    if (ph < oldPh && S.heart_rev > 0.4) sound('heart', 'beat');
    S.heart_beat = Math.min(1, Math.exp(-(((ph - 0.05) / 0.05) ** 2)) + 0.6 * Math.exp(-(((ph - 0.27) / 0.06) ** 2)));
  };

  pg.onKey = name => {
    // keys 2 to 4 (as in the TouchDesigner file): the headphones, the robot hands, the heart on or off
    const what = { 2: 'gear', 3: 'hand', 4: 'heart' }[name];
    if (what) S.on[what] = !S.on[what];
  };

  const squares = dt => {
    // thin tracking frames: one shaped to your face, one to each hand; when the robot heart shows, a frame round it
    // and a small panel. 9 slots (x, y middle, half width, half height, opacity): 0 face, 1 heart, 2 panel, 3 hand A, 6 hand B
    const f = S.face_pts && S.time - S.seen_face < FACE_KEEP ? S.face_pts : null;
    const T = [null, null, null];
    if (f) {
      const w = Math.abs(f[1][0] - f[0][0]) / 2 * 1.15 + 6, h = Math.abs(f[2][1] - f[3][1]) / 2 * 1.1 + 6;
      T[0] = [[(f[0][0] + f[1][0]) / 2, (f[2][1] + f[3][1]) / 2], w, h];
    } else if (S.head && S.time - S.seen < 0.3) {
      const r = S.head[2] * 1.3;
      T[0] = [[S.head[0], S.head[1]], r, r * 1.2];
    }
    for (let k = 0; k < 2; k++) {
      const raw = (S['hand' + k] || {}).p;
      if (raw) {
        const xs = raw.map(q => q[0]), ys = raw.map(q => q[1]);
        const lo = [Math.min(...xs), Math.min(...ys)], hi = [Math.max(...xs), Math.max(...ys)];
        T[1 + k] = [[(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], (hi[0] - lo[0]) / 2 + 8, (hi[1] - lo[1]) / 2 + 8];
      }
    }
    const hr = S.heart_rev || 0;
    const out = Array.from({ length: 9 }, () => [0, 0, 1, 1, 0]);
    T.forEach((tgt, i) => {
      const b = S.boxes[i];
      if (tgt && !b.had) b.t = 0;
      b.had = !!tgt;
      b.t += dt;
      const slot = [0, 3, 6][i];
      if (!tgt) { const q = S.pos['q' + slot] || [0, 0, 0, 0]; out[slot] = [...q, 0]; return; }
      const q = move('q' + slot, [tgt[0][0], tgt[0][1], tgt[1], tgt[2]], dt, 12);
      const a = b.t > 0.3 ? 1 : (Math.random() > 0.45 ? 1 : 0);
      out[slot] = [...q, a * (1 - Math.min(1, hr * 1.5))];
    });
    const ha = S.heart_at;
    if (ha && hr > 0) {
      const [x, y, size] = ha;
      const fw = 0.45 * size, fh = 0.52 * size, pw = 18, ph = 9;
      out[1] = [x, y, fw, fh, Math.min(1, hr * 2)];
      out[2] = [x + fw + pw + 20, y + fh * 0.5, pw, ph, Math.min(1, Math.max(0, hr * 2 - 0.4))];
    }
    return out;
  };

  return (now, dt) => {
    dt = Math.min(1 / 20, Math.max(1 / 240, dt));
    S.time += dt;
    const [pose, face] = read(dt);
    if (body(dt, pose, face)) S.seen = S.time;
    handsStep(dt, pose);
    heartStep(dt, pose);
    const on = headPose(dt, pose);                                    // the face first, then the headphones fill in
    S.head_t = on ? (S.head_t || 0) + dt : 0;
    const was = S.gear;
    S.gear = on && S.on.gear && S.head_t > GEAR_SHOW[0] && S.time > START ? Math.min(1, S.gear + dt / GEAR_SHOW[1]) : Math.max(0, S.gear - dt / GEAR_SHOW[2]);
    if (was <= 0 && S.gear > 0) sound('gear');
    if (S.time - S.seen >= LOST) S.body[6 * 4] = 0;                  // no body for a while: no body shape
    if (S.time >= S.glitch_at) {                                      // a short glitch every few seconds
      S.glitch_len = rand(0.25, 0.45);
      S.seed = rand(0, 100);
      S.glitch_until = S.time + S.glitch_len;
      S.glitch_at = S.time + rand(...GLITCH);
    }
    const left = (S.glitch_until || 0) - S.time;
    S.glitch = left > 0 ? Math.max(0, left / S.glitch_len) : 0;
    const sq = squares(dt);
    const v = { glitch: S.glitch, seed: S.seed, time: S.time, facing: S.facing };
    const hp = S.head_pose;
    if (hp) Object.assign(v, { hx: hp[0], hy: hp[1], hw: hp[2], gear: S.gear, aw: hp[5], ax: hp[3][0], ay: hp[3][1], az: hp[3][2], ux: hp[4][0], uy: hp[4][1], uz: hp[4][2] });
    sq.forEach((q, i) => Object.assign(v, { ['q' + i + 'x']: q[0], ['q' + i + 'y']: q[1], ['q' + i + 'w']: q[2], ['q' + i + 'h']: q[3], ['q' + i + 'a']: q[4] }));
    for (let i = 0; i < 3; i++) {
      const q = sq[[0, 3, 6][i]];
      Object.assign(v, { ['b' + i + 'x']: q[0], ['b' + i + 'y']: q[1], ['b' + i + 's']: Math.max(q[2], q[3]), ['b' + i + 'a']: q[4] });
    }
    if (S.heart_at) {
      Object.assign(v, { kx: S.heart_at[0], ky: S.heart_at[1], ks: S.heart_at[2], kr: S.heart_rev || 0, kb: S.heart_beat || 0, kp: S.heart_ph || 0,
        kn: HEART[3] * 60 + 2 * Math.sin(S.time * 0.7) + Math.sin(S.time * 2.3) });
    }
    const L = n => v[n] ?? 0;                                         // like the "look" CHOP: a channel not set is 0

    // ---------- draw ----------
    upload(tex.body, S.body);
    upload(tex.robot, S.robot);
    if (pg.tracker.ready) upload(tex.cam, pg.tracker.mirror);
    pass(sh.mask, rt.mask, [tex.body], { uRes: [1280, 720, 0, 0] });
    const camU = { uCam: [640, 360, 2000, 0], sEnv: tex.cam };
    const robotU = { ...camU, sData: tex.robot, sColor: tex.robotColor, sNormal: tex.robotNormal, sMR: tex.robotMetal };
    begin(gl, rt.render, [0, 0, 0, 0]);
    const opt = { cam: view, blend: 'premult' };
    if (L('gear') > 0.001) {
      draw(sh.gear, M.gear_all, { ...opt, uniforms: { ...camU, uHead: [L('hx'), L('hy'), L('hw'), L('gear')], uHeadX: [L('ax'), L('ay'), L('az'), L('aw')],
        uHeadY: [L('ux'), L('uy'), L('uz'), 0], uKind: [-1, 0.35, 1, 0.7] } });
    }
    if (L('kr') > 0.001) {
      draw(sh.heart, M.heart_all, { ...opt, uniforms: { ...camU, uHeart: [L('kx'), L('ky'), L('ks'), L('kr')], uBeat: [L('kb'), 0, 0, 0], uKind: [-1, 0, 0, 0] } });
    }
    draw(sh.robot, M.hand_all, { ...opt, instances: 2, uniforms: { ...robotU, uType: [-1, 1, 45, 0], uKind: [0, 1, 0, 0], uDeco: [0, 0, 0, 0] } });
    draw(sh.robot, M.arm_all, { ...opt, instances: 2, uniforms: { ...robotU, uType: [44, 1, 45, 0], uKind: [-1, 0, 1, 0], uDeco: [2, 0, 0, 0] } });
    end(gl, rt.render);
    pass(sh.aux, rt.aux, [rt.render.extra[0], rt.mask]);
    const Q = i => [L('q' + i + 'x'), L('q' + i + 'y'), L('q' + i + 'w'), L('q' + i + 'h')];
    pass(sh.compose, null, [tex.cam, rt.render, rt.aux], {
      uFx: [L('glitch'), L('seed'), L('time'), 0], uMix: [0.6, 1, 0.85, 0.035], uMix2: [1.1, 0.35, 1, 0],
      uBox0: [L('b0x'), L('b0y'), L('b0s'), L('b0a')], uBox1: [L('b1x'), L('b1y'), L('b1s'), L('b1a')], uBox2: [L('b2x'), L('b2y'), L('b2s'), L('b2a')],
      uEdge: [L('e0x'), L('e0y'), L('e1x'), L('e1y')],
      uQ0: Q(0), uQ1: Q(1), uQ2: Q(2), uQ3: Q(3), uQ4: Q(4), uQ5: Q(5), uQ6: Q(6), uQ7: Q(7), uQ8: Q(8),
      uQA0: [L('q0a'), L('q1a'), L('q2a'), 0], uQA1: [L('q3a'), L('q4a'), L('q5a'), 0], uQA2: [L('q6a'), L('q7a'), L('q8a'), 0],
      uHeartUI: [L('kp'), L('kn'), 0, 0],
    });
  };
});
