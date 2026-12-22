// Overlay of src/world/terrain.js: the same map grid, masks and prop placement (columns, topAt, paving, grass, rubble…),
// drawn as natural ground: photographic dirt / grass / flagstones blended by height, cliffs as one displaced rock surface
// with grass on its ledges instead of 2 m steps, real grass tufts, rounded boulders and stones, leafy trees on the
// heights and smooth eroded mountains. Exports = the engine's.
import * as THREE from 'three';
import { makeRng, hash01 } from 'engine/core/rng.js';
import { boxesGeometry, noise3 } from '../core/voxel.js';
import { TEX, MAT, BUMP_GLSL } from './nature.js';
import { hazeColor, SUN_DIR, SUN_AZ, NOISE_GLSL } from 'engine/world/sky.js';
import { TERRAIN, WATER, waterD, ground, noise2, smooth, routeDist, onProp, node } from 'engine/world/map.js';
import { wrap } from 'engine/crowd/crowd.js';

// the map being built (buildTerrain sets these first): grid, def.terrain, water half width (0: dry), column tops
let G, X0, Z0, S, NX, NZ, T, HW, TOP;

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
  let m = noise2(x * 0.07, z * 0.07, 5) * 1.3 - 0.62 - 1.2 * smooth(4, 9, routeDist(x, z));
  if (T.pave) m += T.pave(x, z);                                             // squares, courtyards, parade grounds
  const hole = noise2(x * 0.15, z * 0.15, 8);                                // broken patches of bare dust
  return m - Math.max(0, Math.min(1, (hole - 0.5) / 0.14)) * 1.0;
}
const roadTerm = (d) => 1.25 * Math.max(0, 1 - d / 3.4);
/** Paving mask 0..1: 1 = paved road / plaza, 0 = packed dirt. */
function paveMask(x, z) { return Math.max(0, Math.min(1, paveBase(x, z) + roadTerm(routeDist(x, z)))); }

/**
 * Dry golden-olive grass mask 0..1 on the open ground: gone on the road and the paving, trampled into patches where
 * the fight runs, lush on the water's banks, bare where def.terrain.bare says (定軍山: the Wei camp). Also seeds the
 * grass tufts.
 */
function grassAt(x, z) {
  const inside = G.in[node(x, z)] ?? -9;
  let g = smooth(0.2, 0.52, noise2(x * 0.05 + 13, z * 0.05 - 7, 41));
  g *= smooth(2.5, 7.5, routeDist(x, z)) * (1 - paveMask(x, z));
  if (inside > 5) g *= 0.5 + 0.5 * smooth(0.42, 0.7, noise2(x * 0.11, z * 0.11, 43));   // trampled where the fight runs
  const dz = waterD(x, z);
  g = Math.max(g, (1 - smooth(HW + 3.5, HW + 10.5, dz)) * smooth(HW - 0.1, HW + 1.7, dz));   // lush banks, not in the water
  if (T.bare?.(x, z)) g *= 0.15;                                                // beaten earth (camps)
  return g;
}

/** Ground splat over the vertex tone (drifts, AO, scorch, damp banks): packed dirt sampled at two scales so no tile
 *  repeats, wild grass blended in by aGrass along the blades' own height, and flagstone paving (aPave = [plaza / noise
 *  mask, road distance]) whose stones sink into the dirt at the edges. Relief from the images' own light and dark. */
function splatMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  m.onBeforeCompile = (sh) => {
    for (const k of ['dirt', 'grass', 'pave']) sh.uniforms['tN' + k] = { value: TEX[k] };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGrass; attribute vec2 aPave; varying float vGrass; varying vec2 vGw; varying vec2 vPave;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrass = aGrass; vGw = position.xz; vPave = aPave;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D tNdirt, tNgrass, tNpave; varying float vGrass; varying vec2 vGw; varying vec2 vPave; vec3 nW;
      const vec3 L3 = vec3(0.3, 0.55, 0.15);
      ${NOISE_GLSL} ${BUMP_GLSL}
      // relief (m): dirt, grass and stones in the proportions nW worked out below
      float gHgt(vec2 q) { return dot(texture2D(tNdirt, q / 3.6).rgb, L3) * 0.045 * nW.x + dot(texture2D(tNgrass, q / 2.9).rgb, L3) * 0.13 * nW.y + smoothstep(0.1, 0.22, dot(texture2D(tNpave, q / 3.4).rgb, L3)) * 0.03 * nW.z; }`)
      .replace('#include <color_fragment>', `
        vec3 tone = vColor.rgb;
        float mN = dwNoise(vGw / 29.0) * 0.6 + dwNoise(vGw / 9.1 + 11.0) * 0.4;
        vec2 rot = mat2(0.8, 0.6, -0.6, 0.8) * vGw;
        // dirt: two rotated scales mixed by noise
        vec3 dA = texture2D(tNdirt, vGw / 3.6).rgb, dB = texture2D(tNdirt, rot / 9.7).rgb;
        vec3 dirt = mix(dA, dB, 0.25 + 0.4 * dwNoise(vGw / 5.3 + 2.0)) * mix(vec3(0.5, 0.52, 0.56), vec3(0.74, 0.7, 0.62), smoothstep(0.32, 0.68, mN));
        dirt = mix(vec3(dot(dirt, L3)), dirt, 0.72);                              // less rust: the maps' own suns add the warmth
        // grass
        vec3 gA = texture2D(tNgrass, vGw / 2.9).rgb, gB = texture2D(tNgrass, rot / 7.9).rgb;
        float gH = dot(gA, L3) / 0.158, gN = dwNoise(vGw * 0.9) * 0.6 + dwNoise(vGw * 3.7) * 0.4;
        float gm = smoothstep(0.34, 0.6, vGrass + (gN - 0.5) * 0.5 + (gH - 1.0) * 0.12);
        vec3 grass = mix(gA, gB, 0.4) * mix(vec3(0.8, 0.95, 0.75), vec3(1.25, 1.12, 0.85), smoothstep(0.3, 0.7, dwNoise(vGw / 17.0 + 4.0)));
        diffuseColor.rgb = mix(dirt, grass, gm); nW = vec3(1.0 - gm, gm, 0.0);
        // paving: a connected noisy boundary, single stones showing through the sand along it
        float pRd = vPave.y, pM = vPave.x + 1.25 * max(0.0, 1.0 - pRd / 3.4);
        if (pM > 0.12) {
          vec2 pu = vGw / 3.4;
          vec3 pA = texture2D(tNpave, pu).rgb; float pH = dot(pA, L3) / 0.203;
          float pe = pM + (dwNoise(vGw * 0.45 + 3.1) - 0.5) * 0.5;
          float present = smoothstep(0.36, 0.72, pe + (pH - 1.0) * 0.16);
          vec3 st = pA * mix(0.72, 1.02, dwNoise(vGw * 0.33 + 8.0)) * mix(vec3(1.0), dA / vec3(0.3857, 0.274, 0.182), 0.35);
          st *= 1.0 + 0.12 * (1.0 - smoothstep(0.3, 1.5, pRd)) - 0.2 * (1.0 - smoothstep(0.07, 0.3, abs(pRd - 1.0)));   // worn crown, cart ruts
          diffuseColor.rgb = mix(diffuseColor.rgb, st, present); nW = mix(nW, vec3(0.0, 0.0, 1.0), present);
        }
        diffuseColor.rgb *= tone;`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= 0.3; material.specularColorBlended *= 0.3;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (vViewPosition.z < 40.0) {
          vec2 uX = dFdx(vGw), uY = dFdy(vGw); float h0 = gHgt(vGw);
          normal = nBump(-vViewPosition, normal, (vec2(gHgt(vGw + uX), gHgt(vGw + uY)) - h0) * (1.0 - smoothstep(14.0, 40.0, vViewPosition.z)));
        }`);
  };
  return m;
}

function groundMesh(scorch) {
  const out = new THREE.Group();
  const W = (NX - 1) * S, D = (NZ - 1) * S;
  const geo = new THREE.PlaneGeometry(W, D, NX - 1, NZ - 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(X0 + W / 2, 0, Z0 + D / 2);
  const p = geo.attributes.position, col = new Float32Array(p.count * 3), gr = new Float32Array(p.count), pv = new Float32Array(p.count * 2);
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
    const h = G.h[k], t = TOP[k];
    p.setY(v, Number.isNaN(t) ? h : Math.min(h, t) - 0.35);                  // under a rock column: tucked below its top
    const dust = noise2(x * 0.045 + 40, z * 0.045, 9);
    let kk = 1.04 + (dust - 0.5) * 0.85;                                       // broad dust drifts vs darker trampled earth
    let sc = 0;
    for (const [sx, sz, ss] of scorch) sc = Math.max(sc, Math.exp(-((x - sx) ** 2 + (z - sz) ** 2) / (9 * ss * ss)));
    kk *= 1 - 0.55 * sc;                                                       // scorched earth
    const wet = 1 - smooth(HW + 0.5, HW + 6.5, waterD(x, z));                // damp dark banks
    kk *= 1 - 0.3 * wet;
    kk *= 1 - 0.1 * (1 - smooth(0, 4.5, routeDist(x, z)));                    // the road: worn darker by the march
    kk *= 1 - 0.09 * Math.min(4, nearRock(i, j));                              // contact shadow at the cliff foot
    const rock = smooth(1, 6, T.rock ? T.rock(h, x, z) : h) * (1 - smooth(-6, -1, G.in[k]) * 0.4);   // high ground: bare, cooler rock dust
    col[v * 3] = kk * (1.03 - 0.1 * wet - 0.08 * rock); col[v * 3 + 1] = kk * (1 - 0.02 * wet); col[v * 3 + 2] = kk * (0.94 + 0.04 * wet + 0.08 * rock);
    gr[v] = grassAt(x, z) * (1 - sc) * (1 - 0.6 * rock);
    pv[v * 2] = paveBase(x, z) - 1.5 * sc; pv[v * 2 + 1] = Math.min(12, routeDist(x, z));   // scorched earth: broken paving
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aGrass', new THREE.BufferAttribute(gr, 1));
  geo.setAttribute('aPave', new THREE.BufferAttribute(pv, 2));
  geo.computeVertexNormals();
  const inner = new THREE.Mesh(geo, splatMaterial());
  inner.receiveShadow = true;
  inner.name = 'ground';
  out.add(inner);
  // the plain beyond the grid: dry grassland (the grass map, dimmed) under the haze
  const og = new THREE.PlaneGeometry(2400, 2400, 8, 8); og.rotateX(-Math.PI / 2);
  const ouv = og.attributes.uv; for (let i = 0; i < ouv.count; i++) ouv.setXY(i, ouv.getX(i) * 267, ouv.getY(i) * 267);
  const outer = new THREE.Mesh(og, new THREE.MeshStandardMaterial({ map: TEX.grass, color: 0xd8d0b4, roughness: 0.97 }));
  outer.position.set((G.x0 + G.x1) / 2, -0.6, (G.z0 + G.z1) / 2);              // under the grid (its rim settles to 0)
  out.add(outer);
  return out;
}

/**
 * Grass tufts (one instanced mesh): two crossed quads with a photographed tuft cut out, rooted where grassAt() is dense,
 * swaying in the valley wind in the vertex shader (GRASS_TIME, advanced by world.js). Normals point up on both faces so
 * they light like the ground they grow from, plus a gold translucency toward the sun. Never on the road or the water;
 * ≤ 0.7 m so nothing hides the fight.
 */
export const GRASS_TIME = { value: 0 };
function tufts() {
  const map = TEX.tuft;
  const q1 = new THREE.PlaneGeometry(1, 1), q2 = new THREE.PlaneGeometry(1, 1);
  q1.translate(0, 0.5, 0); q2.translate(0, 0.5, 0); q2.rotateY(Math.PI / 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([...q1.attributes.position.array, ...q2.attributes.position.array], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([...q1.attributes.uv.array, ...q2.attributes.uv.array], 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 8 }, () => [0, 1, 0]).flat(), 3));
  geo.setIndex([...q1.index.array, ...[...q2.index.array].map((i) => i + 4)]);
  const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.36, side: THREE.DoubleSide, roughness: 0.9 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = GRASS_TIME;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 gp = instanceMatrix[3].xz;
        transformed *= 1.0 - smoothstep(26.0, 42.0, distance(instanceMatrix[3].xyz, cameraPosition));   // far tufts: gone into the splat
        float gw = sin(uTime * 1.9 + gp.x * 0.21 + gp.y * 0.13) * 0.6 + sin(uTime * 3.3 + gp.x * 0.7) * 0.25 + 0.35;
        transformed.xz += vec2(0.75, 0.55) * gw * 0.22 * uv.y * uv.y;`);
    // DoubleSide flips the normal on back faces (faceDirection) → half the cards shaded black. Pin it to the ground's
    // up for both faces, and let backlit blades glow gold toward the low sun (thin-leaf translucency, stronger at the tip)
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform vec3 uSunW;`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float gBack = pow(max(dot(normalize(-vViewPosition), normalize((viewMatrix * vec4(uSunW, 0.0)).xyz)), 0.0), 3.0);
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.5, 0.18) * (0.04 + 0.3 * gBack * vMapUv.y * vMapUv.y);`);
    sh.uniforms.uSunW = { value: SUN_DIR };
  };
  const r = makeRng(404), spots = [];
  for (let n = 0; n < 80000 && spots.length < 12000; n++) {
    const x = r.range(X0 + 4, X0 + (NX - 1) * S - 4), z = r.range(G.z0 + 18, G.z1 - 16);
    const k = node(x, z);
    if (TOP[k] > G.h[k] || G.in[k] < -1.2 || waterD(x, z) < HW + 0.3) continue;   // not in the rock or the water
    const gm = grassAt(x, z);
    if (r.next() > (gm - 0.35) * 2.2) continue;
    spots.push([x, z, gm]);
  }
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), e = new THREE.Euler(), pp = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  const TINTS = [0xe8ecd8, 0xfff2d2, 0xd8e6c4, 0xfff0c8, 0xe6ead0];
  spots.forEach(([x, z, gm], i) => {
    const w = r.range(0.7, 1.25), hgt = r.range(0.5, 0.95) * (0.7 + 0.5 * gm);
    mesh.setMatrixAt(i, m.compose(pp.set(x, ground(x, z) - 0.03, z), qq.setFromEuler(e.set(0, r.range(0, 3.14), 0)), sc.set(w, hgt, w)));
    mesh.setColorAt(i, c.set(TINTS[r.int(0, TINTS.length - 1)]).multiplyScalar(r.range(0.8, 1.05)));
  });
  mesh.receiveShadow = true;
  mesh.name = 'grass';
  return mesh;
}

/** A weathered stone: a sphere of radius r pushed about by noise (amp), its centre at height y; rock surface. */
function stone(detail, r, y, amp, seed = 1) {
  const src = new THREE.IcosahedronGeometry(1, detail).attributes.position, ids = new Map(), pos = [], col = [], idx = [];
  for (let i = 0; i < src.count; i++) {                                     // unindexed sphere → shared vertices (smooth normals)
    const a = src.getX(i), b = src.getY(i), c = src.getZ(i), key = [a, b, c].map((v) => Math.round(v * 1e4)).join();
    if (!ids.has(key)) {
      const k = r * (1 + amp * 2 * (noise3(a * 1.3 + 5, b * 1.3 + 5, c * 1.3 + 5, seed) - 0.5) + amp * 0.7 * (noise3(a * 3.1 + 9, b * 3.1 + 9, c * 3.1 + 9, seed) - 0.5)), t = 0.62 + 0.38 * smooth(-0.8, 0.5, b);
      ids.set(key, pos.length / 3); pos.push(a * k, y + b * k * 0.86, c * k); col.push(t, t, t);
    }
    idx.push(ids.get(key));
  }
  const m = new THREE.BufferGeometry(), n = pos.length / 3;
  m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); m.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); m.setIndex(idx);
  m.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); m.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(n).fill(MAT.rock), 1));
  m.computeVertexNormals();
  return m;
}

/** Boulders at the cliff feet and along the field's edges (base at y 0), seated
 *  on the lowest ground under its footprint and only on open nodes (never on a rock column, so none hangs off a
 *  terrace in front of a cliff face). Only outside the walkable edge. */
function boulders() {
  const r = makeRng(505), list = [];
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = i + j * NX, f = G.in[k];
    if (f > -0.4 || f < -3.5 || !Number.isNaN(TOP[k]) || hash01(i, j, 91) > 0.2 || onProp(X0 + i * S, Z0 + j * S, 2)) continue;
    const x = X0 + i * S + r.range(-0.6, 0.6), z = Z0 + j * S + r.range(-0.6, 0.6);
    if (waterD(x, z) < HW + 1.5) continue;
    list.push([x, z, r.range(0.5, 1.2) * (hash01(i, j, 92) < 0.15 ? 1.7 : 1)]);
  }
  const mesh = new THREE.InstancedMesh(stone(3, 0.62, 0.5, 0.34), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  const COLS = [0x8a8278, 0x7a746a, 0x969084, 0x7f7a6c];
  list.forEach(([x, z, s], i) => {
    const hw = 0.55 * s, y = Math.min(ground(x - hw, z - hw), ground(x + hw, z - hw), ground(x - hw, z + hw), ground(x + hw, z + hw)) - 0.1 * s;
    mesh.setMatrixAt(i, m.compose(p.set(x, y, z), q.setFromAxisAngle(up, r.range(0, 6.28)), sc.set(s * r.range(0.95, 1.3), s * r.range(0.7, 1.0), s * r.range(0.95, 1.2))));
    mesh.setColorAt(i, c.set(COLS[r.int(0, 3)]).multiplyScalar(r.range(0.8, 1.1)));
  });
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.name = 'boulders';
  return mesh;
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

/** Broad-leaved trees on the rock tops (one instanced geometry: forked trunk, five leaf clumps), thicker over
 *  def.terrain.pines [z0, z1]. */
function pines() {
  const spots = [], [pz0, pz1] = T.pines || [G.z0, G.z1];
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = i + j * NX, t = TOP[k];
    if (Number.isNaN(t) || t - G.h[k] < 5 || hash01(i, j, 23) > 0.07 + 0.05 * smooth(pz0, pz1, Z0 + j * S)) continue;
    spots.push([X0 + i * S + (hash01(i, j, 24) - 0.5) * 1.2, t, Z0 + j * S + (hash01(i, j, 25) - 0.5) * 1.2, 0.8 + hash01(i, j, 26) * 0.7]);
  }
  const G1 = 0x3f6a30, tree = boxesGeometry([
    { s: [0.34, 2.8, 0.34], p: [0, 1.3, 0], c: 0x4a3a2c }, { s: [0.2, 0.2, 1.7], p: [0.1, 2.9, 0.6], r: [-0.8, 0.2, 0], c: 0x4a3a2c }, { s: [0.2, 0.2, 1.6], p: [-0.3, 2.9, -0.5], r: [0.8, 0.5, 0], c: 0x4a3a2c },
    { s: [2.7, 1.7, 2.6], p: [0, 4.6, 0], c: G1 }, { s: [2.0, 1.3, 2.0], p: [1.0, 3.7, 0.7], c: 0x3a622c }, { s: [2.0, 1.2, 1.9], p: [-1.0, 3.8, 0.4], c: 0x466f34 }, { s: [1.9, 1.2, 2.0], p: [0.1, 3.6, -1.1], c: 0x3c6430 },
  ]);
  const mesh = new THREE.InstancedMesh(tree, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  spots.forEach(([x, y, z, k], n) => {
    q.setFromEuler(e.set((hash01(n, 4) - 0.5) * 0.12, hash01(n, 3) * 6.28, (hash01(n, 5) - 0.5) * 0.12));
    mesh.setMatrixAt(n, m.compose(p.set(x, topAt(x, z) - 0.25, z), q, s.set(k * (0.9 + 0.3 * hash01(n, 6)), k, k)));
    mesh.setColorAt(n, c.setHSL(0.2 + 0.1 * hash01(n, 7), 0.25, 0.75 + 0.2 * hash01(n, 8)));
  });
  mesh.name = 'pines';
  return mesh;
}

// ---------------------------------------------------------------- rubble
/** Clusters of loose stones over the walkable field (def.terrain.rubble: the area [x0, z0, x1, z1] they are
 *  scattered over): broken paving, masonry chunks and charred planks, < 0.4 m. */
function rubble() {
  const r = makeRng(17), list = [], [ax0, az0, ax1, az1] = T.rubble || [G.x0 + 20, G.z0 + 20, G.x1 - 20, G.z1 - 20];
  const COLS = [0x6a5e56, 0x5e544e, 0x74685e, 0x564a44, 0x6e6660, 0x3a2a22];
  for (let k = 0; k < 420 && list.length < 2400; k++) {
    const cx = r.range(ax0, ax1), cz = r.range(az0, az1);
    const f = G.in[node(cx, cz)];
    if (f < 0.5 || routeDist(cx, cz) < 3 || waterD(cx, cz) < HW + 1.5) continue;   // on the field, off the road and the water
    const n = r.int(3, 10), spread = r.range(0.6, 1.6), gy = ground(cx, cz);
    for (let i = 0; i < n; i++) {
      const sz = r.range(0.08, 0.26) * (i === 0 ? 1.25 : 1), wood = r.chance(0.12);                 // broken setts and chips, not blocks
      const sx = wood ? sz * 3 : sz * r.range(0.8, 1.3), sy = wood ? 0.08 : sz * r.range(0.35, 0.7), szz = wood ? 0.14 : sz * r.range(0.8, 1.3);
      list.push({ p: [cx + r.range(-spread, spread) * (i ? 1 : 0.2), gy + sy * (wood ? 0.45 : r.range(0.05, 0.3)), cz + r.range(-spread, spread) * (i ? 1 : 0.2)], s: [sx, sy, szz],   // half sunk into the dirt
        r: [r.range(-0.25, 0.25), r.range(0, 3.14), r.range(-0.25, 0.25)], c: wood ? COLS[5] : COLS[r.int(0, 4)], v: r.range(0.85, 1.1) });
    }
  }
  const mesh = new THREE.InstancedMesh(stone(1, 0.56, 0, 0.3, 4), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), list.length);
  mesh.name = 'rubble';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  list.forEach((b, i) => {
    mesh.setMatrixAt(i, m.compose(p.set(...b.p), q.setFromEuler(e.set(...b.r)), sc.set(...b.s)));
    mesh.setColorAt(i, c.set(b.c).multiplyScalar(b.v));
  });
  mesh.receiveShadow = true;
  return mesh;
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
    { r: 330, lo: 8, hi: 40, col: 0x474a5c, haze: 0.3, seed: 3, peak },
    { r: 480, lo: 16, hi: 64, col: 0x53576e, haze: 0.44, seed: 7, peak: 0 },
    { r: 680, lo: 30, hi: 112, col: 0x646b8a, haze: 0.58, seed: 13, peak: 0 },
  ];
  const pos = [], cols = [], ix = [];
  const A = 420, L = new THREE.Vector3(SUN_DIR.x, 0.6, SUN_DIR.z).normalize();   // the low sun: north faces backlit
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
    const base0 = pos.length / 3, RW = 14, rowAt = (t) => { const f = t * (rows.length - 1), i = Math.min(rows.length - 2, Math.floor(f)), u = f - i; return [0, 1].map((q) => rows[i][q] * (1 - u) + rows[i + 1][q] * u); };
    const vtx = (k, ri) => {
      const a = ((k % A) / A) * Math.PI * 2, [dr, fh] = rowAt(ri / RW), q = noise3(Math.sin(a) * 26, ri * 0.55, Math.cos(a) * 26, ly.seed) - 0.5, q2 = noise3(Math.sin(a) * 70, ri * 1.1, Math.cos(a) * 70, ly.seed + 1) - 0.5;
      const rr = ly.r + dr + q * 34 + q2 * 14, body = Math.sin(Math.PI * Math.min(1, Math.max(0, fh)));
      return [MX + Math.sin(a) * rr, ridge(a) * fh + (q * 0.5 + q2 * 0.3) * ly.hi * 0.4 * body, MZ + Math.cos(a) * rr];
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
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  m.renderOrder = -0.5;
  return m;
}

/** The loaded map's terrain (map.js loadMap(def) first) into `root`. Scorched ground: under def.fires (burning wrecks
 *  [x, z, scale]), def.terrain.scorch.n random marks over its area [x0, z0, x1, z1], and its fixed spots [x, z, s]. */
export function buildTerrain(root, def) {
  G = TERRAIN; ({ x0: X0, z0: Z0, step: S, nx: NX, nz: NZ } = G); T = def.terrain || {}; HW = WATER ? WATER.hw : 0;
  columns(def.pieces);
  const r = makeRng(61), scorch = (def.fires || []).map(([x, z, s]) => [x, z, s]), sc = T.scorch || {};
  const [sx0, sz0, sx1, sz1] = sc.area || [G.x0, G.z0, G.x1, G.z1];
  for (let i = 0; i < (sc.n || 0); i++) scorch.push([r.range(sx0, sx1), r.range(sz0, sz1), r.range(0.5, 0.9)]);
  scorch.push(...(sc.spots || []));
  root.add(groundMesh(scorch), cliffs(), pines(), rubble(), tufts(), boulders(), mountains());
}
