import { api } from "@/server/http";
import { classReport } from "@/server/services/reports";
import { classSchema, deleteClass, updateClass } from "@/server/services/students";

export const GET = api({ permission: "reports.read" }, async ({ user, params }) => classReport(user, params.id));
export const PATCH = api({ permission: "classes.manage", body: classSchema.partial() }, async ({ user, params, body, ip }) => updateClass(user, params.id, body, ip));
export const DELETE = api({ permission: "classes.manage" }, async ({ user, params, ip }) => deleteClass(user, params.id, ip));
