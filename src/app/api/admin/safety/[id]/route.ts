import { z } from "zod";
import { api } from "@/server/http";
import { reviewSafety } from "@/server/services/reports";

export const POST = api({ permission: "safety.review", body: z.object({ note: z.string().trim().min(3, "بنویسید چه کاری انجام شد.").max(1000) }) }, async ({ user, params, body, ip }) => reviewSafety(user, params.id, body.note, ip));
