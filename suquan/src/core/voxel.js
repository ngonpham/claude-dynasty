// Overlay of src/core/voxel.js: boxesGeometry() reads the same box lists but builds natural shapes from them. A box is
//   · long and square in section → a round pole, trunk or beam;       · green and bushy → a clump of leaf cards;
//   · green, thin and long → a drooping frond;                        · anything else → a block with worn, rounded edges
// and every vertex gets uv (metres, v along the grain) + aMat, the surface world/nature.js textures it with (guessed from
// the colour). A box may say more: { m: MAT.x } names its surface, { form: 'box' | 'blob' | 'leaf' | 'spray' | 'frond' | 'rice' }
// its shape, { build(E) } draws anything in the box's own frame (E: the emitter below; helpers.js-style, viet.js uses it).
// Exports otherwise = the engine's.
import * as THREE from 'three';
import { hash01 } from 'engine/core/rng.js';
import { MAT } from '../world/nature.js';
import { spray } from '../world/flora.js';

export * from 'engine/core/voxel.js';

const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _n = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);

/** Smooth value noise in 3D, 0..1. */
export function noise3(x, y, z, s = 0) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = x - i, g = y - j, h = z - k;
  const u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), w = h * h * (3 - 2 * h), H = (a, b, c) => hash01(i + a, j + b, (k + c) * 7 + s);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(H(0, 0, 0), H(1, 0, 0), u), l(H(0, 1, 0), H(1, 1, 0), u), v), l(l(H(0, 0, 1), H(1, 0, 1), u), l(H(0, 1, 1), H(1, 1, 1), u), v), w);
}

/** Vertex emitter in a movable frame: E.v(x, y, z, nx, ny, nz, u, v) → index (current colour E.col, surface E.mat). */
function emitter() {
  const pos = [], nor = [], col = [], uv = [], mat = [], idx = [];
  const E = {
    pos, nor, col, uv, mat, idx, c: [1, 1, 1], m: 0, cut: false, seed: 0,
    color(hex, k = 1) { _c.set(hex); E.c = [_c.r * k, _c.g * k, _c.b * k]; return E; },
    v(x, y, z, nx, ny, nz, u, w, k = 1) {
      _v.set(x, y, z).applyMatrix4(_m); _n.set(nx, ny, nz).applyQuaternion(_q);
      pos.push(_v.x, _v.y, _v.z); nor.push(_n.x, _n.y, _n.z); col.push(E.c[0] * k, E.c[1] * k, E.c[2] * k); uv.push(u, w); mat.push(E.m);
      return mat.length - 1;
    },
    quad(a, b, c, d) { idx.push(a, b, c, a, c, d); },
    rnd(k) { return hash01(E.seed, k, 31); },
    /** Parametric sheet f(i / nu, j / nv) → [x, y, z, u, v, shade?]; normals from the surface (out: + or −1 flips). */
    sheet(nu, nv, f, out = 1) {
      const P = [];
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) P.push(f(i / nu, j / nv, i, j));
      const at = (i, j) => P[Math.min(nv, Math.max(0, j)) * (nu + 1) + Math.min(nu, Math.max(0, i))], closed = Math.hypot(P[0][0] - P[nu][0], P[0][1] - P[nu][1], P[0][2] - P[nu][2]) < 1e-6;
      const ids = [];
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const l = i === 0 && closed ? at(nu - 1, j) : at(i - 1, j), r = i === nu && closed ? at(1, j) : at(i + 1, j), d = at(i, j - 1), t = at(i, j + 1), p = at(i, j);
        const ax = r[0] - l[0], ay = r[1] - l[1], az = r[2] - l[2], bx = t[0] - d[0], by = t[1] - d[1], bz = t[2] - d[2];
        let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; const q = out / (Math.hypot(x, y, z) || 1); x *= q; y *= q; z *= q;
        ids.push(E.v(p[0], p[1], p[2], x || 0, y || (x || z ? 0 : 1), z || 0, p[3], p[4], p[5] ?? 1));
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i; out > 0 ? E.quad(ids[a], ids[a + 1], ids[a + nu + 2], ids[a + nu + 1]) : E.quad(ids[a + nu + 1], ids[a + nu + 2], ids[a + 1], ids[a]); }
    },
    /** A cut-out card centred at p, spanned by half-vectors a (right) and b (up), lit with normal n. */
    card(p, a, b, n, k = 1, u0 = 0, u1 = 1, v0 = 0, v1 = 1) {
      E.cut = true;
      const q = [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]].map(([s, t, u, w]) => E.v(p[0] + a[0] * s + b[0] * t, p[1] + a[1] * s + b[1] * t, p[2] + a[2] * s + b[2] * t, n[0], n[1], n[2], u, w, k * (t < 0 ? 0.7 : 1)));
      E.quad(q[0], q[1], q[2], q[3]);
    },
    /** Real leaf sprays (world/flora.js) over an ellipsoid of half sizes a, b, c round (x, y, z). */
    clump(x, y, z, a, b, c, size, N, kind = E.rnd(77) < 0.6 ? 'small' : 'isle') {
      const o = { pos: [], nor: [], col: [], uv: [], mat: [], idx: [] }, base = mat.length, tint = E.c.map((v, i) => Math.min(1.5, Math.max(0.45, 0.45 + 0.55 * v / [0.075, 0.13, 0.035][i])));
      E.cut = true;
      for (let i = 0; i < N; i++) {
        const t = (i + 0.5) / N, h = 1 - 1.7 * t, r = Math.sqrt(Math.max(0, 1 - h * h)), w = i * 2.39996 + E.rnd(1) * 6, d = new THREE.Vector3(Math.cos(w) * r, h * 0.8 + (E.rnd(i + 80) - 0.5) * 0.5, Math.sin(w) * r).normalize();
        spray(o, new THREE.Vector3(x + Math.cos(w) * r * a * 0.6, y + h * b * 0.62, z + Math.sin(w) * r * c * 0.6), d, size * (0.55 + 0.25 * E.rnd(i + 2)), new THREE.Vector3(Math.cos(w) * r * 0.8, h + 0.55, Math.sin(w) * r * 0.8).normalize(), kind, (k) => E.rnd(i * 9 + k), 0.66 + 0.4 * (h * 0.5 + 0.5), tint);
      }
      for (let i = 0; i < o.pos.length; i += 3) { _v.fromArray(o.pos, i).applyMatrix4(_m); pos.push(_v.x, _v.y, _v.z); _n.fromArray(o.nor, i).applyQuaternion(_q); nor.push(_n.x, _n.y, _n.z); }
      for (const v of o.col) col.push(v); for (const v of o.uv) uv.push(v); for (const v of o.mat) mat.push(v); for (const v of o.idx) idx.push(v + base);
    },
    /** Rounded lump of half sizes a, b, c round (x, y, z); q > 1 squares it off toward the box, rough = noise. */
    blob(x, y, z, a, b, c, { q = 1, rough = 0, nu = 12, nv = 8 } = {}) {
      const P = (v) => Math.sign(v) * Math.abs(v) ** (1 / q), o = E.seed;
      E.sheet(nu, nv, (u, v) => { const t = u * Math.PI * 2, f = Math.PI * (v - 0.5), cx = P(Math.cos(t)) * P(Math.cos(f)), cz = -P(Math.sin(t)) * P(Math.cos(f)), cy = P(Math.sin(f)), k = 1 + rough * (noise3(cx * 2 + o, cy * 2 + 7, cz * 2 + 3) - 0.5) * 2;
        return [x + a * cx * k, y + b * cy * k, z + c * cz * k, t * a, f * b, 0.8 + 0.25 * cy]; });
    },
    /** Round pole along local axis k (0 x, 1 y, 2 z), half length l, radii r0 (−) → r1 (+). */
    pole(k, l, r0, r1, seg, caps = true) {
      const P = (x, y, z) => (k === 1 ? [x, y, z] : k === 0 ? [y, x, -z] : [x, -z, y]), u0 = E.rnd(3) * 9;
      const ring = (y, r) => { const s = []; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), p = P(c * r, y, q * r), n = P(c, 0, q); s.push(E.v(...p, ...n, u0 + a * r, y + u0)); } return s; };
      const A = ring(-l, r0), B = ring(l, r1);
      for (let i = 0; i < seg; i++) E.quad(A[i], B[i], B[i + 1], A[i + 1]);
      if (caps) for (const [y, r, s] of [[-l, r0, -1], [l, r1, 1]]) {
        const n = P(0, s, 0), o = E.v(...P(0, y, 0), ...n, 0, 0), t = [];
        for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2; t.push(E.v(...P(Math.cos(a) * r, y, Math.sin(a) * r), ...n, Math.cos(a) * r, Math.sin(a) * r)); }
        for (let i = 0; i < seg; i++) s > 0 ? idx.push(o, t[i + 1], t[i]) : idx.push(o, t[i], t[i + 1]);
      }
    },
    /** Block w × h × d with edges rounded by r (0: sharp). skip: engine face indices (±x ±y ±z) left out. */
    block(w, h, d, r, skip) {
      const H = [w / 2, h / 2, d / 2], L = w >= h && w >= d ? 0 : h >= d ? 1 : 2, u0 = E.rnd(5) * 7, id = {};
      for (let a = 0; a < 3; a++) for (const s of [1, -1]) {
        if (skip && skip.includes(a * 2 + (s < 0 ? 1 : 0))) continue;
        const b = (a + 1) % 3, c = (a + 2) % 3, vi = b === L ? b : c, ui = vi === b ? c : b;
        const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
          const p = [0, 0, 0], n = [0, 0, 0]; p[a] = s * H[a]; p[b] = x * (H[b] - r); p[c] = y * (H[c] - r);
          n[a] = 1.0 * s; n[b] = r ? x * 0.34 : 0; n[c] = r ? y * 0.34 : 0; const l = Math.hypot(...n);
          return (id[`${a}${s}${x}${y}`] = E.v(...p, n[0] / l, n[1] / l, n[2] / l, p[ui] + u0, p[vi] + u0));
        });
        s > 0 ? E.quad(q[0], q[1], q[2], q[3]) : E.quad(q[3], q[2], q[1], q[0]);
      }
      if (!r || skip) return;
      // edge strips between faces a and b (their shared edge runs along c), then the eight corners
      const g = (a, s, k) => { const b = (a + 1) % 3, c = (a + 2) % 3; return id[`${a}${s}${k[b]}${k[c]}`]; };
      for (let c = 0; c < 3; c++) { const a = (c + 1) % 3, b = (c + 2) % 3; for (const s of [1, -1]) for (const t of [1, -1]) {
        const k0 = [], k1 = []; k0[a] = k1[a] = s; k0[b] = k1[b] = t; k0[c] = -1; k1[c] = 1;
        const q = [g(a, s, k0), g(b, t, k0), g(b, t, k1), g(a, s, k1)]; s * t > 0 ? E.quad(...q) : E.quad(q[3], q[2], q[1], q[0]);
      } }
      for (const x of [1, -1]) for (const y of [1, -1]) for (const z of [1, -1]) { const k = [x, y, z], t = [g(0, x, k), g(1, y, k), g(2, z, k)]; x * y * z > 0 ? idx.push(...t) : idx.push(t[2], t[1], t[0]); }
    },
  };
  return E;
}

const guess = (c, lo) => { if (c.isColor) c = c.getHex();                                                      // surface from the colour (sRGB)
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255, hi = Math.max(r, g, b), sat = (hi - Math.min(r, g, b)) / (hi || 1);
  if (lo < 0.03 || hi > 235) return MAT.plain;
  if (sat < 0.24 && hi < 66) return MAT.iron;
  if (sat < 0.2) return MAT.rock;
  return r >= g && g >= b && sat < 0.68 ? MAT.wood : MAT.plain;
};
const isGreen = (c) => { if (c.isColor) c = c.getHex(); const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255; return g > r * 1.04 && g > b * 1.25; };

export function boxesGeometry(boxes) {
  const E = emitter();
  // vfx.js clumpGeometry (its KO / impact debris: seven half-cubes with their shared faces skipped) → one broken shard
  if (boxes.length === 7 && boxes.every((b) => b.skip && b.s[0] === 0.5 && b.c.isColor)) boxes = [{ s: [1, 1, 1], p: [0, 0, 0], c: 0xe6e6e6, build(e) { e.m = MAT.plain; e.blob(0, 0, 0, 0.55, 0.26, 0.42, { q: 1.5, rough: 0.45, nu: 7, nv: 4 }); } }];
  const spans = [];                                                            // vertices each box became (userData.spans: per-box attributes)
  boxes.forEach((bx, n) => {
    spans.push(E.mat.length);
    if (bx.c?.c !== undefined) bx = { ...bx, ...bx.c };                       // { c, m, form, build } passed in a colour slot
    const [w, h, d] = bx.s, [lo, md, hi] = [...bx.s].sort((a, b) => a - b), green = isGreen(bx.c), ax = hi === w ? 0 : hi === h ? 1 : 2;
    _q.setFromEuler(_e.set(...(bx.r || [0, 0, 0]))); _m.compose(new THREE.Vector3(...bx.p), _q, ONE);
    E.seed = n * 7 + Math.round((bx.p[0] + bx.p[2]) * 10); E.color(bx.c); E.m = bx.m ?? (green ? MAT.plain : guess(bx.c, lo));
    if (bx.build) return bx.build(E);
    if (E.m === MAT.wood && hi > 0.5) { const q = bx.c.isColor ? bx.c.getHex() : bx.c; if (Math.max(q >> 16, (q >> 8) & 255, q & 255) < 54) E.m = MAT.char; else if (md > 0.42) E.m = MAT.plank; }
    const form = bx.form || (bx.skip ? 'box' : green && lo >= 0.2 && hi >= 0.45 && hi < lo * 5 ? 'leaf' : green && lo < 0.16 && hi >= 1.4 && md >= 0.3 && md < hi * 0.6 ? 'frond'
      : hi >= md * 2.2 && md <= lo * 1.3 && md <= 1 ? 'pole' : 'box');
    if (form === 'blob') E.blob(0, 0, 0, w / 2, h / 2, d / 2, { q: 1.35 });
    else if (form === 'leaf') E.clump(0, 0, 0, w / 2, h / 2, d / 2, Math.min(3, Math.max(0.55, Math.cbrt(w * h * d) * 1.0)), Math.round(Math.min(12, Math.max(4, (w * h + h * d + w * d) * 0.7))));
    else if (form === 'spray') {                                                  // bamboo foliage: drooping sprays round the tip
      E.m = MAT.bamboo;
      const N = (bx.n || 3) * 2 + 1, q = Math.max(1.0, hi * 0.72);
      for (let i = 0; i < N; i++) { const a = i * 2.4 + E.rnd(i) * 0.9, k = 0.62 + 0.38 * E.rnd(i + 9), c = Math.cos(a), s = Math.sin(a), o = (0.15 + 0.5 * E.rnd(i + 5)) * hi * 0.5, y = (E.rnd(i + 17) - 0.6) * q * 1.1, l = q * (0.42 + 0.25 * E.rnd(i + 21));
        E.card([s * o, y, c * o], [c * l, 0, -s * l], [s * 0.3 * l, l * 0.92, c * 0.3 * l], [s * 0.72, 0.45, c * 0.72], k, i % 2 ? 1 : 0, i % 2 ? 0 : 1); }
    } else if (form === 'frond') {                                                // arching rib with leaflets, base at −z
      E.m = MAT.plain;
      const N = 13, wd = Math.max(0.28, md * 1.3), Y = (t) => 0.24 * hi * (1 - (1 - t) ** 2) - 0.42 * hi * t * t;
      for (let i = 0; i < N; i++) for (const s of [-1, 1]) {
        const t = (i + 0.6) / N, z = (t - 0.5) * hi, z1 = z + hi * 0.13, x = s * wd * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.16)), a = E.v(0, Y(t), z, 0, 1, 0, 0, 0, 0.8), b = E.v(0, Y(t + 0.07), z + hi * 0.07, 0, 1, 0, 0, 0, 0.9), c = E.v(x, Y(t) - Math.abs(x) * 0.3, z1, s * 0.4, 0.9, 0, 0, 0, 1.15);
        s > 0 ? E.idx.push(a, b, c) : E.idx.push(c, b, a);
      }
    } else if (form === 'rice') {                                                 // a row of standing blades along the long axis
      E.m = MAT.crop;
      const H = Math.max(0.62, h * 2.6), N = Math.max(1, Math.round(hi / 0.85)), A = ax === 0 ? [1, 0] : [0, 1];
      for (let i = 0; i < N; i++) { const p = ((i + 0.5) / N - 0.5) * hi, l = hi / N * 0.74, a = (i % 2 ? 0.62 : -0.62) + (E.rnd(i) - 0.5) * 0.6, c = Math.cos(a), s = Math.sin(a);
        E.card([A[0] * p, H * 0.42, A[1] * p], [(A[0] * c - A[1] * s) * l, 0, (A[1] * c + A[0] * s) * l], [0, H / 2, 0], [0, 1, 0], 0.9 + 0.25 * E.rnd(i + 3), E.rnd(i + 6) < 0.5 ? 0.002 : 0.498, E.rnd(i + 6) < 0.5 ? 0.498 : 0.002, 0.004, 0.49); }
    } else if (form === 'pole') E.pole(ax, hi / 2, (lo + md) / 4 * 1.08, (lo + md) / 4 * (hi > 3 && md > 0.25 ? 0.86 : 1), md > 0.45 ? 14 : md > 0.2 ? 9 : 6, md > 0.1);
    else E.block(w, h, d, lo >= 0.12 ? Math.min(0.09, lo * 0.16) : 0, bx.skip);
  });
  const g = new THREE.BufferGeometry(), f = (k, a, n) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n));
  f('position', E.pos, 3); f('normal', E.nor, 3); f('color', E.col, 3); f('uv', E.uv, 2); f('aMat', E.mat, 1);
  g.setIndex(E.idx); g.userData.cut = E.cut; g.userData.spans = spans.map((v, i) => (spans[i + 1] ?? E.mat.length) - v);
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}
