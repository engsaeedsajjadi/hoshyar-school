import { api } from "@/server/http";
import { chapterSchema, createChapter } from "@/server/services/curriculum";

export const POST = api({ permission: "curriculum.manage", body: chapterSchema }, async ({ user, body, ip }) => createChapter(user, body, ip));
