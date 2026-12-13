import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../backend/src/index.js';
import { createPassword } from '../backend/src/lib/util.js';
import { createD1 } from './helpers/d1.mjs';

const ORIGIN = 'https://antooserver.win';
const FILE = 'ABCDEFGHIJ1234';

async function setup() {
  const DB = createD1();
  const env = { DB, PAGES_ORIGIN: ORIGIN };
  const addUser = async (username, role = 'viewer') => {
    const p = await createPassword('clave-larga-1');
    DB.sqlite
      .prepare('INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,?,?)')
      .run(username, p.hash, p.salt, role, 1);
  };
  const raw = (method, path, { body, token, profile } = {}) =>
    worker.fetch(
      new Request('https://api.test' + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Origin: ORIGIN,
          'CF-Connecting-IP': '9.9.9.' + (path.length % 200),
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(profile ? { 'X-Profile': String(profile) } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      { waitUntil() {} }
    );
  const login = async username =>
    (await (await raw('POST', '/api/login', { body: { username, password: 'clave-larga-1' } })).json()).token;
  DB.sqlite
    .prepare(
      'INSERT INTO catalog(id,title,genre,year,description,poster,file_id,series_name,path,height,size,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'
    )
    .run('gdrive-' + FILE, 'Peli', 'Drama', '2020', '', '', FILE, '', '', 1080, 1, 1);
  return { DB, env, addUser, raw, login };
}

test('el primer acceso crea un perfil con el nombre de la cuenta y hereda el progreso antiguo', async () => {
  const { DB, addUser, raw, login } = await setup();
  await addUser('ana');
  const uid = DB.sqlite.prepare("SELECT id FROM users WHERE username='ana'").get().id;
  DB.sqlite
    .prepare('INSERT INTO watch_progress(user_id,media_id,position,duration,updated_at) VALUES(?,?,?,?,?)')
    .run(uid, 'gdrive-' + FILE, 120, 3000, 5);
  const t = await login('ana');
  const { profiles } = await (await raw('GET', '/api/profiles', { token: t })).json();
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].name, 'ana');
  const prog = await (await raw('GET', '/api/watch/progress', { token: t })).json();
  assert.equal(prog.progress.length, 1);
  assert.equal(prog.progress[0].position, 120);
});

test('cada perfil tiene su propio progreso, Mi lista y vistos', async () => {
  const { addUser, raw, login } = await setup();
  await addUser('ana');
  const t = await login('ana');
  const first = (await (await raw('GET', '/api/profiles', { token: t })).json()).profiles[0];
  const res = await raw('POST', '/api/profiles', { token: t, body: { name: 'Peque', avatar: 'a3' } });
  assert.equal(res.status, 201);
  const kid = (await res.json()).profile;
  const mid = 'gdrive-' + FILE;
  await raw('POST', '/api/watch/progress', {
    token: t,
    profile: kid.id,
    body: { mediaId: mid, position: 300, duration: 3000 }
  });
  const mine = await (await raw('GET', '/api/watch/progress', { token: t, profile: first.id })).json();
  const his = await (await raw('GET', '/api/watch/progress', { token: t, profile: kid.id })).json();
  assert.equal(mine.progress.length, 0);
  assert.equal(his.progress.length, 1);

  await raw('POST', '/api/profile/favorites', {
    token: t,
    profile: kid.id,
    body: { keys: [FILE, 'tv:Mi Serie'] }
  });
  const d1 = await (await raw('GET', '/api/profile/data', { token: t, profile: kid.id })).json();
  const d0 = await (await raw('GET', '/api/profile/data', { token: t, profile: first.id })).json();
  assert.deepEqual(d1.favorites.sort(), [FILE, 'tv:Mi Serie'].sort());
  assert.deepEqual(d0.favorites, []);
  await raw('POST', '/api/profile/favorites', {
    token: t,
    profile: kid.id,
    body: { keys: [FILE], value: false }
  });
  assert.deepEqual(
    (await (await raw('GET', '/api/profile/data', { token: t, profile: kid.id })).json()).favorites,
    ['tv:Mi Serie']
  );

  // Terminar un título lo marca como visto y lo saca de «continuar viendo».
  await raw('POST', '/api/watch/progress', {
    token: t,
    profile: kid.id,
    body: { mediaId: mid, position: 2990, duration: 3000 }
  });
  assert.equal(
    (await (await raw('GET', '/api/watch/progress', { token: t, profile: kid.id })).json()).progress.length,
    0
  );
  assert.deepEqual(
    (await (await raw('GET', '/api/profile/data', { token: t, profile: kid.id })).json()).watched,
    [FILE]
  );
  // Marcar como no visto y volver a empezar.
  await raw('POST', '/api/profile/watched', {
    token: t,
    profile: kid.id,
    body: { fileIds: [FILE], value: false }
  });
  assert.deepEqual(
    (await (await raw('GET', '/api/profile/data', { token: t, profile: kid.id })).json()).watched,
    []
  );
  await raw('POST', '/api/profile/watched', { token: t, profile: kid.id, body: { fileIds: [FILE] } });
  assert.deepEqual(
    (await (await raw('GET', '/api/profile/data', { token: t, profile: kid.id })).json()).watched,
    [FILE]
  );
  // Quitar el progreso a mano.
  await raw('POST', '/api/watch/progress', {
    token: t,
    profile: kid.id,
    body: { mediaId: mid, position: 50, duration: 3000 }
  });
  await raw('POST', '/api/watch/progress', {
    token: t,
    profile: kid.id,
    body: { mediaId: mid, remove: true }
  });
  assert.equal(
    (await (await raw('GET', '/api/watch/progress', { token: t, profile: kid.id })).json()).progress.length,
    0
  );
});

test('un perfil ajeno en X-Profile se ignora (se usa el primero propio)', async () => {
  const { addUser, raw, login } = await setup();
  await addUser('ana');
  await addUser('beto');
  const ta = await login('ana');
  const tb = await login('beto');
  const anaProfile = (await (await raw('GET', '/api/profiles', { token: ta })).json()).profiles[0];
  await raw('POST', '/api/profile/favorites', { token: ta, body: { keys: [FILE] } });
  const bProfile = (await (await raw('GET', '/api/profiles', { token: tb })).json()).profiles[0];
  const data = await (await raw('GET', '/api/profile/data', { token: tb, profile: anaProfile.id })).json();
  assert.equal(data.profile.id, bProfile.id);
  assert.deepEqual(data.favorites, []);
  // Tampoco puede editar ni borrar perfiles ajenos.
  assert.equal(
    (await raw('PATCH', '/api/profiles/' + anaProfile.id, { token: tb, body: { name: 'x' } })).status,
    404
  );
  await raw('POST', '/api/profiles', { token: tb, body: { name: 'Segundo' } });
  assert.equal((await raw('DELETE', '/api/profiles/' + anaProfile.id, { token: tb })).status, 404);
});

test('límites: 5 perfiles, nombres únicos y nunca queda la cuenta sin perfil', async () => {
  const { addUser, raw, login } = await setup();
  await addUser('ana');
  const t = await login('ana');
  const only = (await (await raw('GET', '/api/profiles', { token: t })).json()).profiles[0];
  assert.equal((await raw('DELETE', '/api/profiles/' + only.id, { token: t })).status, 400);
  for (const n of ['uno', 'dos', 'tres', 'cuatro'])
    assert.equal((await raw('POST', '/api/profiles', { token: t, body: { name: n } })).status, 201);
  assert.equal((await raw('POST', '/api/profiles', { token: t, body: { name: 'cinco' } })).status, 400);
  assert.equal(
    (await raw('PATCH', '/api/profiles/' + only.id, { token: t, body: { name: 'UNO' } })).status,
    409
  );
  assert.equal(
    (await raw('PATCH', '/api/profiles/' + only.id, { token: t, body: { avatar: 'zzz' } })).status,
    400
  );
  const edited = await raw('PATCH', '/api/profiles/' + only.id, {
    token: t,
    body: { name: '<b>Ana</b>', avatar: 'a5' }
  });
  assert.equal((await edited.json()).profile.name, 'bAna/b');
});

test('el administrador puede borrar un usuario con perfiles y no quedan filas huérfanas', async () => {
  const { DB, addUser, raw, login } = await setup();
  await addUser('admin', 'admin');
  await addUser('ana');
  const tu = await login('ana');
  await raw('POST', '/api/profile/favorites', { token: tu, body: { keys: [FILE] } });
  const ta = await login('admin');
  const id = DB.sqlite.prepare("SELECT id FROM users WHERE username='ana'").get().id;
  assert.equal((await raw('DELETE', '/api/admin/users/' + id, { token: ta })).status, 200);
  for (const t of ['profiles', 'profile_progress', 'profile_favorites', 'profile_watched', 'profile_photos'])
    assert.equal(DB.sqlite.prepare('SELECT COUNT(*) n FROM ' + t).get().n, 0, t);
});

test('un perfil puede subir su foto, verla en la lista y quitarla', async () => {
  const { addUser, raw, login } = await setup();
  await addUser('ana');
  const t = await login('ana');
  const { profiles } = await (await raw('GET', '/api/profiles', { token: t })).json();
  const id = profiles[0].id;
  const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
  const bad = await raw('PUT', '/api/profiles/' + id + '/photo', {
    token: t,
    body: { photo: 'https://www.instagram.com/ana' }
  });
  assert.equal(bad.status, 400);
  const svg = await raw('PUT', '/api/profiles/' + id + '/photo', {
    token: t,
    body: { photo: 'data:image/svg+xml;base64,PHN2Zz4=' }
  });
  assert.equal(svg.status, 400);
  const ok = await raw('PUT', '/api/profiles/' + id + '/photo', { token: t, body: { photo } });
  assert.equal(ok.status, 200);
  let list = (await (await raw('GET', '/api/profiles', { token: t })).json()).profiles;
  assert.equal(list[0].avatar, 'photo');
  assert.equal(list[0].photo, photo);
  const del = await raw('DELETE', '/api/profiles/' + id + '/photo', { token: t });
  assert.equal(del.status, 200);
  list = (await (await raw('GET', '/api/profiles', { token: t })).json()).profiles;
  assert.notEqual(list[0].avatar, 'photo');
  assert.equal(list[0].photo, undefined);
  const noPhoto = await raw('PATCH', '/api/profiles/' + id, { token: t, body: { avatar: 'photo' } });
  assert.equal(noPhoto.status, 400);
});

test('nadie puede cambiar la foto de un perfil ajeno', async () => {
  const { addUser, raw, login } = await setup();
  await addUser('ana');
  await addUser('beto');
  const ta = await login('ana');
  const tb = await login('beto');
  const { profiles } = await (await raw('GET', '/api/profiles', { token: ta })).json();
  await raw('GET', '/api/profiles', { token: tb });
  const r = await raw('PUT', '/api/profiles/' + profiles[0].id + '/photo', {
    token: tb,
    body: { photo: 'data:image/png;base64,iVBORw0KGgo=' }
  });
  assert.equal(r.status, 404);
});

test('la foto de cuenta por URL solo se acepta si el enlace es una imagen', async () => {
  const { DB, addUser, raw, login } = await setup();
  await addUser('root', 'admin');
  await addUser('ana');
  const t = await login('root');
  const uid = DB.sqlite.prepare("SELECT id FROM users WHERE username='ana'").get().id;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url =>
    new Response('x', {
      status: 200,
      headers: {
        'content-type': String(url).includes('foto.jpg') ? 'image/jpeg' : 'text/html; charset=utf-8'
      }
    });
  try {
    const page = await raw('PATCH', '/api/admin/users/' + uid, {
      token: t,
      body: { avatarUrl: 'https://www.instagram.com/ana/' }
    });
    assert.equal(page.status, 400);
    assert.match((await page.json()).error || '', /no es una imagen/);
    const img = await raw('PATCH', '/api/admin/users/' + uid, {
      token: t,
      body: { avatarUrl: 'https://cdn.ejemplo.com/foto.jpg' }
    });
    assert.equal(img.status, 200);
    const clear = await raw('PATCH', '/api/admin/users/' + uid, { token: t, body: { avatarUrl: '' } });
    assert.equal(clear.status, 200);
  } finally {
    globalThis.fetch = realFetch;
  }
});
