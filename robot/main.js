// Cybercore robot (the angel wings piece without its wings). MediaPipe finds your body, your face and your hands.
// Headphones sit on your head; robot armour covers your hands; a robot heart beats between your hands when you hold
// them side by side at your chest. Up to three people at once, each with their own. Keys 2 to 4 turn the headphones, the robot
// hands and the heart on or off.
import { Page } from '../lib/page.js';
import { Places } from '../lib/track.js';
import { People, Person, Frame, MOST, SEEN, FILTER, follow, euro, newFilter, add, sub, scl, dot, cross, len, unit, mean } from '../lib/people.js';
import { topShader, matShader, pass, draw, mesh, texture, upload, imageTexture, target, begin, end, camera, loadMesh } from '../lib/gl.js';
import * as SH from './shaders.js';

const W = 1280, H = 720;
const HANDS = 2 * MOST;      // robot hands at once
const GLITCH = [3.0, 7.0];   // seconds between two glitches
const GEAR = [1.0];
const EAR_FACE = 1.05;
const CUP_SPREAD = [1.12, 1.4];
const HAIR = [0.3, 0.6];
const FILTER_HAND = [1.3, 0.025, 1.0];     // 1 euro filter: cut-off when still (Hz), speed factor, cut-off for the speed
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

const clampv = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const rand = (a, b) => a + Math.random() * (b - a);
const median = a => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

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
    M[n] = mesh(gl, await loadMesh('models/' + n + '.pak'));
  }));
  const img = (f, o) => imageTexture(gl, 'models/' + f, o);
  const tex = {
    robotColor: await img('atlas_color.jpg', { filter: 'nearest', wrap: 'repeat' }),
    robotNormal: await img('atlas_normal.webp', { filter: 'nearest', wrap: 'repeat' }),
    robotMetal: await img('atlas_metal.webp', { filter: 'nearest', wrap: 'repeat' }),
    cam: texture(gl, { w: 1280, h: 720, filter: 'mipmap' }),
    body: texture(gl, { w: 10, h: MOST, format: 'rgba32f', filter: 'nearest' }),
    robot: texture(gl, { w: 3, h: HANDS * ROWS, format: 'rgba32f', filter: 'nearest' }),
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

  const people = new People(pg.tracker);
  const nobody = new Person(0);                                       // whose hands they are while there is no face and no body
  const S = { time: 0, frames: -1, glitch: 0, glitch_at: 2, glitch_len: 0.2, seed: 0, who: [], hands_raw: [], cam_n: 0, cam_l: null,
    places: new Places(HANDS), hands: Array.from({ length: HANDS }, () => ({ f: null, raw: null, rev: 0, t: 0, st: {}, last: null, owner: null })),
    robot: new Float32Array(HANDS * ROWS * 3 * 4), shown: 0, on: { gear: true, hand: true, heart: true }, snd_last: {} };
  // what one person wears: the headphones, a hand or two, the heart, and the frames round them
  const outfit = () => ({ pos: {}, gear: 0, head_t: 0, head_pose: null, hands: [null, null], heart: null, heart_t: 0, heart_rev: 0, heart_ph: 0, heart_beat: 0,
    frames: [new Frame(), new Frame(), new Frame()] });

  const sound = (what, kind = 'on') => {
    const key = what + kind;
    if (S.time - (S.snd_last[key] ?? -9) < 0.3) return;
    S.snd_last[key] = S.time;
    pg.sound.play(what + '_' + kind, { gain: 0.7 });
  };

  // ---------- reading MediaPipe ----------
  const dress = dt => {
    // everybody there and what they wear. Somebody alone keeps it when the face and the body go and only the hands are left.
    const found = people.step(dt), list = found.length ? found : [nobody];
    const gone = list.length === 1 && !list[0].wear ? S.who.find(p => p.wear && !list.includes(p)) : null;
    for (const p of list) if (!p.wear) { p.wear = gone ? gone.wear : outfit(); if (gone) gone.wear = null; }
    S.who = list;
    return list;
  };

  const readHands = list => {
    if (pg.tracker.frame === S.frames) return;
    S.frames = pg.tracker.frame;
    const now = pg.tracker.hands, places = S.places.give(now.map(h => h.id));
    for (const h of S.hands) h.raw = null;
    now.forEach((h, i) => { if (places[i] >= 0) S.hands[places[i]].raw = h.landmarks.slice(0, 21).map(q => [q.x * W, H - q.y * H, -(q.z || 0) * W]); });
    // whose hand it is: the nearest wrist of a body, else the nearest face; two each, and a hand stays with its owner
    const pairs = [];
    for (const h of S.hands) {
      if (!h.raw) continue;
      for (const p of list) {
        const [x, y] = h.raw[0], far = q => Math.hypot(q[0] - x, q[1] - y), arms = (p.pose || []).slice(15, 17).filter(q => q[3] > SEEN);
        const d = arms.length ? Math.min(...arms.map(far)) : (p.face(S.time) ? 0.4 * far(p.face(S.time)[3]) : 1e4);
        pairs.push([h.owner === p ? d * 0.6 : d, h, p]);
      }
      h.owner = null;
    }
    for (const [, h, p] of pairs.sort((q, r) => q[0] - r[0])) if (!h.owner && S.hands.filter(o => o.raw && o.owner === p).length < 2) h.owner = p;
  };

  // ---------- the headphones ----------
  const cameraLight = () => {
    // how bright the camera picture is, made small (rows from the bottom, like the TD picture): new every third frame
    if (S.cam_n++ % 3 && S.cam_l || !pg.tracker.ready) return;
    sctx.drawImage(pg.tracker.mirror, 0, 0, 160, 90);
    const px = sctx.getImageData(0, 0, 160, 90).data;
    const l = S.cam_l || (S.cam_l = new Float32Array(160 * 90));
    for (let r = 0; r < 90; r++) for (let c = 0; c < 160; c++) {
      const i = ((89 - r) * 160 + c) * 4;
      l[r * 160 + c] = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 255;
    }
  };
  const hairEdges = f => {
    // where your hair ends on each side at the height of your ears; null when that is not clear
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
  const headPose = (dt, p, o) => {
    const { pose } = p;
    let f = p.face(S.time);
    let x, up, mid, width, spread;
    if (f) {
      if (o.face_f) euro(o.face_f, f, dt, FILTER); else o.face_f = newFilter(f);
      f = o.face_f.p;
      const acr = sub(f[1], f[0]);
      width = len(acr) * EAR_FACE;
      up = sub(f[2], f[3]);
      x = scl(acr, 1 / Math.max(len(acr), 1e-6));
      up = unit(sub(up, scl(x, dot(up, x))));
      const z = cross(x, up);
      mid = sub(scl(add(f[0], f[1]), 0.5), scl(z, width * 0.2));
      spread = CUP_SPREAD[0];
      const edges = hairEdges(f);
      let hs = o.hair_s;
      if (edges) {
        const half = (edges[1] - edges[0]) / 2 / Math.max(Math.abs(x[0]), 0.5) / Math.max(width, 1);
        const want = Math.min(Math.max((half + 0.1) / 0.6, CUP_SPREAD[0]), CUP_SPREAD[1]);
        hs = hs === undefined || hs === null ? CUP_SPREAD[0] : hs;
        hs += (want - hs) * Math.min(1, dt * 3);
      } else if (hs !== undefined && hs !== null) hs += (CUP_SPREAD[0] - hs) * Math.min(1, dt * 0.5);
      o.hair_s = hs;
      if (hs !== undefined && hs !== null) spread = hs;
    } else {
      if (!pose || Math.max(pose[7][3], pose[8][3]) < 0.3) return false;
      const w3 = i => [pose[i][0], pose[i][1], -pose[i][2]];
      const acr = sub(w3(7), w3(8));
      width = len(acr);
      if (width < 8) return false;
      x = scl(acr, 1 / width);
      if (p.span) { const ref = 0.42 * p.span; width = Math.min(Math.max(width, 0.8 * ref), 1.25 * ref); }
      up = sub(scl(add(w3(2), w3(5)), 0.5), scl(add(w3(9), w3(10)), 0.5));
      const neck = sub(scl(add(w3(7), w3(8)), 0.5), scl(add(w3(11), w3(12)), 0.5));
      up = add(scl(unit(up), 0.6), scl(unit(neck), 0.4));
      up = unit(sub(up, scl(x, dot(up, x))));
      mid = scl(add(w3(7), w3(8)), 0.5);
      spread = CUP_SPREAD[0];
    }
    const old = o.head_w;
    if (!f && old !== undefined && Math.abs(width - old) > 0.3 * old) width = old + (width - old) * 0.1;
    o.head_w = old === undefined ? width : old + (width - old) * Math.min(1, dt * 1.5);
    const h = follow(o.pos, 'head', [mid[0], mid[1], ...x, ...up], dt, 14);
    const hx = unit(h.slice(2, 5));
    let hu = h.slice(5, 8);
    hu = unit(sub(hu, scl(hx, dot(hu, hx))));
    o.head_pose = [h[0], h[1], o.head_w * GEAR[0], hx, hu, spread];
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

  const handsStep = dt => {
    S.shown = 0;
    const show = rows => S.robot.set(rows, S.shown++ * ROWS * 12);
    for (const h of S.hands) {
      if (!h.raw) {                                                   // lost: fade out where it was last seen
        h.f = null;
        h.t = 0;
        delete h.st.n; delete h.st.fdir;
        h.rev = Math.max(0, h.rev - dt / HAND_SHOW[2]);
        if (h.last && h.rev > 0) {
          for (let i = 0; i < ROWS; i++) h.last[i * 12 + 11] = h.rev;
          show(h.last);
        }
        continue;
      }
      h.t += dt;
      const on = h.t > HAND_SHOW[0] && S.time > START && S.on.hand;
      if (on && h.rev <= 0) sound('hand');
      h.rev = on ? Math.min(1, h.rev + dt / HAND_SHOW[1]) : Math.max(0, h.rev - dt / HAND_SHOW[2]);
      if (!h.f) h.f = newFilter(h.raw); else euro(h.f, h.raw, dt, FILTER_HAND);
      const P = h.f.p, pose = h.owner && h.owner.pose;
      let wrist = null, elbow = null;
      if (pose) {                                                     // the forearm: the body's wrist nearest this hand
        const dist = i => Math.hypot(pose[i][0] - P[0][0], pose[i][1] - P[0][1]);
        const best = dist(15) <= dist(16) ? 15 : 16;
        if (pose[best][3] > SEEN && pose[best - 2][3] > SEEN && dist(best) < 2.5 * Math.hypot(P[5][0] - P[17][0], P[5][1] - P[17][1])) {
          wrist = P[0].slice();
          elbow = [pose[best - 2][0], pose[best - 2][1], P[0][2]];
        }
      }
      h.last = placeArmour(P, wrist, elbow, h.st, dt, h.rev);
      if (h.rev > 0) show(h.last);
    }
  };

  // ---------- the robot heart ----------
  const heartStep = (dt, p, o) => {
    const [h0, h1] = o.hands, { pose } = p;
    let ok = false, near = false;
    if (h0 && h1) {
      const A = h0.f.p, B = h1.f.p;
      const avg = Q => scl([0, 5, 9, 13, 17].map(i => Q[i]).reduce(add), 1 / 5);
      const ca = avg(A), cb = avg(B);
      const span = 0.5 * ((h0.st.span ?? 80) + (h1.st.span ?? 80));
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
      } else if (p.face(S.time)) {
        const f = p.face(S.time);
        chest = mid[1] < f[3][1] && Math.abs(mid[0] - mean(f.map(q => q[0]))) < 2.5 * Math.hypot(f[1][0] - f[0][0], f[1][1] - f[0][1]);
      }
      ok = sideOn && near && chest;
      o.heart = follow(o.pos, 'heart', [mid[0], mid[1], Math.min(Math.max(gap * 1.05, 1.6 * span), 3 * span)], dt, 8);
    }
    o.heart_t = ok ? o.heart_t + dt : 0;
    const rev = o.heart_rev;
    const show = (o.heart_t > HEART[0] || (rev > 0.3 && near)) && S.on.heart;
    if (show && rev <= 0) sound('heart');
    o.heart_rev = show ? Math.min(1, rev + dt / HEART[1]) : Math.max(0, rev - dt / HEART[2]);
    const oldPh = o.heart_ph;
    o.heart_ph = (oldPh + dt * HEART[3]) % 1;
    const ph = o.heart_ph;
    if (ph < oldPh && o.heart_rev > 0.4) sound('heart', 'beat');
    o.heart_beat = Math.min(1, Math.exp(-(((ph - 0.05) / 0.05) ** 2)) + 0.6 * Math.exp(-(((ph - 0.27) / 0.06) ** 2)));
  };

  pg.onKey = name => {
    // keys 2 to 4 (as in the TouchDesigner file): the headphones, the robot hands, the heart on or off
    const what = { 2: 'gear', 3: 'hand', 4: 'heart' }[name];
    if (what) S.on[what] = !S.on[what];
  };

  // what one person wears, one step on
  const wear = (dt, p) => {
    const o = p.wear, mine = S.hands.filter(h => h.raw && h.owner === p);
    o.hands = o.hands.map(h => (mine.includes(h) ? h : null));        // a hand keeps its place of the two
    for (const h of mine) if (!o.hands.includes(h)) o.hands[o.hands.indexOf(null)] = h;
    heartStep(dt, p, o);
    const on = headPose(dt, p, o);                                    // the face first, then the headphones fill in
    o.head_t = on ? o.head_t + dt : 0;
    const was = o.gear;
    o.gear = on && S.on.gear && o.head_t > GEAR_SHOW[0] && S.time > START ? Math.min(1, o.gear + dt / GEAR_SHOW[1]) : Math.max(0, o.gear - dt / GEAR_SHOW[2]);
    if (was <= 0 && o.gear > 0) sound('gear');
    // thin tracking frames: one shaped to the face, one to each hand
    o.frames[0].step(p.frame(S.time), dt);
    o.hands.forEach((h, k) => {
      if (!h) { o.frames[1 + k].step(null, dt); return; }
      const xs = h.f.p.map(q => q[0]), ys = h.f.p.map(q => q[1]);
      const lo = [Math.min(...xs), Math.min(...ys)], hi = [Math.max(...xs), Math.max(...ys)];
      o.frames[1 + k].step([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (hi[0] - lo[0]) / 2 + 8, (hi[1] - lo[1]) / 2 + 8], dt);
    });
    return o;
  };

  return (now, dt) => {
    dt = Math.min(1 / 20, Math.max(1 / 240, dt));
    S.time += dt;
    const list = dress(dt);
    readHands(list);
    handsStep(dt);
    if (list.some(p => p.face(S.time))) cameraLight();
    const all = list.map(p => wear(dt, p));
    if (S.time >= S.glitch_at) {                                      // a short glitch every few seconds
      S.glitch_len = rand(0.25, 0.45);
      S.seed = rand(0, 100);
      S.glitch_until = S.time + S.glitch_len;
      S.glitch_at = S.time + rand(...GLITCH);
    }
    const left = (S.glitch_until || 0) - S.time;
    S.glitch = left > 0 ? Math.max(0, left / S.glitch_len) : 0;

    // ---------- draw ----------
    upload(tex.body, people.bodies);
    upload(tex.robot, S.robot);
    if (pg.tracker.ready) upload(tex.cam, pg.tracker.mirror);
    pass(sh.mask, rt.mask, [tex.body], { uRes: [1280, 720, 0, 0] });
    const camU = { uCam: [640, 360, 2000, 0], sEnv: tex.cam };
    const robotU = { ...camU, sData: tex.robot, sColor: tex.robotColor, sNormal: tex.robotNormal, sMR: tex.robotMetal };
    begin(gl, rt.render, [0, 0, 0, 0]);
    const opt = { cam: view, blend: 'premult' };
    for (const o of all) {
      if (o.head_pose && o.gear > 0.001) {
        const [hx, hy, hw, ax, up, cups] = o.head_pose;
        draw(sh.gear, M.gear_all, { ...opt, uniforms: { ...camU, uHead: [hx, hy, hw, o.gear], uHeadX: [...ax, cups], uHeadY: [...up, 0], uKind: [-1, 0.35, 1, 0.7] } });
      }
    }
    for (const o of all) {
      if (o.heart && o.heart_rev > 0.001) {
        draw(sh.heart, M.heart_all, { ...opt, uniforms: { ...camU, uHeart: [...o.heart, o.heart_rev], uBeat: [o.heart_beat, 0, 0, 0], uKind: [-1, 0, 0, 0] } });
      }
    }
    if (S.shown) {
      draw(sh.robot, M.hand_all, { ...opt, instances: S.shown, uniforms: { ...robotU, uType: [-1, 1, 45, 0], uKind: [0, 1, 0, 0], uDeco: [0, 0, 0, 0] } });
      draw(sh.robot, M.arm_all, { ...opt, instances: S.shown, uniforms: { ...robotU, uType: [44, 1, 45, 0], uKind: [-1, 0, 1, 0], uDeco: [2, 0, 0, 0] } });
    }
    end(gl, rt.render);
    pass(sh.aux, rt.aux, [rt.render.extra[0], rt.mask]);
    // the frames; when the robot heart shows, a frame round it and a small panel instead of the others
    const u = { uQ: [], uQA: [], uH: [], uPn: [], uHA: [] };
    for (let k = 0; k < MOST; k++) {
      const o = all[k], shut = o ? 1 - Math.min(1, o.heart_rev * 1.5) : 0;
      for (let i = 0; i < 3; i++) u.uQ.push(...(o ? o.frames[i].at : [0, 0, 1, 1]));
      u.uQA.push(...(o ? o.frames.map(f => f.a * shut) : [0, 0, 0]), 0);
      if (o && o.heart && o.heart_rev > 0) {
        const [x, y, size] = o.heart, hr = o.heart_rev, fw = 0.45 * size, fh = 0.52 * size, pw = 18, ph = 9;
        u.uH.push(x, y, fw, fh);
        u.uPn.push(x + fw + pw + 20, y + fh * 0.5, pw, ph);
        u.uHA.push(Math.min(1, hr * 2), Math.min(1, Math.max(0, hr * 2 - 0.4)), HEART[3] * 60 + 2 * Math.sin(S.time * 0.7 + k) + Math.sin(S.time * 2.3), 0);
      } else { u.uH.push(0, 0, 1, 1); u.uPn.push(0, 0, 1, 1); u.uHA.push(0, 0, 0, 0); }
    }
    const [bx, by, bw, bh] = u.uQ;
    pass(sh.compose, null, [tex.cam, rt.render, rt.aux], {
      uFx: [S.glitch, S.seed, S.time, 0], uMix: [0.6, 1, 0.85, 0.035], uMix2: [1.1, 0.35, 1, 0], uBox0: [bx, by, Math.max(bw, bh), u.uQA[0]], ...u });
  };
});
