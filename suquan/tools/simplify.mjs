// Normal-aware triangle decimation for glb2mesh.py (meshoptimizer), on the position-welded mesh.
//   node simplify.mjs <meshoptimizer dir> <in.bin> <out.bin> <targetTris>
// in: u32 nv, u32 ni, f32 pos[3nv], f32 normal[3nv], u32 idx[ni], u8 locked[nv]   out: u32 idx[…]
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const [, , mod, src, dst, target] = process.argv;
const { MeshoptSimplifier: S } = await import(pathToFileURL(mod + '/index.js').href);
await S.ready; S.useExperimentalFeatures = true;
const b = readFileSync(src), ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), [nv, ni] = new Uint32Array(ab, 0, 2);
let o = 8; const f = (n) => { const a = new Float32Array(ab, o, n); o += n * 4; return a; };
const pos = f(nv * 3), nor = f(nv * 3), idx = new Uint32Array(ab, o, ni), flags = new Uint8Array(ab, o + ni * 4, nv);
const lock = { length: pos.length, [Symbol.iterator]: () => flags[Symbol.iterator]() };   // 0.21 checks the lock's length against pos, but copies one byte per vertex
const [out, err] = S.simplifyWithAttributes(idx, pos, 3, nor, 3, [0.35, 0.35, 0.35], lock, Math.min(ni, target * 3), 1, []);
writeFileSync(dst, Buffer.from(new Uint32Array(out).buffer));
console.error(`tris ${ni / 3} -> ${out.length / 3} (error ${err.toFixed(5)})`);
