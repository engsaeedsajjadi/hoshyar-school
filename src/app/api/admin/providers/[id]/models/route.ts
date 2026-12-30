import { api } from "@/server/http";
import { modelRateSchema, providerModels, saveModelRate } from "@/server/services/agents-admin";

export const GET = api({ permission: "agents.manage" }, async ({ params }) => ({ models: await providerModels(params.id) }));
export const PUT = api({ permission: "providers.manage", body: modelRateSchema.omit({ providerId: true }) }, async ({ user, params, body, ip }) => saveModelRate(user, { ...body, providerId: params.id }, ip));
