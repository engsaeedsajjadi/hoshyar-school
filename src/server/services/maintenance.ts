import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { audit } from "../audit";
import { purgeExpiredSessions } from "../auth";
import { purgeOldWindows } from "../rate-limit";
import { deleteStoredFiles } from "../storage";
import { getSettings } from "./settings";

const { conversations, files, uploads, aiAgentUsage, auditLogs, aiAgentTestRuns, safetyEvents, aiQueue, messageAttachments } = schema;
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);

/** Applies the retention periods from the settings. Learning results stay; conversation text and logs go. */
export async function runRetention() {
  const s = await getSettings();
  const result: Record<string, number> = {};
  // A conversation behind a safety report that nobody has reviewed yet is kept.
  const conv = await db.delete(conversations).where(and(lt(conversations.updatedAt, ago(s.retentionMessagesDays)), sql`not exists (select 1 from ${safetyEvents} e where e.conversation_id = ${conversations.id} and e.status = 'open')`)).returning({ id: conversations.id });
  result.conversations = conv.length;
  const orphans = await db.select({ id: files.id, key: files.storageKey }).from(files).where(and(eq(files.purpose, "chat_attachment"), lt(files.createdAt, ago(1)), sql`not exists (select 1 from ${messageAttachments} a where a.file_id = ${files.id})`)).limit(500);
  if (orphans.length) { await db.delete(files).where(inArray(files.id, orphans.map((o) => o.id))); await deleteStoredFiles(orphans.map((o) => o.key)); }
  result.files = orphans.length;
  const stale = await db.delete(uploads).where(lt(uploads.createdAt, ago(1))).returning({ id: uploads.id, n: uploads.partCount });
  for (const u of stale) await deleteStoredFiles(Array.from({ length: u.n }, (_, i) => `upload_parts/${u.id.slice(0, 24)}${i.toString(16).padStart(12, "0")}`));
  result.usage = (await db.delete(aiAgentUsage).where(lt(aiAgentUsage.createdAt, ago(s.retentionLogsDays)))).rowCount ?? 0;
  result.audit = (await db.delete(auditLogs).where(lt(auditLogs.createdAt, ago(s.retentionLogsDays)))).rowCount ?? 0;
  result.testRuns = (await db.delete(aiAgentTestRuns).where(lt(aiAgentTestRuns.createdAt, ago(s.retentionLogsDays)))).rowCount ?? 0;
  await db.delete(aiQueue).where(lt(aiQueue.leaseUntil, sql`now()`));
  await purgeExpiredSessions();
  await purgeOldWindows();
  await audit({ actorId: null, action: "system.retention", resourceType: "system", metadata: result });
  return result;
}
