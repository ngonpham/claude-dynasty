// Overlay of src/world/world.js: the same battlefield scene; each map set is dressed in natural surfaces as it is built
// (nature.js patchTree), its fallen are real bodies, its banners are smooth and its sky gets soft clouds instead of blocky ones.
import { createWorld as base } from 'engine/world/world.js';
import { on } from 'engine/core/events.js';
import { patchTree } from './nature.js';
import { bakeInto } from '../crowd/view.js';
import { LinearFilter, NearestFilter } from 'three';

export * from 'engine/world/world.js';

export function createWorld(scene, post) {
  let root = null;
  const dress = () => {
    const now = scene.children.findLast((o) => o.name.startsWith('map-'));
    if (!now) return;
    if (now !== root) now.traverse((o) => {
      if (o.name === 'fallen') bakeInto(o.geometry, 'wrap', 0x4a2a22, { l: 1, lie: true });
      const t = o.material?.map;
      if (t?.isCanvasTexture && t.magFilter === NearestFilter) { t.magFilter = LinearFilter; t.anisotropy = 8; t.needsUpdate = true; }   // banners
      if (o.material?.isShaderMaterial && o.material.fragmentShader.includes('floor(uv * 9.0) / 9.0'))
        o.material.fragmentShader = o.material.fragmentShader.replace('floor(uv * 9.0) / 9.0', 'uv').replace('i < 5; i++', 'i < 6; i++');
    });
    patchTree(root = now);
  };
  const world = base(scene, post), load = world.load;
  world.load = (...a) => { load(...a); dress(); };
  dress();
  on('story:set', dress);                                                       // set pieces may build new meshes
  return world;
}
