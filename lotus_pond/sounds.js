// What you hear when a lotus is touched: real recordings of a Buddhist bell, singing bowls, tingsha, a hand bell and wooden fish.
// Flowers have the bells, leaves the small high bells, buds and seed heads the wooden fish. All are tuned to one scale (C D E G A)
// and nothing sounds below 300 Hz, so any two of them sound calm together.
import { clamp } from '../lib/gl.js';

// recording, how many half tones up or down, how loud
export const VOICES = {
  flower: [['bell', 0.0, 0.38], ['bowl', 2.2, 0.68], ['bell', 4.0, 0.37], ['bowl', -2.8, 0.62], ['bell', 7.0, 0.37], ['bowl_2', -0.7, 0.96], ['bell', 2.0, 0.37]],
  leaf: [['tingsha', -5.85, 0.51], ['hand_bell', -2.1, 0.48], ['tingsha', -1.85, 0.52], ['hand_bell', 0.9, 0.54]],
  seeds: [['block_1', -0.7, 0.54], ['block_3', -0.6, 0.43], ['block_4', -1.05, 0.46]],
  bud: [['block_2', -1.1, 0.49], ['mokugyo', -0.75, 1.08], ['block_1', 1.3, 0.54]],
};
export const FILES = [...new Set(Object.values(VOICES).flat().map(v => v[0]))];

export class Bells {
  constructor(sound) {
    this.sound = sound;
    const ctx = this.ctx = sound.ctx, round = ctx.createWaveShaper(), curve = new Float32Array(4097);
    // everything together is rounded off softly instead of being cut when it is loud
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 2048 - 1) * 4 * 0.95);
    this.mix = ctx.createGain();
    this.mix.gain.value = 0.25;
    round.curve = curve;
    this.mix.connect(round);
    round.connect(sound.out);
    this.now = [];
  }

  // x: from the left (-1) to the right (1)
  play(kind, voice, x = 0) {
    const { ctx } = this;
    if (ctx.state !== 'running') return;
    const [name, tones, level] = VOICES[kind][voice % VOICES[kind].length], p = clamp(x * 0.7, -0.7, 0.7), who = kind + voice;
    for (const q of this.now) if (q.who === who) this.fade(q, 0.35);                    // the same bell struck again: the old stroke makes room
    while (this.now.length > 11) this.fade(this.now[0], 0.05);
    const src = ctx.createBufferSource(), split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2), out = ctx.createGain();
    src.buffer = this.sound.buffers[name];
    src.playbackRate.value = 2 ** (tones / 12);
    src.connect(split);
    [(1 - p) / 2, (1 + p) / 2].forEach((v, i) => {
      const g = ctx.createGain();
      g.gain.value = Math.sqrt(v) * 1.414 * level;
      split.connect(g, i);
      g.connect(merge, 0, i);
    });
    merge.connect(out);
    out.connect(this.mix);
    const q = { src, out, who };
    this.now.push(q);
    src.onended = () => { out.disconnect(); this.now = this.now.filter(v => v !== q); };
    src.start();
  }

  fade(q, seconds) {
    this.now = this.now.filter(v => v !== q);
    const t = this.ctx.currentTime;
    q.out.gain.setValueAtTime(q.out.gain.value, t);
    q.out.gain.linearRampToValueAtTime(0, t + seconds);
    q.src.stop(t + seconds);
  }
}
