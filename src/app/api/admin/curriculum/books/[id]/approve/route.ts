import { after } from "next/server";
import { api } from "@/server/http";
import { embedMissing } from "@/server/services/sources";
import { approveBook, approveSchema } from "@/server/textbooks/registry";

export const maxDuration = 300;
export const POST = api({ permission: "curriculum.manage", body: approveSchema }, async ({ user, params, body, ip }) => {
  await approveBook(user, params.id, body, ip);
  after(() => embedMissing().catch((e) => console.warn("[embeddings]", (e as Error).message)));
});
