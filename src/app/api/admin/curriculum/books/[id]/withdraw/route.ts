import { z } from "zod";
import { api } from "@/server/http";
import { withdrawBook } from "@/server/textbooks/registry";
export const POST = api({ permission: "curriculum.manage", body: z.object({ decision: z.enum(["pending", "rejected"]) }) }, async ({ user, params, body, ip }) => withdrawBook(user, params.id, body.decision, ip));
