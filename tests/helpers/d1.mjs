// Adaptador mínimo de D1 sobre node:sqlite para probar el Worker con SQL real.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { DatabaseSync } = require('node:sqlite');
const MIGRATIONS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../backend/migrations');

export function createD1() {
  const sqlite = new DatabaseSync(':memory:');
  for (const f of fs
    .readdirSync(MIGRATIONS)
    .filter(n => n.endsWith('.sql'))
    .sort())
    sqlite.exec(fs.readFileSync(path.join(MIGRATIONS, f), 'utf8'));
  const stmt = (sql, params = []) => ({
    sql,
    bind: (...args) => stmt(sql, args),
    async first() {
      return sqlite.prepare(sql).get(...params) ?? null;
    },
    async all() {
      return { results: sqlite.prepare(sql).all(...params) };
    },
    async run() {
      const r = sqlite.prepare(sql).run(...params);
      return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    }
  });
  return {
    sqlite,
    prepare: sql => stmt(sql),
    async batch(list) {
      const out = [];
      for (const s of list) out.push(await s.run());
      return out;
    }
  };
}

// Bucket R2 en memoria.
export function createR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, value) {
      objects.set(key, String(value));
    },
    async list({ prefix = '' } = {}) {
      return { objects: [...objects.keys()].filter(k => k.startsWith(prefix)).map(key => ({ key })) };
    },
    async delete(keys) {
      for (const k of [].concat(keys)) objects.delete(k);
    }
  };
}
