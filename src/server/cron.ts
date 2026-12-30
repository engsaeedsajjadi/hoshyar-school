import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { sha256 } from "./crypto";
import { env } from "./env";
import { AppError } from "./errors";

/** Vercel sends CRON_SECRET as a bearer token by itself; any other scheduler can do the same. */
export function assertCron(req: NextRequest) {
  const secret = env().CRON_SECRET, given = req.headers.get("authorization") ?? "";
  if (!secret || !timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(`Bearer ${secret}`)))) throw new AppError(401, "unauthenticated", "دسترسی ندارید.");
}
