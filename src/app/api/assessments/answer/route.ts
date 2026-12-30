import { z } from "zod";
import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { answerQuestion } from "@/server/services/assessments";

export const maxDuration = 180;
export const POST = api({ permission: "learn", body: z.object({ attemptId: z.uuid(), questionId: z.uuid(), answer: z.string().trim().min(1, "پاسخت را بنویس.").max(4000) }) }, async ({ user, body }) => answerQuestion(learner(user), body));
