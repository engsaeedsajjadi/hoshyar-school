import { api } from "@/server/http";
import { judgeBookQuestion, verdictSchema } from "@/server/textbooks/evaluate";
export const POST = api({ permission: "curriculum.manage", body: verdictSchema }, async ({ user, params, body, ip }) => judgeBookQuestion(user, params.id, params.questionId, body, ip));
