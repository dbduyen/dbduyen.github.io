// What you hear: a bubble that leaves the ring gurgles, a bubble that bursts pops. Real recordings of bubbles in water, each
// cleaned down to the bubble's own rising note. Small bubbles sound high, big ones low.
const rand = (a, b) => a + Math.random() * (b - a);

// recordings, how loud, speed for a bubble of 30 pixels, how much slower for bigger ones, slowest and fastest
const KINDS = { blow: [5, 0.34, 2.2, 0.25, 1.2, 2.6], pop: [6, 0.62, 2.5, 0.35, 1.15, 3.0] };
const GAP = [0.045, 0.085];   // seconds from one gurgle to the next, so a bunch of bubbles does not sound as one
export const FILES = Object.entries(KINDS).flatMap(([kind, k]) => Array.from({ length: k[0] }, (_, i) => `${kind}_${i + 1}`));

export class Bubbles {
  constructor(sound) {
    this.sound = sound;
    const { ctx } = sound, round = ctx.createWaveShaper(), curve = new Float32Array(4097);
    // everything together is rounded off softly instead of being cut when it is loud
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 2048 - 1) * 4 * 0.95);
    round.curve = curve;
    this.mix = ctx.createGain();
    this.mix.gain.value = 0.25;
    this.mix.connect(round);
    round.connect(sound.out);
    this.free = 0;
    this.last = {};
    this.count = { blow: 0, pop: 0 };
  }

  // radius in pixels; x from the left (-1) to the right (1)
  play(kind, radius, x = 0, loud = 1) {
    const { ctx } = this.sound;
    if (ctx.state !== 'running') return;
    const [count, level, speed, bend, low, high] = KINDS[kind];
    let i = Math.floor(Math.random() * count);
    if (i === this.last[kind]) i = (i + 1) % count;            // never the same recording twice in a row
    this.last[kind] = i;
    let at = ctx.currentTime;
    if (kind === 'blow') {
      at = Math.max(at, this.free);
      this.free = at + rand(...GAP);
    }
    const src = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner();
    src.buffer = this.sound.buffers[`${kind}_${i + 1}`];
    src.playbackRate.value = Math.min(high, Math.max(low, speed * (Math.max(radius, 5) / 30) ** -bend)) * rand(0.94, 1.06);
    g.gain.value = level * loud * rand(0.8, 1.0);
    p.pan.value = Math.min(0.7, Math.max(-0.7, x * 0.7));
    src.connect(g).connect(p).connect(this.mix);
    src.onended = () => p.disconnect();
    src.start(at);
    this.count[kind]++;
  }
}
