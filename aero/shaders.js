// The shaders, as in the TouchDesigner version.

export const COMPOSE = `// The picture: the camera a little brighter and fresher (Frutiger Aero), goldfish swimming back and forth across it,
// and the bubbles. Each bubble is clear aqua glass in the Frutiger Aero way: the room shows through it bent a little
// toward the middle, a light aqua glow brightening to a cyan and white rim, two glossy window highlights on top. Inside: a 2000s picture
// seen as through a lens, a goldfish swimming in water with tiny air bubbles, or the brick game on its grey-green LCD.
// Touched, a bubble bursts as real soap films do: a jagged tearing rim, a flapping film, a fine mist of droplets.
// Inputs: 0 camera, 1 bubble_data (from brain), 2 the picture atlas (5x5 tiles, tile 24 the goldfish cut out).
uniform vec4 uLook;    // x grade, y aqua tint, z picture opacity, w highlight
uniform vec4 uFish;    // x how many goldfish, y their size (pixels), z speed
out vec4 fragColor;

const int MAX = 32;

float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec3 grade(vec3 c) {
	float l = lum(c);
	vec3 g = mix(vec3(l), c, 1.15) * 1.07;                       // a touch brighter and more colourful
	g += vec3(0.0, 0.015, 0.035) * (1.0 - l);                    // shadows toward clear sky blue
	return mix(c, g, uLook.x);
}

vec4 tile(float k, vec2 uv) {                                     // a picture of the atlas, uv 0..1 (y up)
	uv = clamp(uv, 0.004, 0.996);
	vec2 cell = vec2(mod(k, 5.0), floor(k / 5.0));
	return texture(sTD2DInputs[2], vec2((cell.x + uv.x) / 5.0, 1.0 - (cell.y + 1.0 - uv.y) / 5.0));
}

vec3 brick(vec2 q, out float inside) {                           // the brick game, 10 x 20 cells, on its LCD
	vec2 lo = vec2(-0.4, -0.8), size = vec2(0.8, 1.6);
	vec2 f = (q - lo) / size;
	inside = 1.0;
	vec3 lcd = vec3(0.6, 0.66, 0.54), ink = vec3(0.1, 0.12, 0.1);
	vec3 bezel = vec3(0.42, 0.47, 0.42);
	if (f.x < 0.0 || f.x > 1.0 || f.y < 0.0 || f.y > 1.0) return mix(bezel, lcd, 0.35);
	vec2 cell = f * vec2(10.0, 20.0);
	vec2 c = floor(cell), u = fract(cell);
	float v = texelFetch(sTD2DInputs[1], ivec2(int(c.x), 3 + int(19.0 - c.y)), 0).r;
	float frame = step(0.1, u.x) * step(u.x, 0.9) * step(0.1, u.y) * step(u.y, 0.9);
	float hollow = step(0.24, u.x) * step(u.x, 0.76) * step(0.24, u.y) * step(u.y, 0.76);
	float core = step(0.34, u.x) * step(u.x, 0.66) * step(0.34, u.y) * step(u.y, 0.66);
	float block = frame * (1.0 - hollow) + core;                 // an LCD block: a square ring with a square inside
	float on = v > 2.5 ? 0.5 : step(0.5, v);
	return mix(lcd, ink, block * mix(0.07, 1.0, on));            // empty cells stay faintly visible, as on the LCD
}

vec3 water(vec2 q, float t, float seed, out float inside) {     // a goldfish in water, tiny air bubbles rising
	float level = 0.2 + 0.03 * sin(q.x * 7.0 + t * 2.2 + seed * 9.0);
	inside = 1.0 - smoothstep(level - 0.01, level + 0.01, q.y);
	vec3 col = mix(vec3(0.62, 0.9, 0.98), vec3(0.12, 0.5, 0.82), clamp((level - q.y) * 0.8, 0.0, 1.0));
	col += 0.25 * smoothstep(0.02, 0.0, abs(q.y - level + 0.02));   // the bright line of the surface
	float ph = t * 0.7 + seed * 6.2832;
	vec2 fish = vec2(0.34 * sin(ph), -0.28 + 0.1 * sin(t * 1.1 + seed * 4.0));
	float dir = cos(ph) >= 0.0 ? 1.0 : -1.0;                     // the fish faces the way it swims
	vec2 fu = (q - fish) / 0.62;
	fu.y += 0.04 * sin(t * 6.0 + fu.x * 8.0);                     // its tail sways
	vec2 uv = vec2(0.5 + fu.x * dir * -1.0, 0.5 + fu.y);
	if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
		vec4 g = tile(24.0, uv);
		col = mix(col, g.rgb * 1.1, g.a);
	}
	for (int i = 0; i < 4; i++) {
		float fi = float(i);
		vec2 b = vec2(0.3 * sin(seed * 17.0 + fi * 2.1), -0.75 + fract(t * 0.25 + fi * 0.27 + seed) * (level + 0.75));
		float d = length(q - b);
		col = mix(col, vec3(0.9, 0.98, 1.0), smoothstep(0.035, 0.025, d) * smoothstep(0.012, 0.022, d));
	}
	return col;
}

vec3 bubble(vec3 col, vec2 px, vec2 res, int i, float t) {
	vec4 a = texelFetch(sTD2DInputs[1], ivec2(i, 0), 0);
	vec4 b = texelFetch(sTD2DInputs[1], ivec2(i, 1), 0);
	vec4 pp = texelFetch(sTD2DInputs[1], ivec2(i, 2), 0);
	float pop = pp.r, rad = a.z;
	vec2 d = (px - a.xy) / rad;
	float seed = b.z;
	// bursting, as filmed at high speed (Lhuissier and Villermaux 2009): the film tears open where it was touched and
	// the hole races across it in a moment; its rim is not smooth but jagged, with finger-like ligaments, and the film
	// next to it flaps; the rim throws off a fine mist of tiny droplets that fly on, fall a little and fade.
	// A real bubble is gone in under a hundredth of a second; here the tearing takes a few frames so it can be seen.
	vec2 hp = vec2(cos(pp.b), sin(pp.b)) * 0.95;                 // where it was touched
	float tear = clamp(pop / 0.35, 0.0, 1.0);                     // the tearing: the first third
	if (pop > 0.0) {
		for (int k = 0; k < 90; k++) {
			float fk = float(k) + seed * 97.0;
			vec2 h = vec2(fract(sin(fk * 12.989) * 43758.545), fract(sin(fk * 78.233) * 24634.633));
			vec2 h2 = vec2(fract(sin(fk * 39.346) * 11135.321), fract(sin(fk * 4.898) * 7841.413));
			if (h2.y > 0.8) continue;
			float a0 = h.x * 6.2832;
			vec2 p0 = vec2(cos(a0), sin(a0)) * sqrt(h.y) * 0.97;   // where on the film it came from
			float tk = pop - length(p0 - hp) / 2.4 * 0.35;           // the rim reaches it, then it flies
			if (tk < 0.0) continue;
			vec2 away = normalize(p0 - hp + vec2(1e-4));
			vec2 pos = p0 + (away * 0.7 + vec2(cos(a0), sin(a0)) * 0.3) * tk * (0.5 + 1.1 * h2.x) - vec2(0.0, 0.6 * tk * tk);
			float rpx = 1.0 + 2.2 * fract(h.x * 7.31 + h2.x);       // tiny: one to three pixels
			float dd = length(d - pos) * rad;
			float drop = (1.0 - smoothstep(rpx * 0.4, rpx + 0.7, dd)) * (1.0 - pop * pop) * (0.7 + 0.3 * h2.y);
			col = mix(col, vec3(0.92, 0.99, 1.0), drop);                // each droplet a bright speck in the light
		}
	}
	d *= 1.0 + 0.025 * vec2(sin(t * 3.1 + seed * 20.0), cos(t * 2.7 + seed * 13.0));   // the film wobbles
	float rr = dot(d, d);
	if (rr > 1.0) return col;
	float rl = sqrt(rr), z = sqrt(max(0.0, 1.0 - rr));
	float edge = 1.0 - smoothstep(1.0 - 1.5 / rad, 1.0, rl);
	float torn = 0.0;
	if (pop > 0.0) {
		vec2 fromhole = d - hp;
		float ang = atan(fromhole.y, fromhole.x);
		// the rim is ragged: thin fingers of film left reaching into the hole (ligaments), uneven all round
		float fingers = pow(0.5 + 0.5 * sin(ang * 17.0 + seed * 40.0 + sin(ang * 5.0) * 2.0), 14.0) * 0.16
		              + pow(0.5 + 0.5 * sin(ang * 29.0 - seed * 23.0), 18.0) * 0.1
		              + 0.025 * sin(ang * 53.0 + seed * 11.0);
		float hole = length(fromhole) - tear * 2.3 + fingers * smoothstep(0.0, 0.3, tear);
		edge *= smoothstep(0.0, 0.025, hole);
		torn = (1.0 - smoothstep(0.0, 0.035, abs(hole))) * (1.0 - tear) * step(0.0, hole + 0.03);   // the thicker rim catches the light
		d += 0.025 * sin(hole * 30.0 - tear * 25.0) * (1.0 - smoothstep(0.0, 0.35, hole)) * normalize(fromhole + 1e-4);   // the film flaps by the rim
	}
	// the room seen through it, bent a little toward the middle
	vec3 c = grade(texture(sTD2DInputs[0], (px - d * rad * 0.12 * (1.0 - z)) / res).rgb);
	// inside: seen as through a lens, the middle a little magnified
	vec2 q = d / (1.0 + 0.6 * (1.0 - z));
	float inside = 0.0;
	vec3 inner = vec3(0.0);
	if (b.x < 0.5) {
		inner = tile(b.y, 0.5 + q * 0.47).rgb;
		inner = mix(vec3(lum(inner)), inner, 1.12) * 1.05;          // pictures stay bright and fresh behind the glass
		inside = 1.0;
	} else if (b.x < 1.5) {
		inner = water(q, t, seed, inside);
	} else {
		inner = brick(q, inside);
	}
	c = mix(c, inner, inside * uLook.z * smoothstep(1.0, 0.72, rl));
	// Frutiger Aero water bubble, clear and bright as in your pictures: a light aqua glow added (never darker), stronger
	// toward the rim, a bright cyan rim with a thin white edge, light gathering at the bottom inside
	float fres = pow(1.0 - z, 2.0);
	c += vec3(0.04, 0.2, 0.32) * (0.35 + 0.65 * fres) * uLook.y;
	c = mix(c, vec3(0.55, 0.9, 1.0), smoothstep(0.8, 0.97, rl) * 0.45 * uLook.y);
	c = mix(c, vec3(1.0), smoothstep(0.955, 0.99, rl) * 0.5);
	c += vec3(0.6, 0.95, 1.0) * 0.25 * smoothstep(-0.3, -0.95, d.y) * fres * uLook.y;
	// glossy highlights: a big soft window at the top left, a small one at the bottom right
	vec2 h = d - vec2(-0.36, 0.42);
	h = mat2(0.82, 0.57, -0.57, 0.82) * h;
	float big = smoothstep(1.0, 0.55, length(h / vec2(0.34, 0.18)));
	float small = smoothstep(1.0, 0.3, length((d - vec2(0.45, -0.42)) / 0.07));
	c = mix(c, vec3(1.0), clamp(big * 0.85 + small * 0.6, 0.0, 1.0) * uLook.w);
	col = mix(col, c, edge);
	return mix(col, vec3(0.95, 1.0, 1.0), torn);
}

vec3 goldfish(vec3 col, vec2 px, vec2 res, float t) {
	// goldfish swim back and forth across the screen, each at its own height, speed and size; they slow down and
	// turn round at the ends, their tails sway
	for (int i = 0; i < 4; i++) {
		if (float(i) >= uFish.x) break;
		float fi = float(i);
		float sp = uFish.z * (0.7 + 0.25 * fi);
		float ph = t * sp + fi * 2.4;
		float x = res.x * (0.5 + 0.62 * sin(ph));
		float y = res.y * (0.22 + 0.19 * fi) + 18.0 * sin(t * 0.9 + fi * 1.7);
		float dir = cos(ph);                                      // which way it swims; near 0 while it turns
		float size = uFish.y * (1.0 - 0.18 * fi);
		vec2 f = (px - vec2(x, y)) / size;
		float turn = clamp(abs(dir) * 4.0, 0.25, 1.0);            // seen side on as it swims, edge on as it turns
		f.x /= turn;
		f.y += 0.05 * sin(t * 7.0 + fi + f.x * 6.0) * smoothstep(-0.1, 0.5, -f.x * sign(dir));   // the tail sways
		vec2 uv = vec2(0.5 - f.x * sign(dir), 0.5 + f.y);
		if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
		vec4 g = tile(24.0, uv);
		col = mix(col, g.rgb * 1.08, g.a);
	}
	return col;
}

void main() {
	vec2 res = uTDOutputInfo.res.zw;
	vec2 px = vUV.st * res;
	float t = texelFetch(sTD2DInputs[1], ivec2(0, 2), 0).g;
	vec3 col = grade(texture(sTD2DInputs[0], vUV.st).rgb);
	for (int i = 0; i < MAX; i++) {
		vec4 a = texelFetch(sTD2DInputs[1], ivec2(i, 0), 0);
		if (a.w < 0.5) continue;
		float reach = texelFetch(sTD2DInputs[1], ivec2(i, 2), 0).r > 0.0 ? 2.2 : 1.3;   // bursting: droplets fly out
		if (length(px - a.xy) > a.z * reach) continue;
		col = bubble(col, px, res, i, t);
	}
	col = goldfish(col, px, res, t);
	fragColor = TDOutputSwizzle(vec4(clamp(col, 0.0, 1.0), 1.0));
}
`;

export const UI = `// The old Windows look over the picture, from your reference pictures: the dialogs that pop up ("System Error",
// the "My Computer" menu) and the window frame around everything (title bar, menu bar, status bar).
// Inputs: 0 the picture (compose), 1 the window and dialogs (ui.png: frame in the top 1280x720, dialogs below),
// 2 bubble_data (row 23: x, top, kind, shown).
uniform vec4 uError;   // the "System Error" dialog in ui.png: x, y (from the top), width, height (pixels)
uniform vec4 uMenu;    // the "My Computer" menu in ui.png
out vec4 fragColor;

vec4 ui(vec2 p) {                                                // a pixel of ui.png, p from its top left
	return texture(sTD2DInputs[1], vec2(p.x / 1280.0, 1.0 - p.y / 1280.0));
}

void main() {
	vec2 res = uTDOutputInfo.res.zw;
	vec2 px = vUV.st * res;
	vec3 col = texture(sTD2DInputs[0], vUV.st).rgb;
	for (int k = 0; k < 4; k++) {
		vec4 g = texelFetch(sTD2DInputs[2], ivec2(k, 23), 0);
		if (g.w < 0.5) continue;
		vec4 r = g.z < 0.5 ? uError : uMenu;
		vec2 l = vec2(px.x - g.x, g.y - px.y);                    // from the dialog's top left
		if (l.x < 0.0 || l.y < 0.0 || l.x >= r.z || l.y >= r.w) continue;
		vec4 c = ui(r.xy + floor(l) + 0.5);
		col = mix(col, c.rgb, c.a);
	}
	vec4 f = ui(vec2(floor(px.x), floor(res.y - px.y)) + 0.5);    // the window frame, pixel for pixel
	col = mix(col, f.rgb, f.a);
	fragColor = TDOutputSwizzle(vec4(col, 1.0));
}
`;
