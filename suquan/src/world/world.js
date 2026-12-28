// Overlay of src/world/world.js: the same battlefield scene, lit and dressed as a real place.
//   · sky light: the map's photographed dome over its ground colour is baked into scene.environment (image based light for
//     every lit material, soldiers and officers included); the engine's hemisphere light only tops it up
//   · sun: a 4096 px shadow map over the fight; beyond its box the whole set is shaded from one far shadow map, drawn when
//     the set is up and after every change to it (post.js reads it: post.far)
//   · every map set takes its scanned surfaces as it is built (nature.js patchTree), its fallen are real bodies, its
//     banners are smooth
// def.light.env = strength of the sky light, hemiK = what is left of the hemisphere light, keyK = scales the key brazier.
import * as THREE from 'three';
import { createWorld as base } from 'engine/world/world.js';
import { on } from 'engine/core/events.js';
import { patchTree, cells, startScans, natureReady, WIND, WET } from './nature.js';
import { bakeInto } from '../crowd/view.js';
import { createSky, photo } from './sky.js';
import { floraLod } from './flora.js';
import { plant } from './terrain.js';
import { TERRAIN, ground } from '../../../src/world/map.js';
import { MAPS, HOME } from '../../../src/world/maps/index.js';

export * from 'engine/world/world.js';

const BIG = typeof matchMedia === 'undefined' || !matchMedia('(pointer: coarse)').matches;

export function createWorld(scene, post) {
  const R = post.renderer, pmrem = new THREE.PMREMGenerator(R);
  startScans(R);
  let root = null, env = null, def = null, farIn = -1, t = 0;
  /** Bake the current dome (with a flat ground of the map's colour under it) into the environment light. */
  const bakeEnv = () => {
    const s = new THREE.Scene(), sky = createSky(), hz = def?.light?.ground ?? 0x4a4030;
    sky.material.side = THREE.BackSide; if (sky.material.uniforms?.uK) sky.material.uniforms.uK.value = 1; s.add(sky);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(800, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: hz })); floor.position.y = -8; s.add(floor);
    const rt = pmrem.fromScene(s, 0.02, 0.1, 1000);
    scene.environment = rt.texture; env?.dispose(); env = rt;
    sky.geometry.dispose(); sky.material.dispose(); floor.geometry.dispose(); floor.material.dispose();
  };
  const dress = () => {
    const now = scene.children.findLast((o) => o.name.startsWith('map-'));
    if (!now) return;
    if (now !== root) { plant(now); const g = now.getObjectByName('ground'); if (g) cells(g, 44); }   // (maps sink their river beds into the ground mesh first)
    if (now !== root) now.traverse((o) => {
      if (o.name === 'fallen') bakeInto(o.geometry, 'wrap', 0x8a6c5a, { l: 1, lie: true });
      const m = o.material?.map;
      if (m?.isCanvasTexture && m.magFilter === THREE.NearestFilter) { m.magFilter = THREE.LinearFilter; m.anisotropy = 8; m.needsUpdate = true; }   // banners
    });
    patchTree(root = now); farIn = 4;
  };
  scene.environment = null;
  const world = base(scene, post), load = world.load, update = world.update;
  const hemi = scene.children.find((o) => o.isHemisphereLight), sun = scene.children.find((o) => o.isDirectionalLight && o.castShadow), near = sun.shadow, key = scene.getObjectByName('stage-key');
  if (BIG) near.mapSize.set(4096, 4096);
  near.radius = 1.6; near.bias = -0.0004; near.normalBias = 0.025;
  const far = new THREE.DirectionalLight().shadow, up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), look = new THREE.Matrix4(), idle = new THREE.PerspectiveCamera(10, 1, 0.01, 0.02), rt = new THREE.WebGLRenderTarget(4, 4), dir = new THREE.Vector3(), mid = new THREE.Vector3();
  far.mapSize.set(BIG ? 4096 : 2048, BIG ? 4096 : 2048); far.bias = 0; far.normalBias = 0;
  /** The whole set's sunlight, once: the sun borrows the far shadow for one frame nobody sees. */
  const drawFar = () => {
    const G = TERRAIN, L = def.light?.dir || [0.5, 0.58, 0.64], c = far.camera;
    dir.set(...L).normalize(); mid.set((G.x0 + G.x1) / 2, ground((G.x0 + G.x1) / 2, (G.z0 + G.z1) / 2), (G.z0 + G.z1) / 2);
    look.lookAt(dir, v.set(0, 0, 0), up).transpose();
    let ax = 0, ay = 0, az = 0;
    for (const x of [G.x0 - 14, G.x1 + 14]) for (const y of [-4, 34]) for (const z of [G.z0 - 14, G.z1 + 14]) { v.set(x, y, z).sub(mid).applyMatrix4(look); ax = Math.max(ax, Math.abs(v.x)); ay = Math.max(ay, Math.abs(v.y)); az = Math.max(az, Math.abs(v.z)); }
    c.left = -ax; c.right = ax; c.top = ay; c.bottom = -ay; c.near = 1; c.far = 2 * az + 20; c.updateProjectionMatrix();
    const hid = scene.children.filter((o) => o !== root && !o.isLight && o.visible && o !== sun.target); for (const o of hid) o.visible = false;
    sun.shadow = far; sun.target.position.copy(mid); sun.position.copy(dir).multiplyScalar(az + 10).add(mid); sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    const keep = R.getRenderTarget(); R.setRenderTarget(rt); R.render(scene, idle); R.setRenderTarget(keep);
    sun.shadow = near; for (const o of hid) o.visible = true;
    post.far.shadow = far; post.far.light.copy(dir);
  };
  const tune = (id) => {
    def = MAPS[id] || MAPS[HOME]; const L = def.light || {};
    if (photo()) { hemi.intensity *= L.hemiK ?? 0.2; scene.environmentIntensity = L.env ?? 0.42; }
    WET.value = def.terrain?.wet ?? 0; if (L.shade) post.far.shade.set(...L.shade);
    post.far.shadow = null; bakeEnv();
    const mine = root; natureReady().then(() => { if (mine === root) { bakeEnv(); farIn = 1; } });       // again from the real pictures
  };
  world.load = (id = HOME, ...a) => { const was = root; load(id, ...a); dress(); if (root !== was) tune(id); };
  world.update = (dt, focus, game) => {
    { const n = BIG && !post.far.low ? 4096 : 2048; if (near.mapSize.x > n || (BIG && near.mapSize.x < n)) { near.mapSize.set(n, n); near.map?.dispose(); near.map = null; } }
    t += dt; WIND.value = t; update(dt, focus, game);
    if (def.light?.keyK) key.intensity *= def.light.keyK;                       // a brazier by daylight
    floraLod(focus.x, focus.z); post.far.x = focus.x; post.far.z = focus.z;
    if (farIn >= 0 && farIn-- === 0) { const p = sun.position.clone(), q = sun.target.position.clone(); drawFar(); sun.position.copy(p); sun.target.position.copy(q); }
  };
  dress(); tune(HOME);
  on('story:set', dress);                                                       // set pieces may build new meshes
  return world;
}
