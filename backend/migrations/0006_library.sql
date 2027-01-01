-- Catálogo desde la carpeta de Google Drive: títulos que el administrador oculta y nombre original de cada archivo.
-- (El Worker también crea estas tablas solo al abrir el panel; esta migración es equivalente.)
CREATE TABLE IF NOT EXISTS catalog_hidden (
  item_key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS drive_files (
  file_id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
