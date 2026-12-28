// Vietnamese set-dressing helpers for the 十二使君 fields: Đại Việt / Giao Châu of the 10th century in the engine's voxel
// language. Every helper takes the dressing kit k (src/world/maps/index.js header: k.props box list { s, p, r?, c },
// k.glow, k.r the layout rng, k.ground / k.topAt / k.inAt) and pushes merged boxes — render only, never sim state. Like
// the kit, every random draw comes from k.r in call order, so a map's layout stays deterministic.
// Walkability is the map def's job (pieces / carve / props rects): a solid prop that stands on walkable ground needs a
// def.props footprint; scenery off the walk field (k.inAt(x, z) < -2) needs none.
//   karst(k, x, z, o)            limestone tower (Tràng An / Hoa Lư): sheer grey-white flanks, dark rain streaks, green
//                                ledges and a shaggy crown              o = { h = 30, r = 7, lean = 0 }
//   karstRange(k, list)          many towers: [[x, z, h, r], …] (skips any that would touch the walk field)
//   bamboo(k, x, z, o)           a clump of culms with leafy tops       o = { n = 9, h = 9, spread = 1.4 }
//   bambooHedge(k, pts, o)       lũy tre: a village's bamboo wall along a polyline (o = { gap = 1.6, h = 8 })
//   bambooFence(k, pts, o)       rào tre: a sharpened bamboo palisade, two rails (o = { h = 2.6 })
//   reedFlags(k, x, z, o)        bông lau: tall reeds with pale plumes — Đinh Bộ Lĩnh's childhood banners (o = { n = 14, r = 1.6 })
//   stiltHouse(k, x, z, yaw, s)  nhà sàn: piles, woven walls, a steep hipped thatch roof, a ladder
//   hut(k, x, z, yaw, s)         a ground hut: mud-and-wattle walls under thatch
//   banyan(k, x, z, s)           cây đa: buttress trunk, hanging aerial roots, broad dark canopy
//   areca(k, x, z, h)            cây cau: a slim ringed trunk and a fan of fronds
//   paddy(k, rect, o)            ruộng lúa: low earth dikes on a grid with water / rice in the cells (o = { cell = 6, rice = 0.6 })
//   boat(k, x, y, z, yaw, o)     a river boat (o = { len = 9, dragon = false, roof = true }); dragon = a war boat with a
//                                carved dragon prow, shields and oars
//   bronzeDrum(k, x, z, yaw, s, y)  trống đồng: the Đông Sơn bronze drum, star-and-ring face, frogs on the rim
//   rampart(k, pts, o)           thành đất: a rammed-earth wall along a polyline, grassy crown, timber parapet (o = { h = 5, w = 6 })
//   templeGate(k, x, z, yaw, s)  tam quan: three-bay gate, red columns, curved dark-tile roofs with upturned ridge ends
//   shrine(k, x, z, yaw, s)      miếu: a small roadside shrine with an incense urn (lit by a glow box)
//   haystack(k, x, z, s)         a round rice-straw stack on its pole
//   lotus(k, x, z, r)            lotus pads and buds on still water (sits at the water's surface height y)
import { shade } from '../../../src/core/voxel.js';
import { noise3 } from '../core/voxel.js';
import { MAT, FIELDS } from './nature.js';

const TAU = Math.PI * 2;
/** A free-form piece for any box list: build(E) draws in the box's own frame (core/voxel.js), s / p / r only place it. */
export const form = (c, build, m = MAT.plain) => ({ c, build, m });
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Lathe round y: profile [[radius, y, colour?], …], seg sides. */
export const lathe = (E, prof, seg = 20, k = () => 1) => E.sheet(seg, prof.length - 1, (u, v, i, j) => { const a = u * TAU, [r, y] = prof[j]; return [Math.cos(a) * r, y, -Math.sin(a) * r, a * r, y, k(j)]; });



/** One unbroken earth bank along [ax, az] → [bx, bz]: h high, w0 wide at the foot, w1 at the crown, on the ground under it;
 *  battered faces worn into slumps and gullies, a soft shoulder, turf on the crown (MAT.earth). lift raises the foot. */
export function bank(k, [ax, az], [bx, bz], h, w0, w1, c = 0x8a6a48, { amp = 0.22, ends = true } = {}) {
  const Lg = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / Lg, uz = (bz - az) / Lg, nx = uz, nz = -ux, n = Math.max(2, Math.round(Lg / 0.8));
  const low = h < 0.6 ? -50 : 0; if (low) FIELDS.dikes.push([ax, az, bx, bz, h, w1]);
  const prof = [[-1, -0.35], [-1, 0], [-0.96, 0.18], [-0.9, 0.4], [-0.84, 0.62], [-0.77, 0.82], [-0.7, 0.93], [-0.55, 0.995], [0, 1.03], [0.55, 0.995], [0.7, 0.93], [0.77, 0.82], [0.84, 0.62], [0.9, 0.4], [0.96, 0.18], [1, 0], [1, -0.35]];
  const e0 = (w1 / w0), half = (q, y) => (y <= 0 ? w0 / 2 : (w0 / 2) * (1 - (1 - e0) * Math.min(1, y))) * (Math.abs(q) > 0.69 ? 1 : Math.abs(q) / 0.7);
  k.props.push({ s: [1, 1, 1], p: [0, 0, 0], ...form(c, (E) => {
    E.sheet(prof.length - 1, n, (u, v, i, j) => {
      const [q, y] = prof[i], d = v * Lg, cx = ax + ux * d, cz = az + uz * d, gy = k.ground(cx, cz), sd = Math.sign(q), wn = noise3(cx * 0.45 + sd * 3, y * 2.1, cz * 0.45, 61) - 0.5, wf = noise3(cx * 1.5 + sd * 7, y * 5, cz * 1.5, 62) - 0.5;
      const cap = ends ? Math.min(1, Math.min(d, Lg - d) / 0.5 + 0.86) : 1, off = sd * (half(q, y) * cap + (wn * amp * 2 + wf * amp * 0.9) * (y > 0 && Math.abs(q) > 0.6 ? 1 : 0.2)), hh = h * (1 + (noise3(cx * 0.3, 1, cz * 0.3, 63) - 0.5) * 0.09);
      return [cx + nx * off, gy + hh * y + (y > 0.9 ? wf * 0.14 : 0), cz + nz * off, 0, low, (y < 0.2 ? 0.8 : 1) * (0.9 + 0.2 * noise3(cx * 0.2, y, cz * 0.2, 64))];
    }, -1);
    if (ends) for (const [d, s] of [[0, -1], [Lg, 1]]) E.sheet(prof.length - 1, 1, (u, v, i) => {              // closed ends
      const [q, y] = prof[i], cx = ax + ux * d, cz = az + uz * d, off = Math.sign(q) * half(q, y) * 0.86 * v; return [cx + nx * off, k.ground(cx, cz) + h * (v ? y : Math.min(0.5, y)), cz + nz * off, 0, 0, 0.9];
    }, s);
  }, MAT.earth) });
}

// ---------------------------------------------------------------- rock
/** Limestone tower: stacked, slightly offset tiers that bulge and pinch (sheer karst walls), pale grey-white rock with
 *  dark vertical streaks, moss on the ledges, a shaggy green crown. */
export function karst(k, x, z, { h = 30, r = 7, lean = 0 } = {}) {
  const { r: R, props } = k, gy = k.topAt(x, z) - 1;
  const tiers = Math.max(4, Math.round(h / 3.2)), th = h / tiers, ring = [], x0 = x, z0 = z;
  let cx = x, cz = z;
  for (let i = 0; i < tiers; i++) {
    const u = i / tiers, rad = r * (1 - 0.55 * u ** 1.4) * R.range(0.85, 1.12) * (u > 0.15 && u < 0.5 ? R.range(0.9, 1.05) : 1);
    cx += lean * th * 0.2 + R.range(-0.4, 0.4); cz += R.range(-0.4, 0.4);
    const y = gy + i * th;
    ring.push([cx - x0, y - gy, cz - z0, rad]);
    // a mossy ledge with a shrub or two
    if (i > 0 && R.chance(0.55)) {
      const a = R.range(0, TAU), rr = rad * 0.95;
      props.push({ s: [R.range(1.5, 3.2), 0.9, R.range(1.2, 2)], p: [cx + Math.sin(a) * rr, y + 0.2, cz + Math.cos(a) * rr], r: [0, a, 0], c: shade(0x4a6a2c, R.range(0.8, 1.1)) });
      if (R.chance(0.6)) props.push({ s: [1.2, 1.1, 1.2], p: [cx + Math.sin(a) * (rr + 0.4), y + 0.9, cz + Math.cos(a) * (rr + 0.4)], r: [0, R.range(0, 3), 0], c: shade(0x3a5a24, R.range(0.8, 1.15)) });
    }
  }
  // the tower itself: one eroded sheet through the tiers (fluted by noise, overhanging ledges, dark rain streaks)
  const lastR = ring.at(-1); ring.push([lastR[0], h, lastR[2], lastR[3] * 0.72], [lastR[0], h + 0.7, lastR[2], 0.01]);
  const near = k.inAt(x0, z0) > -40, nu = near ? 44 : 28;
  props.push({ s: [1, 1, 1], p: [x0, gy, z0], ...form(0xa09a8e, (E) => {
    const o = x0 * 0.37 + z0 * 0.11, nv = Math.round(h / (near ? 0.62 : 1)) + 4, ledge = [];
    E.sheet(nu, nv, (uu, v, iu, iv) => {
      const f = v * (ring.length - 1), i = Math.min(ring.length - 2, Math.floor(f)), t = f - i, a = uu * TAU, [ax, ay, az, ar] = ring[i], [bx, by, bz, br] = ring[i + 1], y = ay + (by - ay) * t;
      // joints split the tower into pillars, beds step it into ledges and overhangs, rain has fluted what is left
      const c = Math.cos(a), q = -Math.sin(a), wx = noise3(c * 1.7 + o, y * 0.09, q * 1.7, 31) - 0.5, joint = Math.abs(noise3(c * 3.1 + o + wx * 2, y * 0.045, q * 3.1 + 4, 32) - 0.5) * 2, bedY = y * 0.3 + wx * 3.2 + noise3(c + o, 2, q, 33) * 2, bed = bedY - Math.floor(bedY), step = sm(0, 0.16, bed) * (1 - 0.75 * sm(0.3, 1, bed)), fine = noise3(c * 11 + o, y * 0.6, q * 11, 34) - 0.5, flute = noise3(c * 2.4 + o, y * 0.07, q * 2.4 + 9, 21) - 0.5, crag = noise3(c * 5 + o, y * 0.33, q * 5 + 5, 22) - 0.5, shelf = noise3(c * 1.5 + o, y * 0.45, q * 1.5, 23) - 0.5;
      const end = Math.min(1, (h + 0.7 - y) / 2), rr = (ar + (br - ar) * sm(0, 1, t)) * (1 + (0.5 * flute + 0.2 * crag + 0.12 * shelf - 0.24 * (1 - sm(0, 0.3, joint)) + 0.11 * step + 0.045 * fine) * end);
      if (bed < 0.22 && iu < nu && iv > 5 && end >= 1 && noise3(c * 2 + o, y * 0.3, q * 2, 35) > 0.52) ledge.push([ax + (bx - ax) * t + c * rr, y, az + (bz - az) * t + q * rr, c, q]);
      const streak = sm(0.56, 0.74, noise3(c * 6 + o, y * 0.05, q * 6 + 2, 24));
      return [ax + (bx - ax) * t + c * rr, y, az + (bz - az) * t + q * rr, 0, 0, (0.98 + 0.25 * crag) * (1 - 0.3 * streak) * (0.62 + 0.38 * sm(0, 0.3, joint)) * (0.8 + 0.2 * step)];
    });
    // trees and creepers hold on the ledges and hang from them
    const N = Math.min(ledge.length, Math.round(h * (near ? 0.9 : 0.5))); E.color(0x4c6a30);
    for (let i = 0; i < N; i++) { const [px, py, pz, c, q] = ledge[Math.floor(E.rnd(i + 300) * ledge.length)], s = 0.7 + 1.3 * E.rnd(i + 500) ** 2; E.clump(px + c * s * 0.25, py + s * 0.2, pz + q * s * 0.25, s, s * (0.6 + 0.5 * E.rnd(i + 700)), s, s * 1.25, 4 + Math.round(s * 2), ['small', 'jaca', 'isle'][Math.floor(E.rnd(i + 900) * 2.99)]); }
  }, MAT.cliff) });
  // crown: a heap of shrubs
  const top = gy + h, cr = r * 0.5;
  for (let q = 0, N = R.int(5, 9); q < N; q++) {
    const a = R.range(0, TAU), rr = R.range(0, cr), s = R.range(1.2, 2.6);
    props.push({ s: [s, s * R.range(0.6, 1), s], p: [cx + Math.sin(a) * rr, top + s * 0.25, cz + Math.cos(a) * rr], r: [0, R.range(0, 3), 0], c: shade(0x34522a, R.range(0.75, 1.15)) });
  }
}

/** Many towers: [[x, z, h, r], …]; any whose foot would reach the walk field is skipped (keeps the fight clear). */
export function karstRange(k, list) {
  for (const [x, z, h, r, lean = 0] of list) {
    if (k.inAt(x, z) > -(r + 2)) continue;
    karst(k, x, z, { h, r, lean });
  }
}

// ---------------------------------------------------------------- bamboo, reeds
function culm(k, x, y, z, h, tx, tz) {
  const { r: R, props } = k, col = R.chance(0.3) ? 0x8f8a4a : 0x66783c;
  const seg = 0.42, n = Math.ceil(h / seg), rings = 2;                       // one bent, jointed cane: a swollen node every 0.42 m
  props.push({ s: [0.1, h, 0.1], p: [x, y, z], ...form(shade(col, R.range(0.8, 1.15)), (E) => {
    const N = Math.min(n, 22), sg = h / N;
    E.sheet(5, N * rings, (uu, v, i, j) => { const yy = v * h, u = v * v, a = uu * TAU, node = j % rings === 0, rr = (0.062 - 0.03 * v) * (node ? 1.22 : 1); return [tx * h * u + Math.cos(a) * rr, yy, tz * h * u - Math.sin(a) * rr, a * 0.055, yy, node ? 0.62 : 0.8 + 0.3 * v]; });
  }, MAT.cane) });
  // leafy top: feathery sprays
  const tx1 = x + tx * h, tz1 = z + tz * h, ty = y + h;
  for (let q = 0; q < 4; q++) {
    const a = R.range(0, TAU), d = R.range(0.1, 0.8);
    props.push({ form: 'spray', n: 2, s: [R.range(1.3, 2), 0.35, R.range(0.5, 0.9)], p: [tx1 + Math.sin(a) * d, ty - q * h * 0.13 - R.range(0, 0.7), tz1 + Math.cos(a) * d], r: [R.range(-0.3, 0.3), a, R.range(-0.4, 0.4)], c: shade(0x5e8a32, R.range(0.75, 1.1)) });
  }
}

export function bamboo(k, x, z, { n = 9, h = 9, spread = 1.4 } = {}) {
  const R = k.r, gy = k.topAt(x, z);
  for (let i = 0; i < n; i++) {
    const a = R.range(0, TAU), d = R.range(0, spread), px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d;
    const lean = 0.05 + d / spread * 0.12;
    culm(k, px, gy - 0.1, pz, h * R.range(0.7, 1.15), Math.sin(a) * lean, Math.cos(a) * lean);
  }
  k.props.push({ s: [spread * 1.6, 0.4, spread * 1.6], p: [x, gy + 0.1, z], r: [0, R.range(0, 3), 0], c: shade(0x5a4a2c, 0.9) });   // root mound + litter
}

/** Lũy tre: clumps every `gap` m along a polyline (a village wall of bamboo). */
export function bambooHedge(k, pts, { gap = 1.6, h = 8 } = {}) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d < L; d += gap) {
      const t = d / L;
      bamboo(k, ax + (bx - ax) * t + k.r.range(-0.4, 0.4), az + (bz - az) * t + k.r.range(-0.4, 0.4), { n: k.r.int(4, 7), h: h * k.r.range(0.8, 1.15), spread: 0.9 });
    }
  }
}

/** Rào tre: sharpened bamboo stakes, tied to two rails, along a ground-following polyline. */
export function bambooFence(k, pts, { h = 2.6 } = {}) {
  const { r: R, props } = k;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az);
    for (let d = 0; d < L; d += 0.3) {
      if (R.chance(0.04)) continue;
      const x = ax + (bx - ax) * d / L, z = az + (bz - az) * d / L, gy = k.ground(x, z), hh = h * R.range(0.85, 1.15);
      props.push({ s: [0.16, hh, 0.16], p: [x, gy + hh / 2, z], r: [R.range(-0.1, 0.1), yaw, R.range(-0.12, 0.12)], c: shade(R.chance(0.3) ? 0xa09a52 : 0x7e8a40, R.range(0.8, 1.1)) });
      props.push({ s: [0.09, 0.3, 0.09], p: [x, gy + hh + 0.12, z], c: 0xc8b878 });                       // cut, sharpened tip
    }
    for (let d = 0; d < L - 0.5; d += 3) {
      const l = Math.min(3, L - d), x = ax + (bx - ax) * (d + l / 2) / L, z = az + (bz - az) * (d + l / 2) / L, gy = k.ground(x, z);
      for (const ry of [0.7, h * 0.7]) props.push({ s: [0.12, 0.12, l], p: [x, gy + ry, z], r: [0, yaw, 0], c: 0x6a6a30 });
    }
  }
}

/** Bông lau: a stand of tall reeds with pale feathery plumes (the reed-flower banners of Đinh Bộ Lĩnh's boyhood). */
export function reedFlags(k, x, z, { n = 14, r = 1.6 } = {}) {
  const { r: R, props } = k;
  for (let i = 0; i < n; i++) {
    const a = R.range(0, TAU), d = R.range(0, r), px = x + Math.sin(a) * d, pz = z + Math.cos(a) * d, gy = k.ground(px, pz);
    const h = R.range(1.8, 3.2), tx = R.range(-0.15, 0.15), tz = R.range(-0.15, 0.15);
    if (i % 2 === 0) props.push({ s: [1, 1, 1], p: [px, gy, pz], r: [tz * 0.5, R.range(0, 3), -tx * 0.5], ...form(shade(0x9a9a6a, R.range(0.9, 1.15)), (E) => {   // real reed grass, its top a pale plume
      for (const [c, s] of [[1, 0], [0.4, 0.92]]) { const o = E.idx.length, b = E.col.length; E.card([0, h * 0.62, 0], [0.75 * c, 0, 0.75 * s], [0.1, h * 0.64, 0.05], [0, 1, 0], 1, 0.502, 0.998, 0.503, 0.985); for (let q = b + 6; q < b + 12; q += 3) { E.col[q] = 1.5; E.col[q + 1] = 1.4; E.col[q + 2] = 1.35; } }
    }, MAT.crop) }); else R.range(0, 3);
    const hx = px + tx * h, hz = pz + tz * h;
    { const a = R.range(0, 6.28); R.next(); R.next(); props.push({ s: [1, 1, 1], p: [hx, gy + h * 0.86, hz], r: [tz, a, -tx], ...form(0xd8ccb4, (E) => {          // the plume: a one-sided spray of silky threads
      for (let q = 0; q < 26; q++) { const t = q / 26, y = 0.62 * t, l = 0.26 * Math.sin(Math.PI * (0.16 + 0.8 * t)), b = (q % 2 ? 1 : -1) * (0.3 + 0.5 * E.rnd(q)), dx = Math.cos(b) * l, dz = Math.sin(b) * l, x0 = 0.14 * t * t; E.color(0xe2d8c4, 0.75 + 0.4 * E.rnd(q + 40));
        const i0 = E.v(x0, y, 0, 0, 1, 0, 0, 0), i1 = E.v(x0, y + 0.02, 0, 0, 1, 0, 0, 0), i2 = E.v(x0 + dx, y - 0.1 * l + 0.05, dz, 0, 1, 0, 0, 0), i3 = E.v(x0 + dx * 0.6, y + 0.055, dz * 0.6, 0, 1, 0, 0, 0); E.idx.push(i0, i3, i1, i0, i2, i3); }
    }) }); }
  }
}

// ---------------------------------------------------------------- houses
/** Hipped roof over a w × d eave rectangle at y, ridge h above it; four curved slopes (sag > 1: concave), each
 *  mapped along its fall; lift raises the corners; t = eave thickness. ridge = [x, z] half lengths. */
export function hipRoof(L, w, d, y, h, ridge, c, m, { sag = 1.15, lift = 0, t = 0.25, n = 8 } = {}) {
  const [rx, rz] = ridge, W = w / 2, D = d / 2;
  L(0, y, 0, [1, 1, 1], form(c, (E) => {
    for (const s of [0, 1, 2, 3]) {
      const across = s % 2 ? D : W, out = s % 2 ? W : D, rA = s % 2 ? rz : rx, rO = s % 2 ? rx : rz, fall = Math.hypot(out - rO, h), a = s * Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a);
      const P = (u, v, dy = 0) => {
        const k = 2 * u - 1, x = k * (across + (rA - across) * v), z = out + (rO - out) * v, yy = h * v ** sag + lift * Math.abs(k) ** 3 * (1 - v) ** 2 + dy;
        return [x * ca + z * sa, yy, -x * sa + z * ca, x, fall * v, 0.92 + 0.16 * v];
      };
      E.m = m; E.color(c);
      E.sheet(n * 2, n, (u, v) => P(u, v));                                   // the slope, facing out
      E.color(c, 0.55);
      E.sheet(n * 2, 1, (u, v) => { const p = P(u, 0, -t * (1 - v)); p[4] = -0.3 + 0.3 * v; return p; });   // eave edge
      E.color(c, 0.3); E.m = MAT.plain;
      E.sheet(n * 2, 3, (u, v) => P(u, v * 0.96, -t), -1);                      // underside
    }
  }, m));
}
/** Hipped roof of straw thatch: soft bulging slopes, combed courses, a bound ridge roll along local z. */
export function thatch(L, w, d, y, h, col = 0xb39a5c) {
  hipRoof(L, w, d, y, h, [w * 0.03, d * 0.24], col, MAT.thatch, { sag: 0.92, t: 0.3 });
  L(0, y + h - 0.02, 0, [0.42, 0.42, d * 0.52], { c: shade(col, 0.75), m: MAT.thatch });
}

export function stiltHouse(k, x, z, yaw = 0, s = 1) {
  const gy = k.topAt(x, z), L = k.local(x, gy, z, yaw), R = k.r;
  const W = 6 * s, D = 9 * s, FH = 1.8 * s, WH = 2.1 * s;
  for (const px of [-1, 0, 1]) for (const pz of [-1, -0.33, 0.33, 1]) L(px * (W / 2 - 0.3), FH / 2, pz * (D / 2 - 0.3), [0.3 * s, FH, 0.3 * s], 0x4a3624);   // piles
  L(0, FH + 0.1, 0, [W + 0.4, 0.22, D + 0.4], 0x5e4430);                                                  // floor
  for (const sx of [-1, 1]) L(sx * W / 2, FH + WH / 2 + 0.2, 0, [0.14, WH, D], { m: MAT.weave, c: shade(0xa48a58, R.range(0.9, 1.05)) });   // woven side walls
  for (const sz of [-1, 1]) L(0, FH + WH / 2 + 0.2, sz * D / 2, [W, WH, 0.14], { m: MAT.weave, c: shade(0x9a8050, R.range(0.9, 1.05)) });
  L(0, FH + 0.95 * s, -D / 2 - 0.08, [1.1 * s, 1.6 * s, 0.1], 0x2a1c12);                                  // doorway
  for (const sx of [-1, 1]) L(sx * W / 4, FH + 1.3 * s, D / 2 + 0.08, [0.9 * s, 0.6 * s, 0.1], 0x2a1c12);  // window shutters
  thatch(L, W + 2.4 * s, D + 2.6 * s, FH + WH + 0.1, 3.6 * s);
  // ladder + a little veranda
  L(0, FH * 0.5, -D / 2 - 1.1 * s, [1.0 * s, 0.12, 2.2 * s], 0x5a4030, [0.75, 0, 0]);
  for (let i = 0; i < 4; i++) L(0, 0.35 + i * 0.45 * s, -D / 2 - 1.75 * s + i * 0.38 * s, [1.0 * s, 0.08, 0.16], 0x6a4c34);
}

export function hut(k, x, z, yaw = 0, s = 1) {
  const gy = k.topAt(x, z), L = k.local(x, gy, z, yaw), R = k.r, W = 4.5 * s, D = 5.5 * s, H = 2 * s;
  L(0, H / 2, 0, [W, H, D], { m: MAT.earth, c: shade(0x9a7a56, R.range(0.9, 1.05)) });                                         // mud walls
  L(0, 0.12, 0, [W + 0.3, 0.24, D + 0.3], 0x6a5440);                                                       // plinth
  L(0, H * 0.4, -D / 2 - 0.05, [1 * s, H * 0.8, 0.12], 0x2a1c12);                                          // door
  thatch(L, W + 1.6 * s, D + 1.8 * s, H, 2.6 * s);
}

// ---------------------------------------------------------------- trees
export function banyan(k, x, z, s = 1) {
  const gy = k.topAt(x, z), { r: R, props } = k, H = 7 * s;
  props.push({ s: [1, 1, 1], p: [x, gy - 0.3, z], r: [0, R.range(0, 3), 0], ...form(0x5a4a3a, (E) => {           // fluted trunk flaring into buttress roots
    E.sheet(40, 14, (u, v) => { const a = u * TAU, y = v * (H + 0.3), b = (1 - v) ** 4, r = s * (0.85 + 0.12 * Math.sin(a * 9 + v * 3) + 0.25 * v * v + b * (0.5 + 1.9 * Math.abs(Math.cos(a * 2.5)) ** 5)); return [Math.cos(a) * r, y, -Math.sin(a) * r, a * s, y, 0.75 + 0.3 * v]; });
  }, MAT.wood) });
  for (let q = 0; q < 6; q++) {                                                                          // limbs
    const a = q / 6 * TAU + R.range(-0.3, 0.3), l = R.range(4, 6.5) * s;
    props.push({ s: [0.8 * s, 0.8 * s, l], p: [x + Math.sin(a) * l / 2, gy + H - 0.6 * s, z + Math.cos(a) * l / 2], r: [-0.25, a, 0], c: 0x544434 });
  }
  for (let q = 0; q < 16; q++) {                                                                         // canopy
    const a = R.range(0, TAU), d = R.range(0, 6.5 * s), cs = R.range(2.4, 4) * s;
    props.push({ s: [cs, cs * 0.6, cs], p: [x + Math.sin(a) * d, gy + H + R.range(0.2, 2.6) * s - d * 0.12, z + Math.cos(a) * d], r: [0, R.range(0, 3), 0], c: shade(0x2e4a24, R.range(0.75, 1.15)) });
  }
  for (let q = 0; q < 14; q++) {                                                                         // hanging aerial roots
    const a = R.range(0, TAU), d = R.range(2, 6) * s, l = R.range(2.5, H - 1);
    props.push({ s: [0.12, l, 0.12], p: [x + Math.sin(a) * d, gy + H - 0.4 - l / 2, z + Math.cos(a) * d], c: shade(0x6a5a44, R.range(0.85, 1.1)) });
  }
}

export function areca(k, x, z, h = 9) {
  const gy = k.topAt(x, z), { r: R, props } = k, lean = R.range(-0.08, 0.08);
  for (let i = 0; i < h; i++) props.push({ s: [0.32, 1, 0.32], p: [x + lean * i, gy + i + 0.5, z], c: i % 2 ? 0x8a8070 : 0x7a7062 });
  const tx = x + lean * h, ty = gy + h;
  for (let q = 0; q < 7; q++) {
    const a = q / 7 * TAU + R.range(-0.2, 0.2);
    props.push({ s: [0.5, 0.12, 3], p: [tx + Math.sin(a) * 1.3, ty - 0.2, z + Math.cos(a) * 1.3], r: [0.55, a, 0], c: shade(0x4e7a2e, R.range(0.85, 1.1)) });
  }
  props.push({ s: [0.6, 0.8, 0.6], p: [tx, ty - 0.6, z], c: 0x6a8a3a });                                 // crownshaft
}

// ---------------------------------------------------------------- fields and water
/** Rice paddies over [x0, z0, x1, z1]: dikes on a `cell` m grid (a little wobble), each cell green with young rice or a
 *  sheet of sky-grey water. Flat: walkable ground stays walkable (they sit 2-25 cm above it). */
export function paddy(k, [x0, z0, x1, z1], { cell = 6, rice = 0.6 } = {}) {
  const { r: R, props } = k; let xe = x0, ze = z0;
  for (let x = x0; x < x1; x += cell) for (let z = z0; z < z1; z += cell) {
    xe = Math.max(xe, x + cell); ze = Math.max(ze, z + cell);
    const cx = x + cell / 2, cz = z + cell / 2, gy = k.ground(cx, cz), wet = !R.chance(rice); R.next();
    FIELDS.water.push([cx, gy + 0.05, cz, cell - 0.3, cell - 0.3, wet ? 1 : 0.55]);                                  // flooded: open water, or the crop standing in it
    if (!wet) for (let q = 0; q < 6; q++) { const c = shade(0x44702c, R.range(0.85, 1.1)); for (const o of [0, 0.5]) props.push({ form: 'rice', s: [cell * 0.92, 0.27, 0.25], p: [cx, gy + 0.04, cz + (-0.42 + (q + o) * 0.155) * cell], r: [0, (q % 2 ? 0.03 : -0.03), 0], c }); }
    R.next(); R.next();
  }
  FIELDS.rects.push([x0, z0, xe, ze]);
  // the dikes: one low trodden bank per line, turf on its shoulders
  for (let x = x0; x <= xe + 0.01; x += cell) bank(k, [x, z0 - 0.3], [x, ze + 0.3], 0.24, 0.85, 0.42, 0x6e6040, { amp: 0.09 });
  for (let z = z0; z <= ze + 0.01; z += cell) bank(k, [x0 - 0.3, z], [xe + 0.3, z], 0.23, 0.8, 0.42, 0x6e6040, { amp: 0.09 });
}

export function lotus(k, x, y, z, r = 4) {
  const { r: R, props } = k;
  for (let q = 0, N = Math.round(r * r * 1.2); q < N; q++) {
    const a = R.range(0, TAU), d = Math.sqrt(R.range(0, 1)) * r, s = R.range(0.5, 1.1);
    props.push({ s: [s, 0.04, s], p: [x + Math.sin(a) * d, y + 0.02, z + Math.cos(a) * d], r: [0, R.range(0, 3), 0], ...form(shade(0x3e6a2e, R.range(0.85, 1.15)), (E) => E.sheet(14, 2, (u, v) => { const t = 0.25 + u * 5.8, r = (s / 2) * v * (1 + 0.05 * Math.sin(t * 5)); return [Math.cos(t) * r, 0.03 + 0.07 * v * v * s, -Math.sin(t) * r, 0, 0, 1.2 - 0.35 * v]; }, -1)) });
    if (R.chance(0.15)) props.push({ form: 'blob', s: [0.26, 0.36, 0.26], p: [x + Math.sin(a) * d, y + 0.35, z + Math.cos(a) * d], c: R.chance(0.5) ? 0xe89aac : 0xf4e8e0 });
  }
}

export function boat(k, x, y, z, yaw = 0, { len = 9, dragon = false, roof = true } = {}) {
  const L = k.local(x, y, z, yaw), W = len * 0.24, wood = dragon ? 0x4a2a1c : 0x544334;
  L(0, 0, 0, [1, 1, 1], form(wood, (E) => {                                                              // planked hull: a swept shell, its deck
    const half = (v) => (W / 2) * Math.max(0.012, 1 - Math.abs(2 * v - 1) ** 2.6), sheer = (v) => 0.78 + 0.75 * Math.abs(2 * v - 1) ** 3;
    E.sheet(12, 26, (u, v) => { const t = (u - 0.5) * Math.PI, k = Math.sin(t), yy = sheer(v) * (1 - Math.cos(t) ** 0.8) + 0.04; return [half(v) * Math.sign(k) * Math.abs(k) ** 0.6, yy, (v - 0.5) * len, u * W * 1.6, (v - 0.5) * len, 0.7 + 0.4 * Math.abs(k)]; });
    E.color(wood, 1.25); E.sheet(2, 20, (u, v) => { const q = 0.04 + v * 0.92; return [(u - 0.5) * 1.9 * half(q), 0.42 + 0.5 * Math.abs(2 * q - 1) ** 3, (q - 0.5) * len, u * W, q * len]; }, -1);
    E.color(wood, 1.5); for (const sx of [-1, 1]) E.sheet(6, 26, (u, v) => { const a = u * TAU; return [sx * half(v) + Math.cos(a) * 0.07, sheer(v) + 0.05 + Math.sin(a) * 0.07, (v - 0.5) * len, a * 0.1, v * len]; });   // gunwales
  }, MAT.plank));
  if (dragon) {
    L(0, 0, 0, [1, 1, 1], form(0x86602a, (E) => {                                                          // carved, gilded prow: a scaled S-neck, a maned head, a curled tail
      const tube = (P, r0, r1, c, sq = 1, n = 18) => { E.color(c); E.sheet(12, n, (u, v) => { const f = v * (P.length - 1), i = Math.min(P.length - 2, Math.floor(f)), t = f - i, g = (k) => P[Math.max(0, Math.min(P.length - 1, k))], h = (q) => { const [a, b, d, e] = [g(i - 1)[q], g(i)[q], g(i + 1)[q], g(i + 2)[q]]; return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t); }, y = h(1), z = h(2), dy = g(i + 1)[1] - g(i)[1], dz = g(i + 1)[2] - g(i)[2], l = Math.hypot(dy, dz) || 1, a = u * TAU, r = r0 + (r1 - r0) * v, sc = 0.9 + 0.2 * Math.abs(Math.sin(v * n * 1.6 + (Math.round(u * 12) % 2) * 1.57)); return [h(0) + Math.cos(a) * r * sq, y + Math.sin(a) * r * dz / l, z - Math.sin(a) * r * dy / l, a * r, v * 2, sc]; }); };
      const z0 = len * 0.47, N = [[0, 0.7, z0 - 0.5], [0, 1.2, z0 + 0.25], [0, 2.0, z0 + 0.35], [0, 2.7, z0 + 0.1], [0, 3.05, z0 + 0.45]];
      tube(N, 0.42, 0.22, 0x86602a, 0.8, 22);
      E.color(0x8a2418); for (let i = 0; i < 9; i++) { const t = i / 8, y = 1.0 + t * 1.95, z = z0 - 0.1 - 0.28 * Math.sin(t * 2.6) + (t > 0.8 ? (t - 0.8) * 1.2 : 0); E.sheet(2, 3, (u, v) => [(u - 0.5) * 0.08 * (1 - v), y + v * 0.12 + (u - 0.5) * 0.16, z - 0.05 - v * 0.34]); }   // back fins
      E.color(0x926c30); E.blob(0, 3.12, z0 + 0.72, 0.27, 0.24, 0.42, { q: 1.2, nu: 16, nv: 10 }); E.blob(0, 3.17, z0 + 1.12, 0.19, 0.12, 0.32, { q: 1.3 }); E.blob(0, 3.24, z0 + 1.38, 0.15, 0.09, 0.1);      // skull, snout, nose
      E.color(0x7a1e14); E.blob(0, 3.02, z0 + 1.05, 0.13, 0.05, 0.3); E.color(0x86602a); E.blob(0, 2.92, z0 + 1.0, 0.16, 0.06, 0.32, { q: 1.2 });                                                             // mouth, jaw
      for (const q of [-1, 1]) {
        E.color(0xf0e6cc); E.blob(q * 0.19, 3.28, z0 + 0.88, 0.075, 0.075, 0.075); E.color(0x120c08); E.blob(q * 0.235, 3.29, z0 + 0.92, 0.035, 0.04, 0.04); for (let i = 0; i < 4; i++) { E.color(0xf0e6cc); E.blob(q * 0.12, 3.06, z0 + 1.02 + i * 0.09, 0.018, 0.045, 0.02, { nu: 5, nv: 4 }); }
        tube([[q * 0.13, 3.3, z0 + 0.66], [q * 0.2, 3.62, z0 + 0.45], [q * 0.26, 3.86, z0 + 0.1], [q * 0.24, 4.05, z0 - 0.2]], 0.055, 0.015, 0xd8c8a0, 1, 8);
        for (let i = 0; i < 6; i++) tube([[q * 0.2, 3.2 - i * 0.07, z0 + 0.6], [q * (0.34 + i * 0.01), 3.24 - i * 0.12, z0 + 0.25], [q * 0.3, 3.1 - i * 0.16, z0 - 0.12 - 0.05 * i]], 0.045, 0.01, 0x8a2418, 1, 5);      // mane
        tube([[q * 0.13, 3.2, z0 + 1.34], [q * 0.34, 3.3, z0 + 1.5], [q * 0.46, 3.1, z0 + 1.42]], 0.016, 0.006, 0x926c30, 1, 6);                                                                                                   // whiskers
      }
      tube([[0, 0.8, -len * 0.45], [0, 1.6, -len * 0.53], [0, 2.4, -len * 0.52], [0, 2.7, -len * 0.47], [0, 2.4, -len * 0.45]], 0.3, 0.05, 0x86602a, 0.7, 16);
    }, MAT.wood));
    for (let i = -3; i <= 3; i++) for (const sx of [-1, 1]) {
      L(sx * W * 0.5, 1.05, i * len * 0.1, [0.12, 0.7, 0.7], { c: i % 2 ? 0x7e2418 : 0xa07e42, form: 'blob', m: MAT.wood });     // shields on the rail
      L(sx * W * 0.85, 0.5, i * len * 0.1 + 0.2, [1.6, 0.08, 0.18], 0x6a4a2a, [0, 0, sx * -0.4]);              // oars
    }
  } else if (roof) {
    L(0, 0.8, -len * 0.06, [1, 1, 1], form(0x9a8450, (E) => E.sheet(12, 8, (u, v) => { const a = u * Math.PI; return [Math.cos(a) * W * 0.46, Math.sin(a) * 1.15, (v - 0.5) * len * 0.34, a * W * 0.5, v * len * 0.34]; }), MAT.thatch));   // arched bamboo canopy
  }
}

// ---------------------------------------------------------------- bronze, earthworks, temples
/** Trống đồng (Đông Sơn bronze drum): flared barrel and foot, a face of concentric rings round a 12-ray star, four
 *  little frogs on the rim. Seated on the ground (or y), facing up. s ≈ 1 → 0.8 m across. */
export function bronzeDrum(k, x, z, yaw = 0, s = 1, y = k.ground(x, z)) {
  const L = k.local(x, y, z, yaw), B = 0x8a6a34, BD = 0x5a4420, BL = 0xc8a050, R0 = 0.42 * s;
  L(0, 0, 0, [1, 1, 1], form(B, (E) => {
    lathe(E, [[1.12, 0], [1.05, 0.08], [0.9, 0.2], [0.84, 0.4], [0.86, 0.52], [0.98, 0.6], [1.05, 0.7], [1.04, 0.8], [0.98, 0.86], [1.04, 0.88], [1.02, 0.905]].map(([r, y]) => [r * R0, y * s]), 28, (j) => (j % 2 ? 0.75 : 1.1));
    for (let i = 0; i < 9; i++) { E.color(i % 2 ? BD : BL, i % 2 ? 1 : 0.9); const r0 = R0 * 1.02 * (1 - i / 9), r1 = R0 * 1.02 * (1 - (i + 1) / 9); E.sheet(28, 1, (u, v) => { const a = u * TAU, r = r0 + (r1 - r0) * v; return [Math.cos(a) * r, 0.905 * s, -Math.sin(a) * r, 0, 0]; }); }   // concentric rings
  }));
  for (let q = 0; q < 6; q++) L(0, 0.91 * s, 0, [R0 * 0.08, 0.02, R0 * 0.7], 0xf0d070, [0, q * Math.PI / 6, 0]);   // the star's rays
  for (let q = 0; q < 4; q++) {                                                                            // frogs
    const a = q * Math.PI / 2 + Math.PI / 4;
    L(Math.sin(a) * R0 * 0.85, 0.94 * s, Math.cos(a) * R0 * 0.85, [0.1 * s, 0.08 * s, 0.14 * s], { c: BL, form: 'blob' }, [0, a, 0]);
  }
}

/** Thành đất: a rammed-earth wall along a ground-following polyline — battered earth body in three courses, a grassy
 *  crown and a timber parapet of posts and rails on top. Solid: give the def a carve / props footprint along it. */
export function rampart(k, pts, { h = 5, w = 6 } = {}) {
  const { r: R, props } = k;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], Lg = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az);
    bank(k, pts[i], pts[i + 1], h, w, w * 0.62);
    for (let d = 0; d < Lg; d += 3) {
      const l = Math.min(3.2, Lg - d + 0.2), x = ax + (bx - ax) * (d + l / 2) / Lg, z = az + (bz - az) * (d + l / 2) / Lg, gy = k.ground(x, z);
      for (let c = 0; c < 4; c++) R.next();                                      // (the layout's draws stay in step)
      const cx = Math.cos(yaw), cz = -Math.sin(yaw);
      for (const sd of [-1, 1]) {
        props.push({ s: [0.22, 1.5, 0.22], p: [x + cx * sd * w * 0.26, gy + h + 0.85, z + cz * sd * w * 0.26], c: 0x4a3424 });
        props.push({ s: [0.14, 0.16, l], p: [x + cx * sd * w * 0.26, gy + h + 1.3, z + cz * sd * w * 0.26], r: [0, yaw, 0], c: 0x5a4030 });
      }
    }
  }
}

/** Curved roof of dark tile: four sweeping slopes with lifted corners, a ridge beam along x with upturned ends. */
export function tileRoof(L, w, d, y, h, col = 0x4a3a34) {
  const rx = w * 0.24, lift = Math.min(0.9, h * 0.32);
  hipRoof(L, w, d, y, h, [rx, 0.06], shade(col, 1.25), MAT.tile, { sag: 1.45, lift, t: 0.22, n: 9 });
  L(0, y + h, 0, [1, 1, 1], form(shade(col, 0.95), (E) => {
    E.sheet(6, 22, (u, v) => { const a = u * TAU, x = (2 * v - 1) * (rx + 0.35), e = Math.abs(2 * v - 1) ** 7, r = 0.17 * (1 - 0.55 * e); return [x, 0.12 + e * Math.min(1, h * 0.4) + Math.sin(a) * r * 1.3, Math.cos(a) * r, x, a * 0.2]; }, -1);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) E.sheet(6, 10, (u, v) => {                     // hip ridges down to the corners
      const a = u * TAU, k = 1 - v, X = rx + (w / 2 - rx) * k, Z = (d / 2) * k, yy = h * v ** 1.45 + lift * k * k - h, r = 0.1 + 0.05 * k;
      return [sx * X + Math.cos(a) * r * 0.7, yy + 0.05 + Math.sin(a) * r, sz * Z + Math.cos(a) * r * 0.7, a * r, v * 3];
    });
  }, MAT.rock));
}

export function templeGate(k, x, z, yaw = 0, s = 1) {
  const gy = k.topAt(x, z), L = k.local(x, gy, z, yaw), RED = 0x9a2a1a;
  L(0, 0.2, 0, [11 * s, 0.4, 3.6 * s], { m: MAT.block, c: 0x7a7066 });                                                           // stone base
  for (const cx of [-5, -1.7, 1.7, 5]) L(cx * s, 2.1 * s, 0, [0.5 * s, 3.8 * s, 0.5 * s], RED);              // columns
  L(0, 4.1 * s, 0, [11.4 * s, 0.4 * s, 1.4 * s], 0x6a2016);                                                 // lintel
  tileRoof(L, 6 * s, 4.2 * s, 4.3 * s, 1.7 * s);                                                            // middle bay, raised
  for (const sx of [-1, 1]) tileRoof((lx, ly, lz, sz, c, rr) => L(lx + sx * 3.6 * s, ly - 0.9 * s, lz, sz, c, rr), 3.6 * s, 3.6 * s, 4.3 * s, 1.3 * s);
  L(0, 3.5 * s, -0.75 * s, [2.4 * s, 0.7 * s, 0.1], 0x2a1a10);                                              // name board
}

export function shrine(k, x, z, yaw = 0, s = 1) {
  const gy = k.topAt(x, z), L = k.local(x, gy, z, yaw);
  L(0, 0.35 * s, 0, [1.8 * s, 0.7 * s, 1.6 * s], 0x8a8278);
  L(0, 1.15 * s, 0, [1.5 * s, 0.9 * s, 1.3 * s], 0xb8a890);
  L(0, 1.0 * s, -0.66 * s, [0.6 * s, 0.6 * s, 0.05], 0x2a1a10);
  tileRoof(L, 2.3 * s, 2.0 * s, 1.6 * s, 0.7 * s, 0x5a3a2a);
  L(0, 0.3 * s, -1.2 * s, [0.5 * s, 0.6 * s, 0.5 * s], 0x6a5a3a);                                           // incense urn
  k.glow.push({ s: [0.08, 0.25, 0.08], p: [x, gy + 0.75 * s, z], c: 0xff9040 });
}

export function haystack(k, x, z, s = 1) {
  const gy = k.topAt(x, z), { r: R, props } = k;
  props.push({ s: [1, 1, 1], p: [x, gy, z], r: [0, R.range(0, 3), 0], ...form(shade(0xc8a85a, R.range(0.85, 1.05)), (E) => lathe(E, [[1.15, 0], [1.32, 0.35], [1.3, 0.9], [1.12, 1.5], [0.8, 2.15], [0.42, 2.75], [0.1, 3.1]].map(([r, y]) => [r * s, y * s]), 18, (j) => 0.8 + j * 0.04), MAT.straw) });
  props.push({ s: [0.12, 1.2 * s, 0.12], p: [x, gy + 3.2 * s, z], c: 0x5a4030 });
}

// ================================================================ Chương IV «Phong Châu» helpers (appended block; the
// Phong Châu field, suquan/src/world/maps/phongchau.js, is their first user)
//   teaBushes(k, x, z, o)          đồi chè: rows of clipped tea bushes across a midland hill, each on the ground under it
//                                  (o = { rows = 4, len = 12, gap = 1.7, yaw = 0 })
//   broadleaf(k, x, z, s)          a dark midland forest tree (trám, sau sau): a leaning trunk under a layered crown
//   bambooTorch(k, x, z, o)        đuốc tre: a bamboo pole, a lashed bundle and its flame (o = { h = 3.2, s = 0.35, gate })
//   dongSonHouse(out, x, y, z, yaw, s, c)  nhà sàn mái cong, the house of the bronze drums: piles, a deck, low woven walls
//                                  and a saddle roof whose ridge sags in the middle and sweeps up into boat-prow gables
//                                  with bird finials; pushes boxes into any list (k.props, or a set piece's own mesh —
//                                  c = { roof, wood, wall } colours). Footprint ≈ 7 s × 12 s (+ the prows).
//   localQ(out, x0, y0, z0, yaw)   box pusher like k.local but the box rotation [rx, ry, rz] is applied in the house's own
//                                  frame (k.local's tilts turn about the world axes once yaw ≠ 0)
import { Quaternion, Euler } from 'three';

const _q0 = new Quaternion(), _q1 = new Quaternion(), _eu = new Euler();
export function localQ(out, x0, y0, z0, yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  _q0.setFromEuler(_eu.set(0, yaw, 0));
  return (lx, ly, lz, s, c, rr = [0, 0, 0]) => {
    _q1.setFromEuler(_eu.set(rr[0], rr[1], rr[2], 'YXZ')).premultiply(_q0);
    const e = new Euler().setFromQuaternion(_q1, 'XYZ');
    out.push({ s, p: [x0 + lx * cs + lz * sn, y0 + ly, z0 - lx * sn + lz * cs], r: [e.x, e.y, e.z], c });
  };
}

export function teaBushes(k, x, z, { rows = 4, len = 12, gap = 1.7, yaw = 0 } = {}) {
  const { r: R, props } = k, cs = Math.cos(yaw), sn = Math.sin(yaw);
  for (let i = 0; i < rows; i++) for (let d = -len / 2; d < len / 2; d += 1.05) {
    const lx = (i - (rows - 1) / 2) * gap, px = x + lx * cs + d * sn, pz = z - lx * sn + d * cs;
    if (k.inAt(px, pz) > -1.5) continue;                                          // never on the walk field
    const gy = k.topAt(px, pz), w = R.range(1.0, 1.25);
    props.push({ s: [w, 0.75, 1.15], p: [px, gy + 0.3, pz], r: [0, yaw, 0], c: shade(0x2c5428, R.range(0.8, 1.1)) });
    props.push({ s: [w * 0.8, 0.22, 0.9], p: [px, gy + 0.72, pz], r: [0, yaw, 0], c: shade(0x4a7a34, R.range(0.85, 1.15)) });   // fresh tips
  }
}

export function broadleaf(k, x, z, s = 1) {
  const { r: R, props } = k, gy = k.topAt(x, z), H = R.range(5, 8) * s, lx = R.range(-0.08, 0.08), lz = R.range(-0.08, 0.08);
  props.push({ s: [0.5 * s, H * 0.7, 0.5 * s], p: [x + lx * H * 0.35, gy + H * 0.35, z + lz * H * 0.35], r: [lz, 0, -lx], c: 0x3a2c22 });
  for (let q = 0, N = R.int(4, 7); q < N; q++) {
    const a = R.range(0, TAU), d = R.range(0, 1.6) * s, w = R.range(2.2, 3.6) * s;
    props.push({ s: [w, w * R.range(0.5, 0.75), w], p: [x + lx * H + Math.sin(a) * d, gy + H * R.range(0.7, 1.0), z + lz * H + Math.cos(a) * d],
      r: [0, R.range(0, 3), 0], c: shade(R.chance(0.3) ? 0x2a4422 : 0x22381e, R.range(0.75, 1.15)) });
  }
}

export function bambooTorch(k, x, z, { h = 3.2, s = 0.35, gate = null } = {}) {
  const gy = k.ground(x, z);
  k.props.push({ s: [0.14, h, 0.14], p: [x, gy + h / 2, z], c: 0x8a8a44 }, { s: [0.17, 0.06, 0.17], p: [x, gy + h * 0.45, z], c: 0x5a5a2a },
    { s: [0.34, 0.5, 0.34], p: [x, gy + h + 0.15, z], c: 0x5a4024 }, { s: [0.4, 0.08, 0.4], p: [x, gy + h - 0.05, z], c: 0x3a2a18 });
  k.fire(x, gy + h + 0.35, z, s, false, gate);
}

export function dongSonHouse(out, x, y, z, yaw = 0, s = 1, { roof = 0x8a7448, wood = 0x4a3220, wall = 0x9a7c4c } = {}) {
  const L = localQ(out, x, y, z, yaw), W = 7 * s, D = 12 * s, FH = 2.2 * s, WH = 1.6 * s;
  for (const px of [-1, 1]) for (let pz = -1; pz <= 1.01; pz += 0.5) L(px * (W / 2 - 0.4 * s), FH / 2, pz * (D / 2 - 0.4 * s), [0.4 * s, FH, 0.4 * s], wood);   // piles
  L(0, FH / 2, 0, [0.4 * s, FH, 0.4 * s], wood);
  L(0, FH + 0.12, 0, [W + 0.6, 0.26, D + 0.4], shade(wood, 1.2));                          // deck
  for (const sx of [-1, 1]) L(sx * W / 2, FH + WH / 2 + 0.25, 0, [0.16, WH, D], { m: MAT.weave, c: shade(wall, 0.95) });   // low woven walls
  for (const sz of [-1, 1]) L(0, FH + WH / 2 + 0.25, sz * D / 2, [W, WH, 0.16], { m: MAT.weave, c: wall });
  L(0, FH + 0.9 * s, -D / 2 - 0.1, [1.3 * s, 1.5 * s, 0.1], 0x1a120c);                        // doorway
  L(0, FH * 0.55, -D / 2 - 1.2 * s, [1.1 * s, 0.14, 2.6 * s], shade(wood, 1.1), [0.72, 0, 0]);   // ladder
  // saddle roof: along the ridge (local z) the ridge sags in the middle and lifts toward both gables; each slice is two
  // slopes that reach down past the walls nearly to the deck
  const R0 = FH + WH + 0.3, N = 9, span = D + 2.4 * s;
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N * 2 - 1, lz = t * span / 2, rise = 2.2 * s * t * t, top = R0 + 3.1 * s + rise, hw = W / 2 + 1.1 * s + rise * 0.25;
    const slope = Math.hypot(hw, top - R0 + 0.4), ang = Math.atan2(top - R0 + 0.4, hw);
    for (const sx of [-1, 1]) L(sx * hw / 2, (top + R0 - 0.4) / 2, lz, [slope + 0.3, 0.32 * s, span / N + 0.12], { m: MAT.thatch, c: shade(roof, 0.95) }, [0, 0, -sx * ang]);
    L(0, top + 0.1, lz, [0.5 * s, 0.35 * s, span / N + 0.1], shade(roof, 0.7));                 // ridge bundle
  }
  // boat-prow gables: the ridge beams sweep on up and out past both ends, a bird finial on each tip
  for (const sz of [-1, 1]) {
    const lz = sz * (span / 2 + 0.9 * s), top = R0 + 3.1 * s + 2.2 * s;
    L(0, top + 0.6 * s, lz, [0.34 * s, 0.34 * s, 2.6 * s], shade(wood, 1.3), [-sz * 0.55, 0, 0]);
    L(0, top + 1.45 * s, lz + sz * 1.0 * s, [0.3 * s, 0.5 * s, 0.6 * s], 0x6a5a3a);                // bird body
    L(0, top + 1.75 * s, lz + sz * 1.35 * s, [0.12 * s, 0.12 * s, 0.7 * s], 0x6a5a3a, [-sz * 0.3, 0, 0]);   // the long beak
    for (const sx of [-1, 1]) L(sx * 0.35 * s, top + 1.5 * s, lz + sz * 0.9 * s, [0.6 * s, 0.08, 0.3 * s], 0x5a4a30, [0, 0, sx * 0.4]);   // spread wings
    L(0, R0 + 1.2 * s, sz * (D / 2 + 0.2), [W * 0.6, 2.2 * s, 0.14], shade(wall, 0.8));      // gable screen
  }
}

// ================================================================ Đỗ Động Giang (ch. III) — appended block
// Marsh-siege dressing for suquan/src/world/maps/dodong.js (any field may use them). Same rules as above: k.props boxes,
// draws from k.r in call order, render only (solid ones on walkable ground need a def.props footprint).
//   chong(k, rect, o)            chông tre: sharpened bamboo stakes driven slantwise into mud / shallows, leaning toward
//                                -Z turned by o.yaw (o = { n = 40, h = 1.6, lean = 0.55, yaw = 0, y })
//   mantlet(k, x, z, yaw, s)     a woven bamboo siege screen propped on two legs (the Đinh siege lines; faces -Z by yaw)
//   ruinedStiltHouse(k, x, z, yaw, s)   nhà sàn cháy: charred piles, a sagging floor, a half-fallen roof frame
//   timberHall(k, x, z, yaw, s)  the warlord's hall: earth plinth, red-brown columns, plank walls, two tiers of dark tile
//   gateHouse(k, x, z, yaw, o)   a timber gate tower over a rampart gap: two post towers, a railed gallery and a roof
//                                spanning the gap (o = { gap = 11, h = 5, s = 1 }); the doors are the map's own
//   stump(k, x, z, s)            a charred dead tree on scorched ground (bare limbs)
export function chong(k, [x0, z0, x1, z1], { n = 40, h = 1.6, lean = 0.55, yaw = 0, y } = {}) {
  const { r: R, props } = k;
  for (let i = 0; i < n; i++) {
    const x = R.range(x0, x1), z = R.range(z0, z1), gy = y ?? k.ground(x, z), hh = h * R.range(0.7, 1.2), a = yaw + R.range(-0.25, 0.25);
    const t = lean + R.range(-0.15, 0.15), dx = -Math.sin(a) * Math.sin(t) * hh / 2, dz = -Math.cos(a) * Math.sin(t) * hh / 2;
    props.push({ s: [0.12, hh, 0.12], p: [x + dx, gy + Math.cos(t) * hh / 2 - 0.2, z + dz], r: [-t, a, 0], c: shade(R.chance(0.3) ? 0x9a9450 : 0x6e7a3a, R.range(0.75, 1.05)) });
    props.push({ s: [0.07, 0.3, 0.07], p: [x + dx * 2.05, gy + Math.cos(t) * hh - 0.18, z + dz * 2.05], r: [-t, a, 0], c: 0xcabb80 });   // cut point
  }
}

export function mantlet(k, x, z, yaw = 0, s = 1) {
  const L = k.local(x, k.ground(x, z), z, yaw), R = k.r, W = 3.2 * s, H = 2.3 * s;
  for (const sx of [-1, 1]) {
    L(sx * W * 0.42, H * 0.5, 0.35 * s, [0.14, H * 1.05, 0.14], 0x3e2c1e, [0.28, 0, 0]);                  // frame posts, leaning back
    L(sx * W * 0.42, 0.55 * s, 0.95 * s, [0.12, 0.12, 1.5 * s], 0x3a2818, [-0.55, 0, 0]);                   // props behind
  }
  for (let i = 0; i < 9; i++) {                                                                            // woven strips
    const y = 0.25 * s + i * H / 9;
    L(0, y, 0.35 * s + y * 0.28, [W, H / 9 + 0.02, 0.12], { m: MAT.weave, c: shade(i % 2 ? 0x8a7a48 : 0x7e7240, R.range(0.8, 1.1)) }, [0.28, 0, 0]);
  }
  if (R.chance(0.5)) for (let q = 0, N = R.int(2, 6); q < N; q++)                                          // arrows stuck in it
    L(R.range(-W * 0.4, W * 0.4), R.range(0.6, H) * s, 0.1, [0.03, 0.03, 0.8], 0x4a3524, [R.range(-0.2, 0.2), R.range(-0.3, 0.3), 0]);
}

export function ruinedStiltHouse(k, x, z, yaw = 0, s = 1) {
  const gy = k.topAt(x, z), L = k.local(x, gy, z, yaw), R = k.r;
  const W = 6 * s, D = 9 * s, FH = 1.8 * s, CH = 0x1e1612, CH2 = 0x2c2018;
  for (const px of [-1, 0, 1]) for (const pz of [-1, -0.33, 0.33, 1]) {
    const hh = FH * R.range(0.55, 1.05);
    L(px * (W / 2 - 0.3), hh / 2, pz * (D / 2 - 0.3), [0.3 * s, hh, 0.3 * s], R.chance(0.5) ? CH : CH2, [R.range(-0.1, 0.1), 0, R.range(-0.12, 0.12)]);
  }
  L(-W * 0.15, FH * 0.6, 0, [W * 0.8, 0.2, D * 0.9], CH2, [0.18, 0, 0.22]);                              // floor, caved in
  for (let i = 0; i < 6; i++) L(R.range(-W / 2, W / 2), FH + R.range(0.3, 1.4), R.range(-D / 2, D / 2), [0.16, R.range(1, 2.4) * s, 0.16], CH, [R.range(-0.5, 0.5), 0, R.range(-0.5, 0.5)]);   // posts
  L(W * 0.15, FH + 1.6 * s, D * 0.1, [0.2, 0.2, D * 0.85], CH, [0, 0, 0.5]);                                 // ridge beam, slumped
  for (let i = 0; i < 5; i++) L(R.range(-W * 0.4, W * 0.4), FH + R.range(0.6, 1.8) * s, -D / 2 + i * D / 4, [W * 0.7, 0.12, 0.12], CH2, [0, 0, R.range(-0.6, 0.6)]);   // rafters
  L(-W * 0.3, FH + 1.0 * s, D * 0.25, [W * 0.6, 0.35, D * 0.45], shade(0x4a3e2a, 0.8), [0.2, 0, 0.6]);      // a sodden flap of thatch
  for (let i = 0; i < 8; i++) L(R.range(-W, W) * 0.6, 0.12, R.range(-D, D) * 0.6, [R.range(0.6, 1.4), 0.2, 0.3], CH, [0, R.range(0, 3), 0]);   // fallen timbers
}

export function timberHall(k, x, z, yaw = 0, s = 1) {
  const gy = k.topAt(x, z), L = k.local(x, gy, z, yaw), R = k.r, W = 15 * s, D = 9 * s, P = 1.0 * s, CH = 4.2 * s;
  L(0, P / 2, 0, [W + 1.6, P, D + 1.6], { m: MAT.block, c: 0x6a5e50 });                                                         // rammed-earth plinth
  L(0, P + 0.03, 0, [W + 1.4, 0.08, D + 1.4], 0x7a6a56);
  for (let q = 0; q < 3; q++) L(0, (q + 1) * P / 3 / 2, -D / 2 - 0.8 - (2 - q) * 0.45, [4.4 * s, (q + 1) * P / 3, 0.45], shade(0x6a5440, 1 + q * 0.04));   // front steps
  for (let i = 0; i <= 5; i++) for (const sz of [-1, 1]) L(-W / 2 + i * W / 5, P + CH / 2, sz * D / 2, [0.42 * s, CH, 0.42 * s], 0x5a2416);   // columns
  for (const sx of [-1, 1]) L(sx * W / 2, P + CH / 2, 0, [0.42 * s, CH, D], 0x5a2416);
  for (let i = 0; i < 5; i++) if (i !== 2) L(-W / 2 + (i + 0.5) * W / 5, P + CH * 0.42, -D / 2 + 0.25, [W / 5 - 0.5, CH * 0.84, 0.12], shade(0x4a3424, R.range(0.85, 1.05)));   // plank walls (open middle bay)
  L(0, P + CH * 0.42, D / 2 - 0.2, [W - 0.4, CH * 0.84, 0.12], 0x3e2c1e);
  for (const sx of [-1, 1]) L(sx * (W / 2 - 0.2), P + CH * 0.42, 0, [0.12, CH * 0.84, D - 0.4], 0x3e2c1e);
  L(0, P + CH * 0.42, -D / 2 + 1.6, [W / 5 - 0.6, CH * 0.84, 0.1], 0x2a1a10);                              // the dark hall behind the open bay
  L(0, P + CH + 0.2, 0, [W + 0.6, 0.4, D + 0.6], 0x4a2a18);                                                 // architrave
  tileRoof(L, W + 4 * s, D + 4.4 * s, P + CH + 0.35, 2.4 * s, 0x2e2a2c);                                    // lower tier
  for (const sx of [-1, 1]) L(sx * (W * 0.32), P + CH + 2.8 * s, 0, [0.3, 0.9 * s, 0.3], 0x4a2a18);          // posts of the upper tier
  L(0, P + CH + 3.0 * s, 0, [W * 0.66, 0.9 * s, D * 0.5], 0x3e2c1e);
  tileRoof(L, W * 0.78, D * 0.72, P + CH + 3.4 * s, 2.2 * s, 0x34302e);                                     // upper tier
  L(0, P + CH + 2.2 * s, -D / 2 - 1.9 * s, [3.2 * s, 1.0 * s, 0.12], 0x1a1210);                             // name board (blank lacquer)
  L(0, P + CH + 2.2 * s, -D / 2 - 1.95 * s, [2.8 * s, 0.7 * s, 0.05], 0x8a6a2a);
}

export function gateHouse(k, x, z, yaw = 0, { gap = 11, h = 5, s = 1 } = {}) {
  const gy = k.ground(x, z), L = k.local(x, gy, z, yaw), R = k.r, T = gap / 2 + 1.7 * s, TH = h + 4.2 * s;
  for (const sx of [-1, 1]) {
    for (const [px, pz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) L(sx * T + px * 1.5 * s, TH / 2, pz * 1.6 * s, [0.42 * s, TH, 0.42 * s], 0x3a2618);   // tower posts
    for (const y of [1.6, h + 0.1]) L(sx * T, y, 0, [3.4 * s, 0.25, 3.6 * s], 0x4a3020);                    // floors
    for (let q = 0; q < 5; q++) L(sx * T, h + 0.6 + q * 0.28, -1.75 * s, [3.3 * s, 0.24, 0.12], shade(0x6e6034, R.range(0.85, 1.05)));   // woven breastwork
    thatch((lx, ly, lz, sz, c, rr) => L(lx + sx * T, ly, lz, sz, c, rr), 4.6 * s, 4.8 * s, TH, 2.0 * s, 0x6e6044);
  }
  L(0, h + 0.15, 0, [gap + 3.4 * s, 0.3, 3 * s], 0x4a3020);                                                // gallery deck over the gap
  for (const sz of [-1, 1]) L(0, h + 1.15, sz * 1.4 * s, [gap + 3.4 * s, 0.14, 0.14], 0x6a2418);           // rails
  for (let q = -3; q <= 3; q++) L(q * gap / 7, h + 0.7, -1.4 * s, [0.14, 0.9, 0.14], 0x5a2016);
  L(0, h - 0.25, -1.45 * s, [gap + 2.6 * s, 0.6, 0.5], 0x3a2618);                                          // lintel beam
  tileRoof(L, gap + 5 * s, 4.2 * s, h + 2.6 * s, 1.6 * s, 0x2e2a2c);                                         // the gallery roof
  for (const sx of [-1, 1]) L(sx * (gap / 2 + 0.2), h + 1.9 * s, 0, [0.3, 1.6 * s, 0.3], 0x3a2618);
}

export function stump(k, x, z, s = 1) {
  const gy = k.topAt(x, z), { r: R, props } = k, H = R.range(1.8, 4.5) * s;
  props.push({ s: [0.7 * s, H, 0.7 * s], p: [x, gy + H / 2, z], r: [R.range(-0.1, 0.1), R.range(0, 3), R.range(-0.1, 0.1)], c: shade(0x1e1814, R.range(0.8, 1.2)) });
  for (let q = 0, N = R.int(2, 4); q < N; q++) {
    const a = R.range(0, TAU), l = R.range(1, 2.4) * s;
    props.push({ s: [0.22 * s, l, 0.22 * s], p: [x + Math.sin(a) * l * 0.35, gy + H * R.range(0.6, 0.95) + l * 0.3, z + Math.cos(a) * l * 0.35], r: [Math.cos(a) * 0.7, 0, -Math.sin(a) * 0.7], c: 0x241c16 });
  }
}

// ================================================================ Chương II · Tây Phù Liệt helpers (appended block;
// owned by the ch. II field, suquan/src/world/maps/tayphuliet.js — other fields may use them too). Same contract as
// above: render-only boxes through the kit k, every random draw from k.r in call order.
//   bambooScreen(k, pts, o)      a light lũy tre for long runs: leaning culms in single boxes and feathery crowns
//                                (o = { gap = 2.2, h = 9 }) — a tenth of bambooHedge's boxes
//   villageGate(k, x, z, yaw, w) cổng làng: two brick piers with little tiled caps, a beam and a curved roof over a w m
//                                opening (piers stand at ±(w/2 + 0.6): give the def their footprints)
//   earthWall(k, pts, o)         lũy đất: a low rammed-earth bank with sharpened bamboo along its crest (o = { h = 1.8, w = 2.4 })
//   stakes(k, pts, o)            chông tre: a band of slanted sharpened bamboo stakes (o = { depth = 2, lean = 0.6 })
//   granary(k, x, z, yaw, s)     kho thóc: a rice barn on stilts with rat-guard discs, woven walls, a deep thatch
//   longHall(k, x, z, yaw, o)    dinh: a warlord's hall on a stone-faced terrace, red columns, a long dark-tile roof with
//                                curled ridge ends, steps on its front (−local z) (o = { w = 22, d = 12, h = 0.9 })
//   gateTower(k, x, z, yaw, w, o) a timber gatehouse astride a w m opening (posts at ±(w/2 + 0.5)), a railed watch room
//                                and a thatch roof; the leaves are the map's own (o = { h = 6 })
//   jetty(k, x, z, yaw, len, o)  bến: a plank landing stage on piles, len m along local z (o = { w = 2.6, y = 0.25 })
//   buffalo(k, x, z, yaw, s)     trâu: a grey water buffalo with swept-back horns, standing or grazing
//   banana(k, x, z, s)           bụi chuối: a banana clump (broad leaves, one hanging bunch)
//   fishTrap(k, x, y, z, yaw)    đó: a conical bamboo fish trap and a net drying between two poles

/** A light lũy tre: every `gap` m a clump of 3-4 culms (one leaning box each) under 2-3 feathery crowns. pts: a
 *  polyline on any ground (stands on topAt). */
export function bambooScreen(k, pts, { gap = 2.2, h = 9 } = {}) {
  const { r: R, props } = k;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], Lg = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d < Lg; d += gap) {
      const t = d / Lg, x = ax + (bx - ax) * t + R.range(-0.5, 0.5), z = az + (bz - az) * t + R.range(-0.5, 0.5), gy = k.topAt(x, z) - 0.1;
      const hh = h * R.range(0.75, 1.15);
      for (let q = 0, N = R.int(3, 4); q < N; q++) {
        const a = R.range(0, TAU), lean = R.range(0.04, 0.16), lx = Math.sin(a) * lean, lz = Math.cos(a) * lean, ox = R.range(-0.5, 0.5), oz = R.range(-0.5, 0.5);
        props.push({ s: [0.16, hh, 0.16], p: [x + ox + lx * hh / 2, gy + hh / 2, z + oz + lz * hh / 2], r: [lz, 0, -lx], c: shade(R.chance(0.25) ? 0x8a9a3a : 0x5a7e34, R.range(0.8, 1.1)) });
      }
      for (let q = 0, N = R.int(2, 3); q < N; q++) {
        const s = R.range(1.8, 3.2);
        props.push({ form: 'spray', n: 5, s: [s, s * R.range(0.5, 0.8), s * R.range(0.7, 1)], p: [x + R.range(-1.2, 1.2), gy + hh * R.range(0.72, 1.02), z + R.range(-1.2, 1.2)], r: [R.range(-0.3, 0.3), R.range(0, 3), R.range(-0.3, 0.3)], c: shade(R.chance(0.3) ? 0x6a8e3a : 0x4e7a30, R.range(0.75, 1.1)) });
      }
    }
  }
}

/** Cổng làng: two square brick piers with tiled caps, a timber beam with a name board and a curved tile roof over the
 *  w m opening (local x across the road). */
export function villageGate(k, x, z, yaw = 0, w = 8) {
  const gy = k.ground(x, z), L = k.local(x, gy, z, yaw), BR = 0x786052, H = 4.6;
  for (const sx of [-1, 1]) {
    const px = sx * (w / 2 + 0.6);
    L(px, H / 2, 0, [1.2, H, 1.2], { m: MAT.brick, c: shade(BR, 1.05) }); L(px, 0.25, 0, [1.5, 0.5, 1.5], 0x6a6058);
    L(px, H + 0.2, 0, [1.6, 0.3, 1.6], 0x4a3a34); L(px, H + 0.55, 0, [0.9, 0.5, 0.9], 0x4a3a34);
    L(px, H + 0.95, 0, [0.4, 0.4, 0.4], 0xc8a050);                                                   // a lotus-bud finial
  }
  L(0, H - 0.5, 0, [w + 1.6, 0.36, 0.5], 0x4a2a1a);                                                  // beam
  L(0, H - 1.05, -0.28, [2.4, 0.7, 0.08], 0x2a1a10); L(0, H - 1.05, -0.33, [2.0, 0.42, 0.04], 0xc8a050);   // name board
  tileRoof(L, w + 2.6, 2.2, H - 0.25, 1.4, 0x4a3a34);
}

/** Lũy đất: a low rammed-earth bank along a ground-following polyline, a grassy top and sharpened bamboo along the
 *  crest. Solid: give the def a carve along it. */
export function earthWall(k, pts, { h = 1.8, w = 2.4 } = {}) {
  const { r: R, props } = k;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], Lg = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az);
    bank(k, pts[i], pts[i + 1], h, w * 1.15, w * 0.55, 0x86684a);
    for (let d = 0; d < Lg; d += 2) {
      const l = Math.min(2.2, Lg - d + 0.2), x = ax + (bx - ax) * (d + l / 2) / Lg, z = az + (bz - az) * (d + l / 2) / Lg, gy = k.ground(x, z) - 0.15;
      const hh = h * R.range(0.85, 1.1);
      R.next(); R.next(); R.next();
      for (let q = 0; q < 6; q++) {                                                                  // the crest of stakes
        const t = (q + R.range(0.1, 0.9)) / 6 - 0.5, sx = x + Math.sin(yaw) * t * l, sz = z + Math.cos(yaw) * t * l, sh = R.range(0.9, 1.5);
        props.push({ s: [0.12, sh, 0.12], p: [sx, gy + h * 0.94 + sh / 2 - 0.1, sz], r: [R.range(-0.25, 0.25), 0, R.range(-0.25, 0.25)], c: shade(0x9a9450, R.range(0.8, 1.1)) });
      }
    }
  }
}

/** Chông tre: a band `depth` m deep (to the right of the polyline's direction) of sharpened stakes, leaning `lean`. */
export function stakes(k, pts, { depth = 2, lean = 0.6 } = {}) {
  const { r: R, props } = k;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], Lg = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / Lg, uz = (bz - az) / Lg;
    for (let d = 0; d < Lg; d += 0.7) for (let e = 0; e < depth; e += 0.8) {
      const x = ax + ux * d + uz * e + R.range(-0.2, 0.2), z = az + uz * d - ux * e + R.range(-0.2, 0.2), hh = R.range(0.9, 1.6), gy = k.topAt(x, z);
      props.push({ s: [0.1, hh, 0.1], p: [x - uz * hh * 0.3, gy + hh * 0.42, z + ux * hh * 0.3], r: [ux * lean, 0, uz * lean], c: shade(0xa09a58, R.range(0.75, 1.05)) });
    }
  }
}

/** Kho thóc: a rice barn raised on six stilts (wooden discs keep the rats off), woven bamboo walls, a deep thatch. */
export function granary(k, x, z, yaw = 0, s = 1) {
  const gy = k.ground(x, z), L = k.local(x, gy, z, yaw), R = k.r, W = 5 * s, D = 6.5 * s, FH = 1.5 * s;
  for (const px of [-1, 1]) for (const pz of [-1, 0, 1]) {
    L(px * (W / 2 - 0.3), FH / 2, pz * (D / 2 - 0.4), [0.34, FH, 0.34], 0x4a3624);
    L(px * (W / 2 - 0.3), FH * 0.62, pz * (D / 2 - 0.4), [0.7, 0.08, 0.7], 0x6a5038);              // rat guard
  }
  L(0, FH + 0.1, 0, [W + 0.3, 0.22, D + 0.3], 0x5e4430);
  L(0, FH + 1.2 * s, 0, [W, 2.2 * s, D], { m: MAT.weave, c: shade(0xae9460, R.range(0.92, 1.05)) });                      // woven walls
  for (let q = -2; q <= 2; q++) L(q * W / 5, FH + 1.2 * s, 0, [0.06, 2.2 * s, D + 0.04], 0x7a6440);   // wall battens
  L(0, FH + 0.9 * s, -D / 2 - 0.04, [1.2 * s, 1.5 * s, 0.08], 0x3a2a1a);                            // hatch
  thatch(L, W + 1.8 * s, D + 2 * s, FH + 2.3 * s, 3.2 * s, 0xa88e52);
  for (let q = 0; q < 3; q++) L(R.range(-W / 2, W / 2), 0.3, -D / 2 - R.range(0.6, 1.4), [0.8, 0.6, 0.6], { c: shade(0xc8b080, R.range(0.85, 1.05)), form: 'blob' });   // rice sacks
}

/** Dinh: a warlord's hall on a stone-faced terrace (h), red columns, a long curved roof of dark tile with dragon-tail
 *  ridge ends, a flight of steps on its front (−local z). w × d: the terrace. */
export function longHall(k, x, z, yaw = 0, { w = 22, d = 12, h = 0.9 } = {}) {
  const gy = k.ground(x, z), L = k.local(x, gy, z, yaw), RED = 0x8a2418, RD = 0x5a160e;
  L(0, h / 2, 0, [w, h, d], { m: MAT.block, c: 0x7a7066 }); L(0, h - 0.04, 0, [w + 0.2, 0.1, d + 0.2], 0x9a8e80);         // terrace + coping
  for (let q = 0; q < 3; q++) L(0, (h / 3) * (q + 0.5), -d / 2 - 0.45 * (3 - q), [6, (h / 3) * (q + 1), 0.45], shade(0x6a6058, 1 + q * 0.03));   // steps
  const CW = w - 3, CD = d - 3, top = h + 4.2;
  for (let i = 0; i <= 6; i++) for (const sz of [-1, 1]) L(-CW / 2 + (CW / 6) * i, h + 2.1, sz * CD / 2, [0.42, 4.2, 0.42], RED);
  for (const sx of [-1, 1]) for (const zz of [-CD / 6, CD / 6]) L(sx * CW / 2, h + 2.1, zz, [0.42, 4.2, 0.42], RED);
  L(0, h + 1.9, CD / 2 - 0.3, [CW, 3.8, 0.2], 0x6a4a30);                                              // back wall
  for (const sx of [-1, 1]) L(sx * (CW / 2 - 0.2), h + 1.9, 0, [0.2, 3.8, CD], 0x6a4a30);
  for (let i = 0; i < 6; i++) L(-CW / 2 + (CW / 6) * (i + 0.5), h + 1.9, -CD / 2 + 0.6, [CW / 6 - 0.6, 3.4, 0.14], i === 2 || i === 3 ? 0x2a1a10 : 0x7a5638);   // lattice doors, two open
  L(0, top - 0.2, -CD / 2, [CW + 0.6, 0.4, 0.4], RD); L(0, top - 0.2, CD / 2, [CW + 0.6, 0.4, 0.4], RD);   // eave beams
  L(0, top + 0.6, -CD / 2 - 0.3, [3.2, 0.9, 0.1], 0x2a1a10); L(0, top + 0.6, -CD / 2 - 0.36, [2.6, 0.6, 0.04], 0xc8a050);   // name board
  tileRoof(L, w + 3, d + 3.5, top, 3.6, 0x3a3230);
  for (const sx of [-1, 1]) {                                                                        // curled dragon-tail ridge ends
    L(sx * (w + 3) * 0.17, top + 4.25, 0, [0.5, 1.2, 0.5], 0x5a4a40, [0, 0, sx * -0.5]);
    L(sx * (w + 3) * 0.2, top + 4.85, 0, [0.4, 0.6, 0.4], 0xc8a050, [0, 0, sx * 0.4]);
  }
}

/** A timber gatehouse astride a w m opening: two pairs of posts, a lintel, a railed watch room and a thatch roof. */
export function gateTower(k, x, z, yaw = 0, w = 9, { h = 6 } = {}) {
  const gy = k.ground(x, z), L = k.local(x, gy, z, yaw), W = 0x4a3020, D = 0x2e1d14;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) L(sx * (w / 2 + 0.5), h / 2, sz * 1.6, [0.7, h, 0.7], W);
  for (const sx of [-1, 1]) for (const yy of [h * 0.35, h * 0.7]) L(sx * (w / 2 + 0.5), yy, 0, [0.3, 0.3, 3.4], D);
  L(0, h, 0, [w + 2.4, 0.6, 4], D);                                                                  // lintel / floor
  for (const sz of [-1, 1]) L(0, h + 0.8, sz * 1.9, [w + 2.4, 0.16, 0.16], W);                         // rails
  for (let i = 0; i <= 8; i++) for (const sz of [-1, 1]) L(-(w + 2.2) / 2 + (w + 2.2) / 8 * i, h + 0.65, sz * 1.9, [0.14, 1.0, 0.14], W);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) L(sx * (w / 2 + 0.6), h + 1.7, sz * 1.6, [0.3, 2.8, 0.3], W);
  thatch(L, w + 4.4, 5.4, h + 3, 2.6, 0x9a8250);
}

/** Bến: a plank landing stage on piles, len m along local z from (x, z), the deck y above the water / ground. */
export function jetty(k, x, z, yaw = 0, len = 14, { w = 2.6, y = 0.25 } = {}) {
  const L = k.local(x, 0, z, yaw), R = k.r;
  for (let d = 0; d < len; d += 0.55) L(0, y, d, [w * R.range(0.95, 1.05), 0.12, 0.48], shade(0x7a5a3a, R.range(0.75, 1.05)), [0, R.range(-0.03, 0.03), 0]);
  for (let d = 0.4; d < len; d += 2.6) for (const sx of [-1, 1]) L(sx * (w / 2 - 0.1), y - 1.3, d, [0.24, 3.2, 0.24], 0x3a2a1c);
  for (const sx of [-1, 1]) L(sx * (w / 2 - 0.1), y + 0.65, len - 0.5, [0.2, 1.4, 0.2], 0x4a3424);  // mooring posts
}

/** Trâu: a grey water buffalo with swept-back horns, standing or grazing (head down). */
export function buffalo(k, x, z, yaw = 0, s = 1) {
  const gy = k.ground(x, z), L = k.local(x, gy, z, yaw), C = shade(0x4a4648, k.r.range(0.85, 1.1)), graze = k.r.chance(0.5);
  const B = { c: C, form: 'blob' }; L(0, 1.05 * s, 0, [1.15 * s, 1.0 * s, 2.4 * s], B); L(0, 1.32 * s, 0.45 * s, [0.85 * s, 0.7 * s, 1.0 * s], B); L(0, 1.15 * s, -0.7 * s, [1.0 * s, 0.85 * s, 0.9 * s], B);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) L(sx * 0.35 * s, 0.35 * s, sz * 0.75 * s, [0.24 * s, 0.7 * s, 0.24 * s], shade(C, 0.8));
  const hy = graze ? 0.55 : 1.2, hz = graze ? 1.45 : 1.35;
  L(0, (hy + 1.1) / 2 * s, (hz - 0.25) * s, [0.55 * s, 0.62 * s, 1.0 * s], B, [graze ? 0.6 : 0.1, 0, 0]); L(0, hy * s, hz * s, [0.5 * s, 0.52 * s, 0.6 * s], B, [graze ? 0.6 : 0, 0, 0]); L(0, (hy - 0.12) * s, (hz + 0.3) * s, [0.34 * s, 0.32 * s, 0.5 * s], { c: shade(C, 0.8), form: 'blob' }, [graze ? 0.6 : 0.2, 0, 0]);
  for (const sx of [-1, 1]) {
    L(sx * 0.45 * s, (hy + 0.35) * s, (hz - 0.2) * s, [0.7 * s, 0.14 * s, 0.14 * s], 0xd8ccb0, [0, sx * 0.3, sx * 0.4]);
    L(sx * 0.75 * s, (hy + 0.5) * s, (hz - 0.45) * s, [0.14 * s, 0.14 * s, 0.5 * s], 0xd8ccb0, [0.5, 0, 0]);
  }
  L(0, 1.0 * s, -1.2 * s, [0.08, 0.8 * s, 0.08], shade(C, 0.7), [0.3, 0, 0]);                         // tail
}

/** Bụi chuối: three or four broad-leafed stems and a hanging bunch (stands on topAt). */
export function banana(k, x, z, s = 1) {
  const gy = k.topAt(x, z), R = k.r, { props } = k;
  for (let q = 0, N = R.int(3, 4); q < N; q++) {
    const px = x + R.range(-0.8, 0.8), pz = z + R.range(-0.8, 0.8), h = R.range(2.4, 3.6) * s;
    props.push({ s: [0.32 * s, h, 0.32 * s], p: [px, gy + h / 2, pz], c: shade(0x6a7a3a, R.range(0.85, 1.05)) });
    for (let l = 0; l < 5; l++) {
      const a = R.range(0, TAU), ln = R.range(1.6, 2.4) * s;
      props.push({ s: [0.7 * s, 0.06, ln], p: [px + Math.sin(a) * ln * 0.45, gy + h - 0.1, pz + Math.cos(a) * ln * 0.45], r: [-R.range(0.2, 0.6), a, 0], c: shade(R.chance(0.2) ? 0x8a7a3a : 0x4e8a34, R.range(0.8, 1.1)) });
    }
  }
  props.push({ s: [0.4 * s, 0.7 * s, 0.4 * s], p: [x + 0.4, gy + 2.0 * s, z], c: 0x6a8a2a });
}

/** Đó: a conical bamboo fish trap at (x, y, z) and a net drying between two poles beside it. */
export function fishTrap(k, x, y, z, yaw = 0) {
  const L = k.local(x, y, z, yaw);
  for (let i = 0; i < 4; i++) L(0, 0.3, i * 0.32, [0.75 - i * 0.15, 0.6 - i * 0.1, 0.34], shade(0xa08a52, 1 - i * 0.05));
  for (const sx of [-1, 1]) L(1.4 + sx * 1.2, 1.1, -1, [0.1, 2.2, 0.1], 0x4a3424);
  L(1.4, 1.4, -1, [2.4, 1.3, 0.04], 0x6a6250); L(1.4, 2.05, -1, [2.6, 0.06, 0.06], 0x4a3424);
}

// ================================================================ Chương I «Hoa Lư» additions (maps/hoalu.js)
//   citadelGate(k, x, z, o)        cổng thành: a citadel gatehouse in the rammed-earth wall — two battered earth bastions
//                                laced with timber, a post-and-lintel passage, a railed timber gate hall (lầu) on the wall
//                                walk under a curved dark-tile roof, a name board on the outer face. Static: the doors are
//                                the map's (build). o = { pass = 7.2 passage width, depth = 10, h = 8, w = 22, yaw = 0 }
//                                (local +z = the outer face). Solid: give the def props footprints for the bastions.
//   parasol(k, x, y, z, s, col)  lọng: a royal tiered parasol on its staff, a fringe of tassels (col = canopy colour)
//   ladder(k, x, z, yaw, h, o)   a scaling ladder leant against a wall face of height h (o = { lean = 0.3, y = ground })
//   stakeRow(k, pts, o)            chông tre: a row of sharpened bamboo stakes in crossed pairs along a polyline, leaning
//                                toward its left side (o = { gap = 1.1, h = 1.8 })
/** Cổng thành: rammed-earth bastions, the passage frame, the gate hall above. Doors not included. */
export function citadelGate(k, x, z, { pass = 7.2, depth = 10, h = 8, w = 22, yaw = 0 } = {}) {
  const gy = k.ground(x, z), L = k.local(x, gy, z, yaw), R = k.r;
  const bw = (w - pass) / 2, EARTH = [0x8a6646, 0x95714e, 0x7e5c40, 0x86684a], LACE = 0x4a3424, D = depth + 1.4;
  // bastions: 0.5 m lifts, battered on the outer three faces (the passage side stays plumb), timber lacing every 4th lift
  for (const sx of [-1, 1]) for (let y = 0, row = 0; y < h - 0.01; y += 0.5, row++) {
    const bat = y * 0.07, lace = row % 4 === 3, wb = bw - bat, cx = sx * (pass / 2 + wb / 2);
    if (lace) { const lc = shade(LACE, R.range(0.85, 1.1)); for (const sz of [-1, 1]) L(cx, y + 0.25, sz * (D / 2 - bat), [wb + 0.1, 0.22, 0.22], lc); L(sx * (pass / 2 + wb), y + 0.25, 0, [0.22, 0.22, D - bat * 2 + 0.1], lc); } else { R.int(0, 3); R.next(); }
    if (row % 3 === 1 && y > 1) for (let q = 0; q < 3; q++) L(cx + R.range(-wb / 3, wb / 3), y + 0.25, (D - bat * 2) / 2 + 0.02, [0.22, 0.2, 0.06], 0x2a1c14);   // putlog holes
  }
  for (const sx of [-1, 1]) L(0, 0, 0, [1, 1, 1], form(EARTH[1], (E) => E.sheet(40, 14, (u, v) => {              // each bastion: one rammed mass, its faces worn
    const y = v * h, bat = y * 0.07, wb = bw - bat, hx = wb / 2, hz = D / 2 - bat, P = 2 * (hx + hz) * 2, a = u * P; let x, z;
    if (a < 2 * hx) { x = -hx + a; z = hz; } else if (a < 2 * hx + 2 * hz) { x = hx; z = hz - (a - 2 * hx); } else if (a < 4 * hx + 2 * hz) { x = hx - (a - 2 * hx - 2 * hz); z = -hz; } else { x = -hx; z = -hz + (a - 4 * hx - 2 * hz); }
    const n = (noise3(x * 0.6 + sx * 9, y * 0.7, z * 0.6, 65) - 0.5) * 0.3, l = Math.hypot(x / hx, z / hz) || 1;
    return [sx * (pass / 2) + sx * wb / 2 + x + (x / hx / l) * n, y, z + (z / hz / l) * n, 0, 0, 0.92 + 0.16 * v];
  }), MAT.earth));
  // passage: jamb posts both sides every 2.5 m, a lintel and ceiling planks, the earth over it up to the wall walk
  const ph = Math.min(6, h - 1.6);
  for (let lz = -depth / 2 + 0.4; lz <= depth / 2; lz += 2.4) for (const sx of [-1, 1]) L(sx * (pass / 2 - 0.2), ph / 2, lz, [0.42, ph, 0.42], 0x3a2618);
  L(0, ph + 0.25, 0, [pass + 0.6, 0.5, depth], 0x2e1e14);
  for (const sz of [-1, 1]) L(0, ph + 0.45, sz * (depth / 2 + 0.1), [pass + 2.2, 0.8, 0.8], 0x4a2f20);                          // lintels, both faces
  L(0, (ph + 0.5 + h) / 2, 0, [pass + 0.2, h - ph - 0.5, depth], { m: MAT.earth, c: shade(EARTH[1], 0.92) });
  // name board on the outer face over the lintel (the map may lay its lettering over it)
  L(0, ph + 1.45, depth / 2 + 0.15, [3.4, 1.15, 0.14], 0x1e1410); L(0, ph + 1.45, depth / 2 + 0.1, [3.8, 1.45, 0.08], 0xa07c34);
  // wall walk deck + timber parapet front and back
  L(0, h + 0.15, 0, [w + 1, 0.3, depth + 0.6], 0x5a4632);
  for (const sz of [-1, 1]) {
    for (let lx = -w / 2; lx <= w / 2 + 0.01; lx += 1.6) L(lx, h + 0.85, sz * (depth / 2 + 0.1), [0.22, 1.4, 0.22], 0x4a3424);
    for (const ry of [0.55, 1.35]) L(0, h + ry, sz * (depth / 2 + 0.1), [w + 0.4, 0.14, 0.12], 0x5a4030);
  }
  // gate hall: red-lacquered posts on stone bases, a railed gallery, woven walls inside, the curved tile roof
  const hw = w - 5, hd = depth - 3.2, fy = h + 0.3, PH = 3.3;
  L(0, fy + 0.12, 0, [hw + 1.2, 0.24, hd + 1.2], 0x4b3d38);
  const nc = 5;
  for (let i = 0; i < nc; i++) for (const sz of [-1, 1]) {
    const lx = -hw / 2 + (i / (nc - 1)) * hw;
    L(lx, fy + 0.2, sz * hd / 2, [0.6, 0.4, 0.6], 0x7a7066);
    L(lx, fy + PH / 2, sz * hd / 2, [0.34, PH, 0.34], 0x7a2418);
  }
  for (const sz of [-1, 1]) {
    L(0, fy + 1.0, sz * (hd / 2 + 0.5), [hw + 0.6, 0.12, 0.12], 0x8a2a1c);                                                 // gallery rail
    for (let lx = -hw / 2; lx <= hw / 2; lx += 1.1) L(lx, fy + 0.6, sz * (hd / 2 + 0.5), [0.1, 0.8, 0.1], 0x6a2016);
    L(0, fy + PH - 0.25, sz * hd / 2, [hw + 0.6, 0.4, 0.3], 0x5a2a1c);                                                     // lintel beam
  }
  L(0, fy + PH * 0.55, 0, [hw - 1.2, PH * 0.9, hd - 1.4], { m: MAT.weave, c: shade(0xa48a58, R.range(0.92, 1.02)) });                          // woven inner walls
  for (let i = 0; i < 3; i++) L(-hw / 3 + i * hw / 3, fy + PH * 0.5, hd / 2 - 0.68, [1.1, 1.6, 0.08], 0x24160e);           // dark openings
  tileRoof(L, hw * 1.32, hd * 1.6, fy + PH, 2.4);
  L(0, fy + PH + 2.95, 0, [hw * 0.5, 0.35, 0.5], 0x2c2a30);                                                               // ridge
}

/** Lọng: a royal parasol — staff, three stacked canopy tiers turned 45° to each other, a fringe of hanging tassels. */
export function parasol(k, x, y, z, s = 1, col = 0xd0a020) {
  const { props } = k, P = 5.2 * s;
  props.push({ s: [0.16 * s, P, 0.16 * s], p: [x, y + P / 2, z], c: 0x5a2a14 });
  for (const [w, dy, h] of [[3.4, 0, 0.75], [2.4, 0.5, 0.55], [1.4, 0.9, 0.45]]) props.push({ s: [1, 1, 1], p: [x, y + P + dy * s, z], ...form(col, (E) => {      // pleated silk tiers
    E.sheet(48, 6, (u, v) => { const a = u * TAU, r = (w / 2) * s * (1 - v) * (1 + 0.02 * Math.cos(a * 16)); return [Math.cos(a) * r, h * s * Math.sin(v * Math.PI / 2), -Math.sin(a) * r, 0, 0, 0.9 + 0.12 * Math.cos(a * 16) + 0.1 * v]; });
    E.color(shade(col, 0.6)); E.sheet(48, 1, (u, v) => { const a = u * TAU, r = (w / 2) * s; return [Math.cos(a) * r, (v - 1) * 0.22 * s, -Math.sin(a) * r, 0, 0]; });
  }) });
  props.push({ form: 'blob', s: [0.25 * s, 0.4 * s, 0.25 * s], p: [x, y + P + 1.45 * s, z], c: 0xe8c860 });
  for (let q = 0; q < 8; q++) { const a = q * Math.PI / 4 + 0.2; props.push({ s: [0.1 * s, 0.9 * s, 0.1 * s], p: [x + Math.sin(a) * 1.6 * s, y + P - 0.45 * s, z + Math.cos(a) * 1.6 * s], c: q % 2 ? 0x8a1e14 : 0xe0b440 }); }
}

/** A scaling ladder of two bamboo rails and rungs, leant against a wall face of height h; (x, z) = its foot, yaw = the
 *  direction it climbs toward (the wall). */
export function ladder(k, x, z, yaw, h, { lean = 0.3, y = k.ground(x, z) } = {}) {
  const len = h / Math.cos(lean) + 0.5, L = k.local(x, y, z, yaw), dz = Math.sin(lean) * len / 2, dy = Math.cos(lean) * len / 2;
  for (const sx of [-0.42, 0.42]) L(sx, dy, dz, [0.13, len, 0.13], 0x7e7a44, [lean, 0, 0]);
  for (let q = 0.5; q < len - 0.3; q += 0.5) L(0, Math.cos(lean) * q, Math.sin(lean) * q, [0.84, 0.07, 0.07], 0x5a4a2a);
}

/** Chông tre: crossed pairs of sharpened bamboo stakes along a polyline, every `gap` m, leaning out to its left side. */
export function stakeRow(k, pts, { gap = 1.1, h = 1.8 } = {}) {
  const R = k.r;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], Lg = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az);
    for (let d = gap / 2; d < Lg; d += gap) {
      if (R.chance(0.12)) continue;
      const x = ax + (bx - ax) * d / Lg, z = az + (bz - az) * d / Lg, L = k.local(x, k.ground(x, z), z, yaw + Math.PI / 2), hh = h * R.range(0.85, 1.15);
      for (const a of [-0.55, 0.55]) {
        L(a * 0.3, hh * 0.42, 0.25, [0.12, hh, 0.12], shade(0x8a8a48, R.range(0.85, 1.1)), [-0.6, 0, a]);
        L(a * 0.3 + Math.sin(a) * hh * 0.45, hh * 0.86, 0.25 + hh * 0.3, [0.08, 0.3, 0.08], 0xc8b878, [-0.6, 0, a]);   // cut tip
      }
      L(0, 0.5, 0, [0.9, 0.1, 0.1], 0x6a6a30);                                                                       // binding rail
    }
  }
}
