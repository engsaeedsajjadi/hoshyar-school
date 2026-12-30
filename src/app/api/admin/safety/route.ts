import { z } from "zod";
import { api } from "@/server/http";
import { safetyList } from "@/server/services/reports";

export const GET = api({ permission: "safety.review", query: z.object({ status: z.enum(["open", "reviewed"]).default("open") }) }, async ({ user, query }) => ({ events: await safetyList(user, query.status) }));
