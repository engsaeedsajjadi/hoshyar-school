import { after } from "next/server";
import { z } from "zod";
import { api } from "@/server/http";
import { requestDownload, runJobs } from "@/server/textbooks/jobs";

export const maxDuration = 300;
export const POST = api({ permission: "curriculum.manage", body: z.object({ academicYear: z.string().max(9), gradeId: z.uuid(), subjectId: z.uuid("درس را انتخاب کنید."), url: z.string().trim().min(8, "نشانی را وارد کنید.").max(2000), catalogId: z.uuid().nullable().default(null), title: z.string().trim().max(200).default(""), bookCode: z.string().trim().max(40).default(""), edition: z.string().trim().max(120).default("") }), limit: { name: "book-sync", max: 10, windowSec: 600 } }, async ({ user, body, ip }) => {
  const r = await requestDownload(user, body, ip);
  after(() => runJobs());
  return r;
});
