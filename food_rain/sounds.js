// What you hear when something is eaten: a small pop of the lips, then little bells that climb as you eat more in a row; the red
// mushroom sinks.
const LOUD = { pop: 0.85, prize: 0.5, oops: 0.6 };
const STEPS = [-5, -3, 0, 2, 4, 7, 9, 12];     // the prize sound climbs over these half tones
const POPS = 6;
// the pops of the lips are bubbles that burst, the same recordings as in the bubble toy
export const FILES = [...Array.from({ length: POPS }, (_, i) => [`pop_${i + 1}`, `../aero/sounds/pop_${i + 1}.flac`]), ['prize', 'sounds/prize.flac'], ['oops', 'sounds/oops.flac']];

export class Eating {
  constructor(sound) {
    this.sound = sound;
    const { ctx } = sound, round = ctx.createWaveShaper(), curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 2048 - 1) * 4);      // loud moments are rounded off softly
    round.curve = curve;
    this.mix = ctx.createGain();
    this.mix.gain.value = 0.25;
    this.mix.connect(round);
    round.connect(sound.out);
    this.last = -1;
    this.count = { pop: 0, prize: 0, oops: 0 };
  }

  // x from the left (-1) to the right (1); streak: how many were eaten in a row before this one
  play(kind, x = 0, streak = 0) {
    const { ctx, buffers } = this.sound;
    if (ctx.state !== 'running') return;
    let name = kind;
    if (kind === 'pop') {
      let i = Math.floor(Math.random() * POPS);
      if (i === this.last) i = (i + 1) % POPS;
      this.last = i;
      name = `pop_${i + 1}`;
    }
    const src = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner();
    src.buffer = buffers[name];
    src.playbackRate.value = kind === 'prize' ? 2 ** (STEPS[Math.min(streak, STEPS.length - 1)] / 12) : kind === 'pop' ? 1.25 + 0.35 * Math.random() : 1;
    g.gain.value = LOUD[kind] * (src.buffer.numberOfChannels === 1 ? Math.SQRT2 : 1);
    p.pan.value = Math.min(0.6, Math.max(-0.6, x * 0.6));
    src.connect(g).connect(p).connect(this.mix);
    src.onended = () => p.disconnect();
    src.start(ctx.currentTime + (kind === 'pop' ? 0 : 0.05));
    this.count[kind]++;
  }
}
