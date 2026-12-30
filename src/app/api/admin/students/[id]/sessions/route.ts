import { eq } from "drizzle-orm";
import { audit } from "@/server/audit";
import { db, schema } from "@/server/db";
import { api } from "@/server/http";
import { assertStudent } from "@/server/services/scope";

export const DELETE = api({ permission: "students.manage" }, async ({ user, params, ip }) => {
  const s = await assertStudent(user, params.id);
  const ended = await db.delete(schema.sessions).where(eq(schema.sessions.userId, s.userId)).returning({ id: schema.sessions.id });
  await audit({ actorId: user.id, action: "student.sessions_ended", resourceType: "student", resourceId: s.id, metadata: { count: ended.length }, ip });
  return { ended: ended.length };
});
