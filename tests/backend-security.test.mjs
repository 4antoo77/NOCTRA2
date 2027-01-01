import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../backend/src/index.js';
import { createPassword } from '../backend/src/lib/util.js';
import { driveError } from '../backend/src/lib/stream.js';
import { runBackup, runHealthCheck, healthReport } from '../backend/src/lib/ops.js';
import { createD1, createR2 } from './helpers/d1.mjs';

const ORIGIN = 'https://antooserver.win';
const API = 'https://api.test';

async function setupEnv(extra = {}) {
  const DB = createD1();
  const env = { DB, PAGES_ORIGIN: ORIGIN, ...extra };
  const addUser = async (username, password, role = 'viewer') => {
    const p = await createPassword(password);
    DB.sqlite
      .prepare('INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,?,?)')
      .run(username, p.hash, p.salt, role, 1);
  };
  const call = (method, path, { body, headers = {}, origin = ORIGIN } = {}) =>
    worker.fetch(
      new Request(API + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(origin ? { Origin: origin } : {}),
          'CF-Connecting-IP': '1.2.3.4',
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      { waitUntil() {} }
    );
  return { DB, env, addUser, call };
}

test('login devuelve token en JSON y avisa si la contraseña es débil (<8)', async () => {
  const { addUser, call } = await setupEnv();
  await addUser('vieja', '1234');
  await addUser('fuerte', 'clave-larga-1');
  const weak = await (
    await call('POST', '/api/login', { body: { username: 'vieja', password: '1234' } })
  ).json();
  assert.equal(weak.passwordWeak, true);
  assert.ok(weak.token);
  const strong = await (
    await call('POST', '/api/login', { body: { username: 'fuerte', password: 'clave-larga-1' } })
  ).json();
  assert.equal(strong.passwordWeak, false);
});

test('login con cookie: el token NO va en el JSON y la cookie es HttpOnly+Secure', async () => {
  const { addUser, call } = await setupEnv();
  await addUser('ana', 'clave-larga-1');
  const res = await call('POST', '/api/login', {
    body: { username: 'ana', password: 'clave-larga-1', cookie: true }
  });
  const body = await res.json();
  assert.equal(body.token, undefined);
  const cookie = res.headers.get('Set-Cookie');
  assert.match(cookie, /^antoo_session=[A-Za-z0-9_-]{40,50};/);
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(cookie.includes(flag), flag);
  assert.equal(res.headers.get('Access-Control-Allow-Credentials'), 'true');

  const sess = cookie.split(';')[0];
  const me = await call('GET', '/api/me', { headers: { Cookie: sess } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.username, 'ana');

  // CSRF: una escritura con cookie desde otro origen (o sin Origin) se rechaza.
  const noOrigin = await call('POST', '/api/suggestions', {
    origin: null,
    headers: { Cookie: sess },
    body: { title: 'Alien', type: 'movie' }
  });
  assert.equal(noOrigin.status, 403);
  const ok = await call('POST', '/api/suggestions', {
    headers: { Cookie: sess },
    body: { title: 'Alien', type: 'movie' }
  });
  assert.equal(ok.status, 201);

  const out = await call('POST', '/api/logout', { headers: { Cookie: sess } });
  assert.match(out.headers.get('Set-Cookie'), /Max-Age=0/);
  assert.equal((await call('GET', '/api/me', { headers: { Cookie: sess } })).status, 401);
});

test('cambio de contraseña: valida la actual, exige 8+ y cierra las demás sesiones', async () => {
  const { addUser, call } = await setupEnv();
  await addUser('beto', '1234');
  const login = async pw =>
    (await call('POST', '/api/login', { body: { username: 'beto', password: pw } })).json();
  const a = await login('1234');
  const b = await login('1234');
  const auth = t => ({ Authorization: 'Bearer ' + t });

  let r = await call('POST', '/api/me/password', {
    headers: auth(a.token),
    body: { current: 'mal', next: 'nueva-clave-9' }
  });
  assert.equal(r.status, 403);
  r = await call('POST', '/api/me/password', {
    headers: auth(a.token),
    body: { current: '1234', next: 'corta' }
  });
  assert.equal(r.status, 400);
  r = await call('POST', '/api/me/password', {
    headers: auth(a.token),
    body: { current: '1234', next: '1234' }
  });
  assert.equal(r.status, 400);
  r = await call('POST', '/api/me/password', {
    headers: auth(a.token),
    body: { current: '1234', next: 'nueva-clave-9' }
  });
  assert.equal(r.status, 200);

  assert.equal((await call('GET', '/api/me', { headers: auth(a.token) })).status, 200);
  assert.equal((await call('GET', '/api/me', { headers: auth(b.token) })).status, 401);
  assert.equal(
    (await call('POST', '/api/login', { body: { username: 'beto', password: '1234' } })).status,
    401
  );
  assert.equal((await login('nueva-clave-9')).passwordWeak, false);
});

test('el límite de intentos también bloquea por IP aunque cambien de usuario', async () => {
  const { call } = await setupEnv();
  let status = 0;
  for (let i = 0; i < 31; i++) {
    const r = await call('POST', '/api/login', { body: { username: 'user' + i, password: 'incorrecta' } });
    status = r.status;
  }
  assert.equal(status, 429);
});

test('driveError traduce cuota, 404 y 403 a mensajes con código', async () => {
  const mk = (status, reason) =>
    new Response(JSON.stringify({ error: { errors: [{ reason }] } }), { status });
  const quota = await driveError(mk(403, 'downloadQuotaExceeded'));
  assert.equal(quota.status, 429);
  assert.equal((await quota.json()).code, 'DRIVE_QUOTA');
  assert.equal((await driveError(mk(404, 'notFound'))).status, 404);
  const forbidden = await driveError(mk(403, 'forbidden'));
  assert.equal((await forbidden.json()).code, 'DRIVE_FORBIDDEN');
  assert.equal((await driveError(new Response('x', { status: 500 }))).status, 502);
});

test('copias de seguridad: guardan tablas en R2, rotan a 30 y registran el resultado', async () => {
  const { DB, env, addUser } = await setupEnv({ BACKUPS: createR2() });
  await addUser('admin', 'clave-larga-1', 'admin');
  for (let i = 0; i < 35; i++)
    await env.BACKUPS.put(`backups/2020-01-${String(i + 1).padStart(2, '0')}.json`, '{}');
  const info = await runBackup(DB, env);
  assert.equal(info.ok, true);
  const saved = JSON.parse(env.BACKUPS.objects.get(info.key));
  assert.equal(saved.tables.users.length, 1);
  assert.equal(env.BACKUPS.objects.size, 30);
  const report = await (await healthReport(DB, env)).json();
  assert.equal(report.backup.last.ok, true);
  await assert.rejects(runBackup(DB, { ...env, BACKUPS: undefined }), /BACKUPS/);
  const failed = await (await healthReport(DB, env)).json();
  assert.equal(failed.backup.last.ok, false);
  assert.ok(failed.backup.okAt > 0, 'sigue diciendo cuándo fue la última copia buena');
});

test('salud de Drive: avisa solo cuando cambia el estado', async () => {
  const { DB, env } = await setupEnv({
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 's',
    GOOGLE_REFRESH_TOKEN: 'refresh-token-xxxxxxxx',
    ALERT_WEBHOOK_URL: 'https://hooks.test/alert'
  });
  const sent = [];
  const realFetch = globalThis.fetch;
  let driveUp = false;
  globalThis.fetch = async (url, init) => {
    url = String(url);
    if (url.startsWith('https://hooks.test')) {
      sent.push(JSON.parse(init.body).text);
      return new Response('ok');
    }
    if (url.includes('oauth2.googleapis.com'))
      return driveUp
        ? Response.json({ access_token: 'tok', expires_in: 3600 })
        : new Response('{}', { status: 400 });
    return Response.json({ storageQuota: { usage: '10', limit: '100' } });
  };
  const errors = console.error;
  console.error = () => {};
  try {
    await runHealthCheck(DB, env);
    await runHealthCheck(DB, env);
    assert.equal(sent.length, 1, 'un solo aviso mientras siga caído');
    driveUp = true;
    const ok = await runHealthCheck(DB, env);
    assert.equal(ok.ok, true);
    assert.equal(sent.length, 2, 'aviso de recuperación');
  } finally {
    globalThis.fetch = realFetch;
    console.error = errors;
  }
});

test('restaurar: una copia de seguridad se convierte en SQL que reconstruye la base de datos', async () => {
  const { backupToSql } = await import('../scripts/restore-backup.mjs');
  const { DB, env, addUser } = await setupEnv({ BACKUPS: createR2() });
  await addUser('admin', 'clave-larga-1', 'admin');
  await addUser("o'brien", 'clave-larga-2');
  DB.sqlite
    .prepare(
      'INSERT INTO catalog(id,title,genre,year,description,poster,file_id,series_name,path,height,size,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'
    )
    .run(
      'gdrive-AAAAAAAAAAAA',
      "Título con 'comillas'",
      'Drama',
      '2020',
      'd',
      '',
      'AAAAAAAAAAAA',
      '',
      '',
      1080,
      1,
      5
    );
  await DB.prepare(
    "CREATE TABLE IF NOT EXISTS title_suggestions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, media_type TEXT NOT NULL CHECK(media_type IN ('movie','tv')), year TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','added','declined')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"
  ).run();
  DB.sqlite
    .prepare(
      "INSERT INTO title_suggestions(user_id,title,media_type,created_at,updated_at) VALUES(1,'Alien','movie',1,1)"
    )
    .run();
  DB.sqlite.exec(
    "INSERT INTO catalog_hidden VALUES('movie:AAAAAAAAAAAA',1);INSERT INTO drive_files VALUES('AAAAAAAAAAAA','archivo.mkv');"
  );
  const info = await runBackup(DB, env);
  const sql = await backupToSql(JSON.parse(env.BACKUPS.objects.get(info.key)));

  const fresh = createD1();
  fresh.sqlite.exec(sql);
  const names = fresh.sqlite
    .prepare('SELECT username FROM users ORDER BY id')
    .all()
    .map(r => r.username);
  assert.deepEqual(names, ['admin', "o'brien"]);
  assert.equal(fresh.sqlite.prepare('SELECT title FROM catalog').get().title, "Título con 'comillas'");
  assert.equal(fresh.sqlite.prepare('SELECT title FROM title_suggestions').get().title, 'Alien');
  assert.equal(
    fresh.sqlite.prepare('SELECT item_key FROM catalog_hidden').get().item_key,
    'movie:AAAAAAAAAAAA'
  );
  assert.equal(fresh.sqlite.prepare('SELECT name FROM drive_files').get().name, 'archivo.mkv');
  fresh.sqlite.exec(sql); // idempotente
  assert.equal(fresh.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
  await assert.rejects(backupToSql({ nope: 1 }), /copia de seguridad/);
});

test('salud y copias son solo para el administrador', async () => {
  const { addUser, call } = await setupEnv();
  await addUser('ana', 'clave-larga-1');
  await addUser('root', 'clave-larga-2', 'admin');
  const login = async (u, p) =>
    (await (await call('POST', '/api/login', { body: { username: u, password: p } })).json()).token;
  const viewer = { Authorization: 'Bearer ' + (await login('ana', 'clave-larga-1')) };
  const admin = { Authorization: 'Bearer ' + (await login('root', 'clave-larga-2')) };
  assert.equal((await call('GET', '/api/admin/health', { headers: viewer })).status, 403);
  assert.equal((await call('POST', '/api/admin/backup', { headers: viewer })).status, 403);
  assert.equal((await call('GET', '/api/admin/health', { headers: admin })).status, 200);
  assert.equal(
    (await call('POST', '/api/admin/backup', { headers: admin })).status,
    503,
    'sin bucket R2 configurado'
  );
  assert.equal((await call('GET', '/api/admin/health')).status, 401);
});
