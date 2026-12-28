// Scenery shots: node suquan/tools/scenes.mjs <outdir> [map:view …]  (server on :8123, repo root). Views per map below; W / H env.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
// [x, z, yaw, { dist, h, up, fov }]
const V = {
  hoalu: { start: [0, -146, 0], gate: [0, -60, 0], field: [0, 20, 0], camp: [0, 120, 0], side: [-20, 10, 1.9], dais: [0, 170, 0], bridge: [6, -104, -0.5, { dist: 7 }], wide: [0, -10, 0.5, { dist: 26, h: 12 }], low: [12, 40, -0.6, { dist: 4, h: 1.3 }] },
  tayphuliet: { start: [0, -172, 0], hamlet: [0, -104, 0], free: [0, -72, 0], fort: [0, -6, 0], river: [0, 190, 0.6], shore: [0, 146, 0.5, { dist: 7, h: 2.4 }], bank: [22, 192, 2.6, { dist: 6 }], side: [-20, -30, -1.7], wide: [0, -60, 0.4, { dist: 26, h: 12 }], low: [10, -60, -0.7, { dist: 4, h: 1.3 }] },
  dodong: { start: [0, -166, 0], free: [0, -8, 0], pool: [-20, 60, 0.8], cit: [0, 100, 0], side: [18, -60, 2.1], ford: [0, -74, 0.35], wide: [0, -30, 0.3, { dist: 26, h: 12 }], low: [-10, -90, 0.7, { dist: 4, h: 1.3 }] },
  phongchau: { start: [0, -176, 0], free: [0, -150, 0], hill: [0, -20, 0], fort: [0, 90, 0], summit: [0, 172, 0], side: [-30, 60, -2.0], wide: [0, 20, 0.4, { dist: 26, h: 12 }], low: [10, -110, 0.8, { dist: 4, h: 1.3 }] },
};
const [out, ...want] = process.argv.slice(2), by = {};
for (const w of want.length ? want : Object.keys(V)) { const [m, v] = w.split(':'); (by[m] ||= []).push(...(v ? v.split(',') : Object.keys(V[m]))); }
const W = +(process.env.W || 1280), H = +(process.env.H || 720);
await Promise.all(Object.entries(by).map(async ([m, vs]) => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H } }); const seen = new Set();
  const say = (s) => { s = s.slice(0, 700); if (!seen.has(s) && !/GPU stall|preserveDrawing/.test(s)) { seen.add(s); console.log(m, s); } };
  p.on('pageerror', (e) => say('PAGEERROR ' + e.message + ' ' + (e.stack || '').split('\n')[1])); p.on('console', (c) => (c.type() === 'error' || process.env.LOG) && say(c.text()));
  const t0 = Date.now();
  await p.goto(`http://localhost:8123/suquan/tools/scene.html?map=${m}&hq&dpr=1${process.env.Q || ''}`); await p.waitForFunction(() => window.ready, null, { timeout: 60000 }).catch(() => { console.log(m, 'NOT READY'); vs = []; });
  for (const v of vs) { await p.evaluate((a) => window.look(...a), V[m][v]); await p.locator('#c').screenshot({ path: `${out}/${m}-${v}.png`, timeout: 90000 }); }
  console.log(m, vs.length, 'views', Math.round((Date.now() - t0) / 1000) + ' s'); await b.close();
}));
