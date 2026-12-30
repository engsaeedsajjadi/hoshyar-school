import { api } from "@/server/http";
import { badRequest } from "@/server/errors";
import { PART_BYTES, putPart } from "@/server/services/sources";

export const PUT = api({ permission: "curriculum.manage", limit: { name: "upload-part", max: 200, windowSec: 60 } }, async ({ req, user, params }) => {
  if (Number(req.headers.get("content-length") ?? 0) > PART_BYTES) throw badRequest("این بخش از فایل بزرگ است.", "bad_part");
  await putPart(user, params.uploadId, Number(params.part), Buffer.from(await req.arrayBuffer()));
});
