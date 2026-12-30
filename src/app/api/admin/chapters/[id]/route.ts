import { api } from "@/server/http";
import { chapterPatchSchema, deleteChapter, updateChapter } from "@/server/services/curriculum";

export const PATCH = api({ permission: "curriculum.manage", body: chapterPatchSchema }, async ({ user, params, body, ip }) => updateChapter(user, params.id, body, ip));
export const DELETE = api({ permission: "curriculum.manage" }, async ({ user, params, ip }) => deleteChapter(user, params.id, ip));
