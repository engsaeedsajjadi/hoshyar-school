import { after } from "next/server";
import { z } from "zod";
import { MODE_KEYS, type Mode } from "@/domain/capabilities";
import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { subjectByCode } from "@/server/services/learning";
import { eventStream } from "@/server/sse";
import { noteVisit, openLesson } from "@/server/ai/orchestrator";

export const maxDuration = 300;

const body = z.object({ subject: z.string().max(40), mode: z.enum(MODE_KEYS as [Mode, ...Mode[]]).default("continue"), topicId: z.uuid().optional() });

/** The teacher opens a new session on the topic where the student stopped, or on the chosen one. */
export const POST = api({ permission: "learn", body, limit: { name: "chat", max: 20, windowSec: 60 } }, async ({ req, user, body: b }) => {
  const l = learner(user), who = { studentId: l.studentId, gradeId: l.gradeId, userId: l.id };
  let conversationId: string | null = null, close!: () => void;
  const closed = new Promise<void>((r) => { close = r; });
  after(async () => { await closed; if (conversationId) await noteVisit(who, conversationId); });
  const subject = await subjectByCode(b.subject).catch((e) => { close(); throw e; });
  return eventStream(openLesson(who, { subject, mode: b.mode, topicId: b.topicId }, req.signal), (e) => { if (e.type === "meta") conversationId = e.conversationId; }, close);
});
