// The shaders of wings.toe (same text as its DATs).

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

export const WING_VERTEX = `// The wings. Each wing turns up and down about its root on your back (the beat); its outer part follows a little
// later, and the wing swings a little forward and back. While the wings grow they open out from lying folded along your
// back. Then the pair is turned with your body and put on your back. Units: pixels, y up, z toward the camera.
uniform vec4 uPlace;   // x, y between the shoulder blades, wing height (pixels), body turn (radians, 0 = facing the camera)
uniform vec4 uPose;    // shoulder tilt (radians), grow 0..1, beat (radians), wing roots behind the body middle (pixels)
uniform vec4 uBeat;    // resting lift, beat lift, extra tip lift, tip lag (radians)
uniform vec4 uSwing;   // resting swing, beat swing, folded lift, folded swing (radians; forward is positive)
uniform vec4 uSoft;    // x time (seconds), y how much the feather tips flutter (radians)
out Vert { vec3 world; vec3 nrm; vec2 uv; float span; } oVert;

const vec3 ROOT = vec3(0.028, 0.0, 0.0);      // the right wing root in the model (the left one mirrors it)

mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }

void main() {
	vec3 p = TDPos();
	vec3 m = vec3(p.x >= 0.0 ? 1.0 : -1.0, 1.0, 1.0);    // the left wing is worked out as a mirrored right wing
	vec3 q = p * m - ROOT;
	float span = clamp(q.x / 0.6, 0.0, 1.0);             // 0 at the root, 1 at the wing tip
	float g = smoothstep(0.0, 1.0, uPose.y), fold = 1.0 - g, ph = uPose.z;
	float lift = uBeat.x + uBeat.y * sin(ph) + uBeat.z * span * span * sin(ph - uBeat.w);
	lift += uSoft.y * span * span * sin(uSoft.x * 5.3 + p.y * 9.0 + p.x * 4.0);   // loose feather tips flutter in the air
	float swing = (uSwing.x + uSwing.y * cos(ph)) * (0.3 + 0.7 * span);
	lift = mix(lift, uSwing.z, fold);
	swing = mix(swing, uSwing.w * (0.3 + 0.7 * span), fold);
	// three layers of the same wing, each a little bigger or smaller and turned a little, make it fuller
	float layer = float(TDInstanceID());
	lift += layer == 1.0 ? 0.07 : (layer == 2.0 ? -0.06 : 0.0);
	swing += layer == 1.0 ? -0.08 : (layer == 2.0 ? 0.07 : 0.0);
	mat3 R = rotY(swing) * rotZ(lift);
	q = (R * q + ROOT) * m;
	vec3 n = (R * (TDNormal() * m)) * m;
	float size = uPlace.z * (0.9 + 0.1 * g) * (layer == 1.0 ? 0.9 : (layer == 2.0 ? 1.07 : 1.0));   // full size from the start
	mat3 B = rotZ(uPose.x) * rotY(uPlace.w);
	// the model's wings reach back along +z: turned half round, they reach back from a body facing +z
	vec3 w = B * (vec3(-q.x, q.y, -q.z) * size + vec3(0.0, 0.0, -uPose.w)) + vec3(uPlace.xy, 0.0);
	oVert.world = w;
	oVert.nrm = B * vec3(-n.x, n.y, -n.z);
	oVert.uv = TDTexCoord(0).xy;
	oVert.span = span;
	gl_Position = TDWorldToProj(vec4(w, 1.0));
}
`;

export const FEATHER_VERTEX = `// The falling feathers: one copy of the feather each, placed, turned and sized by "feather_data" (pixels, y up).
out Vert { vec3 world; vec3 nrm; vec2 uv; float span; } oVert;

void main() {
	vec4 w = TDDeform(vec4(TDPos(), 1.0));
	oVert.world = w.xyz;
	oVert.nrm = TDDeformNorm(TDNormal());
	oVert.uv = TDTexCoord(0).xy;
	oVert.span = TDInstanceColor(vec4(1.0)).a;             // the feather's opacity
	gl_Position = TDWorldToProj(w);
}
`;

export const WING_PIXEL = `// Feathers: white with a cool tint, lit from the front and above, a faint cool rim, the feather detail from the normal
// map, the feather cards made a little fuller and sharper. Where a wing is behind your body (farther than your body's middle) your body hides it. While the wings
// grow they appear as fine dots, filling in from the root out to the tips.
uniform sampler2D sColor;
uniform sampler2D sNormal;
uniform sampler2D sMask;
uniform vec4 uRes;     // xy picture size, z wing roots behind the body middle (pixels), w grow 0..1 (1 for feathers)
uniform vec4 uTint;    // rgb feather colour, a rim light
uniform vec4 uKind;    // x 1 for the falling feathers (opacity from the vertex shader)
in Vert { vec3 world; vec3 nrm; vec2 uv; float span; } iVert;
layout(location = 0) out vec4 fragColor[TD_NUM_COLOR_BUFFERS];  // 0 the picture, 1 what glows

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
	TDCheckDiscard();
	vec4 c = texture(sColor, iVert.uv, -0.6);                    // a little sharper than the plain mip level
	float a = clamp(c.a * 1.5, 0.0, 1.0);                        // fuller feathers
	if (a < 0.15) discard;
	if (uKind.x > 0.5) {                                         // a falling feather: the photo in white, fading in and out
		a *= iVert.span;
		c.rgb = vec3(dot(c.rgb, vec3(0.299, 0.587, 0.114))) * 1.15;
	}
	vec3 n = normalize(iVert.nrm);
	if (!gl_FrontFacing) n = -n;
	// the normal map, with its tangents taken from how the texture runs across the screen
	vec3 dp1 = dFdx(iVert.world), dp2 = dFdy(iVert.world);
	vec2 du1 = dFdx(iVert.uv), du2 = dFdy(iVert.uv);
	vec3 p2 = cross(dp2, n), p1 = cross(n, dp1);
	vec3 T = p2 * du1.x + p1 * du2.x, Bt = p2 * du1.y + p1 * du2.y;
	float k = inversesqrt(max(max(dot(T, T), dot(Bt, Bt)), 1e-12));
	vec3 nm = texture(sNormal, iVert.uv).xyz * 2.0 - 1.0;
	vec3 N = normalize(mat3(T * k, Bt * k, n) * nm);
	vec3 L = normalize(vec3(-0.3, 0.65, 0.7));
	float light = 0.5 + 0.55 * abs(dot(N, L));                  // thin feathers: light comes through from either side
	float rim = pow(1.0 - abs(n.z), 3.0);
	vec3 col = c.rgb * uTint.rgb * light + rim * uTint.a * vec3(0.7, 0.85, 1.0);
	// growing: the wing shows as fine dots that fill in from the root to the tips
	float g = uKind.x > 0.5 ? 1.0 : uRes.w;
	if (g < 1.0) {
		float r = hash(floor(gl_FragCoord.xy / 3.0));
		float edge = g * 1.6 - iVert.span * 0.6;
		if (r > edge) discard;
		col = mix(col, vec3(0.55, 0.9, 1.0), smoothstep(edge - 0.25, edge, r) * 0.8);
	}
	// behind your body: hidden where the body is
	float behind = 1.0 - smoothstep(-0.25 * uRes.z, 0.25 * uRes.z, iVert.world.z);
	float body = texture(sMask, gl_FragCoord.xy / uRes.xy).r;
	a *= 1.0 - behind * body;
	fragColor[0] = TDOutputSwizzle(vec4(col * a, a));
#if TD_NUM_COLOR_BUFFERS > 1
	fragColor[1] = TDOutputSwizzle(vec4(col * a, a));
#endif
}
`;

