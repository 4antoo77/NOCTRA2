// Sella con un hash del contenido los parámetros ?v= de los recursos locales (HTML y cargas dinámicas
// de auth.js), para que el navegador descargue lo nuevo solo cuando el archivo cambió.
//   node scripts/stamp.mjs          reescribe los ?v=
//   node scripts/stamp.mjs --check  falla si algún ?v= está desactualizado (lo usa la CI)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const HTML_FILES = ['antoopelis/index.html'];
const DYNAMIC_HOST = 'auth.js';

const hashOf = file =>
  crypto
    .createHash('sha1')
    .update(fs.readFileSync(path.join(ROOT, file)))
    .digest('hex')
    .slice(0, 8);
const stale = [];

function write(file, text) {
  const full = path.join(ROOT, file);
  if (fs.readFileSync(full, 'utf8') === text) return;
  stale.push(file);
  if (!check) fs.writeFileSync(full, text);
}

// 1) Scripts que auth.js carga después de iniciar sesión.
{
  const text = fs.readFileSync(path.join(ROOT, DYNAMIC_HOST), 'utf8');
  const next = text.replace(/script\('([^'?]+)\?v=[^']*'\)/g, (m, file) => {
    if (!fs.existsSync(path.join(ROOT, file))) return m;
    return `script('${file}?v=${hashOf(file)}')`;
  });
  write(DYNAMIC_HOST, next);
}

// 2) Referencias ?v= en las páginas HTML (relativas a la raíz porque usan <base href="/">).
for (const file of HTML_FILES) {
  const dir = path.dirname(file);
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const hasBaseRoot = /<base\s+href=["']\/["']/i.test(html);
  const next = html.replace(/((?:src|href)=")([^"?#]+)\?v=[^"]*(")/g, (m, a, ref, c) => {
    if (/^(?:https?:|data:)/i.test(ref)) return m;
    const rel = ref.startsWith('/') ? ref.slice(1) : hasBaseRoot ? ref : path.join(dir, ref);
    if (!fs.existsSync(path.join(ROOT, rel))) return m;
    // El hash de auth.js debe calcularse con su contenido ya sellado (paso 1, que ya se escribió o se simula).
    return `${a}${ref}?v=${hashOf(rel)}${c}`;
  });
  write(file, next);
}

if (check && stale.length) {
  console.error('Versiones ?v= desactualizadas en: ' + stale.join(', ') + '\nEjecuta: npm run stamp');
  process.exit(1);
}
console.log(stale.length ? 'Sellado actualizado en: ' + stale.join(', ') : 'Versiones ?v= al día.');
