// Brain of the slot machine. Every frame it reads your face, finds your eyes and blinks, spins the three reels on
// each blink, decides the vibe (soda pop or cyber zen) and moves the stickers. Everything is written into a small
// texture the machine shader draws.
import { Page } from '../lib/page.js';
import { topShader, pass, texture, upload, imageTexture, target, makeBlur } from '../lib/gl.js';
import { MACHINE, MIST } from './shaders.js';

const LOOK = { sticker: 1.0, bulbs: 1.0, gingham: 0.55, banner: 1.0, bloom: 0.45, haze: 0.08, glow: 0.22, glow_cam: 0.04 };
const BLINK = [0.42, 0.24];   // eye blink score to count a blink, and to count the eyes open again
const BLINK_RISE = 0.22;      // ... and how far above your usual open-eye score it must go
const BLINK_GAP = 0.30;       // seconds: two blinks closer than this are one blink
const SYMBOLS = 8;            // 0..3 soda pop (melon soda, cherry, jelly, sundae), 4..7 cyber zen (lotus, orchid, drop, leaf)
const STRIPS = [[0, 4, 1, 5, 2, 6, 3, 7], [4, 2, 7, 0, 5, 3, 6, 1], [1, 6, 3, 4, 0, 7, 2, 5]];
// the three real spins in spins.m4a (start of each, in seconds) and when each reel stops in them
const SOUND_AT = [0.0, 3.6, 7.2];
const SOUND_LONG = 3.6;
const STOPS = [[1.83, 2.29, 2.94], [1.88, 2.35, 2.98], [1.95, 2.48, 3.07]];
const TRAVEL = [14, 17, 20];  // at least this many symbols go past on each reel
const JACKPOT = 0.07;         // chance that all three reels land on the same symbol
const SHOW = 1.6;             // seconds the result shines before the next blink can spin again
const VIBE_FADE = 0.8;        // seconds to change the frame to the new vibe
const STICKERS = 12;
const STICKER_EVERY = [0.7, 1.5];
const STICKER_LIFE = [4.0, 7.0];
const STICKER_SIZE = [74, 138];
const STICKER_TILES = [[[8, 0], [9, 0], [10, 0], [11, 0], [12, 0]], [[13, 0], [14, 0], [15, 0], [16, 0], [17, 0]]];
const FRAME_TILES = [[0, 1], [4, 5]];   // soda pop: lace doily, cherries; cyber zen: two lotus flowers
const FRAME = 6;
const FRAME_SIZE = [180, 250];
const UPRIGHT = [1, 4, 5];              // these stay upright; the lace turns along the border
const W = 1280, H = 720;
const CAM = [248, 10, 784, 441];        // camera window on screen: x, y, width, height (pixels, from the top left)

const rand = (a, b) => a + Math.random() * (b - a);
const choice = a => a[Math.floor(Math.random() * a.length)];
const randInt = n => Math.floor(Math.random() * n);
const mod = (a, n) => ((a % n) + n) % n;

const page = new Page({
  title: 'Blink Slot Machine',
  about: 'A three reel slot machine you spin by blinking. The reels decide the vibe: soda pop or cyber zen.',
  how: [
    'Look at the camera and blink.',
    'Each blink spins the reels; they stop one by one.',
    'Two soda pop pictures give the machine a soda pop look; two zen pictures give it a cyber zen look. Three matching pictures win the jackpot.',
  ],
  track: { face: true },
  credits: 'Pictures from Pixabay (Pixabay Content License): 4431112, 1239092, 5826788, 1932375, 3504363, 2115259, 1828830, 2420205, 2402449, 9715105, 144644, 6006100, 7005688, 371233, 2099735, 3318911, 20936, 9480927, 7630545, 549114, 1341227, 4519290, 2115260. Spin sound: "Slot Machine, Antique, Barrels Spinning" by designerschoice, freesound.org/s/808160, CC BY 4.0. Font: Arial Rounded MT Bold.',
});

page.run(async pg => {
  const gl = pg.gl;
  const sh = { machine: topShader(gl, MACHINE), mist: topShader(gl, MIST) };
  const tex = {
    atlas: await imageTexture(gl, 'atlas.webp', { filter: 'mipmap' }),
    cam: texture(gl, { w: 1280, h: 720 }),
    data: texture(gl, { w: 32, h: 8, format: 'rgba32f', filter: 'nearest' }),
  };
  const rtMachine = target(gl, 1280, 720);
  const blur = makeBlur(gl, 1280, 720, { preshrink: 1 });
  pg.sound.load('spins', 'spins.m4a');
  let voice = null;

  const S = { time: 0, faceFrame: -1, faces: [], eyes: new Map(), base: 0.1, blinks: 0,
    pos: [0, 0, 0], speed: [0, 0, 0], spin: null, ready_at: 0, vibe: randInt(2), flash: 0, jackpot: 0, result_t: -99,
    stickers: [], frame: [], next_sticker: 0.5, data: new Float32Array(8 * 32 * 4) };
  S.mix = S.vibe;
  S.result = [0, 1, 2].map(r => STRIPS[r][0]);

  const readFaces = () => {
    if (pg.tracker.frame === S.faceFrame) return S.faces;
    S.faceFrame = pg.tracker.frame;
    S.faces = pg.tracker.faces.slice(0, 3).map(info => {
      const L = info.landmarks;
      const p = i => [L[i].x, L[i].y];
      const eyes = [[33, 133, 159, 145, 468], [362, 263, 386, 374, 473]].map(([ca, cb, top, bottom, iris]) => {
        const a = p(ca), b = p(cb);
        const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const w = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const ir = L.length > iris ? p(iris) : c;
        const t = p(top), bo = p(bottom);
        return { c, w, iris: ir, ear: Math.hypot(t[0] - bo[0], t[1] - bo[1]) / Math.max(w, 1e-4) };
      });
      let score;
      if ('eyeBlinkLeft' in info.shapes) score = ((info.shapes.eyeBlinkLeft || 0) + (info.shapes.eyeBlinkRight || 0)) / 2;
      else score = Math.min(1, Math.max(0, (0.27 - (eyes[0].ear + eyes[1].ear) / 2) / 0.15));
      let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
      for (let i = 0; i < 468; i++) {
        x0 = Math.min(x0, L[i].x); y0 = Math.min(y0, L[i].y); x1 = Math.max(x1, L[i].x); y1 = Math.max(y1, L[i].y);
      }
      return { id: info.id, eyes, score, box: [x0, y0, x1, y1] };
    });
    return S.faces;
  };

  const blink = (dt, face) => {
    // everybody has open eyes of their own, so everybody's blink is measured against their own
    let e = S.eyes.get(face.id);
    if (!e) S.eyes.set(face.id, e = { base: S.base, closed: false, last: -9, flash: 0 });
    if (S.time - e.seen > 0.1) e.closed = false;
    e.seen = S.time;
    const s = face.score;
    if (!e.closed) S.base = e.base += (s - e.base) * Math.min(1, dt * 0.8);   // the usual open-eye score
    const enter = Math.max(BLINK[0], e.base + BLINK_RISE);
    const leave = Math.max(BLINK[1], e.base + BLINK_RISE * 0.4);
    if (!e.closed && s > enter) {
      e.closed = true;
      if (S.time - e.last > BLINK_GAP) {
        e.last = S.time;
        S.blinks += 1;
        e.flash = 1;
        return true;
      }
    } else if (e.closed && s < leave) e.closed = false;
    return false;
  };

  const spin = () => {
    // start a spin: choose where each reel stops, play one of the three real spin sounds
    const v = randInt(3);
    let target;
    if (Math.random() < JACKPOT) { const sym = randInt(SYMBOLS); target = [sym, sym, sym]; }
    else target = [randInt(SYMBOLS), randInt(SYMBOLS), randInt(SYMBOLS)];
    const plan = [0, 1, 2].map(r => {
      const p0 = Math.round(S.pos[r]);
      const k = STRIPS[r].indexOf(target[r]);
      let end = p0 + TRAVEL[r];
      end += mod(k - end, SYMBOLS);
      return [p0, end];
    });
    S.spin = { t0: S.time, stops: STOPS[v], plan, target, done: false };
    S.jackpot = 0;
    S.result_t = -99;
    if (voice) voice.stop();
    voice = pg.sound.play('spins', { offset: SOUND_AT[v], gain: 0.9 });
    if (voice) voice.src.stop(pg.sound.ctx.currentTime + SOUND_LONG);
  };

  const reels = dt => {
    const sp = S.spin;
    if (!sp) { S.speed = [0, 0, 0]; return; }
    const t = S.time - sp.t0;
    for (let r = 0; r < 3; r++) {
      const [p0, end] = sp.plan[r];
      const ts = sp.stops[r];
      const old = S.pos[r];
      if (t < ts) {
        const u = t / ts;
        const ramp = Math.min(1, t / 0.12);                          // the reel takes a moment to get going
        const e = 1 - (1 - u) ** 2.4;
        S.pos[r] = p0 + (end - p0) * e * (0.35 + 0.65 * ramp);
      } else {
        const k = t - ts;                                            // a small kick back when it locks
        S.pos[r] = end + 0.09 * Math.sin(k * 34) * Math.exp(-k * 16);
      }
      S.speed[r] = (S.pos[r] - old) / Math.max(dt, 1e-3);
    }
    if (!sp.done && t > sp.stops[2] + 0.12) {
      sp.done = true;
      const tg = sp.target;
      S.result = tg.slice();
      S.vibe = tg.filter(x => x < 4).length >= 2 ? 0 : 1;
      S.jackpot = tg[0] === tg[1] && tg[1] === tg[2] ? 1 : 0;
      S.flash = 1;
      S.result_t = S.time;
      S.ready_at = S.time + SHOW;
      for (let i = 0; i < (S.jackpot ? 10 : 5); i++) addSticker(true);
      placeFrame(S.faces);
    }
    if (sp.done && S.time > S.ready_at + 2) {
      S.spin = null;
      S.pos = S.pos.map(x => Math.round(x));
    }
  };

  const freeSpot = (faces, size) => {
    for (let n = 0; n < 30; n++) {
      const z = Math.random();
      let x, y;
      if (z < 0.42) { x = rand(20, CAM[0] - 10); y = rand(30, H - 30); }
      else if (z < 0.84) { x = rand(CAM[0] + CAM[2] + 10, W - 20); y = rand(30, H - 30); }
      else {
        x = rand(CAM[0] + 40, CAM[0] + CAM[2] - 40); y = rand(CAM[1] + 40, CAM[1] + CAM[3] - 40);
        if (faces.some(({ box: [x0, y0, x1, y1] }) => {              // never over a face
          const cx0 = CAM[0] + x0 * CAM[2], cx1 = CAM[0] + x1 * CAM[2];
          const cy0 = CAM[1] + y0 * CAM[3], cy1 = CAM[1] + y1 * CAM[3];
          const mx = (cx1 - cx0) * 0.35 + size * 0.5, my = (cy1 - cy0) * 0.35 + size * 0.5;
          return cx0 - mx < x && x < cx1 + mx && cy0 - my < y && y < cy1 + my;
        })) continue;
      }
      if (S.stickers.every(s => Math.hypot(x - s.x, y - s.y) > (size + s.size) * 0.55)) return [x, y];
    }
    return null;
  };
  const addSticker = (burst = false) => {
    if (S.stickers.length >= STICKERS + (burst ? 6 : 0)) return;
    const size = rand(...STICKER_SIZE) * (burst ? 1.1 : 1);
    const spot = freeSpot(S.faces, size);
    if (!spot) return;
    const [tile, kind] = choice(STICKER_TILES[S.vibe]);
    S.stickers.push({ x: spot[0], y: spot[1], size, tile, kind, age: 0, life: rand(...STICKER_LIFE), rot: rand(-0.35, 0.35),
      seed: Math.random(), vibe: S.vibe });
  };
  const placeFrame = faces => {
    // the old pieces shrink away, new ones grow at random places on the camera window border (never over a face)
    for (const f of S.frame) f.dying = true;
    const [x0, y0, w, h] = CAM;
    const per = 2 * (w + h);
    const fresh = [];
    for (let n = 0; n < 300 && fresh.length < FRAME; n++) {
      const s = rand(0, per);
      let x, y, ang;
      if (s < w) { x = x0 + s; y = y0; ang = 0; }
      else if (s < w + h) { x = x0 + w; y = y0 + s - w; ang = 1.5708; }
      else if (s < 2 * w + h) { x = x0 + w - (s - w - h); y = y0 + h; ang = 3.1416; }
      else { x = x0; y = y0 + h - (s - 2 * w - h); ang = -1.5708; }
      if (y > y0 + h - 40 && x0 + 150 < x && x < x0 + w - 150) continue;   // keep the middle above the reels free
      const size = rand(...FRAME_SIZE);
      if (faces.some(({ box: [fx0, fy0, fx1, fy1] }) => {
        const ax0 = x0 + fx0 * w, ax1 = x0 + fx1 * w, ay0 = y0 + fy0 * h, ay1 = y0 + fy1 * h;
        const r = size * 0.42;
        return ax0 - r < x && x < ax1 + r && ay0 - r < y && y < ay1 + r;
      })) continue;
      if (fresh.some(q => Math.hypot(x - q.x, y - q.y) < (size + q.size) * 0.45)) continue;
      const tile = choice(FRAME_TILES[S.vibe]);
      const rot = (UPRIGHT.includes(tile) ? 0 : ang) + rand(-0.3, 0.3);
      fresh.push({ x, y, size, tile, rot, flip: choice([-1, 1]), age: 0, dying: false });
    }
    S.frame = S.frame.filter(f => f.dying).slice(-8).concat(fresh);
  };
  const frameStep = dt => {
    S.frame = S.frame.filter(f => {
      f.age += dt;
      if (f.dying) { f.out = (f.out || 0) + dt; if (f.out > 0.45) return false; }
      return true;
    });
  };
  const stickers = dt => {
    if (S.time > S.next_sticker) {
      S.next_sticker = S.time + rand(...STICKER_EVERY);
      if (S.stickers.length < STICKERS) addSticker();
    }
    S.stickers = S.stickers.filter(s => {
      s.age += dt;
      if (s.vibe !== S.vibe && s.age < s.life - 0.5) s.life = s.age + 0.5;   // the old vibe's stickers leave
      return s.age < s.life;
    });
  };

  const write = faces => {
    const d = S.data;
    d.fill(0);
    const put = (row, col, a, b, c, e) => { const i = (row * 32 + col) * 4; d[i] = a; d[i + 1] = b; d[i + 2] = c; d[i + 3] = e; };
    for (let r = 0; r < 3; r++) {
      put(0, r, mod(S.pos[r], SYMBOLS), S.speed[r], 0, 0);
      for (let i = 0; i < SYMBOLS; i++) d[(1 * 32 + r * SYMBOLS + i) * 4] = STRIPS[r][i];
    }
    faces.forEach((face, k) => {
      face.eyes.forEach((eye, e) => {
        put(2, k * 6 + e, eye.c[0], eye.c[1], eye.w, eye.ear);
        put(2, k * 6 + 2 + e, eye.iris[0], eye.iris[1], 0, 0);
      });
      put(2, k * 6 + 4, S.eyes.get(face.id).flash, 0, 0, 0);
    });
    const sp = S.spin;
    const spinning = sp && !sp.done ? 1 : 0;
    put(3, 0, S.mix, S.flash, S.jackpot, spinning);
    put(3, 1, 0, faces.length, S.time - S.result_t, S.time);
    put(3, 2, S.result[0], S.result[1], S.result[2], !sp || sp.done ? 1 : 0);
    S.stickers.slice(0, 20).forEach((s, i) => {
      put(4, i, s.x, s.y, s.size, s.tile);
      put(5, i, s.age, s.life, s.rot, s.kind + 0.5 * s.seed);
    });
    S.frame.slice(0, 16).forEach((f, i) => {
      let k;
      if (f.dying) k = Math.max(0, 1 - (f.out || 0) / 0.45);
      else { const u = Math.min(1, f.age / 0.55); k = 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2; }   // springs in
      put(6, i, f.x, f.y, f.size, f.tile);
      put(7, i, k, f.rot, f.flip, 0);
    });
    put(3, 3, Math.min(S.stickers.length, 20), Math.min(S.frame.length, 16), 0, 0);
  };

  placeFrame([]);

  return (now, dt) => {
    dt = Math.min(1 / 20, Math.max(1 / 240, dt));
    S.time += dt;
    const faces = readFaces();
    if (faces.filter(f => blink(dt, f)).length && S.time >= S.ready_at && (!S.spin || S.spin.done)) spin();
    reels(dt);
    S.mix += (S.vibe - S.mix) * Math.min(1, dt / VIBE_FADE * 3);
    S.flash = Math.max(0, S.flash - dt * 0.6);
    for (const [id, e] of S.eyes) { e.flash = Math.max(0, e.flash - dt * 3); if (S.time - e.seen > 1) S.eyes.delete(id); }
    stickers(dt);
    frameStep(dt);
    write(faces);
    upload(tex.data, S.data);
    if (pg.tracker.ready) upload(tex.cam, pg.tracker.mirror);
    pass(sh.machine, rtMachine, [tex.cam, tex.atlas, tex.data],
      { uLook: [LOOK.sticker, LOOK.bulbs, LOOK.gingham, LOOK.banner], uMist: [LOOK.bloom, LOOK.haze, 0, 0] });
    const glow = blur.run(rtMachine, 22);
    pass(sh.mist, null, [rtMachine, glow], { uGlow: [LOOK.glow, LOOK.glow_cam, 0, 0] });
  };
});
