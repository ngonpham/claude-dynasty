// Natural materials for the scenery: scanned surfaces (world/surface.js) and leaf cut-outs (world/tex) laid over the vertex
// colours of the merged props, terrain and trees. Geometry built by core/voxel.js carries, per vertex, uv (metres, v along
// the grain) and aMat, the surface: MAT below. patchNatural(material) teaches a MeshStandardMaterial to read them;
// patchTree(root) does it for a whole map set (world.js, after every load). Surfaces keep the palette of the maps: a scan
// is divided by its own mean and multiplies the vertex colour.
import * as THREE from 'three';
import { LAYER, SURF, SURF_GLSL, loadSurfaces } from './surface.js';

export const MAT = { plain: 0, wood: 1, rock: 2, leaf: 3, bamboo: 4, thatch: 5, tuft: 6, tile: 7, earth: 8, cliff: 9, plank: 10, weave: 11, poles: 12, bark: 13, brick: 14, block: 15, turf: 16, water: 17, crown: 18, trunk: 19, crop: 20, canvas: 21, char: 22, straw: 23, iron: 24, cane: 25 };
/** What the dressing tells the ground crew (world.js plants after the set is up): paddies [x0, z0, x1, z1], water sheets [x, y, z, w, d], low dikes [ax, az, bx, bz, height, crown width]. */
export const FIELDS = { rects: [], water: [], dikes: [] };

// a wet glint of the sun runs past what a half-float pixel holds, and one infinite pixel spoils every blur after it
THREE.ShaderChunk.opaque_fragment = 'outgoingLight = min(max(outgoingLight, vec3(0.0)), vec3(14.0));\n' + THREE.ShaderChunk.opaque_fragment;

const DOM = typeof document !== 'undefined', pending = new Set();
/** An image under world/tex, counted by natureReady(). */
export const texture = (file, srgb = true) => {
  if (!DOM) return new THREE.Texture();                                        // node checks import the maps without a page
  let t; const p = new Promise((r) => { t = new THREE.TextureLoader().load(new URL(`./tex/${file}`, import.meta.url).href, r, undefined, r); }); pending.add(p); p.then(() => pending.delete(p));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
  return t;
};
/** The shared cut-outs. Never disposed with a map: materials hold them as closure uniforms. */
export const TEX = { bamboo: texture('bamboo.webp'), crown: texture('flora.a.webp'), crop: texture('grass.a.webp') };
const crownN = { value: texture('flora.n.jpg', false) };
export const grassTex = { value: TEX.crop };
let scans = null;
/** Start the surface scans (world.js: once the renderer is up). */
export const startScans = (renderer) => (scans = loadSurfaces(renderer));
/** Resolves once every image asked for so far is in (or after 20 s: the game never waits longer for scenery). */
export const natureReady = () => (DOM ? Promise.race([Promise.all([...pending, scans]), new Promise((r) => setTimeout(r, 20000))]) : Promise.resolve());

const U = { tNcrownN: crownN, ...Object.fromEntries(Object.entries(TEX).map(([k, value]) => ['tN' + k, { value }])), ...SURF };
/** Wind clock and rain (0 dry … 1 soaked) of the current map. */
export const WIND = { value: 0 }, WET = { value: 0 };
/** 1: the ground has relief near by (terrain.js); 0: flat, for small GPUs (post.js quality). */
export const DETAIL = { value: 1 };
const CUT = ['crown', 'bamboo', 'crop'].map((k) => `${k === 'crown' ? '' : 'else '}if (nM == ${MAT[k]}) nC = texture2D(tN${k}, vNuv);`).join('\n');
const FOLIAGE = `(nM == ${MAT.crown} || nM == ${MAT.bamboo} || nM == ${MAT.crop})`;
/** Cut-out edge for alpha to coverage: far mips lose coverage, so alpha is lifted with the mip level; px = texture size. */
export const CUT_GLSL = /* glsl */`
  float cutA(float a, vec2 uv, float px) {
    vec2 d = max(abs(dFdx(uv)), abs(dFdy(uv))) * px; a *= 1.0 + 0.28 * max(0.0, log2(max(d.x, d.y)));
    return clamp((a - 0.45) / max(fwidth(a), 0.02) + 0.5, 0.0, 1.0);
  }`;
/** In place of <lights_physical_pars_fragment>: sun and fires also shine through a leaf. gThin (set it in the colour chunk) =
 *  how much: round the terminator, and glowing yellow-green against the light. */
export const LEAF_GLSL = /* glsl */`float gThin = 0.0;
  #include <lights_physical_pars_fragment>
  void RE_Direct_Leaf(const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial m, inout ReflectedLight o) {
    RE_Direct_Physical(l, p, n, v, cn, m, o);
    if (gThin > 0.0) { float d = dot(n, l.direction), wrap = max(0.0, (d + 0.55) / 1.55) * 0.75 - max(d, 0.0) * 0.6, back = pow(max(dot(v, -l.direction), 0.0), 3.0);
      o.directDiffuse += l.color * BRDF_Lambert(m.diffuseColor) * vec3(0.92, 1.12, 0.55) * gThin * (max(wrap, 0.0) * 0.8 + 0.7 * back + 0.25 * max(-d, 0.0)); }
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Leaf`;
/** World normal → the view-space `normal` of a standard material. */
export const toView = (n) => `normalize((viewMatrix * vec4(${n}, 0.0)).xyz)`;

export function patchNatural(mat) {
  if (mat.userData.natural) return mat;
  mat.userData.natural = true;
  mat.flatShading = false; mat.side = THREE.DoubleSide; mat.shadowSide = THREE.DoubleSide; mat.alphaToCoverage = true;
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => 'natural|' + key;
  mat.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    Object.assign(sh.uniforms, U, { uWindT: WIND, uWet: WET });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMat; uniform float uWindT;\nvarying vec2 vNuv; flat varying float vNmat; varying vec3 vNp; varying vec3 vNn;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vNuv = uv; vNmat = aMat;
        vec4 nWp = vec4(transformed, 1.0); vec3 nWn = objectNormal;
        #ifdef USE_INSTANCING
          nWp = instanceMatrix * nWp; nWn = mat3(instanceMatrix) * nWn;
        #endif
        vNp = (modelMatrix * nWp).xyz; vNn = mat3(modelMatrix) * nWn;
        if (aMat > 3.5 && aMat < 4.5 || aMat > 17.5 && aMat < 18.5 || aMat > 19.5) {              // leaves stir
          float gw = sin(uWindT * 1.7 + vNp.x * 0.35 + vNp.z * 0.21) * 0.6 + sin(uWindT * 4.1 + vNp.x * 1.3 + vNp.y * 0.9) * 0.3;
          transformed += vec3(0.7, 0.12, 0.5) * gw * (aMat > 19.5 ? 0.08 * (fract(uv.y * 2.0 - 0.001)) : 0.05);
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vNuv; flat varying float vNmat; varying vec3 vNp; varying vec3 vNn;
        uniform sampler2D tNcrown, tNcrownN, tNbamboo, tNcrop; uniform float uWet;
        vec3 nWnrm; float nRgh; int nM; float nCav;
        ${CUT_GLSL} ${SURF_GLSL}
        // a scan laid along the prop's own uv; rot: the scan's grain runs across (planks)
        Srf nUv(int l, vec2 q, vec3 n, float k, bool rot, float amp) {
          q /= k; if (rot) q = q.yx;
          vec2 dx = dFdx(q), dy = dFdy(q); Srf s = sUv(l, q, dx, dy);
          vec3 pX = dFdx(vNp), pY = dFdy(vNp), R1 = cross(pY, n), R2 = cross(n, pX), T = R1 * dx.x + R2 * dy.x, B = R1 * dx.y + R2 * dy.y;
          float m = max(dot(T, T), dot(B, B)); nWnrm = m > 0.0 ? normalize(n + (T * s.n.x + B * s.n.y) * inversesqrt(m) * amp) : n;
          return s;
        }`)
      .replace('#include <lights_physical_pars_fragment>', LEAF_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        nM = int(vNmat + 0.5); nWnrm = normalize(vNn) * (gl_FrontFacing ? 1.0 : -1.0); nRgh = -1.0; nCav = 1.0;
        vec3 nG = nWnrm; float nMac = nzNoise(vNp.xz * 0.23 + vNp.y * 0.31) * 0.6 + nzNoise(vNp.zx * 0.9 - vNp.y * 1.1) * 0.4;
        if ${FOLIAGE} {
          vec4 nC = vec4(1.0);
          ${CUT}
          if (nM == ${MAT.crop}) { vec2 t = fract(vNuv * 2.0); float ex = abs(t.x * 2.0 - 1.0), rt = fract(sin(floor(t.x * 110.0) * 12.9898 + floor(vNp.x + vNp.z)) * 43758.5453); nC.a *= smoothstep(0.0, 0.07, t.y - 0.08 - 0.12 * rt - 0.7 * smoothstep(0.5, 1.0, ex + 0.25 * (rt - 0.5))); }   // no cut edge: blades end one by one
          diffuseColor.a = cutA(nC.a, vNuv, nM == ${MAT.bamboo} ? 1024.0 : nM == ${MAT.crown} ? 3000.0 : 2048.0); gThin = 0.85; if (diffuseColor.a < 0.02) discard;
          if (nM == ${MAT.crown}) {                                               // the leaves' own normals over the crown's
            diffuseColor.rgb = nC.rgb * diffuseColor.rgb * 1.15; vec3 n0 = normalize(vNn), tn = texture2D(tNcrownN, vNuv).xyz * 2.0 - 1.0;
            vec2 dx = dFdx(vNuv), dy = dFdy(vNuv); vec3 pX = dFdx(vNp), pY = dFdy(vNp), cn = normalize(cross(pX, pY)); if (dot(cn, n0) < 0.0) cn = -cn;
            vec3 R1 = cross(pY, cn), R2 = cross(cn, pX), T = R1 * dx.x + R2 * dy.x, B = R1 * dx.y + R2 * dy.y; float m = max(dot(T, T), dot(B, B));
            if (m > 0.0) nWnrm = normalize(n0 * 1.1 + (T * tn.x + B * tn.y) * inversesqrt(m) * 0.75);
          } else { vec3 nT = clamp(diffuseColor.rgb / vec3(0.09, 0.16, 0.04), 0.35, 1.9); diffuseColor.rgb = nC.rgb * vec3(0.5, 0.6, 0.42) * mix(vec3(1.0), nT, 0.5); if (nM == ${MAT.crop}) { float up = smoothstep(0.08, 0.62, fract(vNuv.y * 2.0)); diffuseColor.rgb *= 0.16 + 0.84 * up; gThin *= up; } nWnrm = normalize(vNn); }   // the prop's own green, as a tint
        } else if (nM > 0) {
          // one path for every surface: pick the scan and how it is laid, sample once (twice where a second scan breaks the
          // first), then let each surface weather in its own way — a branch per surface with its own fetches took compilers seconds
          int L = ${LAYER.rock}, L2 = -1; bool uvd = nM == ${MAT.wood} || nM == ${MAT.plank} || nM == ${MAT.thatch} || nM == ${MAT.tile} || nM == ${MAT.weave} || nM == ${MAT.poles} || nM == ${MAT.bark} || nM == ${MAT.canvas} || nM == ${MAT.char} || nM == ${MAT.straw} || nM == ${MAT.cane}, rot = false;
          float ds = length(cameraPosition - vNp), k = 1.0, k2 = 1.0, amp = 1.0; vec2 q = vNuv; vec3 p2 = vNp, m2 = nG;
          if (nM == ${MAT.wood}) { L = ${LAYER.grain}; amp = 1.3; }
          else if (nM == ${MAT.plank}) { L = ${LAYER.plank}; rot = true; amp = 1.2; }
          else if (nM == ${MAT.char}) { L = ${LAYER.plank}; k = 0.8; rot = true; amp = 1.8; }
          else if (nM == ${MAT.thatch}) { L = ${LAYER.thatch}; amp = 1.5; q.y += 0.03 * nzNoise(vNuv * 9.0); }
          else if (nM == ${MAT.straw}) { L = ${LAYER.thatch}; amp = 1.4; }
          else if (nM == ${MAT.tile}) { L = ${LAYER.tile}; amp = 1.6; }
          else if (nM == ${MAT.weave} || nM == ${MAT.canvas}) L = ${LAYER.weave};
          else if (nM == ${MAT.cane}) { L = ${LAYER.grain}; k = 0.45; amp = 0.35; }
          else if (nM == ${MAT.poles}) L = ${LAYER.poles};
          else if (nM == ${MAT.bark}) { L = ${LAYER.bark}; k = 1.6; amp = 1.4; }
          else if (nM == ${MAT.trunk}) { L = ${LAYER.bark}; k = 1.3; }
          else if (nM == ${MAT.brick}) L = ${LAYER.brick};
          else if (nM == ${MAT.block}) L = ${LAYER.block};
          else if (nM == ${MAT.turf}) L = ${LAYER.turf};
          else if (nM == ${MAT.iron}) k = 0.35;
          else if (nM == ${MAT.earth}) { L = L2 = ${LAYER.clay}; k = 1.5; k2 = 0.93; p2 = vNp.zyx * vec3(0.83, 1.0, 0.83) + 7.3; m2 = nG.zyx; }   // two lays of the clay, no repeat
          else if (nM == ${MAT.cliff}) { L = ${LAYER.karst}; k = 1.15; p2 += 3.1; if (ds < 34.0) L2 = ${LAYER.rock}; else { L2 = L; k2 = 3.7; } }   // weathered limestone: a rough skin near by, the great joints far off
          Srf s, f = Srf(vec3(1.0), vec3(0.0, 0.0, 1.0), 0.5), g = f; vec3 n2 = nG;
          if (uvd) s = nUv(L, q, nG, k, rot, amp); else s = sTri(L, vNp, nG, k, nWnrm);
          if (L2 >= 0) f = sTri(L2, p2, m2, k2, n2);
          float lum = dot(s.a, vec3(0.3, 0.55, 0.15)), tn = 0.8 + 0.4 * nMac, side = abs(nG.x) > abs(nG.z) ? vNp.z : vNp.x;
          bool grown = nM == ${MAT.earth} || nM == ${MAT.cliff}; if (grown && nG.y > 0.2) g = sUv(${LAYER.turf}, vNp.xz, dFdx(vNp.xz), dFdy(vNp.xz));      // turf on what lies flat
          if (nM == ${MAT.wood}) s.a = mix(vec3(1.0), s.a, 0.85) * tn;
          else if (nM == ${MAT.plank} || nM == ${MAT.poles} || nM == ${MAT.weave} || nM == ${MAT.block}) s.a *= tn;
          else if (nM == ${MAT.thatch}) {
            float c = fract(vNuv.y / 0.98 + 0.2 * nzNoise(vec2(vNuv.x * 5.0, 3.0)) + 0.1 * nzNoise(vec2(vNuv.x * 23.0, 9.0)));   // the courses' cut ends, shaded under
            s.a = mix(vec3(dot(s.a, vec3(0.33))), s.a, 0.4) * (0.55 + 0.6 * s.h) * mix(1.06, 0.74, smoothstep(0.8, 1.0, c)) * (0.72 + 0.5 * nMac);
          }
          else if (nM == ${MAT.cane}) {                                            // bamboo: waxy green, yellowing on one side, lichen and rain marks
            float st = nzNoise(vec2(vNuv.x * 60.0, vNuv.y * 1.1)), bl = smoothstep(0.5, 0.8, nzNoise(vec2(vNuv.x * 9.0 + vNp.x * 3.0, vNuv.y * 3.3)));
            s.a = mix(vec3(1.0), s.a, 0.25) * (0.72 + 0.45 * st) * mix(vec3(1.0), vec3(1.55, 1.15, 0.9), smoothstep(0.35, 0.8, nMac + 0.25 * nG.x)) * mix(vec3(1.0), vec3(1.25, 1.2, 1.5), bl * 0.7); s.h = 0.6;
          }
          else if (nM == ${MAT.brick}) {                                           // kiln colours brick by brick, soot and lime run down, damp at the foot
            float bk = nzHash(vec2(floor(vNp.y / 0.105) * 7.0 + floor(side / 0.23 + 0.5 * mod(floor(vNp.y / 0.105), 2.0)), floor(vNp.y / 0.105)));
            s.a = mix(vec3(lum), s.a, 0.75) * mix(vec3(0.6, 0.66, 0.72), vec3(1.12, 1.02, 0.95), smoothstep(0.1, 0.7, bk)) * (0.6 + 0.5 * nzNoise(vec2(side * 1.7, vNp.y * 0.35))) * tn;
            s.a = mix(s.a, vec3(dot(s.a, vec3(0.33))) * vec3(0.95, 1.15, 0.8), 0.6 * smoothstep(0.55, 0.8, nMac));
          }
          else if (nM == ${MAT.straw}) s.a = vec3(dot(s.a, vec3(0.33))) * (0.6 + 0.6 * s.h) * tn;
          else if (nM == ${MAT.tile}) { s.a = mix(vec3(lum), s.a, 0.35) * mix(0.35, 1.25, s.h) * tn; s.a = mix(s.a, vec3(0.56, 0.77, 0.35), 0.45 * smoothstep(0.62, 0.8, nMac) * (1.0 - s.h)); }   // moss between the tiles
          else if (nM == ${MAT.trunk}) s.a = mix(vec3(dot(s.a, vec3(0.33))), s.a, 0.6);
          else if (nM == ${MAT.canvas}) {                                          // sailcloth: weave close by, creases and grime
            float cr = nzNoise(q * vec2(2.2, 0.7) + 5.0) * 0.6 + nzNoise(q * vec2(5.0, 1.6)) * 0.4; s.h = 0.8;
            s.a = vec3(0.72 + 0.5 * cr) * tn * (1.0 - 0.35 * smoothstep(0.5, 0.0, vNuv.y) * nMac); if (ds < 14.0) s.a *= 0.92 + 0.16 * (0.5 + 0.5 * sin(q.x * 900.0) * sin(q.y * 900.0)) * (1.0 - ds / 14.0);
            nWnrm = normalize(nG + vec3(nzNoise(q * 2.4) - 0.5, 0.0, nzNoise(q * 2.4 + 9.0) - 0.5) * 0.5);
          }
          else if (nM == ${MAT.char}) { float ck = nzNoise(vNuv * vec2(9.0, 5.0)); s.a = vec3(0.75 + 0.5 * dot(s.a, vec3(0.33))) * mix(0.45, 1.5, smoothstep(0.35, 0.8, ck)) * (0.8 + 0.8 * smoothstep(0.62, 0.8, nMac)); }   // charred: scaled black, grey ash
          else if (nM == ${MAT.iron}) { nWnrm = normalize(mix(nG, nWnrm, 0.35)); s.a = mix(vec3(1.0), s.a, 0.5) * mix(vec3(1.0), vec3(1.7, 1.0, 0.6), 0.5 * smoothstep(0.5, 0.75, nMac)); }
          else if (nM == ${MAT.turf}) s.a = mix(vec3(lum), s.a, 0.6) * (0.7 + 0.6 * nMac);
          else if (nM == ${MAT.earth}) {
            float kk = smoothstep(0.38, 0.62, nzNoise(vNp.xz * 0.31 + vNp.y * 0.5)); s.a = mix(s.a, f.a, kk); s.h = mix(s.h, f.h, kk);
            s.a = mix(vec3(1.0), mix(vec3(dot(s.a, vec3(0.3, 0.55, 0.15))), s.a, 0.5), 0.62);
            // rammed courses a hand-span and a half high, weather streaks from the crown, damp and moss at the foot
            float cy = vNp.y / 0.42 + 0.25 * nzNoise(vNp.xz * 0.4), cr = fract(cy), up = smoothstep(0.75, 0.3, abs(nG.y)) * (vNuv.y < -40.0 ? 0.0 : 1.0);   // (viet.js bank: no courses in a low dike)
            s.a *= mix(1.0, (0.86 + 0.28 * nzHash(vec2(floor(cy), 3.0))) * mix(0.62, 1.0, smoothstep(0.0, 0.09, min(cr, 1.0 - cr))), up);
            s.a *= mix(1.0, 0.8 + 0.3 * nzNoise(vec2(side * 2.3, vNp.y * 0.18)), up) * tn;
            float tp = smoothstep(0.7, 0.93, nG.y + (s.h - 0.5) * 0.3 + (nMac - 0.5) * 0.5);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.105, 0.03), tp); s.a = mix(s.a, g.a, tp);
          }
          else if (nM == ${MAT.cliff}) {
            float kk = ds < 34.0 ? 1.0 - smoothstep(20.0, 34.0, ds) : smoothstep(34.0, 60.0, ds); s.a *= mix(vec3(1.0), f.a, (ds < 34.0 ? 0.55 : 0.8) * kk); nWnrm = normalize(nG + (nWnrm - nG) * 1.5 + (n2 - nG) * 1.1 * kk);
            s.a = mix(vec3(dot(s.a, vec3(0.3, 0.55, 0.15))), s.a, 0.6) * (0.7 + 0.42 * s.h);
            float run = nzNoise(vec2(side * 0.9, vNp.y * 0.05)) * 0.65 + nzNoise(vec2(side * 2.7, vNp.y * 0.12)) * 0.35;
            s.a *= mix(1.0, mix(0.66, 1.08, smoothstep(0.3, 0.66, run)), smoothstep(0.75, 0.35, abs(nG.y)));   // black algae runs down the faces
            float gr = smoothstep(0.52, 0.78, nG.y + (s.h - 0.5) * 0.35 + (nMac - 0.5) * 0.45), ms = 0.55 * smoothstep(0.5, 0.75, nMac) * smoothstep(-0.2, 0.5, nG.y) * (1.0 - gr);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.1, 0.028), max(gr, ms)); s.a = mix(s.a, mix(g.a, vec3(1.0), 0.3) * (0.65 + 0.6 * nMac), gr);   // turf holds on the ledges, moss below it
          }
          else if (nM == ${MAT.rock}) s.a = mix(vec3(lum), s.a, 0.6) * (0.75 + 0.4 * nMac);
          diffuseColor.rgb *= s.a; nCav = 0.55 + 0.45 * smoothstep(0.0, 0.5, s.h);
          nRgh = clamp(sRough[L] + 0.12 * (0.5 - s.h), 0.2, 1.0);
          float wet = uWet * smoothstep(-0.2, 0.5, nG.y + 0.45); diffuseColor.rgb *= 1.0 - 0.38 * wet; nRgh = mix(nRgh, 0.38, wet * 0.8); if (nM == ${MAT.iron}) nRgh = 0.55; else if (nM == ${MAT.cane}) nRgh = 0.42;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (nRgh > 0.0) roughnessFactor = nRgh;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (nM > 0) { normal = ${toView('nWnrm')}; vec3 nV = normalize(vViewPosition); float nd = dot(normal, nV); if (nd < 0.05) normal = normalize(normal + nV * (0.05 - nd)); }   // never turned from the eye: no false sheen`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        { float nS = ${FOLIAGE} ? 0.12 : nM == 0 ? 1.0 : nCav; material.specularColor *= nS; material.specularColorBlended *= nS; if ${FOLIAGE} material.specularF90 = 0.06; else if (nM > 0) material.specularF90 *= 1.0 - 0.75 * smoothstep(0.35, 0.9, nRgh); }`)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nif (nM > 0) { reflectedLight.indirectDiffuse *= nCav; reflectedLight.indirectSpecular *= nCav; }')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if ${FOLIAGE} totalEmissiveRadiance += diffuseColor.rgb * vec3(0.05, 0.06, 0.02);   // light through the leaves`);
  };
  mat.needsUpdate = true;
  return mat;
}

let depth;
/** Shadows of cut-out foliage (one shared depth material). */
function depthMaterial() {
  if (depth) return depth;
  depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMat; varying vec2 vNuv; varying float vNmat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvNuv = uv; vNmat = aMat;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vNuv; varying float vNmat; uniform sampler2D tNcrown, tNbamboo, tNcrop;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        int nM = int(vNmat + 0.5); vec4 nC = vec4(1.0);
        ${CUT}
        if (nC.a < 0.42 || nM == ${MAT.crop}) discard;`);                      // (a crop's rows would lie on it as slabs of shade)
  };
  return depth;
}

/** Split a big merged mesh into ground cells of `cell` m (children of the emptied mesh), so the camera and the shadow box
 *  only draw what they see. */
export function cells(o, cell = 26) {
  const g = o.geometry, P = g.attributes.position.array, ix = g.index.array, by = new Map(), names = Object.keys(g.attributes);
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3, k = Math.floor((P[a] + P[b] + P[c]) / 3 / cell) * 4096 + Math.floor((P[a + 2] + P[b + 2] + P[c + 2]) / 3 / cell);
    let l = by.get(k); if (!l) by.set(k, l = []); l.push(ix[t], ix[t + 1], ix[t + 2]);
  }
  for (const l of by.values()) {
    const map = new Map(), idx = new Uint32Array(l.length); let n = 0;
    for (let i = 0; i < l.length; i++) { let v = map.get(l[i]); if (v === undefined) map.set(l[i], v = n++); idx[i] = v; }
    const h = new THREE.BufferGeometry(), old = [...map.keys()];
    for (const k of names) { const A = g.attributes[k], s = A.itemSize, src = A.array, out = new src.constructor(n * s); for (let v = 0; v < n; v++) for (let q = 0; q < s; q++) out[v * s + q] = src[old[v] * s + q]; h.setAttribute(k, new THREE.BufferAttribute(out, s, A.normalized)); }
    h.setIndex(new THREE.BufferAttribute(n < 65536 ? Uint16Array.from(idx) : idx, 1)); h.userData = { ...g.userData, cell: true }; h.computeBoundingSphere();
    if (h.attributes.aMat) { const m = h.attributes.aMat.array; h.userData.cut = m.some((v) => v === MAT.crown || v === MAT.bamboo || v === MAT.crop); }
    const c = new THREE.Mesh(h, o.material); c.castShadow = o.castShadow; c.receiveShadow = o.receiveShadow; c.name = o.name; o.add(c);
  }
  g.dispose(); o.geometry = new THREE.BufferGeometry(); o.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)); o.castShadow = false;
}

/** Every lit mesh under root whose geometry carries surfaces gets them. */
export function patchTree(root) {
  const big = [];
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry.attributes.aMat || !o.material.isMeshStandardMaterial) return;
    patchNatural(o.material);
    if (!o.isInstancedMesh && !o.geometry.userData.cell && o.geometry.index?.count > 30000) big.push(o);
  });
  for (const o of big) cells(o);
  root.traverse((o) => { if (o.isMesh && o.castShadow && o.geometry.userData.cut && !o.customDepthMaterial) o.customDepthMaterial = depthMaterial(); });
}
