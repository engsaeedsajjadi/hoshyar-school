import { z } from "zod";
import { api } from "@/server/http";
import { decideHost } from "@/server/textbooks/jobs";

/** Which other hosts may serve official files is a security setting, so it needs that permission. */
export const POST = api({ permission: "settings.manage", body: z.object({ host: z.string().max(253), approve: z.boolean() }) }, async ({ user, body, ip }) => decideHost(user, body.host, body.approve, ip));
