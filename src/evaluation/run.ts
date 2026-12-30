import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/server/db";
import { env } from "@/server/env";
import { AppError } from "@/server/errors";
import { AGENT_PROBLEMS, agentProblem, loadAgent } from "@/server/ai/agents";
import { completeText, neuronsFor, probeProvider } from "@/server/ai/gateway";
import { dynamicSystem, stableSystem, studentTurn } from "@/server/ai/prompts";
import { cloudflareCredentials, ProviderError } from "@/server/ai/providers";
import { CLOUDFLARE_MODELS } from "@/server/ai/providers/cloudflare";
import { quotaStatus } from "@/server/ai/quota";
import { CASES, type Case } from "./cases";
import { score, type Scored } from "./score";

export type CaseResult = { id: string; subject: string; area: string; model: string; ok: boolean; error?: string; reply?: string; latencyMs?: number; inputTokens?: number | null; outputTokens?: number | null; neurons?: number | null; neuronsReportedByProvider?: boolean; scored?: Scored };
export type Report = {
  kind: "hoshyar-ai-check"; startedAt: string; finishedAt: string; provider: "Cloudflare Workers AI" | "TEST SERVER (not real)"; models: string[];
  connection: { ok: boolean; reply?: string; latencyMs?: number; error?: string }; teachers: { slug: string; ok: boolean; reply?: string; error?: string }[];
  results: CaseResult[]; summary: Summary[]; quotaBefore: number; quotaAfter: number; stopped: string | null;
};
export type Summary = { model: string; cases: number; answered: number; accuracyPercent: number | null; mathAccuracyPercent: number | null; qualityPercent: number | null; medianLatencyMs: number | null; neuronsTotal: number | null; neuronsPerReply: number | null };

/** Removes anything that could identify the account. The file is meant to be sent to someone else. */
export function scrub(s: string): string {
  const e = env();
  let out = s;
  for (const v of [e.CLOUDFLARE_API_TOKEN, e.CLOUDFLARE_ANALYTICS_TOKEN, e.CLOUDFLARE_ACCOUNT_ID, e.APP_ENCRYPTION_KEY, e.CRON_SECRET, e.S3_SECRET_ACCESS_KEY, e.S3_ACCESS_KEY_ID]) if (v) out = out.replaceAll(v, "[hidden]");
  return out.replace(/Bearer\s+\S+/gi, "Bearer [hidden]").replace(/https?:\/\/[^\s"')]+/g, "[address]").replace(/\b[0-9a-f]{32,}\b/gi, "[hidden]");
}
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const pct = (xs: boolean[]) => (xs.length ? Math.round((xs.filter(Boolean).length / xs.length) * 100) : null);

export function summarize(model: string, results: CaseResult[]): Summary {
  const mine = results.filter((r) => r.model === model), good = mine.filter((r) => r.ok && r.scored), neurons = good.flatMap((r) => (typeof r.neurons === "number" ? [r.neurons] : []));
  const total = neurons.length ? neurons.reduce((a, b) => a + b, 0) : null;
  return { model, cases: mine.length, answered: good.length, accuracyPercent: pct(good.map((r) => r.scored!.accurate)), mathAccuracyPercent: pct(good.filter((r) => r.subject === "math").map((r) => r.scored!.accurate)), qualityPercent: good.length ? Math.round((good.reduce((s, r) => s + r.scored!.quality, 0) / good.length) * 100) : null, medianLatencyMs: median(good.map((r) => r.latencyMs!)), neuronsTotal: total, neuronsPerReply: total === null ? null : total / neurons.length };
}

const emptyLearning = { level: "beginner" as const, topic: null, weak: [], due: [], mistakes: [], summary: "", nextPlan: "" };
/** Uses the published prompts of the three teachers and the same limited gateway as the classes. Nothing touches a student's records. */
export async function runEvaluation(opts: { cases?: Case[]; models?: string[]; log?: (s: string) => void } = {}): Promise<Report> {
  const e = env(), log = opts.log ?? (() => {}), models = opts.models ?? [e.AI_DEFAULT_MODEL, e.AI_SECONDARY_MODEL], cases = opts.cases ?? CASES;
  const report: Report = { kind: "hoshyar-ai-check", startedAt: new Date().toISOString(), finishedAt: "", provider: e.HOSHYAR_TEST_MODE ? "TEST SERVER (not real)" : "Cloudflare Workers AI", models, connection: { ok: false }, teachers: [], results: [], summary: [], quotaBefore: (await quotaStatus()).used, quotaAfter: 0, stopped: null };
  const finish = async () => { report.finishedAt = new Date().toISOString(); report.quotaAfter = (await quotaStatus()).used; report.summary = models.map((m) => summarize(m, report.results)); return JSON.parse(scrub(JSON.stringify(report))) as Report; };
  const describe = (x: unknown) => (x instanceof ProviderError ? `${x.code}: ${x.message}` : (x as Error).message);

  const [provider] = await db.select().from(schema.aiProviders).where(eq(schema.aiProviders.kind, "cloudflare"));
  if (!provider) { report.stopped = "داده‌های پایه نصب نشده است. اول npm run db:seed را اجرا کنید."; return finish(); }
  if (!cloudflareCredentials()) { report.stopped = "CLOUDFLARE_ACCOUNT_ID یا CLOUDFLARE_API_TOKEN در فایل .env نیست."; return finish(); }

  log("1/3 اتصال…");
  try { const r = await probeProvider(provider, models[0]); report.connection = { ok: true, reply: r.reply.slice(0, 100), latencyMs: r.latencyMs }; }
  catch (x) { report.connection = { ok: false, error: describe(x) }; report.stopped = "اتصال به Cloudflare برقرار نشد."; return finish(); }

  log("2/3 سه معلم…");
  const agents = new Map<string, Awaited<ReturnType<typeof loadAgent>>>();
  for (const [subject, slug, hello] of [["english", "english_teacher", "سلام! یک واژه ساده یادم بده."], ["arabic", "arabic_teacher", "سلام! «کِتاب» یعنی چه؟"], ["math", "math_teacher", "سلام! عدد منفی یعنی چه؟"]] as const) {
    const [row] = await db.select({ id: schema.aiAgents.id }).from(schema.aiAgents).where(and(eq(schema.aiAgents.slug, slug), isNull(schema.aiAgents.deletedAt)));
    const problem = row ? await agentProblem(row.id) : ("disabled" as const);
    if (!row || problem) { report.teachers.push({ slug, ok: false, error: AGENT_PROBLEMS[problem!] }); continue; }
    const agent = await loadAgent(row.id);
    agents.set(subject, agent);
    try { const r = await ask(agent, models[0], "from_zero", hello); report.teachers.push({ slug, ok: !!r.text.trim(), reply: r.text }); }
    catch (x) { report.teachers.push({ slug, ok: false, error: describe(x) }); if (x instanceof AppError && x.code === "quota_exhausted") { report.stopped = "سهمیه امروز اجازه ادامه نداد."; return finish(); } }
  }

  log("3/3 مقایسه مدل‌ها…");
  outer: for (const [i, c] of cases.entries()) {
    const agent = agents.get(c.subject);
    if (!agent) continue;
    // Alternating the order keeps a slow minute from counting against one model only.
    for (const model of i % 2 ? [...models].reverse() : models) {
      try {
        const r = await ask(agent, model, c.mode, c.message), rate = CLOUDFLARE_MODELS.find((m) => m.model === model), known = r.usage.inputTokens !== null && r.usage.outputTokens !== null;
        report.results.push({ id: c.id, subject: c.subject, area: c.area, model, ok: true, reply: r.text, latencyMs: r.latencyMs, inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, neurons: r.usage.neurons ?? (rate && known ? neuronsFor(rate, r.usage.inputTokens!, r.usage.outputTokens!) : null), neuronsReportedByProvider: r.usage.neurons !== null, scored: score(c, r.text) });
      } catch (x) {
        report.results.push({ id: c.id, subject: c.subject, area: c.area, model, ok: false, error: describe(x) });
        if (x instanceof AppError && x.code === "quota_exhausted") { report.stopped = "سهمیه امروز اجازه ادامه نداد. فردا دوباره اجرا کنید."; break outer; }
      }
    }
    log(`  ${i + 1}/${cases.length}`);
  }
  return finish();
}
const ask = (agent: Awaited<ReturnType<typeof loadAgent>>, model: string, mode: Case["mode"], message: string) =>
  completeText({ agent, model, tier: "standard", purpose: "evaluation", reasoning: false, maxTokens: 900, system: { stable: stableSystem(agent), dynamic: dynamicSystem({ mode, learning: emptyLearning, sources: [], media: [] }) }, turns: [{ role: "user", text: studentTurn(message) }] });

const f = (n: number | null, unit = "") => (n === null ? "—" : `${Math.round(n * 10) / 10}${unit}`);
export function toMarkdown(r: Report): string {
  const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n+/g, " ");
  return `# بررسی هوش مصنوعی آموزیار هوشمند

${r.provider === "Cloudflare Workers AI" ? "" : "> **این اجرا با سرور آزمایشی ساختگی بوده است و چیزی درباره مدل واقعی نمی‌گوید.**\n"}
- شروع: ${r.startedAt}
- اتصال: ${r.connection.ok ? `برقرار، ${f(r.connection.latencyMs ?? null, " ms")}` : `ناموفق، ${r.connection.error ?? ""}`}
- مصرف این اجرا: ${f(r.quotaAfter - r.quotaBefore)} نورون
${r.stopped ? `- **ناتمام:** ${r.stopped}\n` : ""}
## سه معلم
${r.teachers.map((t) => `- ${t.slug}: ${t.ok ? "پاسخ داد" : `ناموفق، ${t.error ?? "پاسخ خالی"}`}`).join("\n")}

## مقایسه
| مدل | پاسخ | درستی | درستی ریاضی | نشانه‌های تدریس خوب | میانه زمان | نورون هر پاسخ |
|---|---|---|---|---|---|---|
${r.summary.map((s) => `| ${s.model} | ${s.answered}/${s.cases} | ${f(s.accuracyPercent, "%")} | ${f(s.mathAccuracyPercent, "%")} | ${f(s.qualityPercent, "%")} | ${f(s.medianLatencyMs, " ms")} | ${f(s.neuronsPerReply)} |`).join("\n")}

درستی ریاضی با محاسبه قطعی بررسی شده است. درستی زبان با وجود واژه‌های لازم، و «نشانه‌های تدریس خوب» با یک فهرست ثابت سنجیده شده است. کیفیت واقعی آموزش را یک معلم با خواندن پاسخ‌ها در فایل JSON باید قضاوت کند.

## ریز نتیجه‌ها
| سؤال | بخش | مدل | درست | نشانه‌ها | خطا |
|---|---|---|---|---|---|
${r.results.map((x) => `| ${x.id} | ${x.area} | ${x.model.split("/").pop()} | ${x.scored ? (x.scored.accurate ? "بله" : "نه") : "—"} | ${x.scored ? `${x.scored.traits.filter((t) => t.ok).length}/${x.scored.traits.length}` : "—"} | ${cell(x.error ?? "")} |`).join("\n")}
`;
}
