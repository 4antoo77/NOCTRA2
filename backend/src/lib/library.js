// Catálogo a partir de la carpeta de Google Drive: compara, enseña qué cambiaría y aplica solo las diferencias.
// La actualización automática está apagada mientras el administrador no la encienda.
import { now, json, fail, input, HttpError } from './util.js';
import { driveConfigured, ensureAppState, getState, setState, sendAlert } from './ops.js';
import {
  METADATA_KEY,
  ensureHiddenTable,
  hiddenKeys,
  metadataKey,
  metadataRows,
  metadataTable,
  staleMetadataReview
} from './catalog.js';
import { metadataStatus } from './metadata.js';
import { ensureProfileTables } from './profiles.js';
import { parseMediaName } from '../titles.js';
import { driveSession, findRoot, folderIdFrom, readFolder, scanFolder } from './drive.js';

const SETTINGS = 'library',
  LAST = 'library_last',
  HISTORY = 'library_history',
  LOCK = 'library_lock';
const LOCK_SECONDS = 120;
const HISTORY_KEEP = 12;
// Los archivos que faltan se comprueban uno a uno antes de quitarlos; si son muchos, decide el administrador.
const CHECK_MISSING = 25;
const CHECK_AT_ONCE = 5;
const ROWS_PER_STATEMENT = 300;

export async function ensureDriveFilesTable(db) {
  // Nombre original de cada archivo leído de la carpeta (el título del catálogo cambia al tener ficha).
  await db
    .prepare('CREATE TABLE IF NOT EXISTS drive_files (file_id TEXT PRIMARY KEY, name TEXT NOT NULL)')
    .run();
}
const readRows = async statement => (await statement.all()).results || [];
const catalogRows = db =>
  readRows(
    db.prepare(
      'SELECT id,title,genre,year,description,poster,file_id AS fileId,series_name AS seriesName,path,height,size,updated_at AS addedAt FROM catalog ORDER BY updated_at DESC'
    )
  );
const driveNames = async db =>
  new Map((await readRows(db.prepare('SELECT file_id,name FROM drive_files'))).map(x => [x.file_id, x.name]));

const parsePayload = card => {
  try {
    return JSON.parse(card?.payload_json || '{}');
  } catch {
    return {};
  }
};
// Datos de la ficha de un título, o null si todavía no tiene una aceptada.
function cardReader(cards) {
  const byKey = new Map(cards.map(card => [card.item_key, card]));
  return key => {
    const card = byKey.get(key);
    return card && (card.status === 'auto' || card.status === 'manual') ? parsePayload(card) : null;
  };
}
const cardFields = (video, card) => ({
  title: video.seriesName ? video.title : card?.title || video.title,
  genre: card?.genre || 'Otros',
  year: card?.year || '',
  description: card?.description || '',
  poster: card?.poster || ''
});

export async function librarySettings(db) {
  const saved = await getState(db, SETTINGS);
  return { root: saved?.root || '', rootName: saved?.rootName || '', auto: saved?.auto === true };
}
// La primera vez la carpeta se deduce de dos archivos que ya estaban en el catálogo, mejor de carpetas distintas.
async function resolveSettings(db, drive, rows) {
  const settings = await librarySettings(db);
  if (settings.root) return settings;
  const placed = rows.filter(row => row.path),
    tops = new Set(),
    first = [],
    rest = [];
  for (const row of placed) {
    const top = row.path.split(' / ')[0];
    (tops.has(top) ? rest : first).push(row);
    tops.add(top);
  }
  const votes = new Map();
  for (const row of [...first, ...rest].slice(0, 5)) {
    const root = await findRoot(drive, row);
    if (!root) continue;
    const count = (votes.get(root.id) || 0) + 1;
    votes.set(root.id, count);
    if (count < Math.min(2, placed.length)) continue;
    Object.assign(settings, { root: root.id, rootName: root.name });
    await setState(db, SETTINGS, settings);
    return settings;
  }
  throw new HttpError(409, 'Elige la carpeta de Google Drive donde guardas las películas y las series.');
}

// Un archivo que no aparece en la lista solo se quita si de verdad se borró o salió de la carpeta.
async function confirmMissing(drive, missing, folders, names) {
  const gone = [];
  for (let i = 0; i < missing.length; i += CHECK_AT_ONCE) {
    const group = missing.slice(i, i + CHECK_AT_ONCE);
    if (drive.left() < group.length * 2) break;
    const files = await Promise.all(
      group.map(row => drive.get('files/' + row.fileId, { fields: 'id,trashed,parents' }))
    );
    files.forEach((file, n) => {
      const row = group[n],
        inFolder = (file?.parents || []).some(id => folders.has(id)),
        cameFromFolder = names.has(row.fileId) || !!row.path;
      if (!file || file.trashed || (!inFolder && cameFromFolder)) gone.push(row);
    });
  }
  return gone;
}

// Compara la carpeta con el catálogo sin cambiar nada.
async function compare(db, env) {
  if (!driveConfigured(env)) throw new HttpError(503, 'El servidor todavía no tiene acceso a Google Drive.');
  await Promise.all([ensureDriveFilesTable(db), metadataTable(db)]);
  const [rows, cards, names] = await Promise.all([catalogRows(db), metadataRows(db), driveNames(db)]);
  const drive = driveSession(env),
    settings = await resolveSettings(db, drive, rows),
    scan = await scanFolder(drive, settings.root);
  if (!scan.videos.length)
    throw new HttpError(409, `No encontré ningún vídeo en la carpeta «${settings.rootName || 'elegida'}».`);

  const cardOf = cardReader(cards),
    saved = new Map(rows.map(row => [row.id, row])),
    found = new Set(scan.videos.map(video => video.id)),
    seriesNow = new Set(scan.videos.map(video => video.seriesName));
  // Carpeta de serie con otro nombre: nombre anterior → nombre nuevo.
  const renamed = new Map();
  for (const video of scan.videos) {
    const before = saved.get(video.id)?.seriesName;
    if (before && video.seriesName && before !== video.seriesName && !seriesNow.has(before))
      renamed.set(
        before,
        renamed.has(before) && renamed.get(before) !== video.seriesName ? '' : video.seriesName
      );
  }
  for (const [before, after] of renamed) if (!after) renamed.delete(before);

  const added = [],
    changed = [];
  for (const video of scan.videos) {
    const row = saved.get(video.id),
      key = metadataKey(video);
    if (!row) {
      added.push({ ...video, ...cardFields(video, cardOf(key)) });
      continue;
    }
    const next = {
      ...row,
      seriesName: video.seriesName,
      path: video.path,
      // Google tarda en medir un vídeo recién subido: un dato que falta no borra el que ya había.
      height: video.height || row.height || 0,
      size: video.size || row.size || 0
    };
    const otherTitle = metadataKey(row) !== key && renamed.get(row.seriesName) !== video.seriesName;
    if (otherTitle) Object.assign(next, cardFields(video, cardOf(key)));
    else if (video.seriesName || !cardOf(key)) next.title = video.title;
    const moved =
      next.title !== row.title || next.seriesName !== row.seriesName || next.path !== row.path || otherTitle;
    if (moved || next.height !== (row.height || 0) || next.size !== (row.size || 0))
      changed.push({ row, next, moved, otherTitle });
  }
  const missing = rows.filter(row => !found.has(row.id)),
    checked = missing.length <= CHECK_MISSING,
    removed = checked ? await confirmMissing(drive, missing, scan.folders, names) : missing;
  return {
    settings,
    scan,
    names,
    cardOf,
    added,
    changed,
    renamed,
    removed,
    needsConfirm: !checked || removed.length > Math.max(10, rows.length * 0.25)
  };
}

// Agrupa los archivos por título, como los ve la gente: «Serie · 3 episodios».
function groupTitles(list, cardOf) {
  const groups = new Map();
  for (const item of list) {
    const key = metadataKey(item),
      group = groups.get(key);
    if (group) group.files++;
    else
      groups.set(key, {
        key,
        type: item.seriesName ? 'tv' : 'movie',
        title: item.seriesName ? cardOf(key)?.title || item.seriesName : item.title,
        files: 1
      });
  }
  return [...groups.values()];
}
const report = plan => {
  const added = groupTitles(plan.added, plan.cardOf),
    removed = groupTitles(plan.removed, plan.cardOf),
    moved = groupTitles(
      plan.changed.filter(change => change.moved).map(change => change.next),
      plan.cardOf
    );
  return {
    found: plan.scan.videos.length,
    added,
    removed,
    moved,
    skipped: plan.scan.skipped.slice(0, 20),
    needsConfirm: plan.needsConfirm,
    upToDate: !added.length && !removed.length && !moved.length
  };
};

const COLUMNS = {
  id: 'id',
  title: 'title',
  genre: 'genre',
  year: 'year',
  description: 'description',
  poster: 'poster',
  fileId: 'file_id',
  seriesName: 'series_name',
  path: 'path',
  height: 'height',
  size: 'size',
  addedAt: 'updated_at'
};
// Una sola sentencia para muchas filas: la lista viaja como JSON.
function saveRows(db, rows, update = []) {
  const keys = Object.keys(COLUMNS),
    statements = [];
  const sql =
    `INSERT INTO catalog(${keys.map(key => COLUMNS[key]).join(',')}) SELECT ${keys
      .map(key => `json_extract(value,'$.${key}')`)
      .join(',')} FROM json_each(?) WHERE true ON CONFLICT(id) DO ` +
    (update.length
      ? 'UPDATE SET ' + update.map(key => `${COLUMNS[key]}=excluded.${COLUMNS[key]}`).join(',')
      : 'NOTHING');
  for (let i = 0; i < rows.length; i += ROWS_PER_STATEMENT) {
    const part = rows
      .slice(i, i + ROWS_PER_STATEMENT)
      .map(row => Object.fromEntries(keys.map(key => [key, row[key]])));
    statements.push(db.prepare(sql).bind(JSON.stringify(part)));
  }
  return statements;
}
const inList = 'IN (SELECT value FROM json_each(?))';

async function applyPlan(db, plan, { remove }) {
  const { scan, names, cardOf, changed, renamed } = plan,
    statements = [];
  // Las novedades se ordenan por su fecha de subida para que «Últimas añadidas» salga en orden.
  const added = [...plan.added].sort(
      (a, b) =>
        a.createdTime.localeCompare(b.createdTime) || a.title.localeCompare(b.title, 'es', { numeric: true })
    ),
    start = now() - added.length + 1;
  statements.push(
    ...saveRows(
      db,
      added.map((row, i) => ({ ...row, addedAt: start + i }))
    )
  );
  // Cada grupo escribe solo sus columnas: una ficha guardada mientras tanto no se pisa.
  const place = ['seriesName', 'path', 'height', 'size'],
    titled = change => change.next.title !== change.row.title,
    nextOf = list => list.map(change => change.next);
  statements.push(
    ...saveRows(db, nextOf(changed.filter(c => c.otherTitle)), [
      ...place,
      'title',
      'genre',
      'year',
      'description',
      'poster'
    ]),
    ...saveRows(db, nextOf(changed.filter(c => !c.otherTitle && titled(c))), [...place, 'title']),
    ...saveRows(db, nextOf(changed.filter(c => !c.otherTitle && !titled(c))), place)
  );
  // Una película sin ficha que cambia de nombre merece otra búsqueda.
  const again = changed.filter(c => !c.next.seriesName && titled(c)).map(c => metadataKey(c.next));
  if (again.length)
    statements.push(
      db
        .prepare(`DELETE FROM metadata_match WHERE status IN ('review','skipped') AND item_key ${inList}`)
        .bind(JSON.stringify(again))
    );
  if (renamed.size) await Promise.all([ensureProfileTables(db), ensureHiddenTable(db)]);
  for (const [before, after] of renamed) {
    const oldKey = metadataKey({ seriesName: before }),
      newKey = metadataKey({ seriesName: after });
    if (oldKey !== newKey) {
      if (cardOf(oldKey) && !cardOf(newKey))
        statements.push(
          db.prepare('DELETE FROM metadata_match WHERE item_key=?').bind(newKey),
          db.prepare('UPDATE metadata_match SET item_key=? WHERE item_key=?').bind(newKey, oldKey)
        );
      statements.push(
        db.prepare('UPDATE OR IGNORE catalog_hidden SET item_key=? WHERE item_key=?').bind(newKey, oldKey)
      );
    }
    statements.push(
      db
        .prepare('UPDATE OR IGNORE profile_favorites SET item_key=? WHERE item_key=?')
        .bind('tv:' + after, 'tv:' + before)
    );
  }
  const filenames = scan.videos
    .filter(video => names.get(video.fileId) !== video.name)
    .map(video => ({ id: video.fileId, name: video.name }));
  for (let i = 0; i < filenames.length; i += ROWS_PER_STATEMENT)
    statements.push(
      db
        .prepare(
          "INSERT INTO drive_files(file_id,name) SELECT json_extract(value,'$.id'),json_extract(value,'$.name') FROM json_each(?) WHERE true ON CONFLICT(file_id) DO UPDATE SET name=excluded.name"
        )
        .bind(JSON.stringify(filenames.slice(i, i + ROWS_PER_STATEMENT)))
    );
  // La ficha y el progreso de la gente se conservan: si el archivo vuelve de la papelera, vuelve todo.
  if (remove && plan.removed.length)
    statements.push(
      db
        .prepare(`DELETE FROM catalog WHERE id ${inList}`)
        .bind(JSON.stringify(plan.removed.map(row => row.id))),
      db
        .prepare(`DELETE FROM drive_files WHERE file_id ${inList}`)
        .bind(JSON.stringify(plan.removed.map(row => row.fileId)))
    );
  if (statements.length) await db.batch(statements);
}

// Evita dos actualizaciones a la vez (dos pestañas, o el botón y la automática).
async function withLock(db, task) {
  await ensureAppState(db);
  const owner = crypto.randomUUID(),
    time = now();
  const taken = await db
    .prepare(
      'INSERT INTO app_state(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE app_state.updated_at<?'
    )
    .bind(LOCK, owner, time, time - LOCK_SECONDS)
    .run();
  if (!taken.meta?.changes)
    throw new HttpError(423, 'El catálogo ya se está actualizando. Espera unos segundos y vuelve a mirar.');
  try {
    return await task();
  } finally {
    await db.prepare('DELETE FROM app_state WHERE key=? AND value=?').bind(LOCK, owner).run();
  }
}
const messageOf = e => (e instanceof HttpError ? e.message : 'No se pudo actualizar el catálogo.');
// En el historial solo se guardan los primeros títulos de cada actualización, con el total.
const brief = groups => ({
  total: groups.length,
  titles: groups.slice(0, 12).map(({ title, type, files }) => ({ title, type, files }))
});

export async function previewLibrary(db, env) {
  return report(await compare(db, env));
}
// `confirm`: cuántos archivos aceptó quitar el administrador. Si ahora faltan más de los que vio, se vuelve a preguntar.
export async function syncLibrary(db, env, { confirm = 0, auto = false } = {}) {
  return withLock(db, async () => {
    const before = await getState(db, LAST);
    try {
      const plan = await compare(db, env),
        result = report(plan),
        waiting = plan.needsConfirm && plan.removed.length > confirm;
      await applyPlan(db, plan, { remove: !waiting });
      // Lo que queda a la espera de una confirmación no cuenta como quitado.
      const done = { ...result, auto, needsConfirm: waiting, waiting: waiting ? result.removed : [] };
      if (waiting) done.removed = [];
      await setState(db, LAST, {
        ok: true,
        okAt: now(),
        auto,
        found: done.found,
        skipped: done.skipped,
        waiting: brief(done.waiting)
      });
      if (done.added.length || done.removed.length) {
        const history = (await getState(db, HISTORY))?.entries || [];
        history.unshift({ at: now(), auto, added: brief(done.added), removed: brief(done.removed) });
        await setState(db, HISTORY, { entries: history.slice(0, HISTORY_KEEP) });
      }
      return done;
    } catch (e) {
      await setState(db, LAST, { ok: false, okAt: before?.okAt || 0, auto, error: messageOf(e) });
      throw e;
    }
  });
}
// Turno automático: solo si el administrador lo encendió. Avisa una vez cuando empieza a fallar.
export async function autoSync(db, env) {
  if (!driveConfigured(env) || !(await librarySettings(db)).auto) return null;
  const before = await getState(db, LAST);
  try {
    return await syncLibrary(db, env, { auto: true });
  } catch (e) {
    if (e.status === 423) return null;
    console.error('Actualización automática del catálogo:', e);
    if (before?.ok !== false)
      await sendAlert(env, 'ANTOO: no se pudo actualizar el catálogo desde Google Drive. ' + messageOf(e));
    return null;
  }
}

// Estado de la ficha tal como lo ve el administrador.
const cardStatus = card =>
  !card || card.status === 'working' || card.status === 'retry' || staleMetadataReview(card)
    ? 'searching'
    : card.status;

export async function libraryReport(db, env) {
  // Aquí nacen las tablas nuevas si nadie aplicó la migración: abrir el panel basta.
  await Promise.all([
    ensureDriveFilesTable(db),
    ensureHiddenTable(db),
    metadataTable(db),
    ensureAppState(db)
  ]);
  const [settings, last, history, running, rows, cards, names, hidden, metadata] = await Promise.all([
    librarySettings(db),
    getState(db, LAST),
    getState(db, HISTORY),
    db
      .prepare('SELECT 1 AS busy FROM app_state WHERE key=? AND updated_at>=?')
      .bind(LOCK, now() - LOCK_SECONDS)
      .first(),
    catalogRows(db),
    metadataRows(db),
    driveNames(db),
    hiddenKeys(db),
    metadataStatus(db, env)
  ]);
  const byKey = new Map(cards.map(card => [card.item_key, card])),
    titles = new Map();
  for (const row of rows) {
    const key = metadataKey(row);
    let title = titles.get(key);
    if (!title) {
      const card = byKey.get(key),
        payload = parsePayload(card),
        status = cardStatus(card),
        accepted = status === 'auto' || status === 'manual';
      title = {
        key,
        type: row.seriesName ? 'tv' : 'movie',
        title: row.seriesName ? (accepted && payload.title) || row.seriesName : row.title,
        seriesName: row.seriesName,
        genre: row.genre,
        year: row.year,
        description: row.description,
        poster: row.poster,
        backdrop: (accepted && payload.backdrop) || '',
        rating: (accepted && payload.rating) || 0,
        duration: (accepted && payload.duration) || 0,
        tmdbId: card?.tmdb_id || null,
        status,
        hidden: hidden.has(key),
        addedAt: 0,
        files: []
      };
      if (status === 'review') {
        const parsed = parseMediaName(row.seriesName || row.title, {
          series: !!row.seriesName,
          path: row.path
        });
        title.query = payload.query || parsed.name;
        title.suggestions = Array.isArray(payload.suggestions) ? payload.suggestions.slice(0, 5) : [];
      }
      titles.set(key, title);
    }
    title.addedAt = Math.max(title.addedAt, Number(row.addedAt) || 0);
    title.files.push({
      fileId: row.fileId,
      name: names.get(row.fileId) || row.title,
      path: row.path,
      size: row.size || 0,
      height: row.height || 0
    });
  }
  return json({
    settings: { ...settings, configured: driveConfigured(env) },
    last,
    history: history?.entries || [],
    running: !!running,
    metadata,
    titles: [...titles.values()]
  });
}

export async function updateLibrary(db, env, req) {
  const v = await input(req),
    settings = await librarySettings(db);
  if (v.auto !== undefined) {
    if (typeof v.auto !== 'boolean') return fail('Valor no válido.', 400);
    settings.auto = v.auto;
  }
  if (v.folder !== undefined) {
    const id = folderIdFrom(v.folder);
    if (!id) return fail('Pega el enlace de la carpeta de Google Drive.', 400);
    if (!driveConfigured(env)) return fail('El servidor todavía no tiene acceso a Google Drive.', 503);
    const folder = await readFolder(driveSession(env), id);
    if (!folder)
      return fail(
        'No puedo abrir esa carpeta. Comprueba que el enlace sea de una carpeta y no de un archivo.',
        400
      );
    Object.assign(settings, { root: folder.id, rootName: folder.name });
  }
  await setState(db, SETTINGS, settings);
  return json({ ok: true, settings: { ...settings, configured: driveConfigured(env) } });
}

// Un título oculto sigue en Drive y conserva su ficha, pero nadie lo ve en la página.
export async function hideTitle(db, req) {
  const v = await input(req),
    key = String(v.key || '');
  if (!METADATA_KEY.test(key) || typeof v.hidden !== 'boolean') return fail('Elemento no válido.', 400);
  await ensureHiddenTable(db);
  await (
    v.hidden
      ? db.prepare('INSERT OR IGNORE INTO catalog_hidden(item_key,created_at) VALUES(?,?)').bind(key, now())
      : db.prepare('DELETE FROM catalog_hidden WHERE item_key=?').bind(key)
  ).run();
  return json({ ok: true, hidden: v.hidden });
}
