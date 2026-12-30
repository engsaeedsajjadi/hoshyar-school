import { api } from "@/server/http";
import { notFound } from "@/server/errors";
import { listStaff, setTemporaryPassword } from "@/server/services/accounts";

export const POST = api({ permission: "staff.manage", limit: { name: "set-password", max: 30, windowSec: 300 } }, async ({ user, params, ip }) => {
  const row = (await listStaff()).find((s) => s.id === params.id);
  if (!row) throw notFound("کاربر");
  return { username: row.username, password: await setTemporaryPassword(user, row.id, ip) };
});
