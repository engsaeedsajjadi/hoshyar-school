import { api } from "@/server/http";
import { formFile, saveUpload } from "@/server/services/files";

export const POST = api({ permission: "learn", limit: { name: "upload", max: 20, windowSec: 300 } }, async ({ req, user }) => {
  const { file } = await formFile(req);
  const f = await saveUpload(user, file, "chat_attachment", ["png", "jpeg", "webp", "pdf", "txt"]);
  return { id: f.id, name: f.originalName, mime: f.mimeType };
});
