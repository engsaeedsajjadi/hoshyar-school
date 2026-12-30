import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { sha256 } from "@/server/crypto";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import { errorResponse } from "@/server/http";
import { runRetention } from "@/server/services/maintenance";
import { embedMissing, resumeProcessing } from "@/server/services/sources";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** Daily housekeeping on serverless hosts. Vercel sends CRON_SECRET as a bearer token by itself. */
export async function GET(req: NextRequest) {
  try {
    const secret = env().CRON_SECRET, given = req.headers.get("authorization") ?? "";
    const a = Buffer.from(sha256(given)), b = Buffer.from(sha256(`Bearer ${secret}`));
    if (!secret || !timingSafeEqual(a, b)) throw new AppError(401, "unauthenticated", "دسترسی ندارید.");
    const retention = await runRetention();
    const processed = await resumeProcessing();
    const embedded = await embedMissing(5).catch(() => 0);
    return NextResponse.json({ retention, processed, embedded });
  } catch (e) { return errorResponse(e, req); }
}
