import { eq, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { env } from "../env";
import { AppError } from "../errors";
import { getSettings, type Settings } from "../services/settings";
import { accountNeuronsToday } from "./providers/cloudflare";

const { aiDailyQuota: q } = schema;
/** Cloudflare resets the allowance at 00:00 UTC, so the ledger uses UTC days. */
export const quotaDay = (d = new Date()) => d.toISOString().slice(0, 10);

export type QuotaLimits = { allowance: number; cap: number; backgroundCap: number; warnAt: number };
export function quotaLimits(s: Pick<Settings, "quotaSafetyPercent" | "quotaEssentialPercent" | "quotaWarnPercent">, allowance = env().AI_DAILY_NEURONS): QuotaLimits {
  const cap = (allowance * s.quotaSafetyPercent) / 100;
  return { allowance, cap, backgroundCap: cap * (1 - s.quotaEssentialPercent / 100), warnAt: (cap * s.quotaWarnPercent) / 100 };
}

const RESET_NOTE = "سهمیه تازه ساعت ۳:۳۰ بامداد به وقت تهران باز می‌شود.";
export const quotaError = (background: boolean) => new AppError(503, "quota_exhausted", background
  ? `سهمیه رایگان امروز برای کلاس‌های دانش‌آموزان نگه داشته شده است. ${RESET_NOTE}`
  : `سهمیه رایگان هوش مصنوعی برای امروز تمام شده است. ${RESET_NOTE} تا آن وقت می‌توانی تمرین حل کنی، آزمون بدهی و درس‌ها را مرور کنی.`);

/**
 * Sets aside the most a request could cost before it is sent. One atomic
 * UPDATE, so parallel requests on different servers cannot pass the cap
 * together. There is no path from here to paid use: a refusal is final.
 */
export async function reserveNeurons(amount: number, essential: boolean): Promise<{ settle: (actual: number | null) => Promise<void> }> {
  const day = quotaDay(), limits = quotaLimits(await getSettings());
  const cap = essential ? limits.cap : limits.backgroundCap;
  await db.insert(q).values({ day }).onConflictDoNothing();
  const ok = await db.update(q).set({ reserved: sql`${q.reserved} + ${amount}`, requests: sql`${q.requests} + 1` })
    .where(sql`${q.day} = ${day} and ${q.exhaustedAt} is null and greatest(${q.used}, coalesce(${q.accountNeurons}, 0)) + ${q.reserved} + ${amount}::float8 <= ${cap}::float8`)
    .returning({ day: q.day });
  if (!ok.length) throw quotaError(!essential);
  let done = false;
  return {
    /** null means the provider never reported usage; the reservation then stays, as an upper bound. */
    settle: async (actual) => {
      if (done || actual === null) return;
      done = true;
      await db.update(q).set({ reserved: sql`greatest(0, ${q.reserved} - ${amount}::float8)`, used: sql`${q.used} + ${actual}::float8` }).where(eq(q.day, day));
    },
  };
}

/** Cloudflare itself said the free allocation is used up: nothing more is sent until the next UTC day. */
export async function markExhausted() {
  await db.insert(q).values({ day: quotaDay(), exhaustedAt: new Date() }).onConflictDoUpdate({ target: q.day, set: { exhaustedAt: new Date() } });
}

export async function refreshAccountUsage(maxAgeMs = 5 * 60_000): Promise<void> {
  const e = env();
  if (!e.CLOUDFLARE_ACCOUNT_ID || !e.CLOUDFLARE_ANALYTICS_TOKEN || e.HOSHYAR_TEST_MODE) return;
  const day = quotaDay();
  const [row] = await db.select().from(q).where(eq(q.day, day));
  if (row?.accountCheckedAt && Date.now() - row.accountCheckedAt.getTime() < maxAgeMs) return;
  const neurons = await accountNeuronsToday(e.CLOUDFLARE_ACCOUNT_ID, e.CLOUDFLARE_ANALYTICS_TOKEN, day);
  await db.insert(q).values({ day, accountNeurons: neurons, accountCheckedAt: new Date() })
    .onConflictDoUpdate({ target: q.day, set: { accountCheckedAt: new Date(), ...(neurons === null ? {} : { accountNeurons: neurons }) } });
}

export async function quotaStatus() {
  const [settings, [row]] = [await getSettings(), await db.select().from(q).where(eq(q.day, quotaDay()))];
  const limits = quotaLimits(settings);
  const used = Math.max(row?.used ?? 0, row?.accountNeurons ?? 0), reserved = row?.reserved ?? 0;
  const committed = used + reserved;
  const state: "ok" | "warning" | "background_paused" | "exhausted" =
    row?.exhaustedAt || committed >= limits.cap ? "exhausted" : committed >= limits.backgroundCap ? "background_paused" : committed >= limits.warnAt ? "warning" : "ok";
  return { ...limits, used, appUsed: row?.used ?? 0, reserved, requests: row?.requests ?? 0, accountNeurons: row?.accountNeurons ?? null, exhaustedByProvider: !!row?.exhaustedAt, state };
}
export type QuotaStatus = Awaited<ReturnType<typeof quotaStatus>>;
