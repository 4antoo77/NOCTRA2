import {
  now,
  makeToken,
  sha256,
  loginPassValid,
  passValid,
  userValid,
  timingSafeEqualStr,
  createPassword,
  verifyPassword,
  json,
  fail,
  input
} from './util.js';

export let avatarColumnChecked = false;
export async function ensureUserAvatarColumn(db) {
  if (avatarColumnChecked) return;
  try {
    const cols = (await db.prepare('PRAGMA table_info(users)').all()).results || [];
    if (!cols.some(c => c.name === 'avatar_url')) {
      await db.prepare("ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''").run();
    }
    avatarColumnChecked = true;
  } catch (e) {
    console.warn('No se pudo comprobar users.avatar_url:', e);
  }
}
export async function getUser(req, db) {
  await ensureUserAvatarColumn(db);
  const header = req.headers.get('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return null;
  const tokenHash = await sha256(token);
  return db
    .prepare(
      'SELECT u.id,u.username,u.role,u.disabled,u.avatar_url AS avatarUrl,s.token_hash,s.expires_at FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled=0'
    )
    .bind(tokenHash, now())
    .first();
}
export const publicUser = u => ({
  id: u.id,
  username: u.username,
  role: u.role,
  avatarUrl: u.avatarUrl || u.avatar_url || ''
});
export function checkOrigin(req, env) {
  const o = req.headers.get('Origin');
  return !o || o === env.PAGES_ORIGIN;
}
export function cors(req, env, headers = {}) {
  const origin = req.headers.get('Origin');
  if (origin && origin === env.PAGES_ORIGIN) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
    headers['Access-Control-Allow-Methods'] = 'GET,POST,PUT,PATCH,DELETE,OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, Range';
    headers['Access-Control-Expose-Headers'] =
      'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag';
    headers['Access-Control-Max-Age'] = '600';
  }
  return headers;
}
export async function limiter(db, key) {
  const t = now();
  const x = await db
    .prepare('SELECT failures,window_start FROM attempts WHERE attempt_key=?')
    .bind(key)
    .first();
  if (x && x.failures >= 6 && t - x.window_start < 900) return false;
  if (x && t - x.window_start >= 900)
    await db.prepare('DELETE FROM attempts WHERE attempt_key=?').bind(key).run();
  return true;
}
export async function penalize(db, key) {
  const t = now();
  await db
    .prepare(
      'INSERT INTO attempts(attempt_key,failures,window_start) VALUES(?,1,?) ON CONFLICT(attempt_key) DO UPDATE SET failures=CASE WHEN ?-window_start>900 THEN 1 ELSE failures+1 END,window_start=CASE WHEN ?-window_start>900 THEN ? ELSE window_start END'
    )
    .bind(key, t, t, t, t)
    .run();
}
export async function login(db, req) {
  await ensureUserAvatarColumn(db);
  const { username, password, remember } = await input(req);
  if (!userValid(username) || !loginPassValid(password)) return fail('Credenciales incorrectas', 401);
  const key = await sha256((req.headers.get('CF-Connecting-IP') || 'unknown') + ':' + username.toLowerCase());
  if (!(await limiter(db, key))) return fail('Demasiados intentos. Vuelve a intentarlo en 15 minutos.', 429);
  const u = await db.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
  if (!(await verifyPassword(password, u)) || u.disabled) {
    await penalize(db, key);
    return fail('Credenciales incorrectas', 401);
  }
  await db.prepare('DELETE FROM attempts WHERE attempt_key=?').bind(key).run();
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now()).run();
  const token = makeToken(),
    th = await sha256(token),
    lifetime = remember === true ? 30 * 24 * 3600 : 12 * 3600,
    exp = now() + lifetime;
  await db
    .prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)')
    .bind(th, u.id, exp)
    .run();
  return json({ token, user: publicUser(u), expiresAt: exp });
}
export async function setup(db, req, env) {
  const exists = await db.prepare("SELECT 1 FROM users WHERE role='admin' LIMIT 1").first();
  if (exists) return fail('El administrador ya está configurado.', 409);
  const key = await sha256('setup:' + (req.headers.get('CF-Connecting-IP') || 'unknown'));
  if (!(await limiter(db, key))) return fail('Demasiados intentos. Vuelve a intentarlo en 15 minutos.', 429);
  const v = await input(req);
  if (
    !env.BOOTSTRAP_SECRET ||
    typeof v.bootstrapSecret !== 'string' ||
    !timingSafeEqualStr(v.bootstrapSecret, env.BOOTSTRAP_SECRET)
  ) {
    await penalize(db, key);
    return fail('Código de inicialización incorrecto.', 403);
  }
  if (!userValid(v.username) || !passValid(v.password))
    return fail('Usuario de 3–32 caracteres y contraseña de entre 8 y 128 caracteres.', 400);
  await db.prepare('DELETE FROM attempts WHERE attempt_key=?').bind(key).run();
  const p = await createPassword(v.password);
  await db
    .prepare("INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,'admin',?)")
    .bind(v.username, p.hash, p.salt, now())
    .run();
  return json({ ok: true, message: 'Administrador creado. Inicia sesión.' }, 201);
}
