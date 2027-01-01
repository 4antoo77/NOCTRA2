import test from 'node:test';
import assert from 'node:assert/strict';
import { now } from '../backend/src/lib/util.js';
import { users } from '../backend/src/lib/users.js';
import { adminActivity } from '../backend/src/lib/watch.js';
import { createD1 } from './helpers/d1.mjs';

function seed() {
  const DB = createD1(),
    t = now();
  DB.sqlite.exec(`
    INSERT INTO users(id,username,password_hash,salt,role,created_at) VALUES
      (1,'admin','x','x','admin',1),(2,'ana','x','x','viewer',1),(3,'luis','x','x','viewer',1);
    INSERT INTO profiles(id,user_id,name,created_at) VALUES(1,2,'ana',1),(2,2,'peque',1);
    INSERT INTO profile_progress(profile_id,media_id,position,duration,updated_at) VALUES(2,'gdrive-AAAAAAAAAAA1',10,100,${t - 50});
    INSERT INTO catalog(id,title,poster,file_id,series_name,path,updated_at) VALUES
      ('gdrive-AAAAAAAAAAA1','Alfa','https://x/a.jpg','AAAAAAAAAAA1','','peliculas',1),
      ('gdrive-AAAAAAAAAAB1','uno.s01e01','','AAAAAAAAAAB1','Serie Uno','series / Serie Uno / temporada 1',1),
      ('gdrive-AAAAAAAAAAB2','uno.s01e02','','AAAAAAAAAAB2','Serie Uno','series / Serie Uno / temporada 1',1);
    INSERT INTO watch_events(user_id,media_id,event_type,error_code,created_at) VALUES
      (2,'gdrive-AAAAAAAAAAA1','play','',${t - 900}),
      (2,'gdrive-AAAAAAAAAAB1','play','',${t - 800}),
      (3,'gdrive-AAAAAAAAAAB2','play','',${t - 700}),
      (3,'gdrive-AAAAAAAAAAB2','error','NETWORK',${t - 600});
  `);
  return { DB, t };
}

test('actividad: los episodios cuentan para su serie y los fallos dicen qué episodio fue', async () => {
  const { DB } = seed();
  DB.sqlite.exec(
    `INSERT INTO metadata_match(item_key,status,payload_json,checked_at) VALUES('tv:serie uno','auto','{"title":"La serie"}',1)`.replace(
      'INSERT',
      "CREATE TABLE IF NOT EXISTS metadata_match (item_key TEXT PRIMARY KEY, status TEXT NOT NULL, tmdb_id INTEGER, payload_json TEXT NOT NULL DEFAULT '{}', checked_at INTEGER NOT NULL);INSERT"
    )
  );
  const body = await (await adminActivity(DB, new Request('https://x/api/admin/activity?days=7'))).json();
  assert.deepEqual(
    body.topTitles.map(t => [t.title, t.type, t.plays, t.viewers]),
    [
      ['La serie', 'tv', 2, 2],
      ['Alfa', 'movie', 1, 1]
    ]
  );
  assert.equal(body.recentErrors[0].title, 'La serie · T1 E2');
  assert.equal(body.recentErrors[0].path, undefined);
});

test('usuarios: muestra perfiles y la última vez que cada uno vio algo', async () => {
  const { DB, t } = seed();
  const { users: list } = await (await users(DB)).json();
  const by = Object.fromEntries(list.map(u => [u.username, u]));
  assert.equal(by.admin.lastPlay, 0);
  assert.equal(by.ana.lastPlay, t - 50, 'cuenta lo que ve cualquier perfil de la cuenta');
  assert.equal(by.ana.profiles, 2);
  assert.equal(by.luis.lastPlay, t - 600);
  assert.equal(by.ana.password_hash, undefined);
});
