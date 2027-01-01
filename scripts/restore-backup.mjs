// Convierte una copia de seguridad (backups/AAAA-MM-DD.json de R2) en un archivo SQL para restaurar D1.
//   node scripts/restore-backup.mjs copia.json > restore.sql
//   cd backend && npx wrangler d1 execute noctra2-db --remote --file ../restore.sql
// Usa INSERT OR REPLACE: no borra nada, solo recupera o actualiza filas.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ensureHiddenTable, metadataTable } from '../backend/src/lib/catalog.js';
import { ensureDriveFilesTable } from '../backend/src/lib/library.js';
import { episodeTable } from '../backend/src/lib/metadata.js';
import { ensureSuggestionTable } from '../backend/src/lib/suggestions.js';
import { ensureWatchTables } from '../backend/src/lib/watch.js';
import { ensureProfileTables } from '../backend/src/lib/profiles.js';

// Orden que respeta las claves foráneas (usuarios primero).
const ORDER = [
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

const literal = v => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  return "'" + String(v).replace(/'/g, "''") + "'";
};
const ident = name => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error('Nombre no válido en la copia: ' + name);
  return name;
};

// Obtiene las sentencias CREATE TABLE de las tablas que la aplicación crea al usarlas por primera vez.
async function lazySchemas() {
  const sqls = [];
  const rec = {
    prepare: sql => ({
      bind() {
        return this;
      },
      run: async () => sqls.push(sql),
      sql
    }),
    batch: async list => list.forEach(s => sqls.push(s.sql))
  };
  await metadataTable(rec);
  await ensureHiddenTable(rec);
  await ensureDriveFilesTable(rec);
  await episodeTable(rec);
  await ensureSuggestionTable(rec);
  await ensureWatchTables(rec);
  await ensureProfileTables(rec);
  return sqls;
}

export async function backupToSql(backup) {
  if (!backup || typeof backup !== 'object' || !backup.tables)
    throw new Error('No parece una copia de seguridad de ANTOO.');
  const out = ['-- Restauración generada desde una copia de ANTOO.'];
  for (const sql of await lazySchemas()) out.push(sql.trim().replace(/;?$/, ';'));
  const names = [
    ...ORDER.filter(t => t in backup.tables),
    ...Object.keys(backup.tables).filter(t => !ORDER.includes(t))
  ];
  for (const table of names) {
    for (const row of backup.tables[table]) {
      const cols = Object.keys(row).map(ident);
      out.push(
        `INSERT OR REPLACE INTO ${ident(table)}(${cols.join(',')}) VALUES(${cols.map(c => literal(row[c])).join(',')});`
      );
    }
  }
  return out.join('\n') + '\n';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) {
    console.error('Uso: node scripts/restore-backup.mjs copia.json > restore.sql');
    process.exit(1);
  }
  process.stdout.write(await backupToSql(JSON.parse(fs.readFileSync(file, 'utf8'))));
}
