import { api } from "@/server/http";
import { addMedia } from "@/server/services/curriculum";

export const POST = api({ permission: "curriculum.manage" }, async ({ req, user, params, ip }) => addMedia(user, params.id, req, ip));
