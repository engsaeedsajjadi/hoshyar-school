import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { AppError } from "./errors";

const { rateLimits } = schema;
const windowStart = (sec: number) => new Date(Math.floor(Date.now() / (sec * 1000)) * sec * 1000);

/** Counts one hit in a fixed window and returns the new total. Shared by all app instances through Postgres. */
export async function hit(key: string, windowSec: number): Promise<number> {
  const [row] = await db.insert(rateLimits).values({ key, windowStart: windowStart(windowSec), count: 1 })
    .onConflictDoUpdate({ target: [rateLimits.key, rateLimits.windowStart], set: { count: sql`${rateLimits.count} + 1` } })
    .returning({ count: rateLimits.count });
  return row.count;
}
export async function peek(key: string, windowSec: number): Promise<number> {
  const [row] = await db.select({ count: rateLimits.count }).from(rateLimits)
    .where(and(eq(rateLimits.key, key), gte(rateLimits.windowStart, windowStart(windowSec))));
  return row?.count ?? 0;
}
export const clear = (key: string) => db.delete(rateLimits).where(eq(rateLimits.key, key));
export const purgeOldWindows = () => db.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(Date.now() - 2 * 86_400_000)));

export async function enforce(key: string, max: number, windowSec: number) {
  if ((await hit(key, windowSec)) > max) throw new AppError(429, "rate_limited", "درخواست‌ها زیاد شد. کمی صبر کنید و دوباره امتحان کنید.");
}
