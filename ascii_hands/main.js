// ASCII letter cloud. The camera is cut into character cells; every cell carries a dot, a dash or a plus by how the
// picture looks there, and verses scroll slowly through a larger grid on top (the opening of Truyen Kieu, in glyphs.png). Every character is a particle tied to
// its home cell: the index fingertips blow them out of the way, they drift as dust, and a weak spring brings them home.
// Key 1 sends every character straight back home.
import { Page } from '../lib/page.js';
import { topShader, matShader, pass, draw, mesh, texture, upload, imageTexture, target, begin, end, camera, makeBlur } from '../lib/gl.js';
import * as SH from './shaders.js';

const ROWS = 72;                       // character rows (fine cells)
const ASP = 16 / 9;
const COLS = Math.round(ROWS * ASP);   // 128
const LETTER_ROWS = 30;
const LETTER_COLS = Math.floor(COLS / ROWS * LETTER_ROWS / 0.45);
const MAX_JUMP = 0.2;                  // a fingertip jumping further than this starts a new stroke

const GLOW_PIXEL = `// Like a Bloom TOP over the picture: the brightest parts spread a little and are added on top.
uniform vec4 uBloom;   // x threshold, y intensity
out vec4 fragColor;
void main() {
	vec3 c = texture(sTD2DInputs[0], vUV.st).rgb;
	vec3 b = 0.5 * (texture(sTD2DInputs[1], vUV.st).rgb + texture(sTD2DInputs[2], vUV.st).rgb);
	fragColor = vec4(c + max(b - uBloom.x, 0.0) * uBloom.y, 1.0);
}
`;

const page = new Page({
  title: 'ASCII Letter Cloud',
  about: 'Your camera image redrawn in letters, with old verses scrolling through it. Your fingertips brush the letters away like dust, and they drift back into place on their own.',
  how: [
    'Show one or both hands; your index fingertips are the brushes.',
    'Sweep through the picture: the letters scatter and slowly come back.',
    'Press 1 to send every letter back into place at once.',
  ],
  track: { hands: true, numHands: 2, handConf: 0.2 },
  credits: 'Verses: the first 58 lines of Truyện Kiều by Nguyễn Du (public domain), text from Vietnamese Wikisource. Fonts: Courier New Bold and Times New Roman.',
});

page.run(async pg => {
  const gl = pg.gl;
  const sh = {
    cells: topShader(gl, SH.CELLS_PIXEL),
    sim: topShader(gl, SH.SIM_PIXEL),
    cloud: matShader(gl, SH.CLOUD_MAT_VERTEX, SH.CLOUD_MAT_PIXEL),
    compose: topShader(gl, SH.COMPOSE_PIXEL),
    glow: topShader(gl, GLOW_PIXEL),
  };
  const tex = {
    cam: texture(gl, { w: 1280, h: 720, filter: 'mipmap' }),
    atlas: await imageTexture(gl, 'glyphs.png', { filter: 'mipmap', premult: false }),
  };
  const rt = {
    cells: target(gl, COLS, ROWS, { format: 'rgba16f', filter: 'nearest' }),
    sim: [target(gl, COLS, ROWS, { format: 'rgba32f', filter: 'nearest' }), target(gl, COLS, ROWS, { format: 'rgba32f', filter: 'nearest' })],
    cloud: target(gl, 1280, 720),
    compose: target(gl, 1280, 720),
  };
  const blurA = makeBlur(gl, 1280, 720, { preshrink: 1 }), blurB = makeBlur(gl, 1280, 720, { preshrink: 2 });
  const view = camera({ t: [0, 0, 5], ortho: 1, aspect: ASP, near: 0.1, far: 1000 });
  const card = mesh(gl, { P: new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), index: new Uint32Array([0, 1, 2, 0, 2, 3]) });
  const S = { frame: -1, tips: [], prev: [null, null], cur: 0, key: false, fresh: true };

  // index fingertips of up to two hands as stroke segments: where the tip was last frame and where it is now (0..1,
  // y up); big jumps (tracking glitches, a hand coming in) start a new stroke instead of smearing across the picture
  const strokes = () => {
    const tr = pg.tracker;
    if (tr.frame !== S.frame) {
      S.frame = tr.frame;
      S.tips = ((tr.gestureResults || {}).landmarks || []).filter(lm => lm.length > 8).map(lm => [lm[8].x, 1 - lm[8].y]).slice(0, 2);
    }
    const tips = S.tips.slice().sort((a, b) => a[0] - b[0]);
    const out = [];
    for (let k = 0; k < 2; k++) {
      if (k < tips.length) {
        const b = tips[k];
        let a = S.prev[k];
        if (!a || Math.hypot(b[0] - a[0], b[1] - a[1]) > MAX_JUMP) a = b;
        out.push([a[0], a[1], b[0], b[1], 1]);
        S.prev[k] = b;
      } else {
        out.push([0, 0, 0, 0, 0]);
        S.prev[k] = null;
      }
    }
    return out;
  };

  return time => {
    const down = !!pg.keys['1'];
    if ((down && !S.key) || S.fresh) {                   // every character straight back home
      for (const t of rt.sim) { begin(gl, t, [0, 0, 0, 0]); end(gl, t); }
      S.fresh = false;
    }
    S.key = down;
    const [h1, h2] = strokes();
    if (pg.tracker.ready) upload(tex.cam, pg.tracker.mirror);

    pass(sh.cells, rt.cells, [tex.cam], { uCells: [0.6, 1.2, 4, 0.35] });
    const prev = rt.sim[S.cur];
    S.cur = 1 - S.cur;
    pass(sh.sim, rt.sim[S.cur], [prev], { uA1: h1.slice(0, 4), uA2: h2.slice(0, 4), uOn: [h1[4], h2[4], 0.07, 0.0025],
      uSim: [0.0012, 0.9, time, 2] });

    begin(gl, rt.cloud, [0, 0, 0, 0]);
    draw(sh.cloud, card, { cam: view, instances: COLS * ROWS + (LETTER_COLS + 1) * LETTER_ROWS, blend: 'premult',
      depthTest: false, depthWrite: false, uniforms: { sState: rt.sim[S.cur], sCells: rt.cells, sAtlas: tex.atlas,
        uGrid: [COLS, ROWS, LETTER_COLS, LETTER_ROWS], uAnim: [time, 6, 0.9, 1.2], uShape: [ASP, 0.45, 0.3, 0.15],
        uLetter: [0.35, 0.55, 0, 0] } });
    end(gl, rt.cloud);

    // the web version keeps the camera sharp (the TD file softens it with mip level 1.6)
    pass(sh.compose, rt.compose, [tex.cam, rt.cloud], { uComp: [0, 0.12, 0.9, 0.85], uTone: [0.92, 0.88, 0, 0] });
    const a = blurA.run(rt.compose, 4), b = blurB.run(rt.compose, 14);
    pass(sh.glow, null, [rt.compose, a, b], { uBloom: [0.88, 0.25, 0, 0] });
  };
});
