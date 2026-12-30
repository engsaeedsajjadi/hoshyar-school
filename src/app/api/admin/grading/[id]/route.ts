import { z } from "zod";
import { api } from "@/server/http";
import { gradeFromQueue } from "@/server/services/question-bank";

export const POST = api({ permission: "grading.review", body: z.object({ points: z.number().min(0, "نمره منفی نمی‌شود.").max(100), feedback: z.string().trim().max(1000).default("") }) }, async ({ user, params, body, ip }) => gradeFromQueue(user, params.id, body, ip));
