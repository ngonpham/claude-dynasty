// Overlay of src/world/terrain.js: the same map grid, masks and prop placement (columns, topAt, paving, grass, rubble…),
// drawn as natural ground: photographic dirt / grass / flagstones blended by height, cliffs as one displaced rock surface
// with grass on its ledges instead of 2 m steps, real grass tufts, rounded boulders and stones, leafy trees on the
// heights and smooth eroded mountains. Exports = the engine's.
import * as THREE from 'three';
import { makeRng, hash01 } from 'engine/core/rng.js';
import { boxesGeometry, noise3 } from '../core/voxel.js';
import { MAT, WET, WIND, FIELDS, DETAIL, toView } from './nature.js';
import { scatter, meadow, treeGeometry, shrubGeometry, rockGeometry, clearFlora } from './flora.js';
import { LAYER, SURF, SURF_GLSL } from './surface.js';
import { hazeColor, SUN_DIR, SUN_AZ, NOISE_GLSL } from 'engine/world/sky.js';
import { TERRAIN, WATER, waterD, ground, noise2, smooth, routeDist, onProp, node } from 'engine/world/map.js';
import { wrap } from 'engine/crowd/crowd.js';

// the map being built (buildTerrain sets these first): grid, def.terrain, water half width (0: dry), column tops
let G, X0, Z0, S, NX, NZ, T, HW, TOP;

/** Distance to the route (m), from a 1 m grid filled once per map: the ground, the paving and the grass ask it ≈ 10⁶ times. */
let RD, RX;
function fillRoad() { RX = (NX - 1) * 2 + 1; const nz = (NZ - 1) * 2 + 1; RD = new Float32Array(RX * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < RX; i++) RD[i + j * RX] = routeDist(X0 + i * S / 2, Z0 + j * S / 2); }
function roadD(x, z) {
  const fx = Math.min(RX - 1.001, Math.max(0, (x - X0) / S * 2)), fz = Math.min((NZ - 1) * 2 - 0.001, Math.max(0, (z - Z0) / S * 2)), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = i + j * RX;
  return (RD[k] * (1 - u) + RD[k + 1] * u) * (1 - v) + (RD[k + RX] * (1 - u) + RD[k + RX + 1] * u) * v;
}

// ---------------------------------------------------------------- cliff heights
const COL = -1.4;                    // a node grows a column this far outside the walk edge (its face then stands ≥ 0.4 m out)
/** Column top per grid node (m, 1 m courses), NaN where there is walkable ground / water. The rock climbs away from
 *  the walkable edge toward the owning piece's `rise` (× 0.65-1.35 ridge noise). */
function columns(pieces) {
  TOP = new Float32Array(NX * NZ).fill(NaN);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = i + j * NX, f = G.in[k];
    if (f > COL) continue;
    const x = X0 + i * S, z = Z0 + j * S, h = G.h[k], d = -f, P = pieces[G.own[k]];
    if (waterD(x, z) < HW + 3) continue;                                       // the water cuts through the banks
    if (onProp(x, z)) continue;                                                  // a set piece's footprint (pavilion terrace, table)
    const n = noise2(x * 0.045, z * 0.045, 71);
    let t;
    if (z < P.drop) t = d < 3 ? P.h + 1 : P.h - Math.min(P.h + 1, (d - 3) * (1.1 + n));   // rim, then the drop
    else t = h + Math.max(1.2, (P.rise ?? 8) * (0.65 + 0.7 * n) * (1 - Math.exp(-d / 7))) + (hash01(i, j, 5) - 0.5) * 1.2;
    t *= smooth(0, 30, Math.min(i, j, NX - 1 - i, NZ - 1 - j) * S);           // settle onto the outer plain at the grid rim
    TOP[k] = Math.round(t);
  }
}
const isRock = (i, j) => i >= 0 && j >= 0 && i < NX && j < NZ && !Number.isNaN(TOP[i + j * NX]);
/** The drawn rock surface at (x, z): the column tops blended over the grid, rising late out of the walkable edge (the
 *  foot stands where the engine's column faces do), with crags and ledges on it. NaN where no rock is near. */
function rockAt(x, z) {
  const fx = (x - X0) / S, fz = (z - Z0) / S, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  let w = 0, t = 0, g = 0;
  for (const [a, b, k] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) {
    const I = Math.min(NX - 1, Math.max(0, i + a)), J = Math.min(NZ - 1, Math.max(0, j + b)), n = I + J * NX;
    g += G.h[n] * k;
    if (isRock(I, J)) { w += k; t += TOP[n] * k; }
  }
  if (w === 0) return NaN;
  t /= w;
  const rise = t - g, up = smooth(0.42, 0.92, w), crag = Math.min(1, Math.max(0, rise) / 6) * smooth(0.5, 1, w);
  const n1 = noise3(x * 0.21, t * 0.1, z * 0.21, 3) - 0.5, n2 = noise3(x * 0.62, 1.7, z * 0.62, 5) - 0.5;
  return g - 0.7 + (rise + 0.7) * up + crag * (n1 * 3.4 + n2 * 1.5);
}
/** Surface height at (x, z) including the rock (props on the heights: watchtowers, pines, troops). */
export function topAt(x, z) {
  const i = Math.round((x - X0) / S), j = Math.round((z - Z0) / S);
  if (!isRock(i, j)) return ground(x, z);
  const t = rockAt(x, z);
  return Number.isNaN(t) ? ground(x, z) : t;
}

// ---------------------------------------------------------------- ground
/** Paving mask without the road itself (plazas, noise, broken patches), unclamped; the ford is a dirt track. The ground
 *  shader adds the road term from the interpolated route distance, so the road edge is exact on the 2 m grid. */
function paveBase(x, z) {
  if (waterD(x, z) < HW + 4.5) return -9;
  // noise paving only grows out of the road (bulges joined to it): far from the route it left orphan flagstone islands
  let m = (T.road ? noise2(x * 0.07, z * 0.07, 5) * 1.3 - 0.62 : -0.62) - 1.2 * smooth(4, 9, roadD(x, z));
  if (T.pave) m += T.pave(x, z);                                             // squares, courtyards, parade grounds
  const hole = noise2(x * 0.15, z * 0.15, 8);                                // broken patches of bare dust
  return m - Math.max(0, Math.min(1, (hole - 0.5) / 0.14)) * (T.road ? smooth(1.5, 5, roadD(x, z)) : 1);
}
const roadTerm = (d) => (T.road ?? 0) * Math.max(0, 1 - d / 3.8);                  // def.terrain.road: how firmly the road is paved (0: a dirt track)
/** Paving mask 0..1: 1 = paved road / plaza, 0 = packed dirt. */
function paveMask(x, z) { return Math.max(0, Math.min(1, paveBase(x, z) + roadTerm(roadD(x, z)))); }

/**
 * Dry golden-olive grass mask 0..1 on the open ground: gone on the road and the paving, trampled into patches where
 * the fight runs, lush on the water's banks, bare where def.terrain.bare says (定軍山: the Wei camp). Also seeds the
 * grass tufts.
 */
function grassAt(x, z) {
  const inside = G.in[node(x, z)] ?? -9;
  let g = smooth(0.2, 0.52, noise2(x * 0.05 + 13, z * 0.05 - 7, 41));
  g *= smooth(2.5, 7.5, roadD(x, z)) * (1 - paveMask(x, z));
  if (inside > 5) g *= 0.5 + 0.5 * smooth(0.42, 0.7, noise2(x * 0.11, z * 0.11, 43));   // trampled where the fight runs
  const dz = waterD(x, z);
  g = Math.max(g, (1 - smooth(HW + 3.5, HW + 10.5, dz)) * smooth(HW - 0.1, HW + 1.7, dz));   // lush banks, not in the water
  if (T.bare?.(x, z)) g *= 0.15;                                                // beaten earth (camps)
  return g;
}

/** The ground: scanned packed earth, stony dirt, turf, mud, flagstones and burnt soil, blended by their own relief so a
 *  stone stands out of the dust and grass creeps between stones; the maps' soil colours tint them (def.terrain.soil =
 *  { packed, stony, turf, mud, pave }, sRGB hex). aGrass = grass 0..1; aPave = [plaza / noise mask, road distance]; aSoil =
 *  [damp 0..1, burnt 0..1]. Where it is wet the hollows fill with standing water that mirrors the sky. */
const SOIL = { packed: 0x9c8264, stony: 0x7d6750, turf: 0x5d6632, mud: 0x4a3d2e, pave: 0x8b857a };
const SUN3 = new THREE.Vector3(0.4, 0.4, 0.8);
function splatMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), C = { ...SOIL, ...T.soil };
  m.customProgramCacheKey = () => 'ground';
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SURF, { uWet: WET, uPud: { value: T.puddles ?? 0.12 }, uRoad: { value: T.road ?? 0 }, uDetail: DETAIL, uSunW: { value: SUN3 } }, Object.fromEntries(Object.keys(SOIL).map((k) => ['c_' + k, { value: new THREE.Color(C[k]) }])));
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGrass; attribute vec2 aPave, aSoil; varying float vGrass; varying vec3 vGp; varying vec2 vPave, vSoil; varying vec3 vGn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrass = aGrass; vGp = position; vPave = aPave; vSoil = aSoil; vGn = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying float vGrass; varying vec3 vGp; varying vec2 vPave, vSoil; varying vec3 vGn;
      uniform float uWet, uPud, uRoad; uniform vec3 ${Object.keys(SOIL).map((k) => 'c_' + k).join(', ')};
      vec3 gNrm; float gR, gCav, gMir;
      uniform vec3 uSunW; uniform float uDetail;
      const vec3 L3 = vec3(0.3, 0.55, 0.15);
      ${SURF_GLSL}
      // relief: slide p (metres) along the eye ray to where it meets the scanned stones; sh = the sun's shade among them
      vec2 relief(int l, vec2 p, vec2 dx, vec2 dy, vec3 v, float H, int N, out float sh) {
        float s = 1.0 / sSize[l], L = float(l); vec2 st = -v.xy / max(v.z, 0.22) * H / float(N); float hp = 0.0, dp = 0.0, d = 0.0, h = 0.0; vec2 q = p;
        for (int i = 0; i <= N; i++) { h = 1.0 - textureGrad(tN, vec3(q * s, L), dx * s, dy * s).b; d = float(i) / float(N); if (d >= h) break; hp = h; dp = d; q += st; }
        float a = hp - dp, b = d - h, t = a / max(a + b, 1e-4); if (d > 0.0) q -= st * (1.0 - t);
        sh = 1.0; float h0 = 1.0 - textureGrad(tN, vec3(q * s, L), dx * s, dy * s).b; vec2 sl = uSunW.xy / max(uSunW.z, 0.3) * H / 5.0;
        for (int i = 1; i <= 5; i++) { float r = h0 - float(i) / 5.0; if (r < 0.0) break; float hh = 1.0 - textureGrad(tN, vec3((q + sl * float(i)) * s, L), dx * s, dy * s).b; sh = min(sh, 1.0 - clamp((r - hh) * 3.0, 0.0, 1.0)); }
        return q;
      }
      float fbm3(vec2 p) { return nzNoise(p) * 0.55 + nzNoise(p * 2.3 + 7.0) * 0.3 + nzNoise(p * 5.1 + 3.0) * 0.15; }`)
      .replace('#include <color_fragment>', `
        vec2 w = vec2(vGp.x, -vGp.z), dx = dFdx(w), dy = dFdy(w);
        float ds = length(cameraPosition - vGp), k1 = nzNoise(w * 0.19), k2 = nzNoise(w * 0.27 + 40.0), n1 = fbm3(w * 0.16), n2 = fbm3(w * 0.7 + 21.0), n3 = nzNoise(w * 0.045 + 9.0);
        float road = 1.0 - smoothstep(1.6, 5.2, vPave.y + (n2 - 0.5) * 2.4);
        // how much of each: trampled earth on the road and in drifts, stony dirt elsewhere, turf, mud where damp, ash
        float wTurf = smoothstep(0.3, 0.72, vGrass + (n2 - 0.5) * 0.7 + (n1 - 0.5) * 0.25), wMud = smoothstep(0.35, 0.8, vSoil.x + (n2 - 0.5) * 0.5) * (1.0 - 0.7 * wTurf), wBurn = smoothstep(0.3, 1.05, vSoil.y + (n2 - 0.5) * 1.1);
        float wPack = clamp(road * (0.35 + 1.1 * n2) + smoothstep(0.42, 0.62, n1), 0.0, 1.0);
        float pM = vPave.x + uRoad * max(0.0, 1.0 - vPave.y / 3.8), wPave = smoothstep(0.32, 0.86, pM + (fbm3(w * 0.38 + 3.1) - 0.5) * 1.25 + (nzNoise(w * 1.9) - 0.5) * 0.3);
        vec4 W = vec4((1.0 - wPack), wPack, 0.0, 0.0);
        W *= 1.0 - wMud; W.z = wMud;
        Srf s0 = Srf(vec3(1.0), vec3(0.0, 0.0, 1.0), 0.5), s1 = s0, s2 = s0;
        vec3 eye = normalize(cameraPosition - vGp); eye = vec3(eye.x, -eye.z, eye.y); float nearK = uDetail * (1.0 - smoothstep(9.0, 20.0, ds)), shd = 1.0; vec2 w0 = w;
        if (nearK > 0.01) { float h0 = W.x > W.y ? sVar(${LAYER.stony}, w, dx, dy, k1).h : sVar(${LAYER.packed}, w, dx, dy, k2).h; w += eye.xy / max(eye.z, 0.3) * (h0 - 0.75) * 0.035 * nearK; }
        if (W.x > 0.01) s0 = sVar(${LAYER.stony}, w, dx, dy, k1);
        if (W.y > 0.01) s1 = sVar(${LAYER.packed}, w, dx, dy, k2);
        if (W.z > 0.01) { s2 = sVar(${LAYER.mud}, w * mix(1.0, 0.62, step(0.5, nzNoise(w * 0.13 + 70.0))), dx, dy, nzNoise(w * 0.55)); s2.n.xy *= 0.75 - 0.45 * smoothstep(6.0, 30.0, ds); }
        vec3 H = vec3(s0.h, s1.h * 0.7 + 0.1, s2.h * 0.8), Q = W.xyz * (0.25 + H); float top = max(Q.x, max(Q.y, Q.z)); Q = max(Q - top + 0.16, 0.0); Q /= Q.x + Q.y + Q.z;
        float tone = (0.68 + 0.6 * n1) * (0.88 + 0.24 * nzNoise(w * 0.9 + 80.0));
        vec3 alb = (s0.a * c_stony * Q.x + s1.a * c_packed * Q.y) * tone + s2.a * c_mud * Q.z * (0.7 + 0.6 * n1); vec3 tn = s0.n * Q.x + s1.n * Q.y + s2.n * Q.z; float hh = dot(H, Q);
        gR = 0.9 * Q.x + 0.94 * Q.y + 0.7 * Q.z;
        // a dirt road: twin ruts pressed by the carts, a crown of loose stones between them, scuffed verges
        float rut = (1.0 - smoothstep(0.06, 0.34, abs(vPave.y - 0.95 + (n2 - 0.5) * 0.7))) * smoothstep(0.25, 0.5, nzNoise(w * 0.11 + 5.0)) * (uRoad > 0.0 ? 0.0 : 1.0); alb *= 1.0 - 0.17 * rut * (0.4 + 1.2 * n2); hh -= 0.3 * rut;
        if (wBurn > 0.01) { Srf b = sVar(${LAYER.burnt}, w, dx, dy, k2); float q = 0.88 * smoothstep(0.1, 0.9, wBurn + (b.h - 0.5) * 0.6); alb = mix(alb, b.a * vec3(0.062, 0.055, 0.05), q); tn = mix(tn, b.n, q); gR = mix(gR, 0.95, q); }
        if (wTurf > 0.01) {
          Srf g = sVar(${LAYER.turf}, w, dx, dy, k1); float q = smoothstep(0.32, 0.68, wTurf + (g.h - hh) * 0.35);
          vec3 gc = mix(vec3(dot(g.a, L3)), g.a, 0.55) * c_turf * 0.8 * mix(vec3(0.78, 0.9, 0.72), vec3(1.3, 1.15, 0.8), smoothstep(0.3, 0.75, n3 * 0.6 + n2 * 0.4));
          alb = mix(alb, gc, q); tn = mix(tn, g.n, q); gR = mix(gR, 0.92, q); hh = mix(hh, g.h, q);
        }
        // dead leaves blown together at the edge of the green and under the trees
        float wLit = smoothstep(0.5, 0.78, vGrass * 0.55 + (n1 - 0.5) * 0.9 + (n2 - 0.5) * 0.6 + 0.3 * wTurf) * (1.0 - wMud) * (1.0 - wBurn);
        if (wLit > 0.01) { Srf l = sVar(${LAYER.litter}, w, dx, dy, k2); float q = smoothstep(0.35, 0.75, wLit * 0.8 + (l.h - 0.5) * 0.7); alb = mix(alb, mix(vec3(dot(l.a, L3)), l.a, 0.8) * vec3(0.115, 0.082, 0.045), q * 0.85); tn = mix(tn, l.n, q); gR = mix(gR, 0.85, q); hh = mix(hh, l.h, q); }
        // flagstones: whole stones show through the sand along a broken edge, joints filled with earth and a little moss
        if (wPave > 0.01) {
          vec2 wp = w0; if (nearK > 0.01) wp = relief(${LAYER.pave}, w0, dx * 1.7, dy * 1.7, eye, 0.058 * nearK, ds < 7.0 ? 14 : 8, shd);
          Srf p = sUv(${LAYER.pave}, wp, dx, dy); float q = smoothstep(0.42, 0.62, wPave * 1.15 + (p.h - 0.55) * 0.75 - (n2 - 0.5) * 0.3);
          vec3 st = mix(vec3(dot(p.a, L3)), p.a, 0.7) * c_pave * (0.7 + 0.5 * n1) * mix(vec3(1.0), c_packed * 2.2, 0.35 * n2);
          st *= 0.84 + 0.34 * nzNoise(wp * 1.6 + 11.0); shd = mix(1.0, mix(0.5, 1.0, shd), nearK);
          st = mix(alb * 0.55, st, smoothstep(0.22, 0.5, p.h)) * shd; st *= 1.0 - 0.22 * (1.0 - smoothstep(0.1, 0.45, abs(vPave.y - 1.0)));   // cart ruts
          alb = mix(alb, st, q); tn = mix(tn, p.n, q); gR = mix(gR, 0.74, q); hh = mix(hh, p.h, q);
        }
        alb *= vColor.rgb;
        // rain and river: dark when damp, water standing in the hollows
        float damp = clamp(max(uWet, vSoil.x * 0.8), 0.0, 1.0), pool = uPud * 0.62 + damp * 0.2 + (fbm3(w * 0.21 + 60.0) - 0.5) * 1.1 + (0.5 - hh) * 0.16 - 0.18 * wTurf - 0.55 * (1.0 - vGn.y) * 6.0;
        float pw = max(0.03, fwidth(pool) * 1.2), pud = smoothstep(0.5 - pw, 0.5 + pw, pool) * smoothstep(0.02, 0.1, uPud), rim = smoothstep(0.3, 0.52, pool) * smoothstep(0.02, 0.1, uPud);
        alb *= mix(1.0, 0.52, max(damp * 0.75, rim)); gR = mix(gR, 0.62, max(damp * 0.6, rim * 0.6));
        alb = mix(alb, alb * 0.45, pud); gR = mix(gR, 0.05, smoothstep(0.35, 0.65, pud)); gMir = pud; tn = mix(tn, vec3(0.0, 0.0, 1.0), pud);
        tn.xy *= mix(1.3, 0.45, smoothstep(9.0, 45.0, ds));
        gCav = mix(0.5 + 0.5 * smoothstep(0.0, 0.45, hh), 1.0, pud);
        gNrm = normalize(vec3(vGn.x * (1.0 - pud) + tn.x, vGn.y * max(tn.z, 0.3), vGn.z * (1.0 - pud) - tn.y));
        diffuseColor.rgb = alb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= gCav * (1.0 - 0.5 * gMir); material.specularColorBlended *= gCav * (1.0 - 0.5 * gMir); material.specularF90 *= 1.0 - 0.8 * smoothstep(0.3, 0.85, roughnessFactor);')
      .replace('#include <normal_fragment_maps>', `normal = ${toView('gNrm')};`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gCav; reflectedLight.indirectSpecular *= gCav;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        gl_FragColor.a = 1.0 - gMir * clamp(0.04 + 0.96 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0), 0.0, 0.95);`);
  };
  return m;
}

function groundMesh(scorch) {
  const out = new THREE.Group();
  const W = (NX - 1) * S, D = (NZ - 1) * S;
  const F = 2, geo = new THREE.PlaneGeometry(W, D, (NX - 1) * F, (NZ - 1) * F);   // twice the map's grid: heights stay the sim's, tones get finer
  geo.rotateX(-Math.PI / 2);
  geo.translate(X0 + W / 2, 0, Z0 + D / 2);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), gr = new Float32Array(p.count), pv = new Float32Array(p.count * 2), so = new Float32Array(p.count * 2);
  const nearRock = (i, j) => {                                                   // AO: ground at a cliff foot
    let n = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj, kk = ii + jj * NX;
      if (ii >= 0 && jj >= 0 && ii < NX && jj < NZ && TOP[kk] > G.h[kk] + 1) n++;   // NaN compares false
    }
    return n;
  };
  for (let v = 0; v < p.count; v++) {
    const x = p.getX(v), z = p.getZ(v), i = Math.round((x - X0) / S), j = Math.round((z - Z0) / S), k = i + j * NX;
    const h = ground(x, z), i0 = Math.floor((x - X0) / S + 1e-4), j0 = Math.floor((z - Z0) / S + 1e-4), fx = (x - X0) / S - i0, fz = (z - Z0) / S - j0;
    let rk = 0, tl = Infinity;                                                 // the rock over this point: how much of it, its lowest top
    for (const [a, b, q] of [[0, 0, (1 - fx) * (1 - fz)], [1, 0, fx * (1 - fz)], [0, 1, (1 - fx) * fz], [1, 1, fx * fz]]) { const n = Math.min(NX - 1, i0 + a) + Math.min(NZ - 1, j0 + b) * NX; if (q > 1e-3 && !Number.isNaN(TOP[n])) { rk += q; tl = Math.min(tl, TOP[n]); } }
    p.setY(v, rk > 0 ? h - Math.max(0, h - tl) * rk - 0.35 * rk : h);           // under a rock column: tucked below its top
    const dust = noise2(x * 0.045 + 40, z * 0.045, 9);
    let kk = 1.02 + (dust - 0.5) * 0.4;                                        // broad dust drifts vs darker trampled earth
    let sc = 0;
    for (const [sx, sz, ss] of scorch) sc = Math.max(sc, Math.exp(-((x - sx) ** 2 + (z - sz) ** 2) / (9 * ss * ss)));
    const wet = 1 - smooth(HW + 0.5, HW + 6.5, waterD(x, z));                // damp dark banks
    kk *= 1 - 0.09 * Math.min(4, nearRock(i, j));                              // contact shadow at the cliff foot
    const rock = smooth(1, 6, T.rock ? T.rock(h, x, z) : h) * (1 - smooth(-6, -1, G.in[k]) * 0.4);   // high ground: bare, cooler rock dust
    col[v * 3] = kk * (1.02 - 0.06 * rock); col[v * 3 + 1] = kk; col[v * 3 + 2] = kk * (0.97 + 0.05 * rock);
    gr[v] = grassAt(x, z) * (1 - sc) * (1 - 0.6 * rock);
    so[v * 2] = wet; so[v * 2 + 1] = Math.min(1, sc * 1.25);
    pv[v * 2] = paveBase(x, z) - 0.6 * sc; pv[v * 2 + 1] = Math.min(12, roadD(x, z));   // scorched earth: broken paving
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aGrass', new THREE.BufferAttribute(gr, 1));
  geo.setAttribute('aPave', new THREE.BufferAttribute(pv, 2));
  geo.setAttribute('aSoil', new THREE.BufferAttribute(so, 2));
  geo.computeVertexNormals();
  const inner = new THREE.Mesh(geo, splatMaterial());
  inner.receiveShadow = true;
  inner.name = 'ground';
  out.add(inner);
  // the plain beyond the grid: dry grassland (the grass map, dimmed) under the haze
  const og = new THREE.PlaneGeometry(2400, 2400, 8, 8); og.rotateX(-Math.PI / 2);
  const on = og.attributes.position.count, one = (k, v, q) => og.setAttribute(k, new THREE.BufferAttribute(new Float32Array(on * q).fill(v), q));
  one('color', 0.92, 3); one('aGrass', 0.62, 1); one('aPave', -9, 2); one('aSoil', 0, 2); for (let i = 0; i < on; i++) og.attributes.aPave.setY(i, 12);
  const outer = new THREE.Mesh(og, splatMaterial());
  outer.position.set((G.x0 + G.x1) / 2, -0.6, (G.z0 + G.z1) / 2);              // under the grid (its rim settles to 0)
  out.add(outer);
  return out;
}

/** Once the map's set is up (world.js): standing water in the paddies and the grass between everything. */
export function plant(root) { stillWater(root); greens(root); }
/** The flooded cells (nature.js FIELDS.water) as one sheet of water over silt: its alpha tells post.js how much of the scene
 *  it mirrors. */
function stillWater(root) {
  if (!FIELDS.water.length) return;
  const pos = [], idx = [], clr = [];
  for (const [x, y, z, w, d, k] of FIELDS.water) { const o = pos.length / 3; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { pos.push(x + a * w / 2, y, z + b * d / 2); clr.push(k); } idx.push(o, o + 2, o + 1, o, o + 3, o + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aClr', new THREE.Float32BufferAttribute(clr, 1)); g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
  const m = new THREE.MeshStandardMaterial({ color: T.soil?.water ?? 0x2e2a1c, roughness: 0.07 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, SURF, { uT: WIND });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aClr; varying float vClr; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvClr = aClr; vP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vClr; varying vec3 vP; uniform float uT; vec3 wN; ${SURF_GLSL}
      float wv(vec2 p) { return nzNoise(p * 1.3 + uT * vec2(0.3, 0.2)) * 0.05 + nzNoise(p * 4.1 - uT * vec2(0.45, 0.7)) * 0.018 + nzNoise(p * 11.0 + uT * vec2(1.1, 0.9)) * 0.005; }`)
      .replace('#include <color_fragment>', `
        vec2 q = vP.xz; float e = 0.05, h0 = wv(q), d = length(cameraPosition - vP), calm = 1.0 / (1.0 + d * 0.06);
        wN = normalize(vec3(h0 - wv(q + vec2(e, 0.0)), e / (0.75 * calm + 0.08), h0 - wv(q + vec2(0.0, e))));
        Srf s = sVar(${LAYER.mud}, q, dFdx(q), dFdy(q), nzNoise(q * 0.3)); float alg = smoothstep(0.52, 0.75, nzNoise(q * 0.8 + 3.0) * 0.6 + nzNoise(q * 3.1) * 0.4);
        diffuseColor.rgb *= mix(vec3(1.0), s.a, 0.7) * (0.5 + 0.7 * nzNoise(q * 0.4)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.075, 0.014), alg * 0.5);`)
      .replace('#include <normal_fragment_maps>', `normal = ${toView('wN')};`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        gl_FragColor.a = 1.0 - clamp(0.05 + 0.95 * pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0), 0.0, 0.96);`);
  };
  const w = new THREE.Mesh(g, m); w.receiveShadow = true; w.name = 'paddy-water'; root.add(w);
}
/** (engine contract: world.js advances it; the wind clock is nature.js WIND) */
export const GRASS_TIME = { value: 0 };
const turfHex = () => T.soil?.turf ?? SOIL.turf;
/** Real grass where grassAt() is dense: strips of blades knee-high at most, thick where the turf is, thinning along its
 *  edges, taller and drier toward the walls and the banks, with ferns, weeds and shrubs off the fight. Never on the road,
 *  in the rock or the water. */
function greens(root) {
  const r = makeRng(404), blades = [], bushes = { shrub: [], fern: [], weed: [], bush: [] }, x1 = X0 + (NX - 1) * S - 3, z1 = Z0 + (NZ - 1) * S - 3, wild = T.wild ?? 0.35, STEP = 0.5;
  for (let z = Z0 + 3; z < z1; z += STEP) for (let x = X0 + 3; x < x1; x += STEP) {
    const px = x + (r.next() - 0.5) * STEP * 1.5, pz = z + (r.next() - 0.5) * STEP * 1.5, k = node(px, pz), q = r.next(), inn = G.in[k];
    if (FIELDS.rects.some(([a, b, c, d]) => px > a - 0.4 && px < c + 0.4 && pz > b - 0.4 && pz < d + 0.4)) continue;
    if (inn < -7 || waterD(px, pz) < HW + 0.2 || (TOP[k] > G.h[k] && inn < -1)) continue;
    const g = grassAt(px, pz), d = smooth(0.3, 0.72, g + (noise2(px * 0.7, pz * 0.7, 21) - 0.5) * 0.4);
    if (q > d * 0.95 || d < 0.16) continue;
    const edge = smooth(4, -1, inn), tall = Math.max(edge, 1 - smooth(HW + 1, HW + 7, waterD(px, pz))), dry = r.next() < wild + 0.25 * tall;
    const h = (0.2 + 0.2 * d + 0.34 * tall * r.next()) * r.range(0.8, 1.25), v = r.range(0.85, 1.12), y = ground(px, pz) - 0.03;
    blades.push([px, y, pz, r.range(0.5, 0.85), dry ? h * 1.25 : h, r.range(0, 6.28), dry ? 1 : r.next() < 0.5 ? 0 : 3, new THREE.Color(v, v, v * 0.96)]);
    const e = r.next(), t = r.range(0.75, 1.15);
    if (tall > 0.5 && e < 0.035) bushes.shrub.push([px, y - 0.05, pz, r.range(0.5, 1.3), r.range(0, 6.28), new THREE.Color(0.55, 0.7, 0.4).multiplyScalar(t)]);
    else if (tall > 0.35 && e < 0.07) bushes.fern.push([px, y - 0.03, pz, r.range(0.4, 0.8), r.range(0, 6.28), new THREE.Color(t, t * 1.05, t * 0.8)]);
    else if (d > 0.4 && e < 0.09) bushes.weed.push([px, y - 0.03, pz, r.range(0.3, 0.6), r.range(0, 6.28), new THREE.Color(t, t, t * 0.85)]);
    else if (d > 0.3 && tall > 0.15 && e < 0.105) bushes.bush.push([px, y - 0.03, pz, r.range(0.5, 1), r.range(0, 6.28), new THREE.Color(t, t, t * 0.9)]);
  }
  for (const [ax, az, bx, bz, h, w] of FIELDS.dikes) {                            // the dikes between the paddies: trodden crowns, shaggy shoulders
    const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L;
    for (let d = 0.2; d < L; d += 0.22) { const s = r.next() < 0.5 ? -1 : 1, o = s * (w * 0.5 + r.range(-0.04, 0.2)), x = ax + ux * d + uz * o, z = az + uz * d - ux * o, q = r.next(), v = r.range(0.85, 1.12); if (q > 0.45 + 0.5 * noise2(x * 0.4, z * 0.4, 29)) continue; blades.push([x, ground(x, z) + h * 0.72 - 0.02, z, r.range(0.28, 0.55), r.range(0.14, 0.36), r.range(0, 6.28), q < 0.16 ? 1 : q < 0.3 ? 0 : 3, new THREE.Color(v, v, v * 0.94)]); }
  }
  meadow(root, blades, turfHex());
  for (const [k, l] of Object.entries(bushes)) { const s = shrubGeometry(k); scatter(root, 'shrubs', [s, s], l, { hide: k === 'shrub' ? 90 : 55, cast: k === 'shrub' }); }
}

/** Scanned boulders at the cliff feet and along the field's edges, seated on the lowest ground under them, only on open
 *  nodes outside the walkable edge; and loose stones half sunk in the dirt over the field (def.terrain.rubble: the area
 *  [x0, z0, x1, z1]). Rock colour: def.terrain.cliff.rock. */
function boulders(root) {
  const r = makeRng(505), rock = new THREE.Color(T.cliff?.rock ?? 0x7a746a), kinds = Array.from({ length: 13 }, () => []), small = [[], [], []], tone = () => rock.clone().multiplyScalar(r.range(0.8, 1.2));
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = i + j * NX, f = G.in[k];
    if (f > -0.4 || f < -4.5 || !Number.isNaN(TOP[k]) || hash01(i, j, 91) > (T.boulders ?? 0.3) || onProp(X0 + i * S, Z0 + j * S, 2)) continue;
    const x = X0 + i * S + r.range(-0.6, 0.6), z = Z0 + j * S + r.range(-0.6, 0.6);
    if (waterD(x, z) < HW + 1.2) continue;
    const s = r.range(0.22, 0.62) * (hash01(i, j, 92) < 0.18 ? 1.9 : 1), hw = 0.8 * s, y = Math.min(ground(x - hw, z - hw), ground(x + hw, z - hw), ground(x - hw, z + hw), ground(x + hw, z + hw));
    kinds[r.int(0, 12)].push([x, y + 0.18 * s, z, [s * r.range(0.85, 1.25), s * r.range(0.8, 1.2), s], r.range(0, 6.28), tone(), 0.25]);
  }
  kinds.forEach((l, k) => l.length && scatter(root, 'boulders', [rockGeometry(k), null], l, { hide: 130 }));
  const [ax0, az0, ax1, az1] = T.rubble || [G.x0 + 20, G.z0 + 20, G.x1 - 20, G.z1 - 20];
  for (let k = 0; k < 520; k++) {
    const cx = r.range(ax0, ax1), cz = r.range(az0, az1), f = G.in[node(cx, cz)];
    if (f < 0.3 || roadD(cx, cz) < 2.6 || waterD(cx, cz) < HW + 1.5) continue;
    for (let i = 0, n = r.int(3, 9), sp = r.range(0.5, 1.7); i < n; i++) {
      const x = cx + r.range(-sp, sp), z = cz + r.range(-sp, sp), s = r.range(0.03, 0.09) * (i ? 1 : 1.7);
      small[r.int(0, 2)].push([x, ground(x, z) + s * 0.1, z, [s * r.range(0.8, 1.4), s * r.range(0.6, 1), s], r.range(0, 6.28), tone(), 0.4]);
    }
  }
  for (let k = 0; k < 2600; k++) {                                               // grit and pebbles trodden into the road itself
    const x = r.range(ax0, ax1), z = r.range(az0, az1); if (G.in[node(x, z)] < 0.3 || roadD(x, z) > 7 || waterD(x, z) < HW + 1.5) continue;
    const s = r.range(0.012, 0.04); small[r.int(0, 2)].push([x, ground(x, z), z, [s * r.range(0.8, 1.4), s * 0.7, s], r.range(0, 6.28), tone(), 0.4]);
  }
  small.forEach((l, k) => scatter(root, 'rubble', [rockGeometry(k * 3 + 6, MAT.rock), null], l, { hide: 46, cast: false }));
}

// ---------------------------------------------------------------- cliffs
/** The engine's per-voxel grain: not wanted on natural surfaces (nature.js gives them their texture). */
export function voxelGrain(mat) { return mat; }

/** One rock surface over the column tops (a vertex every metre, rockAt), its faces pushed sideways into buttresses and
 *  gullies; the def's strata palette as vertex tone (a touch of dark bands and foot AO), rock and ledge grass by
 *  nature.js. */
function cliffs() {
  const P = { rock: 0x735a50, dark: 0x4a3a37, ...T.cliff }, ROCK = new THREE.Color(P.rock), DARK = new THREE.Color(P.dark), c = new THREE.Color();
  const R = 2, nx = (NX - 1) * R + 1, nz = (NZ - 1) * R + 1, st = S / R, id = new Int32Array(nx * nz).fill(-1), H = new Float32Array(nx * nz);
  const pos = [], col = [], idx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) H[i + j * nx] = rockAt(X0 + i * st, Z0 + j * st);
  const vert = (i, j) => {
    const k = i + j * nx;
    if (id[k] >= 0) return id[k];
    const x = X0 + i * st, z = Z0 + j * st, g = ground(x, z), y = Number.isNaN(H[k]) ? g - 0.9 : H[k], up = Math.max(0, y - g), e = Math.min(1, up / 5);
    const rx = (noise3(x * 0.3, y * 0.16, z * 0.3, 11) - 0.5) * 1.5 * e, rz = (noise3(x * 0.3, y * 0.16, z * 0.3, 12) - 0.5) * 1.5 * e;
    pos.push(x + rx, y, z + rz);
    const band = 0.5 + 0.5 * Math.sin(y * 1.3 + noise3(x * 0.1, 0, z * 0.1, 3) * 5);
    c.copy(ROCK).lerp(DARK, band * 0.35).multiplyScalar((0.62 + 0.42 * smooth(0, 3.5, up)) * (0.86 + 0.28 * noise3(x * 0.12, y * 0.12, z * 0.12, 8)));
    col.push(c.r, c.g, c.b);
    return (id[k] = pos.length / 3 - 1);
  };
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const k = i + j * nx;
    if (Number.isNaN(H[k]) && Number.isNaN(H[k + 1]) && Number.isNaN(H[k + nx]) && Number.isNaN(H[k + nx + 1])) continue;
    const a = vert(i, j), b = vert(i, j + 1), d = vert(i + 1, j), e = vert(i + 1, j + 1);
    if (Math.abs(pos[a * 3 + 1] - pos[e * 3 + 1]) < Math.abs(pos[b * 3 + 1] - pos[d * 3 + 1])) idx.push(a, b, e, a, e, d); else idx.push(a, b, d, b, e, d);
  }
  const g = new THREE.BufferGeometry(), n = pos.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(n).fill(MAT.cliff), 1));
  g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  m.receiveShadow = true;
  m.name = 'cliffs';
  return m;
}

/** Broad-leaved forest on the rock tops and the ground beyond the field: scanned trees (world/flora.js), thicker over
 *  def.terrain.pines [z0, z1], with shrubs under them. */
function forest(root) {
  const a = [], b = [], c = [], u = [], w = [], [pz0, pz1] = T.pines || [G.z0, G.z1], leaf = new THREE.Color(T.leaf ?? 0xffffff), r = makeRng(77);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = i + j * NX, t = TOP[k], x = X0 + i * S + (hash01(i, j, 24) - 0.5) * 1.6, z = Z0 + j * S + (hash01(i, j, 25) - 0.5) * 1.6, rockTop = !Number.isNaN(t) && t - G.h[k] > 3;
    if (!rockTop) continue;
    const q = hash01(i, j, 23), n = noise2(x * 0.06, z * 0.06, 31), y = topAt(x, z), sh = leaf.clone().multiplyScalar(0.95 + 0.5 * hash01(i, j, 8)); sh.r *= 0.88 + 0.3 * hash01(i, j, 9); sh.b *= 0.72; sh.g *= 1.08;
    if (q < 0.05 + 0.13 * smooth(0.35, 0.7, n) + 0.04 * smooth(pz0, pz1, z)) { const w = hash01(i, j, 27), k = w < 0.62 ? 0 : w < 0.86 ? 1 : 2; [a, b, c][k].push([x, y - 0.3, z, [1.5, 2.1, 0.42][k] * (0.8 + hash01(i, j, 26) * 0.75), hash01(i, j, 3) * 6.28, sh, 0.06]); }
    else if (q > 0.62 && q < 0.72) w.push([x, y - 0.1, z, r.range(0.7, 1.3), r.range(0, 6.28), new THREE.Color(0.95, 1.1, 0.8).multiply(leaf).multiplyScalar(r.range(0.7, 1.1))]);
    else if (q > 0.72) u.push([x, y - 0.15, z, r.range(1.1, 2.6), r.range(0, 6.28), new THREE.Color(0.55, 0.68, 0.4).multiply(leaf).multiplyScalar(r.range(0.7, 1.15))]);
  }
  scatter(root, 'pines', [treeGeometry('small', 0), treeGeometry('small', 1)], a); scatter(root, 'pines', [treeGeometry('isle', 0), treeGeometry('isle', 1)], b); scatter(root, 'pines', [treeGeometry('jaca', 0), treeGeometry('jaca', 1)], c);
  const s = shrubGeometry(); scatter(root, 'shrubs', [s, s], u, { hide: 170 }); const f = shrubGeometry('fern'); scatter(root, 'shrubs', [f, f], w, { hide: 70, cast: false });
}

// ---------------------------------------------------------------- distant mountains
// periodic 1D value noise around the horizon ring
function ringNoise(n, seed) {
  const r = makeRng(seed), vals = Array.from({ length: n }, () => r.next());
  return (a) => {
    const f = ((a / (Math.PI * 2)) % 1 + 1) % 1 * n, i = Math.floor(f), t = f - i, u = t * t * (3 - 2 * t);
    return vals[i % n] * (1 - u) + vals[(i + 1) % n] * u;
  };
}

/**
 * Three rings of mountains round the middle of the grid (MX, MZ), smooth eroded sheets with baked light and
 * haze so they need no fog and blend into the sky at their base. Peaks stay low in angle (≈ 2-7°) so the gameplay
 * camera still sees sky above them — except a named peak on the first ring (def.terrain.mountains { peakA: bearing,
 * peak: m }; 定軍山: Dingjun's own, straight up the valley just right of the sunset saddle — the dark shoulder every
 * zone looks toward, the summit's backdrop). A saddle always opens where the sun sets (SUN_AZ).
 * Blue-leaning mauve: the post grade warms them onto the concept's #7e7384–#898197.
 */
function mountains() {
  const MX = (G.x0 + G.x1) / 2, MZ = (G.z0 + G.z1) / 2, { peakA: PEAK_A = 0, peak = 0 } = T.mountains || {};
  const layers = [
    { r: 330, lo: 8, hi: 46, col: 0x3c4a3a, haze: 0.24, seed: 3, peak },
    { r: 480, lo: 16, hi: 64, col: 0x47564f, haze: 0.42, seed: 7, peak: 0 },
    { r: 680, lo: 30, hi: 112, col: 0x5a687a, haze: 0.6, seed: 13, peak: 0 },
  ];
  const pos = [], cols = [], ix = [];
  const L = new THREE.Vector3(SUN_DIR.x, 0.6, SUN_DIR.z).normalize();   // the low sun: north faces backlit
  const tmpC = new THREE.Color(), hz = new THREE.Color(), base = new THREE.Color(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
  for (const ly of layers) {
    const n1 = ringNoise(11, ly.seed), n2 = ringNoise(29, ly.seed + 1), n3 = ringNoise(83, ly.seed + 2), n4 = ringNoise(190, ly.seed + 3);
    const ridge = (a) => {
      const v = n1(a) * 0.5 + n2(a) * 0.3 + n3(a) * 0.14 + n4(a) * 0.06;
      const da = wrap(a - SUN_AZ), dp = wrap(a - PEAK_A);                  // a saddle where the sun sets: the disc stays clear
      return (ly.lo + (ly.hi - ly.lo) * Math.pow(Math.max(0, v - 0.18) / 0.82, 1.7)) * (1 - 0.8 * Math.exp(-((da / 0.2) ** 2))) + ly.peak * Math.exp(-((dp / 0.09) ** 2)) * (0.85 + 0.3 * n4(a));
    };
    // radial profile rows: [radius offset, height fraction, jitter]
    const rows = [[-70, -0.1, 0], [-34, 0.42, 0.18], [0, 1, 0], [40, 0.66, 0.2], [110, 0.15, 0]];
    // a smooth sheet round the ring: height and radius eroded by noise (spurs and gullies), light and haze baked per vertex
    const A = ly.r < 400 ? 1280 : 840, base0 = pos.length / 3, RW = 20, memo = [], rowAt = (t) => { const f = t * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(f)), u = f - i; return [0, 1].map((q) => rows[i][q] * (1 - u) + rows[i + 1][q] * u); };
    const vtx = (k, ri) => (memo[(k % A) * (RW + 1) + ri] ||= at(k, ri)), at = (k, ri) => {
      const a = ((k % A) / A) * Math.PI * 2, [dr, fh] = rowAt(ri / RW), q = noise3(Math.sin(a) * 26, ri * 0.4, Math.cos(a) * 26, ly.seed) - 0.5, q2 = noise3(Math.sin(a) * 70, ri * 0.8, Math.cos(a) * 70, ly.seed + 1) - 0.5, tree = (noise3(Math.sin(a) * ly.r * 0.3, ri * 2, Math.cos(a) * ly.r * 0.3, 5) - 0.4) * 3.4;
      const rr = ly.r + dr + q * 34 + q2 * 14, body = Math.sin(Math.PI * Math.min(1, Math.max(0, fh)));
      return [MX + Math.sin(a) * rr, ridge(a) * fh + (q * 0.62 + q2 * 0.42) * ly.hi * 0.5 * body + tree * Math.min(1, Math.max(0, fh) * 3), MZ + Math.cos(a) * rr];
    };
    base.set(ly.col);
    for (let k = 0; k <= A; k++) for (let ri = 0; ri <= RW; ri++) {
      const v = vtx(k, ri), l = vtx(k + A - 1, ri), r = vtx(k + 1, ri), d = vtx(k, Math.max(0, ri - 1)), t = vtx(k, Math.min(RW, ri + 1));
      e1.set(r[0] - l[0], r[1] - l[1], r[2] - l[2]); e2.set(t[0] - d[0], t[1] - d[1], t[2] - d[2]);
      n.crossVectors(e2, e1).normalize(); if (n.y < 0) n.negate();
      const lit = 0.5 + 0.9 * Math.max(0, n.dot(L)), hf = Math.max(0, Math.min(1, v[1] / ly.hi));
      tmpC.copy(base).multiplyScalar(lit * (0.9 + hf * 0.25));
      hazeColor(e1.set(v[0] - MX, v[1], v[2] - MZ).normalize(), hz);
      tmpC.lerp(hz, Math.min(1, ly.haze + (1 - hf) * 0.22));
      pos.push(...v); cols.push(tmpC.r, tmpC.g, tmpC.b);
      if (k < A && ri < RW) { const a0 = base0 + k * (RW + 1) + ri, b0 = a0 + RW + 1; ix.push(a0, b0, b0 + 1, a0, b0 + 1, a0 + 1); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(ix);
  geo.computeBoundingSphere();
  const mm = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  mm.onBeforeCompile = (sh) => {                                              // wooded slopes: gullies, spurs and tree crowns lit by the sun, softer in the farther haze
    Object.assign(sh.uniforms, { tNoi: SURF.tNoi, uL: { value: L }, uMid: { value: new THREE.Vector2(MX, MZ) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMp = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vMp; uniform sampler2D tNoi; uniform vec3 uL; uniform vec2 uMid;
      float mN(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return textureLod(tNoi, (i + f + 0.5) / 256.0, 0.0).r; }
      float mH(vec2 p) { float g = mN(vec2(p.x * 0.045 + mN(p * 0.02) * 1.5, p.y * 0.012)); return -abs(g - 0.5) * 26.0 + mN(p * 0.13 + 5.0) * 3.4 + mN(p * 0.36 + 9.0) * 1.7 + mN(p * 0.8) * 0.7; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 rel = vMp.xz - uMid; float R = length(rel), an = atan(rel.x, rel.y); vec2 p = vec2(an * R, vMp.y * 1.2 + R * 0.6), e = vec2(1.1, 0.0);
      float h0 = mH(p); vec2 g = vec2(mH(p + e.xy) - h0, mH(p + e.yx) - h0) / e.x; vec3 tn = vec3(cos(an), 0.0, -sin(an));
      float sh = 0.72 + 0.5 * clamp(-g.x * dot(uL, tn) - g.y * 0.7, -1.0, 1.0) + 0.014 * h0 + 0.26 * mN(p * 0.55 + 3.0); float far = smoothstep(300.0, 700.0, R);
      diffuseColor.rgb *= mix(vec3(1.0), sh * mix(vec3(0.86, 1.0, 0.78), vec3(1.12, 1.04, 0.86), mN(p * 0.07 + 30.0)), mix(0.95, 0.4, far));`);
  };
  const m = new THREE.Mesh(geo, mm);
  m.renderOrder = -0.5;
  return m;
}

/** The loaded map's terrain (map.js loadMap(def) first) into `root`. Scorched ground: under def.fires (burning wrecks
 *  [x, z, scale]), def.terrain.scorch.n random marks over its area [x0, z0, x1, z1], and its fixed spots [x, z, s]. */
export function buildTerrain(root, def) {
  G = TERRAIN; ({ x0: X0, z0: Z0, step: S, nx: NX, nz: NZ } = G); T = def.terrain || {}; HW = WATER ? WATER.hw : 0;
  fillRoad(); columns(def.pieces);
  const r = makeRng(61), scorch = (def.fires || []).map(([x, z, s]) => [x, z, s]), sc = T.scorch || {};
  const [sx0, sz0, sx1, sz1] = sc.area || [G.x0, G.z0, G.x1, G.z1];
  for (let i = 0; i < (sc.n || 0); i++) scorch.push([r.range(sx0, sx1), r.range(sz0, sz1), r.range(0.5, 0.9)]);
  scorch.push(...(sc.spots || []));
  { const d = new THREE.Vector3(...(def.light?.dir || [0.5, 0.58, 0.64])).normalize(); SUN3.set(d.x, -d.z, d.y); }
  clearFlora(); FIELDS.rects.length = FIELDS.water.length = FIELDS.dikes.length = 0;
  root.add(groundMesh(scorch), cliffs(), mountains());
  forest(root); boulders(root);
}
