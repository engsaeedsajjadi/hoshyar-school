/** Applies the SQL migrations, turns on pgvector when the server has it, and closes the tables to Supabase's public Data API. */
import "./load-env";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { connectionConfig } from "../src/server/db/connection";
import { ensureVector } from "../src/server/db/vector";

const url = process.env.MIGRATE_DATABASE_URL || process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL تنظیم نشده است."); process.exit(1); }
const client = new Client(connectionConfig(url, process.env.DATABASE_CA_CERT));

async function main() {
  await client.connect();
  // One migrator at a time, also when several containers start together.
  await client.query("select pg_advisory_lock(7140700)");
  await migrate(drizzle(client), { migrationsFolder: path.resolve("drizzle") });
  const vector = await ensureVector(client as never);
  // Supabase publishes every table of "public" through its REST API. Row level security without any policy
  // closes that door; this app connects as the owner of the tables, which is not affected.
  const { rows: tables } = await client.query<{ t: string }>("select quote_ident(tablename) as t from pg_tables where schemaname = 'public' and tableowner = current_user");
  for (const { t } of tables) await client.query(`alter table public.${t} enable row level security`);
  const { rows: roles } = await client.query<{ r: string }>("select rolname as r from pg_roles where rolname in ('anon', 'authenticated')");
  for (const { r } of roles) {
    await client.query(`revoke all on all tables in schema public from ${r}`);
    await client.query(`alter default privileges in schema public revoke all on tables from ${r}`);
  }
  console.log(`migrations: ok, tables: ${tables.length}, pgvector: ${vector ? "on" : "not available (keyword search only)"}`);
}
main().then(() => client.end(), async (e) => { console.error("migration failed:", (e as Error).message); await client.end().catch(() => {}); process.exit(1); });
