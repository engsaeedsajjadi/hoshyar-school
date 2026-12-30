import { api } from "@/server/http";
import { assignmentSchema, createAssignment, listAssignments } from "@/server/services/question-bank";

export const GET = api({ permission: "assignments.manage" }, async ({ user }) => ({ assignments: await listAssignments(user) }));
export const POST = api({ permission: "assignments.manage", body: assignmentSchema }, async ({ user, body, ip }) => createAssignment(user, body, ip));
