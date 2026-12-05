import { now, json, fail, input } from './util.js';
import {
  metadataKey,
  METADATA_MATCH_VERSION,
  staleMetadataReview,
  metadataTable,
  metadataRows
} from './catalog.js';
import { parseMediaName, normTitle, rankCandidates, decideMatch, topSuggestions } from '../titles.js';

// TMDB metadata lookup: admin-only, token stays in Worker secrets.
export const TMDB_IMAGE = 'https://image.tmdb.org/t/p/w500';
export const TMDB_BACKDROP = 'https://image.tmdb.org/t/p/original';
export const TMDB_STILL = 'https://image.tmdb.org/t/p/w780';
export const safeTmdbBackdrop = p =>
  typeof p === 'string' && /^\/[A-Za-z0-9_.-]{4,250}$/.test(p) ? TMDB_BACKDROP + p : '';
export const TMDB_GENRES = {
  Action: 'Acción',
  Adventure: 'Acción',
  Animation: 'Animación',
  Comedy: 'Comedia',
  Crime: 'Suspenso',
  Documentary: 'Documental',
  Drama: 'Drama',
  Family: 'Animación',
  Fantasy: 'Ciencia ficción',
  History: 'Drama',
  Horror: 'Terror',
  Music: 'Otros',
  Mystery: 'Suspenso',
  Romance: 'Drama',
  'Science Fiction': 'Ciencia ficción',
  'Sci-Fi & Fantasy': 'Ciencia ficción',
  Thriller: 'Suspenso',
  War: 'Acción',
  Western: 'Acción',
  Kids: 'Animación'
};
// TMDB returns localized genre labels when language=es-ES.
Object.assign(TMDB_GENRES, {
  Acción: 'Acción',
  Aventura: 'Acción',
  Animación: 'Animación',
  Comedia: 'Comedia',
  Crimen: 'Suspenso',
  Documental: 'Documental',
  Drama: 'Drama',
  Familia: 'Animación',
  Fantasía: 'Ciencia ficción',
  Historia: 'Drama',
  Terror: 'Terror',
  Música: 'Otros',
  Misterio: 'Suspenso',
  Romance: 'Drama',
  'Ciencia ficción': 'Ciencia ficción',
  Suspense: 'Suspenso',
  Thriller: 'Suspenso',
  Bélica: 'Acción',
  Western: 'Acción',
  Kids: 'Animación',
  'Sci-Fi & Fantasy': 'Ciencia ficción'
});
export const safeTmdbImage = p =>
  typeof p === 'string' && /^\/[A-Za-z0-9_.-]{4,250}$/.test(p) ? TMDB_IMAGE + p : '';
export async function tmdbGet(env, endpoint, params = {}) {
  const apiToken = env.TMDB_READ_ACCESS_TOKEN;
  if (!apiToken)
    return fail(
      'Configura TMDB_READ_ACCESS_TOKEN como secreto del Worker para usar la búsqueda automática.',
      503
    );
  const url = new URL('https://api.themoviedb.org/3/' + endpoint);
  url.searchParams.set('language', 'es-ES');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  let response;
  try {
    response = await fetch(url.toString(), {
      headers: { Authorization: 'Bearer ' + apiToken, Accept: 'application/json' },
      signal: AbortSignal.timeout(9000)
    });
  } catch {
    return fail('No se pudo conectar con TMDB.', 502);
  }
  if (!response.ok) return fail('TMDB no respondió correctamente (' + response.status + ').', 502);
  return response.json();
}
export async function searchMetadata(req, env) {
  const url = new URL(req.url),
    raw = (url.searchParams.get('q') || '').trim(),
    type = url.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
  if (raw.length < 2 || raw.length > 180) return fail('Escribe un título o pega un enlace de TMDB.', 400);
  const direct =
    /^(?:https?:\/\/(?:www\.)?themoviedb\.org\/(?:es(?:-[A-Z]{2})?\/)?(?:movie|tv)\/)?(\d{1,12})(?:[-/?#].*)?$/i.exec(
      raw
    );
  if (direct) {
    const id = Number(direct[1]);
    if (!Number.isSafeInteger(id) || id <= 0) return fail('ID incorrecto.', 400);
    const info = await tmdbGet(env, type + '/' + id);
    if (info instanceof Response) return info;
    return json({
      results: [
        {
          id: info.id,
          title: (type === 'tv' ? info.name : info.title) || '',
          year: ((type === 'tv' ? info.first_air_date : info.release_date) || '').slice(0, 4),
          description: info.overview || '',
          poster: safeTmdbImage(info.poster_path),
          rating: Math.round((Number(info.vote_average) || 0) * 10) / 10,
          type
        }
      ]
    });
  }
  // Misma detección que el barrido automático: nombre limpio, varias consultas y puntuación difusa.
  const parsed = parseMediaName(raw, { series: type === 'tv' });
  const found = await tmdbCandidates(env, type, parsed, { exhaustive: true });
  if (found instanceof Response) return found;
  return json({
    parsed: { name: parsed.name, year: parsed.year },
    results: found.ranked.slice(0, 24).map(c => ({
      id: c.id,
      title: (type === 'tv' ? c.item.name : c.item.title) || '',
      year: c.release,
      description: c.item.overview || '',
      poster: safeTmdbImage(c.item.poster_path),
      rating: Math.round((Number(c.item.vote_average) || 0) * 10) / 10,
      type,
      match: Math.round(Math.min(1, Math.max(0, c.sim)) * 100)
    }))
  });
}
export async function metadataDetails(req, env) {
  const url = new URL(req.url),
    type = url.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
  const id = Number(url.searchParams.get('id'));
  if (!Number.isSafeInteger(id) || id <= 0) return fail('ID de TMDB inválido.', 400);
  const r = await tmdbGet(env, type + '/' + id);
  if (r instanceof Response) return r;
  return json({
    metadata: {
      title: (type === 'tv' ? r.name : r.title) || '',
      year: ((type === 'tv' ? r.first_air_date : r.release_date) || '').slice(0, 4),
      description: String(r.overview || '').slice(0, 750),
      poster: safeTmdbImage(r.poster_path),
      backdrop: safeTmdbBackdrop(r.backdrop_path),
      genre: TMDB_GENRES[r.genres?.[0]?.name] || 'Otros',
      duration: Number(type === 'tv' ? r.episode_run_time?.[0] : r.runtime) || 0,
      rating: Math.round(Number(r.vote_average || 0) * 10) / 10,
      tmdbId: r.id,
      type
    }
  });
}
// Backfill TMDB metadata in small durable batches, without per-movie admin clicks.
export const METADATA_TV_ALIASES = new Map([
  ['invencible', ['invincible']],
  ['invincible', ['invencible']]
]);
// Busca en TMDB con varias variantes del nombre y en español + inglés a la vez.
// Devuelve los candidatos ordenados y, si es seguro, la decisión de coincidencia.
export async function tmdbCandidates(env, type, parsed, { exhaustive = false } = {}) {
  const pool = new Map();
  let ok = 0,
    failed = 0,
    firstRelevantId = null,
    lastError = null;
  const yearKey = type === 'tv' ? 'first_air_date_year' : 'year';
  const run = async (query, language, extra = {}) => {
    const r = await tmdbGet(env, 'search/' + type, {
      query,
      language,
      include_adult: 'false',
      page: 1,
      ...extra
    });
    if (r instanceof Response) {
      failed++;
      lastError = r;
      return null;
    }
    ok++;
    for (const x of r.results || []) {
      if (x.adult || !Number.isSafeInteger(Number(x.id))) continue;
      const names = [type === 'tv' ? x.name : x.title, type === 'tv' ? x.original_name : x.original_title];
      const e = pool.get(x.id);
      if (!e) pool.set(x.id, { item: x, names, lang: language });
      else {
        e.names.push(...names);
        if (language === 'es-ES' && e.lang !== 'es-ES') {
          e.item = x;
          e.lang = language;
        }
      }
    }
    return r;
  };
  if (type === 'tv') {
    for (const alias of METADATA_TV_ALIASES.get(normTitle(parsed.name)) || []) {
      if (!parsed.queries.some(q => q.norm === normTitle(alias)))
        parsed.queries.push({ q: alias, norm: normTitle(alias), weight: 1 });
    }
  }
  const evaluate = () => {
    const ranked = rankCandidates(parsed, type, [...pool.values()]);
    return {
      ranked,
      decision: decideMatch(parsed, ranked, { yearFiltered: !!parsed.year, firstRelevantId })
    };
  };
  const q0 = parsed.queries[0].q;
  if (parsed.year) {
    const [es] = await Promise.all([
      run(q0, 'es-ES', { [yearKey]: parsed.year }),
      run(q0, 'en-US', { [yearKey]: parsed.year }),
      run(q0, 'es-ES')
    ]);
    firstRelevantId = es?.results?.[0]?.id ?? null;
  } else await Promise.all([run(q0, 'es-ES'), run(q0, 'en-US')]);
  let result = evaluate();
  if (exhaustive || !result.decision.match) {
    // Variantes: sin subtítulo, título alternativo entre paréntesis, con el año como parte del nombre…
    const extras = parsed.queries.slice(1, exhaustive ? 4 : 3);
    for (const q of extras) await Promise.all([run(q.q, 'es-ES'), run(q.q, 'en-US')]);
    if (extras.length) result = evaluate();
  }
  if (!ok) return lastError || fail('TMDB no respondió.', 502);
  return { ...result, calls: ok + failed };
}
export function metadataPayloadFromTmdb(r, type) {
  const name = type === 'tv' ? r.name : r.title;
  return {
    title: String(name || '').slice(0, 150),
    genre: TMDB_GENRES[r.genres?.[0]?.name] || 'Otros',
    year: ((type === 'tv' ? r.first_air_date : r.release_date) || '').slice(0, 4),
    description: String(r.overview || '').slice(0, 750),
    poster: safeTmdbImage(r.poster_path),
    backdrop: safeTmdbBackdrop(r.backdrop_path),
    rating: Math.round((Number(r.vote_average) || 0) * 10) / 10,
    duration: Number(type === 'tv' ? r.episode_run_time?.[0] : r.runtime) || 0
  };
}
export function metadataTargets(rows) {
  const map = new Map();
  for (const x of rows) {
    const key = metadataKey(x);
    if (!map.has(key))
      map.set(key, {
        key,
        type: x.seriesName ? 'tv' : 'movie',
        name: x.seriesName || x.title,
        year: x.year || '',
        path: x.path || '',
        fileId: x.fileId,
        seriesName: x.seriesName
      });
  }
  return [...map.values()];
}
export async function metadataApply(db, target, payload) {
  const genre = payload.genre || 'Otros',
    year = payload.year || '',
    description = payload.description || '',
    poster = payload.poster || '';
  if (target.type === 'tv') {
    return db
      .prepare(
        'UPDATE catalog SET genre=?,year=?,description=?,poster=? WHERE LOWER(TRIM(series_name))=LOWER(TRIM(?))'
      )
      .bind(genre, year, description, poster, target.seriesName)
      .run();
  }
  return db
    .prepare(
      'UPDATE catalog SET title=?,genre=?,year=?,description=?,poster=? WHERE file_id=? AND series_name=?'
    )
    .bind(payload.title || target.name, genre, year, description, poster, target.fileId, '')
    .run();
}
export async function metadataStatus(db, env) {
  await metadataTable(db);
  const all =
    (
      await db
        .prepare('SELECT file_id AS fileId,series_name AS seriesName,title,year,path FROM catalog')
        .all()
    ).results || [];
  const statuses = await metadataRows(db),
    targets = metadataTargets(all);
  const counts = {
    total: targets.length,
    completed: 0,
    manual: 0,
    skipped: 0,
    review: 0,
    pending: 0,
    working: 0
  };
  const metadataMap = new Map(statuses.map(x => [x.item_key, x]));
  const currentTs = now();
  for (const item of targets) {
    const m = metadataMap.get(item.key);
    if (!m) {
      counts.pending++;
      continue;
    }
    if (m.status === 'auto') counts.completed++;
    else if (m.status === 'manual') counts.manual++;
    else if (m.status === 'skipped') counts.skipped++;
    else if (m.status === 'review' && !staleMetadataReview(m)) counts.review++;
    else if (staleMetadataReview(m)) counts.pending++;
    else if (
      (m.status === 'retry' && m.checked_at < currentTs - 600) ||
      (m.status === 'working' && m.checked_at < currentTs - 240)
    )
      counts.pending++;
    else if (m.status === 'retry' || m.status === 'working') counts.working++;
    else counts.pending++;
  }
  let backgroundsPending = 0;
  for (const x of targets) {
    const state = metadataMap.get(x.key);
    if (!state?.tmdb_id) continue;
    let payload = {};
    try {
      payload = JSON.parse(state.payload_json || '{}');
    } catch {}
    if (!payload.backdrop && !payload.backdropChecked) backgroundsPending++;
  }
  const episodeRows =
    (
      await db
        .prepare(
          "SELECT file_id AS fileId,series_name AS seriesName,title,path FROM catalog WHERE series_name!=''"
        )
        .all()
    ).results || [];
  const savedEps = new Map((await episodeMetadataRows(db)).map(x => [x.fileId, x]));
  let episodesPending = 0;
  for (const m of episodeRows) {
    const match = metadataMap.get(metadataKey(m)),
      saved = savedEps.get(m.fileId);
    if (match?.tmdb_id && episodeNumbers(m) && (!saved || !saved.episodeTitle)) episodesPending++;
  }
  return { configured: !!env.TMDB_READ_ACCESS_TOKEN, ...counts, backgroundsPending, episodesPending };
}
// Resumen compacto de un candidato de TMDB para mostrarlo en la cola de revisión.
export function metadataSuggestion(c, type) {
  return {
    id: c.id,
    title: String((type === 'tv' ? c.item.name : c.item.title) || '').slice(0, 150),
    year: c.release || '',
    poster: safeTmdbImage(c.item.poster_path),
    sim: Math.round(Math.min(1, Math.max(0, c.sim)) * 100),
    description: String(c.item.overview || '').slice(0, 160)
  };
}
export async function metadataSweep(db, env, limit = 5) {
  if (!env.TMDB_READ_ACCESS_TOKEN)
    return { configured: false, processed: 0, ...(await metadataStatus(db, env)) };
  await metadataTable(db);
  const all =
    (
      await db
        .prepare(
          'SELECT file_id AS fileId,series_name AS seriesName,title,year,path FROM catalog ORDER BY updated_at DESC'
        )
        .all()
    ).results || [];
  const statuses = new Map((await metadataRows(db)).map(x => [x.item_key, x]));
  const pending = metadataTargets(all).filter(item => {
    const row = statuses.get(item.key);
    if (!row) return true;
    if (staleMetadataReview(row)) return true;
    return (
      (row.status === 'retry' && row.checked_at < now() - 600) ||
      (row.status === 'working' && row.checked_at < now() - 240)
    );
  });
  let processed = 0,
    completed = 0,
    review = 0,
    errors = 0;
  for (const item of pending.slice(0, Math.max(1, Math.min(6, limit)))) {
    const claimed = await db
      .prepare(
        "INSERT INTO metadata_match(item_key,status,checked_at) VALUES(?,'working',?) ON CONFLICT(item_key) DO UPDATE SET status='working',checked_at=excluded.checked_at WHERE (metadata_match.status IN ('working','retry') AND metadata_match.checked_at < ?) OR metadata_match.status='review'"
      )
      .bind(item.key, now(), now() - 240)
      .run();
    if (!claimed.meta?.changes) continue;
    let state = 'review',
      payload = {},
      tmdbId = null;
    try {
      const parsed = parseMediaName(item.name, { series: item.type === 'tv', path: item.path });
      // El año del nombre manda; el del catálogo solo se usa si el nombre no trae ninguno.
      if (!parsed.year && /^(?:19|20)\d{2}$/.test(String(item.year || ''))) parsed.year = String(item.year);
      const found = await tmdbCandidates(env, item.type, parsed);
      if (found instanceof Response) throw Error('TMDB unavailable');
      const result = found.decision.match;
      if (result) {
        const data = await tmdbGet(env, item.type + '/' + result.id);
        if (data instanceof Response) throw Error('TMDB details unavailable');
        payload = metadataPayloadFromTmdb(data, item.type);
        tmdbId = data.id;
        // TMDB a veces no tiene sinopsis en español: se completa con la versión internacional.
        if (!payload.description) {
          const intl = await tmdbGet(env, item.type + '/' + result.id, { language: 'en-US' });
          if (!(intl instanceof Response)) payload.description = String(intl.overview || '').slice(0, 750);
        }
        payload.matchedBy = found.decision.reason;
        // Respect meaningful pre-existing editorial data. Automatic matching
        // fills missing fields; it doesn't silently replace custom artwork.
        const old =
          item.type === 'tv'
            ? await db
                .prepare(
                  'SELECT title,genre,year,description,poster FROM catalog WHERE series_name=? LIMIT 1'
                )
                .bind(item.seriesName)
                .first()
            : await db
                .prepare(
                  "SELECT title,genre,year,description,poster FROM catalog WHERE file_id=? AND series_name='' LIMIT 1"
                )
                .bind(item.fileId)
                .first();
        if (old) {
          if (old.genre && old.genre !== 'Otros') payload.genre = old.genre;
          if (old.year) payload.year = old.year;
          if (old.description) payload.description = old.description;
          if (old.poster) payload.poster = old.poster;
          if (item.type === 'movie' && (old.poster || old.description)) payload.title = old.title;
        }
        await metadataApply(db, item, payload);
        state = 'auto';
        completed++;
      } else {
        // Sin coincidencia segura: se guardan los mejores candidatos para elegir con un clic.
        const suggestions = topSuggestions(found.ranked, 5).map(c =>
          metadataSuggestion({ ...c, id: c.id, item: c.item }, item.type)
        );
        payload = { matchRev: METADATA_MATCH_VERSION, query: parsed.name, year: parsed.year, suggestions };
        review++;
      }
    } catch {
      state = 'retry';
      errors++;
    }
    await db
      .prepare(
        'UPDATE metadata_match SET status=?,tmdb_id=?,payload_json=?,checked_at=? WHERE item_key=? AND status=?'
      )
      .bind(state, tmdbId, JSON.stringify(payload), now(), item.key, 'working')
      .run();
    processed++;
  }
  return { ...(await metadataStatus(db, env)), processed, matched: completed, needsReview: review, errors };
}
// Cola de revisión: todos los títulos sin coincidencia segura, con sugerencias listas para aceptar.
export async function metadataReviewList(db) {
  await metadataTable(db);
  const [all, rows] = await Promise.all([
    db
      .prepare(
        'SELECT file_id AS fileId,series_name AS seriesName,title,year,path FROM catalog ORDER BY title'
      )
      .all()
      .then(r => r.results || []),
    metadataRows(db)
  ]);
  const byKey = new Map(rows.map(x => [x.item_key, x]));
  const counts = new Map();
  for (const x of all) counts.set(metadataKey(x), (counts.get(metadataKey(x)) || 0) + 1);
  const items = [];
  let searching = 0;
  for (const t of metadataTargets(all)) {
    const row = byKey.get(t.key);
    if (!row || ['working', 'retry'].includes(row.status) || staleMetadataReview(row)) {
      searching++;
      continue;
    }
    if (row.status !== 'review') continue;
    let payload = {};
    try {
      payload = JSON.parse(row.payload_json || '{}');
    } catch {}
    const parsed = parseMediaName(t.name, { series: t.type === 'tv', path: t.path });
    items.push({
      key: t.key,
      type: t.type,
      name: t.name,
      seriesName: t.seriesName || '',
      detected: parsed.display,
      query: payload.query || parsed.name,
      year: payload.year || parsed.year || '',
      files: counts.get(t.key) || 1,
      path: t.path || '',
      suggestions: Array.isArray(payload.suggestions) ? payload.suggestions.slice(0, 5) : []
    });
  }
  items.sort(
    (a, b) =>
      (b.suggestions[0]?.sim || 0) - (a.suggestions[0]?.sim || 0) || a.name.localeCompare(b.name, 'es')
  );
  return json({ items, searching });
}
// Acepta una ficha de TMDB para un título (un clic desde la cola de revisión o desde la búsqueda).
export async function metadataAccept(db, env, req) {
  const x = await input(req),
    itemKey = String(x.key || ''),
    tmdbId = Number(x.tmdbId);
  if (!/^(movie:[A-Za-z0-9_-]{10,150}|tv:.{1,180})$/.test(itemKey))
    return fail('Selecciona una película o serie válida.', 400);
  if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0) return fail('Ficha de TMDB inválida.', 400);
  await metadataTable(db);
  const isTv = itemKey.startsWith('tv:');
  const found = isTv
    ? await db
        .prepare(
          'SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE LOWER(TRIM(series_name))=LOWER(TRIM(?)) LIMIT 1'
        )
        .bind(String(x.seriesName || itemKey.slice(3)))
        .first()
    : await db
        .prepare(
          "SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE file_id=? AND series_name='' LIMIT 1"
        )
        .bind(itemKey.slice(6))
        .first();
  if (!found || metadataKey(found) !== itemKey) return fail('La película o serie ya no existe.', 404);
  const type = isTv ? 'tv' : 'movie';
  const data = await tmdbGet(env, type + '/' + tmdbId);
  if (data instanceof Response) return data;
  const payload = metadataPayloadFromTmdb(data, type);
  if (!payload.description) {
    const intl = await tmdbGet(env, type + '/' + tmdbId, { language: 'en-US' });
    if (!(intl instanceof Response)) payload.description = String(intl.overview || '').slice(0, 750);
  }
  payload.matchedBy = 'manual';
  await metadataApply(
    db,
    { type, fileId: found.fileId, seriesName: found.seriesName, name: found.title },
    payload
  );
  await db
    .prepare(
      "INSERT INTO metadata_match(item_key,status,tmdb_id,payload_json,checked_at) VALUES(?,'manual',?,?,?) ON CONFLICT(item_key) DO UPDATE SET status='manual',tmdb_id=excluded.tmdb_id,payload_json=excluded.payload_json,checked_at=excluded.checked_at"
    )
    .bind(itemKey, tmdbId, JSON.stringify(payload), now())
    .run();
  return json({ ok: true, title: payload.title });
}
// Marca un título como "sin ficha en TMDB" (videos caseros, contenido propio): sale de la cola de revisión.
export async function metadataDismiss(db, req) {
  const x = await input(req),
    itemKey = String(x.key || '');
  if (!/^(movie:[A-Za-z0-9_-]{10,150}|tv:.{1,180})$/.test(itemKey)) return fail('Elemento no válido.', 400);
  await metadataTable(db);
  await db
    .prepare(
      "INSERT INTO metadata_match(item_key,status,tmdb_id,payload_json,checked_at) VALUES(?,'skipped',NULL,'{}',?) ON CONFLICT(item_key) DO UPDATE SET status='skipped',tmdb_id=NULL,payload_json='{}',checked_at=excluded.checked_at"
    )
    .bind(itemKey, now())
    .run();
  return json({ ok: true });
}
export async function metadataSaveManual(db, req) {
  const x = await input(req),
    itemKey = String(x.key || '');
  if (!/^(movie:[A-Za-z0-9_-]{10,150}|tv:.{1,180})$/.test(itemKey))
    return fail('Selecciona una película o serie válida.', 400);
  await metadataTable(db);
  const isTv = itemKey.startsWith('tv:');
  const group = isTv ? String(x.seriesName || '') : null;
  const fileId = isTv ? null : itemKey.slice(6);
  const found = isTv
    ? await db
        .prepare(
          'SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE LOWER(TRIM(series_name))=LOWER(TRIM(?)) LIMIT 1'
        )
        .bind(group)
        .first()
    : await db
        .prepare(
          "SELECT title,series_name AS seriesName,file_id AS fileId FROM catalog WHERE file_id=? AND series_name='' LIMIT 1"
        )
        .bind(fileId)
        .first();
  if (!found || Boolean(found.seriesName) !== isTv || metadataKey(found) !== itemKey)
    return fail('La película o serie ya no existe.', 404);
  const validGenres = [
    'Acción',
    'Ciencia ficción',
    'Drama',
    'Suspenso',
    'Documental',
    'Animación',
    'Comedia',
    'Terror',
    'Otros'
  ];
  if (!validGenres.includes(x.genre)) return fail('Género no válido.', 400);
  if (x.year && !/^\d{4}$/.test(x.year)) return fail('Año no válido.', 400);
  if (typeof x.description !== 'string' || x.description.length > 750)
    return fail('Sinopsis demasiado larga.', 400);
  if (typeof x.poster !== 'string' || x.poster.length > 1000 || (x.poster && !/^https:\/\//i.test(x.poster)))
    return fail('Portada HTTPS inválida.', 400);
  if (typeof x.title !== 'string' || !x.title.trim() || x.title.length > 150)
    return fail('Título inválido.', 400);
  const payload = {
    title: String(x.title || '').trim() || (isTv ? found.seriesName : found.title),
    genre: x.genre,
    year: String(x.year || ''),
    description: x.description,
    poster: x.poster,
    backdrop:
      typeof x.backdrop === 'string' && x.backdrop.startsWith('https://') ? x.backdrop.slice(0, 1000) : '',
    rating: Math.max(0, Math.min(10, Number(x.rating) || 0)),
    duration: Math.max(0, Math.min(600, Number(x.duration) || 0))
  };
  await metadataApply(
    db,
    { type: isTv ? 'tv' : 'movie', fileId, seriesName: found.seriesName, name: found.title },
    payload
  );
  await db
    .prepare(
      "INSERT INTO metadata_match(item_key,status,tmdb_id,payload_json,checked_at) VALUES(?,'manual',?,?,?) ON CONFLICT(item_key) DO UPDATE SET status='manual',tmdb_id=excluded.tmdb_id,payload_json=excluded.payload_json,checked_at=excluded.checked_at"
    )
    .bind(
      itemKey,
      Number.isSafeInteger(x.tmdbId) && x.tmdbId > 0 ? x.tmdbId : null,
      JSON.stringify(payload),
      now()
    )
    .run();
  return json({ ok: true, affected: isTv ? 'series' : 'movie' });
}

// Series episode metadata is stored independently from Google Drive filenames.
export async function episodeTable(db) {
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS episode_metadata (file_id TEXT PRIMARY KEY, series_id INTEGER, season_no INTEGER NOT NULL, episode_no INTEGER NOT NULL, title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', still TEXT NOT NULL DEFAULT '', manual INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL)"
    )
    .run();
}
export function episodeNumbers(m) {
  const filename = String(m.title || ''),
    path = String(m.path || '');
  const txt = (path + ' / ' + filename).replace(/[._-]/g, ' ');
  // e.g. S01E02 / T1E02 / 1x02, including compound two-episode packs.
  let found =
    /(?:^|[^\p{L}\p{N}])(?:S|T)\s*(\d{1,2})\s*E\s*(\d{1,3})(?!\d)/iu.exec(txt) ||
    /(?:^|[^\d])(\d{1,2})\s*x\s*(\d{1,3})(?!\d)/i.exec(txt);
  if (found) return { season: Number(found[1]), episode: Number(found[2]) };
  const folder = /(?:temporada|season|temp|seas|s)\s*0*(\d{1,2})(?!\d)/i.exec(path);
  const episode = /(?:episodio|episode|capitulo|capítulo|cap|ep)\s*0*(\d{1,3})(?!\d)/i.exec(filename);
  if (folder && episode) return { season: Number(folder[1]), episode: Number(episode[1]) };
  // Pure sequential numeric filenames under an explicitly named season folder.
  const numeric = /^\s*0*(\d{1,3})(?:\s|$)/.exec(filename);
  if (folder && numeric) return { season: Number(folder[1]), episode: Number(numeric[1]) };
  return null;
}
export async function episodeMetadataRows(db) {
  try {
    return (
      (
        await db
          .prepare(
            'SELECT file_id AS fileId,series_id AS seriesId,season_no AS season,episode_no AS episode,title AS episodeTitle,description AS episodeDescription,still AS episodeStill,manual FROM episode_metadata'
          )
          .all()
      ).results || []
    );
  } catch {
    return [];
  }
}
export async function syncEpisodeMetadata(db, env, limit = 2) {
  if (!env.TMDB_READ_ACCESS_TOKEN) return { synced: 0, pending: 0 };
  await episodeTable(db);
  const [rows, matches, existing] = await Promise.all([
    db
      .prepare(
        "SELECT file_id AS fileId,series_name AS seriesName,title,path FROM catalog WHERE series_name!=''"
      )
      .all(),
    metadataRows(db),
    episodeMetadataRows(db)
  ]);
  const ids = new Map(
    matches
      .filter(x => x.tmdb_id && (x.status === 'auto' || x.status === 'manual'))
      .map(x => [x.item_key, Number(x.tmdb_id)])
  );
  const saved = new Map(existing.map(x => [x.fileId, x]));
  const batches = new Map();
  for (const m of rows.results || []) {
    const tvId = ids.get(metadataKey(m));
    if (!tvId) continue;
    const parts = episodeNumbers(m);
    if (!parts || parts.episode < 1 || parts.episode > 500 || parts.season < 0 || parts.season > 80) continue;
    const previous = saved.get(m.fileId);
    if (previous?.manual || previous?.episodeTitle) continue;
    const key = tvId + ':' + parts.season;
    if (!batches.has(key)) batches.set(key, { tvId, season: parts.season, files: [] });
    batches.get(key).files.push({ ...m, ...parts });
  }
  let synced = 0,
    errors = 0;
  for (const batch of [...batches.values()].slice(0, Math.max(1, Math.min(limit, 3)))) {
    const data = await tmdbGet(env, 'tv/' + batch.tvId + '/season/' + batch.season);
    if (data instanceof Response) {
      errors++;
      continue;
    }
    // TMDB sometimes has no Spanish translation for a specific episode.
    // Fall back to original/English metadata rather than inventing a synopsis.
    let international = null;
    if (!(data.episodes || []).length || (data.episodes || []).some(x => !x.overview || !x.name)) {
      const alternate = await tmdbGet(env, 'tv/' + batch.tvId + '/season/' + batch.season, {
        language: 'en-US'
      });
      if (!(alternate instanceof Response))
        international = new Map((alternate.episodes || []).map(x => [Number(x.episode_number), x]));
    }
    const episodes = new Map((data.episodes || []).map(x => [Number(x.episode_number), x]));
    const stmts = [];
    for (const file of batch.files) {
      const localized = episodes.get(file.episode);
      const other = international?.get(file.episode);
      const ep = localized || other;
      if (!ep) continue; // No TMDB entry: retain original filename and retry later.
      stmts.push(
        db
          .prepare(
            "INSERT INTO episode_metadata(file_id,series_id,season_no,episode_no,title,description,still,manual,updated_at) VALUES(?,?,?,?,?,?,?,0,?) ON CONFLICT(file_id) DO UPDATE SET series_id=excluded.series_id,season_no=excluded.season_no,episode_no=excluded.episode_no,title=excluded.title,description=excluded.description,still=excluded.still,updated_at=excluded.updated_at WHERE episode_metadata.manual=0 AND episode_metadata.title=''"
          )
          .bind(
            file.fileId,
            batch.tvId,
            file.season,
            file.episode,
            String(ep.name || other?.name || '').slice(0, 150),
            String(ep.overview || other?.overview || '').slice(0, 1200),
            typeof ep.still_path === 'string' && /^\/[a-zA-Z0-9_.-]+$/.test(ep.still_path)
              ? TMDB_STILL + ep.still_path
              : typeof other?.still_path === 'string' && /^\/[a-zA-Z0-9_.-]+$/.test(other.still_path)
                ? TMDB_STILL + other.still_path
                : '',
            now()
          )
      );
    }
    if (stmts.length) {
      await db.batch(stmts);
      synced += stmts.length;
    }
  }
  return { synced, pending: batches.size, errors };
}
export async function saveEpisodeMetadata(db, req) {
  const x = await input(req);
  const fileId = String(x.fileId || '');
  if (!/^[A-Za-z0-9_-]{10,150}$/.test(fileId)) return fail('Archivo incorrecto.', 400);
  const found = await db
    .prepare("SELECT file_id,series_name FROM catalog WHERE file_id=? AND series_name!='' LIMIT 1")
    .bind(fileId)
    .first();
  if (!found) return fail('Este episodio no existe en tu catálogo.', 404);
  const title = String(x.title || '').trim(),
    description = String(x.description || '').trim();
  if (!title || title.length > 150 || description.length > 1200)
    return fail('Revisa el nombre o la sinopsis.', 400);
  await episodeTable(db);
  const existing = await db
    .prepare('SELECT season_no,episode_no,series_id,still FROM episode_metadata WHERE file_id=?')
    .bind(fileId)
    .first();
  const parts = existing
    ? { season: existing.season_no, episode: existing.episode_no }
    : episodeNumbers({ title: x.filename || '', path: x.path || '' }) || { season: 0, episode: 0 };
  await db
    .prepare(
      'INSERT INTO episode_metadata(file_id,series_id,season_no,episode_no,title,description,still,manual,updated_at) VALUES(?,?,?,?,?,?,?,1,?) ON CONFLICT(file_id) DO UPDATE SET title=excluded.title,description=excluded.description,manual=1,updated_at=excluded.updated_at'
    )
    .bind(
      fileId,
      existing?.series_id || null,
      parts.season,
      parts.episode,
      title,
      description,
      existing?.still || '',
      now()
    )
    .run();
  return json({ ok: true });
}
export async function refreshBackdropMetadata(db, env, limit = 3) {
  if (!env.TMDB_READ_ACCESS_TOKEN) return { updated: 0 };
  const rows = (await metadataRows(db)).filter(
    x => x.tmdb_id && (x.status === 'auto' || x.status === 'manual')
  );
  let updated = 0;
  for (const row of rows) {
    let data = {};
    try {
      data = JSON.parse(row.payload_json || '{}');
    } catch {}
    if (data.backdrop || data.backdropChecked) continue;
    const type = row.item_key.startsWith('tv:') ? 'tv' : 'movie';
    const r = await tmdbGet(env, type + '/' + row.tmdb_id);
    if (r instanceof Response) continue;
    data.backdrop = safeTmdbBackdrop(r.backdrop_path);
    data.backdropChecked = true;
    await db
      .prepare('UPDATE metadata_match SET payload_json=? WHERE item_key=? AND tmdb_id=?')
      .bind(JSON.stringify(data), row.item_key, row.tmdb_id)
      .run();
    updated++;
    if (updated >= limit) break;
  }
  return { updated };
}
export async function metadataRetry(db, req) {
  const body = await input(req),
    key = String(body.key || '');
  await metadataTable(db);
  // Reintentar todos los títulos pendientes de revisión (no toca fichas aceptadas ni manuales).
  if (body.all === true) {
    await db.prepare("DELETE FROM metadata_match WHERE status IN ('review','skipped')").run();
    return json({ ok: true });
  }
  if (!/^(movie:[A-Za-z0-9_-]{10,150}|tv:.{1,180})$/.test(key)) return fail('Elemento no válido.', 400);
  await db.prepare('DELETE FROM metadata_match WHERE item_key=?').bind(key).run();
  return json({ ok: true });
}
