import { z } from "zod";
import { api } from "@/server/http";
import { compareBooks } from "@/server/textbooks/registry";
/** `with` is the earlier edition */
export const GET = api({ permission: "curriculum.manage", query: z.object({ with: z.uuid() }) }, async ({ params, query }) => compareBooks(query.with, params.id));
