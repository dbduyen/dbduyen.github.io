// Camera and MediaPipe tracking shared by every piece.
// Works like the MediaPipe plugin used in the TouchDesigner versions: the camera picture is mirrored (like a mirror)
// and hands, face and body are found on the mirrored picture, so x runs from 0 (left of the screen) to 1 (right),
// y from 0 (top) to 1 (bottom), and "Left" / "Right" name the person's own hands.
import { get } from './net.js';
import { FilesetResolver, GestureRecognizer, FaceLandmarker, PoseLandmarker, ImageSegmenter } from './mediapipe/vision_bundle.mjs';

const BASE = new URL('./mediapipe/', import.meta.url).href;

export class Tracker {
  constructor({ hands = true, face = false, pose = false, person = false, numHands = 2, handsEvery = 1, width = 1280, height = 720, handConf = 0.5, poseConf = 0.5 } = {}) {
    this.want = { hands, face, pose, person };             // person: which pixels are you (personMask)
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
  }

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
    URL.revokeObjectURL(files.wasmLoaderPath);
    URL.revokeObjectURL(files.wasmBinaryPath);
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
    if (this.segmenter) {
      this.smallCtx.drawImage(this.mirror, 0, 0, this.small.width, this.small.height);
      this.segmenter.segmentForVideo(this.small, t, r => {
        const m = r.confidenceMasks[r.confidenceMasks.length - 1];
        this.personMask = { w: m.width, h: m.height, data: Float32Array.from(m.getAsFloat32Array()) };
      });
    }
  }

  // Call once per drawn frame. Tracks only when the camera has a new picture (the camera runs at about 30 fps).
  update() {
    if (this.remote) {
      const r = this.remote;
      if (r.gestureResults) this.gestureResults = r.gestureResults;
      if (r.faceResults) this.faceResults = r.faceResults;
      if (r.poseResults) this.poseResults = r.poseResults;
      if (r.personMask) this.personMask = r.personMask;
      this.frame++;
      this.mirror.turn++;
      return true;
    }
    const v = this.video;
    if (!this.ready || v.readyState < 2 || v.currentTime === this.lastTime) return false;
    this.lastTime = v.currentTime;
    if (++this.passed % this.every) return false;
    const [w, h] = this.size;
    // fill the frame like the plugin does at 1280 x 720: crop the camera picture to 16:9, then mirror it
    const vw = v.videoWidth, vh = v.videoHeight;
    const s = Math.max(w / vw, h / vh);
    const dw = vw * s, dh = vh * s;
    this.ctx.save();
    this.ctx.translate(w, 0);
    this.ctx.scale(-1, 1);
    this.ctx.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh);
    this.ctx.restore();
    this.mirror.turn++;
    this.look(performance.now());
    this.frame++;
    return true;
  }

  // Hands as a simple list: { landmarks: [{x, y, z} x 21], world, hand: 'Left' | 'Right', gesture, score }
  get hands() {
    const g = this.gestureResults || {};
    const lm = g.landmarks || [];
    const hd = g.handedness || g.handednesses || [];
    const gs = g.gestures || [];
    return lm.map((l, i) => ({
      landmarks: l,
      world: (g.worldLandmarks || [])[i] || [],
      hand: ((hd[i] || [])[0] || {}).categoryName || '',
      gesture: ((gs[i] || [])[0] || {}).categoryName || 'None',
      score: ((gs[i] || [])[0] || {}).score || 0,
    }));
  }

  // The face: 478 points and the blendshapes by name (eyeBlinkLeft, mouthPucker...), or null when no face is seen.
  get faceInfo() {
    const f = this.faceResults || {};
    if (!f.faceLandmarks || !f.faceLandmarks.length) return null;
    const shapes = {};
    for (const c of ((f.faceBlendshapes || [])[0] || {}).categories || []) shapes[c.categoryName] = c.score;
    return { landmarks: f.faceLandmarks[0], shapes, matrix: (f.facialTransformationMatrixes || [])[0] };
  }

  get body() {
    const p = this.poseResults || {};
    return p.landmarks && p.landmarks.length ? { landmarks: p.landmarks[0], world: (p.worldLandmarks || [])[0] } : null;
  }
}
