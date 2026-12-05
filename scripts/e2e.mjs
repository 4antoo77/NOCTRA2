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
// E2E_DIST=1 prueba el sitio ya minificado (dist/) en lugar del código fuente.
let siteRoot = ROOT;
if (process.env.E2E_DIST) {
  siteRoot = path.join(ROOT, 'dist');
  fs.copyFileSync(path.join(ROOT, 'server.mjs'), path.join(siteRoot, 'server.mjs'));
}
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: siteRoot,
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
await step('la página de inicio de ANTOO carga con su CSP, fuentes locales y script externo', async () => {
  const home = await ctx.newPage();
  home.on(
    'console',
    m => /Content Security Policy|Refused to/i.test(m.text()) && problems.push('CSP(home): ' + m.text())
  );
  home.on('pageerror', e => problems.push('pageerror(home): ' + e.message));
  await home.goto(SITE + '/', { waitUntil: 'load' });
  assert.equal(await home.locator('#copyright-year').innerText(), String(new Date().getFullYear()));
  const fonts = await home.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/"/g, ''));
  });
  assert.ok(fonts.includes('DM Sans'), 'DM Sans local cargada: ' + fonts.join(','));
  const manifest = await home.evaluate(() =>
    fetch(document.querySelector('link[rel=manifest]').href).then(r => r.json())
  );
  assert.ok(manifest.icons.some(i => i.type === 'image/png' && i.sizes === '512x512'));
  await home.close();
});
await step('sin errores de JavaScript ni de CSP', async () => {
  assert.deepEqual(
    problems.filter(p => !p.startsWith('step:')),
    []
  );
});

// --- Escenario 2: API bajo el mismo sitio → sesión por cookie HttpOnly (el JavaScript no ve el token) ---
console.log('E2E sesión por cookie (api.app.test ↔ app.test)');
const COOKIE_SITE = `http://app.test:${PORT}`;
const cookieEnv = { DB, PAGES_ORIGIN: COOKIE_SITE };
const cookieBrowser = await chromium.launch({ args: [`--host-resolver-rules=MAP app.test 127.0.0.1`] });
const cctx = await cookieBrowser.newContext({ viewport: { width: 1280, height: 800 } });
const cpage = await cctx.newPage();
cpage.on('pageerror', e => problems.push('cookie pageerror: ' + e.message));
if (process.env.E2E_DEBUG) {
  cpage.on('console', m => console.log('   [console]', m.text()));
  cpage.on('requestfailed', r => console.log('   [fail]', r.url(), r.failure()?.errorText));
  cpage.on(
    'response',
    async r =>
      r.url().includes('api.app.test') &&
      console.log('   [api]', r.status(), r.url().replace('https://api.app.test', ''))
  );
}
await cctx.route('https://api.app.test/**', async route => {
  const req = route.request();
  // Las peticiones simuladas no reciben la cabecera Cookie automáticamente: la armamos desde el almacén del navegador.
  if (req.url().endsWith('/api/catalog')) await new Promise(r => setTimeout(r, 900)); // para ver el esqueleto de carga
  const jar = await cctx.cookies('https://api.app.test');
  const headers = { ...(await req.allHeaders()), origin: COOKIE_SITE, 'cf-connecting-ip': '7.7.7.7' };
  if (jar.length) headers.cookie = jar.map(c => `${c.name}=${c.value}`).join('; ');
  const res = await worker.fetch(
    new Request(req.url(), {
      method: req.method(),
      headers,
      body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData()
    }),
    cookieEnv,
    { waitUntil() {} }
  );
  const out = {};
  res.headers.forEach((v, k) => (out[k] = v));
  // Playwright no aplica Set-Cookie de respuestas simuladas; lo copiamos al navegador como lo haría Chromium.
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) {
    const [pair, ...attrs] = setCookie.split(';').map(x => x.trim());
    const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
    const attr = k => attrs.find(x => x.toLowerCase().startsWith(k.toLowerCase()));
    const maxAge = Number((attr('Max-Age') || '=1').split('=')[1]);
    await cctx.addCookies([
      {
        name,
        value,
        url: 'https://api.app.test',
        httpOnly: !!attr('HttpOnly'),
        secure: !!attr('Secure'),
        sameSite: (attr('SameSite') || '=Lax').split('=')[1],
        expires: maxAge > 0 ? Math.floor(Date.now() / 1000) + maxAge : 1
      }
    ]);
  }
  await route.fulfill({ status: res.status, headers: out, body: Buffer.from(await res.arrayBuffer()) });
});
await cctx.route(/\/config\.js/, r =>
  r.fulfill({
    contentType: 'text/javascript',
    body: "window.NOCTRA2_CONFIG={API_BASE:'https://api.app.test'};"
  })
);
await cctx.route(/^https:\/\/(cdn\.jsdelivr\.net|image\.tmdb\.org|accounts\.google\.com)\//, r => r.abort());
const cstep = async (name, fn) => {
  try {
    await fn();
    console.log('  ✓ ' + name);
  } catch (e) {
    console.log('  ✗ ' + name + '\n    ' + e.message.split('\n')[0]);
    problems.push('step: ' + name);
  }
};
await cstep(
  'login por cookie: no queda ningún token en el almacenamiento ni en document.cookie',
  async () => {
    await cpage.goto(COOKIE_SITE + '/antoopelis/', { waitUntil: 'domcontentloaded' });
    await cpage.waitForSelector('#login-username', { state: 'visible', timeout: 15000 });
    await cpage.fill('#login-username', 'admin');
    await cpage.fill('#login-password', 'nueva-clave-9');
    await cpage.click('#login-submit');
    await cpage.waitForSelector('#noctra-skeleton .sk-card', { timeout: 8000 });
    if (process.env.E2E_SHOTS) await cpage.screenshot({ path: `${process.env.E2E_SHOTS}/6-skeleton.png` });
    await cpage.waitForFunction(() => document.querySelectorAll('.hbo-tile, .movie-card').length >= 5, null, {
      timeout: 20000
    });
    const exposed = await cpage.evaluate(() => ({
      session: Object.keys(sessionStorage),
      local: Object.keys(localStorage).filter(k => /token/i.test(k)),
      cookie: document.cookie
    }));
    assert.deepEqual(
      exposed.session.filter(k => /token/i.test(k)),
      []
    );
    assert.deepEqual(exposed.local, []);
    assert.ok(!/antoo_session/.test(exposed.cookie), 'la cookie debe ser HttpOnly');
    const jar = await cctx.cookies();
    const c = jar.find(x => x.name === 'antoo_session');
    assert.ok(c && c.httpOnly && c.secure, 'cookie HttpOnly+Secure en el navegador');
  }
);
await cstep('recargar mantiene la sesión gracias a la cookie', async () => {
  await cpage.reload({ waitUntil: 'domcontentloaded' });
  await cpage.waitForFunction(() => document.querySelectorAll('.hbo-tile, .movie-card').length >= 5, null, {
    timeout: 20000
  });
});
await cstep('cerrar sesión borra la cookie', async () => {
  await cpage.evaluate(() => window.noctraCloud.logout());
  await cpage.waitForSelector('#login-username', { state: 'visible', timeout: 15000 });
  assert.equal(
    (await cctx.cookies()).some(x => x.name === 'antoo_session' && x.value),
    false
  );
});
await cookieBrowser.close();

await browser.close();
stop();
const failed = problems.filter(p => p.startsWith('step:'));
console.log(failed.length ? `\n${failed.length} paso(s) fallaron.` : '\nTodo correcto.');
if (problems.length) {
  console.log(problems.join('\n'));
  process.exit(1);
}
