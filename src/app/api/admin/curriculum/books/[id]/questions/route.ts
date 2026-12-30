import { api } from "@/server/http";
import { addBookQuestion, bookQuestionSchema, listBookQuestions, teachingTest } from "@/server/textbooks/evaluate";
export const GET = api({ permission: "curriculum.manage" }, async ({ params }) => { const questions = await listBookQuestions(params.id); return { questions, test: teachingTest(questions) }; });
export const POST = api({ permission: "curriculum.manage", body: bookQuestionSchema }, async ({ user, params, body, ip }) => addBookQuestion(user, params.id, body, ip));
