-- Foto propia por perfil (data URL reducida por el navegador). El Worker también crea la tabla solo al primer uso.
CREATE TABLE IF NOT EXISTS profile_photos (
  profile_id INTEGER PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  photo TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
