// Perfiles dentro de una cuenta: cada persona tiene su propio progreso, «Mi lista» y títulos vistos.
// Las tablas se crean solas al primer uso (igual que suggestions/watch) para poder desplegar pegando el Worker.
import { now, json, fail, input } from './util.js';

export const MAX_PROFILES = 5;
const MAX_FAVORITES = 1000;
export const AVATARS = [
  'a1',
  'a2',
  'a3',
  'a4',
  'a5',
  'a6',
  'a7',
  'a8',
  'a9',
  'a10',
  'a11',
  'a12',
  'user',
  'photo'
];
// Foto propia del perfil: el navegador la reduce y la sube como data URL (JPEG/PNG/WebP, máx. ~120 KB).
const MAX_PHOTO_CHARS = 160000;
const PHOTO_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const FILE_KEY = /^[A-Za-z0-9_-]{10,150}$/;
const SERIES_KEY = /^tv:.{1,180}$/s;

export async function ensureProfileTables(db) {
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT 'a1', created_at INTEGER NOT NULL)"
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_profiles_user ON profiles(user_id,id)'),
    db.prepare(
      'CREATE TABLE IF NOT EXISTS profile_progress (profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, media_id TEXT NOT NULL, position REAL NOT NULL DEFAULT 0, duration REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(profile_id,media_id))'
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_profile_progress_updated ON profile_progress(profile_id,updated_at DESC)'
    ),
    db.prepare(
      'CREATE TABLE IF NOT EXISTS profile_favorites (profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, item_key TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(profile_id,item_key))'
    ),
    db.prepare(
      'CREATE TABLE IF NOT EXISTS profile_photos (profile_id INTEGER PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, photo TEXT NOT NULL, updated_at INTEGER NOT NULL)'
    ),
    db.prepare(
      'CREATE TABLE IF NOT EXISTS profile_watched (profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, media_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(profile_id,media_id))'
    )
  ]);
}

const cleanName = v =>
  typeof v === 'string'
    ? v
        .normalize('NFC')
        .replace(/[\u0000-\u001f\u007f<>]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
const publicProfile = p => {
  const out = { id: Number(p.id), name: p.name, avatar: p.avatar };
  if (p.photo) out.photo = p.photo;
  return out;
};
const sameName = (a, b) => a.toLocaleLowerCase('es') === b.toLocaleLowerCase('es');

// Garantiza que la cuenta tenga al menos un perfil. El primero hereda el progreso que la cuenta ya tenía.
export async function listProfiles(db, me) {
  await ensureProfileTables(db);
  const select = () =>
    db
      .prepare(
        'SELECT p.id,p.name,p.avatar,f.photo AS photo FROM profiles p LEFT JOIN profile_photos f ON f.profile_id=p.id WHERE p.user_id=? ORDER BY p.id'
      )
      .bind(me.id)
      .all()
      .then(r => r.results || []);
  let rows = await select();
  if (!rows.length) {
    const r = await db
      .prepare("INSERT INTO profiles(user_id,name,avatar,created_at) VALUES(?,?,'user',?)")
      .bind(me.id, cleanName(me.username).slice(0, 24) || 'Perfil', now())
      .run();
    try {
      await db
        .prepare(
          'INSERT OR IGNORE INTO profile_progress(profile_id,media_id,position,duration,updated_at) SELECT ?,media_id,position,duration,updated_at FROM watch_progress WHERE user_id=?'
        )
        .bind(r.meta.last_row_id, me.id)
        .run();
    } catch {
      // watch_progress aún no existe en cuentas nuevas: no hay nada que heredar.
    }
    rows = await select();
  }
  return rows;
}

// Perfil activo: el de la cabecera X-Profile si es de esta cuenta; si no, el primero.
export async function resolveProfile(db, request, me) {
  const rows = await listProfiles(db, me);
  const wanted = Number(request.headers.get('X-Profile'));
  return rows.find(p => Number(p.id) === wanted) || rows[0];
}

export async function profilesIndex(db, me) {
  const rows = await listProfiles(db, me);
  return json({ profiles: rows.map(publicProfile), max: MAX_PROFILES, avatars: AVATARS });
}

export async function createProfile(db, request, me) {
  const rows = await listProfiles(db, me);
  if (rows.length >= MAX_PROFILES)
    return fail('Cada cuenta admite hasta ' + MAX_PROFILES + ' perfiles.', 400);
  const v = await input(request);
  const name = cleanName(v.name).slice(0, 24);
  if (name.length < 1) return fail('Escribe un nombre para el perfil.', 400);
  if (rows.some(p => sameName(p.name, name))) return fail('Ya tienes un perfil con ese nombre.', 409);
  const avatar =
    AVATARS.includes(v.avatar) && v.avatar !== 'user' && v.avatar !== 'photo'
      ? v.avatar
      : 'a' + (1 + (rows.length % 12));
  const r = await db
    .prepare('INSERT INTO profiles(user_id,name,avatar,created_at) VALUES(?,?,?,?)')
    .bind(me.id, name, avatar, now())
    .run();
  return json({ profile: { id: r.meta.last_row_id, name, avatar } }, 201);
}

export async function updateProfile(db, request, me, id) {
  const rows = await listProfiles(db, me);
  const p = rows.find(x => Number(x.id) === id);
  if (!p) return fail('Perfil inexistente.', 404);
  const v = await input(request);
  let name = p.name,
    avatar = p.avatar;
  if (v.name !== undefined) {
    name = cleanName(v.name).slice(0, 24);
    if (name.length < 1) return fail('Escribe un nombre para el perfil.', 400);
    if (rows.some(x => Number(x.id) !== id && sameName(x.name, name)))
      return fail('Ya tienes un perfil con ese nombre.', 409);
  }
  if (v.avatar !== undefined) {
    if (!AVATARS.includes(v.avatar)) return fail('Avatar inválido.', 400);
    if (v.avatar === 'photo' && !p.photo) return fail('Sube primero una foto para este perfil.', 400);
    avatar = v.avatar;
  }
  await db
    .prepare('UPDATE profiles SET name=?,avatar=? WHERE id=? AND user_id=?')
    .bind(name, avatar, id, me.id)
    .run();
  return json({ profile: publicProfile({ id, name, avatar, photo: p.photo }) });
}

export async function setProfilePhoto(db, request, me, id) {
  const rows = await listProfiles(db, me);
  if (!rows.some(x => Number(x.id) === id)) return fail('Perfil inexistente.', 404);
  const v = await input(request);
  const photo = typeof v.photo === 'string' ? v.photo.trim() : '';
  if (!photo || photo.length > MAX_PHOTO_CHARS || !PHOTO_RE.test(photo))
    return fail('La foto debe ser una imagen JPG, PNG o WebP de hasta 120 KB.', 400);
  await db.batch([
    db
      .prepare(
        'INSERT INTO profile_photos(profile_id,photo,updated_at) VALUES(?,?,?) ON CONFLICT(profile_id) DO UPDATE SET photo=excluded.photo,updated_at=excluded.updated_at'
      )
      .bind(id, photo, now()),
    db.prepare("UPDATE profiles SET avatar='photo' WHERE id=? AND user_id=?").bind(id, me.id)
  ]);
  return json({ profile: publicProfile({ ...rows.find(x => Number(x.id) === id), avatar: 'photo', photo }) });
}

export async function deleteProfilePhoto(db, me, id) {
  const rows = await listProfiles(db, me);
  const p = rows.find(x => Number(x.id) === id);
  if (!p) return fail('Perfil inexistente.', 404);
  const avatar = p.avatar === 'photo' ? 'a' + (1 + (id % 12)) : p.avatar;
  await db.batch([
    db.prepare('DELETE FROM profile_photos WHERE profile_id=?').bind(id),
    db.prepare('UPDATE profiles SET avatar=? WHERE id=? AND user_id=?').bind(avatar, id, me.id)
  ]);
  return json({ profile: publicProfile({ ...p, avatar, photo: '' }) });
}

export async function deleteProfile(db, me, id) {
  const rows = await listProfiles(db, me);
  if (rows.length < 2) return fail('La cuenta necesita al menos un perfil.', 400);
  if (!rows.some(x => Number(x.id) === id)) return fail('Perfil inexistente.', 404);
  await db.batch([
    db.prepare('DELETE FROM profile_progress WHERE profile_id=?').bind(id),
    db.prepare('DELETE FROM profile_favorites WHERE profile_id=?').bind(id),
    db.prepare('DELETE FROM profile_watched WHERE profile_id=?').bind(id),
    db.prepare('DELETE FROM profile_photos WHERE profile_id=?').bind(id),
    db.prepare('DELETE FROM profiles WHERE id=? AND user_id=?').bind(id, me.id)
  ]);
  return json({ ok: true });
}

// Borra todo lo de un usuario (lo usa deleteUser del administrador).
export async function purgeUserProfiles(db, userId) {
  await ensureProfileTables(db);
  const ids = 'SELECT id FROM profiles WHERE user_id=?';
  await db.batch([
    db.prepare('DELETE FROM profile_progress WHERE profile_id IN (' + ids + ')').bind(userId),
    db.prepare('DELETE FROM profile_favorites WHERE profile_id IN (' + ids + ')').bind(userId),
    db.prepare('DELETE FROM profile_watched WHERE profile_id IN (' + ids + ')').bind(userId),
    db.prepare('DELETE FROM profile_photos WHERE profile_id IN (' + ids + ')').bind(userId),
    db.prepare('DELETE FROM profiles WHERE user_id=?').bind(userId)
  ]);
}

export async function profileData(db, request, me) {
  const p = await resolveProfile(db, request, me);
  const [fav, watched] = await Promise.all([
    db
      .prepare('SELECT item_key FROM profile_favorites WHERE profile_id=? ORDER BY created_at DESC')
      .bind(p.id)
      .all(),
    db
      .prepare(
        'SELECT c.file_id AS fileId FROM profile_watched w JOIN catalog c ON c.id=w.media_id WHERE w.profile_id=?'
      )
      .bind(p.id)
      .all()
  ]);
  return json({
    profile: publicProfile(p),
    favorites: (fav.results || []).map(x => x.item_key),
    watched: (watched.results || []).map(x => x.fileId)
  });
}

export async function setFavorites(db, request, me) {
  const p = await resolveProfile(db, request, me);
  const v = await input(request);
  const keys = [...new Set(Array.isArray(v.keys) ? v.keys : [])].slice(0, 300);
  if (!keys.length || !keys.every(k => typeof k === 'string' && (FILE_KEY.test(k) || SERIES_KEY.test(k))))
    return fail('Lista de favoritos inválida.', 400);
  if (v.value === false) {
    await db.batch(
      keys.map(k =>
        db.prepare('DELETE FROM profile_favorites WHERE profile_id=? AND item_key=?').bind(p.id, k)
      )
    );
    return json({ ok: true });
  }
  const { n } = await db
    .prepare('SELECT COUNT(*) AS n FROM profile_favorites WHERE profile_id=?')
    .bind(p.id)
    .first();
  if (Number(n) + keys.length > MAX_FAVORITES) return fail('Tu lista está llena.', 400);
  const t = now();
  await db.batch(
    keys.map(k =>
      db
        .prepare('INSERT OR IGNORE INTO profile_favorites(profile_id,item_key,created_at) VALUES(?,?,?)')
        .bind(p.id, k, t)
    )
  );
  return json({ ok: true });
}

export async function setWatched(db, request, me) {
  const p = await resolveProfile(db, request, me);
  const v = await input(request);
  const ids = [...new Set(Array.isArray(v.fileIds) ? v.fileIds : [])].slice(0, 300);
  if (!ids.length || !ids.every(k => typeof k === 'string' && FILE_KEY.test(k)))
    return fail('Lista de títulos inválida.', 400);
  const media = ids.map(k => 'gdrive-' + k);
  if (v.value === false) {
    await db.batch(
      media.map(m =>
        db.prepare('DELETE FROM profile_watched WHERE profile_id=? AND media_id=?').bind(p.id, m)
      )
    );
    return json({ ok: true });
  }
  const t = now();
  await db.batch([
    ...media.map(m =>
      db
        .prepare('INSERT OR IGNORE INTO profile_watched(profile_id,media_id,created_at) VALUES(?,?,?)')
        .bind(p.id, m, t)
    ),
    // Un título marcado como visto deja de aparecer en «Continuar viendo».
    ...media.map(m =>
      db.prepare('DELETE FROM profile_progress WHERE profile_id=? AND media_id=?').bind(p.id, m)
    )
  ]);
  return json({ ok: true });
}
