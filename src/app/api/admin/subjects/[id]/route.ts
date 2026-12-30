import { api } from "@/server/http";
import { subjectPatchSchema, updateSubject } from "@/server/services/curriculum";

export const PATCH = api({ permission: "curriculum.manage", body: subjectPatchSchema }, async ({ user, params, body, ip }) => updateSubject(user, params.id, body, ip));
