// The shaders of wings.toe (same text as its DATs), without the wing and feather ones.

export const AUX_PIXEL = `// Packs what glows (rgb, from the render's second buffer) and your body mask (alpha) into one picture for "compose".
out vec4 fragColor;

void main() {
	vec3 g = texture(sTD2DInputs[0], vUV.st).rgb;
	float body = texture(sTD2DInputs[1], vUV.st).r;
	fragColor = TDOutputSwizzle(vec4(g, body));
}
`;

export const BODY_MASK_PIXEL = `// Your body as a soft white shape on black, drawn from the body points: the torso, the arms and hands, the legs, the
// neck, the head and your long hair. It hides the parts of the wings that are behind you and lights you up.
// Input 0: body_data (one row a person, pixels with y up): 0 shoulders (left xy, right zw), 1 elbows, 2 wrists, 3 hips,
// 4 head (xy middle, z radius, w torso length), 5 hand tips, 6 x on, 7 knees, 8 ankles.
uniform vec4 uRes;     // xy picture size
out vec4 fragColor;

int who = 0;           // whose row
vec4 B(int i) { return texelFetch(sTD2DInputs[0], ivec2(i, who), 0); }

float seg(vec2 p, vec2 a, vec2 b, float r) {      // distance outside a capsule from a to b
	vec2 pa = p - a, ba = b - a;
	float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
	return length(pa - ba * h) - r;
}

float arm(vec2 p, vec2 a, vec2 b, float r) {      // the same, or nothing when a point was not seen
	return (a.x < -1e4 || b.x < -1e4) ? 1e9 : seg(p, a, b, r);
}

float quad(vec2 p, vec2 a, vec2 b, vec2 c, vec2 d) {   // distance outside a four sided shape (corners in turn)
	vec2 v[4] = vec2[](a, b, c, d);
	float dist = 1e9, s = 1.0;
	for (int i = 0; i < 4; i++) {
		vec2 e = v[(i + 1) % 4] - v[i], w = p - v[i];
		vec2 q = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-4), 0.0, 1.0);
		dist = min(dist, dot(q, q));
		bool c1 = p.y >= v[i].y, c2 = p.y < v[(i + 1) % 4].y, c3 = e.x * w.y > e.y * w.x;
		if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
	}
	return s * sqrt(dist);
}

float shape(vec2 p) {
	vec4 sh = B(0), el = B(1), wr = B(2), hp = B(3), hd = B(4), tip = B(5);
	float t = hd.w;
	vec2 sl = sh.xy, sr = sh.zw, hl = hp.xy, hr = hp.zw;
	vec2 out_s = normalize(sl - sr) * t * 0.08, up = vec2(-out_s.y, out_s.x) * 0.6;
	if (dot(up, (sl + sr) * 0.5 - (hl + hr) * 0.5) < 0.0) up = -up;
	float d = quad(p, sl + out_s + up, sr - out_s + up, hr - normalize(hl - hr) * t * 0.12, hl + normalize(hl - hr) * t * 0.12);
	d = min(d, arm(p, sl, el.xy, t * 0.14));                  // upper arms
	d = min(d, arm(p, sr, el.zw, t * 0.14));
	d = min(d, arm(p, el.xy, wr.xy, t * 0.11));               // forearms
	d = min(d, arm(p, el.zw, wr.zw, t * 0.11));
	d = min(d, arm(p, wr.xy, tip.xy, t * 0.1));               // hands
	d = min(d, arm(p, wr.zw, tip.zw, t * 0.1));
	vec4 kn = B(7), an = B(8);
	d = min(d, arm(p, hl, kn.xy, t * 0.15));                  // thighs
	d = min(d, arm(p, hr, kn.zw, t * 0.15));
	d = min(d, arm(p, kn.xy, an.xy, t * 0.1));                // lower legs
	d = min(d, arm(p, kn.zw, an.zw, t * 0.1));
	vec2 neck = (sl + sr) * 0.5;
	d = min(d, seg(p, neck, hd.xy, t * 0.16));                // neck
	d = min(d, length((p - hd.xy) / vec2(1.0, 1.22)) - hd.z);  // head
	d = min(d, seg(p, hd.xy, neck - normalize(hd.xy - neck) * t * 0.3, hd.z * 1.15));   // long hair down the back
	return 1.0 - smoothstep(-t * 0.02, t * 0.035, d);
}

void main() {
	vec2 p = vUV.st * uRes.xy;
	float m = 0.0;
	for (int k = 0; k < 3; k++) {
		who = k;
		if (B(6).x > 0.5) m = max(m, shape(p));
	}
	fragColor = TDOutputSwizzle(vec4(m, m, m, 1.0));
}
`;

export const COMPOSE_PIXEL = `// The finished picture, cybercore after your reference pictures, kept light so you stay clear:
// - cool, slightly unreal colours, a little brighter, a soft bloom on bright parts (every reference glows)
// - the wings with a soft glow and a hair of colour fringing
// - a few small pixelated blocks ("Celestial decay"); fine interlace lines and coloured grain ("twilight princess", "code-602")
// - thin light sea blue tracking frames shaped to your face and hands, softly glowing, with small point frames and side
//   panels, fine threads bent at right angles linking them, small number
//   read-outs, corner brackets (after the "thin frames with threads" picture)
// - faint ASCII characters in the background
// - now and then a short glitch: thin rows of pixels stretch sideways ("twilight princess"), more blocks, colours part
// Inputs: 0 camera, 1 everything rendered (wings, feathers, headphones, hands; premultiplied), 2 "aux": rgb what
// glows (only the wings and feathers), a your body. All mipmapped (for the glow).
uniform vec4 uFx;      // x glitch 1..0 (fades out), y glitch seed, z time (seconds), w wings grown 0..1
uniform vec4 uMix;     // x colour grade, y background characters, z wing glow, w interlace lines
uniform vec4 uMix2;    // x brightness, y bloom, z pixelated blocks
uniform vec4 uBox0;    // the first face's frame: xy middle (pixels, y up), z half size, w opacity
uniform vec4 uQ[9];    // the tracking frames, three a person (face, hand, hand): xy middle (pixels, y up), zw half width and half height
uniform vec4 uQA[3];   // their opacities, one person each (xyz)
uniform vec4 uH[3];    // the hearts' frames
uniform vec4 uPn[3];   // the small panels beside them
uniform vec4 uHA[3];   // x opacity of a heart's frame, y of its panel, z beats a minute shown
out vec4 fragColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

// 5x7 character cells as on an HD44780 LCD (one bit a dot, row by row from the top), dark to light: space . : - = + * # % @
const int GLYPH[10 * 7] = int[](
	0, 0, 0, 0, 0, 0, 0,
	0, 0, 0, 0, 0, 12, 12,
	0, 12, 12, 0, 12, 12, 0,
	0, 0, 0, 31, 0, 0, 0,
	0, 0, 31, 0, 31, 0, 0,
	0, 4, 4, 31, 4, 4, 0,
	0, 4, 21, 14, 21, 4, 0,
	10, 10, 31, 10, 31, 10, 10,
	24, 25, 2, 4, 8, 19, 3,
	14, 17, 23, 21, 23, 16, 15);

// digits 0 to 9 for the read-outs, the same 5x7 cells
const int DIGIT[10 * 7] = int[](
	14, 17, 19, 21, 25, 17, 14,   4, 12, 4, 4, 4, 4, 14,   14, 17, 1, 2, 4, 8, 31,   31, 2, 4, 2, 1, 17, 14,
	2, 6, 10, 18, 31, 2, 2,   31, 16, 30, 1, 1, 17, 14,   6, 8, 16, 30, 17, 17, 14,   31, 1, 2, 4, 8, 8, 8,
	14, 17, 17, 14, 17, 17, 14,   14, 17, 17, 15, 1, 2, 12);

float digit(vec2 p, int d) {
	ivec2 q = ivec2(floor(p)) - ivec2(0, 1);
	if (q.x < 0 || q.x > 4 || q.y < 0 || q.y > 6 || d < 0 || d > 9) return 0.0;
	return float((DIGIT[d * 7 + (6 - q.y)] >> (4 - q.x)) & 1);
}

float number(vec2 p, float v) {      // a 4-digit number with its bottom left corner at p = 0 (6 pixels a digit)
	if (p.x < 0.0 || p.y < 0.0 || p.x >= 24.0 || p.y >= 9.0) return 0.0;
	int k = int(p.x / 6.0);
	int n = int(clamp(v, 0.0, 9999.0));
	int d = (n / int(pow(10.0, float(3 - k)))) % 10;
	return digit(vec2(mod(p.x, 6.0), p.y), d);
}

float seg(vec2 p, vec2 a, vec2 b) {  // distance to a line from a to b
	vec2 pa = p - a, ba = b - a;
	return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0));
}

float glyph(vec2 p, float level) {     // p: position in a 6x9 pixel cell; level 0..1 picks the character
	int g = int(clamp(level, 0.0, 0.999) * 10.0);
	ivec2 q = ivec2(floor(p)) - ivec2(0, 1);
	if (q.x < 0 || q.x > 4 || q.y < 0 || q.y > 6) return 0.0;
	int row = GLYPH[g * 7 + (6 - q.y)];
	return float((row >> (4 - q.x)) & 1);
}

vec3 grade(vec3 c) {
	c *= uMix2.x;                                                        // a little brighter
	float l = lum(c);
	vec3 tone = mix(vec3(0.82, 0.88, 1.18), vec3(1.0, 1.02, 1.06), smoothstep(0.1, 0.7, l));   // cool shadows, clean highlights
	vec3 g = c * tone + vec3(0.012, 0.018, 0.045) * (1.0 - l);          // shadows lifted toward night blue, never darker
	g = mix(vec3(lum(g)), g, 0.88);                                      // colours a touch softer
	return mix(c, g, uMix.x);
}

vec3 picture(vec2 uv) {          // camera graded, wings on top
	vec4 w = texture(sTD2DInputs[1], uv);
	return grade(texture(sTD2DInputs[0], uv).rgb) * (1.0 - w.a) + w.rgb;
}

float rect(vec2 px, vec4 q, float a) {   // a thin frame of its own shape: a faint outline, brighter corner ticks
	if (a <= 0.0) return 0.0;
	vec2 d = abs(px - q.xy) - q.zw;
	float e = abs(max(d.x, d.y));
	float line = (1.0 - smoothstep(0.35, 1.1, e)) * 0.45;
	vec2 c = -d;                                                        // distance in from the frame's edges
	float tick = (1.0 - smoothstep(0.35, 1.1, e)) * step(min(c.x, c.y), min(q.z, q.w) * 0.35 + 1.0) * 0.6;
	return (line + tick) * a;
}

float rectGlow(vec2 px, vec4 q, float a) {
	if (a <= 0.0) return 0.0;
	vec2 d = abs(px - q.xy) - q.zw;
	float e = abs(max(d.x, d.y));
	return exp(-e * e / 20.0) * a;
}

float elbow(vec2 px, vec2 a, vec2 b, bool across) {   // a thread from a to b bent at a right angle
	vec2 k = across ? vec2(b.x, a.y) : vec2(a.x, b.y);
	return min(seg(px, a, k), seg(px, k, b));
}

float thread(vec2 px, vec2 a, vec2 b, float on) {   // a fine line
	return on * (1.0 - smoothstep(0.3, 1.0, seg(px, a, b))) * 0.38;
}

void main() {
	vec2 res = uTDOutputInfo.res.zw;
	vec2 px = vUV.st * res;
	vec2 uv = vUV.st;
	float t = uFx.z, gl = uFx.x;
	// glitch: a few thin rows of pixels stretch sideways from one point, re-picked 20 times a second
	if (gl > 0.0) {
		float seed = uFx.y + floor(t * 20.0);
		float row = floor(px.y / 3.0);
		if (hash(vec2(row, seed)) > 0.9) {
			float x0 = hash(vec2(row, seed + 1.0)), len = mix(0.03, 0.3, hash(vec2(row, seed + 2.0))) * gl;
			if (uv.x > x0 && uv.x < x0 + len) uv.x = x0;
		}
	}
	float body = texture(sTD2DInputs[2], uv).a;
	vec3 cam = texture(sTD2DInputs[0], uv).rgb;
	vec3 col = grade(cam);
	// the background only: faint ASCII characters from the picture's own light, a few thin vertical lines
	vec2 cell = vec2(6.0, 9.0);
	float l = lum(textureLod(sTD2DInputs[0], (floor(px / cell) + 0.5) * cell / res, 2.0).rgb);
	float bg = (1.0 - body) * uMix.y;
	col += vec3(0.3, 0.8, 1.0) * glyph(mod(px, cell), pow(l, 0.8) * 1.15) * bg * (0.05 + 0.18 * l);
	float vline = step(0.993, hash(vec2(floor(px.x / 2.0), 7.0))) * (0.5 + 0.5 * sin(t * 3.0 + px.x));
	col += vec3(0.45, 0.65, 1.0) * vline * 0.04 * (1.0 - body);
	// the wings, with a hair of colour fringing (more in a glitch)
	vec2 off = vec2((0.7 + gl * 3.0) / res.x, 0.0);
	vec4 w = texture(sTD2DInputs[1], uv);
	vec3 wc = vec3(texture(sTD2DInputs[1], uv + off).r, w.g, texture(sTD2DInputs[1], uv - off).b);
	col = col * (1.0 - w.a) + wc;
	// glow around the wings, and a soft bloom of everything bright
	vec3 glow = textureLod(sTD2DInputs[2], uv, 2.0).rgb * 0.5 + textureLod(sTD2DInputs[2], uv, 4.0).rgb * 0.35
	          + textureLod(sTD2DInputs[2], uv, 6.0).rgb * 0.3;
	vec3 bloom = max(textureLod(sTD2DInputs[0], uv, 4.0).rgb * uMix2.x - 0.6, 0.0) + max(textureLod(sTD2DInputs[0], uv, 6.0).rgb * uMix2.x - 0.6, 0.0);
	col += glow * uMix.z * vec3(0.72, 0.88, 1.0) + bloom * uMix2.y * vec3(0.85, 0.92, 1.0);
	// a few small pixelated blocks, more in a glitch
	vec2 bc = floor(px / vec2(40.0, 14.0));
	float bs = floor(t * 1.5 + hash(bc) * 3.0);
	if (hash(bc + bs * 0.37) > 1.0 - (0.012 + 0.07 * gl) * uMix2.z) {
		vec3 m = picture((floor(px / 7.0) + 0.5) * 7.0 / res);
		col = mix(col, mix(m, vec3(lum(m)) * vec3(0.82, 0.92, 1.15), 0.4), 0.85);
	}
	// few thin tracking frames, for everybody: one shaped to the face, one to each hand, threads bent at right angles (the face to each
	// hand, hand to hand along the bottom), read-outs under them. With the robot heart showing they fade and the heart
	// is tracked: a frame round it, a thread to a small panel showing its beats a minute.
	float ui = 0.0, halo = 0.0, d;
	for (int k = 0; k < 3; k++) {
		vec4 M[3] = vec4[](uQ[k * 3], uQ[k * 3 + 1], uQ[k * 3 + 2]);
		float A[3] = float[](uQA[k].x, uQA[k].y, uQA[k].z);
		if (A[0] + A[1] + A[2] <= 0.0) continue;
		for (int t = 0; t < 3; t++) {
			ui += rect(px, M[t], A[t]);
			halo += rectGlow(px, M[t], A[t]);
			if (A[t] > 0.0) {
				vec2 lp = px - (M[t].xy + vec2(-M[t].z, -M[t].w - 13.0));
				ui += 0.7 * A[t] * (number(lp, M[t].x) + number(lp - vec2(30.0, 0.0), M[t].y));
			}
		}
		for (int t = 1; t < 3; t++) {                                      // the face to each hand
			float on = min(A[0], A[t]);
			if (on <= 0.0) continue;
			float sx = sign(M[t].x - M[0].x);
			d = elbow(px, vec2(M[0].x + sx * M[0].z * 0.6, M[0].y - M[0].w), vec2(M[t].x - sx * M[t].z * 0.4, M[t].y + M[t].w), false);
			ui += on * (1.0 - smoothstep(0.3, 1.0, d)) * 0.34; halo += on * 0.8 * exp(-d * d / 16.0);
		}
		if (min(A[1], A[2]) > 0.0) {                                      // hand to hand along the bottom
			float by = min(M[1].y - M[1].w, M[2].y - M[2].w) - 18.0;
			vec2 a1 = vec2(M[1].x, M[1].y - M[1].w), a2 = vec2(M[2].x, M[2].y - M[2].w);
			d = min(min(seg(px, a1, vec2(a1.x, by)), seg(px, vec2(a1.x, by), vec2(a2.x, by))), seg(px, vec2(a2.x, by), a2));
			float on = min(A[1], A[2]);
			ui += on * (1.0 - smoothstep(0.3, 1.0, d)) * 0.3; halo += on * 0.7 * exp(-d * d / 16.0);
		}
	}
	for (int k = 0; k < 3; k++) {                                         // the hearts
		float aH = uHA[k].x, aP = uHA[k].y;
		if (aH <= 0.0) continue;
		vec4 H = uH[k], Pn = uPn[k];
		ui += rect(px, H, aH); halo += rectGlow(px, H, aH);
		ui += rect(px, Pn, aP); halo += rectGlow(px, Pn, aP);
		if (aP > 0.0) {
			d = elbow(px, vec2(H.x + H.z, H.y + H.w * 0.5), vec2(Pn.x - Pn.z, Pn.y), true);
			ui += aP * (1.0 - smoothstep(0.3, 1.0, d)) * 0.36; halo += aP * 0.8 * exp(-d * d / 16.0);
			vec2 lp = px - (Pn.xy + vec2(-12.0, -3.0));                    // beats a minute, in the middle of the panel
			ui += 0.85 * aP * number(lp, uHA[k].z);
			vec2 lp2 = px - (H.xy + vec2(-H.z, -H.w - 13.0));              // where the heart is, under its frame
			ui += 0.6 * aH * (number(lp2, H.x) + number(lp2 - vec2(30.0, 0.0), H.y));
		}
	}
	vec2 cd = min(px, res - px);
	if (min(cd.x, cd.y) > 22.0 && min(cd.x, cd.y) < 23.2 && max(cd.x, cd.y) < 62.0) ui += 0.55;
	vec3 TRACK = vec3(0.5, 0.8, 1.0);                                   // light sea blue
	col = mix(col, TRACK, clamp(ui, 0.0, 1.0));
	col += TRACK * halo * 0.22;                                         // a soft glow round every line
	// in a glitch, a short pink laser line across a frame
	if (gl > 0.0 && uBox0.w > 0.0) {
		float ly = uBox0.y + (hash(vec2(uFx.y, 3.0)) - 0.5) * uBox0.z * 1.6;
		float lx = uBox0.x + (hash(vec2(uFx.y, 4.0)) - 0.5) * uBox0.z * 2.0;
		float d = seg(px, vec2(lx - 70.0, ly), vec2(lx + 70.0, ly));
		col += vec3(1.0, 0.15, 0.4) * (exp(-d * d * 0.5) + 0.35 * exp(-d * 0.25)) * gl;
	}
	// interlace lines, a slow rolling band, coloured grain
	col *= 1.0 - uMix.w * step(1.5, mod(px.y, 3.0));
	col += 0.02 * exp(-pow((vUV.t - fract(t * 0.07)) * 9.0, 2.0)) * vec3(0.6, 0.8, 1.0);
	float ft = fract(t) * 91.7;
	col += (vec3(hash(px + ft), hash(px + ft + 13.1), hash(px + ft + 27.3)) - 0.5) * 0.05;
	fragColor = TDOutputSwizzle(vec4(clamp(col, 0.0, 1.0), 1.0));
}
`;

export const GEAR_PIXEL = `// The headphones, covered in polished silver like silver jewellery: a mirror finish that shows a bright studio (soft
// light bands, a dark floor) mixed with the room itself (the camera picture), a slight liquid ripple on the surface, the
// grey parts in a darker satin silver. Parts behind your head are hidden: the head is an egg shape around your ears.
uniform sampler2D sEnv;
uniform vec4 uHead;
uniform vec4 uHeadX;
uniform vec4 uHeadY;
uniform vec4 uKind;    // x 0 shell, 1 inner parts, 2 rings and rods, 3 small lights; -1 each vertex says
uniform vec4 uCam;     // xyz the render camera (pixels)
in Gear { vec3 world; vec3 nrm; vec3 local; float kd; } iGear;
layout(location = 0) out vec4 fragColor[TD_NUM_COLOR_BUFFERS];  // 0 the picture, 1 what glows (nothing here)

const vec3 HEAD_R = vec3(0.5, 0.62, 0.62);      // the head around the ears: half width, half height, half length (ear distances)
const vec3 HEAD_C = vec3(0.0, 0.08, -0.06);     // its middle against the point between the ears

float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise3(vec3 p) {
	vec3 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
	           mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

vec3 studio(vec3 r) {            // a dark studio with a few hard lights: what liquid chrome shows (as the robot hands)
	float l = 0.06 + 0.14 * smoothstep(-1.0, 1.0, r.y);
	l += 1.6 * smoothstep(0.42, 0.56, r.y);
	l += 1.4 * (1.0 - smoothstep(0.0, 0.07, abs(r.x - 0.55))) * smoothstep(-0.5, 0.2, r.y);
	l += 1.0 * (1.0 - smoothstep(0.0, 0.05, abs(r.x + 0.62))) * smoothstep(-0.4, 0.3, r.y);
	l += 0.7 * (1.0 - smoothstep(0.0, 0.025, abs(r.y - 0.04)));
	return vec3(l) * vec3(0.94, 0.97, 1.0);
}

void main() {
	TDCheckDiscard();
	// filling in once the face is tracked, like the wings growing: fine dots from the ear cups out to the thorns
	float g = uHead.w, fresh = 0.0;
	if (g < 1.0) {
		vec3 lp = iGear.local;
		float ord = clamp(length(vec2(abs(lp.x) - 0.6, length(lp.yz))) / 0.9, 0.0, 1.0);
		float r = hash3(vec3(floor(gl_FragCoord.xy / 3.0), 3.0));
		float edge = g * 1.6 - ord * 0.6;
		if (r > edge) discard;
		fresh = smoothstep(edge - 0.25, edge, r);
	}
	vec3 X = normalize(uHeadX.xyz), Y = normalize(uHeadY.xyz), Z = cross(X, Y);
	vec3 c = vec3(uHead.xy, 0.0) + (X * HEAD_C.x + Y * HEAD_C.y + Z * HEAD_C.z) * uHead.z;
	vec3 r = HEAD_R * uHead.z;
	vec3 o = uCam.xyz - c, e = iGear.world - c;
	o = vec3(dot(o, X) / r.x, dot(o, Y) / r.y, dot(o, Z) / r.z);
	e = vec3(dot(e, X) / r.x, dot(e, Y) / r.y, dot(e, Z) / r.z);
	vec3 d = e - o;
	float A = dot(d, d), B = 2.0 * dot(o, d), C = dot(o, o) - 1.0, D = B * B - 4.0 * A * C;
	if (dot(e, e) < 1.0) discard;                                      // inside the head
	if (D > 0.0) {
		float t = (-B - sqrt(D)) / (2.0 * A);
		if (t > 0.0 && t < 0.999) discard;                             // the head is in front of it
	}
	int kind = uKind.x < -0.5 ? int(iGear.kd + 0.5) : int(uKind.x + 0.5);
	vec3 N = normalize(iGear.nrm);
	vec3 V = normalize(uCam.xyz - iGear.world);
	if (dot(N, V) < 0.0) N = -N;
	// a slight liquid ripple in the metal (the satin parts more)
	vec3 q = iGear.local * 9.0;
	vec3 wob = vec3(noise3(q), noise3(q + 17.3), noise3(q + 41.7)) - 0.5;
	N = normalize(N + wob * (kind == 1 ? 0.1 : 0.03));
	vec3 R = reflect(-V, N);
	float blur = kind == 1 ? 4.0 : 1.0;
	vec3 room = textureLod(sEnv, clamp(vec2(0.5) + R.xy * 0.45, 0.0, 1.0), blur).rgb;
	vec3 env = mix(studio(R), room * 1.5, 0.22);
	float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
	vec3 silver = vec3(0.86, 0.88, 0.91);                               // the colour of polished silver
	vec3 L = normalize(vec3(-0.4, 0.7, 0.6));
	float spark = pow(max(dot(R, L), 0.0), 120.0);
	vec3 col;
	if (kind == 1) col = env * silver * 0.5 + spark * 0.4;               // darker satin silver
	else col = env * mix(silver, vec3(1.0), fres) + spark * 1.2;          // mirror silver
	if (kind == 3) col += vec3(0.9, 0.95, 1.0) * 0.35;                   // the small lights: a soft white glint
	col *= 0.6 + 0.4 * smoothstep(-0.1, 0.55, dot(normalize(iGear.nrm) * sign(dot(iGear.nrm, V)), V));   // darker toward the edges: volume
	col = mix(col, vec3(0.55, 0.9, 1.0), fresh * 0.8);                   // the newest dots light up, as on the wings
	float a = 1.0;
	fragColor[0] = TDOutputSwizzle(vec4(col * a, a));
#if TD_NUM_COLOR_BUFFERS > 1
	fragColor[1] = TDOutputSwizzle(vec4(0.0, 0.0, 0.0, a));
#endif
}
`;

export const GEAR_VERTEX = `// The headphones: put on your head. Model units are the distance between your ears; x toward your left ear, y up,
// z the way your face looks. uHeadX and uHeadY are those directions in the picture (pixels, y up, z toward the camera).
uniform vec4 uHead;    // x, y between your ears (pixels), z the distance between your ears (pixels), w filled in 0..1
uniform vec4 uHeadX;   // xyz toward your left ear, w how far apart the cups sit (against their size)
uniform vec4 uHeadY;   // xyz up through your head
out Gear { vec3 world; vec3 nrm; vec3 local; float kd; } oGear;

void main() {
	vec3 X = normalize(uHeadX.xyz), Y = normalize(uHeadY.xyz), Z = cross(X, Y);
	vec3 p = TDPos(), n = TDNormal();
	float sd = p.x >= 0.0 ? 1.0 : -1.0;                              // each cup moved out as a whole, its size kept
	p.x += sd * 0.6 * (max(uHeadX.w, 1.0) - 1.0);
	vec3 w = vec3(uHead.xy, 0.0) + (X * p.x + Y * p.y + Z * p.z) * uHead.z;
	oGear.world = w;
	oGear.nrm = X * n.x + Y * n.y + Z * n.z;
	oGear.local = p;
	oGear.kd = TDTexCoord(0).z;                                      // which part: 0 shell, 1 inner, 2 rings, 3 lights
	gl_Position = TDWorldToProj(vec4(w, 1.0));
}
`;

export const HEART_PIXEL = `// The robot heart in the same liquid chrome as the robot hands: a sharp mirror of a dark studio with a few hard lights
// mixed with the room (the camera picture). The heart itself and its machine parts in silver, the cables dark. It fills
// in with fine dots from its middle outward, like the wings growing, and the metal catches a little light on each beat.
uniform sampler2D sEnv;
uniform vec4 uHeart;
uniform vec4 uBeat;
uniform vec4 uKind;    // x 0 the heart, 1 machine parts, 2 cables; -1 each vertex says
uniform vec4 uCam;     // xyz the render camera (pixels)
in Heart { vec3 world; vec3 nrm; vec3 local; float kd; } iHeart;
layout(location = 0) out vec4 fragColor[TD_NUM_COLOR_BUFFERS];  // 0 the picture, 1 what glows

float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }

vec3 chrome(vec3 r) {            // the same studio as the robot hands
	float l = 0.06 + 0.14 * smoothstep(-1.0, 1.0, r.y);
	l += 1.6 * smoothstep(0.42, 0.56, r.y);
	l += 1.4 * (1.0 - smoothstep(0.0, 0.07, abs(r.x - 0.55))) * smoothstep(-0.5, 0.2, r.y);
	l += 1.0 * (1.0 - smoothstep(0.0, 0.05, abs(r.x + 0.62))) * smoothstep(-0.4, 0.3, r.y);
	l += 0.7 * (1.0 - smoothstep(0.0, 0.025, abs(r.y - 0.04)));
	return vec3(l) * vec3(0.94, 0.97, 1.0);
}

void main() {
	TDCheckDiscard();
	float g = uHeart.w, fresh = 0.0;
	if (g < 1.0) {
		float r = hash3(vec3(floor(gl_FragCoord.xy / 3.0), 11.0));
		float edge = g * 1.6 - clamp(length(iHeart.local) / 0.55, 0.0, 1.0) * 0.6;
		if (r > edge) discard;
		fresh = smoothstep(edge - 0.25, edge, r);
	}
	int kind = uKind.x < -0.5 ? int(iHeart.kd + 0.5) : int(uKind.x + 0.5);
	vec3 N = normalize(iHeart.nrm);
	vec3 V = normalize(uCam.xyz - iHeart.world);
	if (dot(N, V) < 0.0) N = -N;
	vec3 R = reflect(-V, N);
	vec3 room = textureLod(sEnv, clamp(vec2(0.5) + R.xy * 0.45, 0.0, 1.0), kind == 2 ? 4.0 : 1.0).rgb;
	vec3 env = mix(chrome(R), room * 1.5, 0.22);
	float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
	vec3 L = normalize(vec3(-0.4, 0.7, 0.6));
	float spark = pow(max(dot(R, L), 0.0), 200.0);
	vec3 silver = vec3(0.9, 0.92, 0.95);
	vec3 col = kind == 2 ? env * 0.2 + spark * 0.4 : env * mix(silver * (kind == 1 ? 0.85 : 1.0), vec3(1.0), fres) + spark * 1.6;
	col *= (0.6 + 0.4 * smoothstep(-0.1, 0.55, dot(N, V))) * (1.0 + 0.12 * uBeat.x);
	col = mix(col, vec3(0.55, 0.9, 1.0), fresh * 0.8);                   // the newest dots light up, as on the wings
	fragColor[0] = TDOutputSwizzle(vec4(col, 1.0));
#if TD_NUM_COLOR_BUFFERS > 1
	fragColor[1] = TDOutputSwizzle(vec4(0.0, 0.0, 0.0, 1.0));
#endif
}
`;

export const HEART_VERTEX = `// The robot heart ("Robotic Heart" by Truogannn, CC BY 4.0): put between your hands, beating (the lower part, the
// ventricles, squeezes most; the top with the vessels hardly moves). Model units: the heart 1 tall, centred, y up.
uniform vec4 uHeart;   // x, y where it is (pixels), z its height (pixels), w filled in 0..1
uniform vec4 uBeat;    // x the beat 0..1 (a double pulse: lub, dub)
out Heart { vec3 world; vec3 nrm; vec3 local; float kd; } oHeart;

void main() {
	vec3 p = TDPos(), n = TDNormal();
	float v = 1.0 - smoothstep(-0.1, 0.3, p.y);
	vec3 q = p * (1.0 + uBeat.x * vec3(0.06, 0.045, 0.06) * v) - vec3(0.0, 0.015 * uBeat.x * v, 0.0);
	vec3 w = vec3(uHeart.xy, 0.0) + q * uHeart.z;
	oHeart.world = w;
	oHeart.nrm = n;
	oHeart.local = p;
	oHeart.kd = TDTexCoord(0).z;                                     // which part: 0 heart, 1 machine parts, 2 cables
	gl_Position = uHeart.w > 0.001 ? TDWorldToProj(vec4(w, 1.0)) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const ROBOT_PIXEL = `// Robot hands in liquid chrome, like molten silver jewellery (the hand itself keeps the detail of its model's own
// textures: panels, screws, joints): a sharp mirror of a dark studio with a few hard
// lights (deep blacks, bright streaks) mixed with the room itself (the camera picture). On the back of the hand and the
// forearm the metal is worked into organic openwork: cells pierced right through (the dark sleeve shows), rounded raised
// bars between them like poured silver, some cells set with clear crystals, some closed. Hinge balls, seams and the
// sleeve under the lames are dark metal.
uniform sampler2D sEnv;
uniform vec4 uKind;    // x 0 silver, 1 dark metal; y 1 the hand model's own textures (colour, normal, metal);
                       // z 1 each vertex says if it is dark (third texture coordinate)
uniform vec4 uCam;     // xyz the render camera (pixels)
uniform sampler2D sColor;
uniform sampler2D sNormal;
uniform sampler2D sMR;
uniform vec4 uDeco;    // x 0 plain, 1 the back of the hand, 2 the forearm (lames and cuff)
uniform vec2 uScreen;  // the size of the picture, in pixels
in Robot { vec3 world; vec3 nrm; vec3 local; vec3 lnrm; vec2 sc; vec2 rv; vec2 uv; float pk; } iRobot;
layout(location = 0) out vec4 fragColor[TD_NUM_COLOR_BUFFERS];  // 0 the picture, 1 what glows (nothing here)

const float PI = 3.14159265, TAU = 6.2831853;

float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
vec2 hash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }

vec3 chrome(vec3 r) {            // a dark studio with a few hard lights: what liquid chrome shows
	float l = 0.06 + 0.14 * smoothstep(-1.0, 1.0, r.y);
	l += 1.6 * smoothstep(0.42, 0.56, r.y);                                // a big light overhead, hard edged
	l += 1.4 * (1.0 - smoothstep(0.0, 0.07, abs(r.x - 0.55))) * smoothstep(-0.5, 0.2, r.y);   // a tall strip light
	l += 1.0 * (1.0 - smoothstep(0.0, 0.05, abs(r.x + 0.62))) * smoothstep(-0.4, 0.3, r.y);   // and another
	l += 0.7 * (1.0 - smoothstep(0.0, 0.025, abs(r.y - 0.04)));            // the horizon
	return vec3(l) * vec3(0.94, 0.97, 1.0);
}

// cells: x distance to the nearest border, y the cell's own random number, zw from the cell's middle (cell units)
vec4 cells(vec2 x) {
	vec2 n = floor(x), f = fract(x), mg = vec2(0.0), mr = vec2(0.0);
	float md = 8.0;
	for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
		vec2 g = vec2(i, j), o = 0.5 + 0.42 * sin(TAU * hash2(n + g)), r = g + o - f;
		float d = dot(r, r);
		if (d < md) { md = d; mr = r; mg = g; }
	}
	md = 8.0;
	for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
		vec2 g = mg + vec2(i, j), o = 0.5 + 0.42 * sin(TAU * hash2(n + g)), r = g + o - f;
		if (dot(mr - r, mr - r) > 1e-5) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
	}
	return vec4(md, hash2(n + mg).x, -mr);
}

// organic openwork at q (knuckle spans): h height of the poured bars, hole 1 where pierced, gem 1 in a crystal and its
// dome's tilt
void openwork(vec2 q, float cell, float zone, inout float h, inout float hole, inout float gem, inout vec2 tilt) {
	if (zone <= 0.0) return;
	vec4 v = cells(q / cell);
	float bd = v.x * cell;                                                 // distance to the bar's middle line
	float w = cell * (0.15 + 0.1 * sin(q.x * 13.0 + q.y * 9.0) * sin(q.y * 7.0 - q.x * 5.0));     // bars swell and thin
	w = mix(cell * 0.6, w, zone);                                          // fading into solid metal at the zone's edge
	if (bd < w) {
		float t = bd / w;
		h += sqrt(max(0.0, 1.0 - t * t)) * 0.9;                           // a rounded bar, like poured silver
	} else if (v.y < 0.5) {
		hole = smoothstep(w, w + 0.006, bd);                               // pierced
	} else if (v.y < 0.66) {
		gem = smoothstep(w, w + 0.006, bd);                               // a clear crystal set in the cell
		tilt = v.zw * 1.6;
		h -= 0.2;
	} else {
		h -= 0.35;                                                         // a closed cell, a little lower than the bars
	}
}

void main() {
	TDCheckDiscard();
	// filling in once the hand is tracked, like the wings growing: fine dots from the back of the hand outward
	float g = iRobot.rv.x, fresh = 0.0;
	if (g < 1.0) {
		float r = hash3(vec3(floor(gl_FragCoord.xy / 3.0), 7.0));
		float edge = g * 1.6 - iRobot.rv.y * 0.6;
		if (r > edge) discard;
		fresh = smoothstep(edge - 0.25, edge, r);
	}
	bool dark = uKind.x > 0.5 || (uKind.z > 0.5 && iRobot.pk > 0.5);
	vec3 p = iRobot.local / 3.0;                                           // the piece's own coordinates
	float zu = iRobot.sc.y;                                                // its z unit in widths
	float h = 0.0, hole = 0.0, gem = 0.0;
	vec2 tilt = vec2(0.0);
	int deco = int(uDeco.x + 0.5);
	vec3 ln = normalize(iRobot.lnrm);
	if (dark) deco = 0;
	if (deco == 1 && ln.y > 0.5) {                                         // the back of the hand
		float zone = smoothstep(0.02, 0.1, p.z) * (1.0 - smoothstep(0.5, 0.58, p.z)) * (1.0 - smoothstep(0.42, 0.52, abs(p.x)));
		openwork(vec2(p.x, p.z * zu), 0.27, zone, h, hole, gem, tilt);
	}
	if (deco == 2 && dot(ln, normalize(vec3(p.x, p.y, 0.0))) > 0.75) {    // the forearm, outer surfaces only
		float a = atan(p.y / 0.84, p.x);
		float r = length(vec2(p.x, p.y / 0.84));
		float zone;
		if (p.z < 0.73) {                                                  // the five lames: a band round each
			float e0 = p.z < 0.17 ? 0.0 : (p.z < 0.31 ? 0.17 : (p.z < 0.45 ? 0.31 : (p.z < 0.59 ? 0.45 : 0.59)));
			float e1 = p.z < 0.17 ? 0.17 : (p.z < 0.31 ? 0.31 : (p.z < 0.45 ? 0.45 : (p.z < 0.59 ? 0.59 : 0.73)));
			float t = (p.z - e0) / (e1 - e0);
			zone = smoothstep(0.12, 0.3, t) * (1.0 - smoothstep(0.62, 0.8, t));
		} else {                                                           // the cuff, short of its rolled end
			zone = smoothstep(0.74, 0.8, p.z) * (1.0 - smoothstep(0.98, 1.04, p.z));
		}
		openwork(vec2(a * r, p.z * zu * 0.8), 0.34, zone, h, hole, gem, tilt);
	}
	if (hole > 0.5 && deco == 2) discard;                                 // pierced: the dark sleeve shows through
	vec3 N0 = normalize(iRobot.nrm);
	vec3 V = normalize(uCam.xyz - iRobot.world);
	if (dot(N0, V) < 0.0) N0 = -N0;
	if (deco > 0) {                                                        // the worked metal: tilt the surface along it
		float hp = (h - hole) * 0.02 * iRobot.sc.x;                        // height in pixels
		vec3 dpx = dFdx(iRobot.world), dpy = dFdy(iRobot.world);
		vec3 r1 = cross(dpy, N0), r2 = cross(N0, dpx);
		float det = dot(dpx, r1);
		vec3 gr = sign(det) * (dFdx(hp) * r1 + dFdy(hp) * r2);
		N0 = normalize(abs(det) * N0 - gr);
	}
	vec3 N = N0;
	bool textured = uKind.y > 0.5;
	vec3 base = vec3(1.0);
	float metal = 1.0;
	if (textured) {                                                        // the hand model's own surface detail
		vec3 dp1 = dFdx(iRobot.world), dp2 = dFdy(iRobot.world);
		vec2 du1 = dFdx(iRobot.uv), du2 = dFdy(iRobot.uv);
		vec3 p2 = cross(dp2, N0), p1 = cross(N0, dp1);
		vec3 T = p2 * du1.x + p1 * du2.x, Bt = p2 * du1.y + p1 * du2.y;
		float k = inversesqrt(max(max(dot(T, T), dot(Bt, Bt)), 1e-12));
		vec3 nm = texture(sNormal, iRobot.uv).xyz * 2.0 - 1.0;
		N = normalize(mat3(T * k, Bt * k, N0) * nm);
		base = texture(sColor, iRobot.uv).rgb;
		metal = texture(sMR, iRobot.uv).b;
	}
	if (gem > 0.0) {                                                       // the crystal's dome
		vec3 T = normalize(dFdx(iRobot.world)), B = normalize(cross(N0, T));
		N = normalize(N0 + (T * tilt.x + B * tilt.y) * gem);
	}
	vec3 R = reflect(-V, N);
	vec3 room = textureLod(sEnv, clamp(vec2(0.5) + R.xy * 0.45, 0.0, 1.0), dark ? 4.0 : 1.0).rgb;
	vec3 env = mix(chrome(R), room * 1.5, 0.22);
	float fres = pow(1.0 - max(dot(N, V), 0.0), 5.0);
	vec3 silver = vec3(0.9, 0.92, 0.95);
	vec3 L = normalize(vec3(-0.4, 0.7, 0.6));
	float spark = pow(max(dot(R, L), 0.0), 200.0);
	vec3 col = dark ? env * 0.32 + spark * 0.5 : env * mix(silver, vec3(1.0), fres) * 1.1 + spark * 1.6;
	if (textured) {                                                        // chrome where the model is bare metal, its dark
		float lum = dot(base, vec3(0.333));                                // paint elsewhere, both mirror glossy
		vec3 chromeCol = env * mix(silver * (0.75 + 1.6 * lum), vec3(1.0), fres) + spark * 1.6;
		vec3 paint = base * (0.45 + 0.8 * max(dot(N, L), 0.0)) + env * 0.2 * (0.3 + fres) + spark * 0.6;
		col = mix(paint, chromeCol, smoothstep(0.15, 0.5, metal + lum * 0.5));
	}
	if (gem > 0.0) {                                                       // clear crystal: the room bent through it, sparks
		vec2 uv = gl_FragCoord.xy / uScreen + (N.xy - N0.xy) * 0.06;
		vec3 through = textureLod(sEnv, clamp(uv, 0.0, 1.0), 0.0).rgb;
		vec3 glass = through * vec3(0.9, 0.97, 1.05) * 1.1 + chrome(R) * 0.35 * (0.3 + fres) + spark * 3.0;
		col = mix(col, glass, gem);
	}
	col *= 1.0 - 0.45 * clamp(-h, 0.0, 1.0) * (1.0 - gem);                 // low parts hold shadow
	col = mix(col, vec3(0.01, 0.012, 0.016), clamp(hole, 0.0, 1.0));       // holes on the hand: dark inside
	col *= 0.6 + 0.4 * smoothstep(-0.1, 0.55, dot(N0, V));               // darker toward the edges: volume
	col = mix(col, vec3(0.55, 0.9, 1.0), fresh * 0.8);                   // the newest dots light up, as on the wings
	fragColor[0] = TDOutputSwizzle(vec4(col, 1.0));
#if TD_NUM_COLOR_BUFFERS > 1
	fragColor[1] = TDOutputSwizzle(vec4(0.0, 0.0, 0.0, 1.0));
#endif
}
`;

export const ROBOT_VERTEX = `// Robot hand armour: each copy of this piece is put along one bone of your hand. Its place comes from "robot_data",
// 3 texels a row: start (xyz, width), end (xyz, 1, or 2 for a hand mirrored from the model), the back of the piece's
// direction (xyz) and how far the hand has filled in (w). Piece units: x across, y out of the back of the hand, z along the bone (0 to 1).
uniform sampler2D sData;
uniform vec4 uType;    // x this piece's first row in a hand (-1: each vertex says its row), y pieces of it in a hand, z rows a
                       // hand, w 1 = scale z by width
out Robot { vec3 world; vec3 nrm; vec3 local; vec3 lnrm; vec2 sc; vec2 rv; vec2 uv; float pk; } oRobot;   // sc: width (pixels), z unit in
// widths; rv: filled in 0..1, how far from the middle of the back of the hand 0..1 (it fills in from there outward)
const int HAND_ROW = 40;     // the back of the hand's row in a hand

void main() {
	int id = TDInstanceID();
	int per = int(uType.y + 0.5);
	vec3 tc = TDTexCoord(0);
	int row = uType.x < -0.5 ? (id / per) * int(uType.z + 0.5) + int(tc.z + 0.5)
	                         : (id / per) * int(uType.z + 0.5) + int(uType.x + 0.5) + (id - (id / per) * per);
	vec4 a = texelFetch(sData, ivec2(0, row), 0), b = texelFetch(sData, ivec2(1, row), 0), u = texelFetch(sData, ivec2(2, row), 0);
	vec3 Z = b.xyz - a.xyz;
	float L = max(length(Z), 1e-4);
	Z /= L;
	vec3 Y = u.xyz - Z * dot(u.xyz, Z);
	Y = length(Y) > 1e-4 ? normalize(Y) : vec3(0.0, 0.0, 1.0);
	vec3 X = cross(Y, Z);
	vec3 p = TDPos(), n = TDNormal();
	if (b.w > 1.5) { p.x = -p.x; n.x = -n.x; }                    // the other hand: mirrored
	float zs = uType.w > 0.5 ? a.w : L;
	vec3 w = a.xyz + X * p.x * a.w + Y * p.y * a.w + Z * p.z * zs;
	oRobot.world = w;
	oRobot.nrm = X * n.x + Y * n.y + Z * n.z;
	oRobot.local = p * 3.0;
	oRobot.lnrm = n;
	oRobot.uv = tc.xy;
	oRobot.pk = tc.z;
	oRobot.sc = vec2(a.w, zs / max(a.w, 1e-4));
	int hr = (id / per) * int(uType.z + 0.5) + HAND_ROW;
	vec4 ha = texelFetch(sData, ivec2(0, hr), 0), hb = texelFetch(sData, ivec2(1, hr), 0);
	oRobot.rv = vec2(u.w, clamp(distance(w, (ha.xyz + hb.xyz) * 0.5) / max(ha.w * 4.0, 1.0), 0.0, 1.0));
	gl_Position = (b.w > 0.5 && a.w > 0.0 && u.w > 0.001) ? TDWorldToProj(vec4(w, 1.0)) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;
