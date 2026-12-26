// The shaders, as in the TouchDesigner version.

export const WATER = `// The surface of the water: r is its height now, g its height one step ago (wave equation, three steps a frame). Fingers and
// flowers push on it: "touches" holds where (x, z), how wide and how hard.
uniform vec4 uCount;                     // x how many touches
out vec4 fragColor;
const float DOWN = 0.872665;             // looking down by 50 degrees
const float FAR = 17.4;                  // how far the middle of the water is
const float WIDE = 0.287;                // half of the picture's width at distance 1
const vec4 POND = vec4(-6.4, -4.7, 12.8, 8.5);      // the piece of water that is calculated: left, far edge, width, depth
vec3 eye() { return vec3(0.0, sin(DOWN), cos(DOWN)) * FAR; }
// the ray through a place in the picture (0..1)
vec3 ray(vec2 uv) {
	vec2 p = (uv * 2.0 - 1.0) * WIDE * vec2(1.0, 0.5625);
	return normalize(vec3(0.0, -sin(DOWN), -cos(DOWN)) + vec3(1.0, 0.0, 0.0) * p.x + vec3(0.0, cos(DOWN), -sin(DOWN)) * p.y);
}
vec2 pond(vec2 xz) { return (xz - POND.xy) / POND.zw; }

float h(ivec2 p) {
	ivec2 s = textureSize(sTD2DInputs[0], 0);
	return texelFetch(sTD2DInputs[0], clamp(p, ivec2(0), s - 1), 0).r;
}
void main() {
	ivec2 p = ivec2(gl_FragCoord.xy);
	vec2 was = texelFetch(sTD2DInputs[0], p, 0).rg;
	float side = h(p + ivec2(1, 0)) + h(p - ivec2(1, 0)) + h(p + ivec2(0, 1)) + h(p - ivec2(0, 1));
	float corner = h(p + ivec2(1, 1)) + h(p + ivec2(1, -1)) + h(p + ivec2(-1, 1)) + h(p - ivec2(1, 1));
	float bend = (side * 4.0 + corner - 20.0 * was.r) / 6.0;
	float next = 2.0 * was.r - was.g + 0.22 * bend;
	next = mix(next, was.r, 0.0045) * 0.9950;                      // waves grow tired
	if (uTDPass == 0) {
		vec2 at = POND.xy + vUV.st * POND.zw;
		for (int i = 0; i < int(uCount.x + 0.5); i++) {
			vec4 t = texelFetch(sTD2DInputs[1], ivec2(i, 0), 0);
			float r = dot(at - t.xy, at - t.xy) / (t.z * t.z);
			if (r < 9.0) next += t.w * (1.0 - r) * exp(-r);        // as much water up as down
		}
	}
	vec2 e = min(vUV.st, 1.0 - vUV.st) * POND.zw;
	next *= mix(0.94, 1.0, smoothstep(0.0, 0.7, min(e.x, e.y)));    // nothing comes back from the edge
	fragColor = TDOutputSwizzle(vec4(next, was.r, 0.0, 1.0));
}
`;

export const ITEM_VERTEX = `// Flower, leaf and seed head of the same scanned lotus, one instance each. Every point finds its colour in "points" (its uv is its
// own texel). "petals" knows where every point of the flower is when it is closed, so each petal opens for itself: the outer ones
// first, and the tip of a petal always a little later than its foot. A leaf comes up rolled and lies down slowly.
uniform sampler2D sPoints;
uniform sampler2D sItems;                // four rows a kind: x, z, size, turn | height, open, light, own number | lean x, lean z, colour, width | droop, length, 0, seconds
uniform sampler2D sWater;
uniform sampler2D sPetals;               // three blocks: closed place, direction of the petal | closed normal, order (1 = outside) | how far along the petal, its number
uniform vec4 uMirror;                    // x: 1 = the picture of it in the water
out Vert { centroid vec3 world; centroid vec3 nrm; centroid vec3 own; centroid vec3 col; centroid vec4 what; } oVert;
const float DOWN = 0.872665;             // looking down by 50 degrees
const float FAR = 17.4;                  // how far the middle of the water is
const float WIDE = 0.287;                // half of the picture's width at distance 1
const vec4 POND = vec4(-6.4, -4.7, 12.8, 8.5);      // the piece of water that is calculated: left, far edge, width, depth
vec3 eye() { return vec3(0.0, sin(DOWN), cos(DOWN)) * FAR; }
// the ray through a place in the picture (0..1)
vec3 ray(vec2 uv) {
	vec2 p = (uv * 2.0 - 1.0) * WIDE * vec2(1.0, 0.5625);
	return normalize(vec3(0.0, -sin(DOWN), -cos(DOWN)) + vec3(1.0, 0.0, 0.0) * p.x + vec3(0.0, cos(DOWN), -sin(DOWN)) * p.y);
}
vec2 pond(vec2 xz) { return (xz - POND.xy) / POND.zw; }

const float KIND1 = 29943.0, KIND2 = 37837.0;
float chance(float a, float b) { return fract(sin(a * 91.7 + b * 317.3 + 4.1) * 4375.85); }
float soft(float x) { x = clamp(x, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
float tilt(vec2 q) { return atan(q.x, abs(q.y) < 1e-5 ? 1e-5 : q.y); }        // a height of exactly 0 breaks atan and pulls that point out into a line
void roll(inout vec2 p, inout vec2 n, float k) {          // bends a flat thing upward, k = how round; nothing gets longer
	if (abs(k) < 1e-3) return;
	float a = p.x * k, c = cos(a), s = sin(a);
	p = vec2(s / k, (1.0 - c) / k) + p.y * vec2(-s, c);
	n = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
}
void main() {
	vec2 uv = TDTexCoord(0).xy;
	ivec2 tx = ivec2(int(uv.x * 256.0), int((1.0 - uv.y) * 512.0));
	float own = float(tx.y * 256 + tx.x) + 0.5;
	int kind = own < KIND1 ? 0 : own < KIND2 ? 1 : 2;
	int i = TDInstanceID();
	vec4 a = texelFetch(sItems, ivec2(i, kind * 4), 0), b = texelFetch(sItems, ivec2(i, kind * 4 + 1), 0), c = texelFetch(sItems, ivec2(i, kind * 4 + 2), 0), g = texelFetch(sItems, ivec2(i, kind * 4 + 3), 0);
	vec3 p = TDPos(), n = TDNormal();
	vec3 col = texelFetch(sPoints, ivec2(tx.x, 511 - tx.y), 0).rgb;
	float seen = texelFetch(sPoints, ivec2(tx.x, 255 - tx.y), 0).r;
	oVert.own = p;
	float open = b.y;
	if (kind == 0) {
		vec4 shut = texelFetch(sPetals, tx, 0), way = texelFetch(sPetals, tx + ivec2(0, 117), 0);
		vec2 at = texelFetch(sPetals, tx + ivec2(0, 234), 0).xy;
		float o;
		if (at.y < 0.01) {                                         // the middle of the flower
			o = soft(open * 1.5 - 0.35);
			p = mix(shut.xyz, p, o);
		} else {
			float u = at.x, r1 = chance(b.w, at.y), r2 = chance(at.y, b.w), r3 = chance(b.w + 0.37, at.y), r4 = chance(at.y + 0.71, b.w);
			o = soft(open * 1.95 - 0.60 * (1.0 - way.w) - 0.35 * u);
			vec2 d = vec2(cos(shut.w), sin(shut.w)), t = vec2(-d.y, d.x);
			vec3 q0 = vec3(dot(shut.xz, d), shut.y, dot(shut.xz, t)), q1 = vec3(dot(p.xz, d), p.y, dot(p.xz, t));
			float free = smoothstep(0.08, 0.55, u);
			float a0 = tilt(q0.xy), a1 = tilt(q1.xy);
			a1 += free * ((r2 - 0.5) * 0.34 + g.x * u * u);        // no two petals lie the same
			float angle = mix(a0, a1, o) + free * u * 0.014 * sin(g.w * 0.8 + r1 * 6.28 + b.w * 9.0);       // they breathe
			float far = mix(length(q0.xy), length(q1.xy) * mix(1.0, g.y * (0.90 + 0.20 * r3), free), o);
			float side = mix(q0.z, q1.z * mix(1.0, c.w * (0.92 + 0.16 * r4), free), o);
			float turned = free * o * (r1 - 0.5) * 0.50, cs = cos(turned), sn = sin(turned);
			d = vec2(d.x * cs - d.y * sn, d.x * sn + d.y * cs);
			t = vec2(-d.y, d.x);
			p.xz = d * sin(angle) * far + t * side;
			p.y = cos(angle) * far;
			col *= mix(vec3(1.0), vec3(1.0, 0.60, 0.74), clamp(c.z, 0.0, 1.0) * (0.25 + 0.75 * smoothstep(0.05, 0.95, u)));
		}
		n = normalize(mix(way.xyz, n, o) + 1e-4);
		seen = mix(0.55 + 0.25 * at.x, seen, o);
	} else if (kind == 1) {
		float o = open, far = length(p.xz), th = atan(p.z, p.x);
		p.x *= c.w;
		p.y += far * far * 0.020 * sin(3.0 * th + b.w * 20.0) + far * far * 0.012 * sin(5.0 * th - b.w * 31.0 + g.w * 0.5);
		vec2 q = p.zy, m = n.zy;
		roll(q, m, 0.75 * (1.0 - o) + g.x * 0.5);
		p.zy = q; n.zy = m;
		q = p.xy; m = n.xy;
		roll(q, m, 2.15 * (1.0 - o) + g.x);
		p.xy = q; n.xy = m;
		col *= mix(vec3(1.0), c.z > 0.0 ? vec3(0.66, 0.84, 0.78) : vec3(1.06, 1.04, 0.80), abs(c.z));
	} else {
		col = mix(vec3(dot(col, vec3(0.30, 0.59, 0.11))), col, 0.62) * vec3(0.81, 0.90, 0.88);           // as quiet as the leaves, a little paler
		col *= mix(vec3(1.0), c.z > 0.0 ? vec3(0.88, 0.95, 0.90) : vec3(1.03, 1.00, 0.94), abs(c.z));
	}
	// its turn, its size, its place
	float cs = cos(a.w), sn = sin(a.w);
	p.xz = mat2(cs, sn, -sn, cs) * p.xz;
	n.xz = mat2(cs, sn, -sn, cs) * n.xz;
	p *= a.z;
	vec2 w = pond(a.xy);
	float around = a.z * (kind == 2 ? 0.25 : 0.7);
	vec2 q = vec2(around) / POND.zw;
	float hx0 = textureLod(sWater, w - vec2(q.x, 0.0), 0.0).r, hx1 = textureLod(sWater, w + vec2(q.x, 0.0), 0.0).r;
	float hz0 = textureLod(sWater, w - vec2(0.0, q.y), 0.0).r, hz1 = textureLod(sWater, w + vec2(0.0, q.y), 0.0).r;
	vec2 lean = clamp(vec2(hx1 - hx0, hz1 - hz0) / (2.0 * around) * 1.1, -0.2, 0.2) + c.xy;             // it rocks on the waves
	float lift = (hx0 + hx1 + hz0 + hz1) * 0.25;
	if (kind == 1) {
		lift = mix(lift, textureLod(sWater, pond(a.xy + p.xz), 0.0).r, 0.8);        // a leaf bends with the water under it
		lean *= 0.35;
	}
	p.y += dot(p.xz, lean);
	if (kind < 2) p.y = p.y < 0.07 ? 0.07 * exp((p.y - 0.07) / 0.07) : p.y;         // the lowest petals and the edge of a leaf lie on the water
	p.xz -= p.y * lean;
	n = normalize(vec3(n.x - n.y * lean.x, n.y + dot(n.xz, lean), n.z - n.y * lean.y));
	p += vec3(a.x, b.x + lift * 0.8, a.y);
	oVert.world = p;
	oVert.nrm = n;
	oVert.col = col;
	oVert.what = vec4(float(kind), seen, b.z, open);
	if (uMirror.x > 0.5) p.y = -p.y;
	gl_Position = TDWorldToProj(vec4(p, 1.0));
}
`;

export const ITEM_PIXEL = `// The lotus keeps the colours of the scan. Soft light from the sky, light that comes through the thin petals, and a warm light from
// the middle of the flower that grows when it is touched.
uniform sampler2D sWater;
uniform vec4 uMirror;
uniform vec4 uLight;                     // x light of its own, y edge light, z light while it sounds, w through the petals
in Vert { centroid vec3 world; centroid vec3 nrm; centroid vec3 own; centroid vec3 col; centroid vec4 what; } iVert;
layout(location = 0) out vec4 fragColor[TD_NUM_COLOR_BUFFERS];  // 0 the picture, 1 what glows
const float DOWN = 0.872665;             // looking down by 50 degrees
const float FAR = 17.4;                  // how far the middle of the water is
const float WIDE = 0.287;                // half of the picture's width at distance 1
const vec4 POND = vec4(-6.4, -4.7, 12.8, 8.5);      // the piece of water that is calculated: left, far edge, width, depth
vec3 eye() { return vec3(0.0, sin(DOWN), cos(DOWN)) * FAR; }
// the ray through a place in the picture (0..1)
vec3 ray(vec2 uv) {
	vec2 p = (uv * 2.0 - 1.0) * WIDE * vec2(1.0, 0.5625);
	return normalize(vec3(0.0, -sin(DOWN), -cos(DOWN)) + vec3(1.0, 0.0, 0.0) * p.x + vec3(0.0, cos(DOWN), -sin(DOWN)) * p.y);
}
vec2 pond(vec2 xz) { return (xz - POND.xy) / POND.zw; }

void main() {
	TDCheckDiscard();
	vec3 w = iVert.world;
	float up = w.y - textureLod(sWater, pond(w.xz), 0.0).r * 0.8;
	if (up < (uMirror.x > 0.5 ? 0.0 : -1.4)) discard;
	vec3 n = normalize(iVert.nrm), v = normalize(eye() - w);
	if (dot(n, v) < 0.0) n = -n;
	float kind = iVert.what.x, seen = iVert.what.y, sound = iVert.what.z, open = iVert.what.w;
	vec3 sun = normalize(vec3(-0.45, 0.80, -0.55));
	vec3 col = iVert.col;
	vec3 lit = vec3(0.0), glow = vec3(0.0);
	float d = dot(n, sun), f = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 2.5);
	float sky = 0.5 + 0.5 * n.y;
	if (kind < 0.5) {
		col = mix(col, vec3(1.0), 0.10);
		col = pow(col, vec3(0.92));
		float inside = exp(-length(iVert.own) * 1.9) * smoothstep(0.15, 0.9, open);
		float lightin = smoothstep(0.02, 0.62, seen);
		lit = vec3(1.02, 1.0, 0.98) * max(d, 0.0) * 0.62 * lightin + mix(vec3(0.62, 0.58, 0.70), vec3(0.88, 0.92, 1.0), sky) * 0.60 * mix(0.35, 1.0, lightin);
		vec3 through = col * mix(vec3(1.0, 0.86, 0.80), vec3(1.0), 0.4) * max(-d * 0.7 + 0.35, 0.0) * uLight.w;
		glow = vec3(1.0, 0.93, 0.78) * inside * (uLight.x + uLight.z * sound) + col * (0.10 + 0.42 * sound) * uLight.x + vec3(0.86, 0.88, 1.0) * f * uLight.y * (0.6 + 0.8 * sound);
		col = col * lit + through;
	} else {
		float lightin = smoothstep(0.0, 0.8, seen);
		lit = vec3(1.0, 1.0, 0.97) * max(d, 0.0) * 0.60 * lightin + mix(vec3(0.45, 0.52, 0.50), vec3(0.80, 0.90, 0.96), sky) * 0.50 * mix(0.4, 1.0, lightin);
		float wet = pow(max(dot(n, normalize(sun + v)), 0.0), 60.0) * (kind < 1.5 ? 0.22 : 0.12);
		glow = col * sound * 0.55 * uLight.z + vec3(0.86, 0.93, 1.0) * (f * uLight.y * 0.35 + wet);
		col *= lit;
	}
	col = 1.0 - (1.0 - min(col, 1.0)) * exp(-glow * 1.15);             // brighter, but its petals can still be seen
	float a = smoothstep(0.0, 0.05, up);
	if (uMirror.x < 0.5) {                                          // under water it is only a pale shape, the deeper the paler
		float deep = min(up, 0.0);
		col = mix(col * vec3(0.52, 0.66, 0.64), col, a);
		glow *= a;
		a = mix(0.42 * exp(deep * 3.4), 1.0, a);
	}
	fragColor[0] = TDOutputSwizzle(vec4(col * a, a));
	#if TD_NUM_COLOR_BUFFERS > 1
	fragColor[1] = TDOutputSwizzle(vec4((glow * 1.2 + max(col - 0.82, 0.0) * 0.7) * a, a));
	#endif
}
`;

export const LIGHT = `// What shines: the flowers and the sun on the waves.
out vec4 fragColor;
void main() {
	vec3 c = texture(sTD2DInputs[0], vUV.st).rgb;
	fragColor = TDOutputSwizzle(vec4(c, 1.0));
}
`;

export const COMPOSE = `// The picture: the water in front of you, seen from above. You are what is mirrored in it, so every wave bends your picture; the
// flowers stand on it, with their own picture in the water and their light around them.
uniform vec4 uTime;                      // x seconds
uniform vec4 uLook;                      // x how much a wave bends the picture, y light on the waves, z light around the flowers, w how much of a flower is mirrored
out vec4 fragColor;
const float DOWN = 0.872665;             // looking down by 50 degrees
const float FAR = 17.4;                  // how far the middle of the water is
const float WIDE = 0.287;                // half of the picture's width at distance 1
const vec4 POND = vec4(-6.4, -4.7, 12.8, 8.5);      // the piece of water that is calculated: left, far edge, width, depth
vec3 eye() { return vec3(0.0, sin(DOWN), cos(DOWN)) * FAR; }
// the ray through a place in the picture (0..1)
vec3 ray(vec2 uv) {
	vec2 p = (uv * 2.0 - 1.0) * WIDE * vec2(1.0, 0.5625);
	return normalize(vec3(0.0, -sin(DOWN), -cos(DOWN)) + vec3(1.0, 0.0, 0.0) * p.x + vec3(0.0, cos(DOWN), -sin(DOWN)) * p.y);
}
vec2 pond(vec2 xz) { return (xz - POND.xy) / POND.zw; }

#define CAMERA sTD2DInputs[0]
#define SURFACE sTD2DInputs[1]
#define FLOWERS sTD2DInputs[2]
#define MIRROR sTD2DInputs[3]
#define NEAR sTD2DInputs[4]
#define AROUND sTD2DInputs[5]
float smoothed(vec2 uv) {                // bicubic, so the light on a wave has no steps
	vec2 s = vec2(textureSize(SURFACE, 0)), p = uv * s - 0.5, f = fract(p);
	p -= f;
	vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f), w12 = w1 + w2;
	vec2 a = (p - 0.5) / s, b = (p + 0.5 + w2 / w12) / s, c = (p + 2.5) / s;
	return texture(SURFACE, vec2(b.x, a.y)).r * w12.x * w0.y + texture(SURFACE, vec2(a.x, b.y)).r * w0.x * w12.y + texture(SURFACE, b).r * w12.x * w12.y
	     + texture(SURFACE, vec2(c.x, b.y)).r * w3.x * w12.y + texture(SURFACE, vec2(b.x, c.y)).r * w12.x * w3.y;
}
float calm(vec2 p, float t) {            // water is never quite still
	float s = 0.0;
	p += 0.35 * vec2(sin(p.y * 0.9 + t * 0.31), sin(p.x * 0.8 - t * 0.27));
	s += 0.50 * sin(dot(p, vec2(1.9, 3.7)) + t * 0.92);
	s += 0.42 * sin(dot(p, vec2(-2.8, 4.4)) + t * 1.13);
	s += 0.26 * sin(dot(p, vec2(4.9, 6.1)) - t * 1.37);
	s += 0.20 * sin(dot(p, vec2(-7.3, 5.2)) + t * 1.61);
	s += 0.12 * sin(dot(p, vec2(3.1, 11.7)) + t * 1.93);
	return s;
}
void main() {
	vec2 uv = vUV.st;
	vec3 r = ray(uv), e = eye();
	vec2 at = e.xz - r.xz * e.y / r.y;
	float t = uTime.x, d = 0.045;
	float h0 = smoothed(pond(at));
	float hx = smoothed(pond(at + vec2(d, 0.0))), hz = smoothed(pond(at + vec2(0.0, d))), kx = smoothed(pond(at - vec2(d, 0.0))), kz = smoothed(pond(at - vec2(0.0, d)));
	vec2 slope = vec2(hx - kx, hz - kz) / (2.0 * d);
	vec2 still = vec2(calm(at + vec2(d, 0.0), t) - calm(at - vec2(d, 0.0), t), calm(at + vec2(0.0, d), t) - calm(at - vec2(0.0, d), t)) / (2.0 * d) * 0.0042;
	float focus = -(hx + kx + hz + kz - 4.0 * h0) / (d * d);
	vec2 all = slope + still;
	all /= 1.0 + 0.9 * length(all);
	vec2 bend = vec2(all.x, -all.y * 1.3) * uLook.x;
	vec3 col = vec3(texture(CAMERA, uv + bend * 0.97).r, texture(CAMERA, uv + bend).g, texture(CAMERA, uv + bend * 1.03).b);
	// a wave gathers the light and spreads it again
	col *= clamp(1.0 + 0.008 * focus, 0.78, 1.30);
	vec3 n = normalize(vec3(-all.x, 1.0, -all.y)), back = reflect(r, n);
	vec3 sun = normalize(vec3(-0.18, 0.80, -0.62));
	float g = max(dot(back, sun), 0.0);
	float flat_ = max(dot(reflect(r, vec3(0.0, 1.0, 0.0)), sun), 0.0);
	float shine = pow(g, 170.0) * 0.60 + max(pow(g, 24.0) - pow(flat_, 24.0), 0.0) * 0.20;
	float side = clamp(dot(all, normalize(vec2(-0.4, -1.0))) * 0.85, -0.18, 0.22);          // the side of a wave that looks at the sky is lighter
	col += (vec3(0.92, 0.96, 1.0) - col * 0.6) * max(side, 0.0) * uLook.y;
	col *= 1.0 + min(side, 0.0) * uLook.y * 0.9;
	col += vec3(1.0, 0.99, 0.95) * shine * uLook.y;
	vec4 m = texture(MIRROR, uv + bend * 1.6);
	col = col * (1.0 - m.a * uLook.w) + m.rgb * uLook.w * 0.80;
	vec3 near_ = texture(NEAR, uv).rgb, wide = texture(AROUND, uv).rgb;
	vec3 wet = texture(AROUND, uv + bend * 2.0).rgb;
	vec4 f = texture(FLOWERS, uv);
	col = col * (1.0 + 0.25 * wet) * (1.0 - f.a) + f.rgb;
	vec3 air = (near_ * 0.75 + mix(wet, wide, 0.5) * 1.15) * uLook.z;
	col = 1.0 - (1.0 - min(col, 1.0)) * exp(-air);
	fragColor = TDOutputSwizzle(vec4(col, 1.0));
}
`;
