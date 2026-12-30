// The shaders of the letter cloud, first made in TouchDesigner.

export const CELLS_PIXEL = `// One pixel per character cell: what the camera looks like under that cell.
//   x brightness, y detail (edge strength), z coverage (every cell carries a faint character; cells brighter than
//   the picture average, or with detail, carry a full one)
// Input 0: camera (mipmapped, so one lookup averages a whole cell)
uniform vec4 uCells;   // x coverage starts (x average brightness), y full coverage, z detail gain, w faintest coverage
out vec4 fragColor;

float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

void main() {
	vec2 uv = vUV.st;
	vec2 grid = uTDOutputInfo.res.zw;
	vec2 inRes = vec2(textureSize(sTD2DInputs[0], 0));
	float lod = log2(max(1.0, inRes.y / grid.y));
	vec2 e = 1.0 / grid;
	float L = lum(textureLod(sTD2DInputs[0], uv, lod).rgb);
	float gx = lum(textureLod(sTD2DInputs[0], uv + vec2(e.x, 0.0), lod).rgb) - lum(textureLod(sTD2DInputs[0], uv - vec2(e.x, 0.0), lod).rgb);
	float gy = lum(textureLod(sTD2DInputs[0], uv + vec2(0.0, e.y), lod).rgb) - lum(textureLod(sTD2DInputs[0], uv - vec2(0.0, e.y), lod).rgb);
	float mean = lum(textureLod(sTD2DInputs[0], vec2(0.5), 14.0).rgb);
	float D = clamp(length(vec2(gx, gy)) * uCells.z, 0.0, 1.0);
	float A = mix(uCells.w, 1.0, max(smoothstep(mean * uCells.x, mean * uCells.y, L), D * 0.8));
	fragColor = vec4(L, D, A, 1.0);
}
`;

export const SIM_PIXEL = `// Pointcloud motion, one pixel per character cell: every character is a particle tied to its home spot.
//   xy = offset from home (uv), zw = velocity (uv per frame)
// The fingertips blow the particles out of their way (outwards, along the hand's motion, with a random
// scatter and a slight lift); a weak spring and strong damping then pull them slowly back home, so the
// picture dissolves where the hand passes and reassembles by itself.
uniform vec4 uTip[6];  // every hand: last tip xy, current tip zw
uniform vec4 uSeen[2]; // is that hand there: 0 to 3, 4 and 5
uniform vec4 uOn;    // z hand radius (fraction of height), w push per frame
uniform vec4 uSim;   // x spring, y damping, z time, w scatter
out vec4 fragColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 19.19)); }

vec2 blow(vec2 p, vec4 s, float on, float asp, vec2 seed) {
	vec2 k = vec2(asp, 1.0);
	vec2 q = p * k, a = s.xy * k, b = s.zw * k;
	vec2 ba = b - a;
	float h = clamp(dot(q - a, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
	vec2 dv = q - (a + ba * h);
	float d = length(dv);
	float w = exp(-pow(d / uOn.z, 2.0)) * on;
	vec2 dir = d > 1e-5 ? dv / d : normalize(hash2(seed) - 0.5 + 1e-4);
	vec2 rnd = hash2(seed + fract(uSim.z * 0.37) * 91.0) - 0.5;
	vec2 kick = dir * uOn.w + ba * 0.2 + rnd * uOn.w * uSim.w + vec2(0.0, uOn.w * 0.3);
	return kick * w / k;
}

void main() {
	vec2 grid = uTDOutputInfo.res.zw;
	float asp = grid.x / grid.y;
	vec4 s = texelFetch(sTD2DInputs[0], ivec2(gl_FragCoord.xy), 0);
	vec2 off = s.xy, vel = s.zw;
	vec2 p = vUV.st + off;
	for (int i = 0; i < 6; i++) {
		float on = uSeen[i / 4][i % 4];
		if (on > 0.0) vel += blow(p, uTip[i], on, asp, gl_FragCoord.xy + 7.0 * float(i));
	}
	vel -= off * uSim.x;
	vel *= uSim.y;
	off += vel;
	fragColor = vec4(off, vel);
}
`;

export const CLOUD_MAT_VERTEX = `// Character pointcloud. One instance (a small card) per character:
//   instances 0 .. cols*rows-1       fine cells: a square dot, or a dash / plus where the picture has detail.
//                                    Dashes run along each row by themselves, so the picture shimmers.
//   the rest                         the letter, on a larger grid, scrolling slowly to the left row by row.
//                                    Dots under a letter step aside.
// Every card is moved by the particle offset of its home cell (sState). Once a particle is blown loose it
// turns into a small drifting dust dot and fades, then becomes a character again when it is back home.
uniform vec4 uGrid;    // x cols, y rows (fine cells), z letter cols, w letter rows
uniform vec4 uAnim;    // x time, y dash run speed (cells/s), z share of letter words shown, w letter scroll (chars/s)
uniform vec4 uShape;   // x picture aspect (w/h), y letter advance (x letter height), z amount of dash runs, w dust fade distance
uniform vec4 uLetter;  // x letter shadow strength, y dot and dash opacity, z extra weight (pixel shader), w letter opacity on dark cells
uniform sampler2D sState;   // particle offsets (sim)
uniform sampler2D sCells;   // per cell brightness, detail, coverage (cells)
uniform sampler2D sAtlas;   // character tiles + letter data rows (glyphs.png)

out vec2 vQ;
flat out int vKind;    // 0 dot, 1 dash, 2 plus, 3 letter
flat out int vTile;
out float vAlpha;
out float vSize;

const int SPACE = 65535;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

vec4 data(int k) { ivec2 s = textureSize(sAtlas, 0); return texelFetch(sAtlas, ivec2(k % s.x, k / s.x), 0); }
int value(vec4 t) { return int(round(t.r * 255.0)) + 256 * int(round(t.g * 255.0)); }

vec4 stateAt(vec2 uv) {
	vec2 g = uv * uGrid.xy - 0.5;
	ivec2 i = ivec2(floor(g));
	vec2 f = fract(g);
	ivec2 m = ivec2(uGrid.xy) - 1;
	vec4 a = texelFetch(sState, clamp(i, ivec2(0), m), 0);
	vec4 b = texelFetch(sState, clamp(i + ivec2(1, 0), ivec2(0), m), 0);
	vec4 c = texelFetch(sState, clamp(i + ivec2(0, 1), ivec2(0), m), 0);
	vec4 d = texelFetch(sState, clamp(i + ivec2(1, 1), ivec2(0), m), 0);
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

vec4 cellsAt(vec2 uv) {
	return texelFetch(sCells, clamp(ivec2(uv * uGrid.xy), ivec2(0), ivec2(uGrid.xy) - 1), 0);
}

// letter grid: row lr (0 = bottom) scrolls left by rowScroll(lr) characters
float rowScroll(int lr) {
	float r = float(lr);
	return uAnim.x * uAnim.w * (0.7 + 0.6 * hash(vec2(r, 5.0))) + 400.0 * hash(vec2(r, 9.0));
}

// visibility of a letter character (k = position in the letter) on letter row lr
float letterVis(int k, int lr, out int tile) {
	int len = max(1, value(data(1)));
	vec4 d = data(2 + ((k % len) + len) % len);
	tile = value(d);
	if (tile == SPACE) return 0.0;
	float word = d.b * 255.0;
	return hash(vec2(word, float(lr) * 0.37 + 3.0)) > uAnim.z ? 0.0 : 1.0;    // a word that shows stays; it does not fade
}

void main() {
	int id = TDInstanceID();
	int cols = int(uGrid.x), rows = int(uGrid.y);
	int lcols = int(uGrid.z), lrows = int(uGrid.w);
	float t = uAnim.x;
	float asp = uShape.x;
	float lh = 1.0 / float(lrows);                 // letter height (uv)
	float lw = lh * uShape.y / asp;                // letter advance (uv)
	float x0 = 0.5 * (1.0 - float(lcols) * lw);
	vec2 corner = TDPos().xy;                      // card corners, -0.5 .. 0.5
	vQ = corner + 0.5;

	vec2 home, size, off;
	int kind = 0, tile = 0;
	float alpha = 0.0, dotSize = 0.15;
	if (id < cols * rows) {
		ivec2 c = ivec2(id % cols, id / cols);
		home = (vec2(c) + 0.5) / uGrid.xy;
		size = 1.0 / uGrid.xy;
		vec4 ce = texelFetch(sCells, c, 0);
		float L = ce.x, D = ce.y, A = ce.z;
		float row = float(c.y);
		float dir = hash(vec2(row, 2.0)) < 0.5 ? -1.0 : 1.0;
		float speed = uAnim.y * (0.5 + hash(vec2(row, 4.0)));
		float run = vnoise(vec2(float(c.x) * 0.21 - dir * t * speed * 0.21, row * 3.17));
		float tw = hash(vec2(float(c.x) + row * 131.0, floor(t * 5.0 + hash(vec2(c)) * 7.0)));
		kind = run > 1.0 - uShape.z * (0.2 + 0.5 * D + 0.3 * L) ? 1 : (tw < 0.01 + 0.05 * D ? 2 : 0);
		dotSize = 0.12 + 0.14 * L;
		alpha = A * (0.65 + 0.35 * L) * uLetter.y;
		// step aside for a visible letter
		int lr = int(home.y * float(lrows));
		float s = rowScroll(lr);
		int lc = int(floor((home.x - x0) / lw + fract(s)));
		if (lc >= 0 && lc <= lcols) {
			int lt;
			float lv = letterVis((lrows - 1 - lr) * lcols + lc + int(floor(s)), lr, lt);
			vec2 lhome = vec2(x0 + (float(lc) + 0.5 - fract(s)) * lw, (float(lr) + 0.5) * lh);
			alpha *= 1.0 - lv;
		}
		off = texelFetch(sState, c, 0).xy;
	} else {
		int j = id - cols * rows;
		int lc = j % (lcols + 1), lr = j / (lcols + 1);
		float s = rowScroll(lr);
		home = vec2(x0 + (float(lc) + 0.5 - fract(s)) * lw, (float(lr) + 0.5) * lh);
		size = vec2(lh * 0.8 / asp, lh);               // the whole tile, wider than the advance
		kind = 3;
		alpha = letterVis((lrows - 1 - lr) * lcols + lc + int(floor(s)), lr, tile) * (uLetter.w + (1.0 - uLetter.w) * cellsAt(home).z);
		alpha *= smoothstep(0.0, lw, home.x) * (1.0 - smoothstep(1.0 - lw, 1.0, home.x));
		off = stateAt(home).xy;
	}

	// blown loose: becomes drifting dust
	float dist = length(off * vec2(asp, 1.0));
	float loose = smoothstep(0.004, 0.03, dist);
	float h1 = hash(home * 97.0), h2 = hash(home * 57.0 + 3.0);
	vec2 drift = vec2(sin(t * (0.8 + h1) + h1 * 6.283), cos(t * (0.7 + h2) + h2 * 6.283)) * 0.02 * loose;
	if (loose > 0.5) {
		if (kind == 3) {
			alpha = max(alpha, 0.6 * cellsAt(home).z);
			size = vec2(size.y * 0.5 / asp, size.y * 0.5);
		}
		kind = 0;
		dotSize = mix(0.16, 0.09, h1);
	}
	alpha *= 1.0 - 0.85 * smoothstep(0.02, uShape.w, dist);
	alpha *= 1.0 - 0.4 * loose * (0.5 + 0.5 * sin(t * 6.0 + h2 * 40.0));

	vKind = kind;
	vTile = tile;
	vAlpha = alpha;
	vSize = dotSize;
	vec2 p = home + off + drift / vec2(asp, 1.0);
	vec3 world = vec3((p.x - 0.5) * asp + corner.x * size.x * asp, p.y - 0.5 + corner.y * size.y, 0.0);
	if (alpha < 0.003)
		world = vec3(0.0, 0.0, 100.0);                 // behind the camera: skipped
	gl_Position = TDWorldToProj(vec4(world, 1.0));
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const CLOUD_MAT_PIXEL = `// Draws one character card: square dot, dash (full width, so neighbours join into lines), plus,
// or a letter from the atlas. White, premultiplied alpha. The atlas holds the distance to the edge of each letter,
// so the edge is one screen pixel wide at every size. Letters also carry a soft dark shadow that follows their
// outline (alpha without colour), so they can be read on bright areas.
uniform sampler2D sAtlas;
uniform vec4 uLetter;  // x letter shadow strength, z extra weight of the strokes (tile pixels); y, w: vertex shader

in vec2 vQ;
flat in int vKind;
flat in int vTile;
in float vAlpha;
in float vSize;
out vec4 oFragColor;

const int TILE_W = 64;
const int TILE_H = 80;
const float SPREAD = 8.0;   // tile pixels between the edge of a letter (0.5) and 0 or 1

float box(vec2 q, vec2 h) {
	vec2 fw = max(fwidth(q), vec2(1e-4));
	vec2 c = clamp((h - abs(q - 0.5)) / fw + 0.5, 0.0, 1.0);
	return c.x * c.y;
}

void main() {
	TDCheckDiscard();
	float a = 0.0, shade = 0.0;
	if (vKind == 0) {
		a = box(vQ, vec2(vSize));
	} else if (vKind == 1) {
		a = box(vQ, vec2(0.5, 0.08));
	} else if (vKind == 2) {
		a = max(box(vQ, vec2(0.42, 0.08)), box(vQ, vec2(0.08, 0.38)));
	} else {
		ivec2 s = textureSize(sAtlas, 0);
		int cols = s.x / TILE_W;
		vec2 org = vec2(float((vTile % cols) * TILE_W), float(s.y - (vTile / cols + 1) * TILE_H));
		vec2 q = clamp(vQ * vec2(TILE_W, TILE_H), vec2(0.5), vec2(TILE_W, TILE_H) - 0.5);
		float d = (textureLod(sAtlas, (org + q) / vec2(s), 0.0).r - 0.5) * 2.0 * SPREAD;
		float step1 = max(fwidth(vQ.y) * float(TILE_H), 1e-3);       // tile pixels per screen pixel
		a = clamp((d + uLetter.z) / step1 + 0.5, 0.0, 1.0);
		vec2 edge = smoothstep(0.0, 0.08, vQ) * (1.0 - smoothstep(0.92, 1.0, vQ));
		shade = smoothstep(-SPREAD, 0.0, d) * edge.x * edge.y * uLetter.x;
	}
	a *= vAlpha;
	shade *= vAlpha;
	if (max(a, shade) < 0.002)
		discard;
	vec3 white = vec3(1.0, 0.985, 0.96);
	oFragColor = TDOutputSwizzle(vec4(white * a, max(a, shade)));
}
`;

export const COMPOSE_PIXEL = `// Final picture: the camera, softened, with its highlights rolled off (so the white characters stay readable
// on bright areas instead of burning out) and its dark parts lifted towards white (mist), with the character
// pointcloud on top.
// Inputs: 0 camera (mipmapped), 1 rendered pointcloud (premultiplied)
uniform vec4 uComp;   // x softness (mip level), y mist, z character opacity, w brightest picture value
uniform vec4 uTone;   // x exposure, y contrast (1 = unchanged)
out vec4 fragColor;

vec3 rolloff(vec3 c, float knee, float top) {
	vec3 x = max(c - knee, 0.0);
	return min(c, vec3(knee)) + x * (top - knee) / (x + (top - knee));
}

void main() {
	vec3 cam = textureLod(sTD2DInputs[0], vUV.st, uComp.x).rgb * uTone.x;
	cam = max(0.5 + (cam - 0.5) * uTone.y, 0.0);
	float L = dot(cam, vec3(0.299, 0.587, 0.114));
	vec3 white = vec3(1.0);   // web: a neutral mist, so the camera is not tinted cream
	vec3 base = mix(cam, white, uComp.y * (1.0 - L));
	base = rolloff(base, uComp.w * 0.7, uComp.w);
	vec4 g = texture(sTD2DInputs[1], vUV.st);
	vec3 col = base * (1.0 - g.a * uComp.z) + g.rgb * uComp.z;
	fragColor = TDOutputSwizzle(vec4(col, 1.0));
}
`;
