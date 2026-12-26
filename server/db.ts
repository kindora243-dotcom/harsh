import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import pg from "pg";
import { PGlite } from "@electric-sql/pglite";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
export interface Queryable {
  query(sql: string, params?: unknown[]): Promise<Row[]>;
}
export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function postgres(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  pool.on("error", (e) => console.error("Database connection error:", e.message));
  return {
    query: async (sql, params) => (await pool.query(sql, params)).rows,
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const out = await fn({ query: async (s, p) => (await client.query(s, p)).rows });
        await client.query("commit");
        return out;
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

function embedded(dir?: string): Db {
  if (dir) mkdirSync(dir, { recursive: true });
  const lite = new PGlite(dir);
  return {
    query: async (sql, params) => (await lite.query<Row>(sql, params)).rows,
    tx: (fn) =>
      lite.transaction((t) =>
        fn({ query: async (s, p) => (await t.query<Row>(s, p)).rows }),
      ) as ReturnType<typeof fn>,
    close: () => lite.close(),
  };
}

async function migrate(db: Db) {
  const dir = new URL("./migrations/", import.meta.url);
  await db.tx(async (q) => {
    await q.query("select pg_advisory_xact_lock(726354)");
    await q.query("create schema if not exists schoolhub");
    await q.query("create table if not exists schoolhub.migrations (name text primary key)");
    await q.query("alter table schoolhub.migrations enable row level security");
    const done = new Set((await q.query("select name from schoolhub.migrations")).map((r) => r.name));
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(file)) continue;
      const sql = readFileSync(new URL(file, dir), "utf8").replace(/--.*$/gm, "");
      for (const statement of sql.split(";")) if (statement.trim()) await q.query(statement);
      await q.query("insert into schoolhub.migrations values ($1)", [file]);
    }
  });
}

/** Pass { memory: true } in tests for a throwaway database. */
export async function openDb(opts: { url?: string; dir?: string; memory?: boolean }): Promise<Db> {
  const db = opts.url ? postgres(opts.url) : embedded(opts.memory ? undefined : opts.dir);
  await migrate(db);
  return db;
}

export function openDbFromEnv(): Promise<Db> {
  const { DATABASE_URL, PGLITE_DIR, NODE_ENV } = process.env;
  if (NODE_ENV === "production" && !DATABASE_URL && !PGLITE_DIR)
    throw new Error("Set DATABASE_URL (Postgres) or PGLITE_DIR (folder on a persistent disk). See .env.example.");
  return openDb({ url: DATABASE_URL, dir: PGLITE_DIR || "data/pg" });
}
