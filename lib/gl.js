// A small WebGL2 layer that runs the shaders of the TouchDesigner versions with few changes.
// GLSL TOP shaders get sTD2DInputs[], uTDOutputInfo, vUV and TDOutputSwizzle; GLSL MAT shaders get P, N, uv[0], Cd,
// TDPos(), TDDeform(), TDWorldToProj(), TDInstanceID(), uTDMats[] and TDCheckDiscard().
// Textures keep TouchDesigner's convention: uv (0, 0) is the bottom left corner, row 0 of a data texture is the bottom.

import { get, getText } from './net.js';
import { unpack } from './pack.js';

export function createGL(canvas, { alpha = false, antialias = true } = {}) {
  const gl = canvas.getContext('webgl2', { alpha, antialias, premultipliedAlpha: true, preserveDrawingBuffer: false });
  if (!gl) throw new Error('This browser has no WebGL2.');
  gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('EXT_color_buffer_half_float');
  gl.getExtension('OES_texture_float_linear');
  gl.getExtension('EXT_float_blend');
  const tri = gl.createVertexArray();
  gl._tri = tri;
  gl._targets = [];
  gl._full = [canvas.width, canvas.height];
  return gl;
}

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp sampler3D;
`;

const MATS = `struct TDMatrix { mat4 world; mat4 worldInverse; mat4 worldCam; mat4 worldCamInverse; mat4 cam; mat4 camInverse;
  mat4 camProj; mat4 proj; mat4 projInverse; mat4 worldCamProj; mat4 worldCamProjInverse; mat3 worldForNormals;
  mat3 camForNormals; mat3 worldCamForNormals; };
uniform TDMatrix uTDMats[1];
int TDCameraIndex() { return 0; }
`;

const TOP_VERTEX = HEAD + `out vec3 vUV;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUV = vec3(p, 0.0);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

function topPrelude(src) {
  let n = 0;
  for (const m of src.matchAll(/sTD2DInputs\[(\d+)\]/g)) n = Math.max(n, +m[1] + 1);
  let s = HEAD + `in vec3 vUV;
struct TDTexInfo { vec4 res; vec4 depth; };
uniform TDTexInfo uTDOutputInfo;
vec4 TDOutputSwizzle(vec4 c) { return c; }
vec4 TDDither(vec4 c) { return c; }
`;
  if (/\buTDPass\b/.test(src)) s += 'uniform int uTDPass;\n';
  if (n) s += `uniform sampler2D sTD2DInputs[${n}];\nuniform TDTexInfo uTD2DInfos[${n}];\n`;
  return s;
}

const MAT_VERTEX_HEAD = HEAD + MATS + `in vec3 P;
in vec3 N;
in vec3 aUV0;
in vec4 Cd;
vec3 TDPos() { return P; }
vec3 TDNormal() { return N; }
int TDInstanceID() { return gl_InstanceID; }
vec3 TDTexCoord(int i) { return aUV0; }
#ifdef TD_INSTANCING
uniform sampler2D sTDInstance;   // one column an instance: row 0 translate, 1 rotate (degrees, x then y then z), 2 scale, 3 colour
vec4 TDInstanceRow(int r) { return texelFetch(sTDInstance, ivec2(gl_InstanceID, r), 0); }
mat3 TDInstanceRot() {
  vec3 r = radians(TDInstanceRow(1).xyz);
  float cx = cos(r.x), sx = sin(r.x), cy = cos(r.y), sy = sin(r.y), cz = cos(r.z), sz = sin(r.z);
  mat3 X = mat3(1.0, 0.0, 0.0, 0.0, cx, sx, 0.0, -sx, cx);
  mat3 Y = mat3(cy, 0.0, -sy, 0.0, 1.0, 0.0, sy, 0.0, cy);
  mat3 Z = mat3(cz, sz, 0.0, -sz, cz, 0.0, 0.0, 0.0, 1.0);
  return Z * Y * X;
}
vec4 TDInstanceLocal(vec4 p) { return vec4(TDInstanceRot() * (p.xyz * TDInstanceRow(2).xyz) + TDInstanceRow(0).xyz * p.w, p.w); }
vec4 TDDeform(vec3 p) { return uTDMats[0].world * TDInstanceLocal(vec4(p, 1.0)); }
vec4 TDDeform(vec4 p) { return uTDMats[0].world * TDInstanceLocal(p); }
vec3 TDDeformNorm(vec3 n) { return normalize(uTDMats[0].worldForNormals * (TDInstanceRot() * (n / TDInstanceRow(2).xyz))); }
vec4 TDInstanceColor(vec4 c) { return TDInstanceRow(3); }
#else
vec4 TDDeform(vec3 p) { return uTDMats[0].world * vec4(p, 1.0); }
vec4 TDDeform(vec4 p) { return uTDMats[0].world * p; }
vec3 TDDeformNorm(vec3 n) { return normalize(uTDMats[0].worldForNormals * n); }
vec4 TDInstanceColor(vec4 c) { return c; }
#endif
vec4 TDWorldToProj(vec4 p) { return uTDMats[0].camProj * p; }
vec4 TDWorldToProj(vec3 p) { return uTDMats[0].camProj * vec4(p, 1.0); }
`;

const MAT_PIXEL_HEAD = HEAD + MATS + `void TDCheckDiscard() {}
vec4 TDOutputSwizzle(vec4 c) { return c; }
vec4 TDDither(vec4 c) { return c; }
`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    const lines = src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n');
    console.error(log + '\n' + lines);
    throw new Error('Shader error: ' + log);
  }
  return sh;
}

function link(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  ['P', 'N', 'aUV0', 'Cd'].forEach((a, i) => gl.bindAttribLocation(p, i, a));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link error: ' + gl.getProgramInfoLog(p));
  const uniforms = {};
  const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(p, i);
    const name = info.name.replace(/\[0\]$/, '');
    uniforms[name] = { loc: gl.getUniformLocation(p, info.name), type: info.type, size: info.size };
  }
  return { gl, prog: p, uniforms };
}

// A GLSL TOP: a pixel shader drawn over the whole output.
export function topShader(gl, pixel) {
  const p = link(gl, TOP_VERTEX, topPrelude(pixel) + pixel.replace(/^\s*#version.*$/m, ''));
  p.kind = 'top';
  return p;
}

// WebGL's GLSL ES 3.00 has no in / out blocks: "out Vert { vec3 world; float span; } oVert;" becomes
// "out vec3 Vert_world; out float Vert_span;" and oVert.world becomes Vert_world (the same in the pixel shader).
function unblock(src) {
  const inst = {};
  src = src.replace(/\b(in|out)\s+(\w+)\s*\{([^}]*)\}\s*(\w+)\s*;/g, (all, dir, block, body, name) => {
    inst[name] = block;
    const decl = [];
    for (const d of body.split(';').map(x => x.trim()).filter(Boolean)) {
      const m = d.replace(/^centroid\s+/, '').match(/^((?:flat\s+)?\w+)\s+(.+)$/), mid = /^centroid\s/.test(d) ? 'centroid ' : '';
      const flat = /^(int|uint|ivec|uvec)/.test(m[1]) ? 'flat ' : '';
      for (const f of m[2].split(',').map(x => x.trim())) decl.push(`${flat}${mid}${dir} ${m[1]} ${block}_${f};`);
    }
    return decl.join(' ');
  });
  for (const [name, block] of Object.entries(inst)) src = src.replace(new RegExp(`\\b${name}\\.(\\w+)`, 'g'), `${block}_$1`);
  return src;
}

// A GLSL MAT: vertex and pixel shader for geometry. colorBuffers: how many colour buffers the render has
// (TD_NUM_COLOR_BUFFERS); instancing: place each copy from a data texture (sTDInstance), like a Geometry COMP's instancing.
export function matShader(gl, vertex, pixel, { colorBuffers = 1, instancing = false } = {}) {
  const v = unblock(vertex.replace(/\buv\[0\]/g, 'aUV0'));
  pixel = unblock(pixel);
  const vd = (instancing ? '#define TD_INSTANCING\n' : '');
  const pd = `#define TD_NUM_COLOR_BUFFERS ${colorBuffers}\n`;
  const vh = MAT_VERTEX_HEAD.replace('precision highp float;', 'precision highp float;\n' + vd);
  const p = link(gl, vh + v, MAT_PIXEL_HEAD + pd + pixel);
  p.kind = 'mat';
  return p;
}

// Plain shaders (no TouchDesigner names added).
export function rawShader(gl, vertex, pixel) {
  return link(gl, HEAD + vertex, HEAD + pixel);
}

const SAMPLERS = new Set([0x8B5E, 0x8DC1, 0x8B5F, 0x8B60, 0x8DCA, 0x8DCF, 0x8DD2, 0x8DD7]);

// Set uniforms by name. Numbers, arrays, typed arrays and textures (from texture() / target()).
export function setUniforms(p, values, unitStart = 0) {
  const gl = p.gl;
  let unit = unitStart;
  for (const [name, v] of Object.entries(values)) {
    const u = p.uniforms[name];
    if (!u || v === undefined || v === null) continue;
    if (SAMPLERS.has(u.type)) {
      const list = Array.isArray(v) ? v : [v];
      const units = [];
      for (const t of list) {
        const tex = t.tex || t;
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(tex.target || gl.TEXTURE_2D, tex.handle);
        units.push(unit++);
      }
      gl.uniform1iv(u.loc, units);
      continue;
    }
    const a = typeof v === 'number' ? [v] : (typeof v === 'boolean' ? [v ? 1 : 0] : v);
    switch (u.type) {
      case gl.FLOAT: gl.uniform1fv(u.loc, a); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, a); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, a); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, a); break;
      case gl.INT: case gl.BOOL: gl.uniform1iv(u.loc, a.map(x => Math.round(x))); break;
      case gl.INT_VEC2: gl.uniform2iv(u.loc, a); break;
      case gl.INT_VEC3: gl.uniform3iv(u.loc, a); break;
      case gl.INT_VEC4: gl.uniform4iv(u.loc, a); break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, a); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, a); break;
      default: break;
    }
  }
  return unit;
}

const FORMATS = {
  rgba8: ['RGBA8', 'RGBA', 'UNSIGNED_BYTE'],
  rgba16f: ['RGBA16F', 'RGBA', 'HALF_FLOAT'],
  rgba32f: ['RGBA32F', 'RGBA', 'FLOAT'],
  r32f: ['R32F', 'RED', 'FLOAT'],
  rg32f: ['RG32F', 'RG', 'FLOAT'],
  r8: ['R8', 'RED', 'UNSIGNED_BYTE'],
};

function params(gl, target, { filter = 'linear', wrap = 'clamp' } = {}) {
  const mip = filter === 'mipmap';
  const f = filter === 'nearest' ? gl.NEAREST : gl.LINEAR;
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : f);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, f);
  const w = wrap === 'repeat' ? gl.REPEAT : wrap === 'mirror' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, w);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, w);
  if (mip) {
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(target, ext.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }
}

// A texture: from size and data (typed array, bottom row first), or from an image / canvas / video.
export function texture(gl, { w, h, data = null, source = null, format = 'rgba8', filter = 'linear', wrap = 'clamp', flipY = true, premult = false } = {}) {
  const t = { gl, handle: gl.createTexture(), target: gl.TEXTURE_2D, format, filter, wrap, flipY, premult };
  gl.bindTexture(gl.TEXTURE_2D, t.handle);
  params(gl, gl.TEXTURE_2D, { filter, wrap });
  if (source) upload(t, source);
  else {
    t.w = w; t.h = h;
    const [i, f, ty] = FORMATS[format];
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl[i], w, h, 0, gl[f], gl[ty], data);
    if (filter === 'mipmap' && data) gl.generateMipmap(gl.TEXTURE_2D);
  }
  return t;
}

// Replace a texture's picture (a video frame, a canvas, or a typed array of the same size).
export function upload(t, source) {
  const gl = t.gl;
  if (source.turn !== undefined) {                       // the camera picture: only when it is a new one
    if (t.turn === source.turn && t.from === source) return;
    t.turn = source.turn; t.from = source;
  }
  gl.bindTexture(gl.TEXTURE_2D, t.handle);
  if (ArrayBuffer.isView(source)) {
    const [, f, ty] = FORMATS[t.format];
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, t.w, t.h, gl[f], gl[ty], source);
  } else {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, t.flipY);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, t.premult);
    const w = source.videoWidth || source.naturalWidth || source.width;
    const h = source.videoHeight || source.naturalHeight || source.height;
    if (t.w === w && t.h === h) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    t.w = w; t.h = h;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }
  if (t.filter === 'mipmap') gl.generateMipmap(gl.TEXTURE_2D);
}

const KINDS = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export async function loadImage(url) {
  const src = URL.createObjectURL(new Blob([await get(url)], { type: KINDS[url.split('.').pop()] }));
  try {
    return await new Promise((ok, fail) => {
      const im = new Image();
      im.onload = () => ok(im);
      im.onerror = () => fail(new Error('Could not read ' + url));
      im.src = src;
    });
  } finally { setTimeout(() => URL.revokeObjectURL(src), 60000); }
}

// A picture file, premultiplied by its alpha like a Movie File In TOP does with a PNG (the shaders expect that).
export async function imageTexture(gl, url, opts = {}) {
  return texture(gl, { source: await loadImage(url), premult: true, ...opts });
}

// A render target (like a TOP's output): a framebuffer with one texture, and a depth buffer when asked.
// buffers: colour buffers (like a Render TOP's Color Buffers); the extra ones are out.extra[0..], each usable as a texture.
export function target(gl, w, h, { format = 'rgba8', filter = 'linear', wrap = 'clamp', depth = false, msaa = 0, buffers = 1 } = {}) {
  const samples = Math.min(msaa, gl.getParameter(gl.MAX_SAMPLES)), kind = gl[FORMATS[format][0]];
  const looks = Array.from({ length: buffers }, () => texture(gl, { w, h, format, filter, wrap }));
  const all = looks.map((_, i) => gl.COLOR_ATTACHMENT0 + i);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  looks.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, all[i], gl.TEXTURE_2D, t.handle, 0));
  if (buffers > 1) gl.drawBuffers(all);
  const stores = [];                                       // render buffers: [handle, format]
  const store = (at, what) => {
    const r = gl.createRenderbuffer();
    stores.push([r, what]);
    size(r, what, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r);
  };
  const size = (r, what, w, h) => {
    gl.bindRenderbuffer(gl.RENDERBUFFER, r);
    if (msaa) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, what, w, h);
    else gl.renderbufferStorage(gl.RENDERBUFFER, what, w, h);
  };
  const out = { gl, fb, tex: looks[0], w, h, handle: looks[0].handle, target: gl.TEXTURE_2D,
    full: [w, h],                                          // the size the shaders count in; w and h get smaller on a slow computer
    extra: looks.slice(1).map(t => ({ gl, tex: t, w, h, full: [w, h], handle: t.handle, target: gl.TEXTURE_2D })) };
  if (msaa) {                                              // draw into a multisampled buffer, then resolve into the texture (like antialias 4x on a Render TOP)
    out.msaaFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.msaaFb);
    for (const at of all) store(at, kind);
    if (buffers > 1) gl.drawBuffers(all);
  }
  if (depth) store(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  // another size for the same target; what was in it is gone
  out.resize = (w, h) => {
    const [i, f, ty] = FORMATS[format];
    for (const t of looks) {
      t.w = w; t.h = h;
      gl.bindTexture(gl.TEXTURE_2D, t.handle);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl[i], w, h, 0, gl[f], gl[ty], null);
    }
    for (const [r, what] of stores) size(r, what, w, h);
    for (const t of [out, ...out.extra]) { t.w = w; t.h = h; }
  };
  gl._targets.push(out);
  return out;
}

// Draw the large pictures (the canvas, and every target nearly as wide) smaller or in full again, for slow computers.
export function drawSize(gl, canvas, full, k) {
  canvas.width = Math.round(full[0] * k);
  canvas.height = Math.round(full[1] * k);
  for (const t of gl._targets) if (t.full[0] >= 900) t.resize(Math.round(t.full[0] * k), Math.round(t.full[1] * k));
}

// Start drawing into a target (null = the canvas). Clears with the colour given.
export function begin(gl, t, clear = [0, 0, 0, 0]) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t ? (t.msaaFb || t.fb) : null);
  const w = t ? t.w : gl.drawingBufferWidth, h = t ? t.h : gl.drawingBufferHeight;
  gl.viewport(0, 0, w, h);
  gl._screen = [w, h];
  if (clear) {
    gl.clearColor(...clear);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
}

// Finish a multisampled target: copy it into its texture.
export function end(gl, t) {
  if (t && t.msaaFb) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.msaaFb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, t.fb);
    const n = 1 + t.extra.length;
    if (n === 1) gl.blitFramebuffer(0, 0, t.w, t.h, 0, 0, t.w, t.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    else {                                                        // one colour buffer after the other
      const all = Array.from({ length: n }, (_, k) => gl.COLOR_ATTACHMENT0 + k);
      for (const at of all) {
        gl.readBuffer(at);
        gl.drawBuffers(all.map(x => (x === at ? x : gl.NONE)).slice(0, at - gl.COLOR_ATTACHMENT0 + 1));
        gl.blitFramebuffer(0, 0, t.w, t.h, 0, 0, t.w, t.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
      gl.drawBuffers(all);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  if (t && t.tex.filter === 'mipmap') {
    for (const x of [t, ...(t.extra || [])]) {
      gl.bindTexture(gl.TEXTURE_2D, x.handle);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
  }
}

export function blending(gl, mode) {
  if (!mode) { gl.disable(gl.BLEND); return; }
  gl.enable(gl.BLEND);
  if (mode === 'premult') gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  else if (mode === 'alpha') gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  else if (mode === 'add') gl.blendFunc(gl.ONE, gl.ONE);
}

// Run a GLSL TOP: inputs are textures or targets (sTD2DInputs[0..]), out is a target (null = canvas).
export function pass(p, out, inputs = [], uniforms = {}, { blend = null, clear = [0, 0, 0, 0] } = {}) {
  const gl = p.gl;
  begin(gl, out, clear);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  blending(gl, blend);
  gl.useProgram(p.prog);
  const [w, h] = out ? out.full : gl._full;
  const u = { ...uniforms, 'uTDOutputInfo.res': [1 / w, 1 / h, w, h] };
  if (inputs.length) {
    u.sTD2DInputs = inputs;
    inputs.forEach((t, i) => { const [w, h] = t.full || [t.w, t.h]; u[`uTD2DInfos[${i}].res`] = [1 / w, 1 / h, w, h]; });
  }
  setUniforms(p, u);
  gl.bindVertexArray(gl._tri);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  end(gl, out);
}

// Geometry: P (xyz), N (xyz), uv (2 or 3 per point), Cd (rgba), index (triangles). Returns a mesh to draw.
export function mesh(gl, { P, N = null, uv = null, Cd = null, index = null, mode = 'triangles' }) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const n = P.length / 3;
  const put = (loc, data, size) => {
    if (!data) return;
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data instanceof Float32Array ? data : new Float32Array(data), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  };
  put(0, P, 3);
  put(1, N, 3);
  if (uv) put(2, uv, uv.length / n >= 3 ? 3 : 2);
  put(3, Cd, 4);
  if (!Cd) gl.vertexAttrib4f(3, 1, 1, 1, 1);
  let count = n, type = null;
  if (index) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b);
    const ix = index instanceof Uint32Array ? index : new Uint32Array(index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
    count = ix.length; type = gl.UNSIGNED_INT;
  }
  gl.bindVertexArray(null);
  return { gl, vao, count, type, mode: { triangles: gl.TRIANGLES, lines: gl.LINES, points: gl.POINTS, strip: gl.TRIANGLE_STRIP }[mode] };
}

// A flat square from -0.5 to 0.5 in x and y, facing +z (like a Rectangle SOP), uv 0..1.
export function rectangle(gl, w = 1, h = 1) {
  return mesh(gl, {
    P: [-w / 2, -h / 2, 0, w / 2, -h / 2, 0, w / 2, h / 2, 0, -w / 2, h / 2, 0],
    N: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    uv: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
    index: [0, 1, 2, 0, 2, 3],
  });
}

// Draw a mesh with a MAT shader. cam = { view, proj, pos }, world = mat4, instances = count.
export function draw(p, m, { cam, world = mat4.identity(), uniforms = {}, instances = 1, blend = null, depthTest = true,
  depthWrite = true, cull = null } = {}) {
  const gl = p.gl;
  gl.useProgram(p.prog);
  if (depthTest) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.depthMask(depthWrite);
  if (cull) { gl.enable(gl.CULL_FACE); gl.cullFace(cull === 'front' ? gl.FRONT : gl.BACK); } else gl.disable(gl.CULL_FACE);
  blending(gl, blend);
  const worldCam = mat4.mul(cam.view, world);
  const u = {
    'uTDMats[0].world': world,
    'uTDMats[0].worldInverse': mat4.invert(world),
    'uTDMats[0].worldCam': worldCam,
    'uTDMats[0].worldCamInverse': mat4.invert(worldCam),
    'uTDMats[0].cam': cam.view,
    'uTDMats[0].camInverse': mat4.invert(cam.view),
    'uTDMats[0].camProj': mat4.mul(cam.proj, cam.view),
    'uTDMats[0].proj': cam.proj,
    'uTDMats[0].projInverse': mat4.invert(cam.proj),
    'uTDMats[0].worldCamProj': mat4.mul(cam.proj, worldCam),
    'uTDMats[0].worldCamProjInverse': mat4.invert(mat4.mul(cam.proj, worldCam)),
    'uTDMats[0].worldForNormals': mat4.normal(world),
    'uTDMats[0].camForNormals': mat4.normal(cam.view),
    'uTDMats[0].worldCamForNormals': mat4.normal(worldCam),
    uScreen: gl._screen,                                 // the size in pixels of what is drawn into
    ...uniforms,
  };
  setUniforms(p, u);
  gl.bindVertexArray(m.vao);
  if (m.type) gl.drawElementsInstanced(m.mode, m.count, m.type, 0, instances);
  else gl.drawArraysInstanced(m.mode, 0, m.count, instances);
  gl.bindVertexArray(null);
  gl.depthMask(true);
}

// Column major 4 x 4 matrices, like OpenGL.
export const mat4 = {
  identity: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  },
  invert(m) {
    const o = new Float32Array(16);
    const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return mat4.identity();
    det = 1 / det;
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  },
  // the 3 x 3 matrix that turns normals (inverse transpose of the upper 3 x 3)
  normal(m) {
    const i = mat4.invert(m);
    return new Float32Array([i[0], i[4], i[8], i[1], i[5], i[9], i[2], i[6], i[10]]);
  },
  translate: (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]),
  scale: (x, y = x, z = x) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]),
  rotX(d) { const r = d * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); },
  rotY(d) { const r = d * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); },
  rotZ(d) { const r = d * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
  // like a COMP's transform: scale, then rotate (order given, default xyz like TouchDesigner's rxyz), then translate
  trs({ t = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], order = 'xyz' } = {}) {
    let m = mat4.scale(...(typeof s === 'number' ? [s, s, s] : s));
    for (const ax of order) m = mat4.mul(ax === 'x' ? mat4.rotX(r[0]) : ax === 'y' ? mat4.rotY(r[1]) : mat4.rotZ(r[2]), m);
    return mat4.mul(mat4.translate(...t), m);
  },
  perspective(fovYDeg, aspect, near, far) {
    const f = 1 / Math.tan(fovYDeg * Math.PI / 360), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  },
  ortho(l, r, b, t, n, f) {
    return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0,
      -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]);
  },
  lookAt(eye, at, up = [0, 1, 0]) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  },
};

// Camera from a COMP transform (translate, rotate xyz) like a Camera COMP; fov is vertical, in degrees.
export function camera({ t = [0, 0, 10], r = [0, 0, 0], order = 'xyz', fov = 45, aspect = 16 / 9, near = 0.1, far = 1000,
  ortho = null } = {}) {
  const world = mat4.trs({ t, r, order });
  const view = mat4.invert(world);
  const proj = ortho ? mat4.ortho(-ortho * aspect / 2, ortho * aspect / 2, -ortho / 2, ortho / 2, near, far)
    : mat4.perspective(fov, aspect, near, far);
  return { view, proj, pos: t, world };
}

// Wavefront OBJ (v, vt, vn, f) as flat arrays for mesh().
export async function loadOBJ(url) {
  const text = await getText(url);
  const v = [], vt = [], vn = [];
  const P = [], N = [], UV = [];
  for (const line of text.split('\n')) {
    const s = line.trim().split(/\s+/);
    if (s[0] === 'v') v.push([+s[1], +s[2], +s[3]]);
    else if (s[0] === 'vt') vt.push([+s[1], +s[2], +(s[3] || 0)]);
    else if (s[0] === 'vn') vn.push([+s[1], +s[2], +s[3]]);
    else if (s[0] === 'f') {
      const corners = s.slice(1).map(c => c.split('/').map(x => (x ? parseInt(x, 10) : 0)));
      const fix = (i, n) => (i < 0 ? n + i : i - 1);
      for (let k = 1; k + 1 < corners.length; k++) {
        for (const c of [corners[0], corners[k], corners[k + 1]]) {
          P.push(...v[fix(c[0], v.length)]);
          UV.push(...(c[1] ? vt[fix(c[1], vt.length)] : [0, 0, 0]));
          N.push(...(c[2] ? vn[fix(c[2], vn.length)] : [0, 1, 0]));
        }
      }
    }
  }
  return { P: new Float32Array(P), N: new Float32Array(N), uv: new Float32Array(UV) };
}

// A mesh file: P, N, uv (3 numbers a point each) and index, packed small (pack.js), or as obj2bin.py writes it: uint32 point
// count, uint32 index count, float32 P, N, uv, uint32 index.
export async function loadMesh(url) {
  const b = await get(url);
  const small = unpack(b);
  if (small) return small;
  const [n, m] = new Uint32Array(b, 0, 2);
  const f = new Float32Array(b, 8, n * 9);
  return { P: f.subarray(0, n * 3), N: f.subarray(n * 3, n * 6), uv: f.subarray(n * 6, n * 9), index: new Uint32Array(b, 8 + n * 36, m) };
}

// A file with other packed numbers: { name: typed array }.
export const loadPack = async url => unpack(await get(url));

export async function loadJSON(url) {
  return JSON.parse(await getText(url));
}

// Little helpers used by the ported Python code.
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// A Blur TOP: shrink by 2 (pre shrink), then a Gaussian blur across and down. size is the filter width in pixels of
// the shrunk picture, like the Blur TOP's Filter Size.
const BLUR_PIXEL = `uniform vec2 uDir;
uniform float uSigma;
out vec4 fragColor;
void main() {
  vec2 px = uDir * uTD2DInfos[0].res.xy;
  vec4 s = vec4(0.0);
  float n = 0.0;
  for (int i = -32; i <= 32; i++) {
    float f = float(i);
    if (abs(f) > uSigma * 3.0) continue;
    float w = exp(-f * f / (2.0 * uSigma * uSigma));
    s += texture(sTD2DInputs[0], vUV.st + px * f) * w;
    n += w;
  }
  fragColor = s / n;
}
`;
const COPY_PIXEL = `out vec4 fragColor;
void main() { fragColor = texture(sTD2DInputs[0], vUV.st); }
`;

export function makeBlur(gl, w, h, { preshrink = 1, format = 'rgba8' } = {}) {
  const s = 2 ** preshrink;
  const bw = Math.max(1, Math.round(w / s)), bh = Math.max(1, Math.round(h / s));
  const prog = topShader(gl, BLUR_PIXEL);
  const copy = topShader(gl, COPY_PIXEL);
  const small = target(gl, bw, bh, { format });
  const a = target(gl, bw, bh, { format });
  const out = target(gl, bw, bh, { format });
  return {
    out,
    run(src, size) {
      const sigma = Math.max(0.5, size / 3);
      pass(copy, small, [src]);
      pass(prog, a, [small], { uDir: [1, 0], uSigma: sigma });
      pass(prog, out, [a], { uDir: [0, 1], uSigma: sigma });
      return out;
    },
  };
}

// Random helpers matching numpy's: normal (Box-Muller) and Poisson (Knuth).
export function normal() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export function poisson(lam) {
  const L = Math.exp(-lam);
  let k = 0, p = 1;
  do { k++; p *= Math.random(); } while (p > L);
  return k - 1;
}
export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
