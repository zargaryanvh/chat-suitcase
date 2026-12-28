// Writes THIRD-PARTY-NOTICES.txt: the licence text of every package that ends up inside the app.
//   npm run notices   (after changing dependencies)
import fs from 'node:fs';
import path from 'node:path';

const ROOTS = ['tar', 'react', 'react-dom', '@mui/material', '@mui/icons-material', '@emotion/react', '@emotion/styled', '@fontsource/plus-jakarta-sans'];
const seen = new Map();
const find = (name, from) => {
  for (let d = from; ; d = path.dirname(d)) {
    const p = path.join(d, 'node_modules', name);
    if (fs.existsSync(path.join(p, 'package.json'))) return p;
    if (path.dirname(d) === d) return null;
  }
};
const visit = (name, from) => {
  const dir = find(name, from);
  if (!dir || seen.has(dir) || name.startsWith('@types/')) return;
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying|ofl)/i.test(f));
  seen.set(dir, { name, version: pkg.version, license: pkg.license ?? 'see text', text: file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : `Licence: ${pkg.license}. No licence file in the package.` });
  for (const d of Object.keys(pkg.dependencies ?? {})) visit(d, dir);
};
for (const r of ROOTS) visit(r, process.cwd());
const all = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
const head = 'Chat Suitcase includes these packages. Electron and Chromium come with their own\nLICENSE.electron.txt and LICENSES.chromium.html next to the app.\n';
fs.writeFileSync('THIRD-PARTY-NOTICES.txt', head + all.map((p) => `\n${'='.repeat(78)}\n${p.name} ${p.version} (${p.license})\n${'='.repeat(78)}\n\n${p.text}\n`).join('').replace(/\r\n/g, '\n'));
console.log(`${all.length} packages`);
