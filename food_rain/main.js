// Food Rain. Food falls from the sky. Move your head and open your mouth under it: what falls into your mouth is eaten and gives points,
// and the food goes to its place on the shelf. The red mushroom takes points away: keep your mouth shut. Up to three people fill one
// shelf together. Places and sizes are in pixels from the middle of the picture, y up.
import { Page } from '../lib/page.js';
import { topShader, matShader, pass, draw, begin, end, mesh, rectangle, texture, upload, imageTexture, target, camera, loadMesh, loadJSON, shuffle } from '../lib/gl.js';
import { FOOD_VERTEX, FOOD_PIXEL, DIGIT_VERTEX, DIGIT_PIXEL, COMPOSE } from './shaders.js';
import { Eating, FILES } from './sounds.js';

const W = 1280, H = 720;
const LOOK = [0.80, 0.38, 0.34, 0];       // light everywhere, light from above, how strong the plain shapes on the shelf are
const EDGE = 3;                           // the white edge of a food, like a sticker
const OPEN = [0.018, 0.010];              // gap between the lips against the height of the face: more than the first is open, less than the second is closed
const EVERY = [1.0, 1.7];                 // seconds from one food to the next ...
const MORE = 0.45;                        // ... and so much faster for everybody else who plays too
const SPEED = [145, 215];                 // how fast they fall, pixels a second
const SIZE = 0.47;                        // a food is this much of the height of your face ...
const SIZES = [92, 190];                  // ... but never smaller or larger than this
const REACH = [0.44, 0.35];               // how near the middle of a food must come to the mouth: part of the food's size + part of the mouth's width
const EAT = 0.34;                         // seconds to disappear in the mouth
const POINTS = 100;
const LOSE = 100;                         // what a red mushroom takes
const BAD = 5;                            // so many red mushrooms for every 22 good foods
const AWAY = 10;                          // nobody there for so many seconds: the score starts again
const KEEP = 0.4;                         // seconds the last face still counts after MediaPipe loses it
const COPIES = 10;                        // so many of one food at the same time
const ROW = [-313, 56, 42];               // the places on the shelf (shop.webp): height, from one to the next, size of a food
const INNER_LIPS = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
const MOUTHS = 3;                         // people at once
const SIGNS = 96, WIDE = 0.34;            // numbers on the screen, and from one sign to the next, in heights

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const smooth = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const nearest = (list, far) => list.reduce((best, q) => (!best || far(q) < far(best) ? q : best), null);
const quat = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; };
const times = ([x1, y1, z1, w1], [x2, y2, z2, w2]) => [w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2, w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2];

const page = new Page({
  title: 'Food Rain',
  about: 'Food falls from the sky. Catch it with your mouth, and everything you eat lights up on the shelf.',
  how: [
    'Move under the food as it falls and open your mouth a little. Parted lips are enough.',
    'Everything you eat gives you 100 points.', 'The red mushroom takes 100 points away, so keep your mouth closed when it comes near.',
    'Press 1 to start again.', 'Turn your sound on for this one.',
  ],
  track: { hands: false, face: true },
  credits: 'Food, all of it CC0: "Tiny Treats: Baked Goods" by Isa Lousberg (https://opengameart.org/content/tiny-treats-baked-goods-set), "Food Kit" by Kenney (https://kenney.nl/assets/food-kit), '
    + '"Dango" (https://poly.pizza/m/c4iK3MOB3A), "Chukaman Steamer" (https://poly.pizza/m/40XM5hLr4Y), "Gyoza" (https://poly.pizza/m/vzyXB3ztpQ), "Ramen" (https://poly.pizza/m/DTOzkHhvDK) and "Udon" (https://poly.pizza/m/8eOp8bismL) by Quaternius, the last four in lighter colours, '
    + 'and "Mushroom" by hat_my_guy (https://poly.pizza/m/ApDabEFWcs), in a brighter red and with a shorter stem. '
    + 'Sound of the lips: "Single Water Bubbles" by Kinoton (https://freesound.org/s/395556/), CC0.',
});

page.run(async pg => {
  const gl = pg.gl;
  const [INFO, shape, color, shop, digits] = await Promise.all([loadJSON('foods.json'), loadMesh('foods.pak'), imageTexture(gl, 'foods.webp', { filter: 'mipmap' }), imageTexture(gl, 'shop.webp'),
    imageTexture(gl, 'digits.webp', { filter: 'mipmap' }), ...FILES.map(([name, file]) => pg.sound.load(name, file))]);
  const KINDS = INFO.length, GOOD = INFO.map((_, k) => k).filter(k => !INFO[k].bad), POISON = INFO.map((_, k) => k).filter(k => INFO[k].bad);
  const sh = { food: matShader(gl, FOOD_VERTEX, FOOD_PIXEL), digit: matShader(gl, DIGIT_VERTEX, DIGIT_PIXEL), compose: topShader(gl, COMPOSE) };
  const foods = mesh(gl, shape), square = rectangle(gl);
  const data = (w, h) => ({ tex: texture(gl, { w, h, format: 'rgba32f', filter: 'nearest' }), a: new Float32Array(w * h * 4), w });
  const put = (d, x, y, ...v) => d.a.set(v, (y * d.w + x) * 4);
  const D = { food: data(KINDS * 2, COPIES), lips: data(20, MOUTHS), digit: data(SIGNS, 2) };
  const cam = texture(gl, { w: W, h: H });
  const view = target(gl, W, H, { depth: true, msaa: 4 }), numbers = target(gl, W, H, { msaa: 4 });
  const eye = camera({ t: [0, 0, 5000], ortho: H, near: 1, far: 10000 });
  const heard = new Eating(pg.sound);

  const S = { foods: [], row: [], pops: [], people: new Map(), who: [], frame: -1, seen: 0, time: 0, next: 0.6, bag: [], lane: 0, score: 0, shown: 0, bump: 0 };
  const again = () => {
    Object.assign(S, { foods: [], pops: [], row: INFO.map(() => ({ count: 0, lit: 0, bump: 0 })), score: 0, shown: 0, bump: 0, bag: [] });
    for (const f of S.people.values()) f.streak = 0;
  };
  again();
  pg.onKey = key => { if (key === '1') again(); };

  // the food's best side toward you (foods.json), then turned around its own axis, tipped and leaned
  const pose = (kind, turn = 0, tip = 0, lean = 0) => times(quat(0, 0, 1, lean), times(quat(1, 0, 0, INFO[kind].tip * Math.PI / 180 + tip), quat(0, 1, 0, INFO[kind].turn * Math.PI / 180 + turn)));
  const place = kind => [(GOOD.indexOf(kind) - (GOOD.length - 1) / 2) * ROW[1], ROW[0]];

  // ---------- reading MediaPipe ----------
  const faces = () => {
    // everybody with a face: where the mouth is, how open, and how many were eaten in a row
    if (pg.tracker.frame !== S.frame) {
      S.frame = pg.tracker.frame;
      for (const { id, landmarks: lm } of pg.tracker.faces) {
        const p = i => [(lm[i].x - 0.5) * W, (0.5 - lm[i].y) * H], a = p(13), b = p(14);
        let f = S.people.get(id);
        if (!f) S.people.set(id, f = { open: false, streak: 0, ate: -99 });
        Object.assign(f, { seen: S.time, lips: INNER_LIPS.map(p), tall: Math.max(40, dist(p(10), p(152))), wide: dist(p(78), p(308)), gap: dist(a, b), mouth: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] });
        f.open = f.gap / f.tall > OPEN[f.open ? 1 : 0];
      }
    }
    for (const [id, f] of S.people) if (S.time - f.seen > 3) S.people.delete(id);
    S.who = [...S.people.values()].filter(f => S.time - f.seen <= KEEP).slice(0, MOUTHS);
    if (S.who.length) S.seen = S.time;
    return S.who;
  };

  // ---------- the game ----------
  const drop = who => {
    if (!S.bag.length) {                                               // every food once, in a new order each time
      S.bag = [...GOOD];
      for (let i = 0; i < BAD; i++) S.bag.push(...POISON);
      shuffle(S.bag);
    }
    const kind = S.bag.pop();
    let x = rand(-0.40, 0.40) * W;
    while (Math.abs(x - S.lane) < 0.16 * W) x = rand(-0.40, 0.40) * W;   // not where the last one fell
    S.lane = x;
    const tall = who.length ? who.reduce((s, f) => s + f.tall, 0) / who.length : 270, size = clamp(SIZE * tall, ...SIZES);
    S.foods.push({ kind, x, y: H / 2 + size * 0.6, v: rand(...SPEED), size, turn: rand(-0.5, 0.5), spin: (Math.random() < 0.5 ? -1 : 1) * rand(0.5, 1.5), sway: rand(0, 6.28), lean: rand(-0.35, 0.35), state: 'fall', t: 0 });
  };
  const beside = (face, side) => clamp(face.mouth[0] + side * (0.5 * face.tall + 120), 150 - W / 2, W / 2 - 150);
  const eaten = (f, x, y) => {
    const { face } = f, now = S.time, bad = INFO[f.kind].bad;
    const side = S.who.length > 1 ? 0 : x < 0.18 * W ? 1 : -1;          // the points come up beside the face, where there is room; with several people over the head
    face.streak = now - face.ate < 4 ? face.streak + 1 : 0;
    face.ate = now;
    S.bump = 1;
    if (bad) { face.streak = 0; S.score = Math.max(0, S.score - LOSE); } else S.score += POINTS;
    S.pops.push({ face, x: beside(face, side), y: side ? y + 0.1 * face.tall : Math.min(y + 0.85 * face.tall, 170), t: 0, n: bad ? -LOSE : POINTS, side });
    heard.play('pop', x / (W / 2));
    heard.play(bad ? 'oops' : 'prize', x / (W / 2), face.streak);
    Object.assign(f, { state: bad ? 'gone' : 'fly', t: 0, start: [x, y, f.size] });
  };
  const step = dt => {
    S.time += dt;
    const now = S.time, who = faces();
    if (now - S.seen > AWAY && S.score > 0) again();
    S.next -= dt * (1 + MORE * Math.max(0, who.length - 1));
    if (S.next <= 0) { drop(who); S.next = rand(...EVERY); }
    for (const f of S.foods) {
      f.t += dt;
      f.turn += f.spin * dt;
      if (f.state === 'fall') {
        f.y -= f.v * dt;
        const far = q => dist([f.x, f.y], q.mouth) - REACH[1] * q.wide;
        const face = nearest(who.filter(q => q.open && far(q) < REACH[0] * f.size), far);
        if (face) Object.assign(f, { state: 'eat', t: 0, face, start: [f.x, f.y, f.size] });
        else if (f.y < -H / 2 - f.size) f.state = 'gone';
      } else if (f.state === 'eat') {
        const { face } = f, k = f.t / EAT, [x, y, size] = f.start;      // the mouth moves on: stay with it
        const wide = Math.min(1, face.gap / (0.5 * face.wide));         // lips only just apart: the food gets smaller before it slips in
        const go = smooth(0, 0.6, k), mouth = Math.max(face.wide * (0.3 + 0.7 * wide), 1.3 * face.gap);
        f.x = x + (face.mouth[0] - x) * go;
        f.y = y + (face.mouth[1] - y) * go;
        f.size = size + (1.15 * mouth - size) * smooth(0, 0.65, k) - 0.75 * mouth * smooth(0.6, 1, k);
        f.in = k > 0.75 - 0.25 * wide;                                  // from here on it is behind the lips
        if (k >= 1) eaten(f, ...face.mouth);
      } else if (f.state === 'fly') {
        const k = Math.min(1, f.t / 0.75), [x, y] = f.start, [tx, ty] = place(f.kind), go = k * k * (3 - 2 * k);
        f.x = x + (tx - x) * go;
        f.y = y + (ty - y) * go + 130 * Math.sin(Math.PI * k) * (1 - k);
        f.size = ROW[2] * (0.5 + 1.1 * Math.sin(Math.PI * Math.min(1, k * 1.1)) ** 2 + 0.5 * go);
        if (k >= 1) { const r = S.row[f.kind]; r.count++; r.bump = 1; f.state = 'gone'; }
      }
    }
    S.foods = S.foods.filter(f => f.state !== 'gone');
    for (const r of S.row) {
      r.lit += ((r.count > 0 ? 1 : 0) - r.lit) * Math.min(1, dt * 9);
      r.bump = Math.max(0, r.bump - dt * 2.6);
    }
    for (const p of S.pops) {
      p.t += dt;                                                        // the points stay beside the face while it moves on
      if (who.includes(p.face)) p.x += (beside(p.face, p.side) - p.x) * Math.min(1, dt * 14);
    }
    S.pops = S.pops.filter(p => p.t < 1.1);
    S.shown += (S.score - S.shown) * Math.min(1, dt * 12);
    if (Math.abs(S.score - S.shown) < 1) S.shown = S.score;
    S.bump = Math.max(0, S.bump - dt * 3);
  };

  // ---------- what the shaders read ----------
  const write = () => {
    // foods across, two pixels each (x, y, size, how: 0 not there, 1 falling, 2 behind the lips of the first mouth, 2.1 of the second ...,
    // 3 to 4 on the shelf: not eaten yet .. eaten, 5 on its way to the shelf; then how it is turned); up: the copies of it, the first one is the one on the shelf
    const t = S.time, used = new Array(KINDS).fill(1), mouths = [];
    let copies = 1;
    D.food.a.fill(0);
    for (const k of GOOD) {
      const r = S.row[k], [x, y] = place(k), b = r.bump;
      put(D.food, 2 * k, 0, x, y + 16 * Math.sin(Math.PI * b) * b, ROW[2] * (1 + 0.35 * b * b), 3 + r.lit);
      put(D.food, 2 * k + 1, 0, ...pose(k, 0.35 * Math.sin(t * 1.1 + k) + 6.283 * b * b));
    }
    for (const f of S.foods) {
      const k = f.kind, i = used[k];
      if (i >= COPIES) continue;
      let how = f.state === 'fly' ? 5 : 1;
      if (f.state === 'eat' && f.in) {
        if (!mouths.includes(f.face)) mouths.push(f.face);
        how = 2 + 0.1 * Math.min(MOUTHS - 1, mouths.indexOf(f.face));
      }
      used[k]++;
      copies = Math.max(copies, i + 1);
      put(D.food, 2 * k, i, f.x, f.y, f.size, how);
      put(D.food, 2 * k + 1, i, ...pose(k, f.turn, 0.16 * Math.sin(t * 1.7 + f.sway), f.lean + 0.12 * Math.sin(t * 1.3 + f.sway)));
    }
    mouths.slice(0, MOUTHS).forEach((face, m) => face.lips.forEach(([x, y], i) => put(D.lips, i, m, x + W / 2, y + H / 2, 0, 1)));

    // the numbers, one column each: x, y, height, which sign (0 to 9, 10 is +, 11 is x; 12 more: violet, 22 is a minus; 24 more: white,
    // 34 is a heart); above it how much of it is there
    let n = 0;
    D.digit.a.fill(0);
    const text = (s, x, y, tall, there = 1, side = 0, look = 0) => {
      [...s].forEach((c, i) => {
        if (n >= SIGNS) return;
        put(D.digit, n, 0, x - side * (s.length - 1) * WIDE * tall + i * WIDE * tall, y, tall, c === 'h' ? 34 : (look === 12 ? '0123456789-x' : '0123456789+x').indexOf(c) + look);
        put(D.digit, n++, 1, there, 0, 0, 0);
      });
    };
    text(String(Math.round(S.shown / 10) * 10), 588, 284, 108 * (1 + 0.16 * S.bump ** 2), 1, 1, 24);
    for (const p of S.pops) {
      const good = p.n > 0, grow = 1.25 * smooth(0, 0.12, p.t) - 0.25 * smooth(0.12, 0.22, p.t);
      text(good ? `+${p.n}h` : String(p.n), p.x, p.y + (!p.side ? 50 : good ? 110 : -60) * (1 - Math.exp(-3 * p.t)), (p.side ? 165 : 120) * grow, 1 - smooth(0.75, 1.1, p.t), 0.5, good ? 0 : 12);
    }
    for (const k of GOOD) if (S.row[k].count > 1) { const [x, y] = place(k); text('x' + S.row[k].count, x + 14, y - 16, 44, 1, 0.5); }
    for (const d of Object.values(D)) upload(d.tex, d.a);
    return [copies, n];
  };

  return (now, dt) => {
    step(clamp(dt, 0.001, 0.05));
    const [copies, signs] = write();
    if (pg.tracker.ready) upload(cam, pg.tracker.mirror);
    begin(gl, view);
    draw(sh.food, foods, { cam: eye, instances: copies, uniforms: { sData: D.food.tex, sColor: color, sLips: D.lips.tex, sShop: shop, uLook: LOOK } });
    end(gl, view);
    begin(gl, numbers);
    draw(sh.digit, square, { cam: eye, instances: signs, blend: 'premult', depthTest: false, depthWrite: false, uniforms: { sData: D.digit.tex, sDigits: digits } });
    end(gl, numbers);
    pass(sh.compose, null, [cam, shop, view, numbers], { uEdge: [EDGE, 0, 0, 0] });
  };
});
