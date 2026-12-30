import { api } from "@/server/http";
import { auditList, auditQuery } from "@/server/services/reports";

export const GET = api({ permission: "audit.read", query: auditQuery }, async ({ query }) => auditList(query));
