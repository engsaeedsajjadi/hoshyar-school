import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { getAttempt } from "@/server/services/assessments";

export const GET = api({ permission: "learn" }, async ({ user, params }) => getAttempt(learner(user), params.id));
