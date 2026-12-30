import { z } from "zod";
import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { objectToGrade } from "@/server/services/assessments";

export const POST = api({ permission: "learn", body: z.object({ answerId: z.uuid(), reason: z.string().trim().min(5, "دلیلت را کوتاه بنویس.").max(500) }), limit: { name: "objection", max: 10, windowSec: 3600 } }, async ({ user, body }) => objectToGrade(learner(user), body.answerId, body.reason));
