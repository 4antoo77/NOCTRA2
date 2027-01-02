// Prueba end-to-end del panel de administración, con Google Drive y TMDB de mentira y el Worker real sobre SQLite.
//   npm run e2e        (las opciones están en e2e-kit.mjs)
import assert from 'node:assert/strict';
import { API, startE2E } from './e2e-kit.mjs';
import { metadataSweep, syncEpisodeMetadata } from '../backend/src/lib/metadata.js';
import { syncLibrary, updateLibrary } from '../backend/src/lib/library.js';
import { ensureSuggestionTable } from '../backend/src/lib/suggestions.js';
import { ensureWatchTables } from '../backend/src/lib/watch.js';
import { createR2 } from '../tests/helpers/d1.mjs';
import { createDrive, DRIVE_ENV } from '../tests/helpers/drive.mjs';
import { createTmdb } from '../tests/helpers/tmdb.mjs';

// --- Una videoteca inventada ---
const drive = createDrive();
const root = drive.folder('ANTOO', null),
  movies = drive.folder('peliculas', root),
  series = drive.folder('series', root);
const film = (name, gb) => drive.video(name, movies, { size: String(gb * 1e9) });
const show = (name, seasons) => {
  const folder = drive.folder(name, series);
  return seasons.map((count, s) => {
    const season = drive.folder('temporada ' + (s + 1), folder);
    for (let e = 1; e <= count; e++)
      drive.video(`${name} S0${s + 1}E${String(e).padStart(2, '0')}.mkv`, season, { size: '900000000' });
    return season;
  });
};
film('Faro del norte (2019) 1080p.mkv', 4.1);
film('La última estación (2021).mkv', 7.8);
film('Café de medianoche 2017.mp4', 2.3);
film('Los cartógrafos (2022) BluRay.mkv', 11.2);
film('Marea baja.mkv', 3.4);
const gone = film('Jardín de invierno (2018).mkv', 5.2);
const [, harbour] = show('Puerto Gris', [6, 4]);
show('Los relojeros', [8]);

const tmdb = createTmdb([
  {
    id: 11,
    type: 'movie',
    title: 'Faro del norte',
    year: '2019',
    genre: 'Suspense',
    rating: 7.4,
    runtime: 112
  },
  {
    id: 12,
    type: 'movie',
    title: 'La última estación',
    year: '2021',
    genre: 'Drama',
    rating: 8.1,
    runtime: 128
  },
  {
    id: 13,
    type: 'movie',
    title: 'Café de medianoche',
    year: '2017',
    genre: 'Comedia',
    rating: 6.6,
    runtime: 94
  },
  {
    id: 14,
    type: 'movie',
    title: 'Los cartógrafos',
    year: '2022',
    genre: 'Aventura',
    rating: 7.9,
    runtime: 141
  },
  { id: 15, type: 'movie', title: 'Marea baja', year: '2016', genre: 'Drama', rating: 6.9, runtime: 99 },
  {
    id: 16,
    type: 'movie',
    title: 'Jardín de invierno',
    year: '2018',
    genre: 'Drama',
    rating: 7.0,
    runtime: 101
  },
  {
    id: 17,
    type: 'movie',
    title: 'Planeta de cristal',
    year: '2024',
    genre: 'Ciencia ficción',
    rating: 7.7,
    runtime: 133
  },
  {
    id: 18,
    type: 'movie',
    title: 'El guardián del faro',
    year: '1998',
    genre: 'Drama',
    rating: 7.1,
    runtime: 107
  },
  {
    id: 19,
    type: 'movie',
    title: 'Guardianes del mar',
    year: '2009',
    genre: 'Aventura',
    rating: 5.8,
    runtime: 96
  },
  {
    id: 20,
    type: 'movie',
    title: 'El último guardián',
    year: '2015',
    genre: 'Acción',
    rating: 6.2,
    runtime: 103
  },
  {
    id: 31,
    type: 'tv',
    title: 'Puerto Gris',
    year: '2020',
    genre: 'Crimen',
    rating: 8.3,
    runtime: 47,
    seasons: {
      1: ['La llegada', 'Niebla', 'El muelle 4', 'Testigos', 'Marea alta', 'Sin regreso'],
      2: ['Invierno', 'La carta', 'Dos llaves', 'El faro', 'La deuda', 'Amanece']
    }
  },
  {
    id: 32,
    type: 'tv',
    title: 'Los relojeros',
    year: '2023',
    genre: 'Drama',
    rating: 7.5,
    runtime: 52,
    seasons: {
      1: ['Engranajes', 'El taller', 'Medianoche', 'Cuerda', 'La torre', 'Péndulo', 'Óxido', 'La hora']
    }
  }
]);
// Todo lo que el Worker pide fuera lo contestan estos dos.
globalThis.fetch = async (input, init) => {
  const url = String(input?.url || input);
  // Al guardar una foto, el servidor comprueba que el enlace sea de una imagen.
  if (url.startsWith('https://image.tmdb.org/'))
    return new Response('', { headers: { 'content-type': 'image/jpeg' } });
  const answer = (await drive.fetch(input, init)) || (await tmdb.fetch(input, init));
  if (!answer) throw new Error('Petición inesperada: ' + url);
  return answer;
};
// Portadas distintas entre sí, para ver bien las listas en las capturas.
function art(url) {
  const n = [...url].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7),
    hue = n % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750" viewBox="0 0 500 750" preserveAspectRatio="xMidYMid slice"><rect width="500" height="750" fill="hsl(${hue} 32% 24%)"/><path d="M0 ${430 + (n % 120)} 500 ${360 + (n % 190)}V750H0z" fill="hsl(${(hue + 20) % 360} 30% 15%)"/><circle cx="${120 + (n % 260)}" cy="${170 + (n % 130)}" r="${60 + (n % 60)}" fill="hsl(${(hue + 40) % 360} 55% 66%)"/></svg>`;
}

const { SITE, DB, env, addUser, ctx, page, problems, settled, shot, step, axeStep, finish } = await startE2E({
  slot: 1,
  env: { ...DRIVE_ENV, TMDB_READ_ACCESS_TOKEN: 'acceso-de-prueba', BACKUPS: createR2() },
  context: { permissions: ['clipboard-read', 'clipboard-write'] },
  image: art
});
await addUser('admin', 'clave-de-admin-1', 'admin');
await addUser('marta', 'clave-de-marta-1', 'viewer');
await addUser('tomas', 'clave-de-tomas-1', 'viewer');
const link = folder => 'https://drive.google.com/drive/folders/' + folder.id;
const rows = sql => DB.sqlite.prepare(sql).all();
// Así estaba la página la última vez que se actualizó…
await updateLibrary(
  DB,
  env,
  new Request(API, {
    method: 'PATCH',
    body: JSON.stringify({ folder: link(root) })
  })
);
await syncLibrary(DB, env, { confirm: 99 });
for (let i = 0; i < 4; i++) await metadataSweep(DB, env, 6);
for (let i = 0; i < 3; i++) await syncEpisodeMetadata(DB, env, 3);
// …y esto es lo que cambió después en la carpeta.
const glass = film('Planeta de cristal (2024) 2160p.mkv', 18.6);
const unknown = film('guardian.viejo.v2.mkv', 2.9);
film('grabacion_0412.mkv', 1.1);
for (const e of ['05', '06']) drive.video(`Puerto Gris S02E${e}.mkv`, harbour, { size: '900000000' });
drive.trash(gone);
await ensureWatchTables(DB);
await ensureSuggestionTable(DB);
// Lo que se vio estos días, un par de fallos y lo que pide la gente.
const ago = hours => Math.floor(Date.now() / 1000) - hours * 3600;
const idOf = name => rows(`SELECT id FROM catalog WHERE title LIKE '${name}%' ORDER BY title LIMIT 1`)[0].id;
const event = DB.sqlite.prepare(
  'INSERT INTO watch_events(user_id,media_id,event_type,error_code,created_at) SELECT id,?,?,?,? FROM users WHERE username=?'
);
const watched = (who, name, hours, type = 'play', error = '') =>
  event.run(idOf(name), type, error, ago(hours), who);
for (let i = 1; i <= 9; i++) watched(i % 3 ? 'marta' : 'tomas', 'Puerto Gris S01E0' + ((i % 6) + 1), i * 20);
for (let i = 1; i <= 4; i++) watched('marta', 'Los relojeros S01E0' + i, i * 30);
for (const [who, name, hours] of [
  ['tomas', 'La última estación', 5],
  ['marta', 'La última estación', 50],
  ['tomas', 'Faro del norte', 90],
  ['tomas', 'Café de medianoche', 700]
]) {
  watched(who, name, hours);
  watched(who, name, hours - 2, 'complete');
}
for (const hours of [6, 7, 8]) watched('tomas', 'Los cartógrafos', hours, 'error', 'MEDIA_FORMAT');
watched('marta', 'Puerto Gris S02E01', 30, 'error', 'NETWORK');
const ask = DB.sqlite.prepare(
  'INSERT INTO title_suggestions(user_id,title,media_type,year,note,status,created_at,updated_at) SELECT id,?,?,?,?,?,?,1 FROM users WHERE username=?'
);
ask.run('Faro del norte', 'movie', '2019', '', 'pending', ago(4), 'tomas');
ask.run(
  'Cielo de cobre',
  'movie',
  '2023',
  'En español latino si se puede, y si no con subtítulos',
  'pending',
  ago(28),
  'marta'
);
ask.run('La isla de sal', 'tv', '', '', 'pending', ago(200), 'marta');
ask.run('Los relojeros', 'tv', '2023', '', 'added', ago(900), 'tomas');

const catalogSize = () => rows('SELECT COUNT(*) AS n FROM catalog')[0].n;
const section = name => page.click(`.admin-nav button:has-text("${name}")`);
const said = text =>
  page.waitForFunction(t => document.getElementById('toast').textContent.includes(t), text);
const tray = text => page.waitForSelector(`.admin-tray-state h4:text-is("${text}")`, { timeout: 15000 });
const card = name => page.locator(`.admin-title:has(strong:text("${name}"))`);
const sheet = page.locator('.admin-sheet[open]');
const sheetClosed = () => page.waitForSelector('.admin-sheet', { state: 'detached' });
const focused = () =>
  page.evaluate(() => document.activeElement?.dataset?.focus || document.activeElement?.tagName);
const login = async (name, password) => {
  await page.goto(SITE + '/antoopelis/', { waitUntil: 'domcontentloaded' });
  await page.fill('#login-username', name);
  await page.fill('#login-password', password);
  await page.click('#login-submit');
  await page.click(`#noctra-profiles .hp-tile:has-text("${name}")`);
  await page.waitForSelector('.hbo-tile', { timeout: 20000 });
};
const openPanel = async () => {
  await page.click('.noctra-userbar button:has-text("Administrar")');
  await page.waitForSelector('#noctra-admin-dialog[open]');
};

console.log('E2E administración');
await step('entra quien administra y abre el panel', async () => {
  await login('admin', 'clave-de-admin-1');
  await openPanel();
});
await step('al abrir enseña qué cambiaría en la carpeta, sin cambiar nada', async () => {
  const before = catalogSize();
  await tray('Hay cambios en tu carpeta');
  await shot('admin-01-cambios');
  const text = await page.locator('.admin-diff').innerText();
  for (const name of ['Planeta de cristal', 'Puerto Gris', 'Jardín de invierno'])
    assert.match(text, new RegExp(name));
  assert.equal(catalogSize(), before);
  assert.equal(
    await page.isChecked('.admin-switch input'),
    false,
    'la actualización automática empieza apagada'
  );
});
await axeStep('catálogo con cambios');
await step('«Actualizar ahora» añade lo nuevo, quita lo borrado y busca sus fichas', async () => {
  const before = catalogSize();
  await page.click('.admin-tray button:has-text("Actualizar ahora")');
  await tray('Catálogo actualizado');
  assert.equal(catalogSize(), before + 5 - 1);
  assert.match(
    await page.locator('.admin-tray-state').innerText(),
    /Entraron 3 películas y 2 episodios · Salió 1 película/
  );
  await shot('admin-02-actualizado');
  await page.waitForSelector('.admin-review', { timeout: 15000 });
  await page.waitForSelector('.admin-tray-cards', { state: 'hidden', timeout: 30000 });
  assert.match(await card('Planeta de cristal').innerText(), /2024/);
  assert.equal(await page.locator('.admin-review').count(), 2);
  await shot('admin-03-por-revisar');
});
await axeStep('títulos por revisar');
await step('por revisar: se elige una sugerencia o se busca con otro nombre', async () => {
  const first = page.locator('.admin-review', { hasText: 'guardian.viejo.v2.mkv' });
  await first.scrollIntoViewIfNeeded();
  await first.locator('.admin-match:has-text("El guardián del faro")').click();
  await said('Ficha guardada: El guardián del faro');
  const second = page.locator('.admin-review', { hasText: 'grabacion_0412.mkv' });
  // Un título de una letra se busca como cualquier otro.
  await second.locator('input').fill('L J');
  await second.locator('button:has-text("Buscar")').click();
  await second.locator(':text("Sin resultados")').waitFor();
  await second.locator('input').fill('marea');
  await second.locator('button:has-text("Buscar")').click();
  await second.locator('.admin-match:has-text("Marea baja")').waitFor();
  await shot('admin-04-busqueda');
  await second.locator('button:has-text("Dejar sin ficha")').click();
  await said('Se queda con el nombre del archivo');
  await page.waitForSelector('.admin-review', { state: 'detached' });
  assert.equal(
    rows("SELECT title FROM catalog WHERE file_id='" + unknown.id + "'")[0].title,
    'El guardián del faro'
  );
});
await step('los títulos se buscan también por el nombre del archivo y se filtran', async () => {
  const names = () =>
    page.locator('.admin-title strong').evaluateAll(list => list.map(x => x.firstChild.textContent));
  await page.fill('.admin-tools input', 'viejo');
  assert.deepEqual(await names(), ['El guardián del faro']);
  await page.fill('.admin-tools input', '');
  await page.click('.admin-chips .chip:has-text("Series")');
  await page.selectOption('.admin-tools select', 'az');
  assert.deepEqual(await names(), ['Los relojeros', 'Puerto Gris']);
  await page.click('.admin-chips .chip:has-text("Todos")');
});
await step('un título se corrige a mano y el foco vuelve a su sitio', async () => {
  await card('Marea baja').locator('.admin-title-main').click();
  await sheet.waitFor();
  await shot('admin-05-titulo');
  await sheet.locator('input[name=title]').fill('Marea baja (edición larga)');
  await sheet.locator('select[name=genre]').selectOption('Suspenso');
  await sheet.locator('input[name=year]').fill('20');
  await sheet.locator('button[type=submit]').click();
  assert.equal(await sheet.count(), 1, 'un año incompleto no se guarda');
  await sheet.locator('input[name=year]').fill('2014');
  await sheet.locator('button[type=submit]').click();
  await said('Cambios guardados');
  await sheetClosed();
  const [row] = rows("SELECT title,genre,year FROM catalog WHERE title LIKE 'Marea%'");
  assert.deepEqual({ ...row }, { title: 'Marea baja (edición larga)', genre: 'Suspenso', year: '2014' });
  assert.match(await focused(), /^movie:/);
});
await axeStep('ventana de un título', async () => {
  await card('Puerto Gris').locator('.admin-title-main').click();
  await sheet.waitFor();
  await sheet.locator('.chip:has-text("Archivos")').click();
  await shot('admin-06-archivos');
});
await step('las pestañas de un título conservan lo escrito', async () => {
  await sheet.locator('.chip:has-text("Datos")').click();
  await sheet.locator('textarea').fill('A medio escribir');
  await sheet.locator('.chip:has-text("Buscar ficha")').click();
  await shot('admin-07-ficha');
  await sheet.locator('.chip:has-text("Datos")').click();
  assert.equal(await sheet.locator('textarea').inputValue(), 'A medio escribir');
  await page.keyboard.press('Escape');
  await sheetClosed();
});
await step('ocultar un título lo quita de la página sin borrarlo', async () => {
  const before = catalogSize();
  await card('Faro del norte').locator('.admin-icon').click();
  await said('ya no se ve en la página');
  await page.waitForFunction(() => !window.noctraCloud.movies.some(m => m.title === 'Faro del norte'));
  assert.equal(catalogSize(), before);
  await page.click('.admin-chips .chip:has-text("Ocultos")');
  assert.equal(await page.locator('.admin-title').count(), 1);
  await card('Faro del norte').locator('.admin-icon').click();
  await said('vuelve a verse en la página');
  await page.waitForFunction(() => window.noctraCloud.movies.some(m => m.title === 'Faro del norte'));
});
await step('la actualización automática se enciende y se apaga', async () => {
  const saved = () => JSON.parse(rows("SELECT value FROM app_state WHERE key='library'")[0].value).auto;
  await page.click('.admin-switch');
  await said('Actualización automática encendida');
  assert.equal(saved(), true);
  await page.click('.admin-switch');
  await said('Actualización automática apagada');
  assert.equal(saved(), false);
});
await step('si van a salir muchos títulos, pregunta antes', async () => {
  const before = catalogSize();
  drive.trash(series);
  await page.click('.admin-tray button:has-text("Volver a mirar")');
  await tray('Hay cambios en tu carpeta');
  await page.click('.admin-tray button:has-text("Actualizar ahora")');
  await sheet.waitFor();
  assert.match(await sheet.innerText(), /¿Quitar 20 episodios\?/);
  await shot('admin-08-confirmar');
  await sheet.locator('button:has-text("Cancelar")').click();
  await sheetClosed();
  assert.equal(catalogSize(), before);
  // Entre lo que se ve y el sí desaparece otra película: no se quita nada y vuelve a preguntar.
  const late = [...drive.files.values()].find(f => f.name === 'Marea baja.mkv');
  drive.trash(late);
  await page.click('.admin-tray button:has-text("Actualizar ahora")');
  await sheet.locator('button:has-text("Quitarlos")').click();
  await page.waitForFunction(() =>
    /Siguen en la página 1 película y 20 episodios/.test(document.querySelector('.admin-tray').innerText)
  );
  assert.equal(catalogSize(), before);
  await shot('admin-08b-vuelve-a-preguntar');
  await page.click('.admin-tray button:has-text("Quitar 1 película y 20 episodios")');
  await tray('Catálogo actualizado');
  await page.waitForFunction(() => /Salieron/.test(document.querySelector('.admin-tray').innerText));
  assert.equal(catalogSize(), before - 21);
});
await step('si vuelven a la carpeta, recuperan su ficha', async () => {
  for (const file of drive.files.values()) if (file !== gone) drive.restore(file);
  await page.click('.admin-tray button:has-text("Volver a mirar")');
  await tray('Hay cambios en tu carpeta');
  await page.click('.admin-tray button:has-text("Actualizar ahora")');
  await tray('Catálogo actualizado');
  assert.match(await card('Puerto Gris').innerText(), /2020/);
  assert.equal(await page.locator('.admin-review').count(), 0);
});
await step('cambiar de carpeta solo cambia con qué se compara', async () => {
  const before = catalogSize();
  const use = async folder => {
    await page.click('.admin-tray button:has-text("Cambiar carpeta")');
    await sheet.locator('input[name=folder]').fill(link(folder) + '?usp=sharing');
    await sheet.locator('button[type=submit]').click();
    await sheetClosed();
  };
  await use(movies);
  await tray('Hay cambios en tu carpeta');
  assert.match(await page.locator('.admin-folder-name').innerText(), /peliculas/);
  await use(root);
  await tray('El catálogo está al día');
  assert.equal(catalogSize(), before);
});
await step('si Google Drive falla, lo explica y deja el catálogo como estaba', async () => {
  const before = catalogSize();
  drive.failures.push(...Array(4).fill({ status: 500, reason: 'backendError' }));
  await page.click('.admin-tray button:has-text("Volver a mirar")');
  await tray('No pude mirar la carpeta');
  await shot('admin-09-fallo');
  drive.failures.length = 0;
  await page.click('.admin-tray button:has-text("Volver a intentar")');
  await tray('El catálogo está al día');
  assert.equal(catalogSize(), before);
  await shot('admin-10-al-dia');
});

await step('personas: crear una cuenta y copiar sus datos', async () => {
  await section('Personas');
  await page.waitForSelector('.admin-person');
  await shot('admin-11-personas');
  await page.click('button:has-text("Añadir persona")');
  await sheet.locator('input[name=username]').fill('ma ria');
  await sheet.locator('button[type=submit]').click();
  assert.equal(await sheet.locator('input[name=username]').count(), 1, 'un nombre con espacios no vale');
  await sheet.locator('input[name=username]').fill('lucia');
  const password = await sheet.locator('input[name=password]').inputValue();
  assert.match(password, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  await shot('admin-12-nueva-persona');
  await sheet.locator('button[type=submit]').click();
  await sheet.locator('.admin-access').waitFor();
  await shot('admin-13-datos-de-acceso');
  await sheet.locator('button:has-text("Copiar los datos")').click();
  await said('Copiado');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(copied.includes('Usuario: lucia') && copied.includes('Contraseña: ' + password), copied);
  await sheet.locator('button:has-text("Listo")').click();
  await page.waitForSelector('.admin-person:has-text("lucia")');
});
await axeStep('ventana de una persona', async () => {
  await page.click('.admin-person:has-text("marta")');
  await sheet.waitFor();
  await shot('admin-14-persona');
});
await step('personas: otra contraseña, desactivar y eliminar', async () => {
  const user = name => rows(`SELECT * FROM users WHERE username='${name}'`)[0];
  const old = user('marta').password_hash;
  await sheet.locator('button:has-text("Poner otra contraseña")').click();
  await sheet.locator('button[type=submit]').click();
  await sheet.locator('.admin-access').waitFor();
  assert.notEqual(user('marta').password_hash, old);
  await sheet.locator('button:has-text("Listo")').click();
  await sheetClosed();

  await page.click('.admin-person:has-text("tomas")');
  await sheet.locator('button:has-text("Desactivar la cuenta")').click();
  await said('tomas ya no puede entrar');
  assert.equal(user('tomas').disabled, 1);
  await sheet.locator('button:has-text("Volver a activar la cuenta")').click();
  await said('tomas puede entrar otra vez');
  assert.equal(user('tomas').disabled, 0);
  await sheet.locator('.close').click();
  await sheetClosed();

  await page.click('.admin-person:has-text("lucia")');
  await sheet.locator('button:has-text("Eliminar la cuenta")').click();
  await sheet.locator('input[name=confirm]').fill('otra');
  await sheet.locator('button[type=submit]').click();
  await page.waitForFunction(() =>
    /no coincide/.test(document.querySelector('.admin-sheet .error').textContent)
  );
  await shot('admin-15-eliminar');
  assert.ok(user('lucia'));
  await sheet.locator('input[name=confirm]').fill('lucia');
  await sheet.locator('button[type=submit]').click();
  await said('Cuenta de lucia eliminada');
  await sheetClosed();
  assert.equal(user('lucia'), undefined);
});

await step('personas: la propia cuenta cambia su foto y su contraseña', async () => {
  const me = () => rows("SELECT * FROM users WHERE username='admin'")[0];
  await page.click('.admin-person:has-text("admin")');
  await sheet.waitFor();
  const risky = sheet.locator(
    'button:has-text("Desactivar la cuenta"), button:has-text("Eliminar la cuenta")'
  );
  assert.equal(await risky.count(), 0, 'quien administra no puede quedarse fuera por error');
  await sheet.locator('button:has-text("Cambiar la foto")').click();
  await sheet.locator('input[name=photo]').fill('https://www.instagram.com/alguien');
  await sheet.locator('button[type=submit]').click();
  await page.waitForFunction(() =>
    /no es una imagen/.test(document.querySelector('.admin-sheet .error').textContent)
  );
  await sheet.locator('input[name=photo]').fill('https://image.tmdb.org/t/p/w500/foto.jpg');
  await sheet.locator('button[type=submit]').click();
  await said('Foto guardada');
  assert.equal(me().avatar_url, 'https://image.tmdb.org/t/p/w500/foto.jpg');
  await page.waitForFunction(
    () => document.querySelector('.admin-sheet .admin-person-head img')?.naturalWidth > 0
  );
  await shot('admin-15b-mi-cuenta');

  const old = me().password_hash;
  await sheet.locator('button:has-text("Cambiar mi contraseña")').click();
  await page.fill('#pw-current', 'clave-de-admin-1');
  await page.fill('#pw-next', 'clave-de-admin-2');
  await page.fill('#pw-repeat', 'clave-de-admin-2');
  await page.click('#noctra-password-dialog button[type=submit]');
  await said('Contraseña actualizada');
  await page.waitForSelector('#noctra-password-dialog', { state: 'detached' });
  assert.notEqual(me().password_hash, old);
  assert.equal(await page.locator('#noctra-admin-dialog[open]').count(), 1, 'sigue en el panel');
});

await step('sugerencias: avisa de lo que ya está y se atienden', async () => {
  await section('Sugerencias');
  await page.waitForSelector('.admin-suggestion');
  await shot('admin-16-sugerencias');
  const done = page.locator('.admin-suggestion:has-text("Faro del norte")');
  assert.match(await done.innerText(), /Ya está en el catálogo/);
  await done.locator('button:has-text("Marcar como añadida")').click();
  await page.waitForFunction(() => document.querySelectorAll('.admin-suggestion').length === 2);
  await page.locator('.admin-suggestion:has-text("La isla de sal") button:has-text("Descartar")').click();
  await page.waitForFunction(() => document.querySelectorAll('.admin-suggestion').length === 1);
  assert.match(await page.locator('.admin-nav button:has-text("Sugerencias")').innerText(), /1/);
  await page.click('.admin-chips .chip:has-text("Descartadas")');
  await page.click('.admin-suggestion button:has-text("Volver a pendientes")');
  await page.waitForSelector('.admin-empty');
  assert.equal(rows("SELECT COUNT(*) AS n FROM title_suggestions WHERE status='pending'")[0].n, 2);
});
await axeStep('sugerencias', () => page.click('.admin-chips .chip:has-text("Pendientes")'));

await step('actividad: lo más visto y los fallos, por periodo', async () => {
  await section('Actividad');
  await page.waitForSelector('.admin-rank li');
  await shot('admin-17-actividad');
  const text = await page.locator('.admin-activity').innerText();
  assert.match(text, /Puerto Gris[\s\S]*9 veces · 2 personas/);
  assert.match(text, /El dispositivo no admite ese formato · tomas · 3 veces/);
  const month = Number(await page.locator('.admin-figure dd').first().innerText());
  await page.click('.chip:has-text("7 días")');
  await page.waitForFunction(n => Number(document.querySelector('.admin-figure dd').textContent) < n, month);
});
await axeStep('actividad');
await step('sistema: Google Drive, copias de seguridad y avisos', async () => {
  await section('Sistema');
  await page.waitForSelector('.admin-check');
  await page.click('.admin-check button:has-text("Comprobar ahora")');
  await page.waitForSelector('.admin-check.is-good:has-text("Google Drive")');
  await page.click('.admin-check button:has-text("Hacer una copia ahora")');
  await said('Copia guardada');
  await page.waitForSelector('.admin-check.is-good:has-text("Copias de seguridad")');
  await shot('admin-18-sistema');
  assert.equal(env.BACKUPS.objects.size, 1);
  await page.waitForSelector('.admin-nav button:has-text("Sistema") .admin-badge', { state: 'hidden' });
});
await axeStep('sistema');

await step('«Atrás» cierra primero la ventana y luego el panel', async () => {
  await section('Catálogo');
  const url = page.url();
  await card('Los relojeros').locator('.admin-title-main').click();
  await sheet.waitFor();
  await page.goBack();
  await sheetClosed();
  assert.equal(await page.locator('#noctra-admin-dialog[open]').count(), 1);
  await page.waitForFunction(() => history.state?.admin === true);
  await page.goBack();
  await page.waitForFunction(() => !document.querySelector('#noctra-admin-dialog').open);
  assert.equal(page.url(), url);
  assert.equal(await page.locator('.hbo-tile').first().isVisible(), true);
});
await step('«Ver en la página» abre la ficha y «Atrás» vuelve al inicio', async () => {
  await openPanel();
  await card('La última estación').locator('.admin-title-main').click();
  await sheet.locator('button:has-text("Ver en la página")').click();
  await page.waitForSelector('#details[open]');
  assert.match(page.url(), /peliculas\/la-ultima-estacion/);
  assert.equal(await page.locator('#noctra-admin-dialog[open], .admin-sheet[open]').count(), 0);
  await page.goBack();
  await page.waitForSelector('#details:not([open])', { state: 'attached' });
});
await step('recargar con el panel abierto deja la página normal', async () => {
  await openPanel();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.hbo-tile', { timeout: 20000 });
  await page.waitForFunction(() => !history.state?.admin);
  assert.equal(await page.locator('#noctra-admin-dialog[open]').count(), 0);
});

film('guardian.mar.v1.mkv', 3.3);
film('Cielo de cobre (2023).mkv', 6.1);
await page.setViewportSize({ width: 390, height: 844 });
await step('en el móvil se actualiza igual', async () => {
  await page.click('.antoo-profile-trigger');
  assert.match(await page.locator('#antoo-profile-dialog .tmdb-credit').innerText(), /TMDB API/);
  await page.click('#antoo-profile-dialog button:has-text("Administrar")');
  await tray('Hay cambios en tu carpeta');
  await shot('movil-cambios');
  await page.click('.admin-tray button:has-text("Actualizar ahora")');
  await tray('Catálogo actualizado');
  await page.waitForSelector('.admin-review');
  await page.waitForSelector('.admin-tray-cards', { state: 'hidden', timeout: 30000 });
  await page.locator('.admin-review').first().scrollIntoViewIfNeeded();
  await shot('movil-revisar');
});
await step('en el móvil todo cabe a lo ancho', async () => {
  for (const [name, ready] of [
    ['Catálogo', '.admin-title'],
    ['Personas', '.admin-person'],
    ['Sugerencias', '.admin-suggestion'],
    ['Actividad', '.admin-rank li'],
    ['Sistema', '.admin-check']
  ]) {
    await section(name);
    await page.waitForSelector(ready + ':visible');
    await shot(
      'movil-' +
        name
          .toLowerCase()
          .normalize('NFD')
          .replace(/[^a-z]/g, '')
    );
    const wide = await page.evaluate(() => {
      const panel = document.getElementById('noctra-admin-dialog');
      return panel.scrollWidth - panel.clientWidth;
    });
    assert.ok(wide <= 0, name + ' desborda ' + wide + 'px');
  }
});
await axeStep('panel en el móvil');
await step('en el móvil las ventanas suben desde abajo', async () => {
  await section('Catálogo');
  await card('Puerto Gris').locator('.admin-title-main').click();
  await sheet.waitFor();
  await settled();
  await shot('movil-titulo');
  const box = await sheet.boundingBox();
  assert.ok(
    Math.round(box.x) === 0 && Math.round(box.width) === 390 && Math.abs(box.y + box.height - 844) < 2
  );
  await page.keyboard.press('Escape');
  await sheetClosed();
  await page.keyboard.press('Escape');
});
await page.setViewportSize({ width: 1280, height: 800 });
await step('la primera vez se elige la carpeta pegando su enlace', async () => {
  const before = catalogSize();
  DB.sqlite.exec("DELETE FROM catalog; DELETE FROM app_state WHERE key LIKE 'library%'");
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openPanel();
  await tray('Elige tu carpeta');
  await shot('admin-19-primera-vez');
  await page.fill('.admin-tray input[name=folder]', link(root));
  await page.click('.admin-tray button:has-text("Usar esta carpeta")');
  await tray('Hay cambios en tu carpeta');
  await page.click('.admin-tray button:has-text("Actualizar ahora")');
  await tray('Catálogo actualizado');
  assert.equal(catalogSize(), before);
  await page.keyboard.press('Escape');
});
await step('quien no administra ni ve el panel ni lo descarga', async () => {
  await page.evaluate(() => window.noctraCloud.logout());
  await page.waitForSelector('#login-username', { state: 'visible', timeout: 15000 });
  const asked = [];
  page.on('request', r => asked.push(r.url()));
  await login('tomas', 'clave-de-tomas-1');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('button:has-text("Administrar")').count(), 0);
  assert.equal(
    asked.some(url => /antoo-admin\.js|\/api\/admin\//.test(url)),
    false
  );
});
await step('sin errores de JavaScript ni de CSP', async () => {
  assert.deepEqual(
    problems.filter(p => !p.startsWith('step:')),
    []
  );
});
await finish();
