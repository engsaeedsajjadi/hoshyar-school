import { z } from "zod";
import { api } from "@/server/http";
import { requestPasswordReset } from "@/server/services/accounts";

export const POST = api({ permission: null, body: z.object({ username: z.string().trim().min(1, "نام کاربری را بنویسید.").max(100) }) }, async ({ body, ip }) => { await requestPasswordReset(body.username, ip); });
