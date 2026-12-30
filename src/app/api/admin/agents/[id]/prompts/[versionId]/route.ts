import { z } from "zod";
import { api } from "@/server/http";
import { publishVersion, restoreVersion } from "@/server/services/agents-admin";

export const POST = api({ permission: "agents.manage", body: z.object({ action: z.enum(["publish", "restore"]) }) }, async ({ user, params, body, ip }) => (body.action === "publish" ? publishVersion : restoreVersion)(user, params.id, params.versionId, ip));
