import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../backend/src/index.js';
import { createPassword } from '../backend/src/lib/util.js';
import { backupDue, getState } from '../backend/src/lib/ops.js';
import { getCatalog } from '../backend/src/lib/catalog.js';
import { cleanTitle, driveRetry, folderIdFrom } from '../backend/src/lib/drive.js';
import { libraryReport, librarySettings, previewLibrary, syncLibrary } from '../backend/src/lib/library.js';
import { createD1, createR2 } from './helpers/d1.mjs';
import { createDrive, withDrive, DRIVE_ENV } from './helpers/drive.mjs';

driveRetry.delays = [1, 1];
const ORIGIN = 'https://antooserver.win';

// Carpeta de ejemplo: dos películas y una serie con dos temporadas.
function sample() {
  const drive = createDrive();
  const root = drive.folder('ANTOO', null),
    movies = drive.folder('peliculas', root),
    series = drive.folder('series', root),
    show = drive.folder('Serie Uno', series),
    one = drive.folder('temporada 1', show),
    two = drive.folder('temporada 2', show);
  const files = {
    alfa: drive.video('Alfa (2020) 1080p.mkv', movies),
    beta: drive.video('Beta.mkv', movies),
    e1: drive.video('Serie Uno S01E01.mkv', one),
    e2: drive.video('Serie Uno S01E02.mkv', one),
    e3: drive.video('Serie Uno S02E01.mkv', two)
  };
  return { drive, root, movies, series, show, one, two, files };
}
function setup(extra = {}) {
  const DB = createD1();
  return { DB, env: { DB, PAGES_ORIGIN: ORIGIN, ...DRIVE_ENV, ...extra } };
}
const insert = (DB, file, fields = {}) =>
  DB.sqlite
    .prepare(
      'INSERT INTO catalog(id,title,genre,year,description,poster,file_id,series_name,path,height,size,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'
    )
    .run(
      'gdrive-' + file.id,
      fields.title || cleanTitle(file.name),
      fields.genre || 'Otros',
      fields.year || '',
      fields.description || '',
      fields.poster || '',
      file.id,
      fields.seriesName || '',
      fields.path || '',
      fields.height ?? 1080,
      fields.size ?? 4000000000,
      fields.addedAt || 1000
    );
const card = (DB, key, status, payload = {}, tmdbId = null) =>
  DB.sqlite
    .prepare(
      'INSERT OR REPLACE INTO metadata_match(item_key,status,tmdb_id,payload_json,checked_at) VALUES(?,?,?,?,?)'
    )
    .run(key, status, tmdbId, JSON.stringify(payload), 1);
const catalog = DB =>
  Object.fromEntries(
    DB.sqlite
      .prepare('SELECT * FROM catalog')
      .all()
      .map(row => [row.file_id, row])
  );
const titles = groups => groups.map(g => (g.files > 1 ? `${g.title} ×${g.files}` : g.title)).sort();
// Catálogo ya publicado con todo lo que hay en la carpeta de ejemplo.
function publish(DB, { files }) {
  insert(DB, files.alfa, { path: 'peliculas' });
  insert(DB, files.beta, { path: 'peliculas' });
  insert(DB, files.e1, { path: 'series / Serie Uno / temporada 1', seriesName: 'Serie Uno' });
  insert(DB, files.e2, { path: 'series / Serie Uno / temporada 1', seriesName: 'Serie Uno' });
  insert(DB, files.e3, { path: 'series / Serie Uno / temporada 2', seriesName: 'Serie Uno' });
}

test('cleanTitle y folderIdFrom entienden nombres y enlaces reales', () => {
  assert.equal(cleanTitle('Una.Pelicula.2024.1080p.WEB-DL.mkv'), 'Una Pelicula 2024');
  assert.equal(cleanTitle('1080p.mkv'), '1080p');
  assert.equal(cleanTitle('x'.repeat(200) + '.mp4').length, 150);
  assert.equal(
    folderIdFrom('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing'),
    '1AbCdEfGhIjKlMnOp'
  );
  assert.equal(
    folderIdFrom('https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOp'),
    '1AbCdEfGhIjKlMnOp'
  );
  assert.equal(folderIdFrom(' 1AbCdEfGhIjKlMnOp '), '1AbCdEfGhIjKlMnOp');
  assert.equal(folderIdFrom('hola'), '');
});

test('mirar la carpeta enseña los cambios sin tocar el catálogo; actualizar los aplica', async () => {
  const s = sample(),
    { DB, env } = setup();
  publish(DB, s);
  const late = s.drive.video('Delta 720p.mp4', s.root),
    early = s.drive.video('Gamma.mkv', s.movies, { createdTime: '2025-12-31T00:00:00.000Z' });
  s.drive.video('Serie Uno S02E02.mkv', s.two);
  s.drive.trash(s.files.beta);
  await withDrive(s.drive, async () => {
    const before = JSON.stringify(catalog(DB));
    const check = await previewLibrary(DB, env);
    assert.deepEqual(titles(check.added), ['Delta', 'Gamma', 'Serie Uno']);
    assert.deepEqual(titles(check.removed), ['Beta']);
    assert.equal(check.upToDate, false);
    assert.equal(check.needsConfirm, false);
    assert.equal(JSON.stringify(catalog(DB)), before, 'mirar no cambia nada');

    const done = await syncLibrary(DB, env);
    assert.deepEqual(titles(done.added), ['Delta', 'Gamma', 'Serie Uno']);
    const rows = catalog(DB);
    assert.equal(Object.keys(rows).length, 7);
    assert.equal(rows[s.files.beta.id], undefined);
    assert.equal(rows[s.files.alfa.id].updated_at, 1000, 'conserva la fecha en que se añadió');
    assert.ok(rows[early.id].updated_at < rows[late.id].updated_at, 'la última subida queda la primera');
    assert.equal(rows[late.id].path, '', 'un vídeo suelto en la carpeta principal también entra');
    assert.equal((await previewLibrary(DB, env)).upToDate, true);
    const settings = await librarySettings(DB);
    assert.deepEqual(
      settings,
      { root: s.root.id, rootName: 'ANTOO', auto: false },
      'deduce la carpeta ella sola'
    );
    assert.ok(s.drive.calls.length < 45, 'pocas peticiones a Google: ' + s.drive.calls.length);
  });
});

test('las fichas mandan: un título con ficha no cambia y un episodio nuevo hereda la de su serie', async () => {
  const s = sample(),
    { DB, env } = setup();
  await withDrive(s.drive, async () => {
    publish(DB, s);
    await previewLibrary(DB, env);
    card(DB, 'movie:' + s.files.alfa.id, 'manual', { title: 'Alfa: el comienzo', genre: 'Drama' }, 7);
    DB.sqlite.prepare('UPDATE catalog SET title=? WHERE file_id=?').run('Alfa: el comienzo', s.files.alfa.id);
    card(DB, 'movie:' + s.files.beta.id, 'review', { suggestions: [] });
    card(
      DB,
      'tv:serie uno',
      'auto',
      { title: 'Serie 1', genre: 'Comedia', year: '2019', poster: 'https://x/p.jpg' },
      9
    );
    s.files.alfa.name = 'alfa nueva version.mkv';
    s.files.beta.name = 'Beta Buena (2021).mkv';
    const extra = s.drive.video('Serie Uno S02E02.mkv', s.two);
    await syncLibrary(DB, env);
    const rows = catalog(DB);
    assert.equal(rows[s.files.alfa.id].title, 'Alfa: el comienzo');
    assert.equal(rows[s.files.beta.id].title, 'Beta Buena (2021)');
    const pending = DB.sqlite.prepare('SELECT status FROM metadata_match WHERE item_key=?');
    assert.equal(
      pending.get('movie:' + s.files.beta.id),
      undefined,
      'con otro nombre se busca la ficha otra vez'
    );
    assert.equal(pending.get('movie:' + s.files.alfa.id).status, 'manual');
    assert.equal(rows[extra.id].genre, 'Comedia');
    assert.equal(rows[extra.id].poster, 'https://x/p.jpg');
    assert.equal(rows[extra.id].title, 'Serie Uno S02E02');
  });
});

test('recién publicado y sin migrar: el catálogo se ve igual y abrir el panel crea lo que falta', async () => {
  const s = sample(),
    { DB, env } = setup();
  publish(DB, s);
  DB.sqlite.exec('DROP TABLE catalog_hidden;DROP TABLE drive_files;');
  const shown = await (await getCatalog(DB)).json();
  assert.equal(shown.movies.length, 5);
  const report = await (await libraryReport(DB, env)).json();
  assert.equal(report.titles.length, 3);
  const created = DB.sqlite
    .prepare("SELECT name FROM sqlite_master WHERE name IN ('catalog_hidden','drive_files') ORDER BY name")
    .all();
  assert.deepEqual(
    created.map(t => t.name),
    ['catalog_hidden', 'drive_files']
  );
});
test('renombrar la carpeta de una serie conserva su ficha, Mi lista y que esté oculta', async () => {
  const s = sample(),
    { DB, env } = setup();
  await withDrive(s.drive, async () => {
    publish(DB, s);
    await syncLibrary(DB, env);
    card(DB, 'tv:serie uno', 'manual', { title: 'La serie', poster: 'https://x/p.jpg' }, 9);
    DB.sqlite.exec(
      "INSERT INTO users(id,username,password_hash,salt,role,created_at) VALUES(5,'eva','x','x','viewer',1);" +
        "INSERT INTO profiles(id,user_id,name,created_at) VALUES(8,5,'eva',1);" +
        "INSERT INTO profile_favorites(profile_id,item_key,created_at) VALUES(8,'tv:Serie Uno',1);" +
        "INSERT INTO catalog_hidden VALUES('tv:serie uno',1);"
    );
    DB.sqlite.exec("UPDATE catalog SET poster='https://x/p.jpg' WHERE series_name!=''");
    s.show.name = 'Serie Primera';
    const done = await syncLibrary(DB, env);
    assert.deepEqual(titles(done.moved), ['Serie Primera ×3']);
    assert.equal(done.added.length + done.removed.length, 0);
    const rows = catalog(DB);
    assert.equal(rows[s.files.e1.id].series_name, 'Serie Primera');
    assert.equal(rows[s.files.e1.id].poster, 'https://x/p.jpg');
    const keys = DB.sqlite.prepare("SELECT item_key FROM metadata_match WHERE item_key LIKE 'tv:%'").all();
    assert.deepEqual(
      keys.map(k => k.item_key),
      ['tv:serie primera']
    );
    assert.equal(
      DB.sqlite.prepare('SELECT item_key FROM profile_favorites').get().item_key,
      'tv:Serie Primera'
    );
    assert.equal(DB.sqlite.prepare('SELECT item_key FROM catalog_hidden').get().item_key, 'tv:serie primera');
  });
});

test('solo se quita lo que de verdad ya no está en la carpeta', async () => {
  const s = sample(),
    { DB, env } = setup();
  const outside = s.drive.folder('otra carpeta', null),
    linked = s.drive.video('Enlace suelto.mkv', outside);
  await withDrive(s.drive, async () => {
    publish(DB, s);
    insert(DB, linked);
    await syncLibrary(DB, env);
    assert.ok(catalog(DB)[linked.id], 'una película añadida con su enlace no se toca');
    // Google a veces omite un archivo de la lista aunque siga en su sitio.
    s.drive.hidden.add(s.files.alfa.id);
    assert.equal((await syncLibrary(DB, env)).removed.length, 0);
    assert.ok(catalog(DB)[s.files.alfa.id]);
    s.drive.hidden.clear();
    // Mover el archivo fuera de la carpeta lo quita de la página.
    s.files.beta.parents = [outside.id];
    assert.deepEqual(titles((await syncLibrary(DB, env)).removed), ['Beta']);
    // Borrado del todo (ni en la papelera).
    s.drive.files.delete(s.files.alfa.id);
    assert.deepEqual(titles((await syncLibrary(DB, env)).removed), ['Alfa (2020)']);
  });
});

test('si faltan muchos archivos no se quita nada sin confirmarlo, pero lo nuevo entra', async () => {
  const s = sample(),
    { DB, env } = setup();
  for (let i = 1; i <= 30; i++) s.drive.video(`Serie Uno S03E${String(i).padStart(2, '0')}.mkv`, s.two);
  await withDrive(s.drive, async () => {
    publish(DB, s);
    await syncLibrary(DB, env);
    assert.equal(Object.keys(catalog(DB)).length, 35);
    s.drive.trash(s.series);
    s.drive.video('Nueva.mkv', s.movies);
    const check = await previewLibrary(DB, env);
    assert.equal(check.needsConfirm, true);
    const first = await syncLibrary(DB, env);
    assert.equal(first.needsConfirm, true);
    assert.deepEqual(titles(first.waiting), ['Serie Uno ×33']);
    assert.equal(first.removed.length, 0);
    assert.deepEqual(titles(first.added), ['Nueva']);
    assert.equal(Object.keys(catalog(DB)).length, 36);
    // Aceptó quitar 20, pero faltan 33: no se quita ninguno y vuelve a preguntar.
    const fewer = await syncLibrary(DB, env, { confirm: 20 });
    assert.equal(fewer.needsConfirm, true);
    assert.equal(Object.keys(catalog(DB)).length, 36);
    const second = await syncLibrary(DB, env, { confirm: 33 });
    assert.deepEqual(titles(second.removed), ['Serie Uno ×33']);
    assert.equal(Object.keys(catalog(DB)).length, 3);
  });
});

test('una carpeta vacía o inaccesible nunca vacía el catálogo', async () => {
  const s = sample(),
    { DB, env } = setup();
  await withDrive(s.drive, async () => {
    publish(DB, s);
    await syncLibrary(DB, env);
    for (const f of Object.values(s.files)) s.drive.trash(f);
    await assert.rejects(syncLibrary(DB, env, { confirm: 99 }), /No encontré ningún vídeo/);
    s.drive.files.delete(s.root.id);
    await assert.rejects(syncLibrary(DB, env, { confirm: 99 }), /No encuentro tu carpeta/);
    assert.equal(Object.keys(catalog(DB)).length, 5);
    const last = await getState(DB, 'library_last');
    assert.equal(last.ok, false);
    assert.match(last.error, /No encuentro tu carpeta/);
    assert.ok(last.okAt > 0, 'recuerda cuándo fue la última que salió bien');
  });
});

test('los fallos pasajeros de Google se reintentan; los demás se explican y no cambian nada', async () => {
  const s = sample(),
    { DB, env } = setup();
  await withDrive(s.drive, async () => {
    publish(DB, s);
    await previewLibrary(DB, env);
    s.drive.failures = [{ status: 401 }, { status: 403, reason: 'userRateLimitExceeded' }, 'network'];
    assert.equal((await previewLibrary(DB, env)).upToDate, true);
    s.drive.failures = [{ status: 500 }, { status: 500 }, { status: 500 }];
    await assert.rejects(previewLibrary(DB, env), e => e.status === 502 && /saturado/.test(e.message));
    s.drive.failures = ['network', 'network', 'network'];
    await assert.rejects(previewLibrary(DB, env), /No se pudo conectar/);
    s.drive.failures = [{ status: 403, reason: 'insufficientPermissions' }];
    await assert.rejects(previewLibrary(DB, env), /renovar el acceso/);
    assert.equal(Object.keys(catalog(DB)).length, 5);
  });
});

test('lee páginas, accesos directos y carpetas una por una cuando Google responde vacío', async () => {
  const s = sample(),
    { DB, env } = setup();
  const elsewhere = s.drive.folder('disco externo', null),
    far = s.drive.video('Lejana.mkv', elsewhere),
    shelf = s.drive.folder('Serie Dos', elsewhere);
  s.drive.video('1x01.mkv', shelf);
  s.drive.shortcut('Lejana (acceso directo).mkv', s.movies, far);
  s.drive.shortcut('Serie Dos', s.series, shelf);
  s.drive.add({ name: 'pelicula.rar', mimeType: 'application/vnd.rar', size: '5000000000' }, s.movies, 'rar');
  s.drive.add({ name: 'Alfa.srt', mimeType: 'application/x-subrip', size: '90000' }, s.movies, 'srt');
  s.drive.pageSize = 2;
  await withDrive(s.drive, async () => {
    publish(DB, s);
    for (const broken of [false, true]) {
      s.drive.emptyMultiQuery = broken;
      const check = await previewLibrary(DB, env);
      assert.deepEqual(titles(check.added), ['Lejana (acceso directo)', 'Serie Dos']);
      assert.equal(check.removed.length, 0);
      assert.deepEqual(check.skipped, [{ name: 'pelicula.rar', reason: 'No es un vídeo' }]);
    }
  });
});

test('dos actualizaciones a la vez no se pisan', async () => {
  const s = sample(),
    { DB, env } = setup();
  await withDrive(s.drive, async () => {
    publish(DB, s);
    const both = await Promise.allSettled([syncLibrary(DB, env), syncLibrary(DB, env)]);
    assert.deepEqual(both.map(r => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal(both.find(r => r.status === 'rejected').reason.status, 423);
    await syncLibrary(DB, env);
  });
});

test('la actualización automática está apagada hasta que el administrador la enciende', async () => {
  const s = sample(),
    { DB, env } = setup();
  publish(DB, s);
  const tick = async time => {
    const work = [];
    await worker.scheduled({ scheduledTime: Date.parse(time) }, env, { waitUntil: p => work.push(p) });
    await Promise.all(work);
  };
  await withDrive(s.drive, async () => {
    const fresh = s.drive.video('Nueva.mkv', s.movies);
    await tick('2026-01-02T03:10:00Z');
    assert.equal(s.drive.calls.length, 0, 'apagada: ni siquiera pregunta a Google');
    assert.equal(catalog(DB)[fresh.id], undefined);
    await previewLibrary(DB, env);
    const settings = await getState(DB, 'library');
    DB.sqlite
      .prepare("UPDATE app_state SET value=? WHERE key='library'")
      .run(JSON.stringify({ root: settings.root, rootName: settings.rootName, auto: true }));
    await tick('2026-01-02T03:15:00Z');
    assert.equal(catalog(DB)[fresh.id], undefined, 'solo en su turno');
    await tick('2026-01-02T03:25:00Z');
    assert.ok(catalog(DB)[fresh.id]);
    assert.equal((await getState(DB, 'library_history')).entries[0].auto, true);
  });
});

test('copia diaria: desde las 07:00 UTC, una al día y se recupera si se saltó', async () => {
  const { DB, env } = setup({ BACKUPS: createR2() });
  const at = time => backupDue(DB, env, new Date(time));
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(await at('2026-01-02T06:30:00Z'), false);
  assert.equal(await at('2026-01-02T07:30:00Z'), true);
  const work = [];
  await worker.scheduled({ scheduledTime: Date.parse(today + 'T23:31:00Z') }, env, {
    waitUntil: p => work.push(p)
  });
  await Promise.all(work);
  assert.deepEqual([...env.BACKUPS.objects.keys()], [`backups/${today}.json`]);
  assert.equal(await at(today + 'T23:31:00Z'), false);
  assert.equal(
    await backupDue(DB, { DB }, new Date('2026-01-02T07:30:00Z')),
    false,
    'sin bucket no hay copia'
  );
});

// --- A través de la API, con sesiones de verdad ---
async function api() {
  const s = sample(),
    { DB, env } = setup();
  publish(DB, s);
  for (const [name, role] of [
    ['admin', 'admin'],
    ['ana', 'viewer']
  ]) {
    const p = await createPassword('clave-segura-1');
    DB.sqlite
      .prepare('INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,?,1)')
      .run(name, p.hash, p.salt, role);
  }
  const call = async (token, method, path, body) => {
    const res = await worker.fetch(
      new Request('https://api.test' + path, {
        method,
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '1.2.3.4',
          ...(token ? { Authorization: 'Bearer ' + token } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      { waitUntil() {} }
    );
    return { status: res.status, body: await res.json() };
  };
  const login = async username =>
    (await call('', 'POST', '/api/login', { username, password: 'clave-segura-1' })).body.token;
  return { ...s, DB, env, call, admin: await login('admin'), viewer: await login('ana') };
}

test('panel del catálogo: solo administrador, con fichas, archivos y estado', async () => {
  const t = await api();
  await withDrive(t.drive, async () => {
    for (const [method, path] of [
      ['GET', '/api/admin/library'],
      ['PATCH', '/api/admin/library'],
      ['POST', '/api/admin/library/check'],
      ['POST', '/api/admin/library/sync'],
      ['POST', '/api/admin/library/hide']
    ])
      assert.equal(
        (await t.call(t.viewer, method, path, method === 'GET' ? undefined : {})).status,
        403,
        path
      );
    const sync = await t.call(t.admin, 'POST', '/api/admin/library/sync', {});
    assert.equal(sync.status, 200);
    card(t.DB, 'movie:' + t.files.beta.id, 'review', {
      matchRev: 4,
      query: 'beta',
      suggestions: [{ id: 5, title: 'Beta', year: '2021', sim: 0.8 }]
    });
    card(t.DB, 'tv:serie uno', 'auto', { title: 'La serie', rating: 8.1, backdrop: 'https://x/b.jpg' }, 9);
    const { body } = await t.call(t.admin, 'GET', '/api/admin/library');
    assert.equal(body.settings.rootName, 'ANTOO');
    assert.equal(body.settings.auto, false);
    assert.equal(body.settings.configured, true);
    assert.equal(body.last.ok, true);
    assert.equal(body.titles.length, 3);
    const show = body.titles.find(x => x.type === 'tv');
    assert.equal(show.title, 'La serie');
    assert.equal(show.files.length, 3);
    assert.equal(show.files.find(f => f.fileId === t.files.e1.id).name, 'Serie Uno S01E01.mkv');
    const review = body.titles.find(x => x.key === 'movie:' + t.files.beta.id);
    assert.equal(review.status, 'review');
    assert.equal(review.query, 'beta');
    assert.equal(review.suggestions[0].id, 5);
    assert.equal(body.titles.find(x => x.key === 'movie:' + t.files.alfa.id).status, 'searching');
  });
});

test('ocultar un título lo quita de la página para todos, pero sigue en el panel', async () => {
  const t = await api();
  const key = 'tv:serie uno';
  const ids = async token => (await t.call(token, 'GET', '/api/catalog')).body.movies.map(m => m.fileId);
  assert.equal((await ids(t.viewer)).length, 5);
  assert.equal(
    (await t.call(t.admin, 'POST', '/api/admin/library/hide', { key: 'x', hidden: true })).status,
    400
  );
  assert.equal((await t.call(t.admin, 'POST', '/api/admin/library/hide', { key, hidden: true })).status, 200);
  assert.deepEqual((await ids(t.viewer)).sort(), [t.files.alfa.id, t.files.beta.id].sort());
  assert.equal((await ids(t.admin)).length, 2);
  const play = token => t.call(token, 'POST', '/api/play/gdrive-' + t.files.e1.id, {});
  assert.equal((await play(t.viewer)).status, 404);
  assert.equal((await play(t.admin)).status, 200);
  const { titles: list } = (await t.call(t.admin, 'GET', '/api/admin/library')).body;
  assert.equal(list.find(x => x.key === key).hidden, true);
  await t.call(t.admin, 'POST', '/api/admin/library/hide', { key, hidden: false });
  assert.equal((await ids(t.viewer)).length, 5);
});

test('cambiar de carpeta y encender la actualización automática', async () => {
  const t = await api();
  await withDrive(t.drive, async () => {
    const other = t.drive.folder('Otra videoteca', null);
    t.drive.video('Omega.mkv', other);
    const patch = body => t.call(t.admin, 'PATCH', '/api/admin/library', body);
    assert.match((await patch({ folder: 'no es un enlace' })).body.error, /Pega el enlace/);
    assert.match(
      (
        await patch({
          folder: `https://drive.google.com/file/d/${t.files.alfa.id}/view?id=${t.files.alfa.id}`
        })
      ).body.error,
      /carpeta y no de un archivo/
    );
    const ok = await patch({ folder: 'https://drive.google.com/drive/folders/' + other.id });
    assert.equal(ok.body.settings.rootName, 'Otra videoteca');
    assert.equal(ok.body.settings.auto, false);
    assert.equal((await patch({ auto: 'sí' })).status, 400);
    assert.equal((await patch({ auto: true })).body.settings.auto, true);
    assert.equal((await librarySettings(t.DB)).root, other.id);
  });
});

test('sin carpeta conocida ni catálogo se pide elegirla', async () => {
  const s = sample(),
    { DB, env } = setup();
  await withDrive(s.drive, async () => {
    await assert.rejects(
      previewLibrary(DB, env),
      e => e.status === 409 && /Elige la carpeta/.test(e.message)
    );
    await assert.rejects(previewLibrary(DB, { DB }), e => e.status === 503);
    const { titles: none } = await (await libraryReport(DB, env)).json();
    assert.deepEqual(none, []);
  });
});
