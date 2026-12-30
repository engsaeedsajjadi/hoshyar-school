import { api } from "@/server/http";
import { pagePatchSchema, patchPage } from "@/server/services/sources";

export const PATCH = api({ permission: "curriculum.manage", body: pagePatchSchema }, async ({ params, body }) => patchPage(params.id, params.pageId, body));
