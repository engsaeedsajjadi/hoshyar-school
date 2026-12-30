import { api } from "@/server/http";
import { createSubject, outline, subjectSchema } from "@/server/services/curriculum";

export const GET = api({ permission: "curriculum.manage" }, async () => ({ subjects: await outline() }));
export const POST = api({ permission: "curriculum.manage", body: subjectSchema }, async ({ user, body, ip }) => createSubject(user, body, ip));
