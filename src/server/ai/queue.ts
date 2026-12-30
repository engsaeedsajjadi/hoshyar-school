import { and, eq, lt, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { env } from "../env";
import { AppError } from "../errors";

const { aiQueue: t } = schema;
const LOCK = 7_140_701; // advisory lock number of this queue
const WAIT_LEASE = 10_000;
/** Longer than any request can take, so a crashed server frees its place by itself. */
const runLease = () => env().AI_REQUEST_TIMEOUT_MS * 2 + 60_000;
const soon = (ms: number) => sql`now() + ${ms} * interval '1 millisecond'`;

/**
 * Waits for one of AI_MAX_CONCURRENCY places. Lessons (priority 0) go before
 * background work (priority 1); within one priority, first come first served.
 */
export async function enterQueue(priority: 0 | 1, opts: { signal?: AbortSignal; onWait?: (position: number) => void } = {}): Promise<() => Promise<void>> {
  const max = env().AI_MAX_CONCURRENCY, deadline = Date.now() + env().AI_QUEUE_TIMEOUT_MS;
  const [{ id }] = await db.insert(t).values({ priority, leaseUntil: soon(WAIT_LEASE) }).returning({ id: t.id });
  const leave = async () => { await db.delete(t).where(eq(t.id, id)); };
  let last = -1;
  try {
    for (;;) {
      opts.signal?.throwIfAborted();
      const position = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(${LOCK})`);
        await tx.delete(t).where(and(lt(t.leaseUntil, sql`now()`), sql`${t.id} <> ${id}`));
        const { rows } = await tx.execute<{ running: number; ahead: number }>(sql`
          select (select count(*)::int from ${t} where running) as running,
                 (select count(*)::int from ${t} w, ${t} me where me.id = ${id} and not w.running and (w.priority, w.created_at, w.id) < (me.priority, me.created_at, me.id)) as ahead`);
        const free = max - rows[0].running;
        if (rows[0].ahead < free) { await tx.update(t).set({ running: true, leaseUntil: soon(runLease()) }).where(eq(t.id, id)); return 0; }
        await tx.update(t).set({ leaseUntil: soon(WAIT_LEASE) }).where(eq(t.id, id));
        return rows[0].ahead - free + 1;
      });
      if (position === 0) return leave;
      if (Date.now() > deadline) throw new AppError(503, "queue_timeout", "الان معلم‌ها خیلی سرشان شلوغ است. چند دقیقه دیگر دوباره امتحان کن.");
      if (position !== last) opts.onWait?.((last = position));
      await new Promise((r) => setTimeout(r, 250 + Math.random() * 250));
    }
  } catch (e) { await leave(); throw e; }
}
export async function queueStatus() {
  const { rows } = await db.execute<{ running: number; waiting: number }>(sql`select count(*) filter (where running)::int as running, count(*) filter (where not running)::int as waiting from ${t} where lease_until > now()`);
  return rows[0];
}
