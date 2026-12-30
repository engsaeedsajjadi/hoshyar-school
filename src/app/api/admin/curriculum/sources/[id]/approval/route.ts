import { after } from "next/server";
import { z } from "zod";
import { api } from "@/server/http";
import { embedMissing, setApproval } from "@/server/services/sources";

export const maxDuration = 300;
export const POST = api({ permission: "curriculum.manage", body: z.object({ decision: z.enum(["approved", "rejected", "pending"]) }) }, async ({ user, params, body, ip }) => {
  await setApproval(user, params.id, body.decision, ip);
  // Embeddings are optional: keyword search works at once, and a missing quota only postpones this step.
  if (body.decision === "approved") after(() => embedMissing().catch((e) => console.warn("[embeddings]", (e as Error).message)));
});
