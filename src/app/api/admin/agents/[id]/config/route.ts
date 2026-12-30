import { api } from "@/server/http";
import { agentConfigSchema, saveConfig } from "@/server/services/agents-admin";

export const PUT = api({ permission: "agents.manage", body: agentConfigSchema }, async ({ user, params, body, ip }) => saveConfig(user, params.id, body, ip));
