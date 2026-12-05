// Prueba de humo end-to-end: Chromium + sitio estático + Worker real (sobre SQLite).
//   npm run e2e        (requiere Playwright y Chromium instalados)
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../backend/src/index.js';
import { createPassword } from '../backend/src/lib/util.js';
import { createD1 } from '../tests/helpers/d1.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3171;
const SITE = process.env.E2E_HOST ? `http://${process.env.E2E_HOST}:${PORT}` : `http://localhost:${PORT}`;
const API = 'https://noctra2-api.anthony-carias2.workers.dev';

// --- Base de datos y Worker reales ---
const DB = createD1();
const env = { DB, PAGES_ORIGIN: SITE };
const addUser = async (username, password, role) => {
  const p = await createPassword(password);
  DB.sqlite
    .prepare('INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,?,?)')
    .run(username, p.hash, p.salt, role, 1);
};
await addUser('admin', '1234', 'admin');
const fid = n => 'F'.repeat(8) + String(n).padStart(4, '0') + 'abcdef';
const ins = DB.sqlite.prepare(
  'INSERT INTO catalog(id,title,genre,year,description,poster,file_id,series_name,path,height,size,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'
);
for (let i = 1; i <= 8; i++)
  ins.run(
    'gdrive-' + fid(i),
    'Película ' + i,
    i % 2 ? 'Acción' : 'Drama',
    '20' + (10 + i),
    'Sinopsis ' + i,
    '',
    fid(i),
    '',
    '',
    1080,
    1,
    i
  );
for (let e = 1; e <= 3; e++)
  ins.run(
    'gdrive-' + fid(20 + e),
    `Serie Demo S01E0${e}`,
    'Drama',
    '2020',
    'Serie',
    '',
    fid(20 + e),
    'Serie Demo',
    '',
    720,
    1,
    30 + e
  );

// --- Servidor del sitio ---
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' },
  stdio: 'ignore'
});
const stop = () => server.kill();
process.on('exit', stop);
await new Promise(r => setTimeout(r, 700));

const browser = await chromium.launch({
  args: process.env.E2E_HOST ? [`--host-resolver-rules=MAP ${process.env.E2E_HOST} 127.0.0.1`] : []
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
const problems = [];
page.on('pageerror', e => problems.push('pageerror: ' + e.message));
page.on('console', m => {
  const t = m.text();
  if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(t)) problems.push('console: ' + t);
  if (/Content Security Policy|Refused to/i.test(t)) problems.push('CSP: ' + t);
});

await ctx.route(API + '/**', async route => {
  const req = route.request();
  const headers = { ...req.headers(), origin: SITE, 'cf-connecting-ip': '9.9.9.9' };
  const res = await worker.fetch(
    new Request(req.url(), {
      method: req.method(),
      headers,
      body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData()
    }),
    env,
    { waitUntil() {} }
  );
  const out = {};
  res.headers.forEach((v, k) => (out[k] = v));
  await route.fulfill({ status: res.status, headers: out, body: Buffer.from(await res.arrayBuffer()) });
});
// Recursos externos (CDN de reproductores, TMDB): no son parte de la prueba.
await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|image\.tmdb\.org|accounts\.google\.com)\//, r => r.abort());

const shot = name =>
  process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }) : null;
const step = async (name, fn) => {
  try {
    await fn();
    console.log('  ✓ ' + name);
  } catch (e) {
    console.log('  ✗ ' + name + '\n    ' + e.message.split('\n')[0]);
    await page
      .screenshot({
        path: process.env.E2E_SHOTS
          ? `${process.env.E2E_SHOTS}/fail-${name.replace(/\W+/g, '-')}.png`
          : undefined
      })
      .catch(() => {});
    problems.push('step: ' + name);
  }
};

// Accesibilidad automática (axe-core) sobre las pantallas principales. Solo falla con problemas serios.
const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
async function axeViolations() {
  await page.evaluate(axeSource);
  if (process.env.E2E_AXE_ALL) await page.evaluate(() => (window.__axeAll = true));
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations
      .filter(v => (window.__axeAll ? true : ['serious', 'critical'].includes(v.impact)))
      .map(v => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.slice(0, 4).map(n => n.target.join(' '))
      }));
  });
}
const axeStep = (name, extra) =>
  step('accesibilidad: ' + name, async () => {
    if (extra) await extra();
    const v = await axeViolations();
    if (process.env.E2E_AXE_VERBOSE && v.length) console.log(JSON.stringify(v, null, 1));
    assert.deepEqual(
      v.map(x => x.id),
      [],
      'Violaciones: ' + v.map(x => x.id + ' → ' + x.nodes.join(' | ')).join(' ; ')
    );
  });

console.log('E2E ANTOO PELIS');
await step('la página de login carga', async () => {
  await page.goto(SITE + '/antoopelis/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#login-username', { state: 'visible', timeout: 15000 });
});
await axeStep('pantalla de login sin violaciones graves');
await step('credenciales incorrectas muestran error', async () => {
  await page.fill('#login-username', 'admin');
  await page.fill('#login-password', 'nope-nope');
  await page.click('#login-submit');
  await page.waitForFunction(() => document.getElementById('login-error').textContent.length > 0);
});
await step('login con contraseña corta obliga a cambiarla (no se puede cerrar con Esc)', async () => {
  await page.fill('#login-password', '1234');
  await page.click('#login-submit');
  await page.waitForSelector('#noctra-password-dialog[open]', { timeout: 15000 });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#noctra-password-dialog[open]').count(), 1);
  await shot('1-password');
});
await step('la contraseña nueva debe coincidir y tener 8+', async () => {
  await page.fill('#pw-current', '1234');
  await page.fill('#pw-next', 'nueva-clave-9');
  await page.fill('#pw-repeat', 'otra-cosa-99');
  await page.click('#noctra-password-dialog button[type=submit]');
  await page.waitForFunction(() =>
    /no coinciden/.test(document.querySelector('#noctra-password-dialog .admin-error').textContent)
  );
});
await step('cambio de contraseña exitoso cierra el diálogo', async () => {
  await page.fill('#pw-repeat', 'nueva-clave-9');
  await page.click('#noctra-password-dialog button[type=submit]');
  await page.waitForSelector('#noctra-password-dialog', { state: 'detached', timeout: 15000 });
});
await step('el catálogo se muestra (películas y serie)', async () => {
  await page.waitForFunction(() => document.querySelectorAll('.hbo-tile, .movie-card').length >= 5, null, {
    timeout: 20000
  });
  await page.waitForTimeout(800);
  await shot('2-home');
});
await axeStep('inicio sin violaciones graves');
await step('el service worker se registra', async () => {
  const ok = await page.evaluate(async () => {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise(r => setTimeout(() => r(null), 8000))
    ]);
    return !!reg;
  });
  assert.ok(ok);
});
await step('recargar mantiene la sesión', async () => {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelectorAll('.hbo-tile, .movie-card').length >= 5, null, {
    timeout: 20000
  });
});
await step('la biblioteca filtra por año y ordena por valoración o año', async () => {
  await page.evaluate(() => document.querySelector('button.nav[data-page="library"]')?.click());
  await page.waitForSelector('#year-filter:not([hidden])', { timeout: 15000 });
  assert.ok((await page.locator('#year-filter option').count()) > 2);
  await page.selectOption('#year-filter', '2012');
  await page.waitForFunction(
    () => document.querySelectorAll('#real-grid .movie-card, #real-grid .hbo-tile').length === 1
  );
  await shot('4-library-year');
  await page.selectOption('#year-filter', '');
  await page.selectOption('#sort', 'year');
  await page.waitForFunction(
    () =>
      document.querySelector('#real-grid .movie-card strong, #real-grid .hbo-tile strong')?.textContent ===
      'Película 8'
  );
});
await step('en móvil no hay desbordamiento horizontal', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => document.querySelector('button.nav[data-page="home"]')?.click());
  await page.waitForTimeout(500);
  await shot('5-mobile');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, 'desborda ' + overflow + 'px');
  await page.setViewportSize({ width: 1280, height: 800 });
});
await step('el panel de administración muestra el estado del sistema', async () => {
  await page.evaluate(() =>
    [...document.querySelectorAll('.noctra-userbar button')]
      .find(b => /Administrar/i.test(b.textContent))
      ?.click()
  );
  await page.waitForSelector('#noctra-admin-dialog[open] .admin-health', { timeout: 15000 });
  const text = await page.locator('.admin-health').innerText();
  assert.match(text, /Google Drive/);
  assert.match(text, /Copias de seguridad/);
  await shot('3-admin');
});
await axeStep('panel de administración sin violaciones graves');
await step('cerrar sesión vuelve al login', async () => {
  await page.evaluate(() => window.noctraCloud.logout());
  await page.waitForSelector('#login-username', { state: 'visible', timeout: 15000 });
});
await step('la contraseña vieja ya no sirve y la nueva sí', async () => {
  const r = async pw =>
    (
      await worker.fetch(
        new Request(API + '/api/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '8.8.8.8' },
          body: JSON.stringify({ username: 'admin', password: pw })
        }),
        env,
        {}
      )
    ).status;
  assert.equal(await r('1234'), 401);
  assert.equal(await r('nueva-clave-9'), 200);
});
await step('sin errores de JavaScript ni de CSP', async () => {
  assert.deepEqual(
    problems.filter(p => !p.startsWith('step:')),
    []
  );
});

await browser.close();
stop();
const failed = problems.filter(p => p.startsWith('step:'));
console.log(failed.length ? `\n${failed.length} paso(s) fallaron.` : '\nTodo correcto.');
if (problems.length) {
  console.log(problems.join('\n'));
  process.exit(1);
}
