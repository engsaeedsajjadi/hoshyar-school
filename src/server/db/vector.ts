import type { Pool, PoolClient } from "pg";

/** Adds the pgvector column when the database server offers the extension. Safe to run every time. */
export async function ensureVector(client: Pool | PoolClient): Promise<boolean> {
  const { rows } = await client.query("select 1 from pg_available_extensions where name = 'vector'");
  if (!rows.length) return false;
  try {
    await client.query("create extension if not exists vector");
    await client.query("alter table source_chunks add column if not exists embedding vector");
    return true;
  } catch (e) {
    console.warn("pgvector is available but could not be enabled:", (e as Error).message);
    return false;
  }
}

let known: boolean | undefined;
export async function hasVector(pool: Pool): Promise<boolean> {
  if (known === undefined) {
    const { rows } = await pool.query("select 1 from information_schema.columns where table_name = 'source_chunks' and column_name = 'embedding'");
    known = rows.length > 0;
  }
  return known;
}
