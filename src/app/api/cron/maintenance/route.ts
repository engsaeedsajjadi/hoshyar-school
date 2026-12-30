import { NextResponse, type NextRequest } from "next/server";
import { assertCron } from "@/server/cron";
import { errorResponse } from "@/server/http";
import { runRetention } from "@/server/services/maintenance";
import { embedMissing, resumeProcessing } from "@/server/services/sources";
import { runJobs, scheduleChecks } from "@/server/textbooks/jobs";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** Daily housekeeping on serverless hosts. */
export async function GET(req: NextRequest) {
  try {
    assertCron(req);
    const retention = await runRetention();
    const processed = await resumeProcessing();
    const embedded = await embedMissing(5).catch(() => 0);
    const scheduled = await scheduleChecks(), books = await runJobs({ budgetMs: 150_000 });
    return NextResponse.json({ retention, processed, embedded, scheduled, books });
  } catch (e) { return errorResponse(e, req); }
}
