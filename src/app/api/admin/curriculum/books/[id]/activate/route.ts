import { api } from "@/server/http";
import { activateBook } from "@/server/textbooks/registry";
export const POST = api({ permission: "curriculum.manage" }, async ({ user, params, ip }) => activateBook(user, params.id, ip));
