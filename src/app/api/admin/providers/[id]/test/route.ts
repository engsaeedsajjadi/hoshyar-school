import { z } from "zod";
import { api } from "@/server/http";
import { testProvider } from "@/server/services/agents-admin";

export const maxDuration = 120;
export const POST = api({ permission: "providers.manage", body: z.object({ model: z.string().trim().min(1, "نام مدل را بنویسید.").max(160) }), limit: { name: "ai-admin", max: 20, windowSec: 300 } }, async ({ params, body }) => testProvider(params.id, body.model));
