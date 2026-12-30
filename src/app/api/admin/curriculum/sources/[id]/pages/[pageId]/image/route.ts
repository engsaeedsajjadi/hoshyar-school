import { api } from "@/server/http";
import { pageImage } from "@/server/services/sources";

export const GET = api({ permission: "curriculum.manage" }, async ({ params }) => {
  const { body, mime } = await pageImage(params.id, params.pageId);
  return new Response(new Uint8Array(body), { headers: { "Content-Type": mime, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
});
