import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { DEFAULT_SAFETY_MESSAGE } from "@/domain/safety";
import { DEFAULT_INTERVALS } from "@/domain/mastery";

const limit = z.number().int().positive().max(1_000_000_000).nullable();
export const settingsSchema = z.object({
  safetyMessage: z.string().trim().min(40, "پیام ایمنی خیلی کوتاه است.").max(4000).default(DEFAULT_SAFETY_MESSAGE),
  reviewIntervals: z.array(z.number().min(0).max(365)).length(5, "پنج فاصله لازم است.")
    .refine((a) => a.every((v, i) => i === 0 || v > a[i - 1]), "فاصله‌ها باید رو به افزایش باشند.").default(DEFAULT_INTERVALS),
  dailyMessagesPerStudent: limit.default(25),
  dailyTokensPerStudent: limit.default(100_000),
  /** share of the free allowance the app may use; the rest is a margin for counting differences */
  quotaSafetyPercent: z.number().int().min(10).max(95, "حداکثر ۹۵ درصد").default(80),
  /** part of that share kept for lessons; background work stops before it is touched */
  quotaEssentialPercent: z.number().int().min(0).max(90).default(30),
  quotaWarnPercent: z.number().int().min(10).max(100).default(70),
  monthlyTokens: limit.default(null),
  monthlyCostUsd: z.number().positive().max(1_000_000).nullable().default(null),
  retentionMessagesDays: z.number().int().min(30, "دست‌کم ۳۰ روز").max(3650).default(400),
  retentionLogsDays: z.number().int().min(30, "دست‌کم ۳۰ روز").max(3650).default(400),
  embeddingProviderId: z.uuid().nullable().default(null),
  embeddingModel: z.string().trim().max(120).nullable().default(null),
});
export type Settings = z.output<typeof settingsSchema>;
const { appSettings } = schema;

export async function getSettings(): Promise<Settings> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, "general"));
  const r = settingsSchema.safeParse(row?.value ?? {});
  return r.success ? r.data : settingsSchema.parse({});
}
export async function saveSettings(value: Settings) {
  await db.insert(appSettings).values({ key: "general", value }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}
