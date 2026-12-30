import { api } from "@/server/http";
import { audit } from "@/server/audit";
import { getSettings, saveSettings, settingsSchema } from "@/server/services/settings";

export const GET = api({ permission: "settings.manage" }, async () => getSettings());
export const PUT = api({ permission: "settings.manage", body: settingsSchema }, async ({ user, body, ip }) => {
  await saveSettings(body);
  await audit({ actorId: user.id, action: "settings.changed", resourceType: "settings", ip });
});
