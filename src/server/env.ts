import { z } from "zod";

const bool = z.enum(["true", "false"]).default("false").transform((v) => v === "true");
const schema = z.object({
  NODE_ENV: z.string().default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL تنظیم نشده است"),
  APP_URL: z.string().default("http://localhost:3000").pipe(z.url()),
  APP_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, "APP_ENCRYPTION_KEY باید ۶۴ رقم شانزده‌شانزدهی باشد"),
  TRUST_PROXY: bool,
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_DIR: z.string().default("./storage"),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default("us-east-1"),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(50).default(10),
  DATABASE_CA_CERT: z.string().optional(),
  CRON_SECRET: z.string().min(16).optional(),

  // Cloudflare Workers AI: credentials live only here, never in the database or the browser.
  CLOUDFLARE_ACCOUNT_ID: z.string().regex(/^[0-9a-f]{32}$/i, "CLOUDFLARE_ACCOUNT_ID باید ۳۲ نویسه شانزده‌شانزدهی باشد").optional(),
  CLOUDFLARE_API_TOKEN: z.string().min(20).optional(),
  /** optional token with "Account Analytics: Read", used to read the whole account's neuron count */
  CLOUDFLARE_ANALYTICS_TOKEN: z.string().min(20).optional(),
  AI_DEFAULT_MODEL: z.string().default("@cf/google/gemma-4-26b-a4b-it"),
  AI_SECONDARY_MODEL: z.string().default("@cf/zai-org/glm-4.7-flash"),
  /** Cloudflare's free allowance. It can be lowered here, never raised. */
  AI_DAILY_NEURONS: z.coerce.number().positive().max(10_000, "سهمیه رایگان Cloudflare روزی ۱۰٬۰۰۰ نورون است و اینجا نمی‌تواند بیشتر شود").default(10_000),
  AI_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(4),
  AI_QUEUE_TIMEOUT_MS: z.coerce.number().int().positive().default(45_000),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(90_000),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(6).default(3),
  AI_RETRY_BASE_MS: z.coerce.number().int().positive().default(800),
  /** Other vendors can cost money, so they stay locked until the server owner lists them here. */
  AI_ENABLED_PROVIDERS: z.string().default("cloudflare").transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(z.enum(["cloudflare", "anthropic", "openai_compatible"])).min(1)),
  /** Automated tests only: lets the Cloudflare address point at a local stand-in. The UI then shows a warning on every page. */
  HOSHYAR_TEST_MODE: bool,
  HOSHYAR_TEST_AI_URL: z.url().optional(),
  /** Automated tests only: the official book site is played by a local HTTPS server on this port, with this certificate authority. */
  HOSHYAR_TEST_BOOKSITE_PORT: z.coerce.number().int().positive().optional(),
  HOSHYAR_TEST_BOOKSITE_CA: z.string().optional(),
});
export type Env = z.infer<typeof schema>;

let cached: Env | undefined;
export function env(): Env {
  if (!cached) {
    const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== ""));
    const r = schema.safeParse(raw);
    if (!r.success) throw new Error("پیکربندی نادرست:\n" + r.error.issues.map((i) => `- ${i.path.join(".")}: ${i.message}`).join("\n"));
    cached = r.data;
  }
  return cached;
}
