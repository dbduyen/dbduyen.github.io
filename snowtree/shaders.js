// The shaders, as in the TouchDesigner version (the GLSL MATs and GLSL TOPs of snowtree.toe).

export const CRYSTAL_MAT_VERTEX = `// One per instance: a short green fir needle or a soft snow tuft, a strip from its root out along its direction,
// facing the camera. It grows out once the tree's growth passes its birth.
uniform sampler2D sData;   // 1024 wide: rows 0..R-1 root + birth, R..2R-1 direction + length, 2R..3R-1 width, shade, kind
uniform vec4 uGrow;        // x growth 0..1, y rows R, z width scale, w length scale
uniform vec4 uCam;         // camera position (cm)
uniform vec4 uLight;       // direction toward the key light
uniform vec4 uGreen0;      // needle colours: shadow, body, young tips (reference photo of a flocked tree)
uniform vec4 uGreen1;
uniform vec4 uGreen2;
out vec3 vCol;
out vec2 vQ;
flat out float vKind;
flat out float vSeed;
void main() {
	int i = TDInstanceID();
	int R = int(uGrow.y + 0.5);
	ivec2 c = ivec2(i % 1024, i / 1024);
	vec4 a = texelFetch(sData, c, 0);
	vec4 b = texelFetch(sData, c + ivec2(0, R), 0);
	vec4 m = texelFetch(sData, c + ivec2(0, 2 * R), 0);
	float g = clamp((uGrow.x - a.w) / 0.18, 0.0, 1.0);
	g = g * g * (3.0 - 2.0 * g);
	vec3 dir = b.xyz;
	float snow = m.z;
	float len = b.w * g * uGrow.w;
	vec2 q = TDPos().xy + 0.5;
	vec3 P = a.xyz + dir * (len * (q.y * 1.1 - 0.05));
	vec3 view = normalize(uCam.xyz - P);
	vec3 side = cross(dir, view);
	float sl = length(side);
	side = sl > 1e-4 ? side / sl : vec3(1.0, 0.0, 0.0);
	float w = m.x * uGrow.z * mix(1.0 - 0.45 * q.y, 1.0, snow) * step(0.002, len) * (0.4 + 0.6 * g);
	P += side * (q.x - 0.5) * w;
	float k = 0.5 + 0.5 * dot(dir, normalize(uLight.xyz));
	float up = 0.5 + 0.5 * dir.y;
	vec3 green = m.w < 0.5 ? mix(uGreen0.rgb, uGreen1.rgb, m.w * 2.0) : mix(uGreen1.rgb, uGreen2.rgb, m.w * 2.0 - 1.0);
	green *= 0.72 + 0.5 * k;
	green = mix(green, green * 1.2 + 0.03, q.y * 0.5);
	float frost = step(0.3, m.y) * smoothstep(0.35, 1.0, q.y) * (0.45 + 0.5 * up);   // flocked tips, as in the reference photo
	green = mix(green, vec3(0.93, 0.95, 0.97), frost);
	vec3 white = mix(vec3(0.80, 0.85, 0.94), vec3(1.0, 0.995, 0.985), clamp(0.35 + 0.65 * k * up + 0.3 * q.y, 0.0, 1.0)) * m.y;
	vCol = mix(green, white, snow);
	vQ = q;
	vKind = snow;
	vSeed = m.w;
	gl_Position = TDWorldToProj(vec4(P, 1.0));
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const CRYSTAL_MAT_PIXEL = `// Needles: solid, rounded at the tip (short and soft, not sharp). Snow: soft clumps
// with a lumpy edge, so the white looks like cotton lying on the green.
uniform vec4 uLook;     // x opacity of the snow
in vec3 vCol;
in vec2 vQ;
flat in float vKind;
flat in float vSeed;
out vec4 oFragColor;
void main() {
	TDCheckDiscard();
	float x = 2.0 * vQ.x - 1.0;
	float y = vQ.y;
	float a;
	if (vKind < 0.5) {
		float tipw = sqrt(max(0.0, 1.0 - pow(max(y - 0.8, 0.0) / 0.2, 2.0)));
		a = smoothstep(1.0, 0.7, abs(x) / max(tipw, 1e-3)) * step(0.0, y);
	} else {
		vec2 d = vec2(x, (y - 0.5) * 2.0);
		float ang = atan(d.y, d.x) + vSeed * 6.283;
		float edge = 0.82 + 0.10 * sin(ang * 5.0) + 0.06 * sin(ang * 9.0 + vSeed * 20.0);   // lumpy like a clump of cotton
		a = uLook.x * smoothstep(edge, edge * 0.45, length(d));
	}
	if (a < 0.3)
		discard;
	oFragColor = TDOutputSwizzle(vec4(vCol * a, a));
}
`;

export const DISH_MAT_VERTEX = `// The white dish: position, normal and uv (the carved band) for dish_mat.
out vec3 vPos;
out vec3 vNrm;
out vec2 vUV;
void main() {
	vec4 w = TDDeform(TDPos());
	vPos = w.xyz;
	vNrm = normalize(TDDeformNorm(TDNormal()));
	vUV = uv[0].st;
	gl_Position = TDWorldToProj(w);
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const DISH_MAT_PIXEL = `// White glazed dish (white, with a carved pattern): soft light, the carved branches and
// leaves shaded by the normal map and a little grey in the cuts, a soft shine on the glaze.
uniform sampler2D sColor;
uniform sampler2D sNormal;
uniform vec4 uCam;
uniform vec4 uLight;    // xyz direction toward the key light, w ambient
uniform vec4 uGlaze;    // x carving depth, y shine, z light from above, w wrap of the key light
in vec3 vPos;
in vec3 vNrm;
in vec2 vUV;
out vec4 oFragColor;
void main() {
	TDCheckDiscard();
	vec3 n0 = normalize(vNrm);
	vec3 v = normalize(uCam.xyz - vPos);
	vec3 t = vec3(-vPos.z, 0.0, vPos.x);
	t = length(t) > 1e-4 ? normalize(t) : vec3(1.0, 0.0, 0.0);   // round the dish
	vec3 b = normalize(cross(n0, t));
	vec3 m = texture(sNormal, vUV).xyz * 2.0 - 1.0;
	vec3 n = normalize(n0 * m.z + (-t * m.x + b * m.y) * uGlaze.x);
	vec3 L = normalize(uLight.xyz);
	float diff = max((dot(n, L) + uGlaze.w) / (1.0 + uGlaze.w), 0.0);
	vec3 alb = texture(sColor, vUV).rgb;
	vec3 col = alb * (uLight.w + 0.55 * diff + uGlaze.z * (0.5 + 0.5 * n.y));
	vec3 h = normalize(L + v);
	float spec = pow(max(dot(n, h), 0.0), 90.0) * uGlaze.y;
	float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n0, v), 0.0), 5.0);
	col += vec3(spec) + vec3(1.0, 0.97, 0.95) * fres * 0.2;
	oFragColor = TDOutputSwizzle(vec4(min(col, vec3(1.0)), 1.0));
}
`;

export const DROP_MAT_VERTEX = `// One drop of water per instance, stretched along its speed (it moves fast), facing the camera.
uniform sampler2D sDrops;  // row 0 position + alive, row 1 speed
uniform vec4 uDrop;        // x radius (cm), y stretch (seconds of travel shown)
uniform vec4 uCam;
out vec2 vQ;
out float vAlive;
void main() {
	int i = TDInstanceID();
	vec4 p = texelFetch(sDrops, ivec2(i, 0), 0);
	vec4 v = texelFetch(sDrops, ivec2(i, 1), 0);
	vAlive = p.w;
	vec3 dir = length(v.xyz) > 1e-3 ? normalize(v.xyz) : vec3(0.0, -1.0, 0.0);
	vec3 view = normalize(uCam.xyz - p.xyz);
	vec3 side = normalize(cross(dir, view) + vec3(1e-5, 0.0, 0.0));
	vec2 q = TDPos().xy * 2.0;
	vQ = q;
	float L = uDrop.x + length(v.xyz) * uDrop.y;
	vec3 P = p.xyz + side * q.x * uDrop.x - dir * (q.y * 0.5 + 0.5) * L;
	P *= step(0.5, p.w);
	gl_Position = TDWorldToProj(vec4(P, 1.0));
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const DROP_MAT_PIXEL = `// Clear water: pale, with a bright core like a falling streak of water catching the light.
in vec2 vQ;
in float vAlive;
out vec4 oFragColor;
void main() {
	TDCheckDiscard();
	if (vAlive < 0.5)
		discard;
	float r = abs(vQ.x);
	float a = (1.0 - r * r) * 0.55;
	vec3 col = mix(vec3(0.78, 0.86, 0.95), vec3(1.0), smoothstep(0.6, 0.0, r));
	oFragColor = TDOutputSwizzle(vec4(col * a, a));
}
`;

export const FLAKE_MAT_VERTEX = `// Falling snow behind the toy: real snow crystals cut from Wilson Bentley's photomicrographs (one atlas cell each),
// every flake its own crystal, size, speed, sway and spin. Placed straight on the screen, at the very back.
uniform vec4 uFlakes;   // x time (s), y count of crystals in the atlas, z size (pixels per mm), w opacity
uniform vec4 uScreen;   // x width, y height (pixels)
uniform vec4 uKinds;    // size in mm: x min, y max for plates, z min, w max for stars and dendrites
uniform sampler2D sInfo;   // one texel per atlas cell: x kind (0 plate, 0.5 stellar plate, 1 dendrite)
out vec2 vUV;
out float vFade;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
	int i = TDInstanceID();
	float f = float(i);
	float cell = floor(hash(f + 1.0) * uFlakes.y);
	float kind = texelFetch(sInfo, ivec2(int(cell), 0), 0).x;
	float depth = 0.35 + 0.65 * hash(f + 2.0);                  // 1 near, small numbers far
	float mm = kind < 0.25 ? mix(uKinds.x, uKinds.y, hash(f + 3.0)) : mix(uKinds.z, uKinds.w, hash(f + 3.0) * (0.6 + 0.4 * kind));
	float size = mm * uFlakes.z * depth;
	float speed = (28.0 + 40.0 * depth) * (0.85 + 0.3 * hash(f + 4.0));   // pixels per second, near ones faster
	float span = uScreen.y + 2.0 * size + 40.0;
	float y = uScreen.y + size - mod(hash(f + 5.0) * span + uFlakes.x * speed, span);
	float sway = (10.0 + 25.0 * hash(f + 6.0)) * sin(uFlakes.x * (0.4 + 0.5 * hash(f + 7.0)) + 6.28 * hash(f + 8.0));
	float x = hash(f + 9.0) * (uScreen.x + 2.0 * size) - size + sway;
	float spin = 6.28 * hash(f + 10.0) + uFlakes.x * (hash(f + 11.0) - 0.5) * 0.9;
	float rock = 0.75 + 0.25 * cos(uFlakes.x * (0.6 + hash(f + 12.0)) + 6.28 * hash(f + 13.0));   // turning as it falls
	vec2 q = TDPos().xy * 2.0;
	vec2 r = vec2(q.x * rock, q.y);
	vec2 o = vec2(cos(spin) * r.x - sin(spin) * r.y, sin(spin) * r.x + cos(spin) * r.y) * size * 0.5;
	vec2 pix = vec2(x, y) + o;
	float g = 8.0;
	vec2 cuv = vec2(mod(cell, g), g - 1.0 - floor(cell / g));
	vUV = (cuv + q * 0.5 + 0.5) / g;
	vFade = uFlakes.w * (0.55 + 0.45 * depth);
	gl_Position = vec4(pix / uScreen.xy * 2.0 - 1.0, 0.9999, 1.0);
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const FLAKE_MAT_PIXEL = `// The crystal's own light from the photo: bright plates and ridges, its fine lines a soft ice blue so it shows on the
// pale background.
uniform sampler2D sAtlas;
in vec2 vUV;
in float vFade;
out vec4 oFragColor;
void main() {
	TDCheckDiscard();
	vec4 t = texture(sAtlas, vUV);
	float a = t.a * vFade;
	if (a < 0.01)
		discard;
	vec3 col = mix(vec3(0.52, 0.66, 0.86), vec3(1.0), smoothstep(0.3, 0.9, t.r));
	oFragColor = TDOutputSwizzle(vec4(col * a, a));
}
`;

export const LIGHT_MAT_VERTEX = `// One small warm light per instance (reference: a tree with warm white lights), a glow facing the camera. They
// stay off until a hand swipes across the picture (after the tree is covered); then each comes on in turn and
// twinkles; about a third blink on and off.
uniform sampler2D sLights;  // row 0 position + birth, row 1 phase, speed, size, blink
uniform vec4 uLights;       // x how far the lights have come on, y time (s), z size (cm), w brightness
uniform vec4 uCam;
out vec2 vQ;
out float vOn;
void main() {
	int i = TDInstanceID();
	vec4 a = texelFetch(sLights, ivec2(i, 0), 0);
	vec4 b = texelFetch(sLights, ivec2(i, 1), 0);
	float on = smoothstep(a.w, a.w + 0.05, uLights.x);
	float tw = 0.70 + 0.30 * sin(uLights.y * b.y * 2.2 + b.x) * sin(uLights.y * b.y * 0.9 + b.x * 1.7);
	float bl = step(0.0, sin(uLights.y * (0.8 + 0.5 * b.y) + b.x));
	vOn = on * mix(tw, 0.15 + 0.85 * bl, b.w);
	vec3 view = normalize(uCam.xyz - a.xyz);
	vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), view));
	vec3 up = cross(view, right);
	vec2 q = TDPos().xy * 2.0;
	vQ = q;
	float s = uLights.z * b.z * (0.6 + 0.4 * vOn);
	vec3 P = a.xyz + view * 0.08 + (right * q.x + up * q.y) * s;
	gl_Position = TDWorldToProj(vec4(P, 1.0));
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const LIGHT_MAT_PIXEL = `// Warm white bulb: a small hot core and a soft glow around it.
uniform vec4 uLights;
uniform vec4 uWarm;     // colour of the glow
in vec2 vQ;
in float vOn;
out vec4 oFragColor;
void main() {
	TDCheckDiscard();
	float r = length(vQ);
	float core = smoothstep(0.22, 0.08, r);
	float glow = exp(-r * r * 9.0) * 0.8;
	vec3 col = (uWarm.rgb * glow + vec3(1.0, 0.97, 0.88) * core) * vOn * uLights.w;
	float a = clamp(core + glow * 0.6, 0.0, 1.0) * vOn;
	if (a < 0.003)
		discard;
	oFragColor = TDOutputSwizzle(vec4(col, a * 0.5));
}
`;

export const LIQUID_MAT_VERTEX = `// The liquid in the dish: a flat disc at the level.
out vec3 vPos;
void main() {
	vec4 w = TDDeform(TDPos());
	vPos = w.xyz;
	gl_Position = TDWorldToProj(w);
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const LIQUID_MAT_PIXEL = `// Clear water in the white dish: the glaze shows through a little blue, the room reflected at grazing angles,
// rings where drops land.
uniform vec4 uCam;
uniform vec4 uRip0;
uniform vec4 uRip1;
uniform vec4 uRip2;
uniform vec4 uRip3;
uniform vec4 uSky;      // colour of the room it reflects, w how much
in vec3 vPos;
out vec4 oFragColor;
float ring(vec4 r) {
	float d = length(vPos.xz - r.xy);
	float R = r.z * 9.0;
	return r.w * exp(-r.z * 3.0) * exp(-pow((d - R) / 0.12, 2.0)) * sin((d - R) * 40.0);
}
void main() {
	TDCheckDiscard();
	vec3 v = normalize(uCam.xyz - vPos);
	float rip = ring(uRip0) + ring(uRip1) + ring(uRip2) + ring(uRip3);
	float fres = 0.04 + 0.96 * pow(1.0 - clamp(v.y + 0.15 * rip, 0.0, 1.0), 5.0);
	vec3 col = mix(vec3(0.70, 0.82, 0.90), uSky.rgb, clamp(fres * uSky.w + 0.25 * rip, 0.0, 1.0));
	float a = clamp(0.22 + 0.5 * fres + 0.15 * abs(rip), 0.0, 0.85);
	oFragColor = TDOutputSwizzle(vec4(col * a, a));
}
`;

export const MUG_WATER_MAT_VERTEX = `// The water inside the mug: the inside of the mug as a closed body, moved with the mug.
out vec3 vPos;
out vec3 vNrm;
void main() {
	vec4 w = TDDeform(TDPos());
	vPos = w.xyz;
	vNrm = normalize(TDDeformNorm(TDNormal()));
	gl_Position = TDWorldToProj(w);
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const MUG_WATER_MAT_PIXEL = `// Water stays level whatever the tilt: everything above the level is cut away. The mug is not see-through, so only
// the cut shows, looking in over the rim: the far inside of the body reads as the flat surface, catching the light.
uniform vec4 uWater;    // x level (world y, cm), y time
uniform vec4 uCam;
in vec3 vPos;
in vec3 vNrm;
out vec4 oFragColor;
void main() {
	TDCheckDiscard();
	float lvl = uWater.x + 0.015 * sin(vPos.x * 9.0 + uWater.y * 3.0) * sin(vPos.z * 7.0 - uWater.y * 2.0);
	if (vPos.y > lvl)
		discard;
	vec3 v = normalize(uCam.xyz - vPos);
	float fres = 0.04 + 0.96 * pow(1.0 - clamp(v.y, 0.0, 1.0), 5.0);
	vec3 col = mix(vec3(0.62, 0.80, 0.90), vec3(1.0), 0.2 + 0.7 * fres);
	float a = 0.55 + 0.35 * fres;
	oFragColor = TDOutputSwizzle(vec4(col * a, a));
}
`;

export const PAPER_MAT_VERTEX = `// The die cut card of the tree (two crossed cards share this material).
out vec2 vUV;
out vec3 vPos;
out vec3 vNrm;
void main() {
	vUV = uv[0].st;
	vec4 w = TDDeform(TDPos());
	vPos = w.xyz;
	vNrm = normalize(TDDeformNorm(TDNormal()));
	gl_Position = TDWorldToProj(w);
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const PAPER_MAT_PIXEL = `// Brown card (reference photos): its outline from sTree alpha, fibres from sTree rgb. Where the liquid has crept up it is
// wet and dark, with a ragged front; under the liquid level darker still. Lit from both sides.
uniform sampler2D sTree;
uniform vec4 uWet;      // x height of the wet front (cm), y liquid level (cm), z growth 0..1
uniform vec4 uLight;    // xyz direction toward the key light, w ambient
uniform vec4 uDry;      // dry card colour
uniform vec4 uDamp;     // wet card colour
in vec2 vUV;
in vec3 vPos;
in vec3 vNrm;
out vec4 oFragColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

void main() {
	TDCheckDiscard();
	vec4 t = texture(sTree, vUV);
	if (t.a < 0.5)
		discard;
	float fib = t.r / 0.784;
	float edge = vUV.x * 6.4 + vPos.z * 1.7;
	float front = uWet.x + (noise(vec2(edge * 2.2, vPos.y * 0.6)) - 0.5) * 0.7;
	float wet = smoothstep(front + 0.12, front - 0.12, vPos.y);
	vec3 col = mix(uDry.rgb, uDamp.rgb, wet) * fib;
	col *= mix(1.0, 0.8, smoothstep(uWet.y + 0.05, uWet.y - 0.05, vPos.y));
	vec3 n = normalize(vNrm);
	float lit = abs(dot(n, normalize(uLight.xyz)));
	col *= uLight.w + (1.0 - uLight.w) * lit;
	oFragColor = TDOutputSwizzle(vec4(col, 1.0));
}
`;

export const BACKDROP = `// Soft yellow to pink backdrop (the background leans yellow and pink), a soft shadow under the dish and one
// under the cup while it stands on the table. If a picture is set in "background", it is used instead of the
// gradient (the shadows stay).
uniform vec4 uTop;      // colour at the top
uniform vec4 uBottom;   // colour at the bottom
uniform vec4 uShadow;   // x y middle of the dish shadow (pixels), z width, w height
uniform vec4 uShadow2;  // the same for the cup
uniform vec4 uUse;      // x 1 = use the picture, y how much the cup stands on the table (1 at rest)
out vec4 fragColor;
float shadow(vec4 s) {
	vec2 p = (vUV.st * uTD2DInfos[0].res.zw - s.xy) / s.zw;
	return exp(-dot(p, p) * 2.5) * 0.35 + exp(-dot(p * vec2(1.25, 2.2), p * vec2(1.25, 2.2)) * 6.0) * 0.25;
}
void main() {
	vec2 uv = vUV.st;
	vec3 col = mix(uBottom.rgb, uTop.rgb, smoothstep(0.0, 1.0, uv.y));
	vec3 pic = texture(sTD2DInputs[0], uv).rgb;
	col = mix(col, pic, uUse.x);
	float sh = shadow(uShadow) + 0.6 * uUse.y * shadow(uShadow2);
	col *= 1.0 - min(sh, 0.7);
	fragColor = TDOutputSwizzle(vec4(col, 1.0));
}
`;

export const STAR = `// The star on top, as in the reference painting: a bright white burst with long thin rays, lighting up with the lights.
uniform vec4 uStar;     // x y position (pixels), z strength 0..1, w size (pixels)
uniform vec4 uTime;
out vec4 fragColor;
float ray(vec2 p, float ang, float len, float wid) {
	vec2 d = vec2(cos(ang), sin(ang));
	float along = dot(p, d);
	float across = abs(p.x * d.y - p.y * d.x);
	return exp(-pow(across / (wid * (1.0 + abs(along) / len * 2.0)), 2.0)) * exp(-abs(along) / len);
}
void main() {
	vec4 base = texture(sTD2DInputs[0], vUV.st);
	vec2 p = vUV.st * uTD2DInfos[0].res.zw - uStar.xy;
	float s = uStar.w;
	float tw = 1.0 + 0.08 * sin(uTime.x * 3.1) + 0.05 * sin(uTime.x * 7.3);
	float r = length(p) / s;
	float glow = exp(-r * r * 40.0) * 1.2 + exp(-r * 5.0) * 0.3;
	float rays = 0.0;
	for (int k = 0; k < 4; k++) {
		float a = 3.14159 * 0.5 * float(k) + 0.06;
		rays += ray(p, a, s * 0.55 * tw, 1.2);
		rays += 0.55 * ray(p, a + 0.785, s * 0.3 * tw, 1.0);
	}
	rays += 0.25 * ray(p, 2.45, s * 0.75, 0.8) + 0.25 * ray(p, -0.69, s * 0.75, 0.8);
	float l = uStar.z * clamp(glow + 0.8 * rays, 0.0, 1.4);
	vec3 col = base.rgb + vec3(1.0, 0.98, 0.9) * l;
	fragColor = TDOutputSwizzle(vec4(min(col, vec3(1.0)), 1.0));
}
`;
export const MUG_VERTEX = `// The tea cup: position, normal and uv for its colour picture.
out vec3 vPos;
out vec3 vNrm;
out vec2 vUV;
void main() {
	vec4 w = TDDeform(TDPos());
	vPos = w.xyz;
	vNrm = normalize(TDDeformNorm(TDNormal()));
	vUV = uv[0].st;
	gl_Position = TDWorldToProj(w);
}
`;

export const MUG_PIXEL = `// The porcelain tea cup, in place of the PBR MAT of the TouchDesigner version (not metallic, roughness 0.6): its colour
// picture lit by the key and fill lights and the room light, and a soft room around it for the glaze to catch.
uniform sampler2D sColor;
uniform vec4 uCam;
uniform vec4 uKey;      // xyz toward the key light, w strength
uniform vec4 uFill;     // xyz toward the fill light, w strength
uniform vec4 uRoom;     // x room light, y light from the room around (a cool, bright sky), z roughness, w shine
uniform vec4 uSheen;    // x how much of the room the glaze reflects, yzw colour of the room
in vec3 vPos;
in vec3 vNrm;
in vec2 vUV;
out vec4 oFragColor;
const float PI = 3.14159265;
vec3 room(vec3 d) {      // brightest up and to the front left, where the key light is; dim behind and below
	float t = dot(d, normalize(vec3(-0.35, 0.8, 0.5)));
	return mix(vec3(0.25), vec3(1.0), smoothstep(-0.3, 0.9, t)) * uSheen.yzw;
}
vec3 lamp(vec3 n, vec3 v, vec3 L, float s, vec3 alb, float a) {
	float nl = max(dot(n, L), 0.0);
	float nv = max(dot(n, v), 1e-3);
	vec3 h = normalize(L + v);
	float nh = max(dot(n, h), 0.0);
	float a2 = a * a;
	float d = nh * nh * (a2 - 1.0) + 1.0;
	float D = a2 / (PI * d * d);
	float F = 0.04 + 0.96 * pow(1.0 - max(dot(h, v), 0.0), 5.0);
	float k = (a + 1.0) * (a + 1.0) / 8.0;
	float G = (nl / (nl * (1.0 - k) + k)) * (nv / (nv * (1.0 - k) + k));
	float spec = D * F * G / max(4.0 * nl * nv, 1e-3);
	return s * nl * (alb * (1.0 - F) / PI + vec3(spec) * uRoom.w);
}
void main() {
	TDCheckDiscard();
	vec3 n = normalize(vNrm);
	vec3 v = normalize(uCam.xyz - vPos);
	if (dot(n, v) < 0.0)
		n = -n;                 // two sided: the inside of the cup faces the other way
	vec3 alb = texture(sColor, vUV).rgb;
	float a = uRoom.z * uRoom.z;
	vec3 col = alb * uRoom.x / PI;
	col += lamp(n, v, normalize(uKey.xyz), uKey.w, alb, a);
	col += lamp(n, v, normalize(uFill.xyz), uFill.w, alb, a);
	float nv = max(dot(n, v), 0.0);
	float F = 0.04 + 0.96 * pow(1.0 - nv, 5.0) * (1.0 - 0.6 * uRoom.z);
	col += alb * room(n) * uRoom.y * (1.0 - F);
	col += room(reflect(-v, n)) * F * uSheen.x;
	oFragColor = TDOutputSwizzle(vec4(min(col, vec3(1.0)), 1.0));
}
`;

export const OVER = `// Over TOP: the render (input 0) over the backdrop (input 1), both premultiplied.
out vec4 fragColor;
void main() {
	vec4 a = texture(sTD2DInputs[0], vUV.st);
	vec4 b = texture(sTD2DInputs[1], vUV.st);
	fragColor = a + b * (1.0 - a.a);
}
`;

export const SPLIT = `// The two pictures side by side: the toy on its backdrop on the left, your camera with the toy over it on the right.
out vec4 fragColor;
void main() {
	vec2 uv = vUV.st;
	vec2 q = vec2(fract(uv.x * 2.0), uv.y);
	vec4 c = uv.x < 0.5 ? texture(sTD2DInputs[0], q) : texture(sTD2DInputs[1], q);
	fragColor = TDOutputSwizzle(c);
}
`;
