// Textured officer bodies: the Higgsfield (Meshy) meshes themselves, skinned to the engine's rig (tools/glb2mesh.py →
// skin/<id>.js + <id>.jpg). A SKIN record carries quantised attributes and one affine map L[joint] (mesh bind space →
// joint-local rest frame) that serves as the joint's inverse bind, so the engine's poses, IK, scale and squash drive the
// mesh unchanged. Hands hang on an extra 'grip' joint that keeps the closed fist round the weapon's shaft (the rig hand's
// local z) but turns about it so the wrist follows the forearm.
// Records load on demand: skinBody() returns at once and the body appears when its data is in (loadSkin first = no gap).
import * as THREE from 'three';
import { heroLook } from 'engine/hero/model.js';

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const READY = new Map(), LOADING = new Map();

/** Quantised record (tools/glb2mesh.py) → BufferGeometry. */
export function skinGeometry(S) {
  const g = new THREE.BufferGeometry(), q = new Uint16Array(bytes(S.pos).buffer), pos = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) pos[i] = S.lo[i % 3] + q[i] / 65535 * S.ext[i % 3];
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bytes(S.nor).buffer), 3, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bytes(S.uv).buffer), 2, true));
  if (S.j) { g.setAttribute('skinIndex', new THREE.BufferAttribute(bytes(S.j), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(bytes(S.w), 4, true)); }
  const ix = bytes(S.idx).buffer;
  g.setIndex(new THREE.BufferAttribute(S.nv < 65536 ? new Uint16Array(ix) : new Uint32Array(ix), 1));
  return g;
}

/** Fetch officer id's body (geometry + base colour) once. */
export function loadSkin(id) {
  if (!LOADING.has(id)) LOADING.set(id, (async () => {
    const tex = new THREE.TextureLoader().loadAsync(new URL(`./skin/${id}.jpg`, import.meta.url).href);
    const { SKIN } = await import(`./skin/${id}.js`), map = await tex;
    map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const r = { geo: skinGeometry(SKIN), map, joints: SKIN.joints, L: SKIN.L.map((m) => new THREE.Matrix4().fromArray(m)) };
    READY.set(id, r);
    return r;
  })().catch((e) => { LOADING.delete(id); throw e; }));
  return LOADING.get(id);
}

const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0), _q = new THREE.Quaternion(), _d = new THREE.Vector3();

/** Turn grip joint o (under the rig hand h) about the shaft toward the elbow, then lean it a little the rest of the way. */
function wrist(o, h, elbow) {
  _d.setFromMatrixPosition(elbow.matrixWorld).applyMatrix4(_m.copy(h.matrixWorld).invert());
  const r = Math.hypot(_d.x, _d.y);
  if (r > 1e-3) o.userData.a = Math.atan2(-_d.x, _d.y);                       // arm along the shaft: keep the last turn
  o.quaternion.setFromAxisAngle(Z, o.userData.a || 0);
  _v.copy(UP).applyQuaternion(o.quaternion);
  _q.setFromUnitVectors(_v, _d.normalize());
  o.quaternion.premultiply(_q.slerp(o.userData.id, 0.55));                      // the fist gives up to ≈ half the bend
  o.updateMatrix(); o.matrixWorld.multiplyMatrices(h.matrixWorld, o.matrix);
}

/** Officer id's body on the rig → SkinnedMesh. body = the kit's shared material (struck flash: its emissive is shared). */
export function skinBody(rig, id, body) {
  const mat = heroLook(new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.05 }), 0.2, 0.2);
  mat.emissive = body.emissive;
  const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), mat), j = rig.joints, grips = [];
  mesh.name = 'skin-' + id; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.visible = false;
  rig.root.add(mesh);
  const fill = (r) => {
    mesh.geometry = r.geo.clone();                                              // a view disposes its own geometry
    mat.map = r.map.clone(); mat.bumpMap = mat.map; mat.bumpScale = 1.2; mat.needsUpdate = true;
    const bones = r.joints.map((n) => {
      if (!n.startsWith('hand')) return j[n];
      const o = new THREE.Object3D();
      o.matrixAutoUpdate = false; o.userData.id = new THREE.Quaternion(); j[n].add(o); grips.push([o, j[n], j['foreArm' + n.at(-1)]]);
      return o;
    });
    const sk = new THREE.Skeleton(bones, r.L.map((m) => m.clone()));
    const update = sk.update;
    sk.update = function () { for (const [o, h, f] of grips) wrist(o, h, f); update.call(this); };
    mesh.bind(sk, new THREE.Matrix4());
    mesh.visible = true;
  };
  if (READY.has(id)) fill(READY.get(id)); else loadSkin(id).then(fill, (e) => console.error('skin', id, e));
  return mesh;
}

/** A def's build(o) wearing officer id's textured body (hero/model.js buildDef); weapon, chains and moveset stay the def's. */
export const withSkin = (build, id) => (o) => ({ ...build(o), skin: id });
