// Overlay of src/hero/model.js: the same authoring helpers, but everything comes out smooth instead of cubic. vox() still
// rasterises the authored boxes, then the voxel skin is welded and relaxed (Taubin: no shrinking) with averaged colours
// and smooth normals, so weapons, cloth and trim read as turned wood, metal and fabric. buildDef() gives an officer whose
// def names a `skin` (chars/skin.js withSkin) the textured Higgsfield body instead of voxel parts. Exports otherwise =
// the engine's.
import * as THREE from 'three';
import { vox as rawVox, buildBody, heroLook } from 'engine/hero/model.js';
import { skinBody } from '../chars/skin.js';

export * from 'engine/hero/model.js';

/** Voxel quads → one smooth skin: vertices welded by position, 3 Taubin passes, area normals, blended vertex colours. */
export function smoothGeometry(geo, passes = 3) {
  const p = geo.attributes.position, c = geo.attributes.color, ix = geo.index.array;
  const map = new Map(), id = new Uint32Array(p.count), P = [], C = [], K = [];
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
    let v = map.get(key);
    if (v === undefined) { map.set(key, v = K.length); P.push(p.getX(i), p.getY(i), p.getZ(i)); C.push(0, 0, 0); K.push(0); }
    id[i] = v; K[v]++; C[v * 3] += c.getX(i); C[v * 3 + 1] += c.getY(i); C[v * 3 + 2] += c.getZ(i);
  }
  const n = K.length, idx = new Uint32Array(ix.length), nb = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < ix.length; i++) idx[i] = id[ix[i]];
  for (let i = 0; i < idx.length; i += 3) for (let k = 0; k < 3; k++) { const a = idx[i + k], b = idx[i + (k + 1) % 3]; nb[a].add(b); nb[b].add(a); }
  for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) C[v * 3 + k] /= K[v];
  let A = Float32Array.from(P), B = new Float32Array(A.length);
  for (let it = 0; it < passes * 2; it++) {
    const f = it & 1 ? -0.52 : 0.5;
    for (let v = 0; v < n; v++) {
      let x = 0, y = 0, z = 0; const m = nb[v].size || 1;
      for (const u of nb[v]) { x += A[u * 3]; y += A[u * 3 + 1]; z += A[u * 3 + 2]; }
      B[v * 3] = A[v * 3] + (x / m - A[v * 3]) * f; B[v * 3 + 1] = A[v * 3 + 1] + (y / m - A[v * 3 + 1]) * f; B[v * 3 + 2] = A[v * 3 + 2] + (z / m - A[v * 3 + 2]) * f;
    }
    [A, B] = [B, A];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(A, 3));
  g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(C), 3));
  g.setIndex(new THREE.BufferAttribute(n < 65536 ? Uint16Array.from(idx) : idx, 1));
  g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}

/** The engine's voxel mesher, smoothed. userData.raw = the voxel quads (hero/secondary.js joins cloth segments with it). */
export function vox(boxes, v, o = {}) {
  const raw = rawVox(boxes, v, { ...o, jitter: 0, ao: (o.ao ?? 0.42) * 0.7 }), g = smoothGeometry(raw, 8);
  g.userData.raw = raw;
  return g;
}

const mats = () => ({
  body: heroLook(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 }), 0.22, 0.22),
  metal: heroLook(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.6 }), 0.24, 0.3),
  blade: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.7, emissive: 0xcfe4ff, emissiveIntensity: 0.07 }),
});

/** engine contract (hero/model.js buildDef): → { meshes, material, blade }. built.skin: officer id of a chars/skin body. */
export function buildDef(rig, built) {
  const M = mats(), meshes = {};
  const add = (parent, geo, name, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = true; parent.add(o); meshes[name] = o; };
  if (built.skin) meshes.body = skinBody(rig, built.skin, M.body);
  else Object.assign(meshes, buildBody(rig, M.body, built, built.head, built).meshes);
  built.weapon.forEach((w, i) => add(rig.joints.weapon, w.geo, 'weapon' + i, typeof w.mat === 'string' ? M[w.mat] : w.mat));
  return { meshes, material: M.body, blade: M.blade };
}
