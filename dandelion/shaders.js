// The shaders of dandelion.toe (same text as its DATs).

export const GRASS_MAT_VERTEX = `// Grass blades. One instance per blade, placed by its number: back blades high up, small and dark, front blades
// low, tall and lighter; each sways a little, more when someone blows.
uniform vec4 uGrass;    // x blades, y time, z picture aspect, w wind
out vec2 vQ;
out float vShade;

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }

void main() {
	float fi = float(TDInstanceID());
	float depth = hash(fi * 1.3 + 0.2);
	float x = (hash(fi * 2.7 + 1.0) - 0.5) * uGrass.z * 1.05;
	float y0 = mix(-0.22, -0.55, depth);
	float sc = mix(0.35, 1.0, depth);
	float h = sc * mix(0.05, 0.14, hash(fi * 5.1));
	float gust = 0.6 * sin(x * 1.4 - uGrass.y * 0.9) + 0.4 * sin(x * 3.3 - uGrass.y * 1.7 + 1.0);   // the same waves as the flowers
	float lean = (hash(fi * 7.7) - 0.5) * 0.9 + 0.085 * gust + 0.03 * sin(uGrass.y * 1.3 + fi) + uGrass.w * 0.10 * sin(uGrass.y * 2.6 + fi * 0.7);
	vec3 P = TDPos();
	float t = clamp(P.y + 0.5, 0.0, 1.0);
	float side = P.x * 2.0;
	vec2 dir = vec2(sin(lean), cos(lean));
	vec2 pos = vec2(x, y0) + dir * h * t + vec2(lean * h * 0.9 * t * t, -abs(lean) * h * 0.25 * t * t);   // blades curve over
	float w = sc * 0.0065 * (1.0 - t * 0.95);
	vec2 world = pos + vec2(dir.y, -dir.x) * side * w;
	vQ = vec2(side, t);
	vShade = mix(0.82, 1.0, depth) * mix(0.92, 1.05, hash(fi * 3.3));
	gl_Position = TDWorldToProj(vec4(world, 0.0, 1.0));
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const GRASS_MAT_PIXEL = `// A grass blade: dark at the root, lighter towards the tip. Premultiplied alpha.
in vec2 vQ;
in float vShade;
out vec4 oFragColor;

void main() {
	TDCheckDiscard();
	float aa = max(fwidth(vQ.x), 1e-3);
	float a = clamp((1.0 - abs(vQ.x)) / aa, 0.0, 1.0) * mix(0.55, 0.9, vQ.y);   // the camera shows through low down
	vec3 c = mix(vec3(0.52, 0.62, 0.44), vec3(0.80, 0.88, 0.68), vQ.y) * vShade;
	oFragColor = TDOutputSwizzle(vec4(c * a, a));
}
`;

export const STEM_MAT_VERTEX = `// Dandelion stems. One instance per flower (the last one is the flower in the hand): a thin card bent along
// the curve from the stem base through its control point to the head (rows 0 to 2 of sFlowers).
uniform sampler2D sFlowers;
out vec2 vQ;
out float vBright;

vec4 F(int i, int r) { return texelFetch(sFlowers, ivec2(i, r), 0); }

void main() {
	int i = TDInstanceID();
	vec4 h = F(i, 0), b = F(i, 1), m = F(i, 2);
	vec3 P = TDPos();
	float side = P.x * 2.0;
	float t = clamp(P.y + 0.5, 0.0, 1.0);
	vec2 p0 = b.xy, p1 = b.zw, p2 = h.xy;
	vec2 pos = mix(mix(p0, p1, t), mix(p1, p2, t), t);
	vec2 tng = normalize(2.0 * (1.0 - t) * (p1 - p0) + 2.0 * t * (p2 - p1) + vec2(0.0, 1e-6));
	vec2 nrm = vec2(-tng.y, tng.x);
	float w = m.y * mix(1.3, 0.75, t);
	vec2 world = pos + nrm * side * w * 1.5;
	vQ = vec2(side * 1.5, t);
	vBright = m.x;
	if (m.w < 0.5)
		world = vec2(0.0, 100.0);
	gl_Position = TDWorldToProj(vec4(world, 0.0, 1.0));
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const STEM_MAT_PIXEL = `// A dandelion stem: a pale green tube, lit from the left. Premultiplied alpha.
in vec2 vQ;
in float vBright;
out vec4 oFragColor;

void main() {
	TDCheckDiscard();
	float x = abs(vQ.x);
	float aa = max(fwidth(vQ.x), 1e-3);
	float a = clamp((1.0 - x) / aa + 0.5, 0.0, 1.0) * vBright;
	float shade = 0.82 + 0.18 * sqrt(max(0.0, 1.0 - vQ.x * vQ.x)) - 0.08 * vQ.x;
	vec3 c = mix(vec3(0.62, 0.74, 0.54), vec3(0.82, 0.90, 0.70), vQ.y) * shade;
	oFragColor = TDOutputSwizzle(vec4(c * a, a));
}
`;

export const HEAD_MAT_VERTEX = `// Dandelion clocks. One instance per flower: a card around the head (row 0 of sFlowers: position, radius,
// how many seeds are left).
uniform sampler2D sFlowers;
out vec2 vQ;
out float vFull;
out float vBright;
out float vPhase;

const float SPREAD = 1.4;   // the card is a little larger than the head, for the tufts

vec4 F(int i, int r) { return texelFetch(sFlowers, ivec2(i, r), 0); }

void main() {
	int i = TDInstanceID();
	vec4 h = F(i, 0), m = F(i, 2), x = F(i, 3);
	vec2 c = TDPos().xy * 2.0 * SPREAD;
	vec2 world = h.xy + c * h.z;
	if (m.z < 0.5)
		world = vec2(0.0, 100.0);
	vQ = c;
	vFull = h.w;
	vBright = m.x;
	vPhase = x.x;
	gl_Position = TDWorldToProj(vec4(world, 0.0, 1.0));
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const HEAD_MAT_PIXEL = `// A dandelion clock: fine white seed stalks radiating from a small brown centre, each ending in a soft
// tuft; stalks seen end on look shorter, so the ball reads round. Seeds that have flown are left out
// (vFull = share still there). Premultiplied alpha.
in vec2 vQ;
in float vFull;
in float vBright;
in float vPhase;
out vec4 oFragColor;

const float K = 64.0;

float hash(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }

void main() {
	TDCheckDiscard();
	vec2 q = vQ;
	float r = length(q);
	float th = atan(q.y, q.x);
	float k0 = floor(th / 6.2831853 * K + 0.5);
	float a = 0.0;
	for (int j = -2; j <= 2; j++) {
		float k = k0 + float(j);
		float kk = mod(k + K, K);
		if (hash(kk + vPhase * 13.0) > vFull)
			continue;
		float ang = (k + (hash(kk * 3.1 + vPhase) - 0.5) * 0.6) / K * 6.2831853;
		float len = mix(0.55, 1.0, hash(kk * 7.3 + vPhase));
		vec2 dir = vec2(cos(ang), sin(ang));
		float along = dot(q, dir);
		float across = abs(q.x * dir.y - q.y * dir.x);
		float fw = fwidth(across) + 1e-4;
		float stalk = (1.0 - smoothstep(0.010, 0.010 + fw, across)) * step(0.12, along) * step(along, len);
		vec2 dq = q - dir * len;
		float tuft = (1.0 - smoothstep(0.0, 0.17, length(dq))) * (0.55 + 0.45 * cos(atan(dq.y, dq.x) * 7.0 + kk));
		a = max(a, max(stalk * 0.7, tuft * 0.85));
	}
	float core = 1.0 - smoothstep(0.09, 0.13, r);
	float glow = exp(-r * r * 2.5) * 0.22 * vFull;
	float alpha = clamp(a + glow, 0.0, 1.0);
	vec3 c = vec3(0.97, 0.98, 1.0) * alpha;
	c = mix(c, vec3(0.42, 0.36, 0.26), core * 0.9);
	alpha = max(alpha, core);
	oFragColor = TDOutputSwizzle(vec4(c, alpha) * vBright);
}
`;

export const SEED_MAT_VERTEX = `// Flying seeds. One instance per seed slot (seeds_tex: first half position, size, alpha; second half how far
// it has turned into a character, which character, rotation). A seed turning into a character stops
// spinning and takes the size of one character of the horse.
uniform vec4 uSeed;     // x character height (picture heights), y slots per row
uniform sampler2D sSeeds;
out vec2 vQ;
out float vMorph;
out float vAlpha;
flat out int vGlyph;

void main() {
	int i = TDInstanceID();
	int n = int(uSeed.y);
	vec4 a = texelFetch(sSeeds, ivec2(i % n, i / n), 0);
	vec4 b = texelFetch(sSeeds, ivec2(i % n, i / n + n / 2), 0);
	float morph = b.x;
	float half_ = mix(a.z, uSeed.x * 0.4 * b.w, morph);
	float ang = b.z * (1.0 - morph);
	vec2 c = TDPos().xy * 2.0;
	vec2 rc = vec2(c.x * cos(ang) - c.y * sin(ang), c.x * sin(ang) + c.y * cos(ang));
	vec2 world = a.xy + rc * half_ * vec2(mix(1.0, 0.8, morph), 1.0);
	if (a.w <= 0.001)
		world = vec2(0.0, 100.0);
	vQ = c;
	vMorph = morph;
	vAlpha = a.w;
	vGlyph = int(b.y + 0.5);
	gl_Position = TDWorldToProj(vec4(world, 0.0, 1.0));
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const SEED_MAT_PIXEL = `// One dandelion seed (a fan of white hairs on a thin stalk, a brown seed at the foot) that can turn into a
// character of the horse (glyphs.png). Premultiplied alpha.
uniform sampler2D sGlyphs;
in vec2 vQ;
in float vMorph;
in float vAlpha;
flat in int vGlyph;
out vec4 oFragColor;

void main() {
	TDCheckDiscard();
	vec2 q = vQ;
	vec2 d = q - vec2(0.0, 0.15);
	float r = length(d);
	float ang = atan(d.x, d.y);
	float k = clamp(floor(ang / 0.24 + 0.5), -5.0, 5.0);
	float a0 = k * 0.24;
	float across = r * abs(sin(ang - a0));
	float fw = fwidth(across) + 1e-3;
	float hair = (1.0 - smoothstep(0.025, 0.025 + fw, across)) * step(0.0, cos(ang - a0)) * (1.0 - smoothstep(0.72, 0.85, r));
	float tip = (1.0 - smoothstep(0.0, 0.12, length(d - 0.8 * vec2(sin(a0), cos(a0))))) * 0.6;
	float stalk = (1.0 - smoothstep(0.02, 0.02 + fwidth(q.x) + 1e-3, abs(q.x))) * step(-0.55, q.y) * step(q.y, 0.15);
	float seed = 1.0 - smoothstep(0.8, 1.1, length((q - vec2(0.0, -0.72)) / vec2(0.08, 0.17)));
	float sa = max(max(hair, tip) * 0.9, max(stalk * 0.7, seed));
	vec3 sc = mix(vec3(0.97, 0.98, 1.0), vec3(0.50, 0.40, 0.28), seed);
	ivec2 s = textureSize(sGlyphs, 0);
	vec2 gq = clamp(q * 0.42 + 0.5, 0.0, 1.0);                 // the character's ink fills the card
	int col = vGlyph % 32, row = vGlyph / 32;                  // glyphs.png: rows of 32 tiles of 32 x 40
	vec2 tuv = vec2((float(col) + gq.x) * 32.0, float(s.y) - (float(row) + 1.0 - gq.y) * 40.0) / vec2(s);
	float ga = clamp(textureLod(sGlyphs, tuv, 0.6).r * 1.4, 0.0, 1.0);   // a little bolder
	vec3 gc = vec3(0.98, 0.96, 0.90);
	float alpha = mix(sa, ga, vMorph) * vAlpha;
	vec3 c = mix(sc, gc, vMorph) * alpha;
	if (alpha < 0.003)
		discard;
	oFragColor = TDOutputSwizzle(vec4(c, alpha));
}
`;

export const COMPOSE_PIXEL = `// Final picture: the camera as it is, and over it the whole garden (grass, stems, flower heads), the seeds and the
// horse with their glow (the glow adds light around them; the camera itself is left as it is).
// Inputs: 0 camera, 1 garden, seeds and horse (premultiplied), 2 their glow (the bloom alone, added as light)
out vec4 fragColor;

void main() {
	vec2 uv = vUV.st;
	vec3 col = texture(sTD2DInputs[0], uv).rgb;
	vec4 g = texture(sTD2DInputs[1], uv);
	vec3 glow = texture(sTD2DInputs[2], uv).rgb;
	col = col * (1.0 - g.a) + g.rgb + glow * (1.0 - 0.85 * g.a);   // the glow shines around the flowers, not over their strands
	fragColor = TDOutputSwizzle(vec4(col, 1.0));
}
`;
