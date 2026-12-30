import { api } from "@/server/http";
import { listResetRequests } from "@/server/services/accounts";

export const GET = api({ permission: "students.manage" }, async ({ user }) => ({ requests: await listResetRequests(user) }));
