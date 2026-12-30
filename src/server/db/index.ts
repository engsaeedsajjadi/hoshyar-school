import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "../env";
import { connectionConfig } from "./connection";
import * as schema from "./schema";

const g = globalThis as unknown as { __hsPool?: Pool; __hsDb?: NodePgDatabase<typeof schema> };

export function pool(): Pool {
  g.__hsPool ??= new Pool({
    ...connectionConfig(env().DATABASE_URL, env().DATABASE_CA_CERT), max: env().DB_POOL_MAX, idleTimeoutMillis: 20_000, connectionTimeoutMillis: 15_000,
  });
  return g.__hsPool;
}
export type Database = NodePgDatabase<typeof schema>;
/** Works for both the pool and an open transaction. */
export type Tx = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

export const db: Database = new Proxy({} as Database, {
  get(_t, prop) {
    g.__hsDb ??= drizzle(pool(), { schema });
    const v = g.__hsDb[prop as keyof Database] as unknown;
    return typeof v === "function" ? v.bind(g.__hsDb) : v;
  },
});
export { schema };
