import { z } from "zod";
import { api } from "@/server/http";
import { draftWithAi } from "@/server/services/question-bank";

export const maxDuration = 180;
export const POST = api({ permission: "questions.manage", body: z.object({ topicId: z.uuid("مبحث را انتخاب کنید."), count: z.number().int().min(1).max(10).default(5), difficulty: z.number().int().min(1).max(3).default(2) }), limit: { name: "ai-admin", max: 20, windowSec: 300 } }, async ({ user, body, ip }) => draftWithAi(user, body, ip));
