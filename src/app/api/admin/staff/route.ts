import { api } from "@/server/http";
import { createStaff, listStaff, staffSchema } from "@/server/services/accounts";

export const GET = api({ permission: "staff.manage" }, async () => ({ staff: await listStaff() }));
export const POST = api({ permission: "staff.manage", body: staffSchema }, async ({ user, body, ip }) => createStaff(user, body, ip));
