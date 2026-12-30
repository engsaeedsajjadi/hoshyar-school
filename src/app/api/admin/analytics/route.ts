import { z } from "zod";
import { api } from "@/server/http";
import { classReport, overview } from "@/server/services/reports";

export const GET = api({ permission: "reports.read", query: z.object({ classId: z.uuid().optional() }) }, async ({ user, query }) => (query.classId ? classReport(user, query.classId) : overview(user)));
