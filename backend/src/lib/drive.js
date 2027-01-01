// Lectura de la carpeta de Google Drive con el acceso privado del Worker (solo lectura).
import { HttpError } from './util.js';
import { getDriveAccessToken, resetDriveToken } from './stream.js';

const API = 'https://www.googleapis.com/drive/v3/';
const FOLDER = 'application/vnd.google-apps.folder';
const SHORTCUT = 'application/vnd.google-apps.shortcut';
const VIDEO_NAME = /\.(mkv|mp4|webm|avi|mov|m4v|ts)$/i;
const FILE_ID = /^[A-Za-z0-9_-]{10,150}$/;
const LIST_FIELDS =
  'nextPageToken,files(id,name,mimeType,size,parents,createdTime,videoMediaMetadata(width,height),shortcutDetails(targetId,targetMimeType))';
// Cloudflare permite pocas peticiones externas por ejecución: se agrupan carpetas y se cuenta cada petición.
const MAX_REQUESTS = 44;
const FOLDERS_PER_QUERY = 40;
const MAX_DEPTH = 12;
// Un archivo grande que no es un vídeo suele ser una película sin descomprimir: se avisa.
const LARGE_FILE = 100 * 1024 * 1024;

// Esperas entre reintentos cuando Google responde «prueba más tarde» (las pruebas las acortan).
export const driveRetry = { delays: [400, 1200] };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const errorReason = async response => {
  const body = await response.json().catch(() => null);
  return body?.error?.errors?.[0]?.reason || body?.error?.status || '';
};

// Una sesión por ejecución: reutiliza el acceso, reintenta los fallos pasajeros y no supera el límite de peticiones.
export function driveSession(env) {
  let used = 0;
  // Devuelve null si el archivo o la carpeta no existe (o no hay acceso); los demás fallos lanzan un error claro.
  async function get(endpoint, params = {}) {
    const url = new URL(API + endpoint);
    url.searchParams.set('supportsAllDrives', 'true');
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    let renewed = false;
    for (let attempt = 0; ;) {
      if (used >= MAX_REQUESTS)
        throw new HttpError(
          502,
          'La carpeta de Google Drive tiene demasiadas subcarpetas para leerla de una vez.'
        );
      used++;
      const token = await getDriveAccessToken(env);
      let response = null;
      try {
        response = await fetch(url.toString(), {
          headers: { Authorization: 'Bearer ' + token },
          signal: AbortSignal.timeout(15000)
        });
      } catch {
        // Corte de red: se reintenta igual que un error temporal de Google.
      }
      if (response?.ok) return response.json();
      if (response?.status === 404) return null;
      if (response?.status === 401 && !renewed) {
        renewed = true;
        resetDriveToken();
        continue;
      }
      const reason = response ? await errorReason(response) : '';
      const temporary =
        !response ||
        response.status === 429 ||
        response.status >= 500 ||
        /ratelimit|backenderror/i.test(reason);
      if (temporary && attempt < driveRetry.delays.length) {
        await wait(driveRetry.delays[attempt++]);
        continue;
      }
      if (!response)
        throw new HttpError(502, 'No se pudo conectar con Google Drive. Inténtalo otra vez en un momento.');
      if (temporary)
        throw new HttpError(
          502,
          'Google Drive está saturado ahora mismo. Inténtalo otra vez en unos minutos.'
        );
      throw new HttpError(
        502,
        response.status === 401 || response.status === 403
          ? 'Google Drive no deja leer la carpeta: hay que renovar el acceso del servidor.'
          : `Google Drive respondió con un error (${response.status}).`
      );
    }
  }
  return { get, left: () => MAX_REQUESTS - used };
}

// Acepta el enlace de una carpeta de Drive o su identificador.
export function folderIdFrom(text) {
  const raw = String(text || '').trim();
  const id =
    /\/folders\/([A-Za-z0-9_-]{10,150})/.exec(raw)?.[1] ||
    /[?&]id=([A-Za-z0-9_-]{10,150})/.exec(raw)?.[1] ||
    raw;
  return FILE_ID.test(id) ? id : '';
}
export async function readFolder(drive, id) {
  const folder = await drive.get('files/' + id, { fields: 'id,name,mimeType,trashed,parents' });
  return folder && folder.mimeType === FOLDER && !folder.trashed ? folder : null;
}

// Nombre de archivo → título provisional, hasta que tenga ficha.
export function cleanTitle(name) {
  const base = name.replace(VIDEO_NAME, '');
  const clean = base
    .replace(/[._]/g, ' ')
    .replace(/\b(?:2160p|1080p|720p|480p|web[- ]?dl|bdrip|bluray|full hd)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (clean || base.trim() || 'Sin título').slice(0, 150).trim();
}
// Lo que está dentro de una carpeta «series» es un episodio de la serie que da nombre a la subcarpeta.
function seriesFrom(path) {
  const at = path.findIndex(part => /^series?$/i.test(part.trim()));
  return at < 0 ? '' : (path[at + 1] || 'Series').trim().slice(0, 180);
}

async function listChildren(drive, folders) {
  const byId = new Map(folders.map(folder => [folder.id, folder]));
  const query = {
    q: `trashed=false and (${folders.map(folder => `'${folder.id}' in parents`).join(' or ')})`,
    fields: LIST_FIELDS,
    pageSize: '1000',
    includeItemsFromAllDrives: 'true'
  };
  const found = [];
  let complete = true,
    pageToken = '';
  do {
    const page = await drive.get('files', pageToken ? { ...query, pageToken } : query);
    if (!page) {
      complete = false;
      break;
    }
    for (const file of page.files || []) {
      const folder =
        folders.length === 1 ? folders[0] : byId.get((file.parents || []).find(id => byId.has(id)));
      if (folder) found.push({ folder, file });
      else complete = false;
    }
    pageToken = page.nextPageToken || '';
  } while (pageToken);
  if (folders.length === 1) return { found, missing: complete ? [] : folders };
  // Google a veces responde vacío al preguntar por varias carpetas a la vez: entonces se leen una por una.
  if (complete && found.length) return { found, missing: [] };
  const each = { found: [], missing: [] };
  for (const folder of folders) {
    const one = await listChildren(drive, [folder]);
    each.found.push(...one.found);
    each.missing.push(...one.missing);
  }
  return each;
}

// Recorre la carpeta principal nivel a nivel y devuelve todos los vídeos que contiene.
export async function scanFolder(drive, rootId) {
  const videos = new Map(),
    folders = new Set([rootId]),
    skipped = [];
  let level = [{ id: rootId, path: [] }];
  for (let depth = 0; level.length && depth < MAX_DEPTH; depth++) {
    const next = [];
    for (let i = 0; i < level.length; i += FOLDERS_PER_QUERY) {
      const { found, missing } = await listChildren(drive, level.slice(i, i + FOLDERS_PER_QUERY));
      for (const folder of missing) {
        if (folder.id === rootId)
          throw new HttpError(
            409,
            'No encuentro tu carpeta de Google Drive. Elige otra vez la carpeta de las películas.'
          );
        skipped.push({ name: folder.path.at(-1), reason: 'No tengo acceso a esta carpeta' });
      }
      for (const { folder, file } of found) {
        const link = file.mimeType === SHORTCUT ? file.shortcutDetails || {} : null;
        const id = link ? link.targetId : file.id,
          type = String((link ? link.targetMimeType : file.mimeType) || '');
        if (!FILE_ID.test(id || '')) continue;
        if (type === FOLDER) {
          if (folders.has(id)) continue;
          folders.add(id);
          next.push({ id, path: [...folder.path, file.name] });
        } else if (type.startsWith('video/') || VIDEO_NAME.test(file.name)) {
          if (videos.has(id)) continue;
          videos.set(id, {
            id: 'gdrive-' + id,
            fileId: id,
            name: file.name,
            title: cleanTitle(file.name),
            seriesName: seriesFrom(folder.path),
            path: folder.path.join(' / ').slice(0, 500),
            height: Number(file.videoMediaMetadata?.height) || 0,
            size: Number(file.size) || 0,
            createdTime: String(file.createdTime || '')
          });
        } else if (Number(file.size) > LARGE_FILE)
          skipped.push({ name: file.name, reason: 'No es un vídeo' });
      }
    }
    level = next;
  }
  return { videos: [...videos.values()], folders, skipped };
}

// Averigua la carpeta principal subiendo desde un archivo del catálogo: «series / Serie / Temporada 1» son tres niveles.
export async function findRoot(drive, row) {
  const parts = String(row.path || '')
    .split(' / ')
    .filter(Boolean);
  let current = await drive.get('files/' + row.fileId, { fields: 'id,parents' });
  for (const name of parts.reverse()) {
    const parent = current?.parents?.[0];
    if (!parent) return null;
    current = await readFolder(drive, parent);
    if (!current || current.name !== name) return null;
  }
  const root = current?.parents?.[0];
  return root ? readFolder(drive, root) : null;
}
