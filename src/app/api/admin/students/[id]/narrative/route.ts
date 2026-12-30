import { api } from "@/server/http";
import { writeNarrative } from "@/server/services/reports";

export const maxDuration = 180;
export const POST = api({ permission: "students.manage", limit: { name: "ai-admin", max: 20, windowSec: 300 } }, async ({ user, params, ip }) => writeNarrative(user, params.id, ip));
