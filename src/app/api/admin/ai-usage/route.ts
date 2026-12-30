import { api } from "@/server/http";
import { usageQuery, usageReport } from "@/server/services/reports";

export const GET = api({ permission: "usage.read", query: usageQuery }, async ({ user, query }) => usageReport(user, query.days));
