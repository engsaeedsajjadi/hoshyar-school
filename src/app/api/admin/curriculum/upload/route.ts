import { api } from "@/server/http";
import { beginUpload, uploadInitSchema } from "@/server/services/sources";

/** Step 1 of an upload. The file then comes in parts, because serverless hosts limit the size of one request. */
export const POST = api({ permission: "curriculum.manage", body: uploadInitSchema }, async ({ user, body }) => beginUpload(user, body));
