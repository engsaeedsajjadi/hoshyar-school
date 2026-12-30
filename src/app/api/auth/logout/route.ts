import { api } from "@/server/http";
import { audit } from "@/server/audit";
import { destroySession } from "@/server/auth";

export const POST = api({ permission: null, anyUser: true, duringPasswordChange: true }, async ({ user, ip }) => {
  await destroySession(user!.sessionId);
  await audit({ actorId: user!.id, action: "auth.logout", resourceType: "user", resourceId: user!.id, ip });
});
