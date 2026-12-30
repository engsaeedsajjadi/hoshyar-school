import { api } from "@/server/http";
import { listTestRuns, runSandbox, sandboxSchema } from "@/server/services/agents-admin";

export const maxDuration = 300;
export const GET = api({ permission: "agents.manage" }, async ({ params }) => ({ runs: await listTestRuns(params.id) }));
export const POST = api({ permission: "agents.manage", body: sandboxSchema, limit: { name: "sandbox", max: 30, windowSec: 300 } }, async ({ user, params, body }) => ({ runs: await runSandbox(user, params.id, body) }));
