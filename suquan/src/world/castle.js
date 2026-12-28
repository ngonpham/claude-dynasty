// Overlay of src/world/castle.js: the reserve-army spearman is a posed, baked soldier (crowd/view.js bakeFigure) instead of
// seven boxes. Same name, same frame (feet at the origin, facing +Z). It starts as a slim stand-in and takes its real shape
// when the body model is in. Halls and watchtowers stand under swept tile roofs (viet.js) instead of stacked slabs.
import { figureGeometry as base } from 'engine/world/castle.js';
import { bakeInto } from '../crowd/view.js';
import { tileRoof, form } from './viet.js';
import { MAT } from './nature.js';

export * from 'engine/world/castle.js';

export function figureGeometry(band = 0xa82a1c, coat = 0x2a2226) {
  const g = base(band, coat);
  if (typeof document !== 'undefined') bakeInto(g, 'wrap', coat === 0x3a3428 ? band : 0x3a2a24);
  return g;
}

/** A timber hall of `tiers` storeys on (x, y, z), footprint w × d, front toward −z (engine contract). */
export function pagoda(b, x, y, z, w, d, tiers = 2, s = 1) {
  const L = (lx, ly, lz, sz, c, r = [0, 0, 0]) => b.push({ s: sz, p: [x + lx, y + ly, z + lz], r, c });
  let yy = 0, ww = w, dd = d;
  for (let t = 0; t < tiers; t++) {
    const hh = (t === 0 ? 3.4 : 2.6) * s, fw = ww * 0.8, fd = dd * 0.74, nc = Math.max(3, Math.round(ww / 2.6)), bay = fw / (nc - 1), col = 0.15 * s + 0.05;
    L(0, yy + 0.12 * s, 0, [ww * 0.9, 0.24 * s, dd * 0.88], { m: MAT.plank, c: 0x5b463a });
    L(0, yy + hh / 2, fd * 0.06, [fw - 0.3, hh, fd * 0.86], { m: MAT.plank, c: 0x5a3f2c });
    for (let i = 0; i < nc; i++) for (const sz of [-1, 1]) {
      const cx = -fw / 2 + i * bay; L(cx, yy + hh / 2, sz * fd / 2, [col * 2, hh, col * 2], 0x8a2a1c); L(cx, yy + 0.2 * s, sz * fd / 2, [col * 3, 0.24 * s, col * 3], { m: MAT.rock, c: 0x7a7066 });
      for (const e of [-1, 1]) L(cx + e * 0.3 * s, yy + hh - 0.42 * s, sz * fd / 2, [0.62 * s, 0.12 * s, 0.12 * s], 0x6a2418, [0, 0, -e * 0.5]);     // brackets under the eaves
      if (i < nc - 1 && sz < 0) {                                              // lattice doors between the front columns
        L(cx + bay / 2, yy + hh * 0.46, -fd * 0.44, [bay - 0.42 * s, hh * 0.8, 0.06], 0x1a120e);
        for (let q = 1; q < 6; q++) L(cx + bay / 2 + (q / 6 - 0.5) * (bay - 0.42 * s), yy + hh * 0.52, -fd * 0.44 - 0.05, [0.05, hh * 0.68, 0.05], 0x7a4a30);
        for (let q = 0; q < 5; q++) L(cx + bay / 2, yy + hh * (0.2 + q * 0.16), -fd * 0.44 - 0.05, [bay - 0.42 * s, 0.05, 0.05], 0x7a4a30);
      }
    }
    for (const sz of [-1, 1]) L(0, yy + hh - 0.16 * s, sz * fd / 2, [fw + 0.7 * s, 0.32 * s, 0.24 * s], 0x6a2a1c);
    for (const sx of [-1, 1]) L(sx * fw / 2, yy + hh - 0.16 * s, 0, [0.24 * s, 0.32 * s, fd + 0.7 * s], 0x6a2a1c);
    yy += hh; const top = t === tiers - 1, rh = (top ? 2.3 : 1.7) * s;
    tileRoof(L, ww * 1.26, dd * 1.32, yy, rh, 0x3c3634);
    if (top) for (const sx of [-1, 1]) L(sx * ww * 0.3, yy + rh + 0.3 * s, 0, [1, 1, 1], form(0x9a7a3c, (E) => E.sheet(8, 8, (u, v) => { const a = u * Math.PI * 2, r = 0.16 * s * (1 - v * 0.8), h = v * 1.1 * s; return [Math.cos(a) * r - sx * 0.5 * s * v * v, h, Math.sin(a) * r * 0.6]; }), MAT.iron));   // gilt ridge ends
    yy += rh * 0.62; ww *= 0.72; dd *= 0.72;
  }
}

/** Timber watchtower, H m to its deck, legs at ± s (engine contract). */
export function watchtower(b, x, z, H, s) {
  const P = (px, py, pz, sz, c, r = [0, 0, 0]) => b.push({ s: sz, p: [px + x, py, pz + z], r, c }), k = s / 1.9, D = 5.6 * k, W = 0x5e4430, DW = 0x4a3424;
  for (const sx of [-s, s]) for (const sz of [-s, s]) P(sx, H / 2, sz, [0.4, H, 0.4], W, [sz * 0.012, 0, -sx * 0.012]);
  for (let y = 1.5; y < H - 1; y += 3.2) for (const e of [-s, s]) for (const a of [0, 1]) {
    const at = (l, o, sz, r) => (a ? P(o, l, 0, [sz[2], sz[1], sz[0]], DW, [r, 0, 0]) : P(0, l, o, sz, DW, [0, 0, r]));
    at(y, e, [2 * s + 0.5, 0.2, 0.2], 0); at(y + 1.6, e, [0.17, 4.5 * k, 0.17], 0.86); at(y + 1.6, e, [0.17, 4.5 * k, 0.17], -0.86);
  }
  P(0, H, 0, [D, 0.22, D], { m: MAT.plank, c: W }); for (const e of [-1, 1]) { P(0, H - 0.2, e * s, [D, 0.24, 0.24], DW); P(e * s, H - 0.2, 0, [0.24, 0.24, D], DW); }
  const e = D / 2 - 0.08;
  for (const sg of [-1, 1]) { P(0, H + 0.62, sg * e, [D, 1.02, 0.07], { m: MAT.weave, c: 0x86704a }); P(sg * e, H + 0.62, 0, [0.07, 1.02, D], { m: MAT.weave, c: 0x86704a }); P(0, H + 1.18, sg * e, [D + 0.2, 0.11, 0.13], DW); P(sg * e, H + 1.18, 0, [0.13, 0.11, D + 0.2], DW); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P(sx * e, H + 1.45, sz * e, [0.2, 2.9, 0.2], W);
  const L = (lx, ly, lz, sz, c, r = [0, 0, 0]) => b.push({ s: sz, p: [x + lx, ly, z + lz], r, c });
  for (const sg of [-1, 1]) { P(0, H + 2.8, sg * e, [D + 0.3, 0.2, 0.18], DW); P(sg * e, H + 2.8, 0, [0.18, 0.2, D + 0.3], DW); }
  tileRoof(L, D * 1.42, D * 1.42, H + 2.85, 1.7 * k, 0x3c3634);
  for (let q = 0.5; q < H - 0.2; q += 0.42) P(0, q, -s - 0.2, [0.62, 0.06, 0.06], 0x6a5038); for (const sx of [-0.33, 0.33]) P(sx, H / 2, -s - 0.2, [0.08, H, 0.08], 0x6a5038);   // the ladder
}
