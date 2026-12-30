import { api } from "@/server/http";
import { runBookQuestion } from "@/server/textbooks/evaluate";
export const maxDuration = 180;
export const POST = api({ permission: "curriculum.manage", limit: { name: "ai-admin", max: 20, windowSec: 300 } }, async ({ params }) => runBookQuestion(params.id, params.questionId));
