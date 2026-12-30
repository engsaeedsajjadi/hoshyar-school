import { api } from "@/server/http";
import { providerOptions, providerSchema, saveProvider } from "@/server/services/agents-admin";

export const GET = api({ permission: "agents.manage" }, async () => ({ providers: await providerOptions() }));
export const POST = api({ permission: "providers.manage", body: providerSchema }, async ({ user, body, ip }) => saveProvider(user, null, body, ip));
