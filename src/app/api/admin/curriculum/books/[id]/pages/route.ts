import { api } from "@/server/http";
import { pageReviewSchema, reviewPages } from "@/server/textbooks/registry";
export const POST = api({ permission: "curriculum.manage", body: pageReviewSchema }, async ({ user, params, body, ip }) => reviewPages(user, params.id, body, ip));
