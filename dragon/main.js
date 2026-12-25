// The blue dragon (dragon.toe). Open your hand and it appears beside you; make a fist and it goes. Hold one finger up and it breathes
// blue fire that burns the corners of the picture. Draw a flat circle with that finger, as on a window, and it flies once along the
// edge of the picture; draw the circle toward you and away, as if stirring, and it flies once around you, hidden by you when it is
// behind. body.js moves the bones, sounds.js makes the sound, the shaders are the ones of the TouchDesigner version.
// Keys: 1 it appears, 2 fire, 3 along the edge, 4 around you, 0 it goes, 5 all of it in front of you or behind you.
import { Page } from '../lib/page.js';
import { topShader, matShader, pass, draw, mesh, texture, upload, imageTexture, target, begin, end, camera, loadMesh, loadJSON,
  rectangle, makeBlur, clamp, smoothstep as smooth } from '../lib/gl.js';
import { Dragon, SIZE, FLIGHT, HOVER, HOVER_Y } from './body.js';
import { DragonSounds } from './sounds.js';
import * as SH from './shaders.js';

const W = 1280, H = 720;
const CAM = 46.0;             // camera distance from you, in the dragon's units (picture width at distance 1 is 1)
const WIDE = 0.5625;          // picture height / width
const LENS = 0.80;            // how long the camera's lens is, in picture widths: makes distance out of the size of a hand
const HOLD = { open: 0.22, fist: 0.45, one: 0.55 };      // seconds a sign has to stay
const GROW = [1.25, 1.0];     // seconds to appear, to go
const PUFFS = 84, EMBERS = 1400;
const GLOW = { under: 0.55, edge: 0.55, own: 3.4, dragon: 0.85, fire: 0.30, ash: 0.9, corners: 0.5, air: 0.85 };
// the air the ash floats in: slow swirls (how fast, how wide, which way they lie, how they change toward the camera and in time)
const AIR = [[6.0, 42.0, 0.4, 0.03, 0.5, 0.0], [4.5, 26.0, 2.1, -0.05, 0.8, 1.7], [3.0, 15.0, 3.9, 0.07, 1.2, 4.1], [2.0, 9.0, 5.2, 0.10, 1.7, 2.6],
  [1.4, 5.0, 1.3, 0.20, 2.3, 0.9], [1.0, 3.0, 4.4, -0.30, 3.1, 3.3]];
const FLAKES = 0.3;           // this part of the ash is flakes; the rest are fine sparks

// the slow noise the fire, the burnt edge and the ash on it are shaped by: kept small, drawn once to its full size with a smooth filter
const SWIRL = `out vec4 fragColor;
vec4 weight(float t) { vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - t, s = n * n * n; float x = s.x, y = s.y - 4.0 * s.x, z = s.z - 4.0 * s.y + 6.0 * s.x; return vec4(x, y, z, 6.0 - x - y - z) / 6.0; }
void main() {
  vec2 p = vUV.st * 256.0 - 0.5, i = floor(p), f = p - i;
  vec4 a = weight(f.x), b = weight(f.y), c = vec4(0.0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++)
    c += a[x] * b[y] * texelFetch(sTD2DInputs[0], ivec2(clamp(i + vec2(x, y) - 1.0, 0.0, 255.0)), 0);
  fragColor = vec4(c.rgb, 1.0);
}
`;

const page = new Page({
  title: 'Blue dragon',
  about: 'Open your hand and a big blue dragon appears beside you. It flies around you and breathes blue fire that burns the edges of the picture.',
  how: ['Open your hand to call the dragon.', 'Hold one finger up and it breathes fire.',
    'Draw a flat circle with that finger, like on a window, and it flies along the edge of the picture.',
    'Draw the circle toward you and away, like stirring a cup, and it flies around you.',
    'Make a fist and it leaves.', 'You can also use the keys: 1 to call it, 2 for fire, 3 and 4 to fly, 0 to send it away.'],
  track: { hands: true, numHands: 2, handsEvery: 2, person: true },
  credits: 'Dragon: "Black Dragon" by GadgetHamster (Sketchfab), CC BY 4.0, changed: body and head made larger against the wings, skin rounded, about 11,500 scales added, blue light added, new movement. '
    + 'Fire: cut out of the photos "Flaming gas at night 09", "Flaming gas at night 10" and "Flaming as at night 13" by Paul Harrison (Wikimedia Commons), CC BY-SA 4.0, coloured blue; the two cut pictures are under the same licence. '
    + 'Sounds: "Dragon Flap" by VishwaJai and "CC0 Deep Monster Roar" by trazzz123 (OpenGameArt), CC0, reworked. '
    + 'Hand tracking and person outline: MediaPipe by Google, Apache 2.0.',
});

// ---------- random numbers that can start again ----------
let seed = 3;
function rnd() {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const gauss = (m = 0, s = 1) => m + s * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const uni = (a, b) => a + (b - a) * rnd();
const sq = (a, b) => (a - b) ** 2;

page.run(async pg => {
  const { gl, tracker } = pg;
  const get = async url => (await fetch(url)).arrayBuffer();
  const [M, rig, skinFile, swirlFile, color, detail, near, far] = await Promise.all([loadMesh('dragon.bin'), loadJSON('rig.json'), get('skin.bin'), get('swirl.bin'),
    imageTexture(gl, 'dragon_color.jpg', { filter: 'mipmap', wrap: 'repeat' }), imageTexture(gl, 'dragon_detail.jpg', { filter: 'mipmap', wrap: 'repeat' }),
    imageTexture(gl, 'flame_near.jpg'), imageTexture(gl, 'flame_far.jpg'),
    pg.sound.load('flap', 'flap.m4a'), pg.sound.load('roar', 'roar.m4a'), pg.sound.load('fire', 'fire.wav'), pg.sound.load('wind', 'wind.wav')]);

  // which bones every point hangs on: three texels a point (bones, weights, what it is)
  const n = M.P.length / 3, skin = new Float32Array(1200 * 262 * 4);
  const bone = new Uint8Array(skinFile, 0, n * 4), weight = new Uint16Array(skinFile, n * 4, n * 4), what = new Int16Array(skinFile, n * 12, n * 4);
  for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) {
    skin[i * 12 + c] = bone[i * 4 + c];
    skin[i * 12 + 4 + c] = weight[i * 4 + c] / 65535;
    skin[i * 12 + 8 + c] = what[i * 4 + c] / (c ? 30000 : 6000);
  }
  const s16 = new Uint16Array(swirlFile), small = new Float32Array(256 * 256 * 4);
  for (let i = 0; i < 65536; i++) for (let c = 0; c < 3; c++) small[i * 4 + c] = s16[i * 3 + c] / 65535 * 1.1 - 0.1;

  const data = (w, h) => texture(gl, { w, h, format: 'rgba32f', filter: 'nearest', data: new Float32Array(w * h * 4) });
  const tex = {
    skin: texture(gl, { w: 1200, h: 262, format: 'rgba32f', filter: 'nearest', data: skin }),
    bones: data(3, rig.names.length), flame: data(PUFFS, 3), ember: data(EMBERS, 3),
    person: texture(gl, { w: 4, h: 4, format: 'r8', data: new Uint8Array(16) }),
    cam: texture(gl, { w: 2, h: 2, data: new Uint8Array(16) }),
  };
  const sh = {
    dragon: matShader(gl, SH.DRAGON_VERTEX, SH.DRAGON_PIXEL, { colorBuffers: 2 }), ember: matShader(gl, SH.EMBER_VERTEX, SH.EMBER_PIXEL),
    fire: topShader(gl, SH.FIRE), burnt: topShader(gl, SH.BURNT), light: topShader(gl, SH.LIGHT), compose: topShader(gl, SH.COMPOSE),
  };
  const half = { format: 'rgba16f' };
  const rt = {
    swirl: target(gl, 512, 512, { ...half, wrap: 'mirror' }),
    dragon: target(gl, W, H, { depth: true, msaa: 4, buffers: 2 }),
    fire: target(gl, 960, 540, half), embers: target(gl, W, H, { ...half, msaa: 2 }),
    burnt: [target(gl, 640, 360, half), target(gl, 640, 360, half)], light: target(gl, 320, 180, half),
  };
  const glowNear = makeBlur(gl, 320, 180, { preshrink: 0, ...half }), glowWide = makeBlur(gl, 320, 180, { preshrink: 1, ...half });
  pass(topShader(gl, SWIRL), rt.swirl, [texture(gl, { w: 256, h: 256, format: 'rgba32f', filter: 'nearest', data: small })]);
  const model = mesh(gl, M), square = rectangle(gl);
  const view = camera({ t: [0, 0, CAM], fov: 2 * Math.atan(0.5 * WIDE) * 180 / Math.PI, near: 0.5, far: 200 });
  const air = new DragonSounds(pg.sound);

  const d = new Dragon(rig);
  d.fold.x = 1;
  const S = { d, time: 0, seen: -1, hands: [], here: false, grow: 0, front: false, since: { open: 0, fist: 0, one: 0 }, trail: [], still: 0, used: false,
    next: null, flame: [], owe: 0, owe2: 0, free: [0.4, 0.4], hang: 1, emberLive: false, burning: 0, head: 0.62, x: 0, plane: 0, away: 0,
    mask: null, met: false, clean: true, count: { appear: 0, go: 0, fire: 0, edge: 0, around: 0 } };
  const E = { p: new Float64Array(EMBERS * 3), v: new Float64Array(EMBERS * 3), age: new Float64Array(EMBERS).fill(1), life: new Float64Array(EMBERS).fill(1),
    seed: new Float64Array(EMBERS), glow: new Float64Array(EMBERS).fill(1), size: new Float64Array(EMBERS).fill(1), next: 0 };
  const flameData = new Float32Array(PUFFS * 12), emberData = new Float32Array(EMBERS * 12);
  pg.state = S;

  // ---------- you, found in the picture ----------
  function findYou() {
    const m = tracker.personMask;
    if (!m || m === S.shown) return;
    S.shown = m;
    const { w, h } = m;
    if (!S.mask || S.mask.w !== w || S.mask.h !== h) {
      S.mask = { w, h, was: Float32Array.from(m.data), out: new Uint8Array(w * h) };
      tex.person = texture(gl, { w, h, format: 'r8', data: S.mask.out });
    }
    const { was, out } = S.mask;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, v = m.data[i], k = Math.min(1, 0.45 + 2 * Math.abs(v - was[i]));                  // the edge does not tremble, but it follows you at once
      was[i] += (v - was[i]) * k;
      out[(h - 1 - y) * w + x] = was[i] * 255;
    }
    upload(tex.person, out);
    const sw = Math.ceil(w / 8), shh = Math.ceil(h / 8), s = (x, y) => out[y * 8 * w + x * 8] > 127;       // y goes up from the bottom
    let count = 0, sum = 0, cols = 0;
    for (let x = 0; x < sw; x++) {
      let any = 0;
      for (let y = 0; y < shh; y++) any += s(x, y);
      count += any;
      if (any) { sum += x; cols++; }
    }
    if (count / (sw * shh) <= 0.01) return;
    S.away = 0; S.met = S.here;
    const q = Math.floor(sw / 4);
    let top = 0.5;
    for (let y = shh - 1; y >= 0; y--) {
      let k = 0;
      for (let x = q; x < sw - q; x++) k += s(x, y);
      if (k / (sw - 2 * q) > 0.06) { top = (y + 1) / shh; break; }
    }
    S.head += (top - S.head) * 0.06;
    S.x += ((sum / cols + 0.5) / sw - 0.5 - S.x) * 0.04;
    let left = -1, right = -1;                                   // how much of the picture is free on your left and right, at the height of your head
    const y0 = Math.floor(Math.max(0, top - 0.34) * shh), y1 = Math.max(1, Math.floor(Math.min(1, top + 0.04) * shh));
    for (let x = 0; x < sw; x++) for (let y = y0; y < y1; y++) if (s(x, y)) { if (left < 0) left = x; right = x; break; }
    if (left >= 0) S.free = [S.free[0] + (left / sw - S.free[0]) * 0.1, S.free[1] + (1 - (right + 1) / sw - S.free[1]) * 0.1];
  }

  // ---------- your hands ----------
  function hands() {
    if (tracker.frame === S.seen) return S.hands;
    S.seen = tracker.frame;
    return (S.hands = tracker.hands.filter(q => q.landmarks.length >= 21).map(q => {
      const p = q.landmarks.map(a => [a.x, a.y * WIDE, a.z || 0]);
      const gap = (a, b) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1], p[a][2] - p[b][2]);
      const size = Math.max(gap(0, 9), gap(5, 17) * 1.2, 1e-3), roots = [5, 9, 13, 17];
      const up = roots.map(a => {                                // is the finger straight: from knuckle to tip against its own length
        const length = gap(a + 1, a) + gap(a + 2, a + 1) + gap(a + 3, a + 2);
        return gap(a + 3, a) / Math.max(length, 1e-4) > 0.86 && gap(a + 3, 0) / Math.max(gap(a + 1, 0), 1e-4) > 1.12;
      });
      const down = roots.map(a => gap(a + 3, 0) < 1.12 * gap(a + 1, 0));
      const thumb = gap(4, 5) / size, spread = gap(8, 20) / size;
      let sign = '';
      if (up.every(Boolean) && thumb > 0.42 && spread > 0.62) sign = 'open';
      else if (up[0] && down.slice(1).filter(Boolean).length >= 2 && !up.slice(1).some(Boolean)) sign = 'one';
      else if (down.every(Boolean) && thumb < 0.75) sign = 'fist';
      const real = (gap(0, 5) + gap(0, 9) + gap(0, 13) + gap(0, 17) + gap(5, 17)) / 5;                     // size of the palm in the picture, turned or not
      return { sign, tip: [p[8][0], p[8][1]], size, at: [p[9][0], p[9][1]], deep: (LENS + p[8][2]) / Math.max(real, 1e-3), real };
    }));
  }

  const span = a => Math.max(...a) - Math.min(...a);
  // +1 or -1 if these points go once around the middle on something like a circle or an ellipse, else 0
  function around(x, y) {
    const a = span(x) / 2, b = span(y) / 2;
    if (Math.min(a, b) < 1e-3) return 0;
    const r = x.map((v, i) => Math.hypot(v / a, y[i] / b)), mean = r.reduce((s, v) => s + v, 0) / r.length;
    const dev = Math.sqrt(r.reduce((s, v) => s + sq(v, mean), 0) / r.length);
    if (Math.min(...r) < 0.35 || dev > 0.30 * mean) return 0;
    let turn = 0;
    for (let i = 1; i < x.length; i++) {
      let s = Math.atan2(y[i] / b, x[i] / a) - Math.atan2(y[i - 1] / b, x[i - 1] / a);
      s -= 2 * Math.PI * Math.round(s / (2 * Math.PI));
      if (Math.abs(s) > 1.9) return 0;
      turn += s;
    }
    return Math.abs(turn) < 305 * Math.PI / 180 ? 0 : Math.sign(turn);
  }
  // Did the finger just go once around? Gives [+1 or -1, flat or not], or null. The points are measured in palms: across, down, and
  // away from the camera (a hand that is nearer looks larger).
  function circle(trail) {
    if (trail.length < 10) return null;
    const palms = trail.map(q => q.real).sort((a, b) => a - b), m = palms.length >> 1, palm = palms.length % 2 ? palms[m] : (palms[m - 1] + palms[m]) / 2;
    const X = trail.map(q => q.tip[0] / palm), Y = trail.map(q => q.tip[1] / palm);
    const soft = a => a.map((_, i) => [0.1, 0.2, 0.4, 0.2, 0.1].reduce((s, k, j) => s + k * a[clamp(i + j - 2, 0, a.length - 1)], 0));      // depth is shaky: smoothed over five looks
    const Z = soft(soft(trail.map(q => q.deep))), last = trail[trail.length - 1].t;
    for (let back = 9; back <= trail.length; back += 2) {
      if (last - trail[trail.length - back].t > 2.7) break;
      const mid = a => { const p = a.slice(-back), c = (Math.max(...p) + Math.min(...p)) / 2; return p.map(v => v - c); };
      const x = mid(X), y = mid(Y), z = mid(Z), w = span(x), h = span(y), dz = span(z), flat = around(x, y), deep = around(x, z);
      if (w > 0.45 && h > 0.42 * w && w > 0.42 * h && flat && dz < 0.75 * Math.max(w, h)) return [flat, true];
      if (w > 0.55 && dz > 0.40 * w && deep && h < 1.1 * w) return [-deep, false];                          // seen from above: away and to the right first is the way of a clock
    }
    return null;
  }

  function signs(dt) {
    const fresh = tracker.frame !== S.seen, list = hands(), seen = new Set(list.map(q => q.sign)), t = S.time;
    for (const k in HOLD) S.since[k] = seen.has(k) ? Math.min(HOLD[k] + 0.2, S.since[k] + dt) : Math.max(0, S.since[k] - dt * 3);
    if (S.since.open > HOLD.open && !S.here && !seen.has('fist')) { S.since.fist = 0; appear(); }           // one sign at a time: an old fist does not send it away again at once
    if (S.since.fist > HOLD.fist && S.here && !seen.has('open') && !seen.has('one')) { S.since.open = 0; go(); }
    const one = list.filter(q => q.sign === 'one'), last = S.trail[S.trail.length - 1];
    if (!one.length) {
      if (last && t - last.t > 0.30) { S.trail = []; S.still = 0; S.used = false; }                         // a short slip of the tracker does not break the circle
      return;
    }
    const gap = q => (last ? Math.hypot(q.tip[0] - last.tip[0], q.tip[1] - last.tip[1]) : 0);
    const h = one.reduce((a, b) => (gap(b) < gap(a) ? b : a));
    if (last && (!fresh || gap(h) < 1e-7)) S.still += dt;
    else {
      S.trail = S.trail.filter(q => t - q.t < 2.8);
      S.trail.push({ t, tip: h.tip, deep: h.deep, real: h.real });
      const recent = S.trail.filter(q => t - q.t < 0.4);
      const moved = Math.max(span(recent.map(q => q.tip[0])), span(recent.map(q => q.tip[1])));
      S.still = moved < 0.12 * h.size + 0.006 ? S.still + dt : 0;
    }
    const round = circle(S.trail);
    if (round) { S.trail = S.trail.slice(-1); S.still = 0; S.used = true; fly(...round); }
    else if (S.still > HOLD.one && !S.used) { S.used = true; fire(h.tip[0] < 0.5 ? 1 : -1); }               // once for each time the finger goes up
  }

  // ---------- what the dragon does ----------
  function appear() {
    if (S.here) return;
    S.here = true; S.met = false; S.away = 0;
    S.count.appear++;
    if (S.grow <= 0) { place(); d.fold.x = 1; }
  }
  // puts the dragon where it hangs, at rest: where you are not (the emptier side, or the side away from your open hand)
  function place() {
    const [left, right] = S.free, hand = S.hands.find(q => q.sign === 'open');
    if (Math.abs(left - right) > 0.05) S.hang = right > left ? 1 : -1;
    else if (hand) S.hang = hand.at[0] < 0.5 ? 1 : -1;
    d.reset(you(), beside());
    air.beats = 0; air.roared = null;
    S.next = null;
  }
  // a key: the picture is cleared (fire, ash, what is burnt, a flight under way) and one scene starts from its beginning
  function again(scene) {
    S.flame = []; S.owe = S.owe2 = S.burning = 0;
    E.age.fill(1e9);
    S.emberLive = false;
    S.clean = true;
    seed = 3;                                                    // the same scene every time
    air.hush();
    S.here = true; S.met = false; S.away = 0;
    place();
    if (!scene) { S.grow = 0; d.fold.x = 1; S.count.appear++; return; }
    S.grow = 1;                                                  // it is there at once
    for (let i = 0; i < 24; i++) d.step(1 / 60);                 // and has hung there a moment: wings, neck and tail have settled
    if (scene === 'fire') fire(1);
    else fly(scene === 'edge' ? -1 : 1, scene === 'edge');
  }
  const you = () => clamp(S.x * 46 / (SIZE * FLIGHT), -1.2, 1.2);
  // where the dragon hangs: its head in the middle of the free part of the picture beside you
  const beside = () => S.hang * (clamp(0.5 - S.free[S.hang > 0 ? 1 : 0] / 2, 0.27, 0.32) * 48.4 / SIZE + 1.07);
  function go() { if (S.here) { S.here = false; S.next = null; S.count.go++; } }
  function fire(side = 1) { if (S.here && d.fire(side)) S.count.fire++; }
  function fly(way = 1, edge = false) {
    if (!S.here) return;
    if (d.fly(way, edge)) S.count[edge ? 'edge' : 'around']++;
    else if (d.mode === 'fire') S.next = [way, edge];            // right after the fire
  }
  pg.onKey = key => {
    if (!pg.running) return;
    if (key === '1') again();
    else if (key === '2') again('fire');
    else if (key === '3') again('edge');
    else if (key === '4') again('around');
    else if (key === '0') go();
    else if (key === '5') S.front = !S.front;
  };

  // ---------- the fire ----------
  // Puffs of burning gas leave the mouth fast, are slowed by the air, swell, rise and cool. Each keeps the direction it left in, so
  // when the head turns the fire bends behind it like water from a hose.
  function burn(dt) {
    const Z = d.world, mouth = d.mouth.map(x => x * Z), drift = d.pos.v.map(x => x * Z), a = d.aim;
    const k = d.flame * smooth(0.5, 1.0, S.grow), l = Math.max(1e-6, Math.hypot(a[0], a[2]));
    const side = [-a[2] / l, 0, a[0] / l], lift = [side[1] * a[2] - side[2] * a[1], side[2] * a[0] - side[0] * a[2], side[0] * a[1] - side[1] * a[0]];
    S.owe += k * 62 * dt;
    while (S.owe >= 1) {
      S.owe -= 1;
      const j0 = gauss(0, 0.065), j1 = gauss(0, 0.065) + 0.03, fast = 60 + gauss(0, 4), u = S.owe / 62;
      const v = a.map((x, i) => (x + side[i] * j0 + lift[i] * j1) * fast + drift[i] * 0.6);
      S.flame.push({ p: mouth.map((x, i) => x + v[i] * u), v, age: u, life: 1.18 + gauss(0, 0.08), seed: rnd(), swirl: [gauss(), gauss(), gauss()] });
    }
    const slow = Math.exp(-0.55 * dt);
    for (const q of S.flame) {
      q.age += dt;
      q.v = [q.v[0] * slow + q.swirl[0] * 6 * dt, q.v[1] * slow + (7 * q.age + q.swirl[1] * 5) * dt, q.v[2] * slow];
      q.p = q.p.map((x, i) => x + q.v[i] * dt);
    }
    S.flame = S.flame.filter(q => q.age < q.life && q.p[2] < CAM - 2.5).slice(-PUFFS);
    flameData.fill(0);
    let m = 0;
    for (const q of [...S.flame].sort((x, y) => y.p[2] - x.p[2])) {
      const x = q.p, g = q.age / q.life, z = CAM - x[2];
      const size = 1.7 + 10.5 * g ** 0.95 + 0.8 * Math.abs(q.swirl[2]) * g;
      const w0 = q.v[0] / z + x[0] * q.v[2] / (z * z), w1 = q.v[1] / z + x[1] * q.v[2] / (z * z);           // how it moves in the picture
      const s = Math.hypot(w0, w1), away = smooth(2.5, 7.0, z);                                            // fades before it would go through the camera
      flameData.set([x[0] / z, x[1] / z, Math.min(size / z, 1.1), smooth(S.plane - 1, S.plane + 1, x[2])], m * 4);
      flameData.set([g, q.seed, 1.12 - 0.42 * g, smooth(0, 0.05, g) * (1 - smooth(0.70, 1, g)) * away], (PUFFS + m) * 4);
      flameData.set([s > 1e-4 ? w0 / s : 1, s > 1e-4 ? w1 / s : 0, Math.min(0.9, s * 0.6) * (1 - 0.6 * g), Math.min(1.6, s)], (2 * PUFFS + m) * 4);
      m++;
    }
    S.burning = m;
    ash(dt, k);
  }

  // Ash in the air. It is born in the burning gas and the same slow swirls of air carry all of it, the way smoke goes. Some of it is
  // flakes of burnt stuff: the glow eats across each one and leaves grey ash, which sinks, swaying. The rest are fine sparks: the heat
  // lifts them and they go out.
  function ash(dt, k) {
    const { p, v } = E, t = S.time, F = S.flame;
    S.owe2 = F.length ? S.owe2 + k * 330 * dt : 0;
    for (; S.owe2 >= 1; S.owe2--) {
      const i = E.next, q = F[Math.floor(rnd() * F.length)], wide = 0.6 + 3.5 * q.age / q.life;               // the gas it comes from has swollen
      E.next = (i + 1) % EMBERS;
      for (let c = 0; c < 3; c++) { p[i * 3 + c] = q.p[c] + gauss() * wide; v[i * 3 + c] = q.v[c] * 0.55 + gauss(0, 2); }
      E.age[i] = 0;
      E.seed[i] = rnd();
      const flake = E.seed[i] < FLAKES;
      E.life[i] = flake ? uni(3, 7) : uni(1, 3.2);
      E.glow[i] = flake ? uni(0.40, 0.80) : 1;                   // the part of its life it glows
      E.size[i] = flake ? uni(0.07, 0.22) * (rnd() < 0.08 ? 1.8 : 1) : uni(0.028, 0.07);
    }
    let live = 0;
    const waves = AIR.map(([fast, wide, lie, deep, change, shift]) => { const q = 2 * Math.PI / wide; return [q * Math.cos(lie), q * Math.sin(lie), fast / q, deep, change * t + shift]; });
    const pull = Math.min(1, 2.2 * dt);
    for (let i = 0; i < EMBERS; i++) {
      const o = i * 4;
      if (E.age[i] >= E.life[i]) { emberData[(EMBERS + i) * 4 + 3] = 0; continue; }
      const s = E.seed[i], flake = s < FLAKES, age = (E.age[i] += dt), lit = E.life[i] * E.glow[i];
      const heat = clamp(1 - age / lit), cold = clamp((age - lit) / Math.max(E.life[i] - lit, 1e-3));
      let x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], ux = 0, uy = 0;
      for (const [kx, ky, amp, deep, at] of waves) {
        const c = amp * Math.cos(kx * x + ky * y + deep * z + at);
        ux += ky * c; uy -= kx * c;
      }
      uy += flake ? 3 * heat - 1.8 * (1 - heat) : 5.5 * heat;    // the heat lifts it; a cold flake sinks
      if (flake) ux += 1.4 * Math.sin(2.1 * t + 40 * s) * (1 - heat);                                       // and sways as it does
      const uz = 2 * Math.sin(0.11 * x + 0.13 * y + 0.5 * t);
      const vx = (v[i * 3] += (ux - v[i * 3]) * pull), vy = (v[i * 3 + 1] += (uy - v[i * 3 + 1]) * pull), vz = (v[i * 3 + 2] += (uz - v[i * 3 + 2]) * pull);      // it has no weight to speak of: the air takes it along
      x = (p[i * 3] += vx * dt); y = (p[i * 3 + 1] += vy * dt); z = (p[i * 3 + 2] += vz * dt);
      let far = CAM - z;
      if (far < 1.5) { E.age[i] = 1e9; far = 1.5; }
      const there = E.age[i] < E.life[i];
      live += there;
      emberData[o] = x; emberData[o + 1] = y; emberData[o + 2] = z;
      emberData[o + 3] = Math.min(E.size[i], (flake ? 0.011 : 0.004) * far);                                // one that comes close to the camera does not fill the picture
      const sx = (vx + x * vz / far) / 300, sy = (vy + y * vz / far) / 300, m = Math.min(1, 0.10 / Math.max(Math.hypot(sx, sy), 1e-6));      // hardly drawn out: it floats, it does not shoot
      const b = (EMBERS + i) * 4;
      emberData[b] = sx * m; emberData[b + 1] = sy * m;
      emberData[b + 2] = heat > 0 ? heat : -cold;
      emberData[b + 3] = there ? clamp(age / 0.25) * (1 - clamp((age / E.life[i] - 0.75) / 0.25)) * clamp((far - 2.5) / 4.5) : 0;
      emberData[(2 * EMBERS + i) * 4] = s;
    }
    S.emberLive = live > 0;
  }

  // draws one layer of the picture; while there is nothing to draw it is emptied once and then left alone
  function layer(t, on, paint) {
    if (!on && t.empty) return;
    begin(gl, t, [0, 0, 0, 0]);
    if (on) paint();
    end(gl, t);
    t.empty = !on;
  }

  // ---------- every frame ----------
  return (now, frameTime) => {
    const dt = clamp(frameTime, 1e-3, 0.05);
    S.time += dt;
    if (tracker.frame !== S.seen) upload(tex.cam, tracker.mirror);
    findYou();
    signs(dt);
    S.away += dt;
    if (S.here && S.met && S.away > 4 && !S.hands.length) go();  // you left
    S.grow = S.here ? Math.min(1, S.grow + dt / GROW[0]) : Math.max(0, S.grow - dt / GROW[1]);
    const g = S.grow, time = S.time % 1000, mask = S.mask ? 1 : 0;
    if (g > 0 || S.flame.length || S.emberLive) {
      d.foldgoal = S.here && g > 0.25 ? 0 : g > 0 && !S.here ? 0.55 : 1;
      HOVER.at[1] += (HOVER_Y + 0.9 * smooth(0.55, 0.85, S.head) - HOVER.at[1]) * Math.min(1, dt * 0.8);     // higher when you are close to the camera, so its face stays free
      d.x0 += (you() - d.x0) * Math.min(1, dt * 0.7);
      d.hx_goal = beside();
      if (S.next && d.mode === 'hover') { fly(...S.next); S.next = null; }
      d.step(dt);
      S.plane = S.front ? -99 : 0;                               // what is farther from the camera than you are is hidden by you
      upload(tex.bones, d.bones());
      burn(dt);
      upload(tex.flame, flameData);
      upload(tex.ember, emberData);
    }
    air.follow(d, g);
    const Z = d.world, flame = Math.min(1, S.flame.length / 24);

    layer(rt.dragon, g > 0.001, () => {
      draw(sh.dragon, model, { cam: view, blend: 'premult', uniforms: { sSkin: tex.skin, sBones: tex.bones, sColor: color, sDetail: detail, sMask: tex.person,
        uRes: [W, H, time, g], uPlane: [S.plane, 1.4, mask, S.plane], uGlow: [GLOW.under, GLOW.edge, d.charge * g, flame],
        uMouth: [d.mouth[0] * Z, d.mouth[1] * Z, d.mouth[2] * Z, GLOW.own] } });
    });
    pass(sh.fire, rt.fire, [tex.flame, tex.person, rt.swirl, near, far], { uCount: [S.burning, time, 0, 0] });
    layer(rt.embers, S.emberLive, () => {
      draw(sh.ember, square, { cam: view, blend: 'premult', depthTest: false, instances: EMBERS, uniforms: { sData: tex.ember, sMask: tex.person, uRes: [W, H, time, mask] } });
    });
    if (S.clean) { S.clean = false; for (const t of rt.burnt) { begin(gl, t, [0, 0, 0, 1]); end(gl, t); } }
    rt.burnt.reverse();                                          // what the fire has burnt adds up from frame to frame
    const [burnt, before] = rt.burnt;
    pass(sh.burnt, burnt, [before, rt.fire, rt.swirl], { uStep: [dt, g > 0.5 ? 0 : 1, 0, 0] });
    pass(sh.light, rt.light, [rt.dragon.extra[0], rt.fire, tex.person, rt.embers, burnt], { uMix: [GLOW.dragon, GLOW.fire, GLOW.ash, GLOW.corners] });
    pass(sh.compose, null, [tex.cam, rt.dragon, rt.fire, glowNear.run(rt.light, 4), glowWide.run(rt.light, 14), tex.person, burnt, rt.swirl, rt.embers],
      { uMix: [g, flame, GLOW.air, mask], uTime: [time, 0, 0, 0] });
  };
});
