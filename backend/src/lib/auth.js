import {
  now,
  makeToken,
  sha256,
  loginPassValid,
  passValid,
  parseCookies,
  sessionCookie,
  SESSION_COOKIE,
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
  let token = header.startsWith('Bearer ') ? header.slice(7) : '';
  let viaCookie = false;
  if (!token) {
    token = parseCookies(req.headers.get('Cookie'))[SESSION_COOKIE] || '';
    viaCookie = !!token;
  }
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return null;
  const tokenHash = await sha256(token);
  const user = await db
    .prepare(
      'SELECT u.id,u.username,u.role,u.disabled,u.avatar_url AS avatarUrl,s.token_hash,s.expires_at FROM sessions s JOIN users u ON s.user_id=u.id WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled=0'
    )
    .bind(tokenHash, now())
    .first();
  return user ? { ...user, viaCookie } : null;
}
// Con sesión por cookie, las peticiones que modifican datos deben venir del sitio autorizado (anti-CSRF).
export function csrfBlocked(req, env, me) {
  if (!me?.viaCookie) return false;
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return false;
  return req.headers.get('Origin') !== env.PAGES_ORIGIN;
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
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Vary'] = 'Origin';
    headers['Access-Control-Allow-Methods'] = 'GET,POST,PUT,PATCH,DELETE,OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, Range, X-Profile';
    headers['Access-Control-Expose-Headers'] =
      'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag';
    headers['Access-Control-Max-Age'] = '600';
  }
  return headers;
}
export async function limiter(db, key, max = 6) {
  const t = now();
  const x = await db
    .prepare('SELECT failures,window_start FROM attempts WHERE attempt_key=?')
    .bind(key)
    .first();
  if (x && x.failures >= max && t - x.window_start < 900) return false;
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
// Límites de intentos fallidos por (IP+usuario), por IP y por usuario, para frenar ataques distribuidos.
const LOGIN_LIMITS = [6, 30, 20];
async function loginKeys(req, username) {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const name = username.toLowerCase();
  return [await sha256(ip + ':' + name), await sha256('ip:' + ip), await sha256('user:' + name)];
}
export async function login(db, req, env = {}) {
  await ensureUserAvatarColumn(db);
  const { username, password, remember, cookie } = await input(req);
  if (!userValid(username) || !loginPassValid(password)) return fail('Credenciales incorrectas', 401);
  const keys = await loginKeys(req, username);
  for (let i = 0; i < keys.length; i++) {
    if (!(await limiter(db, keys[i], LOGIN_LIMITS[i])))
      return fail('Demasiados intentos. Vuelve a intentarlo en 15 minutos.', 429);
  }
  const u = await db.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
  if (!(await verifyPassword(password, u)) || u.disabled) {
    for (const k of keys) await penalize(db, k);
    return fail('Credenciales incorrectas', 401);
  }
  await db.prepare('DELETE FROM attempts WHERE attempt_key=?').bind(keys[0]).run();
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now()).run();
  const token = makeToken(),
    th = await sha256(token),
    lifetime = remember === true ? 30 * 24 * 3600 : 12 * 3600,
    exp = now() + lifetime;
  await db
    .prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)')
    .bind(th, u.id, exp)
    .run();
  const body = { user: publicUser(u), expiresAt: exp, passwordWeak: !passValid(password) };
  if (cookie === true) {
    // El token solo viaja en la cookie HttpOnly; el JavaScript de la página nunca lo ve.
    return json(body, 200, { 'Set-Cookie': sessionCookie(token, lifetime, env) });
  }
  return json({ token, ...body });
}
export function logoutCookie(env = {}) {
  return sessionCookie('', 0, env);
}
// Cambio de contraseña del propio usuario. Cierra el resto de sus sesiones.
export async function changePassword(db, req, me) {
  const v = await input(req);
  if (!loginPassValid(v.current)) return fail('La contraseña actual es incorrecta.', 403);
  if (!passValid(v.next)) return fail('La nueva contraseña debe tener entre 8 y 128 caracteres.', 400);
  if (v.next === v.current) return fail('La nueva contraseña debe ser distinta de la actual.', 400);
  const key = await sha256('pw:' + me.id);
  if (!(await limiter(db, key))) return fail('Demasiados intentos. Vuelve a intentarlo en 15 minutos.', 429);
  const u = await db.prepare('SELECT * FROM users WHERE id=?').bind(me.id).first();
  if (!(await verifyPassword(v.current, u))) {
    await penalize(db, key);
    return fail('La contraseña actual es incorrecta.', 403);
  }
  const p = await createPassword(v.next);
  await db.batch([
    db.prepare('UPDATE users SET password_hash=?,salt=? WHERE id=?').bind(p.hash, p.salt, me.id),
    db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').bind(me.id, me.token_hash),
    db.prepare('DELETE FROM attempts WHERE attempt_key=?').bind(key)
  ]);
  return json({ ok: true });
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
