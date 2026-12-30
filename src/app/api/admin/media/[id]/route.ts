import { api } from "@/server/http";
import { deleteMedia } from "@/server/services/curriculum";

export const DELETE = api({ permission: "curriculum.manage" }, async ({ user, params, ip }) => deleteMedia(user, params.id, ip));
