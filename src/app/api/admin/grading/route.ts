import { api } from "@/server/http";
import { gradingQueue } from "@/server/services/question-bank";

export const GET = api({ permission: "grading.review" }, async ({ user }) => ({ answers: await gradingQueue(user) }));
