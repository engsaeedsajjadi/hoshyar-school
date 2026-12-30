import { z } from "zod";
import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { submitAttempt } from "@/server/services/assessments";

export const maxDuration = 300;
export const POST = api({ permission: "learn", body: z.object({ attemptId: z.uuid() }), limit: { name: "assess-submit", max: 20, windowSec: 60 } }, async ({ user, body }) => submitAttempt(learner(user), body.attemptId));
