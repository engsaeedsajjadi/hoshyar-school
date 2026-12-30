import { z } from "zod";
import { api } from "@/server/http";
import { homeFor, requestMeta } from "@/server/auth";
import { login } from "@/server/services/accounts";

export const POST = api({ permission: null, body: z.object({ username: z.string().min(1, "نام کاربری را بنویسید.").max(100), password: z.string().min(1, "رمز عبور را بنویسید.").max(200) }), limit: { name: "login", max: 60, windowSec: 60 } }, async ({ body }) => {
  const r = await login(body, await requestMeta());
  return { role: r.role, next: r.mustChangePassword ? "/change-password" : homeFor(r.role) };
});
