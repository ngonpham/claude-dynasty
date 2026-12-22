// Overlay of src/hero/secondary.js: the engine's spring chains, drawn as one continuous strip per chain. The engine steps
// n rigid segment meshes; here those stay as hidden bones and their voxel quads are joined, smoothed and skinned across
// the segments, so cloaks, sashes and tassels bend like cloth instead of a row of slabs. Exports = the engine's.
import * as THREE from 'three';
import { chainSet as baseSet } from 'engine/hero/secondary.js';
import { smoothGeometry } from './model.js';

export * from 'engine/hero/secondary.js';

/** Voxel checker → dyed cloth: colours spread along the mesh and drawn toward the strip's own mean. */
function softenColours(g) {
  const c = g.attributes.color, ix = g.index.array, n = c.count, mean = [0, 0, 0];
  for (let v = 0; v < n * 3; v++) mean[v % 3] += c.array[v] / n;
  for (let pass = 0; pass < 5; pass++) {
    const sum = Float32Array.from(c.array), w = new Float32Array(n).fill(1);
    for (let t = 0; t < ix.length; t += 3) for (let q = 0; q < 3; q++) { const a = ix[t + q], b = ix[t + (q + 1) % 3]; for (let k = 0; k < 3; k++) { sum[a * 3 + k] += c.array[b * 3 + k]; sum[b * 3 + k] += c.array[a * 3 + k]; } w[a]++; w[b]++; }
    for (let v = 0; v < n * 3; v++) c.array[v] = sum[v] / w[(v / 3) | 0];
  }
  for (let v = 0; v < n * 3; v++) c.array[v] += (mean[v % 3] - c.array[v]) * 0.5;
}

function strip(segs, len, mat) {
  const pos = [], col = [], idx = [], n = segs.length, e = len * 0.02;
  segs.forEach((m, i) => {
    const g = m.geometry.userData.raw || m.geometry, p = g.attributes.position, c = g.attributes.color, ix = g.index.array, base = pos.length / 3;
    // segments are authored a little longer or shorter than the link: fit them, so neighbours share their seam vertices
    g.computeBoundingBox();
    const k = i < n - 1 ? len / -g.boundingBox.min.y : 1;
    for (let v = 0; v < p.count; v++) { pos.push(p.getX(v), p.getY(v) * k - i * len, p.getZ(v)); col.push(c.getX(v), c.getY(v), c.getZ(v)); }
    for (let t = 0; t < ix.length; t += 3) {
      const y = [0, 1, 2].map((q) => p.getY(ix[t + q]) * k);
      if (i > 0 && y.every((q) => Math.abs(q) < e) || i < n - 1 && y.every((q) => Math.abs(q + len) < e)) continue;   // inner caps
      idx.push(base + ix[t], base + ix[t + 1], base + ix[t + 2]);
    }
  });
  const raw = new THREE.BufferGeometry();
  raw.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); raw.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); raw.setIndex(idx);
  const g = smoothGeometry(raw, 4), P = g.attributes.position, si = new Uint16Array(P.count * 4), sw = new Float32Array(P.count * 4);
  softenColours(g);
  for (let v = 0; v < P.count; v++) {
    const s = Math.min(n - 1, Math.max(0, -P.getY(v) / len - 0.5)), a = Math.min(n - 1, Math.floor(s)), b = Math.min(n - 1, a + 1), t = s - a;
    si[v * 4] = a; si[v * 4 + 1] = b; sw[v * 4] = 1 - t; sw[v * 4 + 1] = t;
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  const o = new THREE.SkinnedMesh(g, mat);
  o.frustumCulled = false; o.castShadow = o.receiveShadow = true;
  o.bind(new THREE.Skeleton(segs, segs.map((_, i) => new THREE.Matrix4().makeTranslation(0, i * len, 0))), new THREE.Matrix4());
  return o;
}

export function chainSet(scene, rig, mat, list = []) {
  let got = [];
  const set = baseSet({ add: (m) => got.push(m) }, rig, mat);
  const add = (joint, o) => {
    got = [];
    set.add(joint, o);
    const s = strip(got, o.len, mat);
    for (const m of got) { m.visible = false; scene.add(m); }
    scene.add(s);
  };
  for (const o of list) add(rig.joints[o.joint], o);
  return { ...set, add };
}
