import { now, json, fail, input } from './util.js';
import { episodeMetadataRows } from './metadata.js';

export const itemId = u => {
  const m = /\/file\/d\/([A-Za-z0-9_-]{10,})/.exec(u);
  const o = /[?&]id=([A-Za-z0-9_-]{10,})/.exec(u);
  return m?.[1] || o?.[1] || '';
};
export function validateMovie(x) {
  if (!x || typeof x.title !== 'string' || x.title.length < 1 || x.title.length > 150) return null;
  const f = x.fileId || x.file_id || itemId(x.drive || '');
  if (!/^[a-zA-Z0-9_-]{10,150}$/.test(f)) return null;
  const obj = {
    id: 'gdrive-' + f,
    title: x.title.trim(),
    genre: String(x.genre || 'Otros').slice(0, 50),
    year: String(x.year || '').slice(0, 8),
    description: String(x.description || '').slice(0, 750),
    poster: String(x.poster || '').slice(0, 1000),
    fileId: f,
    seriesName: String(x.seriesName || x.series_name || '').slice(0, 180),
    path: String(x.path || '').slice(0, 500),
    height: Number(x.height) || 0,
    size: Number(x.size) || 0
  };
  if (obj.poster && !/^https:\/\//i.test(obj.poster)) obj.poster = '';
  return obj;
}
export const metadataKey = m =>
  m.seriesName ? 'tv:' + m.seriesName.toLocaleLowerCase('es').trim() : 'movie:' + m.fileId;
export const METADATA_KEY = /^(movie:[A-Za-z0-9_-]{10,150}|tv:.{1,180})$/;
export const METADATA_MATCH_VERSION = 4;
// Review items found by an older matcher can automatically be retried once
// after an improved matching algorithm is deployed.
export function staleMetadataReview(row) {
  if (row?.status !== 'review') return false;
  try {
    return Number(JSON.parse(row.payload_json || '{}').matchRev || 0) < METADATA_MATCH_VERSION;
  } catch {
    return true;
  }
}
export async function metadataTable(db) {
  // Created automatically on first admin metadata request; no manual migration.
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS metadata_match (item_key TEXT PRIMARY KEY, status TEXT NOT NULL, tmdb_id INTEGER, payload_json TEXT NOT NULL DEFAULT '{}', checked_at INTEGER NOT NULL)"
    )
    .run();
}
export async function metadataRows(db) {
  try {
    return (
      (await db.prepare('SELECT item_key,status,tmdb_id,payload_json,checked_at FROM metadata_match').all())
        .results || []
    );
  } catch {
    return [];
  }
}
// Títulos que el administrador ocultó: siguen en Drive y en el panel, pero no en la página.
export async function ensureHiddenTable(db) {
  await db
    .prepare(
      'CREATE TABLE IF NOT EXISTS catalog_hidden (item_key TEXT PRIMARY KEY, created_at INTEGER NOT NULL)'
    )
    .run();
}
export async function hiddenKeys(db) {
  try {
    const r = await db.prepare('SELECT item_key FROM catalog_hidden').all();
    return new Set((r.results || []).map(x => x.item_key));
  } catch {
    return new Set();
  }
}
export async function getCatalog(db) {
  const [r, metadata, episodes, hidden] = await Promise.all([
    db
      .prepare(
        'SELECT id,title,genre,year,description,poster,file_id AS fileId,series_name AS seriesName,path,height,size,updated_at AS addedAt FROM catalog ORDER BY updated_at DESC'
      )
      .all(),
    metadataRows(db),
    episodeMetadataRows(db),
    hiddenKeys(db)
  ]);
  const episodeMap = new Map(episodes.map(x => [x.fileId, x]));
  const statuses = new Map(metadata.map(x => [x.item_key, x]));
  const visible = (r.results || []).filter(m => !hidden.has(metadataKey(m)));
  return json({
    movies: visible.map(m => {
      const meta = statuses.get(metadataKey(m));
      let extra = {};
      if (meta) {
        try {
          const payload = JSON.parse(meta.payload_json);
          extra = {
            rating: payload.rating || 0,
            duration: payload.duration || 0,
            backdrop: payload.backdrop || '',
            tmdbId: meta.tmdb_id || null,
            metadataStatus: meta.status,
            ...(m.seriesName && payload.title ? { seriesTitle: payload.title } : {})
          };
        } catch {}
      }
      return {
        ...m,
        drive: 'https://drive.google.com/file/d/' + m.fileId + '/view',
        variants: [],
        added: Number(m.addedAt) * 1000 || 0,
        connected: true,
        cloud: true,
        ...extra,
        ...(episodeMap.get(m.fileId) || {})
      };
    })
  });
}
// Publicación completa que usaba el panel anterior. Se conserva para poder volver a esa versión de la web.
export async function saveCatalog(db, req) {
  const v = await input(req),
    list = Array.isArray(v) ? v : v.movies;
  if (!Array.isArray(list) || list.length > 2500)
    return fail('Se admite un máximo de 1000 películas y episodios.', 400);
  const objs = list.map(validateMovie);
  if (objs.some(x => !x)) return fail('Hay archivos o enlaces de Drive inválidos.', 400);
  const distinct = [],
    seen = new Set();
  for (const m of objs) {
    if (!seen.has(m.id)) {
      seen.add(m.id);
      distinct.push(m);
    }
  }
  if (distinct.length > 1000) return fail('Se admite un máximo de 1000 películas y episodios.', 400);
  if (!distinct.length && v.allowEmpty !== true) return fail('No se puede publicar un catálogo vacío.', 400);
  // Re-synchronizing Drive must NEVER erase TMDB matches or manual corrections.
  const previous =
    (
      await db
        .prepare(
          'SELECT id,title,genre,year,description,poster,file_id AS fileId,series_name AS seriesName,path,height,size,updated_at AS addedAt FROM catalog'
        )
        .all()
    ).results || [];
  const existing = new Map(previous.map(m => [m.id, m]));
  const matches = new Map(
    (await metadataRows(db))
      .filter(x => x.status === 'auto' || x.status === 'manual')
      .map(x => [x.item_key, x])
  );
  const merged = distinct.map(m => {
    const match = matches.get(metadataKey(m)),
      old = existing.get(m.id);
    if (!match) return m;
    let payload = {};
    try {
      payload = JSON.parse(match.payload_json || '{}');
    } catch {}
    return {
      ...m,
      title: m.seriesName ? m.title : payload.title || old?.title || m.title,
      genre: payload.genre || old?.genre || m.genre,
      year: payload.year || old?.year || m.year,
      description: payload.description || old?.description || m.description,
      poster: payload.poster || old?.poster || m.poster
    };
  });
  const stmts = [db.prepare('DELETE FROM catalog')];
  for (const m of merged)
    stmts.push(
      db
        .prepare(
          'INSERT INTO catalog(id,title,genre,year,description,poster,file_id,series_name,path,height,size,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'
        )
        .bind(
          m.id,
          m.title,
          m.genre,
          m.year,
          m.description,
          m.poster,
          m.fileId,
          m.seriesName,
          m.path,
          m.height,
          m.size,
          // Conserva la fecha en que se añadió cada título para poder ordenar por «Últimas añadidas».
          Number(existing.get(m.id)?.addedAt) || now()
        )
    );
  await db.batch(stmts);
  return json({ ok: true, count: merged.length });
}
