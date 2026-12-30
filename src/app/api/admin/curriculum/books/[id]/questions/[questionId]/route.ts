import { api } from "@/server/http";
import { deleteBookQuestion } from "@/server/textbooks/evaluate";
export const DELETE = api({ permission: "curriculum.manage" }, async ({ params }) => deleteBookQuestion(params.id, params.questionId));
