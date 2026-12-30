import { api } from "@/server/http";
import { listQuestions, questionFilter, questionSaveSchema, saveQuestion } from "@/server/services/question-bank";

export const GET = api({ permission: "questions.manage", query: questionFilter }, async ({ query }) => listQuestions(query));
export const POST = api({ permission: "questions.manage", body: questionSaveSchema }, async ({ user, body, ip }) => saveQuestion(user, null, body, ip));
