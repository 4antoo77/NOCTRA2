// Prueba end-to-end de los perfiles y del uso diario de la página, con el Worker real sobre SQLite.
//   npm run e2e        (requiere Playwright y Chromium instalados; las opciones están en e2e-kit.mjs)
import assert from 'node:assert/strict';
import { seedCatalog, startE2E } from './e2e-kit.mjs';

const { SITE, DB, env, addUser, ctx, page, problems, shot, step, axeStep, finish } = await startE2E({
  slot: 2
});
seedCatalog(DB);
console.log('E2E perfiles y mejoras de interfaz');
await addUser('admin', 'nueva-clave-9', 'admin'); // sin administrador, la página pediría crear el primero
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

await step('sin errores de JavaScript ni de CSP', async () => {
  assert.deepEqual(
    problems.filter(p => !p.startsWith('step:')),
    []
  );
});
await finish();
