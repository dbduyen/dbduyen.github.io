// The shaders, as in the TouchDesigner version.

export const DRAGON_VERTEX = `// The dragon's skin on its bones: every point follows up to four bones (their matrices come from "bones", one row a bone).
// "skin" holds three texels a point: its bones, its weights, and what it is (x kind: 0 skin .. 1 wing leather, 2 teeth and
// claws, 3 eyes, 4 and up a scale; y, z where on that scale; w how far from the chest, 0 to 1 at the tips).
uniform sampler2D sSkin;
uniform sampler2D sBones;
out Vert { vec3 world; vec3 nrm; vec3 bind; vec2 uv; vec4 what; } oVert;

void main() {
	vec3 tc = TDTexCoord(0);
	int k = int(tc.z + 0.5) * 3;
	vec4 b = texelFetch(sSkin, ivec2(k % 1200, k / 1200), 0);
	k++;
	vec4 w = texelFetch(sSkin, ivec2(k % 1200, k / 1200), 0);
	k++;
	vec4 r0 = vec4(0.0), r1 = vec4(0.0), r2 = vec4(0.0);
	for (int i = 0; i < 4; i++) {
		if (w[i] <= 0.0) continue;
		int j = int(b[i] + 0.5);
		r0 += w[i] * texelFetch(sBones, ivec2(0, j), 0);
		r1 += w[i] * texelFetch(sBones, ivec2(1, j), 0);
		r2 += w[i] * texelFetch(sBones, ivec2(2, j), 0);
	}
	vec4 p = vec4(TDPos(), 1.0);
	vec3 n = TDNormal();
	oVert.world = vec3(dot(r0, p), dot(r1, p), dot(r2, p));
	oVert.nrm = vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n));
	oVert.bind = p.xyz;
	oVert.uv = tc.xy;
	oVert.what = texelFetch(sSkin, ivec2(k % 1200, k / 1200), 0);
	gl_Position = TDWorldToProj(vec4(oVert.world, 1.0));
}
`;

export const DRAGON_PIXEL = `// The dragon keeps its own colours. Blue light shines out from under its scales, along its outline and through the wing
// leather; before it breathes fire the light rises from the chest through the throat. It appears and goes as the finest
// dots, solid at once behind their front, that fill in from the chest out to the tips. What is behind the person is hidden by the person.
uniform sampler2D sColor;
uniform sampler2D sDetail;   // red, green: the normal map; blue: not used
uniform sampler2D sMask;     // the person
uniform vec4 uRes;           // xy picture size, z time, w filled in 0..1
uniform vec4 uPlane;         // what is farther than this is behind the person: x for head and neck, w for the rest; y how soft that is, z person mask on
uniform vec4 uGlow;          // x light under the scales, y outline, z light rising before the fire 0..1, w fire 0..1
uniform vec4 uMouth;         // xyz where the fire comes out, w brightness of the model's own colours
in Vert { vec3 world; vec3 nrm; vec3 bind; vec2 uv; vec4 what; } iVert;
layout(location = 0) out vec4 fragColor[TD_NUM_COLOR_BUFFERS];  // 0 the picture, 1 what glows

const vec3 EYE = vec3(0.0, 0.0, 46.0);
const vec3 BLUE = vec3(0.50, 0.74, 1.0), ICE = vec3(0.72, 0.88, 1.0), DOT = vec3(0.55, 0.90, 1.0);      // pale, like moonlight on white feathers

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 hash3(vec3 p) {
	p = fract(p * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yxz + 33.33);
	return fract((p.xxy + p.yxx) * p.zyx);
}

// small pebble scales on the head, hands and feet: x distance to the nearest edge, y a number for each scale
vec2 pebbles(vec3 p) {
	vec3 i = floor(p), f = fract(p);
	float a = 9.0, b = 9.0, id = 0.0;
	for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
		vec3 g = vec3(x, y, z), h = hash3(i + g);
		vec3 r = g + 0.15 + 0.7 * h - f;
		float d = dot(r, r);
		if (d < a) { b = a; a = d; id = h.x; } else if (d < b) b = d;
	}
	return vec2(sqrt(b) - sqrt(a), id);
}

void main() {
	TDCheckDiscard();
	float kind = iVert.what.x, far = iVert.what.w, g = uRes.w;
	// appearing and going: fine dots, from the chest to the tips
	float dots = 0.0;
	if (g < 1.0) {
		float r = hash(floor(gl_FragCoord.xy));                            // one dot a pixel: as many as there can be, it is a solid body
		float edge = g * 2.6 - far * 1.6;
		edge = edge <= 0.0 ? 0.0 : 0.30 + 0.72 * pow(min(edge, 1.0), 0.6);     // dense at its very front
		if (r > edge) discard;
		dots = smoothstep(edge - 0.45, edge, r);
	}
	float a = smoothstep(3.0, 13.0, EYE.z - iVert.world.z);                // a wing that sweeps past the camera is seen through
	if (uPlane.z > 0.5) {
		float person = smoothstep(0.35, 0.65, texture(sMask, gl_FragCoord.xy / uRes.xy).r);
		float limit = mix(uPlane.w, uPlane.x, smoothstep(-5.6, -7.2, iVert.bind.z));
		a *= 1.0 - person * (1.0 - smoothstep(limit - uPlane.y, limit + uPlane.y, iVert.world.z));
	}
	if (a < 0.02) discard;
	bool plate = kind > 3.9, eye = kind > 2.5 && kind < 3.5;
	float leather = kind < 1.5 ? clamp(kind, 0.0, 1.0) : 0.0;
	vec3 base = texture(sColor, iVert.uv, -0.5).rgb;
	vec3 det = texture(sDetail, iVert.uv).rgb;
	vec3 V = normalize(EYE - iVert.world);
	vec3 n = normalize(iVert.nrm);
	if (dot(n, V) < 0.0) n = -n;
	vec3 N = n;
	float gap = 0.0, shade = 1.0, gloss = 0.35;
	if (plate) {
		float id = (kind - 4.0) / 0.9;
		float x = iVert.what.y, y = iVert.what.z;
		shade = (0.80 + 0.42 * id) * mix(0.62, 1.12, smoothstep(-0.45, 0.65, x)) * (1.0 - 0.22 * smoothstep(0.25, 0.52, abs(y)));
		gap = smoothstep(0.02, -0.42, x) + 0.35 * smoothstep(0.40, 0.54, abs(y));
		gloss = 0.75;
	} else if (!eye) {
		vec3 dp1 = dFdx(iVert.world), dp2 = dFdy(iVert.world);
		vec2 du1 = dFdx(iVert.uv), du2 = dFdy(iVert.uv);
		vec3 p2 = cross(dp2, n), p1 = cross(n, dp1);
		vec3 T = p2 * du1.x + p1 * du2.x, B = p2 * du1.y + p1 * du2.y;
		float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
		vec2 m = det.rg * 2.0 - 1.0;
		N = normalize(n + (T * k * m.x + B * k * m.y) * 0.9);
		if (kind < 1.5 && leather < 0.6) {
			float bone = smoothstep(0.16, 0.34, dot(base, vec3(0.333)));     // horns and teeth stay smooth
			vec2 q = pebbles(iVert.bind * 5.5);
			float e = 1.0 - smoothstep(0.03, 0.26, q.x), on = (1.0 - bone) * (1.0 - leather / 0.6);
			shade = mix(1.0, (0.72 + 0.5 * q.y) * (1.0 - 0.45 * e), on);
			gap = 0.55 * e * on;
			N = normalize(N + (vec3(q.y, fract(q.y * 7.3), fract(q.y * 3.1)) - 0.5) * 0.35 * on);
		}
	}
	// light: a soft key from above the camera, a cooler fill, the fire's own light
	vec3 L = normalize(vec3(-0.35, 0.70, 0.62));
	float nl = max(dot(N, L), 0.0), wrap = 0.5 + 0.5 * dot(N, L), sky = 0.5 + 0.5 * N.y;
	vec3 H = normalize(L + V);
	float nh = max(dot(N, H), 0.0), nv = max(dot(N, V), 0.0);
	vec3 own = base * uMouth.w / (1.0 + base * uMouth.w * 0.62) * shade;      // the dark hide lifted, the bone not washed out
	vec3 col = own * (0.80 * nl + 0.30 * wrap * wrap + 0.24 * sky);
	col += gloss * (0.10 * pow(nh, 18.0) + 0.16 * pow(nh, 70.0)) * vec3(0.85, 0.92, 1.0) * (0.4 + own);
	vec3 M = uMouth.xyz - iVert.world;
	float md = dot(M, M) / 10.8;
	float lit = (0.25 + 0.75 * max(dot(N, normalize(M)), 0.0)) * 22.0 / (6.0 + md);
	col += own * ICE * min(lit, 1.2) * uGlow.w * 0.16;
	// the blue light
	float t = uRes.z;
	float wave = 0.62 + 0.38 * sin(far * 11.0 - t * 1.9 + 0.6 * sin(t * 0.37));
	float rim = pow(1.0 - nv, 4.0) * (plate ? 0.6 : 1.0) * (1.0 - 0.6 * leather);
	float inner = 0.0;                                                     // chest and throat, rising with the breath
	if (uGlow.z > 0.0) {
		float along = clamp((1.5 - iVert.bind.z) / 11.0, 0.0, 1.0);        // 0 at the chest, 1 at the head
		float side = 1.0 - smoothstep(1.4, 3.6, abs(iVert.bind.x));
		inner = side * smoothstep(4.5, 1.5, iVert.bind.z) * smoothstep(along - 0.35, along + 0.1, uGlow.z * 1.25) * uGlow.z * (1.0 - leather);
	}
	vec3 glow = BLUE * gap * uGlow.x * wave * (1.0 + 0.8 * inner);
	glow += mix(BLUE, ICE, rim) * rim * uGlow.y * (0.75 + 0.25 * wave) * (1.0 - 0.55 * leather);
	glow += BLUE * leather * uGlow.x * (0.03 + 0.10 * (1.0 - nv) * (1.0 - nv)) * wave;
	glow += mix(BLUE, ICE, 0.5) * inner * (0.03 + 0.38 * gap);
	if (eye) {
		glow += base * 1.3;
		col += base * 0.8;
	}
	glow += DOT * dots * 0.8;
	vec3 shine = col * vec3(0.72, 0.88, 1.0) * 0.55;                       // all of it glows softly in its own colours
	col = mix(col, DOT, dots * 0.6) + glow;
	fragColor[0] = TDOutputSwizzle(vec4(min(col, 1.0) * a, a));
#if TD_NUM_COLOR_BUFFERS > 1
	fragColor[1] = TDOutputSwizzle(vec4(min(glow + shine, 1.0) * a, a));
#endif
}
`;

export const FIRE = `// Blue fire made of real flame. "flame_data" holds the puffs of burning gas the brain throws out of the mouth: row 0 where (x, y in
// picture widths from the middle, z size, w how much is in front of the person), row 1 (x age 0..1, y a number of its own, z heat,
// w how much gas), row 2 (xy the way it flies in the picture, z how stretched, w how fast). The puffs only say where the fire is, how
// hot and where it streams. The flames themselves are photos of flame (input 4), carried along by that stream; their heat is
// coloured again in the dragon's own pale blue. Fire is light: where it is cool it is thin, never dark.
uniform vec4 uCount;      // x how many, y time
out vec4 fragColor;
const vec3 DEEP = vec3(0.26, 0.52, 0.95), BLUE = vec3(0.50, 0.74, 1.0), ICE = vec3(0.72, 0.88, 1.0);

vec3 burn(float t) {
	vec3 c = mix(DEEP, BLUE, smoothstep(0.05, 0.40, t));
	c = mix(c, ICE, smoothstep(0.35, 0.70, t));
	return mix(c, vec3(1.04), smoothstep(0.72, 1.05, t));
}

vec2 fold(vec2 p) { return abs(mod(p + 1.0, 4.0) - 2.0) - 1.0; }      // past its edge a photo goes on as its own mirror picture

float flame(vec2 p, float k) {                                         // how hot the photo is there; k: which of the four
	vec2 cell = vec2(mod(k, 2.0), floor(k / 2.0));
	vec3 f = textureLod(sTD2DInputs[4], (clamp(fold(p) * 0.5 + 0.5, 0.012, 0.988) + cell) / 2.0, 0.0).rgb;
	return f.r * 0.12 + f.g * 0.48 + f.b * 0.40;
}

void main() {
	int n = int(uCount.x + 0.5);
	vec2 q = (vUV.st - 0.5) * vec2(1.0, 0.5625);
	float person = smoothstep(0.35, 0.65, texture(sTD2DInputs[1], vUV.st).r), ti = uCount.y;
	float D = 0.0, H = 0.0, Y = 0.0;
	vec2 flow = vec2(0.0);
	for (int i = 0; i < n; i++) {
		vec4 a = texelFetch(sTD2DInputs[0], ivec2(i, 0), 0);
		vec4 c = texelFetch(sTD2DInputs[0], ivec2(i, 2), 0);
		vec2 d = q - a.xy;
		float lim = a.z * (1.0 + c.z);
		if (dot(d, d) > lim * lim) continue;
		vec2 p = vec2(dot(d, c.xy) / (1.0 + c.z), dot(d, vec2(-c.y, c.x))) / a.z;
		float r2 = dot(p, p);
		if (r2 > 1.0) continue;
		vec4 b = texelFetch(sTD2DInputs[0], ivec2(i, 1), 0);
		float k = (1.0 - r2) * (1.0 - r2) * b.w * (1.0 - person * (1.0 - a.w));
		D += k;
		H += k * b.z;
		Y += k * (1.0 - smoothstep(0.10, 0.45, b.x));
		flow += k * c.xy * c.w;
	}
	if (D < 0.003) {
		fragColor = vec4(0.0);
		return;
	}
	vec2 fl = flow / D;
	float heat = H / D, young = Y / D, dens = 1.0 - exp(-D * 1.15);
	// the photos stream with the fire: two of them, each carried along for a moment and then started again, so it never stands still
	vec2 w = texture(sTD2DInputs[2], q * 1.1 + vec2(ti * 0.07, -ti * 0.05)).rg - 0.5;
	float f = 0.0, fine = 0.0;
	for (int j = 0; j < 2; j++) {
		float ph = fract(ti * 1.5 + 0.5 * float(j)), turn = floor(ti * 1.5 + 0.5 * float(j));
		vec2 jump = fract(vec2(turn * 0.371 + 0.2 * float(j), turn * 0.713)) * 4.0;
		float wt = 1.0 - abs(2.0 * ph - 1.0);
		vec2 at = q - fl * (ph - 0.5) * 0.55 + w * 0.10;
		f += wt * flame(at / 0.34 + jump, 2.0 + mod(turn + float(j), 2.0));
		fine += wt * flame(at / 0.13 - fl * (ph - 0.5) * 0.8 + jump.yx, 3.0 - mod(turn, 2.0));
	}
	f = smoothstep(0.06, 0.80, f * 0.72 + fine * 0.48);
	// thin at its rim, where it breaks up into tongues
	float body = smoothstep(0.0, 0.42, dens + (f - 0.55) * 0.75 * (1.0 - 0.6 * dens));
	float t = clamp(body * (0.16 + 1.10 * f) * (0.55 + 0.55 * dens) * heat * (1.0 + 0.5 * young), 0.0, 1.2);
	float light = body * (0.30 + 0.70 * smoothstep(0.05, 0.55, t));
	float cover = body * smoothstep(0.10, 0.62, t);                          // only where it is hot does it hide what is behind it
	fragColor = TDOutputSwizzle(vec4(burn(t) * (0.58 + 0.55 * t) * light, cover * 0.96));
}
`;

export const BURNT = `// Where the fire has burnt the picture. It adds up over the last frames ("burnt_before"): red how charred, green how much it still burns (it goes out slowly).
// The corners and edges take the most; the middle, where the person sits, never burns. How it looks (ragged, the way paper burns) is drawn in "picture".
uniform vec4 uStep;      // x seconds since the last frame, y healing (1 when the dragon is gone)
out vec4 fragColor;
void main() {
	vec2 uv = vUV.st;
	vec4 was = texture(sTD2DInputs[0], uv);
	vec4 fire = texture(sTD2DInputs[1], uv);
	vec2 c = (uv - 0.5) * 2.0;
	float n = texture(sTD2DInputs[2], uv * vec2(0.9, 0.5)).r * 0.65 + texture(sTD2DInputs[2], uv * vec2(2.6, 1.5) + 0.3).g * 0.35;
	float far = pow(pow(abs(c.x), 2.6) + pow(abs(c.y), 2.6) * 0.75, 1.0 / 2.6) + (n - 0.5) * 0.75;
	float corner = smoothstep(0.70, 1.12, far);
	float heat = smoothstep(0.10, 0.80, max(fire.g, fire.b));
	float dt = uStep.x;
	float char_ = was.r + heat * corner * dt * 0.75 * (0.5 + 1.0 * n) + was.g * smoothstep(0.12, 0.35, was.r) * dt * 0.05;   // and it goes on eating in for a while, slowly
	char_ = clamp(char_ - dt * uStep.y * 0.55, 0.0, 1.0);
	float hot = max(was.g * exp(-dt * 0.19), min(1.0, heat * corner * 1.5));
	fragColor = TDOutputSwizzle(vec4(char_, hot, 0.0, 1.0));
}
`;

export const LIGHT = `// What shines, made small for the glow: the dragon's blue light, the fire, the glowing ash and the burning corners. Alpha is the person.
uniform vec4 uMix;      // x dragon, y fire, z ash, w what still burns in the corners
out vec4 fragColor;
void main() {
	vec3 a = texture(sTD2DInputs[0], vUV.st).rgb, f = texture(sTD2DInputs[1], vUV.st).rgb, e = texture(sTD2DInputs[3], vUV.st).rgb;
	vec4 b = texture(sTD2DInputs[4], vUV.st);
	float person = texture(sTD2DInputs[2], vUV.st).r;
	vec3 burning = vec3(0.50, 0.74, 1.0) * b.g * b.g * smoothstep(0.25, 0.60, b.r) * (1.0 - person);
	fragColor = TDOutputSwizzle(vec4(a * uMix.x + f * uMix.y + e * uMix.z + burning * uMix.w, person));
}
`;

export const COMPOSE = `// The picture: the camera (a little darker while the dragon is there), the dragon, the fire, and their blue light on
// everything: a soft glow in the air and a thin blue edge around the person. Where the fire has burnt the picture it is black, and glowing ash flies.
uniform vec4 uMix;      // x how much the dragon is there 0..1, y fire 0..1, z glow, w person mask on
out vec4 fragColor;
uniform vec4 uTime;     // x time
const vec3 BLUE = vec3(0.50, 0.74, 1.0), ICE = vec3(0.72, 0.88, 1.0), DEEP = vec3(0.26, 0.52, 0.95);
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
	vec2 uv = vUV.st;
	vec3 cam = texture(sTD2DInputs[0], uv).rgb;
	vec4 dragon = texture(sTD2DInputs[1], uv);
	vec4 fire = texture(sTD2DInputs[2], uv);
	vec4 near = texture(sTD2DInputs[3], uv), wide = texture(sTD2DInputs[4], uv);
	float person = texture(sTD2DInputs[5], uv).r * uMix.w;
	// burnt, the way paper burns: it chars from the corners inward with a ragged edge, and a thin line glows where it is burning now.
	// Ahead of that line the picture is scorched dark; behind it everything glows like the tip of a cigarette until it has burnt out, then it is black char under grey ash.
	vec4 bt = texture(sTD2DInputs[6], uv);
	if (bt.r > 0.003) {
		vec2 wp = uv * vec2(1.778, 1.0);
		vec2 bend = (texture(sTD2DInputs[7], wp * 0.31 + 0.13).rg - 0.5) * 0.30;
		vec2 a1 = wp * 0.55 + bend, a2 = wp * 1.9 + bend * 2.0 + 0.4;
		const vec2 E = vec2(0.012, 0.0);
		float n1 = 0.25 * (texture(sTD2DInputs[7], a1 + E.xy).r + texture(sTD2DInputs[7], a1 - E.xy).r + texture(sTD2DInputs[7], a1 + E.yx).r + texture(sTD2DInputs[7], a1 - E.yx).r);
		float n2 = 0.25 * (texture(sTD2DInputs[7], a2 + E.xy).g + texture(sTD2DInputs[7], a2 - E.xy).g + texture(sTD2DInputs[7], a2 + E.yx).g + texture(sTD2DInputs[7], a2 - E.yx).g);
		float n3 = texture(sTD2DInputs[7], wp * 5.3 + bend * 3.0 + 0.2).b, n4 = texture(sTD2DInputs[7], wp * 14.0 + 0.7).r;
		float rag = clamp((0.56 * n1 + 0.32 * n2 + 0.09 * n3 + 0.03 * n4 - 0.36) / 0.24, 0.0, 1.0);
		float v = bt.r * 1.3 - (0.12 + 0.80 * rag);                         // above 0 it has burnt through
		float keep = 1.0 - person;
		float scorch = smoothstep(-0.30, 0.0, v), burnt = smoothstep(0.0, 0.012, v), deep = smoothstep(0.02, 0.30, v);
		cam = mix(cam, cam * vec3(0.32, 0.26, 0.22), keep * scorch * 0.9);  // scorched: darker and a little brown
		cam = mix(cam, cam * 0.22, keep * scorch * scorch * scorch);
		float grain = hash(floor(uv * vec2(1280.0, 720.0)));
		float fleck = smoothstep(0.50, 0.78, clamp((0.6 * n3 + 0.4 * n4 - 0.36) / 0.26, 0.0, 1.0));
		vec3 coal = vec3(0.016, 0.016, 0.018) + 0.012 * grain;
		coal = mix(coal, vec3(0.13, 0.135, 0.15) * (0.6 + 0.8 * n4), fleck * deep * 0.55);     // grey ash lies on it
		// It burns like the tip of a cigarette: all of it glows, mottled with flecks of ash, and breathes. Each spot goes out at its own
		// time, and only where the glow has died is it black.
		float hot = bt.g;
		float m5 = clamp((texture(sTD2DInputs[7], wp * 3.1 + bend * 2.0 + 0.5).g - 0.22) / 0.48, 0.0, 1.0);
		float m6 = clamp((texture(sTD2DInputs[7], wp * 7.0 + bend + 0.9).b - 0.22) / 0.48, 0.0, 1.0);
		float breath = 0.80 + 0.20 * sin(uTime.x * 1.6 + n2 * 12.0 + n1 * 7.0) * sin(uTime.x * 0.7 + m5 * 9.0);
		float live = clamp(hot * 1.20 - 0.90 * (0.55 * m6 + 0.45 * m5) * (1.0 - 0.4 * hot * hot), 0.0, 1.0) * breath;
		float ember = smoothstep(0.0, 0.16, live);
		vec3 glow = mix(DEEP * 0.55, mix(BLUE, ICE, smoothstep(0.45, 0.95, live)), smoothstep(0.05, 0.50, live)) * (0.30 + 0.90 * live);
		glow *= 1.0 - 0.80 * fleck * (1.0 - 0.3 * live);                                       // ash on the glowing face
		glow += vec3(1.0) * smoothstep(0.80, 1.0, live) * (1.0 - fleck) * 0.15;                 // hottest, nearly white
		float line = exp(-abs(v - 0.010) * 60.0) * hot * smoothstep(0.20, 0.55, m5 + 0.45 * hot);   // the edge where it eats on is the brightest
		cam = mix(cam, mix(coal, coal * 0.4 + glow, ember), keep * burnt);
		cam += keep * line * ICE * 1.4;
	}
	vec3 air = near.rgb * 0.55 + wide.rgb * 0.75;
	cam *= 1.0 - 0.30 * uMix.x - 0.10 * uMix.y;
	cam += cam * wide.rgb * 2.0;                                              // the room is lit blue
	float edge = person * clamp((1.0 - near.a) * 2.2, 0.0, 1.0);
	cam += edge * (wide.rgb * 1.5 + near.rgb * 0.8) * (0.35 + cam);
	vec3 col = cam * (1.0 - dragon.a) + dragon.rgb;
	col += air * uMix.z * (1.0 - 0.55 * person * (1.0 - uMix.y));
	col = col * (1.0 - fire.a) + fire.rgb;
	vec4 ember = texture(sTD2DInputs[8], uv);
	col = col * (1.0 - ember.a) + ember.rgb;
	col = col / (1.0 + max(max(col.r, max(col.g, col.b)) - 1.0, 0.0) * 0.55);  // bright blue goes to white, not to a flat colour
	fragColor = TDOutputSwizzle(vec4(clamp(col, 0.0, 1.0), 1.0));
}
`;

export const EMBER_VERTEX = `// Ash in the air, floating the way smoke goes: one small square for each flake or spark, hardly drawn out the way it floats. "ember_data" holds for each: row 0 where it is
// and how large, row 1 (xy how far it is drawn out, z heat: 1..0 glowing, below 0 burnt out, w how much of it is there), row 2 its own number.
uniform sampler2D sData;
out Vert { vec2 q; vec4 look; float z; } oVert;

void main() {
	int i = TDInstanceID();
	vec4 a = texelFetch(sData, ivec2(i, 0), 0), b = texelFetch(sData, ivec2(i, 1), 0), c = texelFetch(sData, ivec2(i, 2), 0);
	vec2 q = TDPos().xy * 2.0;
	float len = length(b.xy), wide = a.w * 1.6;                // room for its glow and its corners
	vec2 dir = len > 1e-4 ? b.xy / len : vec2(1.0, 0.0);
	vec3 w = a.xyz + vec3(dir * q.x * (wide + 0.5 * len) + vec2(-dir.y, dir.x) * q.y * wide, 0.0);
	oVert.q = vec2(q.x * (wide + 0.5 * len) / a.w, q.y * 1.6);  // in grains
	oVert.look = vec4(b.z, b.w, c.x, 0.5 * len / a.w);
	oVert.z = a.z;
	gl_Position = b.w > 0.0 ? TDWorldToProj(vec4(w, 1.0)) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const EMBER_PIXEL = `// Ash in the air, in the same pale blue as the fire and the dragon's light. Three in ten are flakes of burnt stuff: black, torn, tumbling,
// with a line of glow that eats in from the edge and leaves grey ash behind. The rest are fine sparks.
uniform sampler2D sMask;     // the person
uniform vec4 uRes;           // xy picture size, z time, w person mask on
in Vert { vec2 q; vec4 look; float z; } iVert;
out vec4 fragColor;
const vec3 BLUE = vec3(0.50, 0.74, 1.0), ICE = vec3(0.72, 0.88, 1.0);

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float shard(vec2 p, float id) {          // a piece with corners: below 0 inside
	float d = -1.0;
	for (int i = 0; i < 5; i++) {
		float a = (float(i) + 0.8 * fract(id * 7.31 + float(i) * 0.37)) * 1.2566 + id * 6.283;
		d = max(d, dot(p, vec2(cos(a), sin(a))) - (0.42 + 0.50 * fract(id * 13.7 + float(i) * 0.71)));
	}
	return d;
}

void main() {
	TDCheckDiscard();
	float heat = iVert.look.x, much = iVert.look.y, id = iVert.look.z, tail = iVert.look.w, t = uRes.z;
	vec2 q = iVert.q;
	float seen = much;
	if (uRes.w > 0.5) seen *= 1.0 - smoothstep(0.35, 0.65, texture(sMask, gl_FragCoord.xy / uRes.xy).r) * (1.0 - smoothstep(-1.5, 1.5, iVert.z));
	vec3 col = vec3(0.0);
	float a = 0.0;
	if (id < 0.3) {
		float turn = sin(t * (0.7 + 1.5 * fract(id * 31.0)) + id * 50.0);                       // it tumbles as it floats
		float lean = t * (0.3 + 0.5 * fract(id * 17.0)) * (fract(id * 91.0) < 0.5 ? 1.0 : -1.0);
		vec2 r = vec2(q.x * cos(lean) - q.y * sin(lean), q.x * sin(lean) + q.y * cos(lean));
		vec2 p = vec2(r.x, r.y / max(0.22, abs(turn)));
		vec2 fp = p * 2.6 + id * 100.0;
		float n = 0.6 * noise(fp) + 0.4 * noise(fp * 2.7 + 3.0);                                 // torn at the edge, thin in places, wrinkled
		float d = shard(p, id) + (n - 0.42) * 0.55;
		float body = smoothstep(0.05, -0.05, d);
		float left = clamp(heat, 0.0, 1.0);                                                      // 1 just lit .. 0 burnt out
		float at = -(1.0 - left) * 0.50;                                                         // the glow eats in from the edge
		float line = exp(-abs(d - at) * 11.0) * smoothstep(0.0, 0.15, left) * smoothstep(0.30, 0.60, noise(fp * 1.6 + 9.0) + 0.3 * left);
		float ashy = smoothstep(at - 0.03, at + 0.06, d);                                        // outside that line it is burnt out: grey ash
		vec3 flake = mix(vec3(0.030, 0.030, 0.034), vec3(0.16, 0.17, 0.19), ashy * 0.8) * (0.55 + 0.9 * n);
		a = body * mix(0.80, 0.45, ashy) * (1.0 + min(heat, 0.0) * 0.7);                         // ash crumbles: it thins
		col = flake * a + mix(BLUE, ICE, 0.6) * line * body * 1.4 * (0.8 + 0.2 * sin(t * 9.0 + id * 70.0));
	} else if (heat > 0.0) {
		float bright = 0.22 + 0.78 * pow(fract(id * 53.0), 2.0);                                 // most are faint, a few bright
		float r = length(vec2(max(abs(q.x) - tail, 0.0), q.y));
		float flick = 0.70 + 0.30 * sin(t * (6.0 + 11.0 * fract(id * 29.0)) + id * 90.0);
		vec3 c = mix(BLUE, ICE, smoothstep(0.2, 0.7, heat));
		col = (mix(c, vec3(1.0), 0.5 * smoothstep(0.5, 1.0, heat) * bright) * smoothstep(1.0, 0.2, r) * 1.3 + c * pow(max(0.0, 1.0 - r / 1.6), 3.0) * 0.2)
			* (0.2 + 0.8 * heat) * bright * flick;
	}
	if (a * seen < 0.003 && dot(col, vec3(1.0)) * seen < 0.003) discard;
	fragColor = TDOutputSwizzle(vec4(col * seen, a * seen));
}
`;
