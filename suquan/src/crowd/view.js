// Overlay of src/crowd/view.js: the same poses, LOD ranges, culling, telegraphs and hit flashes, drawn with realistic
// soldiers instead of voxel parts. Bodies are four Higgsfield (Meshy) models — cloth head-wrap, conical hat, lacquered
// helmet, officer (also the captains) — skinned to the crowd skeleton J by tools/glb2mesh.py --crowd (crowd/skin/*).
// Every soldier's 13 bone matrices sit in one float texture (a row per soldier); a body set is one instanced draw per
// LOD whose vertex shader blends its bones from that row, so knees, elbows and waists bend smoothly and the whole army is
// a handful of draw calls. The models' pure-magenta cloth is the army colour: the fragment shader dyes it (aAcc).
// Weapons, standards and markers stay rigid instances. Read src/crowd/view.js for the pose and telegraph notes.
import * as THREE from 'three';
import { boxesGeometry } from '../core/voxel.js';
import { skinGeometry } from '../chars/skin.js';
import { ST, KIND, CROWD } from 'engine/crowd/crowd.js';
import { COMBAT } from 'engine/combat/combat.js';
import { hash01 } from 'engine/core/rng.js';
import { HUD_TAG_R } from 'engine/ui/hud.js';
import { ground } from 'engine/world/map.js';
import { palette } from './armies.js';

const WOOD = 0x6b4a2e, STEEL = 0xb4b6b8, BRONZE = 0x9a7838;

// skeleton (soldier space, feet at 0, facing +Z): pelvis 0.86 · waist +0.04 · neck +0.5 · shoulders ±0.235 @ +0.43
// · hips ±0.095 @ -0.02 · knee -0.42 · hand -0.5 from the shoulder
const J = { waist: 0.04, neck: 0.5, shX: 0.235, shY: 0.43, hipX: 0.095, hipY: -0.02, knee: 0.42, hand: 0.5 };

// weapons in weapon space: grip at the origin, +Z along the weapon
const box = (s, p, c) => ({ s, p, c });
/** A blade of diamond section along z: stations [z, y centre, half width], half thickness t. */
const blade = (c, t, st) => ({ s: [t, 0.1, 0.1], p: [0, 0, 0], c, build(E) {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (let i = 0; i < st.length - 1; i++) {
    const [z0, y0, w0] = st[i], [z1, y1, w1] = st[i + 1], n = [sx * 0.85, sy * 0.5, 0], th = (w) => sx * t * Math.min(1, w / 0.02), k = sy > 0 ? 1.08 : 0.9;
    const q = [E.v(th(w0), y0, z0, ...n, 0, 0, k), E.v(0, y0 + sy * w0, z0, ...n, 0, 0, k * 1.2), E.v(0, y1 + sy * w1, z1, ...n, 0, 0, k * 1.2), E.v(th(w1), y1, z1, ...n, 0, 0, k)];
    sx * sy > 0 ? E.quad(q[0], q[1], q[2], q[3]) : E.quad(q[3], q[2], q[1], q[0]);
  } } });
/** A horsehair tassel hanging from (0, 0, z). */
const tassel = (c, z, r = 0.05, l = 0.2) => ({ s: [r, l, r], p: [0, -l * 0.42, z], c, build(E) {
  E.sheet(9, 5, (u, v) => { const a = u * Math.PI * 2, q = r * (0.45 + 0.75 * Math.sin(Math.PI * Math.min(1, v * 0.8 + 0.12))) * (1 + 0.14 * Math.sin(a * 4)); return [Math.cos(a) * q, l * (0.5 - v), Math.sin(a) * q, 0, 0, 1.1 - 0.5 * v]; }, -1); } });
/** Weapons in palette C's accents (tassels: C.weapon, shield face: C.shield). */
function weaponGeos(C) {
  const spear = boxesGeometry([
    box([0.034, 0.034, 2.0], [0, 0, 0.38], WOOD), box([0.05, 0.05, 0.12], [0, 0, -0.6], 0x3a2a20), box([0.05, 0.05, 0.13], [0, 0, 1.4], BRONZE), tassel(C.weapon, 1.34),
    blade(STEEL, 0.012, [[1.44, 0, 0.016], [1.5, 0, 0.042], [1.6, 0, 0.034], [1.75, 0, 0.002]]),
  ]);
  const sword = boxesGeometry([
    box([0.034, 0.034, 0.24], [0, 0, -0.02], 0x2a1d16), box([0.05, 0.05, 0.12], [0, 0, -0.14], BRONZE), box([0.045, 0.13, 0.03], [0, 0, 0.1], BRONZE),
    blade(STEEL, 0.009, [[0.11, 0, 0.034], [0.45, 0.004, 0.038], [0.7, 0.02, 0.046], [0.8, 0.036, 0.034], [0.89, 0.062, 0.002]]),
  ]);
  const glaive = boxesGeometry([
    box([0.042, 0.042, 2.3], [0, 0, 0.45], 0x4a2e1e), box([0.06, 0.06, 0.14], [0, 0, 1.6], BRONZE), box([0.055, 0.055, 0.14], [0, 0, -0.66], BRONZE), tassel(C.weapon, 1.52, 0.07, 0.24),
    blade(STEEL, 0.014, [[1.64, 0, 0.03], [1.78, 0.02, 0.075], [1.98, 0.05, 0.085], [2.14, 0.1, 0.06], [2.29, 0.17, 0.002]]),
  ]);
  const pole = boxesGeometry([
    box([0.045, 0.045, 3.5], [0, 0, 0.9], WOOD), box([1.0, 0.035, 0.035], [0.45, 0, 2.55], WOOD),
    blade(BRONZE, 0.02, [[2.64, 0, 0.02], [2.72, 0, 0.05], [2.9, 0, 0.002]]), tassel(C.weapon, 2.6, 0.06, 0.26),
  ]);
  // round lacquered-rattan shield strapped to the forearm: a shallow dome in front of it, facing +Z of the hand frame
  const shield = (seg, rings) => {
    const R = 0.29, z = (r) => 0.13 - 0.055 * (r / R) ** 2, band = (c, r0, r1, n, lift = 0, k = () => 1) => ({ s: [R, R, 0.05], p: [0, 0.12, 0], c, build(E) {
      E.sheet(seg, n, (u, v) => { const a = u * Math.PI * 2, r = r0 + (r1 - r0) * v; return [Math.cos(a) * r, Math.sin(a) * r, z(r) + lift * Math.sin(Math.PI * v), 0, 0, k(a, r)]; }, -1); } });
    return boxesGeometry([
      band(C.shield[0], 0.05, 0.27, rings, 0, (a, r) => (0.88 + 0.12 * Math.sin(r * 160)) * (Math.cos(a * 4) > 0 ? 1.12 : 0.8)), band(BRONZE, 0.262, 0.295, 2, 0.014), band(0xc8a050, 0.15, 0.17, 2, 0.006), band(0xe0b860, 0, 0.062, 3, 0, (a, r) => 1.1),
      { s: [R, R, 0.05], p: [0, 0.12, 0], c: 0x4a3424, build(E) { E.sheet(seg, 1, (u, v) => { const a = u * Math.PI * 2, r = 0.29 * v; return [Math.cos(a) * r, Math.sin(a) * r, z(r) - 0.012, 0, 0, 0.7]; }, 1); } },
    ]);
  };
  return { spear, sword, glaive, pole, shield: shield(28, 6), mid_shield: shield(16, 2), far_shield: shield(8, 1) };
}

/** Rigid crowd geometries: foe weapons (palette gp), ally weapons (ap, 's_'), marker, glint. */
function buildCrowdGeometries(gp, ap) {
  const g = { ...weaponGeos(gp) };
  for (const [k, geo] of Object.entries(weaponGeos(ap))) g['s_' + k] = geo;           // allies: their own tassels / shields
  // officer marker ▼: a gold-rimmed red spearhead turning over his head
  g.marker = boxesGeometry([{ s: [0.4, 0.4, 0.1], p: [0, 0, 0], c: 0xe02a18, build(E) {
    const cone = (r, y0, y1, c) => { E.color(c); E.sheet(4, 1, (u, v) => { const a = u * Math.PI * 2, q = r * (1 - v); return [Math.cos(a) * q, y0 + (y1 - y0) * v, Math.sin(a) * q * 0.45, 0, 0]; }, 1); };
    cone(0.26, 0, -0.3, 0xe02a18); cone(0.26, 0, 0.07, 0xffd070);
  } }]);
  // glint: a 3-axis star (reads from any camera angle)
  g.glint = boxesGeometry([0, 1, 2].map((k) => ({ s: [1, 0.1, 0.1], p: [0, 0, 0], c: 0xffffff, build(E) { for (const s of [1, -1]) E.pole(k, 0.5, s > 0 ? 0 : 0.07, s > 0 ? 0.07 : 0, 4, false); } })));
  return g;
}

// ---------------------------------------------------------------- bodies
// bone order of the crowd records (tools/glb2mesh.py CJ)
const BONES = 13, _bodies = new Map();
const BEND = Math.atan2(Math.sqrt(0.265 ** 2 - 0.25 ** 2), 0.25), ELBOW = [0, -0.25, -Math.sqrt(0.265 ** 2 - 0.25 ** 2)];   // resting elbow: two .265 links between shoulder and hand
/** Body model `id` (wrap | hat | helm | officer): { lods: [geometry × 3], L: [Matrix4 × 13], map }. */
function loadBody(id) {
  if (!_bodies.has(id)) _bodies.set(id, (async () => {
    const tex = new THREE.TextureLoader().loadAsync(new URL(`./skin/${id}.jpg`, import.meta.url).href);
    const { SKIN } = await import(`./skin/${id}.js`), map = await tex;
    map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    return { lods: SKIN.lods.map(skinGeometry), L: SKIN.L.map((m) => new THREE.Matrix4().fromArray(m)), map };
  })().catch((e) => { _bodies.delete(id); throw e; }));
  return _bodies.get(id);
}
/** A posed soldier baked into one static geometry with vertex colours (LOD l of body `id`, magenta cloth dyed coat): the
 *  reserve ranks (standing, spear in hand) and the fallen (lie: on the back). Origin at the feet, facing +Z. */
export async function bakeFigure(id, coat, { l = 2, lie = false } = {}) {
  const { lods, L, map } = await loadBody(id), g = lods[l], P = g.attributes.position, N = P.count, U = g.attributes.uv, I = g.attributes.skinIndex, W = g.attributes.skinWeight;
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(map.image, 0, 0, 512, 512);
  const px = cx.getImageData(0, 0, 512, 512).data, dye = new THREE.Color(coat).multiplyScalar(1.7), c = new THREE.Color();
  const M = (parent, x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z).premultiply(parent);
  const root = new THREE.Matrix4(); if (lie) root.makeRotationX(-Math.PI / 2).setPosition(0, 0.14, 0.4); else root.makeTranslation(0, 0.88, 0);
  const torso = M(root, 0, J.waist, 0), J13 = [root, torso, M(torso, 0, J.neck, 0, 0, lie ? 0.6 : 0, 0)];
  for (const [s, ax, az] of [[1, lie ? -0.2 : -0.05, lie ? 1.0 : 0.16], [-1, lie ? -0.3 : -0.75, lie ? -0.7 : -0.12]]) {
    const arm = M(torso, s * J.shX, J.shY, 0, ax, 0, az), th = M(root, s * J.hipX, J.hipY, 0, lie ? 0.05 : 0, 0, s * (lie ? 0.22 : 0.07));
    J13.push(M(arm, 0, 0, 0, BEND), M(arm, ...ELBOW, -BEND), M(arm, 0, -J.hand, 0), th, M(th, 0, -J.knee, 0, lie && s > 0 ? 0.5 : 0));
  }
  J13.forEach((m, k) => m.multiply(L[k]));
  const pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), col = new Float32Array(N * 3), v = new THREE.Vector3(), t = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    t.set(0, 0, 0); n.set(0, 0, 0);
    for (let q = 0; q < 4; q++) { const w = W.getComponent(i, q); if (!w) continue; const m = J13[I.getComponent(i, q)]; t.addScaledVector(v.fromBufferAttribute(P, i).applyMatrix4(m), w); n.addScaledVector(v.fromBufferAttribute(g.attributes.normal, i).transformDirection(m), w); }
    t.toArray(pos, i * 3); n.normalize().toArray(nor, i * 3);
    const o = (Math.min(511, Math.max(0, Math.floor(U.getY(i) * 512))) * 512 + Math.min(511, Math.max(0, Math.floor(U.getX(i) * 512)))) * 4;
    c.setRGB(px[o] / 255, px[o + 1] / 255, px[o + 2] / 255, THREE.SRGBColorSpace);
    if (Math.min(c.r, c.b) - c.g > 0.06) c.copy(dye).multiplyScalar(0.25 + 1.5 * Math.max(c.r, c.b));
    c.toArray(col, i * 3);
  }
  const parts = [{ pos, nor, col, idx: g.index.array }];
  if (!lie) {                                                                // his spear, butt on the ground
    const hand = new THREE.Vector3(0, 0, 0).applyMatrix4(M(M(torso, -J.shX, J.shY, 0, -0.75, 0, -0.12), 0, -J.hand, 0)), sp = boxesGeometry([{ s: [0.034, 2.4, 0.034], p: [hand.x, 1.2, hand.z], c: WOOD }, { s: [0.05, 0.3, 0.02], p: [hand.x, 2.5, hand.z], c: STEEL }]);
    parts.push({ pos: sp.attributes.position.array, nor: sp.attributes.normal.array, col: sp.attributes.color.array, idx: sp.index.array });
  }
  const out = new THREE.BufferGeometry(), idx = []; let base = 0;
  for (const p of parts) { for (const k of p.idx) idx.push(k + base); base += p.pos.length / 3; }
  const join = (k) => { const a = new Float32Array(base * 3); let o = 0; for (const p of parts) { a.set(p[k], o); o += p[k].length; } return new THREE.BufferAttribute(a, 3); };
  out.setAttribute('position', join('pos')); out.setAttribute('normal', join('nor')); out.setAttribute('color', join('col')); out.setIndex(idx);
  out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(base * 2), 2)); out.setAttribute('aMat', new THREE.BufferAttribute(new Float32Array(base), 1));
  out.computeBoundingSphere();
  return out;
}
/** Fill placeholder geometry `into` (same attribute set) with a baked figure once its body is in. */
export const bakeInto = (into, ...a) => bakeFigure(...a).then((g) => { for (const [k, v] of Object.entries(g.attributes)) into.setAttribute(k, v); into.setIndex(g.index); into.boundingSphere = g.boundingSphere; }, (e) => console.error('figure', e));
const bodyOf = (P) => P.headgear === 'wrap' || P.headgear === 'hat' ? P.headgear : 'helm';
/** Fetch the bodies an army pair needs (main.js waits for it under the loading card). */
export const crowdReady = ({ foe, ally }) => Promise.all([...new Set([bodyOf(palette(foe).grunt), bodyOf(palette(ally).grunt), 'officer'])].map(loadBody));

/** Teach a material (or its shadow twin) to place vertices by the bone texture. */
function boneSkin(sh, uBones) {
  sh.uniforms.tBones = uBones;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
      uniform highp sampler2D tBones; attribute float aRow; attribute vec4 skinIndex; attribute vec4 skinWeight;
      mat4 cBone(float j) { ivec2 p = ivec2(int(j + 0.5) * 3, int(aRow + 0.5)); return transpose(mat4(texelFetch(tBones, p, 0), texelFetch(tBones, p + ivec2(1, 0), 0), texelFetch(tBones, p + ivec2(2, 0), 0), vec4(0.0, 0.0, 0.0, 1.0))); }`)
    .replace('#include <uv_vertex>', `#include <uv_vertex>
      mat4 cM = cBone(skinIndex.x) * skinWeight.x + cBone(skinIndex.y) * skinWeight.y + cBone(skinIndex.z) * skinWeight.z + cBone(skinIndex.w) * skinWeight.w;`)
    .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mat3(cM) * normal);')
    .replace('#include <begin_vertex>', 'vec3 transformed = (cM * vec4(position, 1.0)).xyz;');
}

/** An army standard: glyph in ink on a bg cloth (lighter panel behind the character, gold edging, swallow tail). */
function flagTexture(glyph, bg, ink = '#1a0f0c') {
  const K = 8, c = document.createElement('canvas'); c.width = 64 * K; c.height = 112 * K;
  const g = c.getContext('2d'); g.scale(K, K);
  g.fillStyle = bg; g.fillRect(0, 0, 64, 112);
  for (let i = 0; i < 112 * 2; i++) { g.fillStyle = i & 1 ? 'rgba(0,0,0,0.05)' : 'rgba(255,240,215,0.04)'; g.fillRect(0, i / 2, 64, 0.5); }   // weave
  g.fillStyle = '#d8ac58'; g.fillRect(0, 0, 64, 4); g.fillRect(0, 0, 3, 112); g.fillRect(61, 0, 3, 112);
  g.fillStyle = 'rgba(255,225,180,0.2)'; g.fillRect(9, 15, 46, 62);                    // lighter panel behind the character
  g.strokeStyle = '#d8ac58'; g.lineWidth = 0.8; g.strokeRect(9, 15, 46, 62);
  g.fillStyle = ink;
  g.font = 'bold 44px "Xingkai SC","STXingkai","Kaiti SC","STKaiti","KaiTi","Songti SC",serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(glyph, 32, 46);
  g.globalCompositeOperation = 'destination-out';                                    // swallow-tail bottom
  g.beginPath(); g.moveTo(14, 112); g.lineTo(32, 88); g.lineTo(50, 112); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// pose channels (per soldier): torso, head, armR, armL, thighR, thighL (rx,ry,rz) · shinR, shinL (rx) · weapR, weapL (rx,ry,rz)
const TO = 0, HE = 3, AR = 6, AL = 9, TR = 12, TL = 15, SR = 18, SL = 19, WR = 20, WL = 23, NCH = 26;
const GROUP = [0, 1, 2, 3, 2];                  // kind → pose group: 0 spear, 1 sword+shield, 2 glaive, 3 standard-bearer
const TIP = [1.72, 0.86, 2.25, 2.7];             // weapon tip distance along +Z per group
const h01 = (i, k = 0) => (((i + 1) * 2654435761 + k * 40503) >>> 0) / 4294967296;
const legH = (a, bb, rz) => (0.42 * Math.cos(a) + 0.42 * Math.cos(a + bb)) * Math.cos(rz);   // hip → sole height
const smoothstep = THREE.MathUtils.smoothstep;

// ---- recoil pose (hit-impact): the DW flinch. A struck soldier snaps its head back and throws its arms up and back
// within ≈ 2 sf, stumbles with one knee up, holds for ≈ 12 sf, then drops back to guard. There are three variants per
// soldier (both arms flung up and wide / one arm up with a twist / doubled over), mirrored, with jittered amplitude and
// snap speed, so a 15-body band reads as a rippling wave, not clones. Channel values are (rx, ry, rz): torso/head rx < 0
// leans back; arm rx ≈ -2.5 is raised overhead, arm rz pushes it out (right arm < 0, left arm > 0); thigh rx < 0 swings
// the knee forward; shin = knee bend; weapon angles are relative to the hand.
const RECOIL = [
  { // thrown back, both arms flung up and back, one knee kicked up
    TO: [-0.78, 0, 0.06], HE: [-0.75, 0, 0], AR: [-2.4, 0.2, -0.95], AL: [-2.3, -0.2, 1.0],
    TR: [0.32, 0, -0.14], TL: [-0.6, 0, 0.2], SR: 0.2, SL: 1.0, WR: [1.1, 0, 0], WL: [0.5, 0, 0] },
  { // twisted: one arm flung up and back, the other thrown out wide, head turned away
    TO: [-0.62, 0.55, 0.2], HE: [-0.65, -0.35, 0.1], AR: [-2.85, 0, -0.35], AL: [-0.95, 0, 1.35],
    TR: [0.4, 0, -0.18], TL: [-0.35, 0, 0.3], SR: 0.35, SL: 0.7, WR: [1.3, 0, 0], WL: [0.3, 0, 0] },
  { // doubled over the blow, arms thrown forward and out, knees buckling
    TO: [0.72, 0, 0.1], HE: [0.2, 0.25, 0], AR: [-1.35, 0, -0.75], AL: [-1.25, 0, 0.8],
    TR: [-0.55, 0, -0.2], TL: [-0.2, 0, 0.18], SR: 1.1, SL: 0.8, WR: [0.9, 0, 0], WL: [0.4, 0, 0] },
];

/** Recoil pose targets for a HURT / KNOCK soldier into T. Returns the blend rate (1/s), or 0 once the recoil is over
 *  (the caller then blends back to its guard stance). */
function recoilPose(T, i, s, t, sd) {
  const knock = s === ST.KNOCK, hold = knock ? 16 : 12;
  if (t >= hold) return 0;
  const r = hash01(i, 97), v = RECOIL[r < 0.5 ? 0 : r < 0.82 ? 1 : 2];
  const amp = 0.88 + 0.24 * hash01(i, 98), m = sd;               // m = -1 mirrors left ↔ right
  const drift = Math.min(t, 8) * 0.03;                           // the blow keeps carrying the arms back a little
  const put = (k, a, x = 0) => { T[k] = (a[0] - x) * amp; T[k + 1] = a[1] * amp * m; T[k + 2] = a[2] * amp * m; };
  put(TO, v.TO, drift); put(HE, v.HE);
  // limbs: mirrored soldiers swap sides (a roll that pushes the right arm out pushes the left arm out when negated)
  put(m > 0 ? AR : AL, v.AR, drift); put(m > 0 ? AL : AR, v.AL, drift);
  put(m > 0 ? TR : TL, v.TR); put(m > 0 ? TL : TR, v.TL);
  T[m > 0 ? SR : SL] = v.SR; T[m > 0 ? SL : SR] = v.SL;
  T[WR] = v.WR[0]; T[WL] = v.WL[0];
  if (knock) {                                                   // officers: stumbling steps back
    const st = Math.sin(t * 0.5) * 0.35;
    T[TL] += st; T[TR] -= st;
  }
  // snap in on the contact frames (per-soldier speed → the band ripples), then hold
  return t < 2 ? 55 + 45 * hash01(i, 99) : 16;
}

// Sight cone (camera r4): the hero's chest, written each render by update(). Fragments inside the cone from the lens to
// him (radius sightR m at his body, narrowing to the lens) and more than sightGap m in front of him are cut, so the
// front rank of a mob no longer hides him (DW8 fades the soldiers between camera and player). The ring beside and
// beyond him stays drawn.
const uSight = { value: new THREE.Vector3() }, sightR = 1.1, sightGap = 0.8;
/** fx r5: a second sight cone to the Musou dragon's head (xyz world, w = radius at the head, 0 = off; musou/view.js writes it),
 *  so the fan it tears through doesn't hide its face on the contact frames. */
export const dragonSight = new THREE.Vector4();
const uSight2 = { value: dragonSight };

/** Dithered dissolve for fragments closer than `near` metres to the camera or inside the sight cone (DW-style: nothing
 *  blocks the lens or the hero). */
function nearFade(material, near, extra, key = '') {   // key: tells materials with the same shader apart (own uniforms)
  material.customProgramCacheKey = () => `crowd-fade-${near}-${!!extra}${key}`;
  material.onBeforeCompile = (sh) => {
    if (extra) extra(sh);
    sh.uniforms.uSight = uSight; sh.uniforms.uSight2 = uSight2;
    sh.vertexShader = 'varying vec3 vCrowdWP;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 cwp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        cwp = instanceMatrix * cwp;
      #endif
      vCrowdWP = (modelMatrix * cwp).xyz;`);
    sh.fragmentShader = `varying vec3 vCrowdWP;
uniform vec3 uSight; uniform vec4 uSight2;
float crowdSight(vec3 sP, vec3 tgt, float r, float gap) {   // 0 inside the cone lens → tgt (radius r at tgt), up to gap m short of it
  vec3 ax = tgt - cameraPosition; float l = length(ax), t = dot(sP, ax) / (l * l);
  return t > 0.0 && t < 1.0 - gap / l ? smoothstep(r * t * 0.9, r * t * 1.05, length(sP - ax * t)) : 1.0;
}
` + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      // camera part (r3): a clean cut at ≈1.3 × near with a thin dithered rim, not a wide screen-door band (under the
      // DoF a wide per-pixel dissolve turned near soldiers and banners into a coarse mosaic)
      float cfade = smoothstep(${(near * 1.27).toFixed(2)}, ${(near * 1.33).toFixed(2)}, distance(vCrowdWP, cameraPosition));
      vec3 sP = vCrowdWP - cameraPosition;
      cfade = min(cfade, crowdSight(sP, uSight, ${sightR.toFixed(2)}, ${sightGap.toFixed(2)}));
      if (uSight2.w > 0.0) cfade = min(cfade, crowdSight(sP, uSight2.xyz, uSight2.w, 0.9));
      if (cfade < 1.0 && cfade < fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard;`);
  };
}

// ---- hit readability (hit-impact): the victim flash, a per-instance "aHit" term patched into the crowd material. The
// contact frame pops white-hot silhouette edges over a lifted body for 1 rendered frame (local: a band of 10 struck
// soldiers must not merge into one white blob). Then a warm wash is blended into the lit albedo (≤ 0.22, so the soldiers
// stay dark), with a bright emissive rim on the faces that turn away from the camera (the silhouette edges). It decays
// quadratically over ≈ 10 sf: gold on a hit, deep amber on a heavy hit, red on the killing blow (the DW8 yellow wash; the
// killing blow keeps the armour dark under a hotter red ember rim — fx r3). Weapons stay untinted (write() zeroes the
// glow for them). KO'd bodies keep a red ember rim while airborne, so the blow-away fans read over a dark crowd. The hero
// stays the lightest large mass (hero luma ≈ 1.3-1.6× the tinted soldiers in combo-normal). The recoil pose: recoilPose.
// Driven by crowd.flash[i] (set by combat on the hit frame), crowd.hitHeavy[i], crowd.kod[i], crowd.st[i].
/** Adds `aHit` (vec3 tint colour × strength; > 1 = white pop) to a MeshStandardMaterial via onBeforeCompile. */
function patchHitMaterial(mat) {
  const prev = mat.onBeforeCompile, key = mat.customProgramCacheKey() + '|hitfx3';   // chain other parts' patches
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = function (sh, renderer) {
    prev.call(this, sh, renderer);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aHit;\nvarying vec3 vHit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHit = aHit;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHit;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float hitA = max(vHit.r, max(vHit.g, vHit.b));
        float hitRim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
        if (hitA > 1.01) {                                            // contact frame: white-hot edges, lifted body
          // (fx r3: thinner edge, less lift — a sweep of 8+ contacts turned the struck rank into white mannequins)
          // (fx r3 acc: on voxel boxes every side face is edge-on (rim 1), so the rim term lit whole bodies — a softer rim over
          // a small lift; the pop is capped to one rendered frame in hitGlow, however long the hitstop)
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), 0.05);
          totalEmissiveRadiance += (vHit - 1.0) * (0.05 + 0.5 * hitRim * hitRim * hitRim * hitRim);
        } else if (hitA > 0.0) {
          vec3 hitC = vHit / hitA;
          float hitL = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          // lit wash: albedo toward the tint, brighter where the albedo is brighter (skin, plates), so shading stays
          // fx r3: red tints (killing blow, KO ember) keep the armour dark — the cue is a hot ember rim on the silhouette,
          // not an albedo wash / flat glow (mass launches read as salmon-pink mannequins)
          float hitRed = clamp((0.45 - hitC.g) * 4.0, 0.0, 1.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, hitC * (0.33 + 1.3 * hitL), 0.13 * hitA * (1.0 - 0.85 * hitRed));   // (fx r3 acc: 0.22 → 0.13, struck ranks went tan / salmon)
          float hitFlat = 0.04 + 0.04 * hitRed;
          totalEmissiveRadiance += hitC * hitA * (hitFlat + (0.55 + 0.7 * hitRed) * hitRim * hitRim * hitRim * hitRim);   // (fx r3 acc: rim⁴, voxel sides are all edge-on)
        }`);
  };
}

const HOT = [1.55, 1.53, 1.5], GOLD = [1.0, 0.6, 0.12], AMBER = [1.0, 0.4, 0.07], KILL = [1.0, 0.25, 0.12];   // HOT: 1 + white emissive
const EMBER = 0.3;                                                 // KO'd bodies keep a dim red rim until they land

export function createCrowdView(scene, game) {
  const crowd = game.crowd, N = crowd.T, NW = crowd.N;          // N: every soldier (foe army + allies ≥ NW)
  const { foe, ally } = game.army, fp = palette(foe), ap = palette(ally).grunt;
  const geos = buildCrowdGeometries(fp.grunt, ap);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.25 });   // weapons
  // accent gains per hue (red, green, blue, purple): the max of the two armies' glow (armies.js)
  const uGlow = { value: new THREE.Vector4(...foe.glow.map((v, k) => Math.max(v, ally.glow[k]))) };
  nearFade(mat, 2.4, (sh) => {
    // backlit golden hour: a little self-light keeps the army from reading as black blocks, and the armies' accent
    // colours (headbands, crests, tassels, sashes) glow enough to read as a pattern at distance and at night. The hue
    // masks are disjoint (red: 魏 · green: 蜀 / 劉 · blue: 曹 · purple: 董); dark coats stay under them
    sh.uniforms.uGlow = uGlow;
    sh.fragmentShader = 'uniform vec4 uGlow;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #ifdef USE_COLOR
        vec4 cHue = vec4(smoothstep(0.3, 0.5, vColor.r - max(vColor.g, vColor.b)),
          smoothstep(0.15, 0.35, vColor.g - max(vColor.r, vColor.b)), smoothstep(0.15, 0.35, vColor.b - max(vColor.r, vColor.g)),
          smoothstep(0.08, 0.2, min(vColor.r, vColor.b) - vColor.g));
        totalEmissiveRadiance += vColor.rgb * (0.08 + dot(cHue, uGlow));
      #endif`);
  });
  patchHitMaterial(mat);                                     // hit-impact: victim flash/tint
  // rendered frames soldier i has shown the hot pop for (write() runs each visible flashing soldier once a render): the
  // flash counter holds through hitstop (6-8 sf on heavy hits), so the pop is cut to 1 frame here (fx r3 acc)
  const popN = new Uint8Array(N);
  /** Tint of soldier i this frame (colour × strength, or HOT on the contact frame), written into out[0..2]. */
  const hitGlow = (i, out) => {
    const fl = crowd.flash[i], ember = crowd.kod[i] && crowd.st[i] === ST.AIR ? EMBER : 0;
    if (fl <= 0 && !ember) { popN[i] = 0; out[0] = out[1] = out[2] = 0; return; }
    const heavy = crowd.hitHeavy[i];
    const D = COMBAT.tintFrames - 1 + (heavy ? 3 : 0);               // flash value on the frame a fresh hit shows
    if (fl >= D) { if (!popN[i]) { popN[i] = 1; out[0] = HOT[0]; out[1] = HOT[1]; out[2] = HOT[2]; return; } }
    else popN[i] = 0;
    const u = Math.min(1, Math.min(fl, D - 1) / (D - 1)), k = Math.max(ember, u * u);   // decays from the first frame: brief, not a held wash
    const C = crowd.kod[i] ? KILL : heavy ? AMBER : GOLD;
    out[0] = C[0] * k; out[1] = C[1] * k; out[2] = C[2] * k;
  };
  const meshes = [];
  const proxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), proxies = [];
  /** shadow: true (the mesh casts), false, or a proxy geometry that casts instead (shares the instance matrices) */
  const mk = (geo, cap, material = mat, shadow = true) => {
    const n = Math.max(1, cap);
    const m = new THREE.InstancedMesh(geo, material, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = shadow === true; m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
    // hit-impact: per-instance victim glow
    if (material === mat) m.geometry.setAttribute('aHit', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    scene.add(m); meshes.push(m);
    if (shadow && shadow !== true) {
      const p = new THREE.InstancedMesh(shadow, proxyMat, n);
      p.instanceMatrix = m.instanceMatrix; p.castShadow = true; p.frustumCulled = false; p.count = 0;
      // perf r5: shadow pass only — the main pass calls onBeforeRender (the shadow pass doesn't), so the invisible proxy
      // draws 0 indices there (it used to cost as many main-pass tris as its shadow: ≈ 110k at C6)
      p.onBeforeRender = () => { shadow.drawRange.count = 0; };
      p.onAfterRender = () => { shadow.drawRange.count = Infinity; };
      scene.add(p); proxies.push([p, m]);
    }
    return m;
  };
  const G = crowd.grunts, O = CROWD.officerSlots, A = CROWD.allySlots;   // O: every slot the story may field at once
  const M = {
    spear: mk(geos.spear, G), sword: mk(geos.sword, G), shield: mk(geos.shield, G), mid_shield: mk(geos.mid_shield, G), far_shield: mk(geos.far_shield, G), glaive: mk(geos.glaive, G + O), pole: mk(geos.pole, G),
  };
  const MA = { spear: mk(geos.s_spear, A), sword: mk(geos.s_sword, A), shield: mk(geos.s_shield, A), mid_shield: mk(geos.s_mid_shield, A), far_shield: mk(geos.s_far_shield, A), glaive: M.glaive, pole: mk(geos.s_pole, A) };   // allies' weapons
  // ---- bodies: bone rows of every soldier in one texture, body sets of three LODs (one instanced draw each)
  const rows = new Float32Array(N * BONES * 12), boneTex = new THREE.DataTexture(rows, BONES * 3, N, THREE.RGBAFormat, THREE.FloatType);
  const uBones = { value: boneTex }, IDENT = new Float32Array(N * 16);
  for (let i = 0; i < N; i++) IDENT[i * 16] = IDENT[i * 16 + 5] = IDENT[i * 16 + 10] = IDENT[i * 16 + 15] = 1;
  const identity = new THREE.InstancedBufferAttribute(IDENT, 16);
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depthMat.onBeforeCompile = (sh) => boneSkin(sh, uBones);
  const bodies = [], bodyProxies = [];
  let gone = false;
  const bodySet = (id, cap) => {
    const set = { L: null, lods: [] };
    const bm = new THREE.MeshStandardMaterial({ roughness: 0.74, metalness: 0.05 });
    nearFade(bm, 2.4, (sh) => {
      boneSkin(sh, uBones);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aAcc; varying vec3 vAcc;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvAcc = aAcc;');
      sh.fragmentShader = 'varying vec3 vAcc; float cDye;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          cDye = smoothstep(0.015, 0.12, min(diffuseColor.r, diffuseColor.b) - diffuseColor.g);              // pure-magenta cloth → army dye
          diffuseColor.rgb = mix(diffuseColor.rgb, vAcc * (0.25 + 1.5 * max(diffuseColor.r, diffuseColor.b)), cDye);`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * (0.07 + 0.09 * cDye);');   // a little self-light: backlit ranks keep their detail
    }, 'body');
    patchHitMaterial(bm);
    const inst = (n) => new THREE.InstancedBufferAttribute(new Float32Array(cap * n), n).setUsage(THREE.DynamicDrawUsage);
    for (let l = 0; l < 3; l++) {
      const m = new THREE.InstancedMesh(new THREE.BufferGeometry(), bm, cap);
      m.instanceMatrix = identity; m.instanceColor = inst(3); m.userData.at = { aRow: inst(1), aHit: inst(3), aAcc: inst(3) };
      m.receiveShadow = true; m.frustumCulled = false; m.count = 0; m.visible = false; m.customDepthMaterial = depthMat;
      scene.add(m); set.lods.push(m); bodies.push(m);
    }
    // the near set's shadow comes from the mid mesh (shadow pass only: the main pass draws 0 indices of it)
    const near = set.lods[0], p = new THREE.InstancedMesh(new THREE.BufferGeometry(), proxyMat, cap);
    p.instanceMatrix = identity; p.castShadow = true; p.frustumCulled = false; p.count = 0; p.customDepthMaterial = depthMat;
    scene.add(p); bodyProxies.push([p, near]);
    loadBody(id).then((r) => {
      if (gone) return;
      bm.map = r.map.clone(); bm.bumpMap = bm.map; bm.bumpScale = 1; bm.needsUpdate = true;
      set.lods.forEach((m, l) => { m.geometry = r.lods[l].clone(); for (const [k, a] of Object.entries(m.userData.at)) m.geometry.setAttribute(k, a); m.castShadow = l > 0; });
      p.geometry = r.lods[1].clone(); p.geometry.setAttribute('aRow', near.userData.at.aRow);
      p.onBeforeRender = () => { p.geometry.drawRange.count = 0; }; p.onAfterRender = () => { p.geometry.drawRange.count = Infinity; };
      set.L = r.L;
    }, (e) => console.error('crowd body', id, e));
    return set;
  };
  const fb = bodyOf(fp.grunt), ab = bodyOf(ap), FOE = bodySet(fb, fb === ab ? N : G), ALLY = fb === ab ? FOE : bodySet(ab, A), OFF = bodySet('officer', N);
  // dyes: each army's coat colour, an officer's cape
  const dye = (hex, k) => new THREE.Color(hex).multiplyScalar(k), fDye = dye(fp.grunt.cloth, 1.7), aDye = dye(ap.cloth, 1.7), fCap = dye(fp.officer.cape[1], 1.4), aCap = dye(palette(ally).officer.cape[1], 1.4), looks = new Map();
  const lookDye = (look) => { if (look?.cape == null) return fCap; let c = looks.get(look); if (!c) looks.set(look, (c = dye(look.cape, 1.6))); return c; };
  // LOD by distance from the camera: ≈ 10k tris inside MID_LOD m, 2.6k to FAR_LOD, then ≈ 600
  const MID_LOD = 9, FAR_LOD = 26;
  let farNow = false, midNow = false;
  const uTime = { value: 0 };
  const flagGeo = new THREE.PlaneGeometry(0.9, 1.5, 4, 6).rotateX(Math.PI / 2).translate(0.5, 0, 1.78);
  const flagMat = new THREE.MeshStandardMaterial({ map: flagTexture(foe.glyph, foe.flag, foe.ink), side: THREE.DoubleSide, alphaTest: 0.5, roughness: 0.9 });
  const flagWave = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float fph = instanceMatrix[3].x * 1.3 + instanceMatrix[3].z * 0.7;
      float fu = clamp((position.x - 0.05) / 0.9, 0.0, 1.0);
      transformed.y += (sin(uTime * 3.6 + position.x * 3.2 - position.z * 1.4 + fph) * 0.1 + sin(uTime * 6.1 + position.z * 2.3 + fph) * 0.03) * fu;`);
  };
  // camera part (r3): flags dissolve only near the lens (was 7 m, which screen-doored every banner around the hero
  // into a chain-mail pattern)
  nearFade(flagMat, 3.2, flagWave);
  M.flag = mk(flagGeo, G, flagMat, false);
  const allyFlagMat = flagMat.clone();
  allyFlagMat.map = flagTexture(ally.glyph, ally.flag, ally.ink);
  nearFade(allyFlagMat, 3.2, flagWave, 'ally');
  MA.flag = mk(flagGeo, A, allyFlagMat, false);
  const markerMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(0.85, 0.8, 0.75), fog: false });
  nearFade(markerMat, 5);
  M.marker = mk(geos.marker, O, markerMat, false);
  M.glint = mk(geos.glint, 32, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.2, 1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false }), false);
  M.glint.renderOrder = 7;                                   // telegraph reads through the ring
  // the red flare before a real blow: a solid (not additive) pixel star with the white star as its core; kept at
  // ≈ 0.5 so the luminance tone curve (post.js) keeps it red instead of bleaching it to pink
  M.flare = mk(geos.glint, 32, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.48, 0.01, 0.005), depthTest: false, fog: false }), false);
  M.flare.renderOrder = 6;

  // per-soldier render state: blended pose channels, a "seen" flag (snap on first sight), stable look variety
  const cur = new Float32Array(N * NCH), T = new Float32Array(NCH), C = new Float32Array(NCH), seen = new Uint8Array(N);
  const tint = new Float32Array(N), side = new Float32Array(N), size = new Float32Array(N);
  for (let i = 0; i < N; i++) { tint[i] = 0.86 + h01(i) * 0.28; side[i] = h01(i, 1) < 0.5 ? 1 : -1; size[i] = 0.96 + h01(i, 2) * 0.08; }
  let time = 0;

  const set3 = (k, x, y, z) => { T[k] = x; T[k + 1] = y; T[k + 2] = z; };

  /** Stance targets (rest / march / guard) for group g; `w` = weapon pitch (world, 0 = level, -π/2 = up). */
  function stance(i, g, s, v, form) {
    const sd = side[i], ph = crowd.phase[i];
    T.fill(0);
    const moving = v > 0.35;
    const rally = !form && !crowd.token[i] && (s === ST.GUARD || s === ST.ADVANCE) && game.frame < crowd.raiseF[i];
    if (s === ST.GUARD || s === ST.ATTACK || rally) {
      // posture: knees bent, weight low, weapon up, bouncing on the balls of the feet
      const bob = Math.sin(time * 4.2 + i * 1.3) * 0.07, br = Math.sin(time * 2.6 + i) * 0.03;
      set3(TO, 0.16 + br, -0.28 * sd, 0); set3(HE, -0.06, 0.25 * sd, 0);
      set3(TL, -0.42, 0, 0.14); set3(TR, 0.22, 0, -0.14); T[SL] = 0.62 + bob; T[SR] = 0.42 + bob;
      if (moving) { const a = 0.32; T[TL] += -a * Math.sin(ph * 1.6); T[TR] += a * Math.sin(ph * 1.6); T[SL] += 0.25 * Math.max(0, Math.cos(ph * 1.6)); T[SR] += 0.25 * Math.max(0, -Math.cos(ph * 1.6)); }
      if (rally) {
        // war cry with the striker next to him (crowd.raiseF): chest out, head thrown back, weapon brandished high and
        // pumped at the hero, free arm up — the ring surges on the beat
        const pump = Math.sin(time * 11 + i * 0.7) * 0.22;
        set3(TO, -0.14, -0.12 * sd, 0); set3(HE, -0.36, 0.1 * sd, 0);
        if (g === 1) { set3(AR, -2.75 + pump, 0, -0.25); T[WR] = -3.7 - T[AR]; set3(AL, -1.5, 0, 0.3); T[WL] = 1.2; }
        else if (g === 3) { set3(AR, -0.9, 0, -0.1); T[WR] = -1.57 - T[AR] + pump; set3(AL, -2.6, 0, 0.3); }
        else { set3(AR, -2.5 + pump, 0, -0.3); T[WR] = -1.15 - T[AR]; set3(AL, -2.4 - pump, 0, 0.35); }
        return;
      }
      // idle feint: now and then a lone guard raises his weapon and shouts
      const feint = !crowd.token[i] && s === ST.GUARD && ((game.frame + i * 53) % 720) < 30;
      if (g === 1) {
        set3(AR, feint ? -2.6 : -0.95, 0, -0.3); T[WR] = (feint ? -3.3 : -0.85) - T[AR];
        set3(AL, -1.15, 0, 0.22); T[WL] = 1.1;
        set3(TO, 0.16 + br, 0.22 * sd, 0);
      } else if (g === 3) {
        set3(AR, -0.62, 0, -0.08); T[WR] = -1.57 - T[AR] + (feint ? 0.25 * Math.sin(time * 9) : 0);
        set3(AL, -0.8, 0, -0.35);
        set3(TO, 0.06, 0, 0);
      } else {
        set3(AR, feint ? -1.3 : -0.42, 0, -0.26); T[WR] = (feint ? -1.5 : -0.5) - T[AR];
        set3(AL, -1.12, 0.1, -0.3); T[WL] = 0;
      }
      if (feint) T[HE] = -0.25;
      return;
    }
    // rest / march / run
    const lean = Math.min(0.26, 0.03 + v * 0.045);
    set3(TO, lean + Math.sin(time * 1.7 + i) * 0.015, 0, 0); set3(HE, -lean * 0.5, 0, 0);
    set3(TL, 0, 0, 0.04); set3(TR, 0, 0, -0.04); T[SL] = T[SR] = 0.04;
    if (moving) {
      const a = Math.min(0.8, 0.28 + v * 0.1), kb = 0.35 + v * 0.13;
      T[TL] = -a * Math.sin(ph); T[TR] = a * Math.sin(ph);
      T[SL] = 0.12 + kb * Math.max(0, Math.cos(ph)); T[SR] = 0.12 + kb * Math.max(0, -Math.cos(ph));
      T[TO + 1] = 0.12 * Math.sin(ph);
    }
    const swing = moving ? Math.min(0.7, 0.2 + v * 0.1) * Math.sin(ph) : 0;
    if (g === 1) {
      const run = moving && !form;
      set3(AR, run ? -1.0 + swing * 0.3 : -0.15 + swing * 0.5, 0, -0.14); T[WR] = (run ? -1.6 : 0.9) - T[AR];
      set3(AL, run ? -0.85 : -0.35 - swing * 0.5, 0, 0.16); T[WL] = -T[AL];
    } else if (g === 3) {
      set3(AR, -0.6, 0, -0.06); T[WR] = -1.57 - T[AR] + swing * 0.08;
      set3(AL, -0.78, 0, -0.36);
    } else if (moving && !form) {                                                    // charging: weapon forward
      set3(AR, -0.42, 0, -0.22); T[WR] = -0.55 - T[AR];
      set3(AL, -1.0 + swing * 0.15, 0.1, -0.3);
    } else {                                                                          // upright, shouldered
      set3(AR, -0.32, 0, -0.1); T[WR] = -1.5 - T[AR];
      set3(AL, swing * 0.8 + 0.02, 0, 0.1);
    }
  }

  /** Full pose targets for soldier i; returns the blend rate (1/s). */
  function pose(i, s, t) {
    const g = GROUP[crowd.kind[i]], sd = side[i];
    const v = Math.hypot(crowd.vx[i], crowd.vz[i]);
    if (s <= ST.ATTACK) {
      stance(i, g, s, v, crowd.form[i]);
      if (s !== ST.ATTACK) return 12;
      const w = crowd.foe[i] < 0 ? game.diff.windup : CROWD.windup;              // duels keep the base timing
      if (t < w - 3) {                                                                // wind-up: coil and hold (telegraph)
        // big overhead coil read at gameplay distance: weapon high over the head, body arched back on a wide stance;
        // the last 14 sf he trembles at full stretch
        const hot = t >= w - 14, tr = (hot ? Math.sin(t * 2.3) * 0.09 : Math.sin(t * 1.9) * 0.04) * smoothstep(t, 0, 12);
        if (g === 0) { set3(TO, -0.22, -0.45, 0); set3(HE, -0.2, 0.4, 0); set3(AR, -2.75, 0, -0.35); T[WR] = -0.2 - T[AR] + tr; set3(AL, -1.9, 0.2, 0.2); }
        else if (g === 1) { set3(TO, -0.24, 0.3, 0); set3(AR, -3.0, 0, -0.2); T[WR] = -4.0 - T[AR] + tr; set3(AL, -1.35, 0, 0.3); T[WL] = 1.2; }
        else { set3(TO, -0.24, -0.55, 0); set3(HE, -0.1, 0.45, 0); set3(AR, -2.7, 0, -0.5); T[WR] = -3.4 - T[AR] + tr; set3(AL, -2.4, 0, 0.45); }
        set3(TL, -0.62, 0, 0.18); set3(TR, 0.45, 0, -0.18); T[SL] = 0.75; T[SR] = 0.5;
        return 9;
      }
      if (t < w + 10) {                                                               // strike + lunge
        if (g === 0) { set3(TO, 0.36, 0.35, 0); set3(AR, -1.4, 0, -0.08); T[WR] = -0.04 - T[AR]; set3(AL, -1.45, 0, -0.2); }
        else if (g === 1) { set3(TO, 0.42, -0.12, 0); set3(AR, -0.62, 0, -0.1); T[WR] = 0.62 - T[AR]; set3(AL, -0.8, 0, 0.3); T[WL] = 0.8; }
        else { set3(TO, 0.36, 0.55, 0); set3(AR, -0.9, 0, 0.25); T[WR] = 0.35 - T[AR]; set3(AL, -0.8, 0, -0.3); }
        set3(TL, -0.85, 0, 0.12); set3(TR, 0.55, 0, -0.12); T[SL] = 0.9; T[SR] = 0.12;
        return 42;
      }
      return 7;                                                                      // recovery: ease back to guard
    }
    T.fill(0);
    if (s === ST.HURT || s === ST.KNOCK) {
      // hit-impact: DW flinch — arms flung up and back, stumble, then back to guard (recoilPose)
      const rate = recoilPose(T, i, s, t, sd);
      if (rate) return rate;
      stance(i, g, ST.GUARD, 0, 0); return 8;
    }
    if (s === ST.AIR) {
      set3(TO, -0.3 + Math.sin(t * 0.3) * 0.2, 0, Math.sin(t * 0.23) * 0.2); set3(HE, -0.6, 0, 0);
      set3(AR, -2.4 + Math.sin(t * 0.5) * 0.5, 0, -0.9); set3(AL, -2.2 + Math.cos(t * 0.5) * 0.5, 0, 0.9); T[WR] = 0.8; T[WL] = 0.6;
      set3(TL, -0.85, 0, 0.25); set3(TR, -0.2, 0, -0.3); T[SL] = 1.2; T[SR] = 0.5;
      return 16;
    }
    if (s === ST.GETUP) {
      const u = smoothstep(t, 0, 26);
      if (u > 0.55) { stance(i, g, ST.GUARD, 0, 0); return 10; }
      set3(TO, 0.5, 0, 0); set3(AR, -0.5, 0, -0.45); set3(AL, -0.5, 0, 0.45); T[WR] = 0.3;
      set3(TL, -1.3, 0, 0.2); set3(TR, -1.1, 0, -0.2); T[SL] = 1.6; T[SR] = 1.5;
      return 12;
    }
    // DOWN / DEAD: sprawled, one knee up
    set3(HE, -0.25, 0.4 * sd, 0); set3(AR, -0.25, 0, -1.4); set3(AL, -0.45, 0, 1.2); T[WR] = 0.9; T[WL] = 0.5;
    set3(TL, -0.1, 0, 0.3); set3(TR, -0.55, 0, -0.18); T[SL] = 0.1; T[SR] = 0.85;
    if (s === ST.DOWN) T[TO] = Math.sin(time * 5 + i) * 0.03;
    return 14;
  }

  const _root = new THREE.Matrix4(), _tmp = new THREE.Matrix4(), _loc = new THREE.Matrix4(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const mHips = new THREE.Matrix4(), mTorso = new THREE.Matrix4(), mArmR = new THREE.Matrix4(), mArmL = new THREE.Matrix4();
  const mThigh = new THREE.Matrix4(), mOut = new THREE.Matrix4(), mW = new THREE.Matrix4();
  const _c = new THREE.Color(), _ch = new THREE.Color(), _v = new THREE.Vector3(), _s = new THREE.Matrix4();
  const _glintCold = new THREE.Color(0.55, 0.55, 0.55);    // × glint material: the white wind-up star
  const _g = [0, 0, 0];                                      // hit-impact: emissive glow of the soldier being written
  const local = (out, parent, px, py, pz, rx, ry, rz) => {
    _loc.makeRotationFromEuler(_e.set(rx, ry, rz)).setPosition(px, py, pz);
    return out.multiplyMatrices(parent, _loc);
  };
  // Instances are packed per frame; every write is also recorded per soldier so a standing soldier can be replayed
  // (copied) on most frames instead of recomputed.
  const REC = 16, recMesh = new Array(N * REC), recMat = new Float32Array(N * REC * 16), recCol = new Float32Array(N * REC * 3), recN = new Uint8Array(N);
  let recI = 0;
  const push = (m, mat, col) => {
    const n = m.count++, r = recI * REC + recN[recI]++;
    mat.toArray(m.instanceMatrix.array, n * 16); mat.toArray(recMat, r * 16); recMesh[r] = m;
    if (col) { col.toArray(m.instanceColor.array, n * 3); col.toArray(recCol, r * 3); }
    else { m.instanceColor.array.fill(1, n * 3, n * 3 + 3); recCol.fill(1, r * 3, r * 3 + 3); }
    const h = m.geometry.attributes.aHit;                    // hit-impact: glow of the soldier being written
    if (h) h.array.set(_g, n * 3);
  };
  const recBody = new Array(N), recTone = new Float32Array(N * 3), recDye = new Array(N);
  /** Soldier i's body into set mesh m (bones already in his row): tone, dye, hit glow. */
  const pushBody = (m, i, tone, acc) => {
    const n = m.count++, a = m.userData.at, k = n * 3;
    a.aRow.array[n] = i; a.aHit.array[k] = _g[0]; a.aHit.array[k + 1] = _g[1]; a.aHit.array[k + 2] = _g[2];
    acc.toArray(a.aAcc.array, k); tone.toArray(m.instanceColor.array, k);
    recBody[i] = m; recDye[i] = acc; tone.toArray(recTone, i * 3);
  };
  const _b = new THREE.Matrix4();
  /** Bone k of soldier i: joint matrix × the model's bind map, as three rows of the bone texture. */
  const bone = (i, k, joint, L) => {
    const e = _b.multiplyMatrices(joint, L[k]).elements, o = (i * BONES + k) * 12;
    for (let r = 0; r < 3; r++) { rows[o + r * 4] = e[r]; rows[o + r * 4 + 1] = e[4 + r]; rows[o + r * 4 + 2] = e[8 + r]; rows[o + r * 4 + 3] = e[12 + r]; }
  };
  const replay = (i) => {
    if (recBody[i]) { _g[0] = _g[1] = _g[2] = 0; pushBody(recBody[i], i, _c.fromArray(recTone, i * 3), recDye[i]); }
    for (let k = 0; k < recN[i]; k++) {
      const r = i * REC + k, m = recMesh[r], n = m.count++;
      m.instanceMatrix.array.set(recMat.subarray(r * 16, r * 16 + 16), n * 16);
      m.instanceColor.array.set(recCol.subarray(r * 3, r * 3 + 3), n * 3);
      const h = m.geometry.attributes.aHit;                  // replayed soldiers are never flashing
      if (h) h.array.fill(0, n * 3, n * 3 + 3);
    }
  };
  let frameNo = 0;

  function write(i, s, dt) {
    const t = crowd.stT[i], o = i * NCH, officer = crowd.type[i] === 1, kind = crowd.kind[i], g = GROUP[kind];
    const rate = pose(i, s, t);
    const k = seen[i] ? 1 - Math.exp(-rate * dt) : 1;
    seen[i] = 1; recI = i; recN[i] = 0;
    for (let j = 0; j < NCH; j++) { cur[o + j] += (T[j] - cur[o + j]) * k; C[j] = cur[o + j]; }
    // pelvis height from the legs (bent knees lower the body; lying overrides)
    const pel = -J.hipY + Math.max(legH(C[TL], C[SL], C[TL + 2]), legH(C[TR], C[SR], C[TR + 2]));
    const sc = (officer ? 1.16 : kind === KIND.CAPTAIN ? 1.06 : 1) * size[i];
    const rx = crowd.rx[i];
    let y = crowd.y[i] + pel * sc;
    if (s >= ST.AIR && s <= ST.DEAD) {
      // hit-impact: lower the pivot by how horizontal the body is (on its back or face down, in the air too), so a
      // tumbling body touches the ground continuously instead of snapping down when it lands
      const lie = Math.abs(Math.sin(rx));
      y = crowd.y[i] + (pel * sc) * (1 - lie) + 0.14 * lie;
      if (s === ST.DEAD && t > CROWD.deadTime - 50) y -= (t - (CROWD.deadTime - 50)) / 50 * 0.5;
    }
    const shake = crowd.hs[i] > 0 ? Math.sin(crowd.hs[i] * 2.7) * 0.05 : 0;
    y += ground(crowd.x[i], crowd.z[i]);                          // sim y is height above ground (world/map.js)
    _root.makeRotationFromEuler(_e.set(rx, crowd.yaw[i], 0)).setPosition(crowd.x[i] + shake, y, crowd.z[i]);
    _root.multiply(_s.makeScale(sc, sc, sc));
    // colour: per-soldier tint; the hit flash is an emissive glow (hit-impact, hitGlow)
    const f = tint[i], cap = kind === KIND.CAPTAIN;
    _ch.setRGB(f, f * 0.98, f * 0.95);
    hitGlow(i, _g);
    // telegraph: the last 14 sf of a blow that will really come (feints don't flare)
    const hotStrike = s === ST.ATTACK && !crowd.feint[i] && crowd.foe[i] < 0 && t >= game.diff.windup - 14 && t < game.diff.windup;
    _c.copy(_ch);
    const ally = i >= NW, lead = officer || cap, far = farNow && !officer, W = ally ? MA : M;
    const B = lead ? OFF : ally ? ALLY : FOE, L = B.L;
    mHips.copy(_root);
    local(mTorso, mHips, 0, J.waist, 0, C[TO], C[TO + 1], C[TO + 2]);
    local(mArmR, mTorso, -J.shX, J.shY, 0, C[AR], C[AR + 1], C[AR + 2]);
    local(mArmL, mTorso, J.shX, J.shY, 0, C[AL], C[AL + 1], C[AL + 2]);
    if (L) {
      bone(i, 0, mHips, L); bone(i, 1, mTorso, L);
      bone(i, 2, local(mOut, mTorso, 0, J.neck, 0, C[HE], C[HE + 1], C[HE + 2]), L);
      for (const [o, arm, hip, th, sh, wr] of [[3, mArmL, J.hipX, TL, SL, WL], [8, mArmR, -J.hipX, TR, SR, WR]]) {
        bone(i, o, local(mOut, arm, 0, 0, 0, BEND, 0, 0), L);
        bone(i, o + 1, local(mOut, arm, ...ELBOW, -BEND, 0, 0), L);
        bone(i, o + 2, local(mOut, arm, 0, -J.hand, 0, Math.max(-0.7, Math.min(0.7, C[wr])), 0, 0), L);
        local(mThigh, mHips, hip, J.hipY, 0, C[th], C[th + 1], C[th + 2]); bone(i, o + 3, mThigh, L);
        bone(i, o + 4, local(mOut, mThigh, 0, -J.knee, 0, C[sh], 0, 0), L);
      }
      pushBody(B.lods[far ? 2 : midNow ? 1 : 0], i, _c, officer ? lookDye(crowd.offLook[i - crowd.grunts]) : cap ? (ally ? aCap : fCap) : ally ? aDye : fDye);
    } else recBody[i] = null;
    // weapons
    _g[0] = _g[1] = _g[2] = 0;                               // hit-impact: the victim tint is body-only (DW keeps weapons neutral)
    local(mW, mArmR, 0, -J.hand, 0, C[WR], C[WR + 1], C[WR + 2]);
    const wm = g === 0 ? W.spear : g === 1 ? W.sword : g === 2 ? W.glaive : W.pole;
    push(wm, mW, _c);
    if (g === 3) push(W.flag, mW, null);
    if (g === 1) push(far ? W.far_shield : midNow ? W.mid_shield : W.shield, local(mOut, mArmL, 0, -J.hand, 0, C[WL], C[WL + 1], C[WL + 2]), _c);
    // telegraph: pixel-star glint on the weapon tip through the wind-up (drawn over the crowd); a real blow flares it
    // into a big solid red pixel star (white core) for the last 14 sf
    if (s === ST.ATTACK && t >= 3 && t < game.diff.windup && M.glint.count < 32 && crowd.foe[i] < 0) {
      const pulse = hotStrike ? 0.46 + 0.16 * Math.abs(Math.sin(t * 0.9)) : 0.2 + 0.12 * Math.abs(Math.sin(t * 0.33)) + (t < 10 ? (10 - t) * 0.025 : 0);
      _tmp.makeRotationFromEuler(_e.set(t * 0.07, t * 0.11, 0.6)).scale(_v.set(pulse, pulse, pulse));
      _tmp.setPosition(_v.set(0, 0, TIP[g]).applyMatrix4(mW));
      if (hotStrike) { push(M.flare, _tmp, null); _tmp.scale(_v.set(0.45, 0.45, 0.45)); }
      push(M.glint, _tmp, _glintCold);
    }
    // hud part (r4): inside HUD_TAG_R the HUD's ▼▼ name/HP tag marks the officer; skip the 3D ▼
    if (officer && s !== ST.DEAD && !((crowd.x[i] - game.hero.x) ** 2 + (crowd.z[i] - game.hero.z) ** 2 < HUD_TAG_R ** 2)) {
      _tmp.makeRotationY(time * 2.2).scale(_v.set(0.7, 0.7, 0.7)).setPosition(crowd.x[i], y + 1.35 * sc + 0.62 + Math.sin(time * 3 + i) * 0.06, crowd.z[i]);
      push(M.marker, _tmp, null);
    }
  }

  // camera cull (scene lane): soldiers outside last frame's view frustum (+ 2.5 m slack) aren't packed at all, so they
  // cost neither the main nor the shadow pass; they snap to their pose on re-entry (seen = 0)
  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4(), sph = new THREE.Sphere(new THREE.Vector3(), 2.5);
  return {
    /** camera: cull to its frustum, LOD by distance from it. */
    update(dt, camera) {
      time += dt; uTime.value = time; frameNo++;
      frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const h = game.hero;
      uSight.value.set(h.x, ground(h.x, h.z) + h.y + 0.95, h.z);
      for (const m of meshes) m.count = 0;
      for (const m of bodies) m.count = 0;
      for (let i = 0; i < N; i++) {
        const s = crowd.st[i];
        if (s === ST.OFF) { seen[i] = 0; continue; }
        // sim y is height above ground: the sphere sits on the terrain (raised arenas were culled while on screen)
        if (!frustum.intersectsSphere(sph.set(sph.center.set(crowd.x[i], crowd.y[i] + 1 + ground(crowd.x[i], crowd.z[i]), crowd.z[i]), 2.5))) { seen[i] = 0; continue; }
        const d2 = (crowd.x[i] - camera.position.x) ** 2 + (crowd.z[i] - camera.position.z) ** 2;
        farNow = d2 > FAR_LOD * FAR_LOD; midNow = d2 > MID_LOD * MID_LOD;
        // standing soldiers (idle ranks) are recomputed every 4th frame and replayed in between
        if (s === ST.IDLE && seen[i] && crowd.type[i] === 0 && !crowd.flash[i] && ((frameNo + i) & 3)) replay(i);
        else write(i, s, (s === ST.IDLE ? 4 : 1) * dt);
      }
      for (const m of meshes) {
        m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
        if (m.geometry.attributes.aHit) m.geometry.attributes.aHit.needsUpdate = true;
        m.visible = m.count > 0;                                                          // no empty draw calls
      }
      boneTex.needsUpdate = true;
      for (const m of bodies) { if ((m.visible = m.count > 0)) { m.instanceColor.needsUpdate = true; for (const a of Object.values(m.userData.at)) a.needsUpdate = true; } }
      for (const [p, m] of [...proxies, ...bodyProxies]) { p.count = m.count; p.visible = m.visible; }
    },
    /** Drop every mesh, geometry, material and standard texture (main.js rebuilds the view for a new army pair). */
    dispose() {
      gone = true;
      for (const m of [...meshes, ...bodies, ...[...proxies, ...bodyProxies].map(([p]) => p)]) { scene.remove(m); m.dispose(); }
      for (const m of [...bodies, ...bodyProxies.map(([p]) => p)]) m.geometry.dispose();
      boneTex.dispose(); depthMat.dispose();
      for (const k in geos) geos[k].dispose();
      flagGeo.dispose();
      for (const m of new Set([...meshes, ...bodies].map((m) => m.material).concat(proxyMat))) { m.map?.dispose(); m.dispose(); }
    },
  };
}
