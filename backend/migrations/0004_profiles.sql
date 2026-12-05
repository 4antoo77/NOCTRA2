-- Perfiles por cuenta: progreso, «Mi lista» y títulos vistos separados por persona.
-- (El Worker también crea estas tablas solo al primer uso; esta migración es equivalente.)
CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  avatar TEXT NOT NULL DEFAULT 'a1',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_profiles_user ON profiles(user_id,id);
CREATE TABLE IF NOT EXISTS profile_progress (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL,
  position REAL NOT NULL DEFAULT 0,
  duration REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(profile_id,media_id)
);
CREATE INDEX IF NOT EXISTS idx_profile_progress_updated ON profile_progress(profile_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS profile_favorites (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(profile_id,item_key)
);
CREATE TABLE IF NOT EXISTS profile_watched (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(profile_id,media_id)
);
