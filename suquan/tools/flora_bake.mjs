import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const [job, out] = process.argv.slice(2), J = JSON.parse(fs.readFileSync(job));
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--max-old-space-size=9000'] });
fs.mkdirSync(out, { recursive: true });
await Promise.all(J.map(async ([fn, name, arg]) => {
  const p = await b.newPage(); p.on('pageerror', (e) => console.log(name, 'ERR', e.message)); p.on('console', (m) => m.type() === 'error' && console.log(name, m.text().slice(0, 300)));
  await p.goto('http://localhost:8130/bake.html'); await p.waitForFunction(() => window.ready);
  const r = await p.evaluate(([f, a]) => window[f](a), [fn, arg]); const sv = (d, f) => fs.writeFileSync(`${out}/${f}.png`, Buffer.from(d.split(',')[1], 'base64'));
  if (fn === 'clump') { sv(r[0], name + '.a'); sv(r[1], name + '.n'); }
  else { if (r.tiles) { r.tiles.forEach((t, i) => { sv(t[0], `${name}${i}.a`); sv(t[1], `${name}${i}.n`); }); r.tiles = r.tiles.length; } fs.writeFileSync(`${out}/${name}.json`, JSON.stringify(r)); }
  console.log(name, 'ok', r.cl?.length ?? '', (r.wood || (Array.isArray(r) && fn === 'rocks' ? r : [])).map((w) => w.idx.length / 3).join()); await p.close();
}));
await b.close();
