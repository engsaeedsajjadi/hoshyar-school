import { z } from "zod";
import { api } from "@/server/http";
import { updateStaff } from "@/server/services/accounts";

export const PATCH = api({ permission: "staff.manage", body: z.object({ fullName: z.string().trim().min(3).max(120).optional(), status: z.enum(["active", "disabled", "blocked"]).optional(), classIds: z.array(z.uuid()).max(100).optional() }) }, async ({ user, params, body, ip }) => updateStaff(user, params.id, body, ip));
