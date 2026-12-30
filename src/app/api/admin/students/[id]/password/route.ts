import { api } from "@/server/http";
import { setTemporaryPassword } from "@/server/services/accounts";
import { assertStudent } from "@/server/services/scope";

export const POST = api({ permission: "students.manage", limit: { name: "set-password", max: 30, windowSec: 300 } }, async ({ user, params, ip }) => {
  const s = await assertStudent(user, params.id);
  return { username: s.username, password: await setTemporaryPassword(user, s.userId, ip) };
});
