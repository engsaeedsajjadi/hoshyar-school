import { api } from "@/server/http";
import { readPageWithAi } from "@/server/services/sources";

export const maxDuration = 180;
export const POST = api({ permission: "curriculum.manage", limit: { name: "ai-admin", max: 20, windowSec: 300 } }, async ({ params }) => readPageWithAi(params.id, params.pageId));
