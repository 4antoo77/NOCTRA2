// Lanza a la vez todas las pruebas end-to-end: cada una usa su puerto, su base de datos y su navegador.
// Las opciones están en e2e-kit.mjs.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const run = name =>
  new Promise(resolve => {
    const started = Date.now(),
      file = fileURLToPath(new URL(name, import.meta.url)),
      child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', file]);
    let output = '';
    for (const stream of [child.stdout, child.stderr])
      stream.setEncoding('utf8').on('data', text => (output += text));
    child.on('close', code => {
      console.log(`${output.trimEnd()}\n(${Math.round((Date.now() - started) / 1000)} s)\n`);
      resolve(code);
    });
  });
const codes = await Promise.all(['e2e.mjs', 'e2e-profiles.mjs', 'e2e-admin.mjs'].map(run));
process.exit(codes.some(code => code !== 0) ? 1 : 0);
