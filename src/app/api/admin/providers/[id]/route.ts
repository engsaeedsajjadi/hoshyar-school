import { z } from "zod";
import { api } from "@/server/http";
import { deleteProvider, saveProvider } from "@/server/services/agents-admin";

const patch = z.object({ name: z.string().trim().min(2).max(80).optional(), baseUrl: z.string().trim().max(300).optional(), apiKey: z.string().trim().min(8).max(500).optional(), status: z.enum(["active", "disabled"]).optional() });

export const PATCH = api({ permission: "providers.manage", body: patch }, async ({ user, params, body, ip }) => saveProvider(user, params.id, body, ip));
export const DELETE = api({ permission: "providers.manage" }, async ({ user, params, ip }) => deleteProvider(user, params.id, ip));
