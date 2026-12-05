export const enc = new TextEncoder();
export const dec = new TextDecoder();
export const now = () => Math.floor(Date.now() / 1000);
export const DAY = 86400;
export const makeToken = () => {
  const a = crypto.getRandomValues(new Uint8Array(32));
  return b64url(a);
};
export const b64url = data =>
  btoa(String.fromCharCode(...data))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const hex = data => [...new Uint8Array(data)].map(x => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
export function loginPassValid(p) {
  return typeof p === 'string' && p.length >= 4 && p.length <= 128;
}
export function passValid(p) {
  return typeof p === 'string' && p.length >= 8 && p.length <= 128;
}
export function userValid(u) {
  return typeof u === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{2,31}$/.test(u);
}
export function timingSafeEqualStr(a, b) {
  const sa = String(a ?? ''),
    sb = String(b ?? '');
  const len = Math.max(sa.length, sb.length);
  let diff = sa.length ^ sb.length;
  for (let i = 0; i < len; i++) diff |= (sa.charCodeAt(i) || 0) ^ (sb.charCodeAt(i) || 0);
  return diff === 0;
}
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function safeDecodeParam(raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, 'Parámetro de ruta inválido.');
  }
}
export async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations: 100000, hash: 'SHA-256' },
    key,
    256
  );
  return hex(bits);
}
export async function createPassword(p) {
  const salt = makeToken();
  return { salt, hash: await hashPassword(p, salt) };
}
export async function verifyPassword(p, u) {
  const computed = await hashPassword(p, u?.salt || 'unmatched-password-salt');
  const actual = u?.password_hash || '0'.repeat(64);
  return timingSafeEqualStr(computed, actual) && !!u;
}
export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers
    }
  });
export const fail = (s, code = 400, extra = {}) => json({ error: s, ...extra }, code);
export const SESSION_COOKIE = 'antoo_session';
export function parseCookies(header) {
  const out = Object.create(null);
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
// Cookie de sesión: HttpOnly (JavaScript no puede leerla, así un XSS no roba la sesión).
export function sessionCookie(token, maxAge, env = {}) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    'Secure',
    'SameSite=Lax'
  ];
  if (env.COOKIE_DOMAIN) parts.push(`Domain=${env.COOKIE_DOMAIN}`);
  return parts.join('; ');
}
export async function input(req) {
  const l = Number(req.headers.get('content-length') || 0);
  if (l > 1e6) throw new HttpError(413, 'Solicitud demasiado grande');
  const s = await req.text();
  if (s.length > 1e6) throw new HttpError(413, 'Solicitud demasiado grande');
  if (!s) return {};
  try {
    const parsed = JSON.parse(s);
    if (parsed === null || typeof parsed !== 'object') throw new HttpError(400, 'Formato JSON inválido.');
    return parsed;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'Formato JSON inválido.');
  }
}
