// Trees, shrubs, grass and boulders from scanned plants (tools/flora_bake.html → flora_pack.py; Poly Haven, CC0). A tree is
// its own simplified trunk under 120-150 crossed leaf cards: photographs of whole leaves on their twigs (tex/flora: colour +
// normal), placed where the model's leaf clusters are, dark inside the crown, lit through from behind (nature.js LEAF_GLSL). Grass is strips of real blades (tex/grass).
//   treeGeometry(kind, lod)   'small' (a broad-leaved forest tree) | 'isle' (an old gnarled one) | 'jaca' (a tall feathery one);
//                             lod 1: a light stand-in
//   leafCards(E, …)           crowns for core/voxel.js clumps and viet.js trees
//   scatter(root, kind, list) instanced trees in ground cells that swap to lod 1 with distance
//   meadow(root, …)           grass, ferns and weeds round the fight
import * as THREE from 'three';
import { hash01 } from 'engine/core/rng.js';
import DATA from './flora.data.js';
import { MAT, WIND, CUT_GLSL, LEAF_GLSL, patchNatural, grassTex, toView } from './nature.js';

const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;
const geo = (g) => (g.pos ? g : Object.assign(g, { pos: Float32Array.from(new Int16Array(bytes(g.p)), (v) => v * g.k), nor: Float32Array.from(new Int8Array(bytes(g.n)), (v) => v / 127), idx: new Uint16Array(bytes(g.i)) }));
/** tex/flora: 8 × 4 tiles; row and number of pictures per leaf kind. */
export const TILES = { small: [0, 8], isle: [1, 8], jaca: [2, 8], shrub: [3, 4] }, SINGLE = { fern: 4, weed: 5, bush: 6 };
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** Emitter for plain arrays (same layout as core/voxel.js geometry). */
function bag() { return { pos: [], nor: [], col: [], uv: [], mat: [], idx: [] }; }
const seal = (b, cut = true) => {
  const g = new THREE.BufferGeometry(), f = (k, a, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  f('position', b.pos, 3); f('normal', b.nor, 3); f('color', b.col, 3); f('uv', b.uv, 2); f('aMat', b.mat, 1); g.setIndex(b.idx); g.userData.cut = cut; g.computeBoundingSphere(); return g;
};
/** One leaf card: centre c, half axes a (right) and u (up), crown normal n, tile (tx, ty), brightness k. */
export function card(b, c, a, u, n, tx, ty, k = 1, tint = [1, 1, 1], flip = 1) {
  const o = b.pos.length / 3, e = 0.002;
  for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    b.pos.push(c.x + a.x * s + u.x * t, c.y + a.y * s + u.y * t, c.z + a.z * s + u.z * t); b.nor.push(n.x, n.y, n.z);
    const q = k * (0.86 + 0.14 * t); b.col.push(tint[0] * q, tint[1] * q, tint[2] * q); b.uv.push(tx * 0.125 + (s * flip > 0 ? 0.125 - e : e), 1 - ty * 0.25 - (t > 0 ? e : 0.25 - e)); b.mat.push(MAT.crown);
  }
  b.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
}
/** Two crossed cards of `kind` leaves, radius r, facing d; rnd(k) → 0..1. */
export function spray(b, c, d, r, n, kind, rnd, k = 1, tint) {
  const up = Math.abs(d.y) > 0.92 ? V3(1, 0, 0) : V3(0, 1, 0), R = V3(0, 0, 0).crossVectors(up, d).normalize(), Q = V3(0, 0, 0).crossVectors(d, R).normalize(), roll = (rnd(1) - 0.5) * 0.9, [ty, tn] = TILES[kind];
  const A = R.clone().multiplyScalar(Math.cos(roll)).addScaledVector(Q, Math.sin(roll)).multiplyScalar(r), B = Q.clone().multiplyScalar(Math.cos(roll)).addScaledVector(R, -Math.sin(roll)).multiplyScalar(r);
  card(b, c, A, B, n, Math.floor(rnd(2) * (tn - 0.01)), ty, k, tint, rnd(3) < 0.5 ? 1 : -1);
  const A2 = d.clone().multiplyScalar(r * 0.95); card(b, c, A2, B, n, Math.floor(rnd(4) * (tn - 0.01)), ty, k * 0.94, tint, rnd(5) < 0.5 ? 1 : -1);
}

const trees = {};
/** Unit-height-as-scanned geometry: small ≈ 4.5 m, isle ≈ 3.4 m, jaca ≈ 19 m tall. */
export function treeGeometry(kind, lod = 0) {
  const key = kind + lod; if (trees[key]) return trees[key];
  const D = DATA[kind], b = bag(), w = geo(D.wood[lod]), n = w.pos.length / 3, H = { small: 4.5, isle: 3.4, jaca: 19 }[kind];
  for (let i = 0; i < n; i++) { b.pos.push(w.pos[i * 3], w.pos[i * 3 + 1], w.pos[i * 3 + 2]); b.nor.push(w.nor[i * 3], w.nor[i * 3 + 1], w.nor[i * 3 + 2]); const t = 0.55 + 0.45 * Math.min(1, w.pos[i * 3 + 1] / 0.18 / H); b.col.push(0.21 * t, 0.17 * t, 0.12 * t); b.uv.push(0, 0); b.mat.push(MAT.trunk); }
  b.idx.push(...w.idx);
  const P = D.cl.map((c) => V3(c[0], c[1], c[2])), mid = P.reduce((a, p) => a.addScaledVector(p, 1 / P.length), V3(0, 0, 0)), v = V3(0, 0, 0);
  D.cl.forEach((c, i) => {
    if (lod && i % 3) return;
    const p = P[i], d = V3(c[4], c[5], c[6]), out = p.clone().sub(mid), nn = V3(out.x, out.y * 1.3 + 0.12 * H, out.z).normalize();
    let sky = 0, tot = 0; P.forEach((q, j) => { if (j === i) return; const l = v.copy(q).sub(p).length(), k = Math.exp(-l / (0.11 * H)); tot += k; sky += k * Math.max(0, (v.dot(nn) * 0.6 + v.y * 0.4) / l); });   // leaves between this branch and the open sky
    const ao = 1.12 - 0.72 * Math.min(1, sky / Math.max(tot, 1) * 2.1);
    spray(b, p, d, c[3] * (lod ? 1.75 : 1.12), nn, kind, (k) => hash01(i, k, 7), ao * (0.92 + 0.16 * hash01(i, 9, 7)));
  });
  return (trees[key] = seal(b));
}

/** Undergrowth from crossed photographs of a whole plant, ≈ 1 m tall, base at y 0: 'shrub' | 'fern' | 'weed' | 'bush'. */
const plants = {};
export function shrubGeometry(kind = 'shrub') {
  if (plants[kind]) return plants[kind];
  const b = bag(), low = kind === 'fern' || kind === 'weed', n = kind === 'shrub' ? 4 : 3;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI + 0.3, r = low ? 0.8 : 0.62, tx = kind === 'shrub' ? i : kind === 'bush' ? 6 + (i & 1) : SINGLE[kind], h = low ? r : 0.6;
    card(b, V3(Math.cos(a) * 0.07, low ? h : 0.52, Math.sin(a) * 0.07), V3(Math.cos(a) * r, 0, Math.sin(a) * r), V3(Math.sin(a) * 0.12, h, -Math.cos(a) * 0.12), V3(-Math.sin(a) * 0.35, 0.9, Math.cos(a) * 0.35).normalize(), tx, 3, 0.95);
  }
  return (plants[kind] = seal(b));
}
/** Boulder k (0..12): a scanned rock, ≈ 2 m across, surface MAT.cliff. */
export function rockGeometry(k, m = MAT.cliff) {
  const w = geo(DATA.rocks[k % DATA.rocks.length]), n = w.pos.length / 3, g = new THREE.BufferGeometry(), col = new Float32Array(n * 3).fill(1);
  g.setAttribute('position', new THREE.BufferAttribute(w.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(w.nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); g.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(n).fill(m), 1)); g.setIndex(new THREE.BufferAttribute(w.idx, 1)); g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- placing
const CELL = 36, LODS = [];
/** Forget the last map's cells (buildTerrain). */
export const clearFlora = () => { LODS.length = 0; };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
/** Instances of geometry pair [near, far] in ground cells. list: [x, y, z, scale, yaw, tint?, tilt?]. o: { dist: swap distance,
 *  far: hide beyond, cast } */
export function scatter(root, name, [near, far], list, { dist = 48, hide = 1e9, cast = true, mat } = {}) {
  const by = new Map(); for (const s of list) { const k = Math.floor(s[0] / CELL) + ',' + Math.floor(s[2] / CELL); (by.get(k) || by.set(k, []).get(k)).push(s); }
  mat ||= patchNatural(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  for (const l of by.values()) {
    const make = (g) => {
      const m = new THREE.InstancedMesh(g, mat, l.length);
      l.forEach(([x, y, z, s, yaw, tint = 0xffffff, tilt = 0], i) => { m.setMatrixAt(i, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(tilt * Math.sin(yaw * 7), yaw, tilt * Math.cos(yaw * 5))), Array.isArray(s) ? _s.set(...s) : _s.set(s, s, s))); m.setColorAt(i, _c.set(tint)); });
      m.castShadow = cast; m.receiveShadow = true; m.name = name; m.userData.shared = true; m.computeBoundingSphere(); root.add(m); return m;
    };
    const a = make(near), b = far && far !== near ? make(far) : null; if (b) b.visible = false;
    LODS.push({ a, b, x: a.boundingSphere.center.x, z: a.boundingSphere.center.z, r: a.boundingSphere.radius, dist, hide });
  }
}
/** Swap levels by distance from the focus (world.js, every frame). */
export function floraLod(x, z) {
  for (const l of LODS) { const d = Math.max(0, Math.hypot(l.x - x, l.z - z) - l.r * 0.6), nearBy = d < l.dist, on = d < l.hide; l.a.visible = on && (nearBy || !l.b); if (l.b) l.b.visible = on && !nearBy; }
}

/** Grass strips: three crossed bent quads, uv over one tile; aTile picks it per instance. */
function stripGeometry() {
  const pos = [], uv = [], idx = [];
  for (let q = 0; q < 3; q++) { const a = q * Math.PI / 3 + 0.2, c = Math.cos(a), s = Math.sin(a), o = pos.length / 3; for (let j = 0; j <= 2; j++) for (const i of [-1, 1]) { const t = j / 2, bend = 0.3 * t * t * (q % 2 ? 1 : -1); pos.push(c * i * 0.5 - s * bend, t, s * i * 0.5 + c * bend); uv.push((i + 1) / 2, t); } for (let j = 0; j < 2; j++) idx.push(o + j * 2, o + j * 2 + 1, o + j * 2 + 3, o + j * 2, o + j * 2 + 3, o + j * 2 + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}
/** Blades over the ground: list [x, y, z, width, height, yaw, tile (0 green, 1 dry, 2 rice, 3 green), tint]; soil: the turf
 *  colour their feet sink into. */
export function meadow(root, list, soil, reach = 52) {
  const base = stripGeometry(), by = new Map(), C = 20;
  for (const s of list) { const k = Math.floor(s[0] / C) + ',' + Math.floor(s[2] / C); (by.get(k) || by.set(k, []).get(k)).push(s); }
  const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85, alphaToCoverage: true });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { tG: grassTex, uWindT: WIND, uSoil: { value: new THREE.Color(soil) }, uReach: { value: reach } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTile; uniform float uWindT, uReach; varying vec2 vG, vT; varying float vR;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 gp = instanceMatrix[3].xyz; float gd = distance(gp, cameraPosition), rk = fract(sin(dot(gp.xz, vec2(12.9898, 78.233))) * 43758.5453);
        // thins out with distance, strip by strip, each shrinking into the turf
        transformed *= 1.0 - smoothstep(0.55 + 0.35 * rk, 0.65 + 0.35 * rk, gd / uReach);
        vT = vec2(mod(aTile, 2.0) * 0.5, aTile < 1.5 ? 0.5 : 0.0); vG = vec2(uv.x * 0.496 + 0.002, uv.y * 0.494 + 0.003); vR = rk;
        float gw = sin(uWindT * 1.6 + gp.x * 0.23 + gp.z * 0.17) * 0.55 + sin(uWindT * 3.7 + gp.x * 0.9 + gp.z * 0.6) * 0.25 + 0.3;
        transformed.xz += vec2(0.8, 0.5) * gw * 0.13 * uv.y * uv.y;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tG; uniform vec3 uSoil; varying vec2 vG, vT; varying float vR; ${CUT_GLSL}`).replace('#include <lights_physical_pars_fragment>', LEAF_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float up = vG.y * 2.0, ex = abs(vG.x * 4.0 - 1.0), rt = fract(sin(floor(vG.x * 130.0) * 12.9898 + vR * 40.0) * 43758.5453);
        vec4 g = texture2D(tG, vG + vT); g.a *= smoothstep(0.0, 0.14, up - 0.1 * rt - 0.22 * smoothstep(0.35, 1.0, ex));   // feet: single blades, never a cut edge
        diffuseColor.a = cutA(g.a, vG, 1500.0); if (diffuseColor.a < 0.02) discard;
        vec3 bl = g.rgb * mix(vec3(0.85, 0.95, 0.7), vec3(1.25, 1.12, 0.85), vR); bl = mix(bl, uSoil * dot(g.rgb, vec3(0.33)) * 9.0 * mix(vec3(0.9, 1.0, 0.8), vec3(1.25, 1.1, 0.9), vR), 0.55);
        gThin = 0.9 * smoothstep(0.1, 0.7, up); diffuseColor.rgb *= mix(uSoil * 0.8, bl, smoothstep(0.05, 0.45, up)) * (0.72 + 0.34 * smoothstep(0.0, 0.7, up));`)
      .replace('#include <normal_fragment_maps>', `normal = ${toView('normalize(vec3((vR - 0.5) * 0.5, 1.0, (fract(vR * 7.0) - 0.5) * 0.5))')};`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= 0.3; material.specularColorBlended *= 0.3; material.specularF90 = 0.12;');
  };
  for (const l of by.values()) {
    const g = base.clone(); g.setAttribute('aTile', new THREE.InstancedBufferAttribute(Float32Array.from(l, (s) => s[6]), 1));
    const m = new THREE.InstancedMesh(g, mat, l.length);
    l.forEach(([x, y, z, w, h, yaw, , tint = 0xffffff], i) => { m.setMatrixAt(i, _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, yaw, 0)), _s.set(w, h, w))); m.setColorAt(i, _c.set(tint)); });
    m.receiveShadow = true; m.name = 'grass'; m.computeBoundingSphere(); root.add(m);
    LODS.push({ a: m, b: null, x: m.boundingSphere.center.x, z: m.boundingSphere.center.z, r: m.boundingSphere.radius, dist: 1e9, hide: reach });
  }
}
