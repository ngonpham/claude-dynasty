// Overlay of src/world/sky.js: the same haze and palette, under a photographed sky (Poly Haven, CC0; tools/pbr_tex.py). A
// map names its photo in def.sky.photo = { img, u, gain, tint, haze }: img = world/tex/sky/<img>.jpg, u = where the sun (or
// the glow) sits across the picture (0..1), turned to the map's sunAz; gain × tint grade it, haze = how far the horizon
// sinks into the map's own haze. The same dome lights the scene (world.js bakes it into scene.environment).
import * as THREE from 'three';
import { createSky as base, setAtmo as baseAtmo, installHaze, SUN_AZ, HAZE, SUN_DIR } from 'engine/world/sky.js';
import { texture } from './nature.js';

export * from 'engine/world/sky.js';

const imgs = new Map();
let P = null;
/** Ground colour under the dome when it lights the scene (world.js), linear. */
export const photo = () => P;
export function setAtmo(sky = {}) { baseAtmo(sky); P = sky.photo || null; }
export { installHaze };

/** The photographed sky for other shaders (river.js): GLSL skyAt(world direction) and its uniforms (null: no photo). */
export const SKY_GLSL = /* glsl */`
  uniform sampler2D tSky; uniform vec3 uGain; uniform float uTurn;
  vec3 skyAt(vec3 d) { vec2 uv = vec2(fract(atan(d.x, d.z) / 6.2831853 + uTurn), clamp((degrees(asin(clamp(d.y, -1.0, 1.0))) + 6.0) / 96.0, 0.001, 0.999)); vec3 e = textureLod(tSky, uv, 0.0).rgb; e = min(e * e, 0.97); return e / (1.0 - e) * uGain; }`;
let shared = null;
export const skyUniforms = () => shared;

export function createSky() {
  shared = null;
  if (!P || typeof document === 'undefined') return base();
  if (!imgs.has(P.img)) { const t = texture(`sky/${P.img}.jpg`, false); t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; imgs.set(P.img, t); }
  const m = base(), old = m.material, g = P.gain ?? 1, tint = new THREE.Color(P.tint ?? 0xffffff);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { ...old.uniforms, uTime: { value: 0 } }, vertexShader: old.vertexShader,
    fragmentShader: old.fragmentShader.slice(0, old.fragmentShader.indexOf('float fbm')) + /* glsl */`
      uniform sampler2D tSky; uniform vec3 uHazeC, uGain; uniform float uTurn, uHz, uSun, uK;
      void main() {
        vec3 d = normalize(vDir); float el = degrees(asin(clamp(d.y, -1.0, 1.0)));
        // half a millimetre of drift: the clouds are a picture, the haze under them is not
        vec2 uv = vec2(fract(atan(d.x, d.z) / 6.2831853 + uTurn), clamp((el + 6.0) / 96.0, 0.001, 0.999));
        vec3 e = textureLod(tSky, uv, 0.0).rgb; e = min(e * e, 0.985); vec3 c = e / (1.0 - e) * uGain;
        float s = max(dot(d, dwSun), 0.0);
        c += dwGlow * (pow(s, 90.0) * 0.25 + pow(s, 1200.0) * 1.6) * uSun;
        vec3 hz = dwHaze(normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, dwSun.y, 0.0)), uHazeC);
        c = mix(c, hz, uHz * exp(-max(el, 0.0) / 5.0));
        gl_FragColor = vec4(c * uK, 1.0);                                     // the sky a stop down against the ground (here, not in post: edges stay clean)
      }`,
  });
  // the picture's left edge is west of its middle: u grows clockwise seen from inside
  Object.assign(mat.uniforms, { tSky: { value: null }, uHazeC: { value: HAZE.clone() }, uGain: { value: new THREE.Vector3(tint.r * g, tint.g * g, tint.b * g) }, uTurn: { value: (P.u ?? 0.5) - SUN_AZ / (Math.PI * 2) }, uHz: { value: P.haze ?? 0.6 }, uSun: { value: P.sun ?? 1 }, uK: { value: 0.5 } });
  // the picture outlives the map (world.js disposes a set's uniform textures): hand it over behind a getter
  const pic = imgs.get(P.img); Object.defineProperty(mat.uniforms.tSky, 'value', { get: () => pic, enumerable: true });
  shared = { tSky: mat.uniforms.tSky, uGain: mat.uniforms.uGain, uTurn: mat.uniforms.uTurn };
  old.dispose(); m.material = mat;
  return m;
}
