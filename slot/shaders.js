// The shaders, as in the TouchDesigner version.

export const MACHINE = `// The slot machine. The whole screen is the cabinet: your camera in the window at the top,
// three reels below. Blink to spin. When the reels stop, the vibe that wins
// (soda pop or cyber zen) dresses the cabinet, and its stickers pop up around the screen.
// Inputs: 0 = camera, 1 = slot/atlas.png, 2 = machine_data (written by "brain").
uniform vec4 uLook;   // x = sticker size, y = bulb glow, z = gingham strength, w = result banner size
uniform vec4 uMist;   // x = soft bloom over the pictures, y = white haze over the pictures

out vec4 fragColor;

const vec2 SCR = vec2(1280.0, 720.0);
const vec4 CAMR = vec4(248.0, 10.0, 784.0, 441.0);    // camera window: x, y, width, height (pixels from the top left)
const vec4 REELR = vec4(316.0, 521.0, 648.0, 186.0);  // reel window
const vec4 PLATE = vec4(490.0, 465.0, 300.0, 44.0);   // JACKPOT plate between the camera and the reels
const float LACE_W = 1148.0;                          // length of one tile of the lace trim in slot/atlas.png
const float REEL_W = 200.0, REEL_GAP = 24.0, CELL = 116.0;
const vec3 SODA = vec3(0.93, 0.27, 0.47);             // raspberry pink
const vec3 ZEN = vec3(0.16, 0.70, 0.68);              // aqua
const vec3 GOLD = vec3(1.0, 0.82, 0.30);

vec4 D(int x, int y) { return texelFetch(sTD2DInputs[2], ivec2(x, y), 0); }

float hash(vec2 p)
{
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec4 atlasAt(vec2 px, float lod) { return textureLod(sTD2DInputs[1], vec2(px.x, 1280.0 - px.y) / 1280.0, lod); }

vec4 tileAt(float t, vec2 uv, float lod)      // uv 0..1 inside a 192 px tile, y down
{
    int ti = int(t + 0.5);
    vec2 o = vec2(float(ti % 6), float(ti / 6)) * 192.0;
    return atlasAt(o + clamp(uv, vec2(0.008), vec2(0.992)) * 192.0, lod);
}

// a soft mist over a picture: its own blur laid over it (light bloom) and a thin white haze
vec3 mist(vec3 c, vec3 soft)
{
    c = 1.0 - (1.0 - c) * (1.0 - soft * uMist.x);
    return mix(c, vec3(1.0, 0.99, 0.98), uMist.y);
}

float sdBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
float rectSD(vec2 p, vec4 R, float r) { return sdBox(p - (R.xy + R.zw * 0.5), R.zw * 0.5, r); }
vec2 rot2(vec2 d, float a) { float c = cos(a), s = sin(a); return vec2(c * d.x + s * d.y, -s * d.x + c * d.y); }

vec4 over(vec4 dst, vec3 c, float a) { return vec4(mix(dst.rgb, c, clamp(a, 0.0, 1.0)), 1.0); }
vec4 overP(vec4 dst, vec4 src) { return vec4(dst.rgb * (1.0 - src.a) + src.rgb, 1.0); }   // premultiplied source

// a picture from the atlas placed on screen (premultiplied rgba)
vec4 sprite(vec2 p, vec2 c, float size, float ti, float rot, float flip)
{
    vec2 d = rot2(p - c, rot);
    d.x *= flip;
    vec2 uv = d / size + 0.5;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
    float lod = max(0.0, log2(192.0 / size));
    vec4 im = tileAt(ti, uv, lod);
    vec4 b = tileAt(ti, uv, lod + 2.5);
    im.rgb = mist(im.rgb / max(im.a, 1e-3), b.rgb / max(b.a, 1e-3)) * im.a;   // cut-outs keep their edge
    return im;
}

// ---------- cabinet ----------
vec3 cabinet(vec2 p, float m, float t)
{
    float y = p.y / SCR.y;
    // soda pop: pink and white gingham like the tablecloth in the kissaten photo
    vec2 g = mod(floor(p / 18.0), 2.0);
    float cover = (g.x + g.y) * 0.5;
    vec3 soda = mix(vec3(1.0, 0.93, 0.95), vec3(0.97, 0.66, 0.76), cover * uLook.z);
    soda *= mix(1.03, 0.9, y);
    // cyber zen: mint glass with soft light spots, bamboo on both sides
    vec3 zen = mix(vec3(0.88, 0.99, 0.95), vec3(0.58, 0.87, 0.83), y);
    for (int i = 0; i < 7; i++) {
        float fi = float(i);
        vec2 c = vec2(hash(vec2(fi, 1.0)) * SCR.x, mod(hash(vec2(fi, 2.0)) * SCR.y - t * (8.0 + fi * 2.0), SCR.y + 80.0) - 40.0);
        float r = 18.0 + 26.0 * hash(vec2(fi, 3.0));
        zen += vec3(0.9, 1.0, 1.0) * 0.16 * smoothstep(r, r * 0.4, length(p - c));
    }
    float u = p.x < 160.0 ? p.x / 160.0 : (SCR.x - p.x) / 160.0;
    if (u < 1.0) {
        vec3 bam = atlasAt(vec2(1152.0 + clamp(u, 0.0, 1.0) * 126.0 + 1.0, y * 1278.0 + 1.0), 0.6).rgb;
        zen = mix(zen, bam * 1.08, 1.0 - smoothstep(0.7, 1.0, u));
    }
    return mix(soda, zen, m);
}

// chrome rim around a rounded window; returns (colour, coverage)
vec4 chrome(vec2 p, vec4 R, float r, float width, vec3 tint)
{
    float sd = rectSD(p, R, r);
    if (sd < -1.0 || sd > width + 1.0) return vec4(0.0);
    vec2 e = vec2(1.0, 0.0);
    vec2 n = normalize(vec2(rectSD(p + e.xy, R, r) - rectSD(p - e.xy, R, r), rectSD(p + e.yx, R, r) - rectSD(p - e.yx, R, r)) + 1e-5);
    float lit = 0.5 + 0.5 * dot(n, normalize(vec2(-0.35, -1.0)));
    float band = sin(clamp(sd / width, 0.0, 1.0) * 3.14159);
    vec3 c = mix(vec3(0.52, 0.53, 0.56), vec3(1.0), lit * 0.75 + band * 0.25);
    c = mix(c, c * tint * 1.25, 0.18);
    float a = smoothstep(-1.0, 0.0, sd) * (1.0 - smoothstep(width, width + 1.0, sd));
    return vec4(c, a);
}

// light bulbs around a frame: they twinkle, chase while spinning, flash on a win
vec2 perim(vec4 R, float s)
{
    if (s < R.z) return vec2(R.x + s, R.y);
    s -= R.z;
    if (s < R.w) return vec2(R.x + R.z, R.y + s);
    s -= R.w;
    if (s < R.z) return vec2(R.x + R.z - s, R.y + R.w);
    s -= R.z;
    return vec2(R.x, R.y + R.w - s);
}

vec4 bulbs(vec4 dst, vec2 p, vec4 R, float spacing, vec3 acc, float spinning, float flash, float t, float skip)
{
    vec2 q = clamp(p, R.xy, R.xy + R.zw);
    float l = q.x - R.x, rr = R.x + R.z - q.x, tp = q.y - R.y, b = R.y + R.w - q.y;
    float mn = min(min(l, rr), min(tp, b));
    float s = mn == tp ? l : (mn == rr ? R.z + tp : (mn == b ? R.z + R.w + rr : 2.0 * R.z + R.w + b));
    float per = 2.0 * (R.z + R.w);
    float n = floor(per / spacing);
    float sp = per / n;
    float idx = floor(s / sp + 0.5);
    float best = 1e9, bi = 0.0;
    for (int k = -1; k <= 1; k++) {
        float ii = mod(idx + float(k), n);
        float dd = length(p - perim(R, ii * sp));
        if (dd < best) { best = dd; bi = ii; }
    }
    if (best > 30.0) return dst;
    vec2 bc = perim(R, bi * sp);
    if (skip > 0.5 && skip < 1.5 && bc.y > R.y + R.w - 0.5) return dst;      // no bulbs along the bottom edge
    if (skip > 1.5 && bc.y < R.y + 0.5) return dst;                           // no bulbs along the top edge
    if (rectSD(bc, PLATE, 22.0) < 12.0) return dst;                           // none over the JACKPOT plate
    float on = 0.6 + 0.4 * sin(t * 2.2 + bi * 0.9);                           // idle twinkle
    on = mix(on, step(mod(bi - t * 16.0, 4.0), 1.2), spinning);               // chase while spinning
    on = mix(on, step(0.5, fract(t * 5.0 + mod(bi, 2.0) * 0.5)), clamp(flash * 2.0, 0.0, 1.0));
    float disc = 1.0 - smoothstep(5.6, 6.8, best);
    float ring = (1.0 - smoothstep(6.8, 8.2, best)) * (1.0 - disc);
    vec3 unlit = mix(acc, vec3(1.0), 0.45) * 0.78;
    vec3 lit = mix(vec3(1.0, 0.98, 0.93), acc, 0.12) * 1.12;
    vec3 core = mix(unlit, lit, on) * (0.82 + 0.3 * (1.0 - best / 7.0));
    core += vec3(1.0) * 0.5 * (1.0 - smoothstep(0.0, 2.2, length(p - bc - vec2(-1.8, -2.0))));
    vec3 c = mix(dst.rgb, vec3(0.88, 0.89, 0.92), ring);
    c = mix(c, core, disc);
    c += (acc * 0.55 + 0.45) * on * exp(-best * best / 170.0) * 0.55 * uLook.y * (1.0 - disc);
    return vec4(c, 1.0);
}

// ---------- reels ----------
vec3 badge(vec2 d, float sym, float win)
{
    vec3 paper = vec3(1.0, 0.975, 0.94);
    vec2 hs = vec2(82.0, 50.0);
    float e = length(d / hs);
    vec3 rim = sym < 3.5 ? SODA : ZEN;
    float shadow = 1.0 - smoothstep(0.85, 1.25, length((d - vec2(3.0, 6.0)) / hs));
    vec3 c = paper * (1.0 - 0.22 * shadow);
    float aa = 1.6 / hs.y;
    float edge = 1.0 - smoothstep(1.0 - aa, 1.0, e);
    float inner = 1.0 - smoothstep(0.86 - aa, 0.86, e);
    float rimz = 1.0 - smoothstep(0.94 - aa, 0.94, e);
    float s = 2.0 * hs.x * 0.86;
    vec3 photo = mist(tileAt(sym, d / s + 0.5, 0.5).rgb, tileAt(sym, d / s + 0.5, 3.0).rgb);
    vec3 b = mix(vec3(1.0), rim, rimz);
    b = mix(b, photo, inner);
    float gloss = 1.0 - smoothstep(0.0, 1.0, length((d - vec2(-12.0, -28.0)) / vec2(58.0, 16.0)));
    b += gloss * 0.32 * inner;
    b += rim * win * (1.0 - inner) * rimz * 0.6;
    c = mix(c, b, edge);
    c += rim * win * 0.35 * smoothstep(1.35, 1.0, e) * (1.0 - edge);
    return c;
}

vec4 reels(vec4 dst, vec2 p, float m, float t, float flash, float ready)
{
    float sdw = rectSD(p, REELR, 12.0);
    if (sdw > 0.0) return dst;
    vec3 acc = mix(SODA, ZEN, m);
    vec3 c = mix(acc, vec3(1.0), 0.3) * (0.85 + 0.15 * sin(t * 3.0));         // backlight between the reels
    float rx = p.x - REELR.x;
    float r = floor(rx / (REEL_W + REEL_GAP));
    float lx = rx - r * (REEL_W + REEL_GAP);
    float cy = REELR.y + REELR.w * 0.5;
    if (r >= 0.0 && r < 3.0 && lx < REEL_W) {
        int ri = int(r);
        vec4 rd = D(ri, 0);
        float uy = (cy - p.y) / CELL;                 // cells, up positive
        float blur = clamp(abs(rd.y) / 60.0, 0.0, 0.6);
        float jit = hash(p + fract(t * 7.0) * 31.0);
        vec3 sum = vec3(0.0);
        for (int k = 0; k < 10; k++) {
            float q = rd.x + uy + ((float(k) + jit) / 10.0 - 0.5) * blur;
            float cell = floor(q + 0.5);
            float f = q - cell;
            float sym = D(ri * 8 + int(mod(cell, 8.0)), 1).x;
            float win = ready * flash * step(abs(uy), 0.5) * (0.6 + 0.4 * sin(t * 12.0));
            sum += badge(vec2(lx - REEL_W * 0.5, -f * CELL), sym, win);
        }
        vec3 reel = sum / 10.0;
        float yn = (p.y - cy) / (REELR.w * 0.5);
        float sh = 0.3 + 0.7 * cos(clamp(yn, -1.0, 1.0) * 1.2);
        float sx = lx / REEL_W * 2.0 - 1.0;
        sh *= 1.0 - 0.2 * sx * sx;
        c = reel * sh;
    }
    // pay line
    float pl = 1.0 - smoothstep(0.6, 1.6, abs(p.y - cy));
    c = mix(c, acc * 0.6, pl * 0.55);
    // glass
    c += vec3(1.0) * 0.07 * smoothstep(0.0, 1.0, 1.0 - (p.y - REELR.y) / 60.0);
    c *= 1.0 - 0.5 * smoothstep(-14.0, 0.0, sdw);
    return over(dst, c, smoothstep(0.5, -0.5, sdw));
}

// ---------- result banner ----------
vec2 plateText(vec2 p, vec2 c, float h, float which)
{
    vec2 uv = (p - c) / vec2(h * 3.0, h) + 0.5;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec2(0.0);
    vec2 o = vec2(floor(which + 0.5) * 384.0, 1152.0);
    return atlasAt(o + uv * vec2(384.0, 128.0), max(0.0, log2(128.0 / h))).rg;
}

vec4 banner(vec4 dst, vec2 p, float m, float jack, float show, float t)
{
    // JACKPOT, big, across the bottom of the camera window (below your face), when all three reels match
    if (show <= 0.0) return dst;
    float pop = show < 0.25 ? 1.0 + 0.25 * sin(show / 0.25 * 3.14159) : 1.0;
    float h = 86.0 * uLook.w * pop;
    vec2 c = vec2(CAMR.x + CAMR.z * 0.5, CAMR.y + CAMR.w - 58.0);
    vec2 tx = plateText(p, c, h, 2.0);           // only JACKPOT on the plate
    vec3 col = GOLD;
    float fade = smoothstep(0.0, 0.12, show) * (1.0 - smoothstep(2.6, 3.2, show));
    vec3 c2 = mix(dst.rgb, vec3(1.0), tx.y * 0.85 * fade);          // white halo
    c2 = mix(c2, col * 1.1, tx.x * fade);
    return vec4(c2, 1.0);
}

// ---------- your eyes ----------
vec2 camScale()
{
    vec2 ts = vec2(textureSize(sTD2DInputs[0], 0));
    float ac = ts.x / ts.y, aw = CAMR.z / CAMR.w;
    return ac > aw ? vec2(aw / ac, 1.0) : vec2(1.0, ac / aw);
}

vec2 camToScreen(vec2 cuv) { return CAMR.xy + ((cuv - 0.5) / camScale() + 0.5) * CAMR.zw; }

vec4 eyes(vec4 dst, vec2 p, vec3 acc, int who)
{
    // one eye only: the one on the LEFT of the picture, thin 1 px corner marks and a dot on the iris
    int k = who * 6;                         // six pixels a person: two eyes, two irises, how much this one is blinking
    vec4 e0 = D(k, 2), e1 = D(k + 1, 2);
    float flash = D(k + 4, 2).x;
    bool first = camToScreen(e0.xy).x <= camToScreen(e1.xy).x;
    vec4 ed = first ? e0 : e1;
    vec2 c = camToScreen(ed.xy);
    float w = ed.z / camScale().x * CAMR.z;
    if (w < 4.0) return dst;
    vec2 hs = vec2(w * 0.78, w * mix(0.52, 0.22, flash));
    vec2 d = abs(p - c);
    float arm = min(hs.x, hs.y) * 0.7;
    float hline = (1.0 - smoothstep(0.25, 0.85, abs(d.y - hs.y))) * step(hs.x - arm, d.x) * (1.0 - smoothstep(hs.x, hs.x + 0.6, d.x));
    float vline = (1.0 - smoothstep(0.25, 0.85, abs(d.x - hs.x))) * step(hs.y - arm, d.y) * (1.0 - smoothstep(hs.y, hs.y + 0.6, d.y));
    vec3 col = mix(vec3(1.0), acc * 1.2, flash);
    dst = over(dst, col, max(hline, vline) * 0.9);
    // the iris follows where you look
    vec2 ir = camToScreen(D(k + (first ? 2 : 3), 2).xy);
    float di = length(p - ir);
    dst = over(dst, acc, (1.0 - smoothstep(1.8, 2.6, di)) * 0.9);
    dst = over(dst, vec3(1.0), (1.0 - smoothstep(0.5, 1.2, di)) * 0.9);
    return dst;
}

// ---------- stickers ----------
vec4 stickers(vec4 dst, vec2 p, float t, int count, float m)
{
    for (int i = 0; i < 20; i++) {
        if (i >= count) break;
        vec4 a = D(i, 4), b = D(i, 5);
        float age = b.x, life = b.y, rot = b.z;
        float kind = floor(b.w), seed = fract(b.w) * 2.0;
        float u = clamp(age / 0.35, 0.0, 1.0);
        float pop = 1.0 + 2.2 * pow(u - 1.0, 3.0) + 1.2 * pow(u - 1.0, 2.0);   // springs in
        float out_ = 1.0 - smoothstep(life - 0.45, life, age);
        float size = a.z * uLook.x * pop * mix(0.6, 1.0, out_);
        if (size < 2.0) continue;
        vec2 c = a.xy + vec2(0.0, sin(t * 1.6 + seed * 6.28) * 4.0);
        float r = rot + 0.06 * sin(t * 1.1 + seed * 9.0);
        if (length(p - c) > size * 0.8) continue;
        if (kind < 0.5) {
            // a picture inside a Frutiger Aero bubble, as in aero.toe: clear aqua glass, the picture seen as through a lens,
            // a light aqua glow growing toward a cyan rim with a thin white edge, two glossy window highlights
            float rad = size * 0.5;
            vec2 d = rot2(p - c, r) / rad;
            float rr = dot(d, d);
            if (rr > 1.0) continue;
            float rl = sqrt(rr), z = sqrt(max(0.0, 1.0 - rr));
            float edge = (1.0 - smoothstep(1.0 - 1.5 / rad, 1.0, rl)) * out_;
            vec3 bc = dst.rgb;
            vec2 q = d / (1.0 + 0.6 * (1.0 - z));
            float lod = max(0.0, log2(192.0 / size));
            vec3 inner = mist(tileAt(a.w, 0.5 + q * 0.47, lod).rgb, tileAt(a.w, 0.5 + q * 0.47, lod + 2.5).rgb);
            float l = dot(inner, vec3(0.299, 0.587, 0.114));
            inner = mix(vec3(l), inner, 1.12) * 1.05;
            bc = mix(bc, inner, smoothstep(1.0, 0.72, rl));
            // the glass takes the colour of the frame: pink for soda pop, aqua for cyber zen
            vec3 glow = mix(vec3(0.30, 0.07, 0.15), vec3(0.04, 0.2, 0.32), m);
            vec3 rimc = mix(vec3(1.0, 0.62, 0.78), vec3(0.55, 0.9, 1.0), m);
            vec3 lowc = mix(vec3(1.0, 0.75, 0.86), vec3(0.6, 0.95, 1.0), m);
            float fres = pow(1.0 - z, 2.0);
            bc += glow * (0.35 + 0.65 * fres);
            bc = mix(bc, rimc, smoothstep(0.8, 0.97, rl) * 0.45);
            bc = mix(bc, vec3(1.0), smoothstep(0.955, 0.99, rl) * 0.5);
            bc += lowc * 0.25 * smoothstep(-0.3, -0.95, -d.y) * fres;
            vec2 h = d - vec2(-0.36, -0.42);
            h = mat2(0.82, -0.57, 0.57, 0.82) * h;
            float big = smoothstep(1.0, 0.55, length(h / vec2(0.34, 0.18)));
            float small = smoothstep(1.0, 0.3, length((d - vec2(0.45, 0.42)) / 0.07));
            bc = mix(bc, vec3(1.0), clamp(big * 0.85 + small * 0.6, 0.0, 1.0));
            dst = vec4(mix(dst.rgb, bc, edge), 1.0);
        } else {
            // cut-out with a white sticker outline
            vec4 im = sprite(p, c, size, a.w, r, 1.0);
            float o = 0.0;
            for (int k = 0; k < 8; k++) {
                float ang = float(k) * 0.7854;
                o = max(o, sprite(p + vec2(cos(ang), sin(ang)) * 4.0, c, size, a.w, r, 1.0).a);
            }
            float sh = sprite(p - vec2(3.0, 6.0), c, size, a.w, r, 1.0).a * 0.3;
            dst = over(dst, vec3(0.0), sh * out_);
            dst = over(dst, vec3(1.0), o * out_);
            dst.rgb = mix(dst.rgb, dst.rgb * (1.0 - im.a) + im.rgb, out_);
        }
    }
    return dst;
}

// ---------- JACKPOT plate ----------
vec4 plate(vec4 dst, vec2 p, float m, float jack, float spinning, float t)
{
    vec4 ch = chrome(p, PLATE, 22.0, 4.0, mix(SODA, ZEN, m));
    float sd = rectSD(p, PLATE, 22.0);
    if (sd < 0.0) {
        vec3 inside = mix(vec3(0.42, 0.06, 0.18), vec3(0.03, 0.30, 0.30), m) * (0.8 + 0.25 * (1.0 - (p.y - PLATE.y) / PLATE.w));
        vec2 tx = plateText(p, PLATE.xy + PLATE.zw * 0.5, 54.0, 2.0);
        float on = 0.6 + 0.4 * sin(t * 2.0);                             // glows softly while waiting
        on = mix(on, step(0.5, fract(t * 6.0)), spinning);               // blinks while the reels spin
        on = mix(on, 0.55 + 0.45 * step(0.5, fract(t * 8.0)), jack);     // flashes gold on a jackpot
        vec3 col = mix(mix(vec3(1.0, 0.84, 0.91), vec3(0.8, 1.0, 0.96), m), GOLD, jack);
        inside += col * tx.y * 0.5 * on;
        inside = mix(inside, col * (0.55 + 0.6 * on), tx.x);
        inside += vec3(1.0) * 0.08 * smoothstep(0.0, 1.0, 1.0 - (p.y - PLATE.y) / 14.0);   // glass shine
        dst = vec4(inside, 1.0);
    }
    return over(dst, ch.rgb, ch.a);
}

// ---------- soda pop: lace and a beaded curtain ----------
vec4 laceAt(float u, float v)          // u: pixels along the trim, v: 0 at the sewn edge, 1 at the scallop tips
{
    if (v < 0.0 || v > 1.0) return vec4(0.0);
    vec4 l = atlasAt(vec2(mod(u, LACE_W), 576.5 + v * 95.0), 0.0);
    l.rgb = mix(vec3(1.0, 0.97, 0.98) * l.a, l.rgb, 0.35);      // creamy white so it shows on the pink
    return l;
}

float rectParam(vec2 p, vec4 R)       // distance along the border of a rectangle, clockwise from the top left
{
    vec2 q = clamp(p, R.xy, R.xy + R.zw);
    float l = q.x - R.x, rr = R.x + R.z - q.x, tp = q.y - R.y, b = R.y + R.w - q.y;
    float mn = min(min(l, rr), min(tp, b));
    return mn == tp ? l : (mn == rr ? R.z + tp : (mn == b ? R.z + R.w + rr : 2.0 * R.z + R.w + b));
}

vec4 sodaLace(vec4 dst, vec2 p, float w)
{
    // a lace ruffle all round the camera window, sewn under the chrome rim
    float L = 34.0;
    float sd = rectSD(p, CAMR, 18.0);
    if (sd > 4.0 && sd < 4.0 + L + 1.0) {
        vec4 l = laceAt(rectParam(p, vec4(CAMR.xy - 20.0, CAMR.zw + 40.0)) * 96.0 / L, (sd - 4.0) / L);
        dst.rgb = mix(dst.rgb, dst.rgb * (1.0 - l.a) + l.rgb, w);
    }
    // lace along the top of both side panels, the beaded curtain hangs from it
    if (p.y < 34.0 && (p.x < CAMR.x - 34.0 || p.x > CAMR.x + CAMR.z + 34.0)) {
        vec4 l = laceAt(p.x * 96.0 / 34.0, p.y / 34.0);
        dst.rgb = mix(dst.rgb, dst.rgb * (1.0 - l.a) + l.rgb, w);
    }
    return dst;
}

vec4 beads(vec4 dst, vec2 p, float t, float w)
{
    bool left = p.x < CAMR.x - 36.0, right = p.x > CAMR.x + CAMR.z + 36.0;
    if (!left && !right) return dst;
    float sp = 24.0;
    float x0 = left ? 12.0 : CAMR.x + CAMR.z + 46.0;
    float x1 = left ? CAMR.x - 46.0 : SCR.x - 12.0;
    float k = floor((p.x - x0) / sp + 0.5);
    vec4 c = dst;
    for (int j = -1; j <= 1; j++) {
        float kk = k + float(j);
        float sx = x0 + kk * sp;
        if (sx < x0 - 0.5 || sx > x1 + 0.5) continue;
        float id = kk + (left ? 0.0 : 40.0);
        float y0 = 30.0;
        float len = 240.0 + 420.0 * hash(vec2(id, 4.0));
        float yy = p.y - y0;
        if (yy < -8.0 || yy > len + 9.0) continue;
        float sw = sin(t * 1.1 + id * 0.9) * 6.0;
        float thread = (1.0 - smoothstep(0.2, 0.8, abs(p.x - (sx + sw * yy / 600.0)))) * step(0.0, yy) * step(yy, len);
        c = over(c, vec3(0.96, 0.82, 0.88), thread * 0.7);
        float bi = clamp(floor(yy / 15.0 + 0.5), 0.0, floor(len / 15.0));
        float by = y0 + bi * 15.0;
        float r = mod(bi + id, 6.0) < 0.5 ? 6.6 : 5.0;
        vec2 bc = vec2(sx + sw * (by - y0) / 600.0, by);
        float dd = length(p - bc);
        if (dd < r + 1.0) {
            float tone = hash(vec2(id, bi));
            vec3 bcol = tone < 0.45 ? vec3(0.97, 0.56, 0.72) : (tone < 0.8 ? vec3(1.0, 0.94, 0.96) : vec3(0.86, 0.28, 0.5));
            vec2 n = (p - bc) / r;
            float z = sqrt(max(0.0, 1.0 - dot(n, n)));
            vec3 bead = bcol * (0.55 + 0.45 * z);
            bead += vec3(1.0) * pow(max(0.0, dot(normalize(vec3(n, z)), normalize(vec3(-0.4, -0.6, 0.7)))), 16.0) * 0.85;
            c = over(c, bead, 1.0 - smoothstep(r - 0.8, r + 0.4, dd));
        }
    }
    return vec4(mix(dst.rgb, c.rgb, w), 1.0);
}

// ---------- big cut-outs framing the camera window ----------
vec4 frameSprite(vec2 p, vec2 c, float size, float fi, float rot, float flip)
{
    // the frame pictures are 240 px tiles below the lace strip, kept sharp (only a little mist)
    vec2 d = rot2(p - c, rot);
    d.x *= flip;
    vec2 uv = d / size + 0.5;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
    int i = int(fi + 0.5);
    vec2 px = vec2(float(i % 4) * 240.0, 672.0 + float(i / 4) * 240.0) + clamp(uv, vec2(0.006), vec2(0.994)) * 240.0;
    float lod = max(0.0, log2(240.0 / size));
    vec4 im = atlasAt(px, lod);
    vec4 b = atlasAt(px, lod + 2.0);
    vec3 c0 = im.rgb / max(im.a, 1e-3), b0 = b.rgb / max(b.a, 1e-3);
    c0 = mix(c0, mist(c0, b0), 0.4);
    return vec4(c0 * im.a, im.a);
}

float frameShadow(vec2 p, vec2 c, float size, float fi, float rot, float flip)
{
    // a soft shadow: the picture's outline, blurred
    vec2 d = rot2(p - c, rot);
    d.x *= flip;
    vec2 uv = d / size + 0.5;
    if (uv.x < -0.05 || uv.y < -0.05 || uv.x > 1.05 || uv.y > 1.05) return 0.0;
    int i = int(fi + 0.5);
    vec2 px = vec2(float(i % 4) * 240.0, 672.0 + float(i / 4) * 240.0) + clamp(uv, vec2(0.006), vec2(0.994)) * 240.0;
    vec2 e = min(uv, 1.0 - uv);                                        // fades out at the tile's edge: the blur would reach the tile next to it
    return atlasAt(px, max(0.0, log2(240.0 / size)) + 3.0).a * smoothstep(0.0, 0.07, min(e.x, e.y));
}

vec4 framePieces(vec4 dst, vec2 p, int count)
{
    for (int i = 0; i < 16; i++) {
        if (i >= count) break;
        vec4 a = D(i, 6), b = D(i, 7);
        float size = a.z * b.x;
        if (size < 2.0 || length(p - a.xy) > size * 0.75) continue;
        float sh = frameShadow(p - vec2(5.0, 9.0), a.xy, size, a.w, b.y, b.z);
        dst = over(dst, vec3(0.25, 0.1, 0.15), sh * 0.3);
        dst = overP(dst, frameSprite(p, a.xy, size, a.w, b.y, b.z));
    }
    return dst;
}

void main()
{
    vec2 p = vec2(vUV.x, 1.0 - vUV.y) * SCR;
    vec4 g0 = D(0, 3), g1 = D(1, 3), g2 = D(2, 3);
    float m = g0.x, flash = g0.y, jack = g0.z, spinning = g0.w;
    float face = g1.y, since = g1.z, t = g1.w;   // since = seconds since the reels stopped
    float ready = g2.w;
    vec3 acc = mix(SODA, ZEN, m);
    vec3 tint = acc;

    vec4 col = vec4(cabinet(p, m, t), 1.0);
    if (m < 0.99) {
        col = beads(col, p, t, 1.0 - m);
        col = sodaLace(col, p, 1.0 - m);
    }

    // camera window
    float sdc = rectSD(p, CAMR, 18.0);
    if (sdc < 1.0) {
        vec2 w = (p - CAMR.xy) / CAMR.zw;
        vec2 cu = (w - 0.5) * camScale() + 0.5;
        vec3 cam = texture(sTD2DInputs[0], vec2(cu.x, 1.0 - cu.y)).rgb;
        cam *= 1.0 - 0.35 * smoothstep(-22.0, 0.0, sdc);                       // inner shadow
        cam += vec3(1.0) * 0.06 * smoothstep(0.35, 0.0, abs(w.x - w.y * 0.6 - 0.15));   // glass streak
        col = over(col, cam, smoothstep(0.5, -0.5, sdc));
        for (int i = 0; i < 3; i++) if (float(i) < face) col = eyes(col, p, acc, i);
    }
    vec4 ch = chrome(p, CAMR, 18.0, 10.0, tint);
    col = over(col, ch.rgb, ch.a);
    col = bulbs(col, p, vec4(CAMR.xy - 22.0, CAMR.zw + 44.0), 34.0, acc, spinning, flash, t, 0.0);

    col = plate(col, p, m, jack, spinning, t);
    col = reels(col, p, m, t, flash, ready);
    ch = chrome(p, REELR, 12.0, 9.0, tint);
    col = over(col, ch.rgb, ch.a);
    col = bulbs(col, p, vec4(REELR.xy - 20.0, REELR.zw + 40.0), 32.0, acc, spinning, flash, t, 2.0);

    col = framePieces(col, p, int(D(3, 3).y + 0.5));
    col = stickers(col, p, t, int(D(3, 3).x + 0.5), m);
    fragColor = TDOutputSwizzle(vec4(clamp(col.rgb, 0.0, 1.0), 1.0));
}
`;

export const MIST = `// A light bloom over the whole machine: its own blur laid over it, softer on your camera so you stay clear.
uniform vec4 uGlow;   // x = bloom on the machine, y = bloom on the camera window

out vec4 fragColor;

const vec4 CAMR = vec4(248.0, 10.0, 784.0, 441.0);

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
