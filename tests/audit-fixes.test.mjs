import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import worker, {
  loginPassValid,
  passValid,
  userValid,
  timingSafeEqualStr,
  cors,
  saveCatalog,
  metadataStatus,
  getDriveAccessToken
} from '../backend/src/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createMockDB(handlers = {}) {
  const executed = [];
  const makeStmt = (sql, params = []) => ({
    sql,
    params,
    bind(...args) {
      return makeStmt(sql, args);
    },
    async first() {
      executed.push({ op: 'first', sql, params });
      if (handlers.first) return handlers.first(sql, params);
      return null;
    },
    async all() {
      executed.push({ op: 'all', sql, params });
      if (handlers.all) return handlers.all(sql, params);
      return { results: [] };
    },
    async run() {
      executed.push({ op: 'run', sql, params });
      if (handlers.run) return handlers.run(sql, params);
      return { meta: { changes: 1 } };
    }
  });
  return {
    executed,
    prepare(sql) {
      return makeStmt(sql, []);
    },
    async batch(stmts) {
      executed.push({ op: 'batch', count: stmts.length, sqls: stmts.map(s => s.sql) });
      if (handlers.batch) return handlers.batch(stmts);
      return stmts.map(() => ({ success: true }));
    }
  };
}

test('Backend password validation: loginPassValid keeps legacy >=4 while passValid enforces >=8', () => {
  assert.equal(loginPassValid('123'), false);
  assert.equal(loginPassValid('1234'), true);
  assert.equal(passValid('1234567'), false);
  assert.equal(passValid('12345678'), true);
  assert.equal(passValid('x'.repeat(129)), false);
  assert.equal(userValid('ab'), false);
  assert.equal(userValid('admin_01'), true);
});

test('Backend timingSafeEqualStr compares strings accurately including length mismatches', () => {
  assert.equal(timingSafeEqualStr('secret-123', 'secret-123'), true);
  assert.equal(timingSafeEqualStr('secret-123', 'secret-124'), false);
  assert.equal(timingSafeEqualStr('short', 'much-longer'), false);
  assert.equal(timingSafeEqualStr('', ''), true);
});

test('Backend CORS allows Range requests and exposes streaming headers', () => {
  const req = new Request('https://api.example.com/api/media/gdrive-1', {
    headers: { Origin: 'https://antooserver.win' }
  });
  const headers = cors(req, { PAGES_ORIGIN: 'https://antooserver.win' });
  assert.equal(headers['Access-Control-Allow-Origin'], 'https://antooserver.win');
  assert.match(headers['Access-Control-Allow-Headers'], /\bRange\b/);
  assert.match(headers['Access-Control-Expose-Headers'], /\bContent-Range\b/);
  assert.match(headers['Access-Control-Expose-Headers'], /\bAccept-Ranges\b/);
});

test('Backend fetch returns 400 on invalid JSON and invalid URI encoding, 413 on oversized body', async () => {
  const env = {
    PAGES_ORIGIN: 'https://antooserver.win',
    DB: createMockDB()
  };
  const ctx = { waitUntil() {} };

  const badJsonReq = new Request('https://api.example.com/api/login', {
    method: 'POST',
    headers: { Origin: 'https://antooserver.win', 'Content-Type': 'application/json' },
    body: '{broken-json'
  });
  const badJsonRes = await worker.fetch(badJsonReq, env, ctx);
  assert.equal(badJsonRes.status, 400);

  const hugeReq = new Request('https://api.example.com/api/login', {
    method: 'POST',
    headers: { Origin: 'https://antooserver.win', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'a', password: 'x'.repeat(2_200_000) })
  });
  const hugeRes = await worker.fetch(hugeReq, env, ctx);
  assert.equal(hugeRes.status, 413);

  const badUriReq = new Request('https://api.example.com/api/media/%E0%A4%A', {
    method: 'GET',
    headers: { Origin: 'https://antooserver.win' }
  });
  const badUriRes = await worker.fetch(badUriReq, env, ctx);
  assert.equal(badUriRes.status, 400);
});

test('Backend setup enforces rate limit and rejects wrong BOOTSTRAP_SECRET with 403', async () => {
  let failures = 0;
  const nowSec = Math.floor(Date.now() / 1000);
  const db = createMockDB({
    first(sql) {
      if (sql.includes('FROM attempts')) return failures ? { failures, window_start: nowSec } : null;
      if (sql.includes("role='admin'")) return null;
      return null;
    },
    run(sql) {
      if (sql.includes('INTO attempts')) failures++;
      return { meta: { changes: 1 } };
    }
  });
  const env = { PAGES_ORIGIN: 'https://antooserver.win', BOOTSTRAP_SECRET: 'correct-secret', DB: db };
  const ctx = { waitUntil() {} };

  const req = new Request('https://api.example.com/api/setup', {
    method: 'POST',
    headers: {
      Origin: 'https://antooserver.win',
      'CF-Connecting-IP': '198.51.100.7',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ secret: 'wrong-secret', username: 'admin', password: 'password123' })
  });
  const res = await worker.fetch(req, env, ctx);
  assert.equal(res.status, 403);
  assert.equal(failures, 1);

  failures = 6;
  const reqLimited = new Request('https://api.example.com/api/setup', {
    method: 'POST',
    headers: {
      Origin: 'https://antooserver.win',
      'CF-Connecting-IP': '198.51.100.7',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ secret: 'correct-secret', username: 'admin', password: 'password123' })
  });
  const limitedRes = await worker.fetch(reqLimited, env, ctx);
  assert.equal(limitedRes.status, 429);
});

test('Backend saveCatalog deduplicates before 1000-item limit and blocks accidental empty wipe', async () => {
  const db = createMockDB({
    all(sql) {
      if (sql.includes('FROM movies')) return { results: [] };
      return { results: [] };
    }
  });

  // Accidental empty catalog wipe rejected without allowEmpty: true
  const emptyReq = new Request('https://api.example.com/api/admin/catalog', {
    method: 'PUT',
    body: JSON.stringify({ movies: [] })
  });
  const emptyRes = await saveCatalog(db, emptyReq);
  assert.equal(emptyRes.status, 400);

  // 1200 raw entries with 600 unique fileIds should succeed after deduplication
  const dupMovies = [];
  for (let i = 0; i < 600; i++) {
    const fid = 'fileId_' + String(i).padStart(8, '0');
    dupMovies.push({ fileId: fid, title: 'Movie ' + i });
    dupMovies.push({ fileId: fid, title: 'Movie ' + i + ' duplicate' });
  }
  const dedupReq = new Request('https://api.example.com/api/admin/catalog', {
    method: 'PUT',
    body: JSON.stringify({ movies: dupMovies })
  });
  const dedupRes = await saveCatalog(db, dedupReq);
  assert.equal(dedupRes.status, 200);
  const body = await dedupRes.json();
  assert.equal(body.count, 600);
});

test('Backend metadataStatus counts stale retry and working rows as pending', async () => {
  const stale = Math.floor(Date.now() / 1000) - 900;
  const fresh = Math.floor(Date.now() / 1000) - 30;
  const db = createMockDB({
    all(sql) {
      if (sql.includes("WHERE series_name!=''")) {
        return { results: [] };
      }
      if (sql.includes('FROM catalog')) {
        return {
          results: [
            { fileId: 'f1', title: 'Movie A', seriesName: '', year: '2024' },
            { fileId: 'f2', title: 'Movie B', seriesName: '', year: '2024' },
            { fileId: 'f3', title: 'Movie C', seriesName: '', year: '2024' },
            { fileId: 'f4', title: 'Movie D', seriesName: '', year: '2024' }
          ]
        };
      }
      if (sql.includes('FROM metadata_match')) {
        return {
          results: [
            {
              item_key: 'movie:f1',
              status: 'auto',
              checked_at: fresh,
              tmdb_id: 101,
              payload_json: '{"backdrop":"https://img/a.jpg"}'
            },
            { item_key: 'movie:f2', status: 'retry', checked_at: stale, tmdb_id: null, payload_json: '{}' },
            { item_key: 'movie:f3', status: 'working', checked_at: stale, tmdb_id: null, payload_json: '{}' },
            { item_key: 'movie:f4', status: 'retry', checked_at: fresh, tmdb_id: null, payload_json: '{}' }
          ]
        };
      }
      return { results: [] };
    }
  });

  const status = await metadataStatus(db, { TMDB_READ_ACCESS_TOKEN: 'tok' });
  assert.equal(status.total, 4);
  assert.equal(status.completed, 1);
  // Movie B (stale retry) + Movie C (stale working) are now counted as pending!
  assert.equal(status.pending, 2);
  assert.equal(status.working, 1);
});

test('Backend getDriveAccessToken caches token across repeated calls', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ access_token: 'tok-cached-123', expires_in: 3600 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  try {
    const env = {
      GOOGLE_CLIENT_ID: 'cid-test',
      GOOGLE_CLIENT_SECRET: 'csec-test',
      GOOGLE_REFRESH_TOKEN: 'rtok-test'
    };
    const t1 = await getDriveAccessToken(env);
    const t2 = await getDriveAccessToken(env);
    assert.equal(t1, 'tok-cached-123');
    assert.equal(t2, 'tok-cached-123');
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Frontend watch-state.js: readPlayerMetrics supports .duration fallback and syncFromServer respects completed items', async () => {
  const storage = new Map();
  const requests = [];
  const sandbox = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Map,
    JSON,
    setInterval: () => 1,
    clearInterval: () => {},
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      createElement: () => ({
        setAttribute() {},
        append() {},
        style: {}
      })
    },
    window: {
      addEventListener() {},
      noctraCloud: {
        user: { id: 42 },
        async request(url, opts = {}) {
          requests.push({ url, opts });
          if (url === '/api/watch/progress' && !opts.method) {
            return { progress: [] }; // Server deleted completed 'done1'
          }
          return { ok: true };
        }
      }
    }
  };
  sandbox.globalThis = sandbox;
  const code = fs.readFileSync(path.join(ROOT, 'watch-state.js'), 'utf8');
  vm.runInNewContext(code, sandbox);

  const ws = sandbox.window.noctraWatchState;
  assert.ok(ws, 'noctraWatchState should be mounted');

  // 1. Movi-player style properties (.currentTime / .duration, no .getDuration())
  const moviMetrics = ws.readPlayerMetrics({ currentTime: 120, duration: 3600, ended: false }, 1);
  assert.equal(moviMetrics.position, 120);
  assert.equal(moviMetrics.duration, 3600);

  // 2. AVPlayer style methods (.getCurrentTime() / .getDuration() in ms)
  const avMetrics = ws.readPlayerMetrics(
    { getCurrentTime: () => 90000, getDuration: () => 1800000, getStatus: () => 6 },
    1000
  );
  assert.equal(avMetrics.position, 90);
  assert.equal(avMetrics.duration, 1800);

  // 3. syncFromServer should push dirty offline record, NOT resurrect clean record deleted on server
  storage.set(
    'noctra2.watch-progress.42',
    JSON.stringify([
      { fileId: 'doneOnOtherDevice', position: 600, duration: 1200, updated: 1000, dirty: false },
      { fileId: 'offlineProgress', position: 300, duration: 1200, updated: 2000, dirty: true }
    ])
  );

  await ws.syncFromServer();
  const posts = requests.filter(r => r.opts?.method === 'POST');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].opts.body.mediaId, 'gdrive-offlineProgress');

  const saved = JSON.parse(storage.get('noctra2.watch-progress.42'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].fileId, 'offlineProgress');
  assert.equal(saved[0].dirty, false);
});

test('Frontend avplayer-main.js does not overwrite sibling player modules and resolves WASM URLs cleanly', () => {
  const sentinelFS = { marker: 'original-fullscreen' };
  const sentinelES = { marker: 'original-es' };
  const sentinelCap = { marker: 'original-captions' };
  const sandbox = {
    console,
    Uint8Array,
    WebAssembly,
    Number,
    String,
    Boolean,
    Set,
    Object,
    BigInt,
    Math,
    Promise,
    navigator: { userAgent: 'Mozilla/5.0', maxTouchPoints: 0 },
    document: { documentElement: { classList: { remove() {} } } },
    window: {
      noctraPlayerFullscreen: sentinelFS,
      antooAvplayerSpanish: sentinelES,
      antooAVCaptions: sentinelCap
    }
  };
  sandbox.globalThis = sandbox;
  const code = fs.readFileSync(path.join(ROOT, 'avplayer-main.js'), 'utf8');
  vm.runInNewContext(code, sandbox);

  assert.strictEqual(sandbox.window.noctraPlayerFullscreen, sentinelFS);
  assert.strictEqual(sandbox.window.antooAvplayerSpanish, sentinelES);
  assert.strictEqual(sandbox.window.antooAVCaptions, sentinelCap);
  assert.equal(typeof sandbox.window.antooAVPlayerMain?.start, 'function');
  assert.equal(typeof sandbox.window.antooAVPlayerMain?.stop, 'function');
  const h264Url = sandbox.window.antooAVPlayerMain.resolveWasmUrl('decoder', 27);
  assert.match(h264Url, /\/decode\/h264(?:-simd)?\.wasm$/);
  assert.equal(sandbox.window.antooAVPlayerMain.resolveWasmUrl('decoder', 999999), undefined);
});
