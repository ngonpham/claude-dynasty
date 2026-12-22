// Every static and dynamic import reachable from suquan/src/main.js resolves (through index.html's import map) to a file.
//   node suquan/checks/imports.mjs
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const page = new URL('../index.html', import.meta.url), html = readFileSync(page, 'utf8');
const map = Object.entries(JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports).map(([k, v]) => [/^\.?\.?\//.test(k) ? new URL(k, page).href : k, new URL(v, page).href]).sort((a, b) => b[0].length - a[0].length);
const resolve = (s, from) => { const u = /^\.?\.?\//.test(s) ? new URL(s, from).href : s; for (const [k, v] of map) { if (u === k) return v; if (k.endsWith('/') && u.startsWith(k)) return v + u.slice(k.length); } return u; };
const seen = new Set(), bad = [], todo = [new URL('../src/main.js', import.meta.url).href];
while (todo.length) {
  const f = todo.pop(); if (seen.has(f)) continue; seen.add(f);
  const src = readFileSync(fileURLToPath(f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const m of src.matchAll(/(?:from|import)\s*\(?\s*'((?:\.|three|engine)[^'$]*)'/g)) { const r = resolve(m[1], f); if (!r.startsWith('file:') || !existsSync(fileURLToPath(r))) bad.push(`${fileURLToPath(f)}: ${m[1]}`); else if (r.endsWith('.js')) todo.push(r); }
}
console.log(bad.length ? 'UNRESOLVED\n' + bad.join('\n') : `ok: ${seen.size} modules`); process.exit(bad.length ? 1 : 0);
