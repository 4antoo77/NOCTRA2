// Operación: estado de salud (Google Drive), alertas y copias de seguridad de D1 en R2.
import { now, json, fail, HttpError } from './util.js';
import { getDriveAccessToken } from './stream.js';

const BACKUP_PREFIX = 'backups/';
const BACKUP_KEEP = 30;
// Tablas incluidas en la copia (las que aún no existan se omiten). `sessions` y `attempts` no se respaldan.
const BACKUP_TABLES = [
  'users',
  'catalog',
  'catalog_hidden',
  'drive_files',
  'metadata_match',
  'episode_metadata',
  'title_suggestions',
  'watch_progress',
  'profiles',
  'profile_progress',
  'profile_favorites',
  'profile_watched',
  'profile_photos'
];

export async function ensureAppState(db) {
  await db
    .prepare(
      'CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)'
    )
    .run();
}
export async function getState(db, key) {
  await ensureAppState(db);
  const row = await db.prepare('SELECT value,updated_at FROM app_state WHERE key=?').bind(key).first();
  if (!row) return null;
  try {
    return { ...JSON.parse(row.value), updatedAt: row.updated_at };
  } catch {
    return null;
  }
}
export async function setState(db, key, value) {
  await ensureAppState(db);
  await db
    .prepare(
      'INSERT INTO app_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at'
    )
    .bind(key, JSON.stringify(value), now())
    .run();
}

export function driveConfigured(env) {
  return !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN);
}

// Comprueba que el refresh token de Google sigue funcionando (único punto de falla del streaming).
export async function checkDriveHealth(env) {
  if (!driveConfigured(env))
    return { configured: false, ok: false, error: 'Google Drive no está configurado.' };
  try {
    const token = await getDriveAccessToken(env);
    const r = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress),storageQuota(limit,usage)',
      {
        headers: { Authorization: 'Bearer ' + token }
      }
    );
    if (!r.ok) return { configured: true, ok: false, error: `Google Drive respondió ${r.status}.` };
    const about = await r.json().catch(() => ({}));
    const q = about.storageQuota || {};
    return { configured: true, ok: true, usage: Number(q.usage) || 0, limit: Number(q.limit) || 0 };
  } catch (e) {
    return {
      configured: true,
      ok: false,
      error: e instanceof HttpError ? e.message : 'No se pudo contactar con Google.'
    };
  }
}

// Envía un aviso a ALERT_WEBHOOK_URL (compatible con Discord, Slack, ntfy y similares) si está configurado.
export async function sendAlert(env, text) {
  console.error('[ALERT] ' + text);
  if (!env.ALERT_WEBHOOK_URL || !/^https:\/\//.test(env.ALERT_WEBHOOK_URL)) return false;
  try {
    const r = await fetch(env.ALERT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text, text })
    });
    return r.ok;
  } catch (e) {
    console.error('No se pudo enviar la alerta:', e);
    return false;
  }
}

// Ejecuta la comprobación, guarda el resultado y avisa solo cuando el estado cambia (sin spam).
export async function runHealthCheck(db, env) {
  const previous = await getState(db, 'drive_health');
  const result = { ...(await checkDriveHealth(env)), checkedAt: now() };
  await setState(db, 'drive_health', result);
  if (result.configured && !result.ok && (!previous || previous.ok !== false)) {
    await sendAlert(
      env,
      `ANTOO: Google Drive dejó de funcionar. ${result.error} Revisa GOOGLE_REFRESH_TOKEN.`
    );
  } else if (result.ok && previous && previous.ok === false) {
    await sendAlert(env, 'ANTOO: Google Drive volvió a funcionar.');
  }
  return result;
}

export async function healthReport(db, env, refresh = false) {
  const drive = refresh ? await runHealthCheck(db, env) : await getState(db, 'drive_health');
  const backup = await getState(db, 'last_backup');
  return json({
    drive: drive || { configured: driveConfigured(env), ok: null, error: 'Aún sin comprobar.' },
    backup: {
      configured: !!env.BACKUPS,
      last: backup,
      okAt: lastGoodBackup(backup)
    },
    alerts: !!env.ALERT_WEBHOOK_URL
  });
}

const backupKey = time => `${BACKUP_PREFIX}${time.toISOString().slice(0, 10)}.json`;
// Fecha de la última copia que salió bien, aunque después haya fallado alguna.
const lastGoodBackup = state => state?.okAt || (state?.ok ? state.updatedAt : 0);
// Una copia al día, desde las 07:00 UTC. Si falla o se salta, se vuelve a intentar a la hora siguiente.
export async function backupDue(db, env, time = new Date()) {
  if (!env.BACKUPS || time.getUTCHours() < 7) return false;
  const last = await getState(db, 'last_backup');
  return !(last?.ok && last.key === backupKey(time));
}
// Copia de seguridad en JSON de las tablas importantes a un bucket R2 (binding BACKUPS).
export async function backupDatabase(db, env) {
  if (!env.BACKUPS)
    throw new HttpError(503, 'Copias de seguridad sin configurar: falta el bucket R2 BACKUPS.');
  const data = { version: 1, createdAt: now(), tables: {} };
  let rows = 0;
  for (const table of BACKUP_TABLES) {
    try {
      const r = await db.prepare(`SELECT * FROM ${table}`).all();
      data.tables[table] = r.results || [];
      rows += data.tables[table].length;
    } catch {
      // La tabla aún no existe (se crea al usarse por primera vez).
    }
  }
  const key = backupKey(new Date());
  await env.BACKUPS.put(key, JSON.stringify(data), { httpMetadata: { contentType: 'application/json' } });
  // Conserva solo las últimas BACKUP_KEEP copias.
  const listed = await env.BACKUPS.list({ prefix: BACKUP_PREFIX });
  const old = (listed.objects || [])
    .map(o => o.key)
    .sort()
    .slice(0, -BACKUP_KEEP);
  if (old.length) await env.BACKUPS.delete(old);
  const info = { key, rows, tables: Object.keys(data.tables).length, ok: true, okAt: now() };
  await setState(db, 'last_backup', info);
  return info;
}
export async function runBackup(db, env) {
  const previous = await getState(db, 'last_backup');
  try {
    return await backupDatabase(db, env);
  } catch (e) {
    const message = e instanceof HttpError ? e.message : 'Error inesperado al crear la copia.';
    await setState(db, 'last_backup', {
      ok: false,
      error: message,
      key: previous?.key || '',
      okAt: lastGoodBackup(previous)
    });
    // Se avisa al empezar a fallar, no en cada intento.
    if (previous?.ok !== false) await sendAlert(env, 'ANTOO: falló la copia de seguridad diaria. ' + message);
    throw e;
  }
}
export async function backupEndpoint(db, env) {
  try {
    return json(await runBackup(db, env));
  } catch (e) {
    if (e instanceof HttpError) return fail(e.message, e.status);
    throw e;
  }
}
