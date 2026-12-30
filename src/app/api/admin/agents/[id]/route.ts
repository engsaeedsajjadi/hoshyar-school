import { api } from "@/server/http";
import { agentDetail, agentPatchSchema, deleteAgent, updateAgent } from "@/server/services/agents-admin";

export const GET = api({ permission: "agents.manage" }, async ({ params }) => agentDetail(params.id));
export const PATCH = api({ permission: "agents.manage", body: agentPatchSchema }, async ({ user, params, body, ip }) => updateAgent(user, params.id, body, ip));
export const DELETE = api({ permission: "agents.manage" }, async ({ user, params, ip }) => deleteAgent(user, params.id, ip));
