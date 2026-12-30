import { api } from "@/server/http";
import { openFile } from "@/server/services/files";

export const GET = api({ permission: null, anyUser: true }, async ({ user, params }) => {
  const { file, body } = await openFile(user!, params.id);
  const inline = file.mimeType.startsWith("image/") || file.mimeType === "application/pdf";
  return new Response(new Uint8Array(body), { headers: {
    "Content-Type": file.mimeType === "text/plain" ? "text/plain; charset=utf-8" : file.mimeType, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox", "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.originalName)}`,
  } });
});
