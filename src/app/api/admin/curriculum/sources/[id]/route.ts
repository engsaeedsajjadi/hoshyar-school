import { z } from "zod";
import { api } from "@/server/http";
import { deleteSource, sourceDetail } from "@/server/services/sources";

export const GET = api({ permission: "curriculum.manage", query: z.object({ page: z.coerce.number().int().min(1).default(1) }) }, async ({ params, query }) => sourceDetail(params.id, query.page));
export const DELETE = api({ permission: "curriculum.manage" }, async ({ user, params, ip }) => deleteSource(user, params.id, ip));
