import { db, schema, type Tx } from "./db";

type Entry = { actorId: string | null; action: string; resourceType: string; resourceId?: string | null; metadata?: Record<string, unknown>; ip?: string | null };
/** Never put passwords, keys or message text in metadata. */
export async function audit(e: Entry, tx: Tx = db) {
  await tx.insert(schema.auditLogs).values({ ...e, metadata: e.metadata ?? {} });
}
