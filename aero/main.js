// Bubbles. Make a ring with your thumb and index finger in front of your lips and blow with pursed lips: a bunch of
// bubbles comes out of the ring and floats all over the screen. Each bubble holds a picture from the 2000s, a goldfish
// in water, or a brick game that plays by itself. Poke a bubble with a fingertip and it bursts into droplets. Old
// Windows dialogs pop up now and then. sounds.js has the gurgle of a new bubble and the pop of a burst one.
import { Page } from '../lib/page.js';
import { topShader, pass, texture, upload, imageTexture, target, loadJSON } from '../lib/gl.js';
import { COMPOSE, UI } from './shaders.js';
import { Bubbles, FILES } from './sounds.js';

const W = 1280, H = 720;
const LOOK = { grade: 1.0, aqua: 1.0, picture: 0.9, shine: 1.0, fish: 3, fish_size: 170.0, fish_speed: 0.22 };
const BLOW = [0.2, 0.12];      // pursed lips: blend shape score to start blowing, to stop
const RING = 0.5;              // thumb and index tips closer than this share of the palm make a ring
const NEAR = 1.0;              // the ring counts within this many face heights of your mouth
const GRACE = 0.4;             // seconds the ring or the pursed lips may drop out without stopping the bubbles
const BURST = [9, 16];         // bubbles in the first puff of a blow, as from a soap bubble wand
const RATE = 5.0;              // then bubbles a second while you keep blowing
const MAX = 32;                // bubbles at once
const LIFE = [8.0, 14.0];      // seconds a bubble floats around the screen before it pops
const SIZE = [0.5, 2.8];       // bubble radius in ring radii, at least 30 pixels a ring (most of them small)
const KINDS = [0.7, 0.15, 0.15];   // shares of bubbles with a picture, a goldfish in water, the brick game
const BRICK = 0.11;            // seconds a falling brick takes per row
const FACE_KEEP = 0.3;         // seconds the last face still counts after MediaPipe loses it
const POKE = [0.8, 0.3];       // a fingertip pops a bubble older than this (seconds) within its radius plus this share of a palm
const POP = 0.35;              // seconds from the tear to the last droplet of mist
const POPUP = [[5.0, 10.0], [3.0, 5.5], 3];   // old Windows dialogs: seconds between, seconds one stays, error dialogs in a cascade

// the seven bricks (cells in a 4x4 box), as in the brick games
const PIECES = [[[0, 1], [1, 1], [2, 1], [3, 1]], [[1, 0], [2, 0], [1, 1], [2, 1]], [[1, 0], [0, 1], [1, 1], [2, 1]],
  [[1, 0], [2, 0], [0, 1], [1, 1]], [[0, 0], [1, 0], [1, 1], [2, 1]], [[0, 0], [0, 1], [1, 1], [2, 1]],
  [[2, 0], [0, 1], [1, 1], [2, 1]]];

const rand = (a, b) => a + Math.random() * (b - a);
const randint = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const page = new Page({
  title: 'Frutiger Aero Bubbles',
  about: 'Blow soap bubbles through a ring of your fingers. Each bubble holds a picture from the 2000s, a goldfish in water or a brick game.',
  how: [
    'Make a ring with your thumb and index finger in front of your lips.',
    'Purse your lips and blow: bubbles come out of the ring.',
    'Poke a bubble with a fingertip to burst it.', 'Turn your sound on for this one.',
  ],
  track: { hands: true, face: true, numHands: 2 },
  credits: 'Pictures in the bubbles: Wikimedia Commons, each with its author and licence in https://dbduyen.github.io/aero/atlas.json. '
    + 'Meadow on the home page card: "Vayang Rolling Hills, Batanes, Philippines" by Johnkevinreglos (Wikimedia Commons), CC BY-SA 4.0, made softer and greener, same licence. '
    + 'Sounds from freesound.org, cleaned: "Blowing Bubbles.MP3" by 4Cairnz (https://freesound.org/s/689633/) and "Single Water Bubbles" by Kinoton (https://freesound.org/s/395556/), CC0.',
});

page.run(async pg => {
  const gl = pg.gl;
  const A = await loadJSON('atlas.json');
  const U = await loadJSON('ui.json');
  const TILES = A.tiles.length;
  const DIALOGS = [U.error.slice(2), U.menu.slice(2)];
  const sh = { compose: topShader(gl, COMPOSE), ui: topShader(gl, UI) };
  const tex = {
    atlas: await imageTexture(gl, 'atlas.webp', { filter: 'mipmap' }),
    ui: await imageTexture(gl, 'ui.webp'),
    cam: texture(gl, { w: W, h: H }),
    data: texture(gl, { w: 32, h: 24, format: 'rgba32f', filter: 'nearest' }),
  };
  const rt = target(gl, W, H);
  await Promise.all(FILES.map(n => pg.sound.load(n, 'sounds/' + n + '.flac')));
  const heard = new Bubbles(pg.sound);

  const z = () => new Float64Array(MAX);
  const S = {
    time: 0, people: new Map(), faceFrame: -1, handFrame: -1, rings: [], tips: [],
    x: z(), y: z(), vx: z(), vy: z(), r: z(), rt: z(), age: z(), life: z().fill(1), kind: z(), tile: z(), seed: z(),
    pop: z(), angle: z(), popping: new Array(MAX).fill(false), on: new Array(MAX).fill(false),
    data: new Float32Array(24 * 32 * 4), dialogs: [], popup_at: 3.0,
  };

  // ---------- reading MediaPipe (positions in pixels, y up) ----------
  const readFaces = () => {
    // everybody with a face: { face, seen, and how the blowing goes }. A hand often hides the face, so the last one is kept a moment
    if (pg.tracker.frame !== S.faceFrame) {
      S.faceFrame = pg.tracker.frame;
      for (const q of S.people.values()) q.here = false;
      for (const f of pg.tracker.faces) {
        const p = i => [f.landmarks[i].x * W, H - f.landmarks[i].y * H];
        const score = Math.max(f.shapes.mouthPucker || 0, f.shapes.mouthFunnel || 0);
        const a = p(13), b = p(14);
        let q = S.people.get(f.id);
        if (!q) S.people.set(f.id, q = { blowing: false, emit: 0, blow_t: -10, active: false, ring: null });
        q.here = true;
        q.face = { mouth: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], height: dist(p(10), p(152)), pucker: score };
      }
    }
    for (const [id, q] of S.people) {
      if (q.here) q.seen = S.time;
      else if (S.time - q.seen >= FACE_KEEP) q.face = null;
      if (S.time - q.seen > 1) S.people.delete(id);
    }
    return [...S.people.values()].sort((a, b) => (a.last || 0) - (b.last || 0));   // whose last bubble is oldest blows first, so nobody is left without
  };
  const readRings = () => {
    if (pg.tracker.frame === S.handFrame) return S.rings;
    S.handFrame = pg.tracker.frame;
    const out = [], tips = [];
    for (const h of pg.tracker.hands) {
      const lm = h.landmarks;
      if (lm.length < 21) continue;
      const p = lm.map(q => [q.x * W, H - q.y * H]);
      const palm = Math.max(dist(p[0], p[9]), 1);
      const gap = dist(p[4], p[8]);
      if (gap >= RING * palm) tips.push([p[8], palm], [p[7], palm], [p[12], palm]);
      else {
        const ring = [p[3], p[4], p[6], p[7], p[8]];
        const c = [ring.reduce((s, q) => s + q[0], 0) / 5, ring.reduce((s, q) => s + q[1], 0) / 5];
        out.push([c, Math.max(ring.reduce((s, q) => s + dist(q, c), 0) / 5, 8)]);
      }
    }
    S.rings = out;
    S.tips = tips;
    return out;
  };

  // ---------- the bubbles ----------
  const newBubble = (k, [c, rad, mouth, fh]) => {
    const away = [c[0] - mouth[0], c[1] - mouth[1]];
    const n = Math.hypot(...away);
    const d = n > 0.05 * fh ? [away[0] / n, away[1] / n] : [0, 1];
    const a = Math.atan2(d[1], d[0]) + rand(-1.2, 1.2);              // a wide fan, so they spread over the screen
    const speed = rand(110, 360) * Math.min(1.5, Math.max(0.6, fh / 400));
    S.x[k] = c[0] + rand(-0.3, 0.3) * rad;
    S.y[k] = c[1] + rand(-0.3, 0.3) * rad;
    S.vx[k] = Math.cos(a) * speed; S.vy[k] = Math.sin(a) * speed;
    const base = Math.max(rad, 0.18 * fh, 30);                      // far from the camera the ring is tiny: not the bubbles
    S.r[k] = base * 0.3;
    S.rt[k] = base * (SIZE[0] + (SIZE[1] - SIZE[0]) * Math.random() ** 1.6);
    S.age[k] = 0; S.life[k] = rand(...LIFE); S.pop[k] = 0;
    S.popping[k] = false;
    const u = Math.random();
    S.kind[k] = u < KINDS[0] ? 0 : (u < KINDS[0] + KINDS[1] ? 1 : 2);
    S.tile[k] = Math.floor(Math.random() * TILES);
    S.seed[k] = Math.random();
    S.on[k] = true;
    heard.play('blow', S.rt[k], S.x[k] / W * 2 - 1);
  };
  const blow = (dt, q, rings, people) => {
    const { face } = q;
    if (face) {
      q.blowing = face.pucker > (q.blowing ? BLOW[1] : BLOW[0]);
      const far = (rg, f) => dist(rg[0], f.mouth) / f.height;         // a ring belongs to the nearest mouth
      const near = rings.filter(rg => far(rg, face) < NEAR && !people.some(o => o !== q && o.face && far(rg, o.face) < far(rg, face)));
      if (near.length) {
        near.sort((a, b) => dist(a[0], face.mouth) - dist(b[0], face.mouth));
        q.ring = [near[0][0], near[0][1], face.mouth, face.height];
      }
      if (q.blowing && near.length) q.blow_t = S.time;
    }
    const active = S.time - q.blow_t < GRACE && q.ring !== null;
    if (active && !q.active) q.emit += randint(...BURST);
    if (active) q.emit += dt * RATE; else q.emit = Math.min(q.emit, 1);
    q.active = active;
    let budget = Math.max(1, Math.floor(dt * 40));                  // a bunch comes out over a fraction of a second
    while (q.emit >= 1 && budget > 0) {
      const free = S.on.indexOf(false);
      if (free < 0) { q.emit = 0; break; }
      q.emit -= 1;
      budget -= 1;
      q.last = S.time;
      newBubble(free, q.ring);
    }
  };
  const move = dt => {
    if (!S.on.some(Boolean)) return;
    const drag = Math.exp(-0.35 * dt), t = S.time;
    for (let k = 0; k < MAX; k++) {
      S.age[k] += dt;
      S.r[k] += (S.rt[k] - S.r[k]) * Math.min(1, dt * 6);           // still filling with air just after leaving the ring
      const sd = S.seed[k] * 40;
      S.vx[k] = S.vx[k] * drag + Math.sin(t * 0.4 + sd) * 30 * dt;    // a slow breeze
      S.vy[k] = S.vy[k] * drag + (Math.cos(t * 0.3 + sd * 1.3) * 20 + 8) * dt;
      S.x[k] += S.vx[k] * dt;
      S.y[k] += S.vy[k] * dt;
      const r = S.r[k];
      const lx = 8 + r, hx = W - 8 - r, ly = 34 + r, hy = H - 62 - r;   // inside the window frame
      if (S.x[k] < lx) S.vx[k] = Math.abs(S.vx[k]) * 0.8; else if (S.x[k] > hx) S.vx[k] = -Math.abs(S.vx[k]) * 0.8;
      if (S.y[k] < ly) S.vy[k] = Math.abs(S.vy[k]) * 0.8; else if (S.y[k] > hy) S.vy[k] = -Math.abs(S.vy[k]) * 0.8;
      S.x[k] = Math.min(Math.max(S.x[k], Math.min(lx, W / 2)), Math.max(hx, W / 2));
      S.y[k] = Math.min(Math.max(S.y[k], Math.min(ly, H / 2)), Math.max(hy, H / 2));
    }
    // a fingertip in a bubble bursts it where it touched; a bubble whose time is up bursts at a random point
    for (const [tip, palm] of S.tips) {
      for (let k = 0; k < MAX; k++) {
        if (S.on[k] && !S.popping[k] && S.age[k] > POKE[0] && Math.hypot(S.x[k] - tip[0], S.y[k] - tip[1]) < S.r[k] + POKE[1] * palm) {
          S.popping[k] = true;
          S.angle[k] = Math.atan2(tip[1] - S.y[k], tip[0] - S.x[k]);
          heard.play('pop', S.r[k], S.x[k] / W * 2 - 1);
        }
      }
    }
    for (let k = 0; k < MAX; k++) {
      if (S.on[k] && !S.popping[k] && S.age[k] > S.life[k]) {
        S.angle[k] = rand(-Math.PI, Math.PI);
        S.popping[k] = true;
        heard.play('pop', S.r[k], S.x[k] / W * 2 - 1, 0.6);         // one that bursts by itself is softer than one you poke
      }
      if (S.popping[k]) { S.vx[k] = 0; S.vy[k] = 0; }
      if (S.popping[k] && S.on[k]) S.pop[k] += dt / POP;
      if (S.pop[k] >= 1) S.on[k] = false;
    }
  };

  // ---------- the brick game (board[row][col], row 0 at the top) ----------
  const emptyRow = () => new Array(10).fill(0);
  const cells = (piece, rot, x, y) => {
    const n = piece === 0 ? 4 : 3;
    return PIECES[piece].map(([cx, cy]) => {
      for (let i = 0; i < rot; i++) [cx, cy] = [n - 1 - cy, cx];
      return [x + cx, y + cy];
    });
  };
  const fits = (board, cs) => cs.every(([cx, cy]) => cx >= 0 && cx < 10 && cy < 20 && (cy < 0 || board[cy][cx] === 0));
  const spawn = () => {
    // a new brick, and where it will go: the spot that keeps the stack low and flat with the fewest holes
    const piece = Math.floor(Math.random() * 7);
    let best = null;
    for (let rot = 0; rot < 4; rot++) {
      for (let x = -2; x < 10; x++) {
        let y = -2;
        if (!fits(S.board, cells(piece, rot, x, y))) continue;
        while (fits(S.board, cells(piece, rot, x, y + 1))) y++;
        let b = S.board.map(r => r.slice());
        let over = false;
        for (const [cx, cy] of cells(piece, rot, x, y)) { if (cy < 0) { over = true; break; } b[cy][cx] = 1; }
        if (over) continue;
        const full = b.filter(r => r.reduce((s, v) => s + v, 0) === 10).length;
        b = b.filter(r => r.reduce((s, v) => s + v, 0) < 10);
        while (b.length < 20) b.unshift(emptyRow());
        const tops = [];
        for (let c = 0; c < 10; c++) { const r = b.findIndex(row => row[c] > 0); tops.push(r < 0 ? 0 : 20 - r); }
        let holes = 0;
        for (let c = 0; c < 10; c++) for (let r = 0; r < 20; r++) if (b[r][c] === 0 && r > 20 - tops[c]) holes++;
        let bump = 0;
        for (let c = 0; c < 9; c++) bump += Math.abs(tops[c] - tops[c + 1]);
        const score = -0.51 * tops.reduce((s, v) => s + v, 0) + 0.76 * full - 0.36 * holes - 0.18 * bump;
        if (!best || score > best[0]) best = [score, rot, x];
      }
    }
    if (!best) { S.board = Array.from({ length: 20 }, emptyRow); best = [0, 0, 3]; }   // the stack reached the top: a new game
    S.piece = piece;
    S.goal = [best[1], best[2]];
    S.pos = [0, 3, -2];
  };
  S.board = Array.from({ length: 20 }, emptyRow);
  S.brick_t = 0;
  S.flash = [];
  S.flash_n = 0;
  spawn();
  const brick = dt => {
    S.brick_t += dt;
    while (S.brick_t >= BRICK) {
      S.brick_t -= BRICK;
      if (S.flash.length) {                                          // full rows blink, then go
        S.flash_n -= 1;
        if (S.flash_n <= 0) {
          const keep = S.board.filter((_, r) => !S.flash.includes(r));
          while (keep.length < 20) keep.unshift(emptyRow());
          S.board = keep;
          S.flash = [];
        }
        continue;
      }
      let [rot, x, y] = S.pos;
      const [gRot, gX] = S.goal;
      if (rot !== gRot && fits(S.board, cells(S.piece, gRot, x, y))) S.pos[0] = rot = gRot;
      else if (x !== gX && fits(S.board, cells(S.piece, rot, x + (gX > x ? 1 : -1), y))) S.pos[1] = x = x + (gX > x ? 1 : -1);
      if (fits(S.board, cells(S.piece, rot, x, y + 1))) S.pos[2] = y + 1;
      else {
        for (const [cx, cy] of cells(S.piece, rot, x, y)) if (cy >= 0) S.board[cy][cx] = 1;
        S.flash = [];
        for (let r = 0; r < 20; r++) if (S.board[r].reduce((s, v) => s + v, 0) === 10) S.flash.push(r);
        S.flash_n = 4;
        spawn();
      }
    }
  };

  const popups = faces => {
    // now and then old Windows dialogs pop up, never over a face, each gone after a few seconds
    S.dialogs = S.dialogs.filter(g => g.until > S.time);
    if (S.time < S.popup_at || S.dialogs.length) return;
    S.popup_at = S.time + rand(...POPUP[0]);
    const kind = Math.random() < 0.7 ? 0 : 1;
    const n = kind === 0 ? randint(1, POPUP[2]) : 1;
    const [w, h] = DIALOGS[kind];
    let x, top, ok = false;
    for (let i = 0; i < 20; i++) {
      x = rand(20, W - 20 - w - 16 * (n - 1));
      top = rand(100 + h, H - 70);
      ok = faces.every(face => {
        const fx = face.mouth[0], fy = face.mouth[1] + 0.25 * face.height, r = 0.75 * face.height;
        return x + w + 16 * n < fx - r || x > fx + r || top < fy - r - 20 || top - h - 16 * n > fy + r;
      });
      if (ok) break;
    }
    if (!ok && faces.length > 1) return;                             // no room between several faces: next time
    if (!ok) x = faces[0].mouth[0] > W / 2 ? 20 : W - 20 - w - 16 * (n - 1);   // your face fills the picture: the other side
    for (let k = 0; k < n; k++) {
      S.dialogs.push({ kind, x: x + 16 * k, top: top - 16 * k, start: S.time + 0.3 * k, until: S.time + 0.3 * k + rand(...POPUP[1]) });
    }
  };

  const write = () => {
    // row 0 x, y, radius, on; row 1 kind, picture, seed, age; row 2 pop, time (first column), burst angle;
    // rows 3 to 22: the brick game, top row first (1 a brick, 2 the falling brick, 3 a full row blinking); row 23 dialogs
    const d = S.data;
    d.fill(0);
    const put = (row, col, a, b, c, e) => { const i = (row * 32 + col) * 4; d[i] = a; d[i + 1] = b; d[i + 2] = c; d[i + 3] = e; };
    for (let k = 0; k < MAX; k++) {
      put(0, k, S.x[k], S.y[k], S.r[k], S.on[k] ? 1 : 0);
      put(1, k, S.kind[k], S.tile[k], S.seed[k], S.age[k]);
      put(2, k, S.pop[k], 0, S.angle[k], 0);
    }
    d[(2 * 32) * 4 + 1] = S.time;
    S.dialogs.slice(0, 4).forEach((g, k) => put(23, k, g.x, g.top, g.kind, S.time >= g.start ? 1 : 0));
    const g = S.board.map(r => r.slice());
    for (const [cx, cy] of cells(S.piece, ...S.pos)) if (cy >= 0 && cy < 20 && cx >= 0 && cx < 10) g[cy][cx] = 2;
    for (const r of S.flash) g[r] = new Array(10).fill(S.flash_n % 2 ? 3 : 1);
    for (let r = 0; r < 20; r++) for (let c = 0; c < 10; c++) d[((3 + r) * 32 + c) * 4] = g[r][c];
  };

  return (now, dt) => {
    dt = Math.min(1 / 20, Math.max(1 / 240, dt));
    S.time += dt;
    const people = readFaces();
    const rings = readRings();
    for (const q of people) blow(dt, q, rings, people);
    move(dt);
    brick(dt);
    popups(people.map(q => q.face).filter(Boolean));
    write();
    upload(tex.data, S.data);
    if (pg.tracker.ready) upload(tex.cam, pg.tracker.mirror);
    pass(sh.compose, rt, [tex.cam, tex.data, tex.atlas], {
      uLook: [LOOK.grade, LOOK.aqua, LOOK.picture, LOOK.shine], uFish: [LOOK.fish, LOOK.fish_size, LOOK.fish_speed, 0] });
    pass(sh.ui, null, [rt, tex.ui, tex.data], { uError: U.error, uMenu: U.menu });
  };
});
