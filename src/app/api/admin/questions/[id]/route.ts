import { z } from "zod";
import { api } from "@/server/http";
import { deleteQuestion, questionSaveSchema, saveQuestion, setQuestionStatus } from "@/server/services/question-bank";

export const PUT = api({ permission: "questions.manage", body: questionSaveSchema }, async ({ user, params, body, ip }) => saveQuestion(user, params.id, body, ip));
export const PATCH = api({ permission: "questions.manage", body: z.object({ status: z.enum(["active", "disabled"]) }) }, async ({ user, params, body, ip }) => setQuestionStatus(user, params.id, body.status, ip));
export const DELETE = api({ permission: "questions.manage" }, async ({ user, params, ip }) => deleteQuestion(user, params.id, ip));
