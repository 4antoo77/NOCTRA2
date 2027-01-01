// Google Drive de mentira: responde a las mismas llamadas que usa el Worker (token, files.list, files.get).
const FOLDER = 'application/vnd.google-apps.folder';
const SHORTCUT = 'application/vnd.google-apps.shortcut';
const pad = (prefix, n) => prefix + String(n).padStart(12, '0') + 'xyz';

export function createDrive() {
  const files = new Map();
  let serial = 0;
  const drive = {
    files,
    calls: [],
    // Fallos que se pueden provocar desde una prueba.
    failures: [],
    emptyMultiQuery: false,
    hidden: new Set(),
    folder(name, parent, extra = {}) {
      return drive.add({ name, mimeType: FOLDER, ...extra }, parent, 'dir');
    },
    video(name, parent, extra = {}) {
      return drive.add(
        {
          name,
          mimeType: 'video/x-matroska',
          size: '4000000000',
          videoMediaMetadata: { width: 1920, height: 1080 },
          ...extra
        },
        parent,
        'vid'
      );
    },
    shortcut(name, parent, target) {
      return drive.add(
        {
          name,
          mimeType: SHORTCUT,
          shortcutDetails: { targetId: target.id, targetMimeType: target.mimeType }
        },
        parent,
        'lnk'
      );
    },
    add(file, parent, prefix) {
      serial++;
      const item = {
        id: pad(prefix, serial),
        parents: parent ? [parent.id] : [],
        createdTime: new Date(Date.UTC(2026, 0, 1, 0, serial)).toISOString(),
        trashed: false,
        ...file
      };
      files.set(item.id, item);
      return item;
    },
    // Igual que Drive: borrar una carpeta manda a la papelera todo lo que contiene.
    trash(file) {
      file.trashed = true;
      for (const child of files.values())
        if (child.parents.includes(file.id) && !child.trashed) drive.trash(child);
    },
    restore(file) {
      file.trashed = false;
    },
    async fetch(input) {
      const url = new URL(String(input?.url || input));
      if (url.hostname === 'oauth2.googleapis.com')
        return Response.json({ access_token: 'acceso-de-prueba', expires_in: 3600 });
      if (url.hostname !== 'www.googleapis.com') return null;
      drive.calls.push(url.pathname + url.search);
      const failure = drive.failures.shift();
      if (failure === 'network') throw new TypeError('fetch failed');
      if (failure)
        return Response.json({ error: { errors: [{ reason: failure.reason }] } }, { status: failure.status });
      if (url.pathname === '/drive/v3/about')
        return Response.json({ storageQuota: { usage: '700000000000', limit: '2000000000000' } });
      const id = /^\/drive\/v3\/files\/(.+)$/.exec(url.pathname)?.[1];
      if (id) {
        const file = files.get(id);
        return file
          ? Response.json(file)
          : Response.json({ error: { status: 'NOT_FOUND' } }, { status: 404 });
      }
      const parents = [...(url.searchParams.get('q') || '').matchAll(/'([^']+)' in parents/g)].map(m => m[1]);
      if (parents.some(p => !files.has(p))) return Response.json({ error: {} }, { status: 404 });
      if (drive.emptyMultiQuery && parents.length > 1) return Response.json({ files: [] });
      const all = [...files.values()].filter(
        f => !f.trashed && !drive.hidden.has(f.id) && f.parents.some(p => parents.includes(p))
      );
      // Páginas de 4 para comprobar también la paginación.
      const start = Number(url.searchParams.get('pageToken')) || 0,
        size = drive.pageSize || 1000,
        page = all.slice(start, start + size);
      return Response.json({
        files: page,
        ...(start + size < all.length ? { nextPageToken: String(start + size) } : {})
      });
    }
  };
  return drive;
}

// Sustituye fetch por el Drive de mentira (y por lo que se le añada) mientras dura la función.
export async function withDrive(drive, run, other = async () => null) {
  const real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const answer =
      (await drive.fetch(input, init)) || (await other(new URL(String(input?.url || input)), init));
    if (!answer) throw new Error('Petición inesperada: ' + String(input?.url || input));
    return answer;
  };
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}
export const DRIVE_ENV = {
  GOOGLE_CLIENT_ID: 'cliente',
  GOOGLE_CLIENT_SECRET: 'secreto',
  GOOGLE_REFRESH_TOKEN: 'acceso-permanente',
  STREAM_SIGNING_KEY: 'firma-de-prueba'
};
