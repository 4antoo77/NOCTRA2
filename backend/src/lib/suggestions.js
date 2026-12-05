import { now, DAY, json, fail, input } from './util.js';

export async function ensureSuggestionTable(db) {
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS title_suggestions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, media_type TEXT NOT NULL CHECK(media_type IN ('movie','tv')), year TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','added','declined')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"
    )
    .run();
  await db
    .prepare(
      'CREATE INDEX IF NOT EXISTS idx_title_suggestions_status_created ON title_suggestions(status,created_at DESC)'
    )
    .run();
  await db
    .prepare(
      'CREATE INDEX IF NOT EXISTS idx_title_suggestions_user_created ON title_suggestions(user_id,created_at DESC)'
    )
    .run();
}
export async function submitSuggestion(db, req, me) {
  const v = await input(req),
    title = String(v.title || '').trim(),
    type = String(v.type || ''),
    year = String(v.year || '').trim(),
    note = String(v.note || '').trim();
  if (title.length < 2 || title.length > 120)
    return fail('El título debe tener entre 2 y 120 caracteres.', 400);
  if (!['movie', 'tv'].includes(type)) return fail('Selecciona película o serie.', 400);
  if (year && !/^\d{4}$/.test(year)) return fail('El año debe tener cuatro dígitos.', 400);
  if (note.length > 500) return fail('La nota puede tener máximo 500 caracteres.', 400);
  const recent = await db
    .prepare('SELECT COUNT(*) AS total FROM title_suggestions WHERE user_id=? AND created_at>?')
    .bind(me.id, now() - DAY)
    .first();
  if (Number(recent?.total || 0) >= 10) return fail('Puedes enviar hasta 10 sugerencias cada 24 horas.', 429);
  const result = await db
    .prepare(
      "INSERT INTO title_suggestions(user_id,title,media_type,year,note,status,created_at,updated_at) VALUES(?,?,?,?,?,'pending',?,?)"
    )
    .bind(me.id, title, type, year, note, now(), now())
    .run();
  return json({ ok: true, id: result.meta?.last_row_id || null }, 201);
}
export async function ownSuggestions(db, me) {
  const rows = await db
    .prepare(
      'SELECT id,title,media_type AS type,year,note,status,created_at AS createdAt FROM title_suggestions WHERE user_id=? ORDER BY created_at DESC LIMIT 50'
    )
    .bind(me.id)
    .all();
  return json({ suggestions: rows.results || [] });
}
export async function listSuggestions(db) {
  const rows = await db
    .prepare(
      "SELECT s.id,s.title,s.media_type AS type,s.year,s.note,s.status,s.created_at AS createdAt,u.username FROM title_suggestions s JOIN users u ON u.id=s.user_id ORDER BY CASE s.status WHEN 'pending' THEN 0 WHEN 'added' THEN 1 ELSE 2 END,s.created_at DESC LIMIT 500"
    )
    .all();
  return json({ suggestions: rows.results || [] });
}
export async function updateSuggestion(db, req, id) {
  const v = await input(req),
    status = String(v.status || '');
  if (!Number.isInteger(id) || id < 1 || !['pending', 'added', 'declined'].includes(status))
    return fail('Estado de sugerencia inválido.', 400);
  const result = await db
    .prepare('UPDATE title_suggestions SET status=?,updated_at=? WHERE id=?')
    .bind(status, now(), id)
    .run();
  if (!result.meta?.changes) return fail('La sugerencia no existe.', 404);
  return json({ ok: true });
}
