import { after } from "next/server";
import { z } from "zod";
import { api } from "@/server/http";
import { gradeSeven } from "@/server/services/students";
import { jobHistory, requestSync, runJobs, syncOverview } from "@/server/textbooks/jobs";
import { currentYear } from "@/server/textbooks/registry";

export const maxDuration = 300;
export const GET = api({ permission: "curriculum.manage", query: z.object({ year: z.string().max(9).optional(), gradeId: z.uuid().optional() }) }, async ({ query }) => {
  const gradeId = query.gradeId ?? (await gradeSeven()).id, year = query.year ?? (await currentYear());
  const [overview, history] = await Promise.all([syncOverview(gradeId, year), jobHistory(gradeId, year)]);
  return { year, gradeId, ...overview, history };
});
/** Starts discovery and download. The jobs are rows in the database; running them right away is only a head start. */
export const POST = api({ permission: "curriculum.manage", body: z.object({ academicYear: z.string().max(9), gradeId: z.uuid(), subjectIds: z.array(z.uuid()).min(1, "دست‌کم یک درس را انتخاب کنید.").max(3) }), limit: { name: "book-sync", max: 10, windowSec: 600 } }, async ({ user, body, ip }) => {
  const r = await requestSync(user, body, ip);
  after(() => runJobs());
  return r;
});
