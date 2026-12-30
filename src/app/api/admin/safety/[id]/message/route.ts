import { api } from "@/server/http";
import { readSafetyMessage } from "@/server/services/reports";

/** POST, because every look is written to the audit log. */
export const POST = api({ permission: "safety.read_message" }, async ({ user, params, ip }) => readSafetyMessage(user, params.id, ip));
