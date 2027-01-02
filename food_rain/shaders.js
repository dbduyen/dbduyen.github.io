// The pictures of this toy, from the TouchDesigner version.

// All the foods are in one shape; uv.z is the number of the food. "sData" says where each copy is and how it is turned.
export const FOOD_VERTEX = `uniform sampler2D sData;
out Vert { vec3 nrm; vec2 uv; float how; } oVert;

vec3 turned(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }

void main() {
  vec3 uv = TDTexCoord(0);
  int k = int(uv.z + 0.5), i = TDInstanceID();
  vec4 a = texelFetch(sData, ivec2(2 * k, i), 0), q = texelFetch(sData, ivec2(2 * k + 1, i), 0);
  vec3 p = turned(TDPos(), q) * a.z * 0.5;
  float near = a.w > 4.5 ? 3600.0 : a.w >= 3.0 ? -600.0 : 300.0 * float(i) + 40.0 * float(k % 7);      // each food has its own depth: they pass in front of each other, never through
  oVert.nrm = turned(TDNormal(), q);
  oVert.uv = uv.xy;
  oVert.how = a.w;
  gl_Position = a.w > 0.5 && a.z > 0.5 ? TDWorldToProj(vec4(a.xy + p.xy, near + p.z, 1.0)) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

// The food's own colours with one soft light from above. In the mouth only what is between the lips can be seen; on the shelf a food
// that was not eaten yet is a plain berry coloured shape.
export const FOOD_PIXEL = `uniform sampler2D sColor;
uniform sampler2D sLips;     // the inside edge of the lips, 20 points, a row for each mouth that is eating
uniform sampler2D sShop;     // the awning and the shelf: what falls is behind them
uniform vec4 uLook;          // x light everywhere, y light from above, z how strong the plain shapes on the shelf are
uniform vec2 uScreen;
in Vert { vec3 nrm; vec2 uv; float how; } iVert;
out vec4 fragColor;

float between_lips(vec2 p, int row) {           // below 0 inside, in pixels
  float d = 1e9, s = 1.0;
  for (int i = 0, j = 19; i < 20; j = i, i++) {
    vec2 a = texelFetch(sLips, ivec2(i, row), 0).xy, b = texelFetch(sLips, ivec2(j, row), 0).xy, e = b - a, w = p - a;
    vec2 r = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-4), 0.0, 1.0);
    d = min(d, dot(r, r));
    bvec3 c = bvec3(p.y >= a.y, p.y < b.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}

void main() {
  vec2 at = gl_FragCoord.xy / uScreen;
  float seen = 1.0;
  vec3 n = normalize(iVert.nrm);
  if (!gl_FrontFacing && n.z < 0.0) n = -n;
  float light = uLook.x + uLook.y * max(0.0, dot(n, normalize(vec3(-0.35, 0.75, 0.6))));
  vec3 col = texture(sColor, iVert.uv).rgb * light;
  if (iVert.how > 1.5 && iVert.how < 2.5) {
    float d = between_lips(at * vec2(1280.0, 720.0), int((iVert.how - 2.0) * 10.0 + 0.5));
    seen = smoothstep(1.0, -1.5, d);
    if (seen < 0.02) discard;
    seen *= 0.9;                                             // (this tells COMPOSE to leave out the white edge)
    col *= mix(0.45, 1.0, smoothstep(0.0, -14.0, d));        // the lips shade what is behind them
  } else if (iVert.how < 1.5) {
    seen = 1.0 - texture(sShop, at).a;
    if (seen < 0.02) discard;
  } else if (iVert.how < 4.5) {
    float lit = iVert.how - 3.0;
    seen = mix(uLook.z, 1.0, lit);
    col = mix(vec3(0.84, 0.20, 0.38), col, lit);
  }
  fragColor = vec4(min(col, 1.0) * seen, seen);
}
`;

// The numbers: one square for each sign, always in front.
export const DIGIT_VERTEX = `uniform sampler2D sData;
out Vert { vec2 uv; float there; } oVert;

void main() {
  int i = TDInstanceID();
  vec4 a = texelFetch(sData, ivec2(i, 0), 0);
  vec2 q = TDPos().xy;
  float line = floor((a.w + 0.5) / 12.0);
  oVert.uv = vec2((a.w - 12.0 * line + q.x + 0.5) / 12.0, (2.5 - line + q.y) / 3.0);
  oVert.there = texelFetch(sData, ivec2(i, 1), 0).x;
  gl_Position = a.z > 0.5 ? TDWorldToProj(vec4(a.xy + q * vec2(0.6625, 1.0) * a.z, 3900.0, 1.0)) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;
export const DIGIT_PIXEL = `uniform sampler2D sDigits;
in Vert { vec2 uv; float there; } iVert;
out vec4 fragColor;

void main() {
  vec4 c = texture(sDigits, iVert.uv);
  float a = c.a * iVert.there;
  fragColor = vec4(c.rgb * a, a);
}
`;

// The camera, the shop front (awning, score box, shelf), then the foods with a white edge like stickers, then the numbers.
export const COMPOSE = `uniform vec4 uEdge;          // x how wide the white edge of a food is, in pixels
out vec4 fragColor;

void main() {
  vec2 uv = vUV.st;
  vec3 c = texture(sTD2DInputs[0], uv).rgb;
  vec4 s = texture(sTD2DInputs[1], uv);
  c = mix(c, s.rgb, s.a);
  float edge = 0.0, wide = uEdge.x * (uv.y < 0.122 ? 0.5 : 1.0);      // thinner on the shelf, the foods are small there
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 0.3927;
    edge = max(edge, smoothstep(0.93, 0.99, texture(sTD2DInputs[2], uv + vec2(cos(a), sin(a)) * wide / vec2(1280.0, 720.0)).a));
  }
  edge *= uv.y < 0.122 ? 1.0 : 1.0 - s.a;
  c = mix(c, vec3(1.0), edge);
  vec4 f = texture(sTD2DInputs[2], uv), n = texture(sTD2DInputs[3], uv);
  c = c * (1.0 - f.a) + f.rgb;
  fragColor = vec4(c * (1.0 - n.a) + n.rgb, 1.0);
}
`;
