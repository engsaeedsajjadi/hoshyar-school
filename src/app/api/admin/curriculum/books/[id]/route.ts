import { api } from "@/server/http";
import { bookDetail, bookMetaSchema, saveBookMeta } from "@/server/textbooks/registry";

export const GET = api({ permission: "curriculum.manage" }, async ({ params }) => bookDetail(params.id));
export const PATCH = api({ permission: "curriculum.manage", body: bookMetaSchema }, async ({ user, params, body, ip }) => saveBookMeta(user, params.id, body, ip));
