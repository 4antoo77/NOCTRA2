import { enc, now, b64url, timingSafeEqualStr, HttpError, json, fail } from './util.js';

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
export async function signStream(db, env, id, url) {
  if (
    !env.GOOGLE_CLIENT_ID ||
    !env.GOOGLE_CLIENT_SECRET ||
    !env.GOOGLE_REFRESH_TOKEN ||
    !env.STREAM_SIGNING_KEY
  )
    return fail('El administrador aún no ha configurado la reproducción privada.', 503);
  const m = await db.prepare('SELECT id FROM catalog WHERE id=?').bind(id).first();
  if (!m) return fail('Película no encontrada', 404);
  const expires = now() + 4 * 3600;
  const signature = await hmac(env, `${id}:${expires}`);
  return json({
    url: `${url.origin}/api/media/${encodeURIComponent(id)}?expires=${expires}&signature=${signature}`,
    expiresAt: expires
  });
}
export let cachedDriveToken = { accessToken: '', expiresAt: 0, key: '' };
export let pendingDriveToken = null;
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
  let accessToken = await getDriveAccessToken(env);
  const mediaUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(m.file_id)}?alt=media`;
  const range = req.headers.get('Range');
  const fetchUpstream = tok => {
    const gh = new Headers({ Authorization: 'Bearer ' + tok });
    if (range) gh.set('Range', range);
    return fetch(mediaUrl, { headers: gh, method: req.method });
  };
  let upstream = await fetchUpstream(accessToken);
  if (upstream.status === 401) {
    cachedDriveToken = { accessToken: '', expiresAt: 0, key: '' };
    accessToken = await getDriveAccessToken(env);
    upstream = await fetchUpstream(accessToken);
  }
  if (!upstream.ok && upstream.status !== 206)
    return fail(
      `Google Drive no pudo enviar este archivo (${upstream.status}).`,
      upstream.status === 403 ? 403 : 502
    );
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
