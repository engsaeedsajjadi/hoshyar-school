import { z } from "zod";
import { api } from "@/server/http";
import { resolveResetRequest } from "@/server/services/accounts";

export const POST = api({ permission: "students.manage", body: z.object({ approve: z.boolean() }) }, async ({ user, params, body, ip }) => resolveResetRequest(user, params.id, body.approve, ip));
