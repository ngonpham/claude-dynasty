// HUD / menu portraits: head shots of the ten textured officers → suquan/src/chars/skin/<id>.face.jpg (384²).
// Needs a static server on the repo root (python3 -m http.server 8123).   node suquan/tools/faces.mjs
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { fileURLToPath } from 'node:url';
const ids = ['dinhbolinh', 'nguyenbac', 'lehoan', 'dinhlien', 'phambachho', 'khuongviet', 'docanhthac', 'kieuconghan', 'nguyensieu', 'ngoxuongvan'];
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 384, height: 384 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log(m.text()));
await p.goto(`http://localhost:8123/suquan/tools/viewer.html?face&ids=${ids.join(',')}`);
await p.waitForFunction(() => window.__done, null, { timeout: 90000 });
for (const id of ids) {
  await p.evaluate((i) => new Promise((r) => { window.shoot(i); requestAnimationFrame(() => { window.shoot(i); r(); }); }), id);
  await p.screenshot({ path: fileURLToPath(new URL(`../src/chars/skin/${id}.face.jpg`, import.meta.url)), type: 'jpeg', quality: 88 });
}
await b.close();
