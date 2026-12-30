import { api } from "@/server/http";
import { learner } from "@/server/learner";
import { listResults } from "@/server/services/assessments";

export const GET = api({ permission: "learn" }, async ({ user }) => ({ results: await listResults(learner(user).studentId) }));
