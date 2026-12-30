import { z } from "zod";
import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { subjectByCode } from "@/server/services/learning";
import { listConversations } from "@/server/services/student-home";

export const GET = api({ permission: "learn", query: z.object({ subject: z.string().max(40).optional() }) }, async ({ user, query }) => {
  const s = query.subject ? await subjectByCode(query.subject) : null;
  return { conversations: await listConversations(learner(user).studentId, s?.id) };
});
