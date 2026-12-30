import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

type Rows = Record<string, unknown>[];
type Query = (sql: string, params?: unknown[]) => Promise<Rows>;
type Db = { query: Query; script: (sql: string) => Promise<void>; tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T> };
export const DATA = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || 'data');

// Next перезагружает модули при разработке, поэтому соединение живёт в globalThis.
const g = globalThis as { __db?: Promise<Db> };

async function connect(): Promise<Db> {
  if (process.env.DATABASE_URL) {
    const { Pool } = await import('pg'); const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    return { query: async (s, p) => (await pool.query(s, p)).rows, script: async s => { await pool.query(s); }, tx: async fn => { const c = await pool.connect(); try { await c.query('begin'); const r = await fn(async (s, p) => (await c.query(s, p)).rows); await c.query('commit'); return r; } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); } } };
  }
  const { PGlite } = await import('@electric-sql/pglite'); await mkdir(DATA, { recursive: true });
  const lite = await PGlite.create(process.env.DB_MEMORY ? 'memory://' : path.join(DATA, 'pg'));
  return { query: async (s, p) => (await lite.query<Record<string, unknown>>(s, p)).rows, script: async s => { await lite.exec(s); }, tx: fn => lite.transaction(t => fn(async (s, p) => (await t.query<Record<string, unknown>>(s, p)).rows)) };
}

async function open(): Promise<Db> {
  const db = await connect(), dir = path.resolve('migrations');
  await db.script('create table if not exists migrations (name text primary key, at timestamptz not null default now())');
  const done = new Set((await db.query('select name from migrations')).map(r => r.name));
  for (const f of (await readdir(dir)).filter(f => f.endsWith('.sql')).sort()) if (!done.has(f)) {
    await db.script(`begin;\n${await readFile(path.join(dir, f), 'utf8')}\ninsert into migrations(name) values ('${f.replace(/'/g, '')}');\ncommit;`);
  }
  return db;
}

const db = () => g.__db ??= open().catch(e => { g.__db = undefined; throw e; });
export type Sql = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;
export const sql: Sql = async <T>(text: string, params: unknown[] = []) => await (await db()).query(text, params) as T[];
/** Все запросы внутри выполняются вместе или не выполняются вовсе. */
export const tx = async <T>(fn: (q: Sql) => Promise<T>): Promise<T> => (await db()).tx(q => fn((async (text: string, params: unknown[] = []) => await q(text, params)) as Sql));
