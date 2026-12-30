// The shaders, as in the TouchDesigner version.

export const GAME = `// The water ring toss game in a Frutiger Aero case, over a sunlit underwater picture toned Aqua Splash: the waves
// overhead move and throw light, bubbles rise, twinkles and stars flash, a rainbow arcs over the top, clownfish and yellow
// tangs sit still in the picture, two dolphins ride a stream of water at the top left (over the corner of the camera window)
// and another stream splashes on the right. Your camera is in the window at the top,
// the water tank below (a window into the same picture) has tropical fish swimming behind the rings, two pegs, the
// rings, the bubbles, a glossy button on each side that presses in when you pinch on that side, and water balls with a
// fish inside float up beside the case.
// Inputs: 0 = camera, 1 = watergame/atlas.png (1280 x 1280: background, fish, splash, dolphins), 2 = game_data.
uniform vec4 uLook;   // x = case tint, y = water tint, z = ring gloss, w = bubble size

out vec4 fragColor;

const vec2 SCR = vec2(1280.0, 720.0);
const vec4 CASE = vec4(140.0, 6.0, 1000.0, 708.0);    // the plastic case: x, y, width, height (pixels from the top left)
const vec4 CAMR = vec4(248.0, 18.0, 784.0, 441.0);    // camera window
const vec4 TANK = vec4(300.0, 474.0, 680.0, 222.0);   // water tank (same size as W, H in "brain")
const vec2 BTN_L = vec2(222.0, 585.0), BTN_R = vec2(1058.0, 585.0), BTN = vec2(34.0, 48.0);
const float R = 17.0, TUBE = 6.0;                      // ring radius and thickness (same R as "brain")
const float PEG_X0 = 0.37, PEG_X1 = 0.63, PEG_TOP = 0.6;
const float NOZ = 0.2, LEAN = 0.2, EDDY = 0.24;            // same as NOZZLE, LEAN and EDDY in "brain"
const vec3 AQUA = vec3(0.522, 0.808, 0.820);          // PANTONE 14-4812 Aqua Splash, Color of the Year 2027 (#85CED1)
const vec3 AQUA_DEEP = vec3(0.20, 0.55, 0.57);         // a deeper shade of it for the buttons
// fish pictures in the atlas (x, y, width, height), all facing right; the last one is the school of yellow fish
const vec4 FR[11] = vec4[11](vec4(685.0, 723.0, 140.0, 99.0), vec4(833.0, 738.0, 144.0, 68.0), vec4(983.0, 728.0, 144.0, 89.0),
                             vec4(1133.0, 729.0, 144.0, 86.0), vec4(689.0, 828.0, 132.0, 99.0), vec4(833.0, 838.0, 144.0, 79.0),
                             vec4(983.0, 832.0, 144.0, 91.0), vec4(1149.0, 828.0, 112.0, 99.0), vec4(683.0, 945.0, 144.0, 75.0),
                             vec4(833.0, 943.0, 144.0, 78.0), vec4(984.0, 933.0, 292.0, 230.0));
const vec4 SPLASH = vec4(3.0, 954.0, 414.0, 272.0);       // the water splash picture
const vec4 DOLPHIN = vec4(425.0, 1065.0, 552.0, 186.0);   // the two leaping dolphins (heads to the right, about 12 degrees up)
// the still fish on the background (clownfish and golden tangs of the aquarium picture, lemon yellow tangs of the
// yellow school): where they sit on the screen (x, y, width, height, pixels from the top left) and where each one is
// in the atlas (a negative width = mirrored)
const int BGF_N = 12;
const vec4 BGF_S[12] = vec4[12](vec4(310.0, 449.0, 265.0, 220.0), vec4(700.0, 426.0, 218.0, 236.0), vec4(962.0, 279.0, 87.0, 73.0), vec4(46.0, 450.0, 94.0, 54.0),
                                vec4(59.0, 554.0, 78.0, 45.0), vec4(1012.0, 475.0, 93.0, 63.0), vec4(1062.0, 53.0, 150.0, 94.0), vec4(22.0, 370.0, 80.0, 50.0),
                                vec4(185.0, 582.0, 95.0, 60.0), vec4(258.0, 646.0, 85.0, 53.0), vec4(1161.0, 392.0, 90.0, 57.0), vec4(1000.0, 584.0, 100.0, 63.0));
const vec4 BGF_A[12] = vec4[12](vec4(2.0, 722.0, 265.0, 220.0), vec4(271.0, 722.0, 204.0, 221.0), vec4(424.0, 945.0, 87.0, 73.0), vec4(479.0, 786.0, 94.0, 54.0),
                                vec4(577.0, 840.0, 78.0, 45.0), vec4(1136.0, 1169.0, 93.0, 63.0), vec4(1132.0, 1169.0, -150.0, 94.0), vec4(577.0, 786.0, 80.0, 50.0),
                                vec4(479.0, 722.0, 95.0, 60.0), vec4(564.0, 844.0, -85.0, 53.0), vec4(668.0, 722.0, -90.0, 57.0), vec4(515.0, 945.0, 100.0, 63.0));
const int SEA_N = 5;                                      // same as SEA_FISH in "brain"
const int FISH_N = 7, FLOAT_N = 6;                        // same as TANK_FISH and FLOATERS in "brain"
const vec3 COLS[6] = vec3[6](vec3(1.0, 0.55, 0.72), vec3(1.0, 0.86, 0.35), vec3(0.55, 0.92, 0.55),
                             vec3(0.45, 0.78, 1.0), vec3(0.78, 0.62, 1.0), vec3(1.0, 0.66, 0.38));   // pink, yellow, green, blue, lilac, orange

vec4 D(int x, int y) { return texelFetch(sTD2DInputs[2], ivec2(x, y), 0); }

float hash(vec2 p)
{
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec4 atlasA(vec2 px) { return texture(sTD2DInputs[1], vec2(px.x, 1280.0 - px.y) / 1280.0); }
vec3 atlasAt(vec2 px) { return atlasA(px).rgb; }
vec3 background(vec2 p) { return atlasAt(clamp(p, vec2(0.5), SCR - 0.5)); }
// inside the tank: the part of the aquarium picture that lies behind it (the tank is a window into the same picture)
vec3 pool(vec2 uv) { return background(TANK.xy + clamp(uv, 0.0, 1.0) * TANK.zw); }

float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float rectSD(vec2 p, vec4 Rr, float r) { return sdBox(p - (Rr.xy + Rr.zw * 0.5), Rr.zw * 0.5, r); }
vec3 over(vec3 dst, vec3 c, float a) { return mix(dst, c, clamp(a, 0.0, 1.0)); }

vec4 spriteAt(vec4 fr, vec2 u) { return atlasA(fr.xy + clamp(u, 0.002, 0.998) * fr.zw); }

// a four pointed twinkle: a soft round core with a long thin cross of light (d in pixels, r = ray length)
float star(vec2 d, float r)
{
    vec2 a = abs(d) / r;
    float core = exp(-dot(a, a) * 30.0);
    float rays = exp(-a.x * 40.0) * exp(-a.y * 3.0) + exp(-a.y * 40.0) * exp(-a.x * 3.0);
    return core + 0.9 * rays;
}

// twinkles scattered over the sky and the sea, each one flashing now and then
vec3 glints(vec3 col, vec2 p, float t)
{
    for (int layer = 0; layer < 3; layer++) {
        float cell = layer == 0 ? 96.0 : (layer == 1 ? 150.0 : 230.0);     // small twinkles, bigger ones, big stars
        vec2 base = floor(p / cell - 0.5);                                     // the 2 x 2 cells around p
        for (int j = 0; j < 4; j++) {
            vec2 nid = base + vec2(float(j & 1), float(j >> 1));
            float h = hash(nid + float(layer) * 31.0);
            if (h < (layer == 2 ? 0.35 : 0.55)) continue;
            vec2 c = (nid + 0.2 + 0.6 * vec2(hash(nid + 1.7), hash(nid + 5.3))) * cell;
            float tw = pow(max(0.0, sin(t * (1.2 + 2.0 * h) + h * 40.0)), 6.0);
            if (layer == 2) tw = 0.55 + 0.45 * sin(t * (0.8 + h) + h * 30.0);   // the big stars stay lit and pulse
            float r = (layer == 0 ? 12.0 : (layer == 1 ? 22.0 : 42.0)) * (0.6 + 0.6 * hash(nid + 8.1));
            col += vec3(1.0, 1.0, 0.92) * star(p - c, r) * tw * 0.9;
        }
    }
    return col;
}

// fish swimming across the sea behind the case (screen pixels, y down)
vec3 seaFish(vec3 col, vec2 p)
{
    for (int i = 0; i < SEA_N; i++) {
        vec4 f = D(i, 4), g = D(32 + i, 6);
        vec4 fr = FR[clamp(int(f.w + 0.5), 0, 9)];
        float L = f.z, Hh = L * fr.w / fr.z;
        vec2 d = p - f.xy;
        if (L <= 0.0 || abs(d.x) > L * 0.55 || abs(d.y) > Hh * 0.55) continue;
        vec2 u = vec2(d.x * sign(g.x + 1e-5) / L, d.y / Hh) + 0.5;
        float tail = pow(max(0.0, 1.0 - u.x), 2.0);
        u.x += sin(g.y - u.x * 4.0) * 0.03 * tail;
        u.y += sin(g.y * 0.6 - u.x * 3.0) * 0.025 * tail;
        if (any(lessThan(u, vec2(0.0))) || any(greaterThan(u, vec2(1.0)))) continue;
        vec4 c = spriteAt(fr, u);
        col = mix(col, mix(c.rgb, vec3(0.45, 0.75, 0.9), 0.12), c.a);           // a little blue: they are under water
    }
    return col;
}

// the sea picture with the waves overhead moving (strongest near the surface at the top) and the light they throw
vec3 sea(vec2 p, float t)
{
    float near = 1.0 - smoothstep(60.0, 420.0, p.y);
    vec2 wob = vec2(sin(p.y * 0.045 + t * 1.6) + 0.5 * sin(p.x * 0.02 - t * 1.1), cos(p.x * 0.03 + t * 1.3)) * (1.5 + 5.0 * near);
    vec3 c = background(p + wob);
    float ca = sin(p.x * 0.035 + t * 1.2 + sin(p.y * 0.05 + t)) * sin(p.y * 0.045 - t * 0.9) + sin((p.x - p.y) * 0.025 + t * 0.7);
    c += vec3(0.85, 1.0, 1.0) * 0.07 * smoothstep(0.7, 1.7, ca) * (0.4 + 0.6 * near);
    return c;
}

// the still fish: drawn straight, never bent by the moving water (dim < 1 = a little deeper, inside the tank)
vec3 stillFish(vec3 col, vec2 p, float dim)
{
    for (int i = 0; i < BGF_N; i++) {
        vec4 s = BGF_S[i];
        vec2 u = (p - s.xy) / s.zw;
        if (any(lessThan(u, vec2(0.0))) || any(greaterThan(u, vec2(1.0)))) continue;
        vec4 f = spriteAt(BGF_A[i], u);
        col = mix(col, f.rgb * dim, f.a);
    }
    return col;
}

// the water splash picture (a stream running up to the right; mirror < 0 turns it to run up to the left), toned like
// the background: its dark parts deep Aqua Splash, its bright parts white
vec3 splashPic(vec3 col, vec2 p, vec2 sc, float sw, float mirror)
{
    float sh = sw * SPLASH.w / SPLASH.z;
    vec2 su = (p - sc) / vec2(sw, sh) * vec2(mirror, 1.0) + 0.5;
    if (all(greaterThanEqual(su, vec2(0.0))) && all(lessThanEqual(su, vec2(1.0)))) {
        vec4 s2 = spriteAt(SPLASH, su);
        float l = dot(s2.rgb, vec3(0.299, 0.587, 0.114));
        vec3 tone = l < 0.55 ? mix(AQUA_DEEP, AQUA, l / 0.55) : mix(AQUA, vec3(1.0), (l - 0.55) / 0.45);
        col = mix(col, tone, s2.a * 0.95);
    }
    return col;
}

// the water streams: the one the dolphins ride at the top left, and a big one on the right (the camera covers its far end)
const vec2 DOLPH_C = vec2(150.0, 168.0);                            // middle of the dolphin picture on the screen
vec3 streams(vec3 col, vec2 p)
{
    col = splashPic(col, p, DOLPH_C + vec2(26.0, 80.0), 520.0, 1.0);
    col = splashPic(col, p, vec2(1150.0, 300.0), 520.0, -1.0);
    return col;
}

// the two dolphins, drawn over the corner of your camera window so they are never cut; lightened toward Aqua Splash so
// they sit in the pale picture
vec3 dolphins(vec3 col, vec2 p)
{
    float a = radians(28.0);                                            // they head 40 degrees up (the picture leans 12)
    vec2 o = mat2(cos(a), sin(a), -sin(a), cos(a)) * (p - DOLPH_C);
    float w = 340.0, h = w * DOLPHIN.w / DOLPHIN.z;
    vec2 u = o / vec2(w, h) + 0.5;
    if (all(greaterThanEqual(u, vec2(0.0))) && all(lessThanEqual(u, vec2(1.0)))) {
        vec4 dc = spriteAt(DOLPHIN, u);
        vec3 d = mix(dc.rgb * 1.15 + 0.12, AQUA, 0.18);
        col = mix(col, d, dc.a);
    }
    return col;
}

// clear aqua bubbles rising all over the picture
vec3 seaBubbles(vec3 col, vec2 p, float t)
{
    for (int layer = 0; layer < 3; layer++) {
        float cell = 64.0 + 34.0 * float(layer);
        float speed = 22.0 + 16.0 * float(layer);
        vec2 q = p + vec2(0.0, t * speed);
        vec2 id = floor(q / cell);
        float h = hash(id + float(layer) * 17.0);
        if (h < 0.45) continue;
        vec2 c = (id + 0.25 + 0.5 * vec2(hash(id + 3.1), hash(id + 7.7))) * cell;
        c.x += sin(t * 1.3 + h * 20.0) * 5.0;
        float r = mix(3.0, 0.2 * cell, pow(hash(id + 9.9), 2.0));
        vec2 l = (q - c) / r;
        float d = length(l);
        if (d > 1.05) continue;
        vec3 bc = col * 0.92 + vec3(0.04, 0.14, 0.2) * d * d;
        bc = mix(bc, vec3(0.8, 0.98, 1.0), smoothstep(0.7, 1.0, d) * 0.7);
        bc = mix(bc, vec3(1.0), (1.0 - smoothstep(0.0, 0.35, length(l - vec2(-0.35, -0.4)))) * 0.85);
        col = mix(col, bc, 1.0 - smoothstep(0.96, 1.04, d));
    }
    return col;
}

// glossy rim around a window, in the aqua plastic
vec4 rim(vec2 p, vec4 Rr, float r, float width)
{
    float sd = rectSD(p, Rr, r);
    if (sd < -1.0 || sd > width + 1.0) return vec4(0.0);
    float u = clamp(sd / width, 0.0, 1.0);
    float top = 1.0 - clamp((p.y - Rr.y) / Rr.w, 0.0, 1.0);
    vec3 c = mix(AQUA * 0.7, mix(AQUA, vec3(1.0), 0.8), smoothstep(0.0, 0.6, sin(u * 3.14159)) * (0.55 + 0.45 * top));
    float a = smoothstep(-1.0, 0.0, sd) * (1.0 - smoothstep(width, width + 1.0, sd));
    return vec4(c, a);
}

// the clear aqua plastic case: the background seen through it, bent a little at the edges, with Vista-like gloss
vec3 plastic(vec2 p, vec3 col)
{
    float sd = rectSD(p, CASE, 64.0);
    if (sd > 1.0) return col;
    float edge = smoothstep(-40.0, 0.0, sd);
    vec2 e = vec2(1.0, 0.0);
    vec2 nrm = normalize(vec2(rectSD(p + e.xy, CASE, 64.0) - rectSD(p - e.xy, CASE, 64.0),
                              rectSD(p + e.yx, CASE, 64.0) - rectSD(p - e.yx, CASE, 64.0)) + 1e-5);
    vec3 seen = mix(col, background(p - nrm * 18.0 * edge), edge);    // bent at the rounded edge, straight through elsewhere
    vec3 c = mix(seen, AQUA * 0.9, 0.5 * uLook.x);
    float y = (p.y - CASE.y) / CASE.w;
    c += vec3(1.0) * 0.16 * (1.0 - smoothstep(0.0, 0.42, y)) * smoothstep(-6.0, -30.0, sd);     // glossy top half
    c += vec3(1.0) * 0.5 * (1.0 - smoothstep(0.0, 2.5, abs(sd + 3.0)));                       // bright outer edge
    c *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 3.0, abs(sd + 8.0)));                             // a darker line inside it
    return mix(col, c, smoothstep(1.0, -1.0, sd));
}

// a pinch marker on your hand in the camera window
vec3 hands(vec3 col, vec2 p, float t)
{
    vec2 ts = vec2(textureSize(sTD2DInputs[0], 0));
    float ac = ts.x / ts.y, aw = CAMR.z / CAMR.w;
    vec2 sc = ac > aw ? vec2(aw / ac, 1.0) : vec2(1.0, ac / aw);
    int nh = int(D(4, 3).x + 0.5);
    for (int i = 0; i < 6; i++) {
        if (i >= nh) break;
        vec4 h = D(8 + i, 3);
        vec2 c = CAMR.xy + ((h.xy - 0.5) / sc + 0.5) * CAMR.zw;
        float d = length(p - c);
        float pinch = h.z;
        float rr = mix(22.0, 13.0, pinch);
        float ring = 1.0 - smoothstep(0.6, 1.4, abs(d - rr));
        col = over(col, mix(vec3(1.0), AQUA, pinch), ring * 0.9);
        col += AQUA * pinch * 0.4 * exp(-d * d / 300.0);
    }
    return col;
}

// ---------- inside the tank ----------
float plume(vec2 q, float x0, float s, float J)
{
    // where a jet pushes the water (same shape as in "brain"): up from the nozzle, leaning to the middle, widening
    float xc = x0 + s * LEAN * q.y, sg = 26.0 + 0.3 * q.y;
    return J * exp(-pow((q.x - xc) / sg, 2.0)) * exp(-q.y / (0.8 * TANK.w));
}

vec3 water(vec2 q, vec2 uv, float t, float jetL, float jetR)
{
    // the underwater pool photo behind the water, wobbling where the jets stir it, with moving light from above
    float pl = plume(q, NOZ * TANK.z, 1.0, jetL) + plume(q, (1.0 - NOZ) * TANK.z, -1.0, jetR);
    // the half you pump swirls (like the rings): the picture behind twists around the middle of that half
    vec2 qs = q;
    for (int s = 0; s < 2; s++) {
        float J = s == 0 ? jetL : jetR;
        float sg = s == 0 ? 1.0 : -1.0;
        vec2 cs = vec2((s == 0 ? NOZ : 1.0 - NOZ) * TANK.z + sg * EDDY * TANK.z, 0.5 * TANK.w);
        vec2 d = qs - cs;
        float ang = sg * J * 0.55 * exp(-length(d) / (0.3 * TANK.z));
        qs = cs + mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * d;
    }
    // and ripples hard while the jet runs
    float stir = jetL * (1.0 - uv.x) + jetR * uv.x;
    vec2 wob = vec2(sin(q.y * 0.08 + t * 6.0), cos(q.x * 0.07 + t * 5.0)) * 3.0;
    vec2 uvw = vec2(qs.x / TANK.z, 1.0 - qs.y / TANK.w) + (wob * (0.25 + pl * 4.0 + 2.5 * stir)) / TANK.zw;
    vec3 c = pool(uvw) * 0.84;                                                                // a little deeper than outside, so the rings stand out
    c = mix(c, mix(AQUA, vec3(1.0), 0.15), 0.08 * uLook.y);                                // a touch of Aqua Splash
    float ca = sin(q.x * 0.05 + t * 1.3) * sin(q.y * 0.07 - t * 1.1) + sin((q.x + q.y) * 0.035 + t * 0.9);
    c += vec3(0.6, 0.95, 1.0) * 0.06 * smoothstep(0.6, 1.6, ca);                                 // caustics
    // the rushing water of a jet: bright streaks racing up it
    float streak = 0.5 + 0.5 * sin(q.y * 0.11 - t * 28.0 + sin(q.x * 0.09) * 2.0);
    c += vec3(0.85, 1.0, 1.0) * min(pl, 1.0) * (0.2 + 0.45 * smoothstep(0.55, 1.0, streak));
    return c;
}

vec4 fishPix(vec2 q, int i)
{
    // one fish in the tank (q in tank pixels, y up); it flips through edge-on when it turns and its tail swishes
    vec4 f = D(i, 5), g = D(i, 6);
    vec4 fr = FR[clamp(int(f.w + 0.5), 0, 10)];
    float L = f.z, Hh = L * fr.w / fr.z;
    vec2 d = q - f.xy;
    if (L <= 0.0 || abs(d.x) > L * 0.6 || abs(d.y) > Hh * 0.6) return vec4(0.0);
    float sx = max(abs(g.x), 0.06);
    vec2 u = vec2(d.x / (L * sx) * sign(g.x + 1e-5), -d.y / Hh) + 0.5;
    if (any(lessThan(u, vec2(0.0))) || any(greaterThan(u, vec2(1.0)))) return vec4(0.0);
    float tail = pow(max(0.0, 1.0 - u.x), 2.0);
    u.x += sin(g.y - u.x * 4.0) * 0.03 * tail;
    u.y += sin(g.y * 0.6 - u.x * 3.0) * 0.025 * tail;
    u = clamp(u, 0.002, 0.998);
    return atlasA(vec2(fr.x + u.x * fr.z, fr.y + u.y * fr.w));
}

vec4 ringPix(vec2 p, int i, float t, float gloss, out float front)
{
    // one ring: a circle of radius R seen at an angle (its axis n), drawn as a glossy pastel plastic tube
    vec4 a = D(i, 0), b = D(i, 1);
    vec2 c = vec2(TANK.x + a.x, TANK.y + TANK.w - a.y);
    vec3 n = vec3(a.z, a.w, b.x);
    front = 0.0;
    vec2 m = vec2(n.x, -n.y);
    float lm = length(m);
    m = lm > 1e-3 ? m / lm : vec2(0.0, 1.0);
    vec2 M = vec2(-m.y, m.x);
    vec2 d = p - c;
    if (dot(d, d) > (R + TUBE) * (R + TUBE)) return vec4(0.0);
    float u = dot(d, M), v = dot(d, m);
    float bm = R * abs(n.z);
    float eo = length(vec2(u / (R + TUBE * 0.5), v / (bm + TUBE * 0.5)));
    float ei = length(vec2(u / max(R - TUBE * 0.5, 1.0), v / max(bm - TUBE * 0.5, 0.01)));
    float inside = (1.0 - smoothstep(0.96, 1.04, eo)) * (bm > TUBE * 0.5 ? smoothstep(0.96, 1.04, ei) : 1.0);
    if (inside <= 0.0) return vec4(0.0);
    // across the tube: 0 at the inner edge, 1 at the outer edge -> round shading and a white shine
    float across = clamp((length(vec2(u, v / max(abs(n.z), 0.08))) - (R - TUBE * 0.5)) / TUBE, 0.0, 1.0);
    float roundness = sin(across * 3.14159);
    vec3 base = COLS[int(mod(b.y, 6.0))];
    vec3 col = base * (0.78 + 0.35 * roundness);
    float shine = pow(max(0.0, roundness), 6.0) * smoothstep(0.2, -0.6, normalize(d + 1e-4).y);
    col += vec3(1.0) * gloss * 0.55 * shine;
    front = step(0.0, -dot(d, m) * sign(n.z + 1e-4));                                           // the half that leans toward you
    return vec4(col, inside * 0.96);
}

vec3 peg(vec3 col, vec2 q, float px)
{
    // a clear plastic peg with a round tip
    float top = PEG_TOP * TANK.w;
    float rod = (1.0 - smoothstep(2.6, 3.8, abs(q.x - px))) * step(q.y, top);
    float tip = 1.0 - smoothstep(5.2, 6.6, length(q - vec2(px, top)));
    float a = max(rod, tip);
    vec3 c = mix(col * 1.1 + 0.08, vec3(0.95, 1.0, 1.0), 0.35 + 0.4 * (1.0 - smoothstep(0.0, 1.5, abs(q.x - px + 1.0))));
    return over(col, c, a * 0.85);
}

vec3 bubbles(vec3 col, vec2 q, float t, int count)
{
    for (int i = 0; i < 64; i++) {
        if (i >= count) break;
        vec4 b = D(i, 2);
        vec2 c = b.xy;
        float r = b.z * uLook.w;
        float d = length(q - c);
        if (d > r + 1.5) continue;
        float rl = d / r;
        vec3 bc = col + vec3(0.04, 0.18, 0.28) * (0.3 + 0.7 * rl * rl);
        bc = mix(bc, vec3(0.75, 0.97, 1.0), smoothstep(0.75, 0.98, rl) * 0.6);
        bc = mix(bc, vec3(1.0), (1.0 - smoothstep(0.0, 0.35, length((q - c) / r - vec2(-0.35, 0.35)))) * 0.8);
        col = mix(col, bc, 1.0 - smoothstep(r - 0.6, r + 0.6, d));
    }
    return col;
}

vec3 tank(vec3 col, vec2 p, float t)
{
    float sd = rectSD(p, TANK, 26.0);
    if (sd > 12.0) return col;
    vec4 g2 = D(2, 3), g3 = D(3, 3);
    float jetL = g2.z, jetR = g2.w, win = g3.y;
    if (sd < 0.5) {
        vec2 q = vec2(p.x - TANK.x, TANK.y + TANK.w - p.y);                  // tank pixels, y up (same as "brain")
        vec2 uv = vec2(q.x / TANK.z, 1.0 - q.y / TANK.w);
        vec3 c = water(q, uv, t, jetL, jetR);
        c = stillFish(c, p, 0.88);                                             // the still fish seen through the tank
        for (int i = 0; i < FISH_N; i++) {                                     // fish swim behind the rings and pegs
            vec4 fp = fishPix(q, i);
            c = mix(c, fp.rgb * 0.94 + AQUA * 0.05, fp.a);
        }
        float pegL = PEG_X0 * TANK.z, pegR = PEG_X1 * TANK.z;
        float front;
        // rings behind the pegs (all, and the far half of rings sitting on a peg)
        vec3 fr = vec3(0.0); float fa = 0.0;
        for (int i = 0; i < 14; i++) {
            vec4 rp = ringPix(p, i, t, uLook.z, front);
            if (rp.a <= 0.0) continue;
            bool hooked = D(i, 1).z > -0.5;
            if (hooked && front > 0.5) { fr = rp.rgb; fa = max(fa, rp.a); continue; }
            c = over(c, rp.rgb, rp.a);
        }
        c = peg(c, q, pegL);
        c = peg(c, q, pegR);
        c = over(c, fr, fa);                                                    // near half of rings on the pegs
        c = bubbles(c, q, t, int(D(4, 3).y + 0.5));
        // the two nozzles at the bottom
        for (int s = 0; s < 2; s++) {
            float nx = (s == 0 ? NOZ : 1.0 - NOZ) * TANK.z;
            float nz = 1.0 - smoothstep(7.0, 9.0, length((q - vec2(nx, 0.0)) / vec2(1.6, 1.0)));
            c = over(c, vec3(0.85, 0.95, 1.0) * 0.8, nz * 0.8);
        }
        // when all rings are on the pegs: sparkles all over the water
        if (win > 0.0) {
            vec2 cell = floor(q / 18.0);
            float h = hash(cell + floor(t * 6.0));
            float sp = step(0.93, h) * (1.0 - smoothstep(0.0, 6.0, length(fract(q / 18.0) * 18.0 - 9.0)));
            c += vec3(1.0, 1.0, 0.85) * sp * (1.0 - smoothstep(2.5, 4.0, win));
        }
        // the front glass of the tank: a soft diagonal shine
        c += vec3(1.0) * 0.12 * smoothstep(0.3, 0.0, abs(uv.x - uv.y * 0.35 - 0.12));
        c *= 1.0 - 0.3 * smoothstep(-16.0, 0.0, sd);                            // darker near the walls
        col = over(col, c, smoothstep(0.5, -0.5, sd));
    }
    vec4 rr = rim(p, TANK, 26.0, 10.0);
    return over(col, rr.rgb, rr.a);
}

// a ball of water with a fish inside, floating up beside the case (Helvetica Aqua style water globe)
vec3 floater(vec3 col, vec2 p, int i)
{
    vec4 b = D(i, 7), g = D(16 + i, 6);
    float r = b.z;
    if (r <= 0.0) return col;
    vec2 l = (p - b.xy) / r;
    float d = length(l);
    if (d > 1.06) return col;
    vec3 seen = background(b.xy - (p - b.xy) * 0.55);                  // a ball of water shows the world behind it upside down
    vec3 c = mix(seen, mix(AQUA, vec3(0.75, 0.95, 1.0), 0.4), 0.45) + vec3(0.03, 0.10, 0.14) * d * d;
    vec4 fr = FR[clamp(int(b.w + 0.5), 0, 9)];
    float L = r * 1.45, Hh = L * fr.w / fr.z;
    vec2 q = (p - b.xy) * (1.0 - 0.16 * d * d);                          // bigger toward the rim, like through water
    vec2 u = vec2(q.x * sign(g.x + 1e-5) / L, q.y / Hh) + 0.5;
    if (all(greaterThanEqual(u, vec2(0.0))) && all(lessThanEqual(u, vec2(1.0)))) {
        float tail = pow(1.0 - u.x, 2.0);
        u.x += sin(g.y - u.x * 4.0) * 0.03 * tail;
        u.y += sin(g.y * 0.6 - u.x * 3.0) * 0.025 * tail;
        vec4 fc = atlasA(vec2(fr.x + clamp(u.x, 0.002, 0.998) * fr.z, fr.y + clamp(u.y, 0.002, 0.998) * fr.w));
        c = mix(c, fc.rgb, fc.a * 0.96);
    }
    c = mix(c, vec3(0.72, 0.97, 1.0), smoothstep(0.74, 1.0, d) * 0.6);                              // aqua rim
    c = mix(c, vec3(1.0), (1.0 - smoothstep(0.0, 0.3, length((l - vec2(-0.36, -0.42)) / vec2(1.0, 0.66)))) * 0.9);  // window shine
    c = mix(c, vec3(1.0), (1.0 - smoothstep(0.0, 0.16, length(l - vec2(0.42, 0.5)))) * 0.35);
    c += vec3(1.0) * 0.5 * (1.0 - smoothstep(0.0, 0.03, abs(d - 0.985)));                        // thin bright edge
    return mix(col, c, 1.0 - smoothstep(0.98, 1.04, d));
}

vec3 button(vec3 col, vec2 p, vec2 c, float press, float held)
{
    // a glossy oval button like the toy's (in Aqua Splash), pressed in and glowing when you pinch on its side
    float k = 1.0 - 0.07 * max(press, held);
    vec2 d = (p - c) / (BTN * k);
    float e = length(d);
    if (e > 1.6) return col;
    col += AQUA * 0.6 * max(press, held * 0.5) * exp(-max(0.0, e - 1.0) * 6.0) * step(1.0, e);        // glow around it
    float a = 1.0 - smoothstep(0.97, 1.03, e);
    vec3 b = mix(AQUA_DEEP, AQUA, 0.45 + 0.35 * (1.0 - d.y)) * (1.0 - 0.25 * max(press, held));
    b *= 1.0 - 0.35 * smoothstep(0.75, 1.0, e);                                                       // rounded edge
    float hl = 1.0 - smoothstep(0.0, 1.0, length((d - vec2(-0.15, -0.5)) / vec2(0.55, 0.28)));
    b = mix(b, vec3(1.0), hl * 0.75 * (1.0 - 0.5 * press));
    float ring = 1.0 - smoothstep(0.03, 0.09, abs(e - 1.08));
    col = over(col, vec3(0.92, 0.99, 1.0), ring * 0.8);                                                // clear plastic collar
    return over(col, b, a);
}

void main()
{
    vec2 p = vec2(vUV.x, 1.0 - vUV.y) * SCR;
    float t = D(3, 3).x;
    vec4 pr = D(2, 3), pin = D(4, 3);
    vec3 col = sea(p, t);
    col = stillFish(col, p, 1.0);
    col = seaFish(col, p);
    col = seaBubbles(col, p, t);
    col = glints(col, p, t);
    col = plastic(p, col);
    col = streams(col, p);
    for (int i = 0; i < FLOAT_N; i++) col = floater(col, p, i);

    float sdc = rectSD(p, CAMR, 18.0);
    if (sdc < 1.0) {
        vec2 ts = vec2(textureSize(sTD2DInputs[0], 0));
        float ac = ts.x / ts.y, aw = CAMR.z / CAMR.w;
        vec2 sc = ac > aw ? vec2(aw / ac, 1.0) : vec2(1.0, ac / aw);
        vec2 w = (p - CAMR.xy) / CAMR.zw;
        vec2 cu = (w - 0.5) * sc + 0.5;
        vec3 cam = texture(sTD2DInputs[0], vec2(cu.x, 1.0 - cu.y)).rgb;
        cam *= 1.0 - 0.3 * smoothstep(-20.0, 0.0, sdc);
        cam += vec3(1.0) * 0.07 * smoothstep(0.35, 0.0, abs(w.x - w.y * 0.6 - 0.15));
        col = over(col, cam, smoothstep(0.5, -0.5, sdc));
        col = hands(col, p, t);
    }
    vec4 rr = rim(p, CAMR, 18.0, 10.0);
    col = over(col, rr.rgb, rr.a);
    col = dolphins(col, p);

    col = tank(col, p, t);
    col = button(col, p, BTN_L, pr.x, pin.z);
    col = button(col, p, BTN_R, pr.y, pin.w);
    fragColor = TDOutputSwizzle(vec4(clamp(col, 0.0, 1.0), 1.0));
}
`;

export const MIST = `// A light bloom over the whole game: its own blur laid over it, softer on your camera so you stay clear.
uniform vec4 uGlow;   // x = bloom on the game, y = bloom on the camera window

out vec4 fragColor;

const vec4 CAMR = vec4(248.0, 18.0, 784.0, 441.0);

float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

void main()
{
    vec2 p = vec2(vUV.x, 1.0 - vUV.y) * vec2(1280.0, 720.0);
    vec3 c = texture(sTD2DInputs[0], vUV.st).rgb;
    vec3 g = texture(sTD2DInputs[1], vUV.st).rgb;
    float inCam = 1.0 - smoothstep(-30.0, 0.0, sdBox(p - CAMR.xy - CAMR.zw * 0.5, CAMR.zw * 0.5, 18.0));
    float k = mix(uGlow.x, uGlow.y, inCam);
    c = 1.0 - (1.0 - c) * (1.0 - g * k);
    fragColor = TDOutputSwizzle(vec4(c, 1.0));
}
`;
