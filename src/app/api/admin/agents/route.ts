import { api } from "@/server/http";
import { agentSchema, createAgent, listAgents, promptSchema } from "@/server/services/agents-admin";

export const GET = api({ permission: "agents.manage" }, async () => ({ agents: await listAgents() }));
export const POST = api({ permission: "agents.manage", body: agentSchema.extend({ prompt: promptSchema }) }, async ({ user, body, ip }) => createAgent(user, body, ip));
