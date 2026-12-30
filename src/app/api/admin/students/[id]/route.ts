import { api } from "@/server/http";
import { studentProfile } from "@/server/services/reports";
import { deleteStudent, studentPatchSchema, updateStudent } from "@/server/services/students";

export const GET = api({ permission: "reports.read" }, async ({ user, params }) => studentProfile(user, params.id));
export const PATCH = api({ permission: "students.manage", body: studentPatchSchema }, async ({ user, params, body, ip }) => updateStudent(user, params.id, body, ip));
export const DELETE = api({ permission: "students.manage" }, async ({ user, params, ip }) => deleteStudent(user, params.id, ip));
