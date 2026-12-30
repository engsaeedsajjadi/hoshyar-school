import { after } from "next/server";
import { z } from "zod";
import { MODE_KEYS, type Mode } from "@/domain/capabilities";
import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { subjectByCode } from "@/server/services/learning";
import { eventStream } from "@/server/sse";
import { noteVisit, teach, updateMemory } from "@/server/ai/orchestrator";

export const maxDuration = 300;

const body = z.object({
  subject: z.string().max(40), conversationId: z.uuid().optional(), mode: z.enum(MODE_KEYS as [Mode, ...Mode[]]), topicId: z.uuid().optional(),
  text: z.string().trim().max(4000, "پیام خیلی بلند است.").default(""), fileIds: z.array(z.uuid()).max(3, "هر بار حداکثر سه فایل بفرست.").default([]), clientMessageId: z.string().min(8).max(64),
}).refine((b) => b.text || b.fileIds.length, { message: "پیامت را بنویس.", path: ["text"] });

export const POST = api({ permission: "learn", body, limit: { name: "chat", max: 20, windowSec: 60 } }, async ({ req, user, body: b }) => {
  const l = learner(user), who = { studentId: l.studentId, gradeId: l.gradeId, userId: l.id };
  let conversationId: string | null = null, close!: () => void;
  const closed = new Promise<void>((r) => { close = r; });
  // Runs once the reply has been sent, also on serverless hosts, without making the student wait.
  after(async () => { await closed; if (conversationId) { await noteVisit(who, conversationId); await updateMemory(who, conversationId); } });
  const subject = await subjectByCode(b.subject).catch((e) => { close(); throw e; });
  return eventStream(teach(who, { subject, conversationId: b.conversationId, mode: b.mode, topicId: b.topicId, text: b.text, fileIds: b.fileIds, clientMessageId: b.clientMessageId }, req.signal), (e) => { if (e.type === "meta") conversationId = e.conversationId; }, close);
});
