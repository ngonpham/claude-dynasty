// Overlay of src/post/post.js, forked: a clear natural picture instead of the engine's retro one.
//   scene  → sceneRT  full res, HDR, 4× MSAA (foliage: alpha to coverage), depth texture
//   ao     → aoRT     half res: ambient occlusion from the depth buffer (contact shade under feet, props, eaves, grass) in r,
//                     sunlight beyond the shadow box in g: the map's own far shadow map (world.js sets post.far), blurred
//                     along surfaces
//   atmos  → atmosRT  full res: both shades applied, then aerial perspective + backlit dust; alpha = view distance
//   last pass: edges smoothed on the graded picture (after FXAA 3.11, T. Lottes), what MSAA leaves at bright silhouettes
//   dof / bloom / rays / final as in the engine, minus palette quantisation, scan rows, colour fringe and square bokeh.
// Rendering at devicePixelRatio (up to 1.5) that steps down when frames run long. A map's own post keys
// (def.post) apply on top of NATURAL except the ones that carry the retro look (KEEP).
// Render-only: reads camera/focus, never touches sim state.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SUN_DIR } from '../../../src/world/sky.js';
import { DETAIL } from '../world/nature.js';

// Tunables. Every key k is uniform u<K> in all passes.
// Tuned on overview / crowd-fight / musou captures toward the concept stats (luma mean ≈ 0.36, p5 ≤ 0.08, p95 ≥ 0.78,
// saturation ≈ 0.33, bottom third darker): r2 medians mean 0.34-0.39, p5 0.05-0.06, p95 0.63-0.76, sat 0.32-0.33,
// hero armour never at white (it was 3-7 % of the hero box). The scene itself is low-contrast (scene-luminance p50 ≈ 0.11,
// p95 ≈ 0.22), hence the steep curve.
const P = {
  // tone curve (Lottes): scene luminance tmMidIn → display tmMidOut, tmContrast = mid slope, tmShoulder < 1 = roll-off
  // reaching 1.0 at tmMax; knee = start of the per-channel shoulder; hotDesat = how fast overflow bleaches to white
  exposure: 1.3, tmContrast: 3.3, tmShoulder: 0.97, tmMidIn: 0.11, tmMidOut: 0.1, tmMax: 5, knee: 0.75, hotDesat: 0.6,
  sat: 1.32, lift: 0.002,
  shadowTint: [0.72, 0.9, 1.3], highTint: [1.14, 1.0, 0.76], tintLo: 0.03, tintHi: 0.4,   // split tone: teal-blue shade, gold light (DW golden hour, not sepia)
  hazeCool: [0.09, 0.11, 0.19], hazeWarm: [0.36, 0.21, 0.12], sunGlow: [0.9, 0.6, 0.35], sunGlowGeo: 0.8, inscatter: [0.02, 0.011, 0.005], sunBurst: [0.1, 0.06, 0.025], inscatterDist: 60,
  hazeStart: 9, hazeDensity: 0.006, hazeMax: 0.06, skyHaze: 0.3, skyGain: 0.5, farGain: 0.45,   // light enough that the wall keeps its bricks
  nearBlur: 26, farBlur: 0.6, bandNear: 1.4, bandFar: 5,          // DoF: CoC in half-res px, bands in metres
  bloom: 0.75, bloomRadius: 0.1, bloomThreshold: 1.5, bloomKnee: 0.5, bloomCool: 1.5, hdrClamp: 2.5,
  rays: 0.9, rayTint: [1.0, 0.7, 0.4], rayDecay: 0.965, rayReach: 0.85,   // god rays: gain, colour, falloff per tap, reach (fraction of the way to the sun)
  local: 0.35, localMid: 0.11, sharpen: 0.35, streak: 0.05, rowNoise: 0.01, ca: 1.3, grain: 0.025, levels: 72, dither: 0.6, vignette: 0.3, bottom: 0.25,
};
const uName = (k) => 'u' + k[0].toUpperCase() + k.slice(1);
const pUniforms = () => Object.fromEntries(Object.entries(P).map(([k, v]) => [uName(k), { value: Array.isArray(v) ? new THREE.Vector3(...v) : v }]));

const quadVS = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// circle of confusion (half-res px) from view distance: sharp band around the focus plane (hero + the ring around him),
// strong near-field blur, soft far field
const COC = /* glsl */`
  uniform float uFocus, uNearBlur, uNearScale, uFarBlur, uFarScale, uBandN, uBandF;
  float coc(float d) {
    float fn = max(uFocus - uBandN, 0.4), ff = uFocus + uBandF;
    return max(clamp((fn / d - 1.0) * uNearBlur * uNearScale, 0.0, 12.0), clamp((1.0 - ff / d) * uFarBlur * uFarScale, 0.0, 12.0));
  }`;

const AtmosShader = /* glsl */`
  uniform sampler2D tColor, tDepth, tAo; uniform vec2 uAoTexel, uNF; uniform float uAoOn; uniform vec3 uShade; uniform mat4 uProj; uniform float uTime; uniform mat4 uProjInv, uCamWorld; uniform vec3 uSunDir, uCamPos;
  uniform vec3 uHazeCool, uHazeWarm, uSunGlow, uInscatter, uSunBurst; uniform float uSunGlowGeo, uSkyGain, uFarGain, uHazeStart, uHazeDensity, uHazeMax, uSkyHaze, uHdrClamp, uInscatterDist;
  varying vec2 vUv;
  float linZ(float z) { return uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }
  // screen-space mirror: standing water writes 1 - reflectance into the scene's alpha; walk the reflected ray through the
  // depth buffer. rgb = what it hits, a = how sure
  vec4 mirror(vec3 p, vec3 wp) {
    float s1 = wp.x * 2.1 + uTime * 0.9, s2 = wp.z * 2.7 - uTime * 1.1, dl = 1.0 / (1.0 + -p.z * 0.12);
    vec3 n = normalize(transpose(mat3(uCamWorld)) * normalize(vec3((sin(s1 + wp.z * 1.3) + 0.5 * sin(s1 * 2.3 + s2)) * 0.012 * dl, 1.0, (sin(s2 + wp.x * 0.9) + 0.5 * sin(s2 * 2.1 - s1)) * 0.012 * dl)));
    vec3 r = reflect(normalize(p), n); float st = 0.12 + -p.z * 0.012, t = st, t0 = 0.0;
    for (int i = 0; i < 40; i++) {
      vec3 q = p + r * t; if (q.z > -0.05) break;
      vec4 c = uProj * vec4(q, 1.0); vec2 uv = c.xy / c.w * 0.5 + 0.5; if (uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) break;
      float dz = -q.z - linZ(texture2D(tDepth, uv).x);
      if (dz > 0.0 && dz < st * 2.2 + 0.4) {
        float a = t0, b = t; for (int k = 0; k < 5; k++) { float m = (a + b) * 0.5; vec3 h = p + r * m; c = uProj * vec4(h, 1.0); uv = c.xy / c.w * 0.5 + 0.5; if (-h.z > linZ(texture2D(tDepth, uv).x)) b = m; else a = m; }
        float e = smoothstep(0.0, 0.08, uv.x) * smoothstep(1.0, 0.92, uv.x) * smoothstep(1.0, 0.86, uv.y);
        return vec4(min(texture2D(tColor, uv).rgb, vec3(2.0)), e);
      }
      t0 = t; st *= 1.14; t += st;
    }
    return vec4(0.0);
  }
  void main() {
    float z = texture2D(tDepth, vUv).x;
    vec4 v = uProjInv * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); v.xyz /= v.w;
    vec3 dir = normalize(mat3(uCamWorld) * v.xyz);
    bool sky = z >= 0.99999;
    float dist = sky ? 5000.0 : length(v.xyz);
    // graduated exposure: fully fogged distance and sky sit a stop lower, so close-ups against the horizon read as a
    // sunset gradient instead of a white-out
    vec4 c0 = texture2D(tColor, vUv); if (!sky && c0.a < 0.985) { vec4 m = mirror(v.xyz, (uCamWorld * vec4(v.xyz, 1.0)).xyz); c0.rgb = mix(c0.rgb, m.rgb, m.a * (1.0 - c0.a)); }
    vec3 c = c0.rgb * (sky ? uSkyGain : mix(1.0, uFarGain, smoothstep(60.0, 250.0, dist)));
    if (!sky && uAoOn > 0.5) {                                             // the four half-res shades round this pixel, by depth
      vec2 f = vUv / uAoTexel - 0.5, i0 = floor(f), g = f - i0, s = vec2(0.0); float tw = 1e-4, lz = -v.z;
      for (int k = 0; k < 4; k++) { vec2 o = vec2(k & 1, k >> 1), uv = (i0 + o + 0.5) * uAoTexel; float zk = texture2D(tDepth, uv).x; zk = uNF.x * uNF.y / (uNF.y - zk * (uNF.y - uNF.x));
        float w = (0.05 + mix(1.0 - g.x, g.x, o.x) * mix(1.0 - g.y, g.y, o.y)) * exp(-abs(zk - lz) / (0.02 * lz + 0.03)) + 1e-4; s += texture2D(tAo, uv).rg * w; tw += w; }
      s /= tw;
      float lum = dot(c, vec3(0.3, 0.55, 0.15)), hot = smoothstep(1.2, 2.5, max(c.r, max(c.g, c.b)));   // fires cast no shade on themselves
      vec3 ao = mix(vec3(s.r), vec3(1.0), 0.55 * smoothstep(0.1, 0.9, lum)); ao = mix(ao, sqrt(ao), vec3(0.35, 0.15, 0.0));      // warm bounce in the crevices
      c *= mix(ao * mix(uShade, vec3(1.0), s.g), vec3(1.0), hot);
    }
    float mu = dot(dir, uSunDir);
    vec3 hz = mix(uHazeCool, uHazeWarm, smoothstep(-0.4, 0.95, mu)) + uSunGlow * pow(max(mu, 0.0), 10.0) * (sky ? 1.0 : uSunGlowGeo);  // backlit walls stay silhouettes
    float wy = uCamPos.y + dir.y * min(dist, 400.0);                      // height of the hit point: dust hugs the ground
    float a = (1.0 - exp(-max(dist - uHazeStart, 0.0) * uHazeDensity)) * mix(0.6, 1.0, exp(-max(wy, 0.0) / 14.0));
    if (sky) a = uSkyHaze * (1.0 - smoothstep(0.0, 0.4, dir.y));
    c = mix(c, hz, a * uHazeMax * (1.0 - smoothstep(0.9, 2.0, max(c.r, max(c.g, c.b)))));   // fires stay fire through the haze
    // backlit dust: sunlight scattered forward by the air between the camera and the hit point (lifts the sun side
    // of the frame; additive and growing with distance, so near silhouettes stay readable)
    // (broad lift, plus a tight golden burst around the sun that only builds up over long distances: the concept's
    // glowing sky behind the castle, while the backlit wall itself stays a legible silhouette)
    float dd = min(dist, 400.0);
    c += uInscatter * pow(max(mu, 0.0), 4.0) * (1.0 - exp(-dd / uInscatterDist)) + uSunBurst * pow(max(mu, 0.0), 16.0) * (1.0 - exp(-dd / (3.0 * uInscatterDist)));
    // tame stacked additive fire before bloom; hue-preserving (scale, not per-channel clip) so flames stay orange
    float cm = max(c.r, max(c.g, c.b)); if (!(cm >= 0.0 && cm < 6e4)) { c = vec3(0.05); cm = 0.05; }   // one bad pixel must not spread through the blurs
    gl_FragColor = vec4(c * min(1.0, uHdrClamp / max(cm, 1e-4)), dist);
  }`;

// Ambient occlusion (after McGuire's scalable AO: 14 taps on a rotated spiral, falling off with the sample's distance)
// and the far sunlight test. Normals come from the depth buffer.
const AoShader = /* glsl */`
  precision highp sampler2DShadow;
  uniform sampler2D tDepth; uniform sampler2DShadow tFar; uniform mat4 uProjInv, uCamWorld, uFarM; uniform vec2 uTexel, uPx; uniform vec3 uLight, uBox; uniform float uFarOn, uAoR, uAoK;
  varying vec2 vUv;
  vec3 P(vec2 uv) { vec4 v = uProjInv * vec4(vec3(uv, texture2D(tDepth, uv).x) * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
  void main() {
    float z = texture2D(tDepth, vUv).x;
    if (z >= 0.99999) { gl_FragColor = vec4(1.0); return; }
    vec3 p = P(vUv), l = P(vUv - vec2(uTexel.x, 0.0)), r = P(vUv + vec2(uTexel.x, 0.0)), d = P(vUv - vec2(0.0, uTexel.y)), u = P(vUv + vec2(0.0, uTexel.y));
    vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p, dy = abs(d.z - p.z) < abs(u.z - p.z) ? p - d : u - p;
    vec3 n = normalize(cross(dx, dy));
    float R = uAoR * (1.0 + 0.05 * -p.z), pr = min(R / -p.z * uPx.y, 0.22), a0 = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), sum = 0.0;
    float bias = 0.012 + 0.0022 * -p.z;
    for (int i = 0; i < 14; i++) {
      float t = (float(i) + 0.5) / 14.0, a = a0 + float(i) * 2.39996;
      vec2 q = vUv + vec2(cos(a) * uPx.x / uPx.y, sin(a)) * pr * t * t; if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;   // nothing is known out there
      vec3 v = P(q) - p;
      float vv = dot(v, v), f = max(1.0 - vv / (R * R), 0.0);
      sum += f * f * max(dot(v, n) - bias, 0.0) / (sqrt(vv) + 0.04);
    }
    float ao = max(0.0, 1.0 - sum * uAoK / 14.0), sun = 1.0;
    if (uFarOn > 0.5) {
      vec3 w = (uCamWorld * vec4(p, 1.0)).xyz, wn = mat3(uCamWorld) * n; float nl = dot(wn, uLight);
      float inBox = 1.0 - smoothstep(uBox.z * 0.8, uBox.z * 0.98, distance(w, vec3(uBox.x, w.y, uBox.y)));
      vec3 q = (uFarM * vec4(w + wn * 0.35, 1.0)).xyz; q.z -= 0.0012;
      if (inBox < 1.0 && q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && q.z < 1.0) {
        float s = 0.0; for (int i = 0; i < 6; i++) { float a = a0 + float(i) * 2.39996; s += texture(tFar, vec3(q.xy + vec2(cos(a), sin(a)) * sqrt(float(i) + 0.5) * 0.00032, q.z)); }
        sun = mix(1.0, mix(s / 6.0, 1.0, inBox), smoothstep(0.02, 0.3, nl));
      }
    }
    gl_FragColor = vec4(ao, sun, 0.0, 1.0);
  }`;
const AoBlur = /* glsl */`
  uniform sampler2D tAo, tDepth; uniform vec2 uDir, uNF; varying vec2 vUv;
  float lin(vec2 uv) { float z = texture2D(tDepth, uv).x; return uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }
  void main() {
    float z0 = lin(vUv), w = 1.0; vec2 c = texture2D(tAo, vUv).rg;
    for (int i = -3; i <= 3; i++) { if (i == 0) continue; vec2 uv = vUv + uDir * float(i); float k = exp(-abs(lin(uv) - z0) / (0.02 * z0 + 0.03)) * (1.0 - 0.18 * abs(float(i))); c += texture2D(tAo, uv).rg * k; w += k; }
    gl_FragColor = vec4(c / w, 0.0, 1.0);
  }`;

// Gather DoF (after Gustafsson's single-pass bokeh): golden-angle spiral stretched to a square, so blurred voxels read
// as soft blocks as in the concept. Every tap spreads by its own CoC; taps behind the centre are clamped to the centre's
// CoC so a sharp hero never smears onto the blurred background.
const DofShader = /* glsl */`
  uniform sampler2D tAtmos; uniform vec2 uTexel;
  varying vec2 vUv;
  ${COC}
  #define RAD_SCALE 0.85
  void main() {
    vec4 c0 = texture2D(tAtmos, vUv);
    float cSize = coc(c0.a);
    vec3 col = c0.rgb; float tot = 1.0, fg = 0.0, radius = RAD_SCALE;
    for (float ang = 0.0; radius < 12.0; ang += 2.39996323) {
      vec2 dv = vec2(cos(ang), sin(ang));
      vec4 s = texture2D(tAtmos, vUv + dv * uTexel * radius);
      float sSize = coc(s.a);
      if (s.a > c0.a) sSize = clamp(sSize, 0.0, cSize * 2.0);
      float m = smoothstep(radius - 0.5, radius + 0.5, sSize);
      col += mix(col / tot, s.rgb, m); tot += 1.0;
      fg += s.a < c0.a - 0.5 ? m : 0.0;                                    // blurred foreground spilling over us
      radius += RAD_SCALE / radius;
    }
    gl_FragColor = vec4(col / tot, clamp(fg / tot * 4.0, 0.0, 1.0));
  }`;

// God rays (half res): radial blur of the sunlit sky toward the sun's screen position. Only sky pixels near the sun
// feed it, so every silhouette in front of the low sun (towers, walls, ridges, soldiers) cuts a dark shaft into the
// light. Skipped entirely while the sun is off screen.
const RaysShader = /* glsl */`
  uniform sampler2D tAtmos; uniform vec2 uSunUv, uAspect; uniform float uRayDecay, uRayReach, uTime;
  varying vec2 vUv;
  float src(vec2 uv) {
    vec4 s = texture2D(tAtmos, uv);
    if (s.a < 4000.0 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
    float r = length((uv - uSunUv) * uAspect);
    return (0.35 + dot(s.rgb, vec3(0.3, 0.5, 0.2))) * exp(-r * 4.0);
  }
  void main() {
    vec2 d = (uSunUv - vUv) * (uRayReach / 36.0);
    float j = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
    vec2 uv = vUv + d * j;
    float acc = 0.0, w = 1.0;
    for (int i = 0; i < 36; i++) { acc += src(uv) * w; w *= uRayDecay; uv += d; }
    gl_FragColor = vec4(vec3(acc / 36.0), 1.0);
  }`;

const FinalShader = /* glsl */`
  uniform sampler2D tSharp, tDof, tBloom, tRays, tLum; uniform float uLocal, uLocalMid; uniform vec2 uRes; uniform float uTime, uFlash, uRayGain;
  uniform vec3 uRayTint;
  uniform float uExposure, uTmContrast, uTmShoulder, uTmB, uTmC, uKnee, uHotDesat, uSat, uLift, uTintLo, uTintHi, uSharpen, uStreak, uRowNoise, uCa, uGrain, uLevels, uDither, uVignette, uBottom;
  uniform vec3 uShadowTint, uHighTint;
  varying vec2 vUv;
  ${COC}
  float bayer4(vec2 p) {
    int i = int(mod(p.x, 4.0)) + int(mod(p.y, 4.0)) * 4;
    int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
    return (float(m[i]) + 0.5) / 16.0 - 0.5;
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  // scene colour at uv: full-res sharp where in focus (lightly unsharp-masked: crisp voxel edges), half-res bokeh where
  // the pixel's own depth is out of focus or a blurred foreground covers it; + bloom
  vec3 scene(vec2 uv) {
    vec2 t = 1.0 / uRes;
    vec4 s = texture2D(tSharp, uv);
    vec3 nb = texture2D(tSharp, uv + vec2(t.x, 0.0)).rgb + texture2D(tSharp, uv - vec2(t.x, 0.0)).rgb
            + texture2D(tSharp, uv + vec2(0.0, t.y)).rgb + texture2D(tSharp, uv - vec2(0.0, t.y)).rgb;
    vec3 sharp = max(s.rgb + (s.rgb - nb * 0.25) * uSharpen, 0.0);
    vec4 b = texture2D(tDof, uv);
    float k = max(smoothstep(0.3, 1.3, coc(s.a)), b.a);
    return mix(sharp, b.rgb, k) + texture2D(tBloom, uv).rgb;
  }
  void main() {
    vec2 d = vUv - 0.5;
    // light lateral chromatic fringe toward the edges: the composite once, R/B shifted by the sharp buffer's difference
    // (3 taps, not three full scene() composites)
    vec2 ca = vec2(uCa * dot(d, d) * 4.0 / uRes.x, 0.0);
    vec3 c = scene(vUv), s0 = texture2D(tSharp, vUv).rgb;
    c.r += texture2D(tSharp, vUv + ca).r - s0.r; c.b += texture2D(tSharp, vUv - ca).b - s0.b;
    c = max(c, 0.0);
    // faint horizontal streaks: highlights smear sideways (tape / anamorphic feel), plus low row-to-row jitter
    vec3 st = vec3(0.0);
    for (int i = 1; i <= 6; i++) {
      float o = (float(i * i) + 1.0) * 2.0 / uRes.x, w = 1.0 / float(i);
      st += (max(texture2D(tDof, vUv + vec2(o, 0.0)).rgb - 1.0, 0.0) + max(texture2D(tDof, vUv - vec2(o, 0.0)).rgb - 1.0, 0.0)) * w;
    }
    c += st * uStreak * vec3(1.0, 0.86, 0.7);
    c += texture2D(tRays, vUv).rgb * uRayTint * uRayGain;
    c *= 1.0 + (hash(vec2(floor(gl_FragCoord.y * 0.5), floor(uTime * 12.0))) - 0.5) * uRowNoise;
    // golden-hour grade in scene-linear (before the curve, so its shoulder also rolls off the tinted highlights):
    // split tone — cool mauve-blue shade, peach-gold light; blue-dominant pixels (spear arc, tassel, teal trim) keep
    // their cool, the arc is the one cool light in the frame — then saturation
    float lb = texture2D(tLum, vUv).r - log(uLocalMid); c *= uExposure * clamp(exp(-lb * uLocal * (lb > 0.0 ? 0.7 : 1.0)), 0.6, 2.2);
    float L = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-6);
    float cool = smoothstep(0.0, 0.25, (c.b - c.r) / max(c.b, 1e-4));
    // (emissive-hot light — musou burst, flashes — fades back to neutral so it still burns to white, not cream)
    c *= mix(mix(uShadowTint, mix(uHighTint, vec3(0.97, 1.0, 1.06), cool), smoothstep(uTintLo, uTintHi, L)), vec3(1.0), smoothstep(1.2, 3.0, L));
    L = max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-6);
    c = max(mix(vec3(L), c, uSat), 0.0);
    // film response: a Lottes S-curve on luminance (steep mids = the concept's contrast, long shoulder) scales the
    // colour, so hue survives the top end; then a per-channel soft shoulder takes the overflow, so saturated light walks
    // orange → yellow → white like real fire (not peach-white) and white armour rolls off with its shading
    c *= pow(L, uTmContrast) / (pow(L, uTmContrast * uTmShoulder) * uTmB + uTmC) / L;
    float Lh = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = min(c, uKnee) + (1.0 - uKnee) * (1.0 - exp(-max(c - uKnee, 0.0) / (1.0 - uKnee)));
    float pk2 = max(c.r, max(c.g, c.b));
    // only light that is bright as a whole bleaches (by luminance, not by one channel's overflow): a saturated orange
    // flame keeps its orange → yellow body instead of washing out to peach, the white-hot core still burns to white
    c = mix(c, vec3(pk2), 1.0 - 1.0 / (uHotDesat * max(Lh - 0.8, 0.0) + 1.0));
    c = uLift * vec3(1.0, 0.8, 0.75) + min(c, 1.0) * (1.0 - uLift);
    c = sRGBTransferOETF(vec4(max(c, 0.0), 1.0)).rgb;
    // lens: soft vignette + darker foreground band (concept: bottom third darker than the top)
    c *= (1.0 - uVignette * smoothstep(0.35, 0.95, length(d * vec2(1.6, 1.0)))) * (1.0 - uBottom * (1.0 - smoothstep(0.0, 0.42, vUv.y)));
    c = mix(c, vec3(1.0, 0.97, 0.9), uFlash);
    // grain on the screen grid (fine); dither + quantise on a 2 px grid (retro)
    c += (hash(gl_FragCoord.xy + fract(uTime * 7.31) * 97.0) - 0.5) * uGrain;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  }`;

const EdgeShader = /* glsl */`
  uniform sampler2D tPic; uniform vec2 uTexel; varying vec2 vUv;
  float lu(vec2 uv) { return dot(texture2D(tPic, uv).rgb, vec3(0.299, 0.587, 0.114)); }
  void main() {
    vec2 t = uTexel, p = vUv; vec4 c = texture2D(tPic, p); float m = dot(c.rgb, vec3(0.299, 0.587, 0.114)), n = lu(p + vec2(0.0, t.y)), s = lu(p - vec2(0.0, t.y)), e = lu(p + vec2(t.x, 0.0)), w = lu(p - vec2(t.x, 0.0));
    float hi = max(m, max(max(n, s), max(e, w))), lo = min(m, min(min(n, s), min(e, w))), rg = hi - lo; gl_FragColor = c; if (rg < max(0.045, hi * 0.14)) return;
    float ne = lu(p + t), sw = lu(p - t), nw = lu(p + vec2(-t.x, t.y)), se = lu(p + vec2(t.x, -t.y));
    float eH = abs(nw + sw - 2.0 * w) + 2.0 * abs(n + s - 2.0 * m) + abs(ne + se - 2.0 * e), eV = abs(nw + ne - 2.0 * n) + 2.0 * abs(w + e - 2.0 * m) + abs(sw + se - 2.0 * s); bool hz = eH >= eV;
    float a = hz ? s : w, b = hz ? n : e, ga = abs(a - m), gb = abs(b - m), st = hz ? t.y : t.x; bool neg = ga >= gb; if (neg) st = -st;
    float g = max(ga, gb) * 0.25, la = 0.5 * (m + (neg ? a : b)); vec2 q = p + (hz ? vec2(0.0, st * 0.5) : vec2(st * 0.5, 0.0)), o = hz ? vec2(t.x, 0.0) : vec2(0.0, t.y), q1 = q - o, q2 = q + o;
    float l1 = lu(q1) - la, l2 = lu(q2) - la; bool d1 = abs(l1) >= g, d2 = abs(l2) >= g; float k = 1.0;
    for (int i = 0; i < 9 && !(d1 && d2); i++) { k = i < 3 ? 1.0 : i < 6 ? 2.0 : 4.0; if (!d1) { q1 -= o * k; l1 = lu(q1) - la; d1 = abs(l1) >= g; } if (!d2) { q2 += o * k; l2 = lu(q2) - la; d2 = abs(l2) >= g; } }
    float r1 = hz ? p.x - q1.x : p.y - q1.y, r2 = hz ? q2.x - p.x : q2.y - p.y, off = 0.5 - min(r1, r2) / (r1 + r2); if (((r1 < r2 ? l1 : l2) < 0.0) == (m - la < 0.0)) off = 0.0;
    float av = (2.0 * (n + s + e + w) + ne + nw + se + sw) / 12.0, sb = smoothstep(0.0, 1.0, clamp(abs(av - m) / rg, 0.0, 1.0)); off = max(off, sb * sb * 0.55);
    gl_FragColor = vec4(texture2D(tPic, p + (hz ? vec2(0.0, off * st) : vec2(off * st, 0.0))).rgb, 1.0);
  }`;

// What the eye adapts to: log luminance of the surroundings (1/16 res, blurred wide). The final pass opens the shade and
// holds the sky by it, as a photographer's dodge and burn would, before the one curve for everything.
const LumShader = /* glsl */`
  uniform sampler2D tDof; uniform vec2 uPix; varying vec2 vUv;
  void main() { float s = 0.0; for (int i = 0; i < 16; i++) { vec3 c = texture2D(tDof, vUv + (vec2(i & 3, i >> 2) - 1.5) * 0.25 * uPix).rgb; s += log(clamp(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0.004, 1.5)); } gl_FragColor = vec4(s / 16.0, 0.0, 0.0, 1.0); }`;
const LumBlur = /* glsl */`
  uniform sampler2D tLum; uniform vec2 uDir; varying vec2 vUv;
  void main() { float s = 0.0, w = 0.0; for (int i = -8; i <= 8; i++) { float k = exp(-float(i * i) / 26.0); s += texture2D(tLum, vUv + uDir * float(i)).r * k; w += k; } gl_FragColor = vec4(s / w, 0.0, 0.0, 1.0); }`;

const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: quadVS, fragmentShader, uniforms: { ...pUniforms(), ...uniforms }, depthTest: false, depthWrite: false, toneMapped: false });
const v3 = (a) => new THREE.Vector3(...a);

const NATURAL = { levels: 255, dither: 1, ca: 0, rowNoise: 0, streak: 0, grain: 0.008, vignette: 0.16, bottom: 0.06, sharpen: 0.22,
  tmContrast: 1.72, tmMidOut: 0.15, sat: 1.03, lift: 0.003, shadowTint: [0.94, 0.99, 1.08], highTint: [1.03, 1.0, 0.94],
  nearBlur: 5, farBlur: 0.25, bloom: 0.45, rays: 0.55, skyGain: 1 };
const KEEP = ['skyGain', 'levels', 'dither', 'ca', 'rowNoise', 'streak', 'grain', 'tmContrast', 'tmMidOut', 'sat', 'nearBlur', 'farBlur', 'bottom', 'vignette', 'shadowTint', 'highTint'];
const natural = (def = {}) => { const m = { ...NATURAL, ...def }; for (const k of KEEP) m[k] = NATURAL[k]; return { ...m, ...def.natural }; };   // def.post.natural: a map's own say after all

export function createPost({ canvas, width, height }) {
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const sceneRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) });
  // nearest: the half-res DoF must not average a hero-plane distance with the background behind it
  const aoRT = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }));
  const atmosRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const dofRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  const raysRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  const lumRT = [0, 1].map(() => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
  const bloom = new UnrealBloomPass(new THREE.Vector2(320, 180), P.bloom, P.bloomRadius, P.bloomThreshold);
  bloom.blendMaterial.visible = false;          // don't add onto dofRT: the final pass adds the bloom to both branches
  // prefilter: soft knee instead of a hard cut (no popping), and blue-dominant light (the spear arc, the one cool
  // light in a warm frame) passes at a lower threshold so the arc glows like the concept's without blooming the sand
  const hp = bloom.materialHighPassFilter;
  hp.uniforms.smoothWidth.value = P.bloomKnee;
  hp.uniforms.uCool = { value: P.bloomCool };
  hp.fragmentShader = /* glsl */`
    uniform sampler2D tDiffuse; uniform float luminosityThreshold, smoothWidth, uCool;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float cool = clamp((c.b - c.r) / max(c.b, 1e-3), 0.0, 1.0);
      float v = luminance(c) * (1.0 + uCool * cool);
      gl_FragColor = vec4(min(c, vec3(1.6)) * smoothstep(luminosityThreshold, luminosityThreshold + smoothWidth, v), 1.0);   // capped: stacked trails glow, never flare over the hero
    }`;
  // bloom keeps its source's hue (orange fire → orange halo, blue arc → blue halo); the wide mips lean only a little
  // warm, the grade already carries the golden hour. The two widest mips are faint: at full weight a large bright mass
  // (the Musou payoff's dragon + light shards) spread into a screen-wide pale-blue veil; light stays a local glow.
  bloom.bloomTintColors = [v3([0.95, 1, 1.08]), v3([1, 0.97, 0.93]), v3([0.45, 0.42, 0.39]), v3([0.12, 0.11, 0.1]), v3([0.03, 0.026, 0.023])];
  const dofU = { uFocus: { value: 7 }, uNearScale: { value: 1 }, uFarScale: { value: 1 }, uBandN: { value: 3 }, uBandF: { value: 5 } };   // shared by dof + final
  const noFar = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType); noFar.compareFunction = THREE.LessEqualCompare; noFar.minFilter = noFar.magFilter = THREE.LinearFilter; noFar.needsUpdate = true;
  const cam = { uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uNF: { value: new THREE.Vector2(0.1, 1000) } };
  const ao = new FullScreenQuad(mat(AoShader, { tDepth: { value: sceneRT.depthTexture }, tFar: { value: noFar }, ...cam, uFarM: { value: new THREE.Matrix4() }, uTexel: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() },
    uLight: { value: new THREE.Vector3(0, 1, 0) }, uBox: { value: new THREE.Vector3(0, 0, 34) }, uFarOn: { value: 0 }, uAoR: { value: 0.9 }, uAoK: { value: 2.6 } }));
  const aoBlur = new FullScreenQuad(mat(AoBlur, { tAo: { value: null }, tDepth: { value: sceneRT.depthTexture }, uDir: { value: new THREE.Vector2() }, uNF: cam.uNF }));
  const atmos = new FullScreenQuad(mat(AtmosShader, {
    uProj: { value: new THREE.Matrix4() }, uTime: { value: 0 }, tAo: { value: aoRT[0].texture }, uAoTexel: { value: new THREE.Vector2() }, uAoOn: { value: 1 }, uShade: { value: new THREE.Vector3(0.42, 0.45, 0.52) }, uNF: cam.uNF,
    tColor: { value: sceneRT.texture }, tDepth: { value: sceneRT.depthTexture },
    uProjInv: cam.uProjInv, uCamWorld: cam.uCamWorld,
    uSunDir: { value: SUN_DIR }, uCamPos: { value: new THREE.Vector3() },
  }));
  const dof = new FullScreenQuad(mat(DofShader, { tAtmos: { value: atmosRT.texture }, uTexel: { value: new THREE.Vector2() }, ...dofU }));
  const rays = new FullScreenQuad(mat(RaysShader, { tAtmos: { value: atmosRT.texture }, uSunUv: { value: new THREE.Vector2() }, uAspect: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 } }));
  const picRT = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }), edge = new FullScreenQuad(mat(EdgeShader, { tPic: { value: picRT.texture }, uTexel: { value: new THREE.Vector2() } }));
  const lum = new FullScreenQuad(mat(LumShader, { tDof: { value: dofRT.texture }, uPix: { value: new THREE.Vector2() } })), lumBlur = new FullScreenQuad(mat(LumBlur, { tLum: { value: null }, uDir: { value: new THREE.Vector2() } }));
  const sunNdc = new THREE.Vector3(), camFwd = new THREE.Vector3();
  const fin = new FullScreenQuad(mat(FinalShader, {
    tSharp: { value: atmosRT.texture }, tDof: { value: dofRT.texture }, tBloom: { value: bloom.renderTargetsHorizontal[0].texture }, tRays: { value: raysRT.texture }, tLum: { value: lumRT[0].texture }, uRayGain: { value: 0 },
    uRes: { value: new THREE.Vector2(1280, 720) }, uTime: { value: 0 }, uFlash: { value: 0 }, uTmB: { value: 0 }, uTmC: { value: 0 }, ...dofU,
  }));
  // the current look: P with the map's overrides (setLook); every key is uniform u<K> in each pass
  let L = P;
  function setLook(o = {}) {
    L = { ...P, ...natural(o) };
    for (const k in L) for (const q of [atmos, dof, rays, fin]) { const u = q.material.uniforms[uName(k)]; if (u) Array.isArray(L[k]) ? u.value.set(...L[k]) : (u.value = L[k]); }
    bloom.strength = L.bloom; bloom.radius = L.bloomRadius; bloom.threshold = L.bloomThreshold;
    hp.uniforms.smoothWidth.value = L.bloomKnee; hp.uniforms.uCool.value = L.bloomCool;
    // Lottes curve constants: tmMidIn → tmMidOut and tmMax → 1
    const ta = L.tmContrast, ad = ta * L.tmShoulder, mi = L.tmMidIn, mo = L.tmMidOut, hm = L.tmMax, den = (hm ** ad - mi ** ad) * mo, g = fin.material.uniforms;
    g.uTmB.value = (hm ** ta * mo - mi ** ta) / den; g.uTmC.value = (hm ** ad * mi ** ta - hm ** ta * mi ** ad * mo) / den;
  }
  setLook();

  const q = new URLSearchParams(location.search); let pinned = q.has('hq') || q.has('dpr'), MIN = 0.75;
  let vw = width, vh = height, scale = +q.get('dpr') || Math.min(1.5, globalThis.devicePixelRatio || 1);
  function setSize(W, H) {
    vw = W; vh = H; const w = Math.round(W * scale), h = Math.round(H * scale);
    renderer.setSize(w, h, false);
    const hw = Math.round(w / 2), hh = Math.round(h / 2);
    for (const r of aoRT) r.setSize(hw, hh);
    const lw = Math.max(8, Math.round(hw / 8)), lh = Math.max(8, Math.round(hh / 8)); for (const r of lumRT) r.setSize(lw, lh); lum.material.uniforms.uPix.value.set(1 / lw, 1 / lh);
    ao.material.uniforms.uTexel.value.set(1 / w, 1 / h); atmos.material.uniforms.uAoTexel.value.set(1 / hw, 1 / hh);
    picRT.setSize(w, h); edge.material.uniforms.uTexel.value.set(1 / w, 1 / h); sceneRT.setSize(w, h); atmosRT.setSize(w, h); dofRT.setSize(hw, hh); raysRT.setSize(hw, hh);
    rays.material.uniforms.uAspect.value.set(w / h, 1);
    bloom.setSize(hw, hh);
    fin.material.uniforms.uRes.value.set(w, h);
    dof.material.uniforms.uTexel.value.set(1 / hw, 1 / hh);
  }
  setSize(width, height);

  // sustained frames over budget (mean > 21 ms for ≈ 1.2 s) step the picture down: render scale ×0.85 to MIN, then MSAA
  // 4× → 2× → off, then flat ground, half shadows, no AO. Never back up (no pumping). ?hq / ?dpr pin full quality.
  let lastT = 0, ema = 16.7, slow = 0;
  function tier(now) {
    const dt = lastT ? now - lastT : 16.7; lastT = now;
    if (pinned || dt > 250) return;                                       // a long stall (tab hidden, compile) isn't load
    ema += (dt - ema) * 0.06; slow = ema > 21 ? slow + 1 : 0;
    if (slow < 70) return;
    slow = 0; ema = 16.7;
    if (scale > 1 || (scale > MIN && sceneRT.samples <= 2)) { scale = Math.max(scale > 1 ? 1 : MIN, scale * 0.85); setSize(vw, vh); }
    else if (sceneRT.samples > 0) { sceneRT.samples = sceneRT.samples > 2 ? 2 : 0; sceneRT.dispose(); }
    else if (DETAIL.value) DETAIL.value = 0;
    else if (!far.low) far.low = true;                                     // (world.js halves the shadow map)
    else atmos.material.uniforms.uAoOn.value = 0;
  }
  const far = { shadow: null, light: new THREE.Vector3(0, 1, 0), x: 0, z: 0, r: 34, shade: atmos.material.uniforms.uShade.value };

  return {
    /** Warm-up (main.js, behind the loading card / ink wipe): compile the scene's programs for the pass that draws them,
     *  into sceneRT (linear working space). Compiled with the canvas bound they came out as the sRGB-output variant, which
     *  the scene never uses: every real program then compiled on its first drawn frame (a crowd pool first shown a
     *  second into the battle stalled it there). */
    compile(scene, camera) {
      renderer.setRenderTarget(sceneRT);
      const p = renderer.compileAsync(scene, camera);             // programs are chosen synchronously, in this call
      renderer.setRenderTarget(null);
      return p;
    },
    setSize, setLook, renderer,
    /** The player's choice (pause menu): 'auto' steps down by itself; 'high' | 'mid' | 'low' stay as they are. */
    quality(id) {
      if (q.has('hq') || q.has('dpr')) return;
      const d = globalThis.devicePixelRatio || 1; pinned = id !== 'auto'; slow = 0; ema = 16.7;
      scale = id === 'high' ? Math.min(2, d) : id === 'mid' ? 1 : id === 'low' ? 0.75 : Math.min(1.5, d);
      sceneRT.samples = id === 'low' ? 2 : 4; sceneRT.dispose(); DETAIL.value = id === 'low' ? 0 : 1; far.low = id === 'low' || id === 'mid'; atmos.material.uniforms.uAoOn.value = id === 'low' ? 0 : 1;
      setSize(vw, vh);
    },
    /** The far sunlight (world.js): a DirectionalLightShadow over the whole map, the light's direction, the near shadow box
     *  (centre x, z, half size r) and how dark shade is against full sun (colour). */
    far,
    /** focus: world point the camera frames (hero) → DoF focus plane; flash: white screen flash (0..1). */
    render(scene, camera, time, focus, flash) {
      tier(performance.now());
      renderer.setRenderTarget(sceneRT);
      renderer.render(scene, camera);

      cam.uProjInv.value.copy(camera.projectionMatrixInverse); cam.uCamWorld.value.copy(camera.matrixWorld); cam.uNF.value.set(camera.near, camera.far);
      atmos.material.uniforms.uProj.value.copy(camera.projectionMatrix); atmos.material.uniforms.uTime.value = time;
      const a = atmos.material.uniforms, au = ao.material.uniforms, dt = far.shadow?.map?.depthTexture;
      if (a.uAoOn.value) {
        au.uFarOn.value = dt ? 1 : 0; au.tFar.value = dt || noFar;
        if (dt) { au.uFarM.value.copy(far.shadow.matrix); au.uLight.value.copy(far.light); au.uBox.value.set(far.x, far.z, far.r); }
        const k = 1 / (2 * Math.tan(camera.fov * Math.PI / 360)); au.uPx.value.set(k / camera.aspect, k);
        renderer.setRenderTarget(aoRT[0]); ao.render(renderer);
        const bu = aoBlur.material.uniforms;
        bu.tAo.value = aoRT[0].texture; bu.uDir.value.set(1 / aoRT[0].width, 0); renderer.setRenderTarget(aoRT[1]); aoBlur.render(renderer);
        bu.tAo.value = aoRT[1].texture; bu.uDir.value.set(0, 1 / aoRT[0].height); renderer.setRenderTarget(aoRT[0]); aoBlur.render(renderer);
      }
      a.uCamPos.value.copy(camera.position);
      renderer.setRenderTarget(atmosRT); atmos.render(renderer);

      const f = camera.position.distanceTo(focus);
      const u = dof.material.uniforms;
      u.uFarScale.value = THREE.MathUtils.clamp(7 / f, 1, 3);   // close-ups: stronger background bokeh
      u.uNearScale.value = THREE.MathUtils.clamp(8 / f, 0.25, 1);   // wide/high shots: no tilt-shift miniature at the bottom
      u.uFocus.value = f; u.uBandN.value = Math.max(L.bandNear, f * 0.22); u.uBandF.value = Math.max(L.bandFar, f * 0.6);
      renderer.setRenderTarget(dofRT); dof.render(renderer);
      renderer.setRenderTarget(lumRT[0]); lum.render(renderer); const lb = lumBlur.material.uniforms;
      lb.tLum.value = lumRT[0].texture; lb.uDir.value.set(1 / lumRT[0].width, 0); renderer.setRenderTarget(lumRT[1]); lumBlur.render(renderer);
      lb.tLum.value = lumRT[1].texture; lb.uDir.value.set(0, 1 / lumRT[0].height); renderer.setRenderTarget(lumRT[0]); lumBlur.render(renderer);

      bloom.render(renderer, null, dofRT, 1 / 60, false);

      // god rays: sun's screen position; fade out as it leaves the frame or goes behind the camera
      const g = fin.material.uniforms;
      sunNdc.copy(SUN_DIR).multiplyScalar(800).add(camera.position).project(camera);
      const facing = camera.getWorldDirection(camFwd).dot(SUN_DIR);
      const off = Math.max(Math.abs(sunNdc.x), Math.abs(sunNdc.y));
      const rg = facing > 0 ? L.rays * THREE.MathUtils.smoothstep(facing, 0.2, 0.6) * (1 - THREE.MathUtils.smoothstep(off, 1.0, 1.8)) : 0;
      g.uRayGain.value = rg;
      if (rg > 0) {
        const ru = rays.material.uniforms;
        ru.uSunUv.value.set(sunNdc.x * 0.5 + 0.5, sunNdc.y * 0.5 + 0.5); ru.uTime.value = time;
        renderer.setRenderTarget(raysRT); rays.render(renderer);
      }

      g.uTime.value = time; g.uFlash.value = flash;
      renderer.setRenderTarget(picRT); fin.render(renderer);
      renderer.setRenderTarget(null); edge.render(renderer);
    },
  };
}
