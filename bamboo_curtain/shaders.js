// The shaders of bamboo_curtain.toe (same text as its DATs).

export const CURTAIN_MAT_VERTEX = `// Bamboo curtain strands. One instance per strand: a long thin card (Grid SOP, 2 columns) bent along the
// strand's hanging chain read from sNodes (one pixel per node: xy position, z rest x, w sideways speed),
// with a smooth curve through the nodes. Picture height = 1, origin at the centre, y up (ortho camera).
uniform vec4 uStrand;   // x strands, y nodes per strand, z strand length, w strand half width
uniform vec4 uPic;      // x picture aspect (w/h), y height the strands hang from
uniform sampler2D sNodes;

out vec2 vAlong;        // x distance from the top along the strand, y across (-1 .. 1 = bead edges)
out vec2 vPaint;        // where this point sits in the painting when the curtain hangs still
out float vSpeed;       // sideways speed of the strand here
flat out int vStrand;

const float MARGIN = 1.3;   // card a bit wider than the bead, so the bead edge is smoothed in the pixel shader

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec4 node(int s, int j) { return texelFetch(sNodes, ivec2(s, clamp(j, 0, int(uStrand.y) - 1)), 0); }

void main() {
	int s = TDInstanceID();
	int last = int(uStrand.y) - 1;
	vec3 P = TDPos();
	float side = P.x * 2.0;                          // grid columns at x = -0.5 and 0.5
	float t = clamp(0.5 - P.y, 0.0, 1.0);            // 0 top .. 1 bottom
	float f = t * float(last);
	int j = min(int(floor(f)), last - 1);
	float u = f - float(j);
	vec4 n1 = node(s, j), n2 = node(s, j + 1);
	vec2 p1 = n1.xy, p2 = n2.xy;
	vec2 p0 = j > 0 ? node(s, j - 1).xy : 2.0 * p1 - p2;
	vec2 p3 = j + 2 <= last ? node(s, j + 2).xy : 2.0 * p2 - p1;
	vec2 a = 2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3;
	vec2 b = -p0 + 3.0 * p1 - 3.0 * p2 + p3;
	vec2 pos = 0.5 * (2.0 * p1 + (p2 - p0) * u + a * u * u + b * u * u * u);
	vec2 tng = normalize(0.5 * ((p2 - p0) + 2.0 * a * u + 3.0 * b * u * u) + vec2(0.0, -1e-6));
	vec2 nrm = vec2(-tng.y, tng.x);
	float hw = uStrand.w * (0.9 + 0.2 * hash(vec2(float(s), 3.0)));
	vec2 world = pos + nrm * side * hw * MARGIN;

	vAlong = vec2(t * uStrand.z, side * MARGIN);
	vPaint = vec2((n1.z + side * hw) / uPic.x + 0.5, uPic.y + 0.5 - t * uStrand.z);
	vSpeed = mix(n1.w, n2.w, u);
	vStrand = s;
	gl_Position = TDWorldToProj(vec4(world, 0.0, 1.0));
#ifdef TD_PICKING_ACTIVE
	TDWritePickingValues();
#endif
}
`;

export const CURTAIN_MAT_PIXEL = `// Painted bamboo on a string. Along the strand the string is cut into slots of uneven length; a slot holds a
// bamboo tube (matte, with fibres, sometimes a node ring) or a small round bead, with bare string showing
// between pieces. The lily picture is painted over the bamboo, and the fibres show through the paint.
// Premultiplied alpha.
uniform vec4 uStrand;   // w strand half width
uniform vec4 uBead;     // x slot length, y gap between pieces, z string thickness (x piece width), w paint strength
uniform vec4 uLook;     // x sheen, y light on the dark side, z piece opacity, w sheen slide from motion
uniform sampler2D sPaint;

in vec2 vAlong;
in vec2 vPaint;
in float vSpeed;
flat in int vStrand;
out vec4 oFragColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float edge(float k, float sid) { return (k + 0.4 * (hash(vec2(sid, k)) - 0.5)) * uBead.x; }

void main() {
	TDCheckDiscard();
	float sid = float(vStrand);
	float hw = uStrand.w;
	float a = vAlong.x + hash(vec2(sid, 1.0)) * uBead.x;
	float k = floor(a / uBead.x);
	float b0 = edge(k, sid), b1 = edge(k + 1.0, sid);
	if (a < b0) { b1 = b0; k -= 1.0; b0 = edge(k, sid); }
	else if (a > b1) { b0 = b1; k += 1.0; b1 = edge(k + 1.0, sid); }
	float piece = hash(vec2(sid * 1.37, k));
	bool ball = piece < 0.12;
	float x = abs(vAlong.y);
	float aa = max(fwidth(vAlong.y), 1e-3);

	float prof, dEnd, ring = 0.0;
	if (ball) {                                        // small round bead in the middle of its slot
		float rb = hw * 1.15;
		float dc = a - 0.5 * (b0 + b1);
		prof = sqrt(max(0.0, 1.0 - (dc / rb) * (dc / rb))) * 1.15;
		dEnd = rb - abs(dc);
	} else {                                           // bamboo tube filling the slot
		dEnd = min(a - b0, b1 - a) - 0.5 * uBead.y;
		float r = hw * 0.15;
		prof = dEnd <= 0.0 ? 0.0 : (dEnd < r ? sqrt(max(0.0, 1.0 - pow(1.0 - dEnd / r, 2.0))) : 1.0);
		if (b1 - b0 > 1.2 * uBead.x) {                 // long tubes have a node ring
			float rp = mix(b0, b1, 0.3 + 0.4 * hash(vec2(sid, k + 7.0)));
			ring = 1.0 - smoothstep(hw * 0.25, hw * 0.6, abs(a - rp));
			prof *= 1.0 + 0.06 * ring;
		}
	}
	float body = clamp((prof - x) / aa + 0.5, 0.0, 1.0) * step(0.0, dEnd);
	float str = clamp((uBead.z - x) / aa + 0.5, 0.0, 1.0) * (1.0 - body);

	// matte cylinder light, a soft sheen that slides while the strand swings
	float nx = clamp(vAlong.y / max(prof, 0.3), -1.0, 1.0);
	float ns = clamp(nx + clamp(vSpeed * uLook.w, -0.5, 0.5), -1.0, 1.0);
	vec3 n = vec3(ns, 0.0, sqrt(max(0.0, 1.0 - ns * ns)));
	vec3 L = normalize(vec3(-0.45, 0.0, 0.9));
	float diff = max(dot(n, L), 0.0);
	float sheen = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 8.0) * uLook.x;

	// bamboo: natural colour per piece, fibres along the length, darker cut ends and node rings
	vec3 bamboo = mix(vec3(0.88, 0.76, 0.56), vec3(0.74, 0.60, 0.42), hash(vec2(sid, k + 3.0)));
	float fibre = 0.80 + 0.14 * vnoise(vec2(vAlong.y * 4.0 + sid * 7.0, a * 6.0)) + 0.10 * vnoise(vec2(vAlong.y * 11.0 + sid, a * 60.0));
	float ends = ball ? 1.0 : mix(0.6, 1.0, smoothstep(0.0, hw * 0.8, dEnd));
	vec3 paint = texture(sPaint, vPaint).rgb;
	paint = clamp(mix(vec3(dot(paint, vec3(0.299, 0.587, 0.114))), paint, 1.15), 0.0, 1.0);   // a touch more colour, the bamboo dulls it
	vec3 base = mix(bamboo, paint * mix(vec3(1.0), bamboo / 0.88, 0.2), ball ? uBead.w * 0.6 : uBead.w) * fibre * ends * (1.0 - 0.35 * ring);
	vec3 col = base * (uLook.y + (1.0 - uLook.y) * diff) + sheen * vec3(1.0, 0.96, 0.9);
	vec3 strCol = vec3(0.32, 0.25, 0.18) * (0.6 + 0.4 * diff);

	float alpha = body * uLook.z + str * 0.85;
	if (alpha < 0.003)
		discard;
	oFragColor = TDOutputSwizzle(vec4(col * body * uLook.z + strCol * str * 0.85, alpha));
}
`;

export const COMPOSE_PIXEL = `// Final picture: the camera (what is behind the curtain) with a soft shadow of the strands on it, and the
// curtain on top. Inputs: 0 camera, 1 rendered curtain (premultiplied)
uniform vec4 uComp;   // x shadow strength, y shadow offset (fraction of height), z shadow softness (mip level), w camera brightness
out vec4 fragColor;

void main() {
	vec2 uv = vUV.st;
	vec2 res = uTDOutputInfo.res.zw;
	vec3 cam = texture(sTD2DInputs[0], uv).rgb * uComp.w;
	vec2 off = vec2(-0.5 * res.y / res.x, 1.0) * uComp.y;          // light from the upper left
	float sh = textureLod(sTD2DInputs[1], uv + off, uComp.z).a;
	cam *= 1.0 - uComp.x * sh;
	vec4 c = texture(sTD2DInputs[1], uv);
	fragColor = TDOutputSwizzle(vec4(cam * (1.0 - c.a) + c.rgb, 1.0));
}
`;
