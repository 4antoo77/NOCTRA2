import { now, DAY, json, fail, input } from './util.js';
import { resolveProfile } from './profiles.js';
import { metadataKey, metadataRows } from './catalog.js';
import { episodeNumbers } from './metadata.js';

export async function ensureWatchTables(db) {
  await db.batch([
    db.prepare(
      'CREATE TABLE IF NOT EXISTS watch_progress (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_id TEXT NOT NULL, position REAL NOT NULL DEFAULT 0, duration REAL NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,media_id))'
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS watch_events (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_id TEXT NOT NULL, event_type TEXT NOT NULL CHECK(event_type IN ('play','complete','error')), error_code TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)"
    ),
    db.prepare(
      'CREATE INDEX IF NOT EXISTS idx_watch_progress_updated ON watch_progress(user_id,updated_at DESC)'
    ),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_watch_events_created ON watch_events(created_at DESC)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_watch_events_user ON watch_events(user_id,created_at DESC)')
  ]);
}
export const validMediaId = s => typeof s === 'string' && /^gdrive-[A-Za-z0-9_-]{10,150}$/.test(s);
export async function watchProgress(db, req, me) {
  const profile = await resolveProfile(db, req, me);
  if (req.method === 'GET') {
    const rows = await db
      .prepare(
        'SELECT c.file_id AS fileId,p.position,p.duration,p.updated_at AS updated FROM profile_progress p JOIN catalog c ON c.id=p.media_id WHERE p.profile_id=? ORDER BY p.updated_at DESC LIMIT 100'
      )
      .bind(profile.id)
      .all();
    return json({ progress: (rows.results || []).map(x => ({ ...x, updated: Number(x.updated) * 1000 })) });
  }
  const v = await input(req),
    mediaId = v.mediaId,
    position = Number(v.position),
    duration = Number(v.duration);
  if (v.remove === true) {
    if (!validMediaId(mediaId)) return fail('Progreso de reproducción inválido.', 400);
    await db
      .prepare('DELETE FROM profile_progress WHERE profile_id=? AND media_id=?')
      .bind(profile.id, mediaId)
      .run();
    return json({ ok: true, removed: true });
  }
  if (
    !validMediaId(mediaId) ||
    !Number.isFinite(position) ||
    position < 0 ||
    position > 172800 ||
    !Number.isFinite(duration) ||
    duration < 0 ||
    duration > 172800
  )
    return fail('Progreso de reproducción inválido.', 400);
  const exists = await db.prepare('SELECT id FROM catalog WHERE id=?').bind(mediaId).first();
  if (!exists) return fail('Película inexistente.', 404);
  if (v.completed === true || (duration > 0 && position / duration >= 0.96)) {
    await db.batch([
      db.prepare('DELETE FROM profile_progress WHERE profile_id=? AND media_id=?').bind(profile.id, mediaId),
      db
        .prepare('INSERT OR IGNORE INTO profile_watched(profile_id,media_id,created_at) VALUES(?,?,?)')
        .bind(profile.id, mediaId, now())
    ]);
    return json({ ok: true, completed: true });
  }
  if (position < 1) return json({ ok: true });
  await db
    .prepare(
      'INSERT INTO profile_progress(profile_id,media_id,position,duration,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(profile_id,media_id) DO UPDATE SET position=excluded.position,duration=excluded.duration,updated_at=excluded.updated_at'
    )
    .bind(profile.id, mediaId, Math.round(position), Math.round(duration), now())
    .run();
  // Si vuelve a verlo desde cero, deja de figurar como «visto».
  await db
    .prepare('DELETE FROM profile_watched WHERE profile_id=? AND media_id=?')
    .bind(profile.id, mediaId)
    .run();
  return json({ ok: true });
}
export async function recordWatchEvent(db, req, me) {
  const v = await input(req),
    mediaId = v.mediaId,
    type = v.type;
  if (!validMediaId(mediaId) || !['play', 'complete', 'error'].includes(type))
    return fail('Evento de reproducción inválido.', 400);
  const exists = await db.prepare('SELECT id FROM catalog WHERE id=?').bind(mediaId).first();
  if (!exists) return fail('Película inexistente.', 404);
  const allowedErrors = ['PLAYBACK_START', 'MEDIA_DECODE', 'MEDIA_FORMAT', 'NETWORK', 'PLAYER_ERROR'];
  const errorCode =
    type === 'error' ? (allowedErrors.includes(v.errorCode) ? v.errorCode : 'PLAYER_ERROR') : '';
  const throttle = type === 'play' ? 600 : type === 'error' ? 60 : 0;
  if (throttle) {
    const prev = await db
      .prepare(
        'SELECT created_at FROM watch_events WHERE user_id=? AND media_id=? AND event_type=? AND error_code=? ORDER BY created_at DESC LIMIT 1'
      )
      .bind(me.id, mediaId, type, errorCode)
      .first();
    if (prev && now() - prev.created_at < throttle) return json({ ok: true, duplicate: true });
  }
  await db
    .prepare('INSERT INTO watch_events(user_id,media_id,event_type,error_code,created_at) VALUES(?,?,?,?,?)')
    .bind(me.id, mediaId, type, errorCode, now())
    .run();
  return json({ ok: true });
}
// Nombre legible: los episodios se muestran como «Serie · T1 E2» en vez de su nombre de archivo.
async function titleReader(db) {
  const series = new Map();
  for (const row of await metadataRows(db)) {
    if (!row.item_key.startsWith('tv:') || !['auto', 'manual'].includes(row.status)) continue;
    try {
      const title = JSON.parse(row.payload_json || '{}').title;
      if (title) series.set(row.item_key, title);
    } catch {
      // Ficha ilegible: se usa el nombre de la carpeta.
    }
  }
  return ({ title, seriesName, path }, { episode = false } = {}) => {
    if (!seriesName) return title;
    const name = series.get(metadataKey({ seriesName })) || seriesName,
      number = episode && episodeNumbers({ title, path });
    return number ? `${name} · T${number.season} E${number.episode}` : name;
  };
}
export async function adminActivity(db, req) {
  const days = Math.max(1, Math.min(90, Number(new URL(req.url).searchParams.get('days')) || 30)),
    since = now() - days * DAY;
  await db
    .prepare('DELETE FROM watch_events WHERE created_at<?')
    .bind(now() - 90 * DAY)
    .run();
  const [summary, recentErrors, topTitles, topUsers, nameOf] = await Promise.all([
    db
      .prepare(
        'SELECT event_type,COUNT(*) AS total,COUNT(DISTINCT user_id) AS users FROM watch_events WHERE created_at>=? GROUP BY event_type'
      )
      .bind(since)
      .all(),
    db
      .prepare(
        "SELECT e.created_at AS createdAt,u.username,c.title,c.series_name AS seriesName,c.path,e.error_code AS errorCode FROM watch_events e JOIN users u ON u.id=e.user_id JOIN catalog c ON c.id=e.media_id WHERE e.event_type='error' AND e.created_at>=? ORDER BY e.created_at DESC LIMIT 30"
      )
      .bind(since)
      .all(),
    db
      .prepare(
        "SELECT c.title,c.series_name AS seriesName,c.poster,COUNT(*) AS plays,COUNT(DISTINCT e.user_id) AS viewers FROM watch_events e JOIN catalog c ON c.id=e.media_id WHERE e.event_type='play' AND e.created_at>=? GROUP BY CASE WHEN c.series_name!='' THEN 'tv:'||LOWER(TRIM(c.series_name)) ELSE c.id END ORDER BY plays DESC LIMIT 10"
      )
      .bind(since)
      .all(),
    db
      .prepare(
        "SELECT u.username,COUNT(*) AS plays FROM watch_events e JOIN users u ON u.id=e.user_id WHERE e.event_type='play' AND e.created_at>=? GROUP BY u.id ORDER BY plays DESC LIMIT 10"
      )
      .bind(since)
      .all(),
    titleReader(db)
  ]);
  return json({
    days,
    summary: summary.results || [],
    recentErrors: (recentErrors.results || []).map(({ createdAt, username, errorCode, ...row }) => ({
      createdAt,
      username,
      errorCode,
      title: nameOf(row, { episode: true })
    })),
    topTitles: (topTitles.results || []).map(({ poster, plays, viewers, ...row }) => ({
      title: nameOf(row),
      type: row.seriesName ? 'tv' : 'movie',
      poster,
      plays,
      viewers
    })),
    topUsers: topUsers.results || []
  });
}
