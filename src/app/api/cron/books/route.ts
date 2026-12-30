import { NextResponse, type NextRequest } from "next/server";
import { assertCron } from "@/server/cron";
import { errorResponse } from "@/server/http";
import { runJobs, scheduleChecks } from "@/server/textbooks/jobs";

export const maxDuration = 300;
export const dynamic = "force-dynamic";
/** Textbook jobs that are due, and the periodic look at the catalog. Can be called as often as the host allows. */
export async function GET(req: NextRequest) {
  try { assertCron(req); return NextResponse.json({ scheduled: await scheduleChecks(), ran: await runJobs({ budgetMs: 240_000 }) }); }
  catch (e) { return errorResponse(e, req); }
}
