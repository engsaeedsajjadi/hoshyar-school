import { z } from "zod";
import { api } from "@/server/http";
import { createStudent, listStudents, studentSchema } from "@/server/services/students";

const query = z.object({ search: z.string().max(100).optional(), classId: z.uuid().optional(), status: z.enum(["active", "disabled", "blocked"]).optional(), page: z.coerce.number().int().min(1).default(1) });
export const GET = api({ permission: "reports.read", query }, async ({ user, query: q }) => listStudents(user, q));
/** Answers with the one-time password. It is shown once and stored only as a hash. */
export const POST = api({ permission: "students.manage", body: studentSchema }, async ({ user, body, ip }) => createStudent(user, body, ip));
