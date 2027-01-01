// Prueba end-to-end de la sesión y el catálogo, con el Worker real sobre SQLite.
//   npm run e2e        (requiere Playwright y Chromium instalados; las opciones están en e2e-kit.mjs)
import assert from 'node:assert/strict';
import worker from '../backend/src/index.js';
import { API, CHANNEL, chromium, seedCatalog, startE2E } from './e2e-kit.mjs';

const { PORT, SITE, DB, env, addUser, page, problems, shot, step, axeStep, ctx, finish } = await startE2E();
await addUser('admin', '1234', 'admin');
seedCatalog(DB);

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
const cookieBrowser = await chromium.launch({
  channel: CHANNEL,
  args: [`--host-resolver-rules=MAP app.test 127.0.0.1`]
});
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
await cctx.route(/^https:\/\/(cdn\.jsdelivr\.net|image\.tmdb\.org)\//, r => r.abort());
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

await finish();
