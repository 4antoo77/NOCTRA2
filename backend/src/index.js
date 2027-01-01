// NOCTRA2 API — Cloudflare Worker + D1. Configura BOOTSTRAP_SECRET (una sola vez)
// y STREAM_SIGNING_KEY como secretos; nunca publiques tokens de Google en GitHub.
import {
  now,
  loginPassValid,
  passValid,
  userValid,
  timingSafeEqualStr,
  HttpError,
  safeDecodeParam,
  json,
  fail,
  input
} from './lib/util.js';
import {
  getUser,
  publicUser,
  checkOrigin,
  csrfBlocked,
  cors,
  login,
  logoutCookie,
  changePassword,
  setup
} from './lib/auth.js';
import { healthReport, runHealthCheck, runBackup, backupDue, backupEndpoint } from './lib/ops.js';
import { users, createUser, deleteUser, updateUser } from './lib/users.js';
import {
  ensureSuggestionTable,
  submitSuggestion,
  ownSuggestions,
  listSuggestions,
  updateSuggestion
} from './lib/suggestions.js';
import { ensureWatchTables, watchProgress, recordWatchEvent, adminActivity } from './lib/watch.js';
import {
  profilesIndex,
  createProfile,
  updateProfile,
  deleteProfile,
  setProfilePhoto,
  deleteProfilePhoto,
  profileData,
  setFavorites,
  setWatched
} from './lib/profiles.js';
import { metadataKey, getCatalog, saveCatalog } from './lib/catalog.js';
import {
  searchMetadata,
  metadataDetails,
  metadataStatus,
  metadataSweep,
  metadataReviewList,
  metadataAccept,
  metadataDismiss,
  metadataSaveManual,
  syncEpisodeMetadata,
  saveEpisodeMetadata,
  refreshBackdropMetadata,
  metadataRetry
} from './lib/metadata.js';
import {
  libraryReport,
  updateLibrary,
  previewLibrary,
  syncLibrary,
  hideTitle,
  autoSync
} from './lib/library.js';
import { signStream, getDriveAccessToken, playMedia } from './lib/stream.js';

export {
  loginPassValid,
  passValid,
  userValid,
  timingSafeEqualStr,
  cors,
  saveCatalog,
  metadataStatus,
  metadataKey,
  getDriveAccessToken,
  metadataSweep,
  metadataReviewList
};

// Trabajo de fondo cada 5 minutos. Las tareas pesadas van en turnos distintos para no juntarlas en una ejecución.
async function maintenance(db, env, time) {
  const turn = Math.floor(time.getUTCMinutes() / 5),
    t = now();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(t),
    db.prepare('DELETE FROM attempts WHERE window_start < ?').bind(t - 900)
  ]);
  // Una vez por hora comprueba Google Drive y avisa si el acceso dejó de funcionar.
  if (turn === 0) await runHealthCheck(db, env).catch(e => console.error('Health check:', e));
  if (turn === 6 && (await backupDue(db, env, time))) {
    await runBackup(db, env);
    return;
  }
  // Cada 15 minutos actualiza el catálogo, solo si el administrador encendió la actualización automática.
  const synced = turn % 3 === 2 ? await autoSync(db, env) : null;
  if (!env.TMDB_READ_ACCESS_TOKEN) return;
  // Después de leer Drive quedan menos peticiones para las fichas en esta misma ejecución.
  await metadataSweep(db, env, synced ? 2 : 5);
  await syncEpisodeMetadata(db, env, synced ? 1 : 2);
  if (!synced) await refreshBackdropMetadata(db, env, 3);
}
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url),
      path = url.pathname;
    if (request.method === 'OPTIONS') {
      if (!checkOrigin(request, env)) return fail('Origen no autorizado', 403);
      return new Response(null, { status: 204, headers: cors(request, env) });
    }
    if (!checkOrigin(request, env)) return fail('Origen no autorizado', 403);
    if (!env.DB) return fail('Base de datos sin configurar.', 503);
    try {
      let response;
      if (path === '/api/status' && request.method === 'GET') {
        const a = await env.DB.prepare("SELECT 1 FROM users WHERE role='admin'").first();
        response = json({
          ready: !!a,
          streamingReady: !!(
            env.GOOGLE_REFRESH_TOKEN &&
            env.GOOGLE_CLIENT_ID &&
            env.GOOGLE_CLIENT_SECRET &&
            env.STREAM_SIGNING_KEY
          )
        });
      } else if (path === '/api/setup' && request.method === 'POST')
        response = await setup(env.DB, request, env);
      else if (path === '/api/login' && request.method === 'POST')
        response = await login(env.DB, request, env);
      else if (path.startsWith('/api/media/') && ['GET', 'HEAD'].includes(request.method))
        response = await playMedia(
          request,
          env,
          env.DB,
          safeDecodeParam(path.slice('/api/media/'.length)),
          url
        );
      else {
        const me = await getUser(request, env.DB);
        if (!me) response = fail('Inicia sesión.', 401);
        else if (csrfBlocked(request, env, me)) response = fail('Origen no autorizado', 403);
        else if (path === '/api/me' && request.method === 'GET') response = json({ user: publicUser(me) });
        else if (path === '/api/me/password' && request.method === 'POST')
          response = await changePassword(env.DB, request, me);
        else if (path === '/api/logout' && request.method === 'POST') {
          await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(me.token_hash).run();
          response = json({ ok: true }, 200, me.viaCookie ? { 'Set-Cookie': logoutCookie(env) } : {});
        } else if (path === '/api/catalog' && request.method === 'GET') response = await getCatalog(env.DB);
        else if (path === '/api/suggestions' && request.method === 'GET') {
          await ensureSuggestionTable(env.DB);
          response = await ownSuggestions(env.DB, me);
        } else if (path === '/api/suggestions' && request.method === 'POST') {
          await ensureSuggestionTable(env.DB);
          response = await submitSuggestion(env.DB, request, me);
        } else if (path === '/api/watch/progress' && ['GET', 'POST'].includes(request.method)) {
          await ensureWatchTables(env.DB);
          response = await watchProgress(env.DB, request, me);
        } else if (path === '/api/profiles' && request.method === 'GET') {
          response = await profilesIndex(env.DB, me);
        } else if (path === '/api/profiles' && request.method === 'POST') {
          response = await createProfile(env.DB, request, me);
        } else if (/^\/api\/profiles\/\d+$/.test(path) && request.method === 'PATCH') {
          response = await updateProfile(env.DB, request, me, Number(path.split('/').pop()));
        } else if (/^\/api\/profiles\/\d+$/.test(path) && request.method === 'DELETE') {
          response = await deleteProfile(env.DB, me, Number(path.split('/').pop()));
        } else if (/^\/api\/profiles\/\d+\/photo$/.test(path) && request.method === 'PUT') {
          response = await setProfilePhoto(env.DB, request, me, Number(path.split('/')[3]));
        } else if (/^\/api\/profiles\/\d+\/photo$/.test(path) && request.method === 'DELETE') {
          response = await deleteProfilePhoto(env.DB, me, Number(path.split('/')[3]));
        } else if (path === '/api/profile/data' && request.method === 'GET') {
          response = await profileData(env.DB, request, me);
        } else if (path === '/api/profile/favorites' && request.method === 'POST') {
          response = await setFavorites(env.DB, request, me);
        } else if (path === '/api/profile/watched' && request.method === 'POST') {
          response = await setWatched(env.DB, request, me);
        } else if (path === '/api/watch/event' && request.method === 'POST') {
          await ensureWatchTables(env.DB);
          response = await recordWatchEvent(env.DB, request, me);
        } else if (path.startsWith('/api/play/') && request.method === 'POST')
          response = await signStream(env.DB, env, safeDecodeParam(path.slice('/api/play/'.length)), url, me);
        else if (me.role !== 'admin') response = fail('Solo para el administrador.', 403);
        else if (path === '/api/admin/suggestions' && request.method === 'GET') {
          await ensureSuggestionTable(env.DB);
          response = await listSuggestions(env.DB);
        } else if (/^\/api\/admin\/suggestions\/\d+$/.test(path) && request.method === 'PATCH') {
          await ensureSuggestionTable(env.DB);
          response = await updateSuggestion(env.DB, request, Number(path.split('/').pop()));
        } else if (path === '/api/admin/health' && request.method === 'GET') {
          response = await healthReport(env.DB, env, url.searchParams.get('refresh') === '1');
        } else if (path === '/api/admin/backup' && request.method === 'POST') {
          response = await backupEndpoint(env.DB, env);
        } else if (path === '/api/admin/activity' && request.method === 'GET') {
          await ensureWatchTables(env.DB);
          response = await adminActivity(env.DB, request);
        } else if (path === '/api/admin/library' && request.method === 'GET')
          response = await libraryReport(env.DB, env);
        else if (path === '/api/admin/library' && request.method === 'PATCH')
          response = await updateLibrary(env.DB, env, request);
        else if (path === '/api/admin/library/check' && request.method === 'POST')
          response = json(await previewLibrary(env.DB, env));
        else if (path === '/api/admin/library/sync' && request.method === 'POST') {
          const { confirm } = await input(request);
          response = json(
            await syncLibrary(env.DB, env, { confirm: Number.isInteger(confirm) ? confirm : 0 })
          );
        } else if (path === '/api/admin/library/hide' && request.method === 'POST')
          response = await hideTitle(env.DB, request);
        else if (path === '/api/admin/metadata/search' && request.method === 'GET')
          response = await searchMetadata(request, env);
        else if (path === '/api/admin/metadata/details' && request.method === 'GET')
          response = await metadataDetails(request, env);
        else if (path === '/api/admin/users' && request.method === 'GET') response = await users(env.DB);
        else if (path === '/api/admin/users' && request.method === 'POST')
          response = await createUser(env.DB, request);
        else if (/^\/api\/admin\/users\/\d+$/.test(path) && request.method === 'DELETE')
          response = await deleteUser(env.DB, me, Number(path.split('/').pop()));
        else if (/^\/api\/admin\/users\/\d+$/.test(path) && request.method === 'PATCH')
          response = await updateUser(env.DB, request, me, Number(path.split('/').pop()));
        else if (path === '/api/admin/metadata/status' && request.method === 'GET')
          response = json(await metadataStatus(env.DB, env));
        else if (path === '/api/admin/metadata/sync' && request.method === 'POST') {
          const summary = await metadataSweep(env.DB, env, 5);
          const episodes = await syncEpisodeMetadata(env.DB, env, 1);
          const backdrops = await refreshBackdropMetadata(env.DB, env, 2);
          response = json({ ...summary, episodes, backdrops });
        } else if (path === '/api/admin/metadata/item' && request.method === 'PATCH') {
          response = await metadataSaveManual(env.DB, request);
          if (response.ok && env.TMDB_READ_ACCESS_TOKEN)
            ctx.waitUntil(
              (async () => {
                await syncEpisodeMetadata(env.DB, env, 1);
                await refreshBackdropMetadata(env.DB, env, 1);
              })().catch(e => console.error('Episode metadata after manual match:', e))
            );
        } else if (path === '/api/admin/metadata/episode' && request.method === 'PATCH')
          response = await saveEpisodeMetadata(env.DB, request);
        else if (path === '/api/admin/metadata/retry' && request.method === 'POST')
          response = await metadataRetry(env.DB, request);
        else if (path === '/api/admin/metadata/review' && request.method === 'GET')
          response = await metadataReviewList(env.DB);
        else if (path === '/api/admin/metadata/accept' && request.method === 'POST') {
          response = await metadataAccept(env.DB, env, request);
          if (response.ok && env.TMDB_READ_ACCESS_TOKEN)
            ctx.waitUntil(
              (async () => {
                await syncEpisodeMetadata(env.DB, env, 1);
                await refreshBackdropMetadata(env.DB, env, 1);
              })().catch(e => console.error('Episode metadata after accept:', e))
            );
        } else if (path === '/api/admin/metadata/dismiss' && request.method === 'POST')
          response = await metadataDismiss(env.DB, request);
        else if (path === '/api/admin/catalog' && request.method === 'PUT') {
          response = await saveCatalog(env.DB, request);
          if (response.ok && env.TMDB_READ_ACCESS_TOKEN)
            ctx.waitUntil(
              (async () => {
                await metadataSweep(env.DB, env, 4);
                await syncEpisodeMetadata(env.DB, env, 1);
                await refreshBackdropMetadata(env.DB, env, 2);
              })().catch(e => console.error('TMDB sweep:', e))
            );
        } else response = fail('Ruta no encontrada', 404);
      }
      const headers = new Headers(response.headers);
      for (const [k, v] of Object.entries(cors(request, env))) headers.set(k, v);
      return new Response(response.body, { status: response.status, headers });
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status, cors(request, env));
      console.error('NOCTRA2 request error at ' + path + ':', e);
      return json({ error: 'No se pudo completar la solicitud.' }, 500, cors(request, env));
    }
  },
  async scheduled(event, env, ctx) {
    if (!env.DB) return;
    ctx.waitUntil(
      maintenance(env.DB, env, new Date(event.scheduledTime || Date.now())).catch(e =>
        console.error('Scheduled maintenance:', e)
      )
    );
  }
};
