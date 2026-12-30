import { z } from "zod";
import { api } from "@/server/http";
import { homeFor } from "@/server/auth";
import { changePassword, newPasswordSchema } from "@/server/services/accounts";

export const POST = api({ permission: null, anyUser: true, duringPasswordChange: true, body: z.object({ currentPassword: z.string().min(1).max(200), newPassword: newPasswordSchema }) }, async ({ user, body, ip }) => {
  await changePassword(user!, body, ip);
  return { next: homeFor(user!.role) };
});
