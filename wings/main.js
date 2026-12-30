// Angel wings. MediaPipe finds your body, your face and your hands. The first time your side or your back is to the
// camera, wings grow out of your back between the shoulder blades. They keep beating, and a downstroke now and then
// shakes a feather loose. Turn to the front and the wings stay on your back: your body hides the part of them behind it.
// Up to three people at once, each with their own wings.
// The web version has the wings only (the TouchDesigner file also has robot headphones, hands and heart: see robot/).
// Key 1 turns the wings off or grows them out again.
import { Page } from '../lib/page.js';
import { People, Frame, MOST, LOST, add, sub, scl } from '../lib/people.js';
import { topShader, matShader, pass, draw, mesh, texture, upload, imageTexture, target, begin, end, camera, loadMesh } from '../lib/gl.js';
import * as SH from './shaders.js';

const W = 1280, H = 720;
const GROW = 1.0;            // seconds for the wings to grow out
const BEAT = 0.6;            // wing beats a second
const FLAP = 0.6;            // how loud a wing beat is
const SIZE = 3.47;           // each wing, top to feather tips, in torso lengths: as long as you are tall
const BACK = 0.12;           // wing roots this many torso lengths behind the middle of your body
const DROP = [0.8, 0.35];    // chance a downstroke drops one feather, chance it drops a second one
const FEATHERS = 24;         // falling feathers at most
const FALL = [85.0, 2.4];    // feathers settle to falling this many pixels a second; air drag
const ROOT = [0.028, 0, 0];  // the wing roots in the wing model (one each side of the spine)
const CFG = { rest: 0.28, beat: 0.22, tip: 0.15, lag: 1.3, swing: -0.25, swing_beat: -0.12, flutter: 0.035, fold_lift: -0.35, fold_swing: -1.25 };
const TIPS = [[0.0227, -0.4523, -0.0081], [0.075, -0.4446, -0.0071], [0.1415, -0.4541, 0.0275], [0.1607, -0.4552, 0.0094], [0.2276, -0.4437, 0.0481], [0.2642, -0.5952, 0.1049], [0.2744, -0.6022, 0.1125], [0.3549, -0.6026, 0.0782], [0.3714, -0.7514, 0.1841], [0.3992, -0.665, 0.1816], [0.4769, -0.7501, 0.1643], [0.4838, -0.6935, 0.161], [0.5343, -0.6477, 0.1799], [0.5713, -0.5822, 0.1974], [0.1239, -0.0958, -0.0105], [0.195, 0.0682, 0.0374], [0.2492, 0.0834, 0.0939], [0.1804, 0.0075, 0.0329], [0.1432, 0.1366, 0.0492], [0.1538, -0.0886, 0.0152], [0.2978, 0.0434, 0.0827], [0.1882, 0.1573, 0.0691], [0.1718, 0.0658, 0.0476], [0.1844, 0.1518, 0.0743], [0.1614, 0.1045, 0.0521], [0.4127, -0.1612, 0.1024], [0.3348, -0.0011, 0.124], [0.235, -0.1911, 0.0221], [0.184, 0.0715, 0.0499], [0.372, -0.1375, 0.1014]];   // points on the right wing (wing units) that feathers fall from
const GLITCH = [3.0, 7.0];   // seconds between two glitches
const DEG = Math.PI / 180;

const clampv = (x, lo, hi) => Math.min(Math.max(x, lo), hi);
const rand = (a, b) => a + Math.random() * (b - a);
const smooth01 = x => { x = clampv(x, 0, 1); return x * x * (3 - 2 * x); };

const page = new Page({
  title: 'Fallen Angel',
  about: 'Turn sideways or turn your back to the camera, and angel wings grow out of your back. They keep flapping and shed a feather now and then.',
  how: [
    'Stand back so the camera sees you from head to hips.',
    'Turn to the side or turn your back: wings grow out between your shoulder blades.',
    'Turn to the front again: the wings stay on your back, behind you.',
    'Press 1 to hide the wings or grow them again.',
  ],
  track: { hands: false, face: true, pose: true, poseConf: 0.335 },
  credits: 'Models (Sketchfab, CC BY 4.0), adapted for this piece: "Angel-wings" by Nobby76; the falling feather from "Feather 3d - pluma -" by vmmaniac. Wing beats: "Dragon Flap" by VishwaJai (OpenGameArt), CC0, reworked.',
});

page.run(async pg => {
  const gl = pg.gl;
  const MB = 2;   // colour buffers of the render: 0 the picture, 1 what glows
  const sh = {
    mask: topShader(gl, SH.BODY_MASK_PIXEL),
    aux: topShader(gl, SH.AUX_PIXEL),
    compose: topShader(gl, SH.COMPOSE_PIXEL),
    wing: matShader(gl, SH.WING_VERTEX, SH.WING_PIXEL, { colorBuffers: MB }),
    feather: matShader(gl, SH.FEATHER_VERTEX, SH.WING_PIXEL, { colorBuffers: MB, instancing: true }),
  };
  const M = {};
  const flap = pg.sound.load('flap', '../dragon/flap.m4a');            // the dragon's wing beat
  await Promise.all(['wing_feathers', 'wing_base', 'feather'].map(async n => {
    M[n] = mesh(gl, await loadMesh('models/' + n + (n === 'feather' ? '.bin' : '.pak')));
  }));
  await flap;
  const img = (f, o) => imageTexture(gl, 'models/' + f, o);
  const tex = {
    wingColor: await img('wing_feathers_color.webp', { filter: 'nearest' }),
    wingNormal: await img('wing_feathers_normal.webp', { filter: 'nearest', wrap: 'repeat' }),
    baseColor: await img('wing_base_color.jpg', { filter: 'nearest' }),
    baseNormal: await img('wing_base_normal.webp', { filter: 'nearest', wrap: 'repeat' }),
    featherColor: await img('feather_photo.webp', { filter: 'nearest' }),
    flatNormal: texture(gl, { w: 8, h: 8, filter: 'nearest', wrap: 'repeat' }),
    feathers: texture(gl, { w: FEATHERS, h: 4, format: 'rgba32f', filter: 'nearest' }),
    cam: texture(gl, { w: 1280, h: 720, filter: 'mipmap' }),
    body: texture(gl, { w: 10, h: MOST, format: 'rgba32f', filter: 'nearest' }),
  };
  const rt = {
    mask: target(gl, 640, 360, { wrap: 'repeat' }),
    render: target(gl, 1280, 720, { depth: true, buffers: MB, filter: 'mipmap' }),
    aux: target(gl, 640, 360, { filter: 'mipmap' }),
  };
  const view = camera({ t: [640, 360, 2000], fov: 2 * Math.atan(360 / 2000) / DEG, aspect: 16 / 9, near: 50, far: 6000 });

  const people = new People(pg.tracker);
  const S = { time: 0, glitch: 0, glitch_at: 2, glitch_len: 0.2, seed: 0, on: true, count: 0,
    fon: new Array(FEATHERS).fill(false), fx: [], fv: [], fr: [], fs: [], fage: new Float32Array(FEATHERS), flife: new Float32Array(FEATHERS),
    fsize: new Float32Array(FEATHERS), fphase: new Float32Array(FEATHERS), feathers: new Float32Array(FEATHERS * 4 * 4) };
  for (let k = 0; k < FEATHERS; k++) { S.fx.push([0, 0, 0]); S.fv.push([0, 0, 0]); S.fr.push([0, 0, 0]); S.fs.push([0, 0, 0]); }
  upload(tex.flatNormal, new Uint8Array(8 * 8 * 4).map((_, i) => [128, 128, 255, 255][i % 4]));   // a flat normal map for the feathers

  // ---------- the wing beat (the same as the wing shader) and the falling feathers ----------
  const rotZ = (a, v) => { const c = Math.cos(a), s = Math.sin(a); return [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]]; };
  const rotY = (a, v) => { const c = Math.cos(a), s = Math.sin(a); return [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]]; };
  const wingPoint = (p, m, side) => {
    // a point of the right wing model, moved by the beat, put on the given side of your back, in pixels
    const c = CFG;
    let q = sub(m, ROOT);
    const span = clampv(q[0] / 0.6, 0, 1);
    const ph = p.wing.phase, fold = 1 - smooth01(p.wing.grow);
    let lift = c.rest + c.beat * Math.sin(ph) + c.tip * span * span * Math.sin(ph - c.lag);
    let swing = (c.swing + c.swing_beat * Math.cos(ph)) * (0.3 + 0.7 * span);
    lift += (c.fold_lift - lift) * fold;
    swing += (c.fold_swing * (0.3 + 0.7 * span) - swing) * fold;
    q = add(rotY(swing, rotZ(lift, q)), ROOT);
    q[0] *= side;
    const [px, py, roll] = p.place;
    const size = p.size * SIZE * (0.9 + 0.1 * smooth01(p.wing.grow));
    const local = add(scl([-q[0], q[1], -q[2]], size), [0, 0, -p.size * BACK]);     // the model reaches back along +z
    return add(rotZ(roll, rotY(p.yaw, local)), [px, py, 0]);
  };

  const drop = p => {
    const k = S.fon.indexOf(false);
    if (k < 0 || !p.place || !p.size) return;
    const side = Math.random() < 0.5 ? -1 : 1;
    S.fx[k] = wingPoint(p, TIPS[Math.floor(Math.random() * TIPS.length)], side);
    S.fv[k] = [side * rand(-30, 50), rand(-90, -40), rand(-20, 20)];
    S.fr[k] = [rand(0, 360), rand(0, 360), rand(0, 360)];
    S.fs[k] = [rand(-120, 120), rand(-200, 200), rand(-90, 90)];
    S.fage[k] = 0; S.flife[k] = rand(3.5, 5.0);
    S.fsize[k] = p.size * rand(0.3, 0.5);
    S.fphase[k] = rand(0, 2 * Math.PI);
    S.fon[k] = true;
  };

  const feathersStep = dt => {
    const g = FALL[0] * FALL[1], drag = Math.exp(-FALL[1] * dt);
    for (let k = 0; k < FEATHERS; k++) {
      if (!S.fon[k]) continue;
      const v = S.fv[k], x = S.fx[k], r = S.fr[k], sp = S.fs[k], t = S.fage[k];
      v[1] -= g * dt;
      for (let c = 0; c < 3; c++) v[c] *= drag;
      const sway = Math.cos(t * 2.6 + S.fphase[k]) * 70;                 // a feather rocks from side to side as it falls
      x[0] += (v[0] + sway) * dt; x[1] += v[1] * dt; x[2] += v[2] * dt;
      for (let c = 0; c < 3; c++) r[c] += sp[c] * dt;
      r[2] = Math.sin(t * 2.6 + S.fphase[k]) * 35 + sp[2] * t * 0.2;
      S.fage[k] += dt;
      S.fon[k] = S.fage[k] < S.flife[k] && x[1] > -200;
    }
    // the instance table: one column a feather; rows: position (pixels), turn (degrees), size, colour (opacity in alpha)
    const d = S.feathers;
    d.fill(0);
    for (let k = 0; k < FEATHERS; k++) {
      const t = S.fage[k], life = Math.max(S.flife[k], 1e-3);
      const a = S.fon[k] ? clampv(t / 0.15, 0, 1) * clampv((life - t) / 1.2, 0, 1) : 0;
      const sz = S.fon[k] ? S.fsize[k] : 0;
      d.set([...S.fx[k], 1], (0 * FEATHERS + k) * 4);
      d.set([...S.fr[k], 0], (1 * FEATHERS + k) * 4);
      d.set([sz, sz, sz, 0], (2 * FEATHERS + k) * 4);
      d.set([1, 1, 1, a], (3 * FEATHERS + k) * 4);
    }
  };

  pg.onKey = name => {
    // key 1 (as in the TouchDesigner file): the wings off, or on again growing out at once
    if (name !== '1') return;
    S.on = !S.on;
    for (const p of people.list) {
      p.wing.grown = S.on && S.time - p.seen < LOST;
      if (S.on) p.wing.grow = 0;
    }
    if (S.on) { S.fon.fill(false); S.glitch_at = S.time; }
  };

  // one person's wings, one step on
  const wings = (dt, p) => {
    const w = p.wing || (p.wing = { grow: 0, grown: false, phase: S.count++ % 3 * 2.1, frame: new Frame() });   // nobody beats in step with another
    const present = S.time - p.seen < LOST;
    if (present && p.facing !== 0 && !w.grown && S.on) {              // a side or a back seen: the wings grow
      w.grown = true;
      S.glitch_at = S.time;
    }
    if (!present) w.grown = false;                                    // no body for a while: the wings fold away
    w.grow = clampv(w.grow + (w.grown ? dt / GROW : -dt / 0.6), 0, 1);
    const oldPh = w.phase;
    w.phase = (w.phase + dt * BEAT * 2 * Math.PI) % (2 * Math.PI);
    if (w.grow > 0.25 && oldPh < Math.PI / 2 && Math.PI / 2 <= w.phase) {   // the wings start down: the rush of air is loudest halfway
      const at = p.place ? clampv(p.place[0] / W * 2 - 1, -1, 1) : 0;
      pg.sound.play('flap', { gain: FLAP * smooth01(w.grow) * rand(0.85, 1), rate: rand(0.94, 1.04), pan: at * 0.6 });
    }
    if (w.grow > 0.95 && oldPh < Math.PI && Math.PI <= w.phase && Math.random() < DROP[0]) {   // the middle of a downstroke
      drop(p);
      if (Math.random() < DROP[1]) drop(p);
    }
    w.frame.step(p.frame(S.time), dt);                                // a thin tracking frame shaped to the face
  };

  return (now, dt) => {
    dt = Math.min(1 / 20, Math.max(1 / 240, dt));
    S.time += dt;
    const list = people.step(dt);
    for (const p of list) wings(dt, p);
    feathersStep(dt);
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
    if (pg.tracker.ready) upload(tex.cam, pg.tracker.mirror);
    pass(sh.mask, rt.mask, [tex.body], { uRes: [1280, 720, 0, 0] });
    begin(gl, rt.render, [0, 0, 0, 0]);
    const opt = { cam: view, blend: 'premult' };
    for (const p of list) {
      const { grow, phase } = p.wing;
      if (grow <= 0.001 || !p.place) continue;
      const [px, py, roll] = p.place, back = p.size * BACK;
      const wingU = { uPlace: [px, py, p.size * SIZE, p.yaw], uPose: [roll, grow, phase, back],
        uBeat: [0.28, 0.22, 0.15, 1.3], uSwing: [-0.25, -0.12, -0.35, -1.25], uSoft: [S.time, 0.035, 0, 0],
        uRes: [rt.render.w, rt.render.h, back, grow], uTint: [0.93, 0.96, 1, 0.35], uKind: [0, 0, 0, 0], sMask: rt.mask };
      draw(sh.wing, M.wing_feathers, { ...opt, instances: 3, uniforms: { ...wingU, sColor: tex.wingColor, sNormal: tex.wingNormal } });
      draw(sh.wing, M.wing_base, { ...opt, uniforms: { ...wingU, sColor: tex.baseColor, sNormal: tex.baseNormal } });
    }
    if (S.fon.some(Boolean)) {
      upload(tex.feathers, S.feathers);
      draw(sh.feather, M.feather, { ...opt, instances: FEATHERS, uniforms: { sTDInstance: tex.feathers, uRes: [rt.render.w, rt.render.h, (list[0] && list[0].size || 300) * BACK, 1],
        uTint: [0.93, 0.96, 1, 0.35], uKind: [1, 0, 0, 0], sColor: tex.featherColor, sNormal: tex.flatNormal, sMask: rt.mask } });
    }
    end(gl, rt.render);
    pass(sh.aux, rt.aux, [rt.render.extra[0], rt.mask]);
    const u = { uQ: [], uQA: [], uHA: new Array(4 * MOST).fill(0) };
    for (let k = 0; k < MOST; k++) {
      const f = list[k] && list[k].wing.frame;
      u.uQ.push(...(f ? f.at : [0, 0, 1, 1]), 0, 0, 1, 1, 0, 0, 1, 1);
      u.uQA.push(f ? f.a : 0, 0, 0, 0);
    }
    const [bx, by, bw, bh] = u.uQ;
    pass(sh.compose, null, [tex.cam, rt.render, rt.aux], {
      uFx: [S.glitch, S.seed, S.time, 0], uMix: [0.6, 1, 0.85, 0.035], uMix2: [1.1, 0.35, 1, 0], uBox0: [bx, by, Math.max(bw, bh), u.uQA[0]], ...u });
  };
});
