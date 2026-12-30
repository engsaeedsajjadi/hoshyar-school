import { z } from "zod";
import { api } from "@/server/http";
import { promptSchema, savePrompt } from "@/server/services/agents-admin";

export const POST = api({ permission: "agents.manage", body: promptSchema.extend({ publish: z.boolean().default(false) }) }, async ({ user, params, body: { publish, ...p }, ip }) => savePrompt(user, params.id, p, { publish }, ip));
