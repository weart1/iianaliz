import { mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

type Rows = Record<string, unknown>[];
type Db = { query: (sql: string, params?: unknown[]) => Promise<Rows>; script: (sql: string) => Promise<void> };
export const DATA = path.resolve(/* turbopackIgnore: true */ process.env.DATA_DIR || 'data');

// Next перезагружает модули при разработке, поэтому соединение живёт в globalThis.
const g = globalThis as { __db?: Promise<Db> };

async function connect(): Promise<Db> {
  if (process.env.DATABASE_URL) {
    const { Pool } = await import('pg'); const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    return { query: async (s, p) => (await pool.query(s, p)).rows, script: async s => { await pool.query(s); } };
  }
  const { PGlite } = await import('@electric-sql/pglite'); await mkdir(DATA, { recursive: true });
  const lite = await PGlite.create(process.env.DB_MEMORY ? 'memory://' : path.join(DATA, 'pg'));
  return { query: async (s, p) => (await lite.query<Record<string, unknown>>(s, p)).rows, script: async s => { await lite.exec(s); } };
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

export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  g.__db ??= open().catch(e => { g.__db = undefined; throw e; });
  return await (await g.__db).query(text, params) as T[];
}
