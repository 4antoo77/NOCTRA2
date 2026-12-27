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
const PORT = Number(process.env.E2E_PORT) || 3171;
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
    'https://image.tmdb.org/t/p/w500/e2e' + i + '.jpg',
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

// E2E_BIG=1: catálogo parecido al real (varias series con muchos episodios y géneros distintos) para reproducir fallos de datos.
if (process.env.E2E_BIG) {
  const series = [
    ['bojack', 76, 'Animación', '2014'],
    ['the boys', 40, 'Ciencia ficción', '2019'],
    ['the last of us', 16, 'Drama', '2023']
  ];
  let n = 100;
  for (const [name, count, genre, year] of series)
    for (let e = 1; e <= count; e++) {
      n++;
      ins.run(
        'gdrive-' + fid(n),
        `${name} S01E${String(e).padStart(2, '0')}`,
        genre,
        year,
        'Serie',
        'https://image.tmdb.org/t/p/w500/s' + n + '.jpg',
        fid(n),
        name,
        '',
        1080,
        1,
        n
      );
    }
  for (let m = 0; m < 200; m++) {
    n++;
    ins.run(
      'gdrive-' + fid(n),
      'Peli extra ' + m,
      ['Acción', 'Animación', 'Terror', 'Comedia', 'Documental'][m % 5],
      String(2000 + (m % 25)),
      'Sinopsis',
      'https://image.tmdb.org/t/p/w500/x' + n + '.jpg',
      fid(n),
      '',
      '',
      1080,
      1,
      n
    );
  }
}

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
await ctx.route(/^https:\/\/(cdn\.jsdelivr\.net|accounts\.google\.com)\//, r => r.abort());
// Portadas de TMDB: se sirve una imagen de colores para poder comprobar el aspecto (color real, insignias, vista previa).
await ctx.route(/^https:\/\/image\.tmdb\.org\//, r =>
  r.fulfill({
    status: 200,
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750" viewBox="0 0 500 750"><rect width="500" height="750" fill="#8b6cd6"/><circle cx="250" cy="300" r="110" fill="#8b6cd6"/></svg>'
  })
);

const shot = name =>
  process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }) : null;
const step = async (name, fn) => {
  try {
    await fn();
    console.log('  ✓ ' + name);
  } catch (e) {
    console.log('  ✗ ' + name + '\n    ' + e.message.split('\n')[0]);
    if (process.env.E2E_DEBUG)
      console.log(
        '   [state]',
        await page
          .evaluate(() => ({
            cls: document.body.className,
            card: document.querySelector('.ux-preview')?.outerHTML.slice(0, 120),
            keys: [...document.querySelectorAll('.hbo-tile')].map(t => t.dataset.key).slice(0, 4),
            active: document.activeElement?.outerHTML.slice(0, 120)
          }))
          .catch(e => String(e)),
        '   [login-error]',
        await page.evaluate(() => document.getElementById('login-error')?.textContent).catch(() => '?')
      );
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
    // Una ventana a medio aparecer tiene menos contraste: antes se espera a que acaben las animaciones.
    await page.evaluate(() =>
      Promise.race([Promise.allSettled(document.getAnimations().map(a => a.finished)), new Promise(r => setTimeout(r, 1000))])
    );
    const v = await axeViolations();
    if (process.env.E2E_AXE_VERBOSE && v.length) console.log(JSON.stringify(v, null, 1));
    assert.deepEqual(
      v.map(x => x.id),
      [],
      'Violaciones: ' + v.map(x => x.id + ' → ' + x.nodes.join(' | ')).join(' ; ')
    );
  });

console.log('E2E ANTOO');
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
if (process.env.E2E_DEBUG) {
  page.on('console', m => console.log('   [console]', m.type(), m.text()));
  page.on('requestfailed', r => console.log('   [fail]', r.url(), r.failure()?.errorText));
  page.on('response', r => console.log('   [resp]', r.status(), r.url().replace(API, '').replace(SITE, '')));
}
await step('login con contraseña corta obliga a cambiarla (no se puede cerrar con Esc)', async () => {
  await page.fill('#login-password', '1234');
  await page.click('#login-submit');
  // Primera vez en este navegador: aparece «¿Quién está viendo?» aunque solo haya un perfil.
  await page.waitForSelector('#noctra-profiles .hp-tile', { timeout: 15000 });
  await page.click('#noctra-profiles .hp-tile:has-text("admin")');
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
await step('administrador: recargar en Series mantiene las series', async () => {
  await page.evaluate(() => document.querySelector('button.nav[data-page="library"]')?.click());
  await page.evaluate(() => document.querySelector('.nav[data-kind="series"]')?.click());
  await page.waitForSelector('#real-grid .movie-card');
  for (let i = 0; i < 2; i++) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => window.noctraCloud?.movies?.length > 0 && document.getElementById('auth-loading')?.hidden,
      null,
      {
        timeout: 20000
      }
    );
    await page.waitForTimeout(1500);
    const state = await page.evaluate(() => ({
      empty: !document.getElementById('empty')?.hidden,
      cards: document.querySelectorAll('#real-grid .movie-card').length,
      msg: document.querySelector('#empty h2')?.textContent
    }));
    assert.equal(state.empty, false, 'admin recarga ' + (i + 1) + ': «' + state.msg + '»');
    assert.ok(state.cards > 0);
  }
  await page.evaluate(() => document.querySelector('button.nav[data-page="home"]')?.click());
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
// --- Escenario: perfiles y mejoras de interfaz ---
console.log('E2E perfiles y mejoras de interfaz');
await addUser('ana', 'clave-ana-123', 'viewer');
const tiles = () => page.locator('.hbo-tile');
const loggedIn = async () =>
  page.waitForFunction(() => document.querySelectorAll('.hbo-tile, .movie-card').length >= 5, null, {
    timeout: 20000
  });
const movieByTitle = title =>
  page.evaluate(t => window.noctraCloud.movies.find(m => m.title === t)?.fileId, title);
// «Cambiar de perfil» (en el diálogo del perfil) abre «¿Quién está viendo?», donde también se administran los perfiles.
const openChooser = async () => {
  await page.click('.antoo-profile-trigger');
  await page.waitForSelector('#antoo-profile-dialog[open]');
  assert.equal(
    await page.locator('#antoo-profile-dialog button', { hasText: 'Administrar perfiles' }).count(),
    0,
    'ya no hay un botón aparte «Administrar perfiles»'
  );
  await page.click('#antoo-profile-dialog button:has-text("Cambiar de perfil")');
  await page.waitForSelector('#noctra-profiles .hp-tile', { timeout: 15000 });
};
await step(
  'la primera vez se muestra «¿Quién está viendo?» aunque la cuenta tenga un solo perfil',
  async () => {
    await page.goto(SITE + '/antoopelis/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#login-username', { state: 'visible', timeout: 15000 });
    await page.fill('#login-username', 'ana');
    await page.fill('#login-password', 'clave-ana-123');
    await page.click('#login-submit');
    await page.waitForSelector('#noctra-profiles .hp-tile', { timeout: 15000 });
    assert.equal(await page.locator('#noctra-profiles .hp-tile').count(), 2); // ana y «Añadir perfil»
    assert.equal(await page.locator('#noctra-profiles .hp-manage').count(), 1);
    await page.click('#noctra-profiles .hp-tile:has-text("ana")');
    await loggedIn();
    const p = await page.evaluate(() => window.noctraCloud.profile);
    assert.equal(p.name, 'ana');
    // Recargar en la misma sesión no vuelve a preguntar.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await loggedIn();
    assert.equal(await page.locator('#noctra-profiles').count(), 0);
  }
);
await step('crear un perfil nuevo y elegirlo en «¿Quién está viendo?»', async () => {
  await page.evaluate(() =>
    window.noctraCloud.request('/api/profiles', { method: 'POST', body: { name: 'Peque', avatar: 'a3' } })
  );
  await openChooser();
  assert.equal(await page.locator('#noctra-profiles .hp-tile').count(), 3); // ana, Peque y «Añadir perfil»
  await shot('7-profiles');
  await page.click('#noctra-profiles .hp-tile:has-text("Peque")');
  await loggedIn();
  assert.equal(await page.evaluate(() => window.noctraCloud.profile.name), 'Peque');
});
await axeStep('selector de perfiles y cabecera sin violaciones graves');
await step('Mi lista es independiente por perfil (y vive en el servidor)', async () => {
  const id = await movieByTitle('Película 3');
  await page.evaluate(
    i => window.noctraCloud.saveFavorite(window.noctraCloud.movies.find(m => m.fileId === i)),
    id
  );
  await page.waitForSelector('.hbo-rail:has(h2:text("Mi lista"))', { timeout: 8000 });
  const server = await page.evaluate(() => window.noctraCloud.request('/api/profile/data'));
  assert.deepEqual(server.favorites, [id]);
  await openChooser();
  await page.click('#noctra-profiles .hp-tile:has-text("ana")');
  await loggedIn();
  assert.equal(await page.locator('.hbo-rail:has(h2:text("Mi lista"))').count(), 0);
});
await step('marcar como visto muestra la insignia y se guarda en el perfil', async () => {
  const id = await movieByTitle('Película 5');
  await page.evaluate(
    i =>
      window.noctraCloud.setWatched(
        window.noctraCloud.movies.find(m => m.fileId === i),
        true
      ),
    id
  );
  await page.waitForSelector('.hbo-tile[data-key="m:' + id + '"] .hbo-seen', { timeout: 8000 });
  const server = await page.evaluate(() => window.noctraCloud.request('/api/profile/data'));
  assert.deepEqual(server.watched, [id]);
});
await step('«Continuar viendo» muestra el tiempo que queda, reanuda y permite quitar', async () => {
  const id = await movieByTitle('Película 2');
  await page.evaluate(
    i =>
      window.noctraCloud.request('/api/watch/progress', {
        method: 'POST',
        body: { mediaId: 'gdrive-' + i, position: 600, duration: 6000 }
      }),
    id
  );
  await page.reload({ waitUntil: 'domcontentloaded' });
  await loggedIn();
  await page.waitForSelector('.hbo-rail:has(h2:text("Continuar viendo")) .hbo-resume-badge', {
    timeout: 8000
  });
  const text = await page
    .locator('.hbo-rail:has(h2:text("Continuar viendo")) .hbo-tile-info small')
    .first()
    .innerText();
  assert.match(text, /Quedan 1 h 30 min/);
  assert.match(await page.locator('.hbo-resume-badge').first().getAttribute('data-text'), /Reanudar · 10:00/);
  await page.locator('.hbo-tile--resume').first().scrollIntoViewIfNeeded();
  await shot('8-continue');
  await page.locator('.hbo-tile--resume').first().hover();
  await page.waitForTimeout(400);
  await shot('8b-continue-hover');
  await page.locator('.hbo-tile--resume .hbo-mini--drop').first().click();
  await page.waitForFunction(() => !document.querySelector('.hbo-tile--resume'), null, { timeout: 8000 });
  const left = await page.evaluate(() => window.noctraCloud.request('/api/watch/progress'));
  assert.equal(left.progress.length, 0);
});
await step('la búsqueda sugiere títulos (también por género) y se abre con el teclado', async () => {
  await page.keyboard.press('/');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'search');
  await page.keyboard.type('pelicula 7', { delay: 20 });
  await page.waitForSelector('.ux-suggest-item', { timeout: 5000 });
  assert.match(await page.locator('.ux-suggest-item').first().innerText(), /Película 7/);
  await shot('9-search');
  await page.fill('#search', 'drama');
  await page.waitForFunction(() => document.querySelectorAll('.ux-suggest-item').length >= 3, null, {
    timeout: 5000
  });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#details[open]', { timeout: 8000 });
  await page.keyboard.press('Escape');
  await page.fill('#search', '');
});
await step('una búsqueda sin resultados muestra una ilustración y permite limpiarla', async () => {
  await page.fill('#search', 'zzzxyz');
  await page.waitForSelector('#empty:not([hidden]) .empty-symbol[data-kind="search"]', { timeout: 8000 });
  await shot('10-empty');
  await page.click('.ux-empty-action');
  await page.waitForFunction(() => document.getElementById('search').value === '');
});
await step('al pasar el mouse sobre una ficha aparece la vista previa con sinopsis y acciones', async () => {
  await page.evaluate(() => document.querySelector('button.nav[data-page="home"]')?.click());
  await page.waitForSelector('.hbo-tile');
  // Las filas se redibujan al entrar en Inicio: se reintenta el hover hasta que la fila queda estable.
  let shown = false;
  for (let attempt = 0; attempt < 6 && !shown; attempt++) {
    await page.mouse.move(5, 5);
    await page.waitForTimeout(400);
    await page.locator('.hbo-tile').nth(2).scrollIntoViewIfNeeded();
    const box = await page.locator('.hbo-tile').nth(2).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    await page.waitForTimeout(1000);
    shown = (await page.locator('.ux-preview:not([hidden]) .ux-preview-play').count()) > 0;
  }
  assert.ok(shown, 'la vista previa no apareció');
  assert.ok((await page.locator('.ux-preview-title').innerText()).length > 0);
  await shot('11-preview');
  await page.mouse.move(5, 5);
  await page.waitForSelector('.ux-preview', { state: 'hidden', timeout: 5000 });
});
await step('las flechas del teclado recorren las filas', async () => {
  await page.locator('.hbo-rail-track:has(.hbo-tile:nth-child(2)) .hbo-tile-main').first().focus();
  const first = await page.evaluate(() => document.activeElement?.closest('.hbo-tile')?.dataset.key);
  await page.keyboard.press('ArrowRight');
  const second = await page.evaluate(() => document.activeElement?.closest('.hbo-tile')?.dataset.key);
  assert.ok(second && second !== first);
});
await step('el orden y el género elegidos se recuerdan al recargar', async () => {
  await page.evaluate(() => document.querySelector('button.nav[data-page="library"]')?.click());
  await page.selectOption('#sort', 'az');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await loggedIn();
  assert.equal(await page.inputValue('#sort'), 'az');
});
await step('sin opción de tema; tamaño de letra y portadas con su color desde el perfil', async () => {
  await page.click('.antoo-profile-trigger');
  await page.waitForSelector('#antoo-profile-dialog[open] .ux-appearance');
  assert.equal(
    await page.locator('.ux-appearance button[data-value="light"]').count(),
    0,
    'ya no se puede cambiar de tema'
  );
  await page.click('.ux-appearance button[data-value="lg"]');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.font), 'lg');
  await shot('12-font');
  await page.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await page.evaluate(() => document.documentElement.dataset.font), 'lg');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme || ''), '');
  await loggedIn();
  // Las portadas deben verse con su color real.
  const colorAt = async (x, y) => {
    const buf = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
    return page.evaluate(async b64 => {
      const im = new Image();
      im.src = 'data:image/png;base64,' + b64;
      await im.decode();
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      const g = c.getContext('2d');
      g.drawImage(im, 0, 0);
      return Array.from(g.getImageData(0, 0, 1, 1).data.slice(0, 3));
    }, buf.toString('base64'));
  };
  const centerColor = async selector => {
    const loc = page.locator(selector).first();
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    return colorAt(box.x + box.width / 2, box.y + box.height * 0.35);
  };
  const REAL = [139, 108, 214];
  // Margen amplio: sobre la portada hay degradados; una inversión equivocada cambiaría el color por completo.
  const near = (got, want = REAL) => got.every((v, i) => Math.abs(v - want[i]) <= 32);
  // Bajo los degradados oscuros de la portada grande solo se comprueba que siga siendo morada (invertida sería verdosa).
  const purple = c => c[2] > c[0] && c[2] > c[1] && c[2] > 100;
  await page.evaluate(() => document.querySelector('button.nav[data-page="home"]')?.click());
  await page.waitForTimeout(600);
  await shot('12b-home');
  const rail = await centerColor('#hbo-rails .hbo-art img');
  assert.ok(near(rail), 'portada de la fila con color cambiado : ' + rail);
  await shot('12c-rails');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForSelector('.hero .abyss-hero-backdrop'); // la portada aparece cuando su imagen ya está lista
  const heroBox = await page.locator('.hero .abyss-hero-backdrop').first().boundingBox();
  const heroColor = await colorAt(heroBox.x + heroBox.width * 0.85, heroBox.y + heroBox.height * 0.4);
  assert.ok(purple(heroColor), 'imagen del carrusel principal con color cambiado : ' + heroColor);
  // Vista previa y búsqueda.
  {
    await page.locator('.hbo-tile').nth(2).scrollIntoViewIfNeeded();
    let shown = false;
    for (let attempt = 0; attempt < 6 && !shown; attempt++) {
      await page.mouse.move(5, 5);
      await page.waitForTimeout(400);
      const box = await page.locator('.hbo-tile').nth(2).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
      await page.waitForTimeout(1000);
      shown = (await page.locator('.ux-preview:not([hidden]) .ux-preview-play').count()) > 0;
    }
    assert.ok(shown, 'la vista previa no apareció ');
    await shot('12f-preview');
    const pv = await page.locator('.ux-preview-art img').first().boundingBox();
    const previewColor = await colorAt(pv.x + pv.width / 2, pv.y + pv.height / 2);
    assert.ok(near(previewColor), 'imagen de la vista previa con color cambiado : ' + previewColor);
    await page.mouse.move(5, 5);
    await page.waitForSelector('.ux-preview', { state: 'hidden', timeout: 5000 });
    await page.keyboard.press('/');
    await page.keyboard.type('pelicula', { delay: 20 });
    await page.waitForSelector('.ux-suggest-item', { timeout: 5000 });
    await shot('12g-search');
    const th = await page.locator('.ux-suggest-thumb img').first().boundingBox();
    const thumbColor = await colorAt(th.x + th.width / 2, th.y + th.height / 2);
    assert.ok(near(thumbColor), 'miniatura de la búsqueda con color cambiado : ' + thumbColor);
    await page.fill('#search', '');
    await page.keyboard.press('Escape');
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => document.querySelector('button.nav[data-page="library"]')?.click());
  await page.waitForSelector('#real-grid .movie-card .poster img');
  await page.waitForTimeout(500);
  await shot('12d-library');
  const grid = await centerColor('#real-grid .movie-card .poster img');
  assert.ok(near(grid), 'portada de la biblioteca con color cambiado : ' + grid);
  await page.click('#real-grid .movie-card');
  await page.waitForSelector('.hbo-page-backdrop');
  await page.waitForTimeout(400);
  await shot('12e-detail');
  assert.equal(
    await page.locator('.hbo-chip', { hasText: /^(4K|HD)/ }).count(),
    0,
    'la calidad ya no se muestra'
  );
  const detailBox = await page.locator('.hbo-page-backdrop').first().boundingBox();
  const detail = await colorAt(detailBox.x + detailBox.width * 0.85, detailBox.y + detailBox.height * 0.35);
  assert.ok(purple(detail), 'portada del detalle con color cambiado : ' + detail);
  await page.click('.hbo-page-close');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), null, { timeout: 5000 });
  await page.waitForFunction(() => !/\/peliculas\//.test(location.pathname), null, { timeout: 5000 });
  await page.evaluate(() => {
    localStorage.setItem('noctra2.ui.font', 'md');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await loggedIn();
});
await step('al recargar en Series se siguen viendo las series (sin «No hay títulos»)', async () => {
  await page.evaluate(() => document.querySelector('button.nav[data-page="library"]')?.click());
  // Un género elegido en Películas no debe arrastrarse a Series (ni antes ni después de recargar).
  await page.evaluate(() => document.querySelector('#filters [data-genre="Acción"]')?.click());
  await page.evaluate(() => document.querySelector('.nav[data-kind="series"]')?.click());
  await page.waitForSelector('#real-grid .movie-card');
  assert.match(await page.evaluate(() => location.pathname), /\/series$/);
  // Cambiar el orden dentro de Series no debe vaciar la lista.
  await page.selectOption('#sort', 'az');
  await page.waitForTimeout(300);
  assert.ok(
    (await page.locator('#real-grid .movie-card').count()) > 0,
    'al cambiar el orden en Series la lista quedó vacía'
  );
  for (let i = 0; i < 3; i++) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => window.noctraCloud?.movies?.length > 0 && document.getElementById('auth-loading')?.hidden,
      null,
      {
        timeout: 20000
      }
    );
    await page.waitForTimeout(1500);
    const state = await page.evaluate(() => ({
      empty: !document.getElementById('empty')?.hidden,
      cards: document.querySelectorAll('#real-grid .movie-card').length,
      path: location.pathname
    }));
    assert.equal(state.empty, false, 'recarga ' + (i + 1) + ': aparece «No hay títulos» en ' + state.path);
    assert.ok(state.cards > 0, 'recarga ' + (i + 1) + ': sin series en ' + state.path);
  }
  // Así llega la recarga en producción: la página 404 redirige a /antoopelis/?__route=/antoopelis/series.
  await page.goto(SITE + '/antoopelis/?__route=' + encodeURIComponent('/antoopelis/series'), {
    waitUntil: 'domcontentloaded'
  });
  await page.waitForFunction(
    () => window.noctraCloud?.movies?.length > 0 && document.getElementById('auth-loading')?.hidden,
    null,
    {
      timeout: 20000
    }
  );
  await page.waitForTimeout(1500);
  {
    const state = await page.evaluate(() => ({
      empty: !document.getElementById('empty')?.hidden,
      cards: document.querySelectorAll('#real-grid .movie-card').length,
      path: location.pathname,
      msg: document.querySelector('#empty h2')?.textContent
    }));
    assert.equal(state.empty, false, 'redirección 404: aparece «' + state.msg + '» en ' + state.path);
    assert.ok(state.cards > 0);
  }
  // Al volver a Películas se recupera el género de Películas.
  await page.evaluate(() => document.querySelector('.nav[data-kind="movies"]')?.click());
  await page.waitForFunction(
    () => document.querySelector('#filters [data-genre="Acción"]')?.classList.contains('selected'),
    null,
    {
      timeout: 5000
    }
  );
  await page.evaluate(() => document.querySelector('#filters [data-genre="Todas"]')?.click());
});
await step('los episodios se pueden marcar como vistos', async () => {
  await page.evaluate(() => document.querySelector('button.nav[data-page="library"]')?.click());
  await page.evaluate(() => document.querySelector('.nav[data-kind="series"]')?.click());
  await page.waitForSelector('#real-grid .movie-card');
  await page.click('#real-grid .movie-card');
  await page.waitForSelector('#episodes-dialog[open] .noctra-episode-seen');
  await page.click('#episodes-dialog .noctra-episode-seen >> nth=0');
  await page.waitForSelector('#episodes-dialog .noctra-episode-entry.is-watched');
  await shot('13-episodes');
  await page.keyboard.press('Escape');
});
await step('Mi lista muestra también las series guardadas', async () => {
  await page.evaluate(() => {
    const first = window.noctraCloud.movies.find(m => m.seriesName === 'Serie Demo');
    window.noctraCloud.saveFavorite(first);
  });
  await page.evaluate(() => document.querySelector('button.nav[data-page="list"]')?.click());
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('#real-grid .movie-card')].some(c => /Serie Demo/.test(c.textContent)),
    null,
    { timeout: 8000 }
  );
  const server = await page.evaluate(() => window.noctraCloud.request('/api/profile/data'));
  assert.ok(server.favorites.includes('tv:Serie Demo'));
  await shot('15-mylist');
});
await step('aviso de conexión cuando se pierde internet', async () => {
  await ctx.setOffline(true);
  await page.waitForSelector('.ux-offline:not([hidden])', { timeout: 5000 });
  await ctx.setOffline(false);
  await page.waitForSelector('.ux-offline', { state: 'hidden', timeout: 5000 });
});
await step('administrar perfiles: renombrar y eliminar', async () => {
  await openChooser();
  await page.click('#noctra-profiles .hp-manage');
  await page.click('#noctra-profiles .hp-tile:has-text("Peque")');
  await page.fill('.hp-form input', 'Pequeño');
  await page.click('.hp-form button[type=submit]');
  await page.waitForSelector('#noctra-profiles .hp-tile:has-text("Pequeño")');
  await shot('14-manage');
  page.once('dialog', d => d.accept());
  await page.click('#noctra-profiles .hp-tile:has-text("Pequeño")');
  await page.click('.hp-delete');
  await page.waitForFunction(() => !/Pequeño/.test(document.getElementById('noctra-profiles').textContent));
  await page.click('#noctra-profiles .hp-manage');
  await page.click('#noctra-profiles .hp-tile:has-text("ana")');
  await page.waitForFunction(
    () => window.noctraCloud?.profile?.name === 'ana' && document.querySelector('.noctra-userbar')
  );
});

await step('un perfil puede usar una foto subida desde el dispositivo', async () => {
  await openChooser();
  await page.click('#noctra-profiles .hp-manage');
  await page.click('#noctra-profiles .hp-tile:has-text("ana")');
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGM4YTABjhiI4wAAgNIYgQVURy8AAAAASUVORK5CYII=',
    'base64'
  );
  await page.setInputFiles('.hp-form input[type=file]', {
    name: 'yo.png',
    mimeType: 'image/png',
    buffer: png
  });
  await page.waitForSelector('.hp-pick[data-key=photo] img');
  await page.click('.hp-form button[type=submit]');
  await page.waitForSelector('#noctra-profiles .hp-tile:has-text("ana") img');
  const saved = await page.evaluate(() => window.noctraCloud.request('/api/profiles'));
  const ana = saved.profiles.find(p => p.name === 'ana');
  assert.equal(ana.avatar, 'photo');
  assert.match(ana.photo, /^data:image\/jpeg;base64,/);
  await page.click('#noctra-profiles .hp-manage');
  await page.click('#noctra-profiles .hp-tile:has-text("ana")');
  await page.waitForFunction(
    () => window.noctraCloud?.profile?.name === 'ana' && document.querySelector('.noctra-userbar')
  );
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
    await cpage.waitForSelector('#noctra-profiles .hp-tile', { timeout: 15000 });
    await cpage.click('#noctra-profiles .hp-tile:has-text("admin")');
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
await cstep('con sesión por cookie, recargar en Series mantiene las series', async () => {
  await cpage.evaluate(() => document.querySelector('button.nav[data-page="library"]')?.click());
  await cpage.evaluate(() => document.querySelector('.nav[data-kind="series"]')?.click());
  await cpage.waitForSelector('#real-grid .movie-card');
  for (let i = 0; i < 2; i++) {
    await cpage.reload({ waitUntil: 'domcontentloaded' });
    await cpage.waitForFunction(
      () => window.noctraCloud?.movies?.length > 0 && document.getElementById('auth-loading')?.hidden,
      null,
      {
        timeout: 20000
      }
    );
    await cpage.waitForTimeout(1500);
    const state = await cpage.evaluate(() => ({
      empty: !document.getElementById('empty')?.hidden,
      cards: document.querySelectorAll('#real-grid .movie-card').length,
      msg: document.querySelector('#empty h2')?.textContent,
      path: location.pathname,
      cat: window.noctraMediaCategory
    }));
    assert.equal(
      state.empty,
      false,
      'cookie recarga ' + (i + 1) + ': «' + state.msg + '» ' + JSON.stringify(state)
    );
    assert.ok(state.cards > 0);
  }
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
