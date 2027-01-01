import { now, passValid, userValid, createPassword, json, fail, input } from './util.js';
import { ensureUserAvatarColumn } from './auth.js';
import { ensureSuggestionTable } from './suggestions.js';
import { ensureWatchTables } from './watch.js';
import { ensureProfileTables, purgeUserProfiles } from './profiles.js';

// Comprueba que la URL apunte de verdad a un archivo de imagen (no a una página de Instagram, Facebook, etc.).
async function isImageUrl(url) {
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { Range: 'bytes=0-0', Accept: 'image/*' },
      signal: AbortSignal.timeout(6000)
    });
    const type = String(res.headers.get('content-type') || '').toLowerCase();
    res.body?.cancel?.().catch(() => {});
    return res.ok && /^image\/(jpeg|png|webp|gif|avif)/.test(type);
  } catch {
    return false;
  }
}

export async function users(db) {
  await Promise.all([ensureUserAvatarColumn(db), ensureProfileTables(db), ensureWatchTables(db)]);
  // `lastPlay`: la última vez que esa cuenta vio algo.
  const r = await db
    .prepare(
      `SELECT u.id,u.username,u.role,u.disabled,u.avatar_url AS avatarUrl,u.created_at,
        (SELECT COUNT(*) FROM profiles p WHERE p.user_id=u.id) AS profiles,
        MAX(
          COALESCE((SELECT MAX(g.updated_at) FROM profile_progress g JOIN profiles p ON p.id=g.profile_id WHERE p.user_id=u.id),0),
          COALESCE((SELECT MAX(e.created_at) FROM watch_events e WHERE e.user_id=u.id),0)
        ) AS lastPlay
      FROM users u ORDER BY u.id`
    )
    .all();
  return json({ users: r.results || [] });
}
export async function createUser(db, req) {
  const v = await input(req);
  if (!userValid(v.username) || !passValid(v.password))
    return fail('Usuario inválido o contraseña de menos de 8 caracteres.', 400);
  const p = await createPassword(v.password);
  try {
    const r = await db
      .prepare("INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,'viewer',?)")
      .bind(v.username, p.hash, p.salt, now())
      .run();
    return json({ id: r.meta.last_row_id, username: v.username }, 201);
  } catch {
    return fail('El usuario ya existe o no se pudo crear.', 409);
  }
}
export async function deleteUser(db, me, id) {
  await ensureUserAvatarColumn(db);
  const u = await db.prepare('SELECT id,username,role FROM users WHERE id=?').bind(id).first();
  if (!u) return fail('Usuario inexistente.', 404);
  if (u.role === 'admin') return fail('No se puede eliminar al administrador.', 403);
  if (Number(u.id) === Number(me.id)) return fail('No puedes eliminar tu propia cuenta.', 403);
  await ensureSuggestionTable(db);
  await ensureWatchTables(db);
  await purgeUserProfiles(db, id);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id=?').bind(id),
    db.prepare('DELETE FROM watch_progress WHERE user_id=?').bind(id),
    db.prepare('DELETE FROM watch_events WHERE user_id=?').bind(id),
    db.prepare('DELETE FROM title_suggestions WHERE user_id=?').bind(id),
    db.prepare('DELETE FROM users WHERE id=?').bind(id)
  ]);
  return json({ ok: true, deleted: u.username });
}
export async function updateUser(db, req, me, id) {
  await ensureUserAvatarColumn(db);
  const v = await input(req);
  const u = await db.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
  if (!u) return fail('Usuario inexistente.', 404);
  if (u.role === 'admin' && v.disabled === true) return fail('No se puede desactivar el administrador.', 403);
  if (typeof v.disabled === 'boolean') {
    await db
      .prepare('UPDATE users SET disabled=? WHERE id=?')
      .bind(v.disabled ? 1 : 0, id)
      .run();
    if (v.disabled) await db.prepare('DELETE FROM sessions WHERE user_id=?').bind(id).run();
  }
  if (v.avatarUrl !== undefined) {
    if (typeof v.avatarUrl !== 'string' || v.avatarUrl.length > 1000)
      return fail('La imagen debe ser una URL HTTPS válida.', 400);
    const avatarUrl = v.avatarUrl.trim();
    if (avatarUrl) {
      let parsed;
      try {
        parsed = new URL(avatarUrl);
      } catch {
        return fail('La imagen debe ser una URL HTTPS válida.', 400);
      }
      if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password)
        return fail('La imagen debe ser una URL HTTPS válida.', 400);
      if (!(await isImageUrl(avatarUrl)))
        return fail(
          'Ese enlace no es una imagen: los perfiles de Instagram o Facebook son páginas web. También se puede subir una foto al editar el perfil.',
          400
        );
    }
    await db.prepare('UPDATE users SET avatar_url=? WHERE id=?').bind(avatarUrl, id).run();
  }
  if (v.password !== undefined) {
    if (!passValid(v.password)) return fail('La contraseña debe tener entre 8 y 128 caracteres.', 400);
    const p = await createPassword(v.password);
    await db.prepare('UPDATE users SET password_hash=?,salt=? WHERE id=?').bind(p.hash, p.salt, id).run();
    await db.prepare('DELETE FROM sessions WHERE user_id=?').bind(id).run();
  }
  return json({ ok: true });
}
