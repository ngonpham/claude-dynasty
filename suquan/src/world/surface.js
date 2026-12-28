// Scanned surfaces (Poly Haven, CC0; packed by tools/pbr_tex.py): twenty materials in two texture arrays, so a shader
// reaches all of them through two samplers. tA = albedo (sRGB), tN = normal x, y (GL) + height. SURF_GLSL samples them with
// analytic gradients; every sampler returns albedo divided by the layer's own mean, so callers tint it with their palette.
import * as THREE from 'three';

// layer: [tile size (m), mean linear albedo, mean roughness] — printed by tools/pbr_tex.py; the order is the layer index
export const LAYERS = {
  packed: [2.07, [0.4248, 0.2369, 0.1165], 0.92], stony: [2.0, [0.1653, 0.1015, 0.0587], 0.86], turf: [2.0, [0.2393, 0.1772, 0.0806], 0.88], mud: [1.3, [0.0759, 0.0597, 0.0395], 0.62],
  pave: [1.8, [0.1063, 0.0896, 0.0704], 0.78], burnt: [1.0, [0.1024, 0.077, 0.0557], 0.85], plank: [1.8, [0.1157, 0.0715, 0.043], 0.72], grain: [0.6, [0.0457, 0.0254, 0.0131], 0.8],
  thatch: [0.9, [0.0725, 0.0657, 0.0563], 0.92], tile: [3.4, [0.085, 0.0281, 0.0103], 0.8], clay: [2.0, [0.1256, 0.0632, 0.0205], 0.96], cliff: [4.3, [0.3796, 0.2595, 0.1784], 0.84],
  rock: [1.8, [0.3701, 0.3138, 0.2523], 0.82], weave: [1.7, [0.2803, 0.1702, 0.0893], 0.7], poles: [2.0, [0.2148, 0.1366, 0.0815], 0.72], bark: [1.0, [0.0865, 0.0714, 0.0441], 0.92],
  brick: [2.0, [0.2328, 0.1962, 0.1594], 0.92], block: [1.9, [0.1841, 0.1716, 0.1482], 0.85],
  karst: [8.1, [0.2675, 0.1851, 0.1157], 0.87], litter: [2.3, [0.0568, 0.0378, 0.0157], 0.79],
};
const NAMES = Object.keys(LAYERS), N = NAMES.length;
/** Layer index by name. */
export const LAYER = Object.fromEntries(NAMES.map((k, i) => [k, i]));

// phones and small GPUs take the arrays at half size
const DOM = typeof document !== 'undefined', SMALL = DOM && (matchMedia('(pointer: coarse)').matches || (navigator.deviceMemory || 8) <= 4);
export const SIZE = SMALL ? 512 : 1024;
const arr = (srgb, px) => {
  const d = new Uint8Array(4 * 4 * 4 * N); for (let i = 0; i < d.length; i++) d[i] = i % 4 === 3 ? 255 : px[Math.floor(i / 64) * 3 + (i % 4)];
  const t = new THREE.DataArrayTexture(d, 4, 4, N);                              // flat stand-in until the scans are up
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
};
const toS = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
/** 256² lattice of random values: smooth value noise in one tap (nzNoise) instead of four hashes. */
const lattice = () => { const d = new Uint8Array(65536); let s = 1234567; for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = s >> 16; } const t = new THREE.DataTexture(d, 256, 256, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
/** Shared uniforms: materials take these objects by reference (Object.assign(sh.uniforms, SURF)). */
export const SURF = { tNoi: { value: lattice() }, tA: { value: arr(true, NAMES.flatMap((k) => LAYERS[k][1].map(toS))) }, tN: { value: arr(false, NAMES.flatMap(() => [128, 128, 128])) } };

let job;
/** Fetch and upload the scans once (world.js hands over the renderer); resolves when every layer is on the GPU. */
export function loadSurfaces(renderer) {
  if (job || !DOM) return job || Promise.resolve();
  const max = renderer.capabilities.getMaxAnisotropy();
  const make = (srgb) => {                                                      // storage only, filled layer by layer
    const t = new THREE.DataArrayTexture(null, SIZE, SIZE, N);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.anisotropy = Math.min(8, max); t.generateMipmaps = true; t.source.dataReady = false; t.needsUpdate = true;
    renderer.initTexture(t); t.generateMipmaps = false;                            // the whole mip chain is allocated here, filled once at the end
    return t;
  };
  const A = make(true), B = make(false), at = new THREE.Vector3();
  const put = async (dst, file, layer) => {
    const b = await (await fetch(new URL(`./tex/pbr/${file}`, import.meta.url))).blob();
    const o = { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
    if (SIZE !== 1024) Object.assign(o, { resizeWidth: SIZE, resizeHeight: SIZE, resizeQuality: 'high' });
    const im = await createImageBitmap(b, o), src = new THREE.Texture(im);
    src.flipY = false; src.colorSpace = dst.colorSpace;
    renderer.copyTextureToTexture(src, dst, null, at.set(0, 0, layer)); im.close();
  };
  return (job = Promise.all(NAMES.flatMap((k, i) => [put(A, k + '.a.webp', i), put(B, k + '.n.jpg', i)])).then(() => {
    const gl = renderer.getContext();
    for (const t of [A, B]) { renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(t).__webglTexture); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); }
    renderer.state.unbindTexture();
    SURF.tA.value.dispose(); SURF.tN.value.dispose(); SURF.tA.value = A; SURF.tN.value = B;
  }).catch((e) => console.error('surfaces', e)));
}

const f = (v) => v.toFixed(4);
/** GLSL: struct Srf { vec3 a (albedo / mean); vec3 n (tangent normal); float h; }
 *  sUv(layer, uv in metres, gradients)            plain
 *  sVar(layer, p in metres, gradients, noise 0..1)  no visible repeat: two shifted copies blended by a slow noise
 *  sTri(layer, p, n, k, out world normal)          triplanar at k × the layer's size (vertical faces keep the scan upright) */
export const SURF_GLSL = /* glsl */`
  precision highp sampler2DArray;
  uniform sampler2DArray tA, tN; uniform sampler2D tNoi;
  float nzNoise(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return textureLod(tNoi, (i + f + 0.5) / 256.0, 0.0).r; }
  float nzHash(vec2 p) { return textureLod(tNoi, (floor(p) + 0.5) / 256.0, 0.0).r; }
  const float sSize[${N}] = float[${N}](${NAMES.map((k) => f(LAYERS[k][0])).join(', ')});
  const float sRough[${N}] = float[${N}](${NAMES.map((k) => f(LAYERS[k][2])).join(', ')});
  const vec3 sInv[${N}] = vec3[${N}](${NAMES.map((k) => `vec3(${LAYERS[k][1].map((v) => f(1 / v)).join(', ')})`).join(', ')});
  struct Srf { vec3 a; vec3 n; float h; };
  vec3 sNrm(vec3 t) { vec2 q = t.xy * 2.0 - 1.0; return vec3(q, sqrt(max(1.0 - dot(q, q), 0.05))); }
  Srf sUv(int l, vec2 p, vec2 dx, vec2 dy) {
    float s = 1.0 / sSize[l]; vec3 q = vec3(p * s, float(l)), t = textureGrad(tN, q, dx * s, dy * s).rgb;
    return Srf(textureGrad(tA, q, dx * s, dy * s).rgb * sInv[l], sNrm(t), t.b);
  }
  Srf sVar(int l, vec2 p, vec2 dx, vec2 dy, float k) {
    float s = 1.0 / sSize[l], i = floor(k * 9.0), fr = fract(k * 9.0); vec2 q = p * s; dx *= s; dy *= s;
    vec3 a0 = vec3(q + sin(vec2(3.0, 7.0) * i), float(l)), a1 = vec3(q + sin(vec2(3.0, 7.0) * (i + 1.0)), float(l));
    vec3 n0 = textureGrad(tN, a0, dx, dy).rgb, n1 = textureGrad(tN, a1, dx, dy).rgb;
    float w = smoothstep(0.25, 0.75, fr - 0.35 * (n0.b - n1.b));
    return Srf(mix(textureGrad(tA, a0, dx, dy).rgb, textureGrad(tA, a1, dx, dy).rgb, w) * sInv[l], sNrm(mix(n0, n1, w)), mix(n0.b, n1.b, w));
  }
  Srf sTri(int l, vec3 p, vec3 n, float k, out vec3 wn) {
    vec3 w = pow(abs(n), vec3(5.0)); w /= w.x + w.y + w.z;
    vec3 dx = dFdx(p) / k, dy = dFdy(p) / k, g = vec3(0.0); p /= k; Srf o = Srf(vec3(0.0), vec3(0.0, 0.0, 1.0), 0.0);
    if (w.x > 0.03) { float s = sign(n.x); Srf q = sUv(l, vec2(-s * p.z, p.y), vec2(-s * dx.z, dx.y), vec2(-s * dy.z, dy.y)); o.a += q.a * w.x; o.h += q.h * w.x; g += vec3(0.0, q.n.y, -s * q.n.x) * w.x; }
    if (w.y > 0.03) { Srf q = sUv(l, vec2(p.x, -p.z), vec2(dx.x, -dx.z), vec2(dy.x, -dy.z)); o.a += q.a * w.y; o.h += q.h * w.y; g += vec3(q.n.x, 0.0, -q.n.y) * w.y; }
    if (w.z > 0.03) { float s = sign(n.z); Srf q = sUv(l, vec2(s * p.x, p.y), vec2(s * dx.x, dx.y), vec2(s * dy.x, dy.y)); o.a += q.a * w.z; o.h += q.h * w.z; g += vec3(s * q.n.x, q.n.y, 0.0) * w.z; }
    float ws = (w.x > 0.03 ? w.x : 0.0) + (w.y > 0.03 ? w.y : 0.0) + (w.z > 0.03 ? w.z : 0.0); o.a /= ws; o.h /= ws;
    wn = normalize(n + g); return o;
  }`;
