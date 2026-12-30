// The frame every piece runs in: a 16:9 (or other) canvas fitted to the window, a start screen that asks for the
// camera, a status line, and the drawing loop.
import { Tracker } from './track.js';
import { createGL, drawSize } from './gl.js';
import { Sound } from './sound.js';
import { net } from './net.js';

const CSS = `
html, body { margin: 0; height: 100%; background: #000; color: #eee; font: 15px/1.45 system-ui, -apple-system, sans-serif; overflow: hidden; }
#stage { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; }
#stage canvas { display: block; max-width: 100vw; max-height: 100vh; width: auto; height: auto; }
#cover { position: fixed; inset: 0; display: flex; overflow-y: auto; background: rgba(0,0,0,0.72); }
#card { box-sizing: border-box; max-width: 582px; margin: auto; padding: 28px 30px; overflow-wrap: anywhere; background: #141414; border: 1px solid #333; border-radius: 14px; }
#card h1 { margin: 0 0 6px; font-size: 22px; font-weight: 600; }
#card p { margin: 0 0 12px; color: #bbb; }
#card ul { margin: 0 0 18px; padding-left: 20px; }
#card li { margin: 3px 0; }
#card button { font: inherit; font-weight: 600; padding: 10px 22px; border-radius: 999px; border: 0; background: #fff; color: #000; cursor: pointer; }
#card .small { font-size: 12.5px; color: #888; margin-top: 14px; }
#card .small a { color: inherit; }
#status { margin-top: 12px; color: #9cf; min-height: 1.4em; }
#bar { position: fixed; left: 12px; top: 10px; display: flex; gap: 10px; opacity: 0.35; transition: opacity 0.2s; }
#bar:hover { opacity: 1; }
@media (min-width: 1800px) { #card, #bar { zoom: 1.2; } }
@media (min-width: 2400px) { #card, #bar { zoom: 1.5; } }
@media (max-width: 640px) { #cover { padding: 52px 10px 14px; } #card { padding: 20px 18px; } }
#bar a, #bar button { font: 13px system-ui, sans-serif; color: #fff; background: rgba(0,0,0,0.55); border: 1px solid #555; border-radius: 999px; padding: 4px 12px; text-decoration: none; cursor: pointer; }
`;

export class Page {
  constructor({ title, about = '', how = [], track = { hands: true }, width = 1280, height = 720, credits = '' }) {
    document.title = title;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.size = [width, height];
    const stage = document.createElement('div');
    stage.id = 'stage';
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    stage.appendChild(this.canvas);
    document.body.appendChild(stage);
    const fit = () => {
      const s = Math.min(window.innerWidth / width, window.innerHeight / height);
      this.canvas.style.width = `${Math.floor(width * s)}px`;
      this.canvas.style.height = `${Math.floor(height * s)}px`;
    };
    window.addEventListener('resize', fit);
    fit();
    const bar = document.createElement('div');
    bar.id = 'bar';
    bar.innerHTML = '<a href="../index.html">All pieces</a><button id="full">Full screen</button>';
    document.body.appendChild(bar);
    if (!document.documentElement.requestFullscreen) bar.querySelector('#full').remove();      // a phone browser without full screen
    else bar.querySelector('#full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
    this.cover = document.createElement('div');
    this.cover.id = 'cover';
    this.cover.innerHTML = `<div id="card"><h1></h1><p class="about"></p><ul></ul><button>Start camera</button>
      <div id="status"></div><div class="small">Your camera feed stays in this browser. Hands and faces are tracked on your
      own computer, and nothing is sent anywhere.</div><div class="small credits"></div></div>`;
    this.cover.querySelector('h1').textContent = title;
    this.cover.querySelector('.about').textContent = about;
    const ul = this.cover.querySelector('ul');
    for (const h of how) { const li = document.createElement('li'); li.textContent = h; ul.appendChild(li); }
    const who = this.cover.querySelector('.credits');         // web addresses and the names of Creative Commons licences become links
    for (const part of credits.split(/(https?:\/\/[^\s,;)]*[^\s,;).]|CC BY(?:-SA|-NC)? \d\.\d)/)) {
      const cc = /^CC (BY\S*) (\d\.\d)$/.exec(part), url = cc ? `https://creativecommons.org/licenses/${cc[1].toLowerCase()}/${cc[2]}/` : /^https?:/.test(part) ? part : null;
      if (url) who.append(Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener', textContent: part })); else who.append(part);
    }
    document.body.appendChild(this.cover);
    this.status = this.cover.querySelector('#status');
    this.button = this.cover.querySelector('button');
    document.getElementById('wait')?.remove();
    try { this.gl = createGL(this.canvas); } catch (e) {
      this.button.remove();
      this.say('This browser cannot draw this toy (it has no WebGL2). Try the newest Chrome, Edge or Safari.');
      throw e;
    }
    this.tracker = track ? new Tracker({ ...track, width: 1280, height: 720 }) : null;
    this.sound = new Sound();
    this.keys = {};
    window.piece = this;
    window.addEventListener('keydown', e => { this.keys[e.key] = true; if (this.onKey) this.onKey(e.key); });
    window.addEventListener('keyup', e => { this.keys[e.key] = false; });
  }

  say(text) { this.status.textContent = text; }

  // setup(page) loads everything and returns frame(t, dt). It starts as soon as the page opens, together with the tracking, and
  // the status line shows how far it is. The visitor can press the button at any time: the toy starts when everything is here.
  async run(setup) {
    let pressed = false, done = false, broken = false;
    const show = () => {
      if (done) this.say(pressed ? 'Opening the camera' : '');
      else this.say(`${net.lost ? 'The connection dropped, trying again' : 'Getting ready'}: ${Math.min(99, Math.floor(net.part * 100))}%`);
    };
    const failed = e => {
      if (broken) return;
      console.error(e);
      broken = done = true;
      net.onchange = () => {};
      this.say(e.network ? 'The connection is too weak to load this toy.' : 'Could not load: ' + e.message);
      this.button.textContent = 'Try again';                 // what has already arrived is still in the browser
      this.button.disabled = false;
      this.button.onclick = () => location.reload();
    };
    net.onchange = show;
    show();
    const saving = navigator.connection && navigator.connection.saveData;      // the visitor saves data: tracking waits for the button
    const tracking = this.tracker && !saving ? this.tracker.prepare() : null;
    const drawing = setup(this).then(frame => (this.frame = frame));
    const all = Promise.all([drawing, tracking]);
    all.then(() => { if (!done && !(saving && pressed)) { done = true; show(); } }, failed);
    const go = async () => {
      if (pressed) return;
      pressed = true;
      this.button.disabled = true;
      try {
        const sound = this.sound.resume();                   // has to be asked for inside the click
        if (saving) { done = false; show(); }
        await Promise.all([drawing, this.tracker ? this.tracker.start() : null, sound]);
      } catch (e) {
        if (e.network || !this.frame) failed(e);
        if (broken) return;
        console.error(e);
        pressed = false;
        this.button.disabled = false;
        net.onchange = done ? () => {} : show;
        this.say(e.name === 'NotAllowedError' ? 'Camera access was blocked. Allow it in the address bar, then press Start camera again.'
          : 'Could not start: ' + e.message);
        return;
      }
      net.onchange = () => {};
      this.cover.style.display = 'none';
      this.start(this.frame);
    };
    this.button.onclick = go;
    this.go = go;
  }

  // On a slow computer the toy gives way step by step: first it looks at every second camera picture, then it draws smaller too.
  // What was found is kept for the other toys of this visit.
  slower(level) {
    this.level = level;
    const [every, k] = [[1, 1], [2, 1], [2, 0.7], [3, 0.5]][level];
    if (this.tracker) this.tracker.every = every;
    if (k !== (this.drawn || 1)) { this.drawn = k; drawSize(this.gl, this.canvas, this.size, k); }
    if (this.crowd) return;                              // slower because of several people: not kept
    try { sessionStorage.setItem('slower', level); } catch (e) { /* private window */ }
  }

  // The drawing loop (also used without the camera, with results given through remote()).
  start(frame) {
    if (this.running) return;
    this.running = true;
    this.t0 = performance.now();
    let last = this.t0, count = 0, since = this.t0 + 2500;       // since: from when on the drawn frames are counted; the first moments are always slow
    try { if (+sessionStorage.getItem('slower')) this.slower(Math.min(3, +sessionStorage.getItem('slower'))); } catch (e) { /* private window */ }
    const loop = now => {
      const dt = Math.min(0.1, (now - last) / 1000);
      const crowd = !!(this.tracker && this.tracker.crowd);
      if (crowd !== !!this.crowd) {                              // somebody came, or one person is left: that one gets the old quality back
        if (crowd) this.alone = this.level || 0;
        this.crowd = crowd;
        if (!crowd && this.level !== this.alone) this.slower(this.alone);
        since = now + 1000; count = 0;
      }
      if (now - last > 1000 || (this.tracker && this.tracker.making)) { since = now + 1000; count = 0; }   // the page was hidden, or tools are being made ready
      else if (now > since && ++count && now - since > 3000) {
        const level = this.level || 0, slow = level < 3 && count / (now - since) < (level ? 0.024 : 0.020);      // under 20 frames a second, later under 24
        since = now + (slow ? 1000 : 0); count = 0;
        if (slow) this.slower(level + 1);
      }
      last = now;
      if (this.tracker) this.tracker.update();
      frame((now - this.t0) / 1000, dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // Feed tracking results from outside (a recording), in the plugin's shape: { gestureResults, faceResults, poseResults }.
  remote(results) {
    if (this.tracker) this.tracker.remote = results;
    if (this.frame && !this.running) { this.cover.style.display = 'none'; this.start(this.frame); }
  }
}
