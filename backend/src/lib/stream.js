import { enc, now, b64url, timingSafeEqualStr, HttpError, json, fail } from './util.js';
import { hiddenKeys, metadataKey } from './catalog.js';

export async function hmac(env, s) {
  const k = await crypto.subtle.importKey(
    'raw',
    enc.encode(env.STREAM_SIGNING_KEY),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(s))));
}
export async function signStream(db, env, id, url, me) {
  if (
    !env.GOOGLE_CLIENT_ID ||
    !env.GOOGLE_CLIENT_SECRET ||
    !env.GOOGLE_REFRESH_TOKEN ||
    !env.STREAM_SIGNING_KEY
  )
    return fail('El administrador aún no ha configurado la reproducción privada.', 503);
  const m = await db
    .prepare('SELECT file_id AS fileId,series_name AS seriesName FROM catalog WHERE id=?')
    .bind(id)
    .first();
  // Un título oculto solo lo puede abrir el administrador.
  if (!m || (me?.role !== 'admin' && (await hiddenKeys(db)).has(metadataKey(m))))
    return fail('Película no encontrada', 404);
  const expires = now() + 4 * 3600;
  const signature = await hmac(env, `${id}:${expires}`);
  return json({
    url: `${url.origin}/api/media/${encodeURIComponent(id)}?expires=${expires}&signature=${signature}`,
    expiresAt: expires
  });
}
export let cachedDriveToken = { accessToken: '', expiresAt: 0, key: '' };
export let pendingDriveToken = null;
// Google puede anular el acceso antes de tiempo: al recibir un 401 se olvida y se pide otro.
export function resetDriveToken() {
  cachedDriveToken = { accessToken: '', expiresAt: 0, key: '' };
}
export async function getDriveAccessToken(env) {
  const cacheKey = env.GOOGLE_CLIENT_ID + ':' + env.GOOGLE_REFRESH_TOKEN.slice(-12);
  if (
    cachedDriveToken.accessToken &&
    cachedDriveToken.key === cacheKey &&
    cachedDriveToken.expiresAt > now() + 60
  ) {
    return cachedDriveToken.accessToken;
  }
  if (pendingDriveToken) return pendingDriveToken;
  pendingDriveToken = (async () => {
    const body = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: env.GOOGLE_REFRESH_TOKEN,
      grant_type: 'refresh_token'
    });
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });
    if (!r.ok) throw new HttpError(502, 'No se pudo renovar el acceso privado a Google Drive.');
    const t = await r.json();
    if (!t.access_token) throw new HttpError(502, 'Google no autorizó el acceso.');
    const ttl = Math.max(120, Math.min(3600, Number(t.expires_in) || 3500));
    cachedDriveToken = { accessToken: t.access_token, expiresAt: now() + ttl, key: cacheKey };
    return t.access_token;
  })().finally(() => {
    pendingDriveToken = null;
  });
  return pendingDriveToken;
}
// Traduce los errores de Google Drive a mensajes claros (con `code` para que la interfaz los muestre).
export async function driveError(upstream) {
  let reason = '';
  try {
    const body = await upstream.json();
    reason = body?.error?.errors?.[0]?.reason || body?.error?.status || '';
  } catch {
    // Sin cuerpo JSON legible.
  }
  const quota = /quota|ratelimit|dailylimit/i.test(reason);
  if (upstream.status === 404)
    return fail('El archivo ya no está disponible en Google Drive.', 404, { code: 'DRIVE_NOT_FOUND' });
  if (quota || upstream.status === 429)
    return fail(
      'Google Drive alcanzó su límite de descargas para este archivo. Inténtalo de nuevo en unas horas.',
      429,
      { code: 'DRIVE_QUOTA' }
    );
  if (upstream.status === 403)
    return fail('Google Drive no permite leer este archivo. Avisa al administrador.', 403, {
      code: 'DRIVE_FORBIDDEN'
    });
  return fail(`Google Drive no pudo enviar este archivo (${upstream.status}).`, 502, { code: 'DRIVE_ERROR' });
}
export async function playMedia(req, env, db, id, url) {
  if (
    !env.GOOGLE_CLIENT_ID ||
    !env.GOOGLE_CLIENT_SECRET ||
    !env.GOOGLE_REFRESH_TOKEN ||
    !env.STREAM_SIGNING_KEY
  )
    return fail('Servidor de reproducción no configurado.', 503);
  const exp = Number(url.searchParams.get('expires'));
  const sig = url.searchParams.get('signature') || '';
  if (!Number.isInteger(exp) || exp < now() || exp > now() + 4 * 3600 + 60 || sig.length < 40)
    return fail('Enlace de reproducción no válido o caducado.', 403);
  const expected = await hmac(env, `${id}:${exp}`);
  if (!timingSafeEqualStr(expected, sig)) return fail('Firma inválida.', 403);
  const m = await db.prepare('SELECT file_id FROM catalog WHERE id=?').bind(id).first();
  if (!m) return fail('Película inexistente.', 404);
  let accessToken;
  try {
    accessToken = await getDriveAccessToken(env);
  } catch (e) {
    console.error('[ALERT] No se pudo obtener el acceso a Google Drive:', e?.message);
    return fail(
      'La reproducción no está disponible por un problema de acceso con Google Drive. Avisa al administrador.',
      503,
      {
        code: 'DRIVE_AUTH'
      }
    );
  }
  const mediaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(m.file_id)}?alt=media`;
  const range = req.headers.get('Range');
  const fetchUpstream = tok => {
    const gh = new Headers({ Authorization: 'Bearer ' + tok });
    if (range) gh.set('Range', range);
    return fetch(mediaUrl, { headers: gh, method: req.method });
  };
  let upstream = await fetchUpstream(accessToken);
  if (upstream.status === 401) {
    resetDriveToken();
    accessToken = await getDriveAccessToken(env);
    upstream = await fetchUpstream(accessToken);
  }
  if (!upstream.ok && upstream.status !== 206) return driveError(upstream);
  const outgoing = new Headers({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    Vary: 'Origin',
    'Access-Control-Allow-Origin': env.PAGES_ORIGIN,
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag'
  });
  for (const h of ['content-length', 'content-range', 'content-type', 'accept-ranges', 'etag']) {
    const v = upstream.headers.get(h);
    if (v) outgoing.set(h, v);
  }
  outgoing.set('Content-Disposition', 'inline');
  return new Response(req.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers: outgoing
  });
}
