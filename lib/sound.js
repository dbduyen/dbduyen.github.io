// Sounds: load once, play many times (Web Audio). The browser lets sound start only after a click, so the start button
// calls resume().
import { get } from './net.js';

export class Sound {
  constructor() {
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.out = this.ctx.createGain();
    this.out.connect(this.ctx.destination);
    this.buffers = {};
  }

  async resume() {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  async load(name, url) {
    const data = await get(url);
    this.buffers[name] = await this.ctx.decodeAudioData(data);
    return this.buffers[name];
  }

  // play a loaded sound; returns { src, gain } so it can be stopped or faded
  play(name, { gain = 1, rate = 1, pan = 0, loop = false, offset = 0, when = 0 } = {}) {
    const b = this.buffers[name];
    if (!b || this.ctx.state !== 'running') return null;
    const src = this.ctx.createBufferSource();
    src.buffer = b;
    src.loop = loop;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    let node = src.connect(g);
    if (pan) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      node = p;
    } else node = g;
    node.connect(this.out);
    src.start(this.ctx.currentTime + when, offset);
    return { src, gain: g, stop: () => { try { src.stop(); } catch (e) { /* already stopped */ } } };
  }
}
