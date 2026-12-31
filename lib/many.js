// More than one person in front of the camera. The tracking in track.js is made for one person and stays as quick as that needs.
// Here is a second set of the same MediaPipe tools, each in a worker of its own, so the drawing never waits for it. While one person
// plays, one of the tools looks round once a second. As soon as it sees more hands, faces or bodies than one person has, all the
// finding is done here, until that tool sees one person again. One player needs nothing of this: where a browser cannot do it, the toys simply
// stay with one person.
const MOST = { hands: 6, face: 3, pose: 3 };           // three people
export const ALONE = { hands: 2, face: 1, pose: 1 };   // more than this and somebody else is there
const ROUND = 1000;                                    // look round for somebody else this often (milliseconds)
const SURE = 2;                                        // somebody else counts when seen in so many looks running
const LEFT = 4000;                                     // back to one person when nobody else was seen for so long
const KEEP = 60000;                                    // the tools only several people need are given up when nobody else was there for so long
const REST = 0.25;                                     // a worker rests this share of the time a look took it, so the graphics card has time to draw
const KINDS = {
  hands: { tool: 'GestureRecognizer', look: 'recognizeForVideo', of: r => r.landmarks,
    options: c => ({ numHands: MOST.hands, minHandDetectionConfidence: Math.max(0.5, c), minHandPresenceConfidence: c, minTrackingConfidence: c }) },
  face: { tool: 'FaceLandmarker', look: 'detectForVideo', of: r => r.faceLandmarks,
    options: () => ({ numFaces: MOST.face, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true }) },
  pose: { tool: 'PoseLandmarker', look: 'detectForVideo', of: r => r.landmarks,
    options: c => ({ numPoses: MOST.pose, minPoseDetectionConfidence: c }) },
};

// what runs in the worker: gets the tool ready, then answers every picture with what is in it
function work() {
  let tool = null, look = '';

  // MediaPipe takes bodies that stand close together for one. So every body gets a look of its own, at the part of the picture
  // round it: round the bodies of the last look, round faces without a body, and now and then the whole picture is looked at
  // for anybody else.
  const SIDE = 640, area = new OffscreenCanvas(SIDE, SIDE), ctx = area.getContext('2d');
  let one = null, last = [], count = 0;
  const spot = (l, w, h) => {                            // where the nose is, the middle, and how far it is from the nose to the hips
    const x = l[0].x * w, y = l[0].y * h, hx = (l[23].x + l[24].x) / 2 * w, hy = (l[23].y + l[24].y) / 2 * h;
    return { x, y, mid: (x + hx) / 2, long: Math.max(60, Math.hypot(hx - x, hy - y)), missed: 0 };
  };
  function bodies(picture, t, faces) {
    const w = picture.width, h = picture.height, spots = last.map(b => ({ ...spot(b.landmarks, w, h), missed: b.missed, old: b }));
    const near = (x, y) => spots.some(s => Math.hypot(s.x - x, s.y - y) < s.long * 0.45);
    for (const f of faces) if (!near(f.x * w, f.y * h)) spots.push({ x: f.x * w, y: f.y * h, mid: f.x * w, long: Math.max(60, f.tall * h * 3.2), missed: 0 });
    if (count++ % 5 === 0 || !spots.length) for (const l of tool[look](picture, t).landmarks) if (!near(l[0].x * w, l[0].y * h)) spots.push(spot(l, w, h));
    const found = [];
    for (const s of spots.slice(0, 3)) {
      let x0 = s.mid - s.long * 1.1, x1 = s.mid + s.long * 1.1;
      for (const o of spots) if (o !== s) { const half = (o.mid + s.mid) / 2; if (o.mid > s.mid) x1 = Math.min(x1, half + s.long * 0.15); else x0 = Math.max(x0, half - s.long * 0.15); }     // not the neighbour
      x0 = Math.max(0, x0); x1 = Math.min(w, x1);
      const y0 = Math.max(0, s.y - s.long * 0.6), y1 = Math.min(h, s.y + s.long * 2), k = SIDE / Math.max(x1 - x0, y1 - y0, 1);
      let l = null;
      if (x1 - x0 > 20 && y1 - y0 > 20) {
        ctx.fillRect(0, 0, SIDE, SIDE);
        ctx.drawImage(picture, x0, y0, x1 - x0, y1 - y0, 0, 0, (x1 - x0) * k, (y1 - y0) * k);
        l = one.detect(area).landmarks[0] || null;
      }
      if (l) {
        l = l.map(q => ({ x: (x0 + q.x * SIDE / k) / w, y: (y0 + q.y * SIDE / k) / h, z: q.z * SIDE / k / w, visibility: q.visibility }));
        const x = l[0].x * w, y = l[0].y * h, far = o => Math.hypot(o.x - x, o.y - y);
        if (spots.some(o => o !== s && far(o) < far(s)) || found.some(b => Math.hypot(b.landmarks[0].x * w - x, b.landmarks[0].y * h - y) < s.long * 0.3)) l = null;   // that is somebody else
      }
      if (l) found.push({ landmarks: l, missed: 0 });
      else if (s.old && s.missed < 3) found.push({ ...s.old, missed: s.missed + 1 });
    }
    last = found;
    return { landmarks: found.filter(b => !b.missed).map(b => b.landmarks), worldLandmarks: [] };
  }

  self.onmessage = async ({ data: q }) => {
    try {
      if (q.start) {
        const kit = await import(q.start.bundle), files = { wasmLoaderPath: q.start.loader, wasmBinaryPath: q.start.wasm };
        tool = await kit[q.start.tool].createFromOptions(files, { ...q.start.options, runningMode: 'VIDEO', baseOptions: { modelAssetBuffer: q.start.model, delegate: 'GPU' } });
        look = q.start.look;
        if (q.start.tool === 'PoseLandmarker') {
          one = await kit.PoseLandmarker.createFromOptions(files, { ...q.start.options, numPoses: 1, runningMode: 'IMAGE', baseOptions: { modelAssetBuffer: q.start.model, delegate: 'GPU' } });
          one.detect(area);
        }
        const empty = new OffscreenCanvas(...q.start.size);
        empty.getContext('2d').fillRect(0, 0, ...q.start.size);
        tool[look](empty, performance.now());           // the first look is slow
        self.postMessage({ ready: true });
        return;
      }
      const t = performance.now(), found = one ? bodies(q.picture, t, q.faces) : tool[look](q.picture, t);
      q.picture.close();
      self.postMessage({ found: JSON.parse(JSON.stringify(found)), took: performance.now() - t });
    } catch (e) { self.postMessage({ failed: String((e && e.message) || e) }); }
  };
}

export class Many {
  constructor(size) {
    this.size = size;
    this.kinds = {};
    this.all = [];
    this.making = false;                               // tools are being made ready, which keeps the computer busy for a moment
    this.need = null;
    this.ready = false;
    this.on = false;                                   // somebody else is there
    this.fresh = false;                                // an answer has come that was not read yet
    this.late = 0;                                     // how old an answer is when it is used (milliseconds)
    this.more = -1e9;
    this.clock = 0;
  }

  // models: { hands, face, pose }, only those the toy uses; conf: how sure the tools have to be; round: the tool that looks round.
  // Only that one is made ready now. The others take memory, so they wait until somebody else really comes, and go again when
  // everybody else has been away for a while.
  async prepare(bundle, loader, wasm, models, conf, round) {
    this.need = { bundle, loader, wasm, models, conf };
    this.round = round;
    await this.add([round]);
  }

  async add(names) {
    const { bundle, loader, wasm, models, conf } = this.need, code = URL.createObjectURL(new Blob([`(${work})()`], { type: 'text/javascript' }));
    this.making = true;
    try {
      for (const name of names) {
        const kind = KINDS[name], k = { name, busy: false, next: 0, found: null, sent: 0, sure: 0, late: 0, every: 0, last: 0, looks: 0, took: 0, worker: new Worker(code) };
        this.all.push(k.worker);
        await new Promise((ok, no) => {
          k.worker.onerror = e => no(new Error(e.message || 'no worker'));
          k.worker.onmessage = ({ data }) => (data.ready ? ok() : no(new Error(data.failed)));
          k.worker.postMessage({ start: { bundle, loader, wasm, model: models[name], tool: kind.tool, look: kind.look, size: this.size, options: kind.options(conf[name] ?? 0.5) } });
        });
        k.worker.onmessage = ({ data }) => this.answer(k, data);
        k.worker.onerror = () => this.stop('a worker stopped');
        this.kinds[name] = k;
      }
      this.ready = true;
    } catch (e) { this.stop(e.message); }
    this.making = false;
    URL.revokeObjectURL(code);
    delete models[this.round];                          // this one stays, so its file is not needed again
    if (!Object.keys(models).length) this.done();
  }

  // Nobody else is there: after a while only the tool that looks round is kept.
  rest() {
    clearTimeout(this.clock);
    this.clock = setTimeout(() => {
      if (this.on || this.making || !this.ready) return;
      for (const k of Object.values(this.kinds)) {
        if (k.name === this.round) continue;
        k.worker.terminate();
        this.all.splice(this.all.indexOf(k.worker), 1);
        delete this.kinds[k.name];
      }
    }, KEEP);
  }

  // the files the tools are made from are not needed any more
  done() {
    if (this.need) { URL.revokeObjectURL(this.need.loader); URL.revokeObjectURL(this.need.wasm); }
    this.need = null;
  }

  stop(why) {
    if (why) console.warn('One person at a time:', why);
    this.ready = this.on = this.making = false;
    clearTimeout(this.clock);
    for (const w of this.all) w.terminate();
    this.done();
  }

  answer(k, data) {
    if (data.failed) { this.stop(data.failed); return; }
    const now = performance.now(), much = (a, b) => (a ? a + (b - a) * 0.2 : b);
    k.busy = false;
    k.took = data.took;
    k.looks++;
    k.sure = KINDS[k.name].of(data.found).length > ALONE[k.name] ? k.sure + 1 : 0;
    const others = k.sure >= SURE;                     // one look can see a hand or a face where there is none
    if (others && k.name !== 'hands' || others && this.round === 'hands') this.more = now;     // a hand is easily seen where there is none
    if (!this.on && !others) { k.next = k.sure ? 0 : now + ROUND; return; }
    if (!this.on) this.begin();
    if (!this.on) { k.next = now + ROUND; return; }
    k.found = data.found;
    k.next = now + data.took * REST;
    k.late = much(k.late, now - k.sent);
    if (k.last) k.every = much(k.every, now - k.last);
    k.last = now;
    this.late = Math.max(...Object.values(this.kinds).map(q => q.late + q.every / 2));
    this.fresh = true;
  }

  // the toy itself noticed that there are two people
  notice() {
    if (!this.ready) return;
    this.more = performance.now();
    if (!this.on) this.begin();
  }

  begin() {
    if (this.making) return;
    const missing = this.need ? Object.keys(this.need.models).filter(n => !this.kinds[n]) : [];
    if (missing.length) {                              // the other tools first
      this.add(missing).then(() => { if (this.ready && performance.now() - this.more < LEFT) this.begin(); else this.rest(); });
      return;
    }
    this.on = true;
    for (const q of Object.values(this.kinds)) Object.assign(q, { next: 0, found: null, last: 0, every: 0 });
  }

  // the newest picture for every worker that is free and due
  offer(picture) {
    if (!this.ready) return;
    const now = performance.now();
    if (this.on && now - this.more > LEFT) { this.on = false; this.rest(); }
    for (const k of Object.values(this.kinds)) {
      if (k.busy || now < k.next || (!this.on && k.name !== this.round)) continue;
      k.busy = true;
      k.sent = now;
      const faces = k.name === 'pose' && this.kinds.face && this.kinds.face.found ? this.kinds.face.found.faceLandmarks.map(l => ({ x: l[1].x, y: l[1].y, tall: Math.abs(l[152].y - l[10].y) })) : [];
      createImageBitmap(picture).then(b => k.worker.postMessage({ picture: b, faces }, [b])).catch(() => { k.busy = false; });
    }
  }
}
