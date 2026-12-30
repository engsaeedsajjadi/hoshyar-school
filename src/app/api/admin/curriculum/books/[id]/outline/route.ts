import { api } from "@/server/http";
import { outlineSchema, saveOutline } from "@/server/textbooks/registry";
export const PUT = api({ permission: "curriculum.manage", body: outlineSchema }, async ({ user, params, body, ip }) => saveOutline(user, params.id, body, ip));
