// What you hear: a beat of the wings for every down stroke (soft while it hangs in the air, loud in flight), wind when it passes
// close to you, the roar and the rush of the fire. Left and right follow where the dragon is.
import { clamp } from '../lib/gl.js';

const LOUD = { flap: 0.95, hang: 0.30, wind: 0.55, roar: 0.95, fire: 0.50 };

function sides(x) {
  const p = clamp(x, -0.8, 0.8);
  return [Math.sqrt((1 - p) / 2) * 1.414, Math.sqrt((1 + p) / 2) * 1.414];
}

export class DragonSounds {
  constructor(sound) {
    this.sound = sound;
    const ctx = this.ctx = sound.ctx;
    // everything together is rounded off softly instead of being cut when it is loud
    const down = ctx.createGain(), round = ctx.createWaveShaper(), curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 2048 - 1) * 4 * 0.95);
    down.gain.value = 0.25;
    round.curve = curve;
    down.connect(round);
    round.connect(sound.out);
    this.mix = down;
    this.now = []; this.loops = {};
    this.beats = 0; this.roared = null;
  }

  // a loaded sound with its own loudness on the left and on the right
  _voice(name, rate, [l, r], loop) {
    const { ctx } = this, src = ctx.createBufferSource(), split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
    src.buffer = this.sound.buffers[name];
    src.loop = loop;
    src.playbackRate.value = rate;
    src.connect(split);
    const g = [l, r].map((v, i) => {
      const n = ctx.createGain();
      n.gain.value = v;
      split.connect(n, i);
      n.connect(merge, 0, i);
      return n;
    });
    merge.connect(this.mix);
    src.start();
    return { src, g, merge };
  }

  _once(name, rate, loud) {
    const q = this._voice(name, rate, loud, false);
    this.now.push(q);
    q.src.onended = () => { q.merge.disconnect(); this.now = this.now.filter(x => x !== q); };
  }

  _loop(name, loud) {
    const q = this.loops[name] ||= this._voice(name, 1, [0, 0], true);
    q.g.forEach((n, i) => n.gain.setTargetAtTime(loud[i], this.ctx.currentTime, 1 / 9));
  }

  // stops what is sounding now: a scene starts again
  hush() {
    for (const q of this.now) q.src.stop();
    this.beats = 0; this.roared = null;
  }

  // called every frame; there = how much of the dragon is there, 0..1
  follow(d, there) {
    if (this.ctx.state !== 'running') { this.beats = d.beats; return; }
    const f = clamp(d.flying.x), x = d.pos.x[0] / 10, near = clamp(1 + d.pos.x[2] * 0.09, 0.55, 1.6);
    if (d.beats !== this.beats) {
      if (d.beats > this.beats && there > 0.3) {
        const loud = (LOUD.hang * (1 - f) + LOUD.flap * f * near) * clamp(d.stroke / 0.45, 0, 1.3) ** 0.8 * there;
        if (loud > 0.03) this._once('flap', 0.94 + 0.10 * Math.random() + 0.05 * f, sides(x).map(v => v * loud));
      }
      this.beats = d.beats;
    }
    if (d.mode === 'fire' && there > 0.3 && d.since !== this.roared && d.jaw.x > 0.35 && d.jaw.v > 0) {      // as the jaws open
      this.roared = d.since;
      this._once('roar', 1, [LOUD.roar, LOUD.roar]);
    }
    this._loop('fire', sides(d.aim[0] * 0.7).map(v => v * LOUD.fire * d.flame * there));
    const v = Math.hypot(...d.pos.v);
    this._loop('wind', sides(x).map(q => q * LOUD.wind * f * there * Math.min(1, v / 14) * (near / 1.6) ** 2));
  }
}
