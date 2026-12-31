// Camera and MediaPipe tracking shared by every piece.
// Works like the MediaPipe plugin used in the TouchDesigner versions: the camera picture is mirrored (like a mirror)
// and hands, face and body are found on the mirrored picture, so x runs from 0 (left of the screen) to 1 (right),
// y from 0 (top) to 1 (bottom), and "Left" / "Right" name the person's own hands.
// It is made for one person; when somebody else comes, many.js takes over the finding (up to three people).
import { get } from './net.js';
import { Many, ALONE } from './many.js';
import { FilesetResolver, GestureRecognizer, FaceLandmarker, PoseLandmarker, ImageSegmenter } from './mediapipe/vision_bundle.mjs';

const BASE = new URL('./mediapipe/', import.meta.url).href;
const LITTLE = 4;                                       // gigabytes of memory: too little for the tools for several people
const PICTURES = 7;                                     // camera pictures kept while there are several people

// Gives everything found a number that stays the same from picture to picture, also when it is lost for a moment: the nearest
// ones belong together. at(thing): its place, x and y both in picture widths.
class Same {
  constructor(at, reach, keep = 1000) { Object.assign(this, { at, reach, keep, known: [], count: 0 }); }
  number(things) {
    const now = performance.now(), spots = things.map(this.at), ids = things.map(() => -1), pairs = [], taken = new Set();
    this.known = this.known.filter(q => now - q.t < this.keep);
    spots.forEach((a, i) => this.known.forEach(q => { const d = Math.hypot(a[0] - q.at[0], a[1] - q.at[1]); if (d < this.reach) pairs.push([d, i, q]); }));
    for (const [, i, q] of pairs.sort((a, b) => a[0] - b[0])) if (ids[i] < 0 && !taken.has(q)) { taken.add(q); ids[i] = q.id; q.at = spots[i]; q.t = now; }
    spots.forEach((at, i) => { if (ids[i] < 0) { ids[i] = this.count++; this.known.push({ id: ids[i], at, t: now }); } });
    return ids;
  }
}

// A fixed number of places (0 to n - 1) for hands or people: each keeps its place as long as it is there, and gets it back after it
// was lost for a moment. A new one gets the place that has been empty longest, so whatever fades out in an old place can do so.
export class Places {
  constructor(n) { this.ids = new Array(n).fill(-1); this.was = new Array(n).fill(-1); this.left = new Array(n).fill(0); this.clock = 0; }
  give(ids) {                                           // the place of every id, -1 when there is no room
    this.clock++;
    this.ids.forEach((q, k) => { if (q >= 0 && !ids.includes(q)) { this.ids[k] = -1; this.left[k] = this.clock; } });
    return ids.map(id => {
      let k = this.ids.indexOf(id);
      if (k < 0) {
        k = this.was.indexOf(id);
        if (k < 0 || this.ids[k] >= 0) {
          k = -1;
          this.ids.forEach((q, i) => { if (q < 0 && (k < 0 || this.left[i] < this.left[k])) k = i; });
        }
        if (k >= 0) this.ids[k] = this.was[k] = id;
      }
      return k;
    });
  }
}

export class Tracker {
  constructor({ hands = true, face = false, pose = false, person = false, numHands = 2, handsEvery = 1, round = '', width = 1280, height = 720, handConf = 0.5, poseConf = 0.5 } = {}) {
    this.want = { hands, face, pose, person };             // person: which pixels are you (personMask)
    this.round = round || (face ? 'face' : pose ? 'pose' : 'hands');   // what looks round for somebody else
    this.conf = { hand: handConf, pose: poseConf };   // detection confidences (the plugin's Hdetectconf, Pdetectconf)
    this.numHands = numHands;
    this.handsEvery = handsEvery;                       // look for hands in every camera picture (1), every second one (2) ...
    this.size = [width, height];
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
    this.mirror = document.createElement('canvas');   // the mirrored camera picture, what the pieces show and track
    this.mirror.width = width;
    this.mirror.height = height;
    this.ctx = this.mirror.getContext('2d', { willReadFrequently: false });
    this.lastTime = -1;
    this.ready = false;
    this.frame = 0;                                     // goes up each time a new camera picture was tracked
    this.mirror.turn = 0;                               // goes up when the mirrored picture is a new one, so it is sent to the graphics card once
    this.every = 1;                                     // look at every camera picture (1), every second one (2) ...: page.js raises it on slow computers
    this.passed = 0;
    this.gestureResults = { landmarks: [], worldLandmarks: [], handedness: [], gestures: [] };
    this.faceResults = { faceLandmarks: [], faceBlendshapes: [] };
    this.poseResults = { landmarks: [], worldLandmarks: [] };
    this.personMask = null;                             // { w, h, data }: 0..1 for each pixel of a small picture, top row first
    this.remote = null;                                 // results given from outside (a recording) instead of the camera
    this.many = null;                                   // the tools for several people (many.js)
    this.kept = [];                                     // the last pictures, while there are several people
    this.odd = 0;                                       // camera pictures running in which the face and the body are two people's
    this.wait = 0;                                      // how much later they are shown (milliseconds)
    const h = height / width, middle = (l, ids) => ids.reduce((q, i) => [q[0] + l[i].x / ids.length, q[1] + l[i].y * h / ids.length], [0, 0]);
    this.same = { hands: new Same(l => middle(l, [0, 5, 17]), 0.2), face: new Same(l => middle(l, [1, 152, 10]), 0.2), pose: new Same(l => middle(l, [11, 12]), 0.25) };
    this.know();
  }

  // several people are there now
  get crowd() { return !!(this.many && this.many.on); }
  // the tools for several people are being made ready
  get making() { return !!(this.many && this.many.making); }

  // Fetches MediaPipe with its models and gets them ready. page.js asks for this as soon as the page opens, so most of it is
  // done while the visitor reads what to do.
  prepare() {
    if (!this.preparing) this.preparing = this.load().catch(e => { this.preparing = null; throw e; });
    return this.preparing;
  }

  async load() {
    const paths = await FilesetResolver.forVisionTasks(BASE + 'wasm');
    const local = (data, type) => URL.createObjectURL(new Blob([data], { type }));
    const { hands, face, pose, person } = this.want;
    const model = (wanted, name) => (wanted ? get(BASE + 'models/' + name).then(b => new Uint8Array(b)) : null);
    const [loader, wasm, handModel, faceModel, poseModel, personModel] = await Promise.all([get(paths.wasmLoaderPath), get(paths.wasmBinaryPath),
      model(hands, 'gesture_recognizer.task'), model(face, 'face_landmarker.task'), model(pose, 'pose_landmarker_full.task'), model(person, 'selfie_segmenter.tflite')]);
    const files = { wasmLoaderPath: local(loader, 'text/javascript'), wasmBinaryPath: local(wasm, 'application/wasm') };
    const make = async (Kind, modelAssetBuffer, options) => {
      const all = delegate => ({ ...options, runningMode: 'VIDEO', baseOptions: { modelAssetBuffer, delegate } });
      try {
        return await Kind.createFromOptions(files, all('GPU'));
      } catch (e) {
        return await Kind.createFromOptions(files, all('CPU'));
      }
    };
    if (hands) {
      this.gesture = await make(GestureRecognizer, handModel, {
        numHands: this.numHands, minHandDetectionConfidence: this.conf.hand, minHandPresenceConfidence: this.conf.hand, minTrackingConfidence: this.conf.hand });
    }
    if (face) this.face = await make(FaceLandmarker, faceModel, { numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true });
    if (pose) this.pose = await make(PoseLandmarker, poseModel, { numPoses: 1, minPoseDetectionConfidence: this.conf.pose });
    if (person) {
      this.small = document.createElement('canvas');    // a small picture is enough to find a person in
      this.small.width = 512;
      this.small.height = 288;
      this.smallCtx = this.small.getContext('2d');
      this.segmenter = await make(ImageSegmenter, personModel, { outputConfidenceMasks: true, outputCategoryMask: false });
    }
    // the first look is slow, so it is taken now, at an empty picture
    this.ctx.fillRect(0, 0, ...this.size);
    this.look(performance.now(), true);
    this.personMask = null;
    this.others(files, { hands: handModel, face: faceModel, pose: poseModel }).catch(e => console.warn('One person at a time:', e.message));
  }

  // Gets the tools for several people ready, in the background: the toy can start before they are.
  async others(files, models) {
    const free = () => { URL.revokeObjectURL(files.wasmLoaderPath); URL.revokeObjectURL(files.wasmBinaryPath); };
    if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') { free(); return; }
    if (navigator.deviceMemory <= LITTLE) { free(); return; }       // stays with one person (Safari and Firefox do not tell the memory)
    const small = navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 700;
    if (small) models.pose = null;                      // a phone has no room for a second body model
    for (const n of Object.keys(models)) if (!models[n]) delete models[n];
    if (!models[this.round]) { free(); return; }
    this.many = new Many(this.size);
    await this.many.prepare(BASE + 'vision_bundle.mjs', files.wasmLoaderPath, files.wasmBinaryPath, models, { hands: this.conf.hand, pose: this.conf.pose }, this.round);
    if (!this.many.ready) this.many = null;
  }

  // Opens the camera; the visitor has to allow it.
  async open() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('This browser cannot open the camera. Open this page in Chrome, Edge or Safari.');
    }
    this.video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: this.size[0] }, height: { ideal: this.size[1] }, facingMode: 'user' }, audio: false });
    await this.video.play();
  }

  async start() {
    const models = this.prepare();
    models.catch(() => {});                              // told below, after the camera
    await this.open();
    try { await models; } catch (e) {
      for (const t of this.video.srcObject.getTracks()) t.stop();
      throw e;
    }
    this.ready = true;
  }

  // Find hands, face, body and person in the mirrored picture.
  look(t, all = false) {
    if (this.gesture && (all || this.frame % this.handsEvery === 0)) this.gestureResults = this.gesture.recognizeForVideo(this.mirror, t);
    if (this.face) this.faceResults = this.face.detectForVideo(this.mirror, t);
    if (this.pose) this.poseResults = this.pose.detectForVideo(this.mirror, t);
    if (this.segmenter) this.person(t);
  }

  person(t) {
    this.smallCtx.drawImage(this.mirror, 0, 0, this.small.width, this.small.height);
    this.segmenter.segmentForVideo(this.small, t, r => {
      const m = r.confidenceMasks[r.confidenceMasks.length - 1];
      this.personMask = { w: m.width, h: m.height, data: Float32Array.from(m.getAsFloat32Array()) };
    });
  }

  // Call once per drawn frame. Tracks only when the camera has a new picture (the camera runs at about 30 fps).
  update() {
    if (this.remote) {
      const r = this.remote;
      if (r.gestureResults) this.gestureResults = r.gestureResults;
      if (r.faceResults) this.faceResults = r.faceResults;
      if (r.poseResults) this.poseResults = r.poseResults;
      if (r.personMask) this.personMask = r.personMask;
      this.know();
      this.frame++;
      this.mirror.turn++;
      return true;
    }
    const v = this.video;
    let news = false;
    if (this.ready && v.readyState >= 2 && v.currentTime !== this.lastTime) {
      this.lastTime = v.currentTime;
      if (++this.passed % this.every === 0) news = this.crowd ? this.later() : this.now();
    }
    if (this.crowd && this.many.fresh) {
      this.many.fresh = false;
      const { hands, face, pose } = this.many.kinds;
      if (hands && hands.found) this.gestureResults = hands.found;
      if (face && face.found) this.faceResults = this.steady(face.found);
      if (pose && pose.found) this.poseResults = pose.found;
      news = true;
    }
    if (news) { this.know(); this.frame++; }
    return news;
  }

  // One person: the picture is looked at right away.
  now() {
    this.shoot(this.ctx);
    if (this.kept.length) { this.kept = []; this.wait = 0; }
    this.mirror.turn++;
    this.look(performance.now());
    if (this.many) {
      const seen = { hands: this.gestureResults.landmarks, face: this.faceResults.faceLandmarks, pose: this.poseResults.landmarks }[this.round];
      if (seen && seen.length >= ALONE[this.round]) this.many.offer(this.mirror);       // with room left, somebody new is seen here anyway
      // one with the back to the camera and another one's face: the face is not where the body has its head
      const f = (this.faceResults.faceLandmarks || [])[0], b = (this.poseResults.landmarks || [])[0];
      this.odd = f && b && Math.hypot(f[1].x - b[0].x, (f[1].y - b[0].y) * this.size[1] / this.size[0]) > 0.6 * Math.abs(f[152].y - f[10].y) + 0.04 ? this.odd + 1 : 0;
      if (this.odd > 12) { this.odd = 0; this.many.notice(); }
    }
    return true;
  }

  // Several people: the answers come a moment after the picture they belong to, so the picture is shown that much later too.
  later() {
    const t = performance.now(), fresh = () => { const c = document.createElement('canvas'); [c.width, c.height] = this.size; return { c, ctx: c.getContext('2d') }; };
    const q = this.kept.length < PICTURES ? fresh() : this.kept.shift();
    this.shoot(q.ctx);
    q.t = t;
    this.kept.push(q);
    this.many.offer(q.c);
    this.wait += Math.max(-4, Math.min(4, Math.min(160, this.many.late) - this.wait));
    let show = this.kept[0];
    for (const p of this.kept) if (p.t <= t - this.wait + 1) show = p;
    this.ctx.drawImage(show.c, 0, 0);
    this.mirror.turn++;
    const alone = this.pose && !this.many.kinds.pose;    // a phone: one body only, found here
    if (alone) this.poseResults = this.pose.detectForVideo(this.mirror, t);
    if (this.segmenter) this.person(t);
    return !!(alone || this.segmenter);
  }

  // The camera picture, filling the frame like the plugin does at 1280 x 720: cropped to 16:9, then mirrored.
  shoot(ctx) {
    const v = this.video, [w, h] = this.size, s = Math.max(w / v.videoWidth, h / v.videoHeight), dw = v.videoWidth * s, dh = v.videoHeight * s;
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.restore();
  }

  // MediaPipe steadies a face only when it looks for one, so with several the small trembling is taken out here.
  steady(r) {
    const old = this.faceResults.faceLandmarks || [], place = l => [l[1].x, l[1].y];
    r.faceLandmarks = r.faceLandmarks.map(l => {
      const [x, y] = place(l), size = Math.hypot(l[10].x - l[152].x, l[10].y - l[152].y), was = old.find(o => Math.hypot(place(o)[0] - x, place(o)[1] - y) < size * 0.5);
      if (!was) return l;
      const k = Math.min(1, 0.4 + Math.hypot(place(was)[0] - x, place(was)[1] - y) / (size * 0.05));
      return l.map((p, i) => ({ x: was[i].x + (p.x - was[i].x) * k, y: was[i].y + (p.y - was[i].y) * k, z: was[i].z + (p.z - was[i].z) * k }));
    });
    return r;
  }

  // Makes the lists the toys read, everybody in them with a number that stays the same (id):
  // hands: { landmarks: [{x, y, z} x 21], world, hand: 'Left' | 'Right', gesture, score, id }
  // faces: { landmarks (478), shapes (the blendshapes by name: eyeBlinkLeft, mouthPucker...), matrix, id }
  // bodies: { landmarks (33), world, id }
  know() {
    const g = this.gestureResults || {}, f = this.faceResults || {}, p = this.poseResults || {};
    const whole = (list, n) => (list || []).map((l, i) => [l, i]).filter(q => q[0].length >= n), ids = (kind, list) => this.same[kind].number(list.map(q => q[0]));
    const hd = g.handedness || g.handednesses || [], gs = g.gestures || [];
    const hands = whole(g.landmarks, 21), hn = ids('hands', hands), faces = whole(f.faceLandmarks, 468), fn = ids('face', faces), bodies = whole(p.landmarks, 33), bn = ids('pose', bodies);
    const first = q => (q || [])[0] || {};
    this.hands = hands.map(([landmarks, i], k) => ({ landmarks, world: (g.worldLandmarks || [])[i] || [], hand: first(hd[i]).categoryName || '',
      gesture: first(gs[i]).categoryName || 'None', score: first(gs[i]).score || 0, id: hn[k] }));
    this.faces = faces.map(([landmarks, i], k) => {
      const shapes = {};
      for (const c of ((f.faceBlendshapes || [])[i] || {}).categories || []) shapes[c.categoryName] = c.score;
      return { landmarks, shapes, matrix: (f.facialTransformationMatrixes || [])[i], id: fn[k] };
    });
    this.bodies = bodies.map(([landmarks, i], k) => ({ landmarks, world: (p.worldLandmarks || [])[i], id: bn[k] }));
  }

  // the first face and the first body, or null
  get faceInfo() { return this.faces[0] || null; }
  get body() { return this.bodies[0] || null; }
}
