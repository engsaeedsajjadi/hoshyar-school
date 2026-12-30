import { api } from "@/server/http";
import { deleteAssignment } from "@/server/services/question-bank";

export const DELETE = api({ permission: "assignments.manage" }, async ({ user, params, ip }) => deleteAssignment(user, params.id, ip));
