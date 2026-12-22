// Natural materials for the scenery: photographic surfaces (world/tex, tools/nature_tex.py) laid over the vertex colours
// of the merged props, terrain and trees. Geometry built by core/voxel.js carries, per vertex, uv (metres, v along the
// grain) and aMat, the surface: MAT below. patchNatural(material) teaches a MeshStandardMaterial to read them;
// patchTree(root) does it for a whole map set (world.js, after every load). Surfaces keep the palette of the maps: the
// image is divided by its own mean and multiplies the vertex colour.
import * as THREE from 'three';

export const MAT = { plain: 0, wood: 1, rock: 2, leaf: 3, bamboo: 4, thatch: 5, tuft: 6, tile: 7, earth: 8, cliff: 9 };
// mean linear colour of each image (printed by tools/nature_tex.py)
const MEAN = { dirt: [0.3857, 0.274, 0.182], grass: [0.1607, 0.1795, 0.0745], rock: [0.2317, 0.2144, 0.1869], pave: [0.2424, 0.1965, 0.1504],
  wood: [0.21, 0.1784, 0.1437], leaf: [0.1059, 0.1791, 0.0504], bamboo: [0.1546, 0.1972, 0.0705], tuft: [0.1735, 0.1745, 0.0742] };
export const mean = (k) => `vec3(${MEAN[k].join(', ')})`;

const DOM = typeof document !== 'undefined', manager = new THREE.LoadingManager();
let done; const all = new Promise((r) => { done = r; });
manager.onLoad = done;
const tex = (file) => {
  if (!DOM) return new THREE.Texture();                                        // node checks import the maps without a page
  const t = new THREE.TextureLoader(manager).load(new URL(`./tex/${file}`, import.meta.url).href);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
};
/** The shared images. Never disposed with a map: materials hold them as closure uniforms. */
export const TEX = Object.fromEntries(Object.keys(MEAN).map((k) => [k, tex(k + (k === 'leaf' || k === 'bamboo' || k === 'tuft' ? '.webp' : '.jpg'))]));
/** Resolves once every image is in (or after 8 s: the game never waits for scenery). */
export const natureReady = () => (DOM ? Promise.race([all, new Promise((r) => setTimeout(r, 8000))]) : Promise.resolve());

const U = Object.fromEntries(Object.entries(TEX).map(([k, value]) => ['tN' + k, { value }]));
const CUT = ['leaf', 'bamboo', 'tuft'].map((k) => `${k === 'leaf' ? '' : 'else '}if (nM == ${MAT[k]}) nC = texture2D(tN${k}, vNuv);`).join('\n');
const FOLIAGE = `(nM == ${MAT.leaf} || nM == ${MAT.bamboo} || nM == ${MAT.tuft})`;
/** Relief: surface normal N tilted by the height steps dh (m) one pixel right / up (heights resampled there, never
 *  dFdx of a height: that is constant over 2 × 2 pixels and reads as stipple); vP = view position. */
export const BUMP_GLSL = /* glsl */`
  vec3 nBump(vec3 vP, vec3 N, vec2 dh) {
    vec3 sX = dFdx(vP), sY = dFdy(vP), R1 = cross(sY, N), R2 = cross(N, sX);
    float det = dot(sX, R1);
    return normalize(abs(det) * N - sign(det) * (dh.x * R1 + dh.y * R2));
  }`;
/** Triplanar sample: a surface image over any shape, at s metres per tile. */
export const TRI_GLSL = /* glsl */`
  vec3 nTri(sampler2D t, vec3 p, vec3 n, float s) {
    vec3 w = pow(abs(n), vec3(4.0)); w /= w.x + w.y + w.z; p /= s;
    return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z;
  }`;
const LUM = 'vec3(0.3, 0.55, 0.15)';

export function patchNatural(mat) {
  if (mat.userData.natural) return mat;
  mat.userData.natural = true;
  mat.flatShading = false; mat.side = THREE.DoubleSide; mat.shadowSide = THREE.DoubleSide;
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => 'natural|' + key;
  mat.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMat;\n#if !defined(USE_UV) && !defined(USE_MAP)\n#endif\nvarying vec2 vNuv; varying float vNmat; varying vec3 vNp; varying vec3 vNn;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vNuv = uv; vNmat = aMat;
        vec4 nWp = vec4(transformed, 1.0); vec3 nWn = objectNormal;
        #ifdef USE_INSTANCING
          nWp = instanceMatrix * nWp; nWn = mat3(instanceMatrix) * nWn;
        #endif
        vNp = (modelMatrix * nWp).xyz; vNn = mat3(modelMatrix) * nWn;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vNuv; varying float vNmat; varying vec3 vNp; varying vec3 vNn;
        uniform sampler2D ${Object.keys(U).join(', ')};
        ${BUMP_GLSL} ${TRI_GLSL}
        // relief height (m) of surface m at (uv, world position)
        float nHgt(int m, vec2 q, vec3 p, vec3 n) {
          if (m == ${MAT.wood}) return dot(texture2D(tNwood, q * vec2(0.7, 0.42)).rgb, ${LUM}) * 0.03;
          if (m == ${MAT.rock}) return dot(nTri(tNrock, p, n, 2.6), ${LUM}) * 0.08;
          if (m == ${MAT.earth}) return dot(nTri(tNdirt, p, n, 3.0), ${LUM}) * 0.07;
          if (m == ${MAT.thatch}) return dot(texture2D(tNwood, q * vec2(2.6, 0.35)).rgb, ${LUM}) * 0.09 - fract(q.y / 0.62) * 0.03;
          if (m == ${MAT.tile}) return sin(3.1416 * fract(q.x / 0.24 + 0.5 * step(1.0, mod(q.y / 0.34, 2.0)))) * 0.03 - fract(q.y / 0.34) * 0.025;
          if (m == ${MAT.cliff}) return dot(nTri(tNrock, p, n, 7.5), ${LUM}) * 0.42 + dot(nTri(tNrock, p + 3.1, n, 2.3), ${LUM}) * 0.12;
          return 0.0;
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        int nM = int(vNmat + 0.5);
        if ${FOLIAGE} {
          vec4 nC = vec4(1.0);
          ${CUT}
          if (nC.a < 0.42) discard;
          vec3 nT = clamp(diffuseColor.rgb / vec3(0.09, 0.16, 0.04), 0.35, 1.9);   // the prop's own green, as a tint
          diffuseColor.rgb = nC.rgb * 0.72 * mix(vec3(1.0), nT, nM == ${MAT.tuft} ? 0.9 : 0.6);
        } else if (nM == ${MAT.wood}) {
          vec3 d = texture2D(tNwood, vNuv * vec2(0.7, 0.42)).rgb / ${mean('wood')};
          diffuseColor.rgb *= mix(vec3(1.0), d, 0.8);
        } else if (nM == ${MAT.rock}) {
          vec3 d = nTri(tNrock, vNp, normalize(vNn), 2.6) / ${mean('rock')};
          diffuseColor.rgb *= mix(vec3(1.0), d, 0.85);
        } else if (nM == ${MAT.earth}) {
          vec3 d = nTri(tNdirt, vNp, normalize(vNn), 3.0) / ${mean('dirt')};
          diffuseColor.rgb *= d;
        } else if (nM == ${MAT.thatch}) {
          float d = dot(texture2D(tNwood, vNuv * vec2(2.6, 0.35)).rgb / ${mean('wood')}, ${LUM});
          float c = fract(vNuv.y / 0.62 + 0.08 * d);
          diffuseColor.rgb *= (0.35 + 0.65 * d * d) * mix(1.12, 0.62, smoothstep(0.72, 1.0, c));
        } else if (nM == ${MAT.tile}) {
          float c = fract(vNuv.y / 0.34), x = fract(vNuv.x / 0.24 + 0.5 * step(1.0, mod(vNuv.y / 0.34, 2.0)));
          float b = sin(3.1416 * x), d = dot(texture2D(tNrock, vNuv * 0.4).rgb / ${mean('rock')}, ${LUM});
          diffuseColor.rgb *= (0.5 + 0.6 * b) * mix(1.1, 0.6, smoothstep(0.8, 1.0, c)) * (0.7 + 0.3 * d);
        } else if (nM == ${MAT.cliff}) {
          vec3 n = normalize(vNn);
          vec3 a = nTri(tNrock, vNp, n, 7.5) / ${mean('rock')}, f = nTri(tNrock, vNp + 3.1, n, 2.3) / ${mean('rock')};
          vec3 d = a * mix(vec3(1.0), f, 0.55);
          float gr = smoothstep(0.62, 0.82, n.y + (dot(a, ${LUM}) - 1.0) * 0.25);                    // grass holds on the ledges
          vec3 g = texture2D(tNgrass, vNp.xz / 4.0).rgb * mix(0.75, 1.15, texture2D(tNdirt, vNp.xz / 37.0).g * 1.6);
          diffuseColor.rgb = mix(diffuseColor.rgb * d, g, gr);
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if ${FOLIAGE} normal = normalize(vNormal);                              // leaf cards: lit as the crown they make up
        else if (nM > 0 && vViewPosition.z < 45.0) {
          vec3 gN = normalize(vNn), pX = dFdx(vNp), pY = dFdy(vNp); vec2 uX = dFdx(vNuv), uY = dFdy(vNuv);
          float h0 = nHgt(nM, vNuv, vNp, gN);
          vec2 dh = vec2(nHgt(nM, vNuv + uX, vNp + pX, gN), nHgt(nM, vNuv + uY, vNp + pY, gN)) - h0;
          normal = nBump(-vViewPosition, normal, dh * (1.0 - smoothstep(20.0, 45.0, vViewPosition.z)));
        }`)
      // leaves, earth and stone are dull: the default 4 % sheen is as bright as a dark leaf and frosts it under the moon
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        { float nS = ${FOLIAGE} ? 0.15 : nM == ${MAT.cliff} || nM == ${MAT.earth} || nM == ${MAT.thatch} ? 0.3 : 1.0; material.specularColor *= nS; material.specularColorBlended *= nS; }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if ${FOLIAGE} totalEmissiveRadiance += diffuseColor.rgb * vec3(0.09, 0.09, 0.05);   // light through the leaves`);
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
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vNuv; varying float vNmat; uniform sampler2D tNleaf, tNbamboo, tNtuft;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        int nM = int(vNmat + 0.5); vec4 nC = vec4(1.0);
        ${CUT}
        if (nC.a < 0.42) discard;`);
  };
  return depth;
}

/** Every lit mesh under root whose geometry carries surfaces gets them. */
export function patchTree(root) {
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry.attributes.aMat || !o.material.isMeshStandardMaterial) return;
    patchNatural(o.material);
    if (o.castShadow && o.geometry.userData.cut) o.customDepthMaterial = depthMaterial();
  });
}
