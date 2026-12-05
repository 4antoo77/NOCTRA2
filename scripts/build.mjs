// Genera dist/ con el sitio minificado (JS y CSS archivo por archivo, sin cambiar nombres globales).
// Uso: npm run build   ·   El workflow «Publicar sitio» sube dist/ a GitHub Pages.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist');
const EXCLUDE = new Set([
  'node_modules',
  '.git',
  '.github',
  '.claude',
  '.playwright-cli',
  'dist',
  'backend',
  'scripts',
  'tests',
  'package.json',
  'package-lock.json',
  'server.mjs',
  '.prettierrc.json',
  'eslint.config.mjs',
  'README.md',
  'prueba-reproductor.html'
]);

fs.rmSync(OUT, { recursive: true, force: true });
let before = 0;
let after = 0;

async function copy(dir, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (dir === ROOT && EXCLUDE.has(entry.name)) continue;
    const from = path.join(dir, entry.name);
    const to = path.join(outDir, entry.name);
    if (entry.isDirectory()) {
      await copy(from, to);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (ext === '.js' || ext === '.css') {
      const source = fs.readFileSync(from, 'utf8');
      const { code } = await transform(source, {
        loader: ext === '.js' ? 'js' : 'css',
        minify: true,
        legalComments: 'none'
      });
      fs.writeFileSync(to, code);
      before += Buffer.byteLength(source);
      after += Buffer.byteLength(code);
    } else {
      fs.copyFileSync(from, to);
    }
  }
}

await copy(ROOT, OUT);
const kb = n => (n / 1024).toFixed(0) + ' KB';
console.log(
  `dist/ listo: JS+CSS ${kb(before)} → ${kb(after)} (−${Math.round((1 - after / before) * 100)} %)`
);
