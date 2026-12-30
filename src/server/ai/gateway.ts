/** The only door to a model. Limits, queue, daily quota and usage records all live here. */
import { and, eq, gte, sql } from "drizzle-orm";
import { db, schema } from "../db";
import { AppError } from "../errors";
import { getSettings } from "../services/settings";
import { hit } from "../rate-limit";
import { connectProvider, modelInfo, type LoadedAgent, type ProviderRow, type Tier } from "./agents";
import { CLOUDFLARE_MODELS, UNKNOWN_RATE } from "./providers/cloudflare";
import { PROVIDER_ERROR_LABELS, ProviderError, type ChatTurn, type StopReason, type Usage } from "./providers/types";
import { enterQueue } from "./queue";
import { markExhausted, quotaError, refreshAccountUsage, reserveNeurons } from "./quota";

const { aiAgentUsage: usage } = schema;
export type Purpose = "chat" | "grading" | "memory" | "questions" | "report" | "embedding" | "sandbox" | "evaluation" | "page_reading";
/** What a student is waiting for right now. Everything else stops first when the day's allowance runs low. */
const ESSENTIAL: ReadonlySet<Purpose> = new Set(["chat", "grading"]);

export type RunInput = {
  agent: LoadedAgent; tier: Tier; purpose: Purpose; studentId?: string | null; subjectId?: string | null;
  system: { stable: string; dynamic: string }; turns: ChatTurn[]; maxTokens?: number; signal?: AbortSignal; model?: string; reasoning?: boolean;
};
export type RunEvent = { type: "waiting"; position: number } | { type: "text"; text: string } | { type: "end"; stop: StopReason; usage: Usage; model: string; latencyMs: number };

type Rates = { inputNeurons: number; outputNeurons: number };
async function neuronRates(providerId: string, model: string): Promise<Rates> {
  const row = await modelInfo(providerId, model);
  if (row?.inputNeurons && row.outputNeurons) return { inputNeurons: Number(row.inputNeurons), outputNeurons: Number(row.outputNeurons) };
  return CLOUDFLARE_MODELS.find((m) => m.model === model) ?? UNKNOWN_RATE;
}
export const neuronsFor = (r: Rates, input: number, output: number) => (input * r.inputNeurons + output * r.outputNeurons) / 1e6;
/** Upper bound used only for the reservation; Persian needs well under one token per character. */
const maxInputTokens = (i: Pick<RunInput, "system" | "turns">) =>
  Math.ceil((i.system.stable.length + i.system.dynamic.length + i.turns.reduce((s, t) => s + t.text.length, 0)) * 0.7) + i.turns.reduce((s, t) => s + (t.images?.length ?? 0) * 1500, 0) + 50;

export async function* runModel(input: RunInput): AsyncGenerator<RunEvent> {
  const { agent, purpose } = input;
  const model = input.model ?? agent.model(input.tier), maxTokens = input.maxTokens ?? agent.config.maxOutputTokens;
  const cloudflare = agent.provider.row.kind === "cloudflare", essential = ESSENTIAL.has(purpose);
  if (input.turns.some((t) => t.images?.length)) {
    const known = (await modelInfo(agent.provider.row.id, model))?.supportsImages ?? CLOUDFLARE_MODELS.find((m) => m.model === model)?.images ?? true;
    if (!known) throw new AppError(422, "no_images", "مدل این معلم تصویر را نمی‌بیند. سؤال را بنویس.");
  }
  await checkLimits(input);

  let position = 0, wake: (() => void) | null = null;
  const entered = enterQueue(essential ? 0 : 1, { signal: input.signal, onWait: (p) => { position = p; wake?.(); } });
  let leave: (() => Promise<void>) | null = null;
  void entered.then((l) => { leave = l; wake?.(); }, () => wake?.());
  let told = 0;
  while (!leave) {
    if (position !== told) { told = position; yield { type: "waiting", position }; }
    await Promise.race([entered, new Promise<void>((r) => { wake = r; })]);
  }
  const started = Date.now();
  let finished = false;
  try {
    const rates = cloudflare ? await neuronRates(agent.provider.row.id, model) : null;
    if (cloudflare) await refreshAccountUsage();
    const hold = rates ? await reserveNeurons(neuronsFor(rates, maxInputTokens(input), maxTokens), essential) : null;
    const record = async (status: string, u: Usage, error?: ProviderError) => {
      const known = u.inputTokens !== null && u.outputTokens !== null;
      const neurons = !rates ? null : u.neurons ?? (known ? neuronsFor(rates, u.inputTokens!, u.outputTokens!) : null);
      // A request that failed before any answer costs nothing; an interrupted answer keeps its reservation.
      await hold?.settle(neurons ?? (status === "error" && !gotText ? 0 : null));
      const price = known && u.cost === null && !cloudflare ? await modelInfo(agent.provider.row.id, model) : null;
      const cost = u.cost ?? (price?.inputPrice && price.outputPrice ? (u.inputTokens! * Number(price.inputPrice) + u.outputTokens! * Number(price.outputPrice)) / 1e6 : null);
      await db.insert(usage).values({
        agentId: agent.id, studentId: input.studentId ?? null, subjectId: input.subjectId ?? null, providerId: agent.provider.row.id, provider: agent.provider.row.name, model, purpose,
        inputTokens: u.inputTokens, outputTokens: u.outputTokens, cost: cost === null ? null : cost.toFixed(6), costBasis: u.cost !== null ? "provider" : cost !== null ? "price_list" : null,
        neurons: neurons === null ? null : neurons.toFixed(4), neuronsBasis: u.neurons !== null ? "provider" : neurons !== null ? "rate_table" : null,
        requestStatus: status, errorCode: error?.code ?? null, errorMessage: error?.message ?? null, latencyMs: Date.now() - started,
      });
    };
    const none: Usage = { inputTokens: null, outputTokens: null, cost: null, neurons: null };
    let gotText = false;
    try {
      for await (const e of agent.provider.api.stream({ model, system: input.system, turns: input.turns, maxTokens, temperature: agent.config.temperature, reasoning: input.reasoning ?? agent.config.reasoning, signal: input.signal })) {
        if (e.type === "text") { gotText = true; yield e; }
        else {
          finished = true;
          await record("ok", e.usage);
          yield { type: "end", stop: e.stop, usage: e.usage, model, latencyMs: Date.now() - started };
        }
      }
    } catch (e) {
      finished = true;
      if (input.signal?.aborted) { await record("aborted", none); throw e; }
      const pe = e instanceof ProviderError ? e : new ProviderError("unknown", (e as Error)?.message?.slice(0, 200) ?? "");
      await record("error", none, pe);
      if (pe.code === "quota_exhausted") { await markExhausted(); throw quotaError(false); }
      throw new AppError(pe.code === "rate_limit" || pe.code === "capacity" ? 503 : 502, `ai_${pe.code}`, `${PROVIDER_ERROR_LABELS[pe.code]}. کمی بعد دوباره امتحان کن.`);
    } finally {
      // The reader stopped listening in the middle of an answer.
      if (!finished) await record("aborted", none);
    }
  } finally { await leave!(); }
}

export async function completeText(input: RunInput): Promise<{ text: string; stop: StopReason; usage: Usage; model: string; latencyMs: number }> {
  let text = "";
  for await (const e of runModel(input)) {
    if (e.type === "text") text += e.text;
    else if (e.type === "end") return { text, stop: e.stop, usage: e.usage, model: e.model, latencyMs: e.latencyMs };
  }
  throw new AppError(502, "ai_unknown", "پاسخ هوش مصنوعی کامل نشد.");
}

const DAY = 86_400;
const utcMidnight = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
const over = (code: string, message: string) => new AppError(429, code, message);

async function checkLimits(input: RunInput) {
  const s = await getSettings(), c = input.agent.config, { studentId } = input;
  const spent = async (since: Date, where: ReturnType<typeof eq>) => {
    const [r] = await db.select({ tokens: sql<number>`coalesce(sum(${usage.inputTokens} + ${usage.outputTokens}), 0)::float8`, cost: sql<number>`coalesce(sum(${usage.cost}), 0)::float8` }).from(usage).where(and(gte(usage.createdAt, since), where));
    return r;
  };
  const monthStart = new Date(new Date().toISOString().slice(0, 7) + "-01T00:00:00Z");
  if (studentId) {
    const today = await spent(utcMidnight(), eq(usage.studentId, studentId));
    if (s.dailyTokensPerStudent && today.tokens >= s.dailyTokensPerStudent) throw over("student_token_limit", "سهم امروز تو از کلاس هوشمند تمام شد. فردا ادامه می‌دهیم. تمرین‌ها و آزمون‌ها باز هستند.");
    if (c.dailyTokenLimit) {
      const [r] = await db.select({ t: sql<number>`coalesce(sum(${usage.inputTokens} + ${usage.outputTokens}), 0)::float8` }).from(usage).where(and(gte(usage.createdAt, utcMidnight()), eq(usage.studentId, studentId), eq(usage.agentId, input.agent.id)));
      if (r.t >= c.dailyTokenLimit) throw over("agent_token_limit", "سهم امروز تو از این معلم تمام شد. فردا ادامه می‌دهیم.");
    }
  }
  if (s.monthlyTokens && (await spent(monthStart, sql`true` as never)).tokens >= s.monthlyTokens) throw over("monthly_token_limit", "سقف مصرف این ماه پر شده است.");
  if (input.agent.provider.row.kind !== "cloudflare") {
    if (s.monthlyCostUsd && (await spent(monthStart, sql`true` as never)).cost >= s.monthlyCostUsd) throw over("monthly_cost_limit", "سقف هزینه این ماه پر شده است.");
    if (c.monthlyCostLimit && (await spent(monthStart, eq(usage.agentId, input.agent.id))).cost >= Number(c.monthlyCostLimit)) throw over("agent_cost_limit", "سقف هزینه این معلم برای این ماه پر شده است.");
  }
}

/** Counts one message of a student; atomic, so parallel requests cannot slip through. */
export async function countStudentMessage(studentId: string, agent: LoadedAgent) {
  const s = await getSettings(), c = agent.config;
  if (s.dailyMessagesPerStudent && (await hit(`ai-msg:${studentId}`, DAY)) > s.dailyMessagesPerStudent) throw over("student_message_limit", "به سقف پیام‌های امروز رسیدی. فردا ادامه می‌دهیم. تمرین‌ها و آزمون‌ها باز هستند.");
  if (c.dailyMessageLimit && (await hit(`ai-msg:${studentId}:${agent.id}`, DAY)) > c.dailyMessageLimit) throw over("agent_message_limit", "به سقف پیام‌های امروز با این معلم رسیدی. فردا ادامه می‌دهیم.");
}

/** Embeddings for semantic search. Counted in the same daily ledger, as background work. */
export async function embedTexts(provider: ProviderRow, model: string, texts: string[]): Promise<number[][]> {
  const api = connectProvider(provider), cloudflare = provider.kind === "cloudflare";
  const rates = cloudflare ? await embeddingRates(provider.id, model) : null;
  const hold = rates ? await reserveNeurons(neuronsFor(rates, Math.ceil(texts.join("").length * 0.7) + 50, 0), false) : null;
  const started = Date.now(), base = { providerId: provider.id, provider: provider.name, model, purpose: "embedding" as const };
  try {
    const r = await api.embed(model, texts);
    const neurons = rates && r.inputTokens !== null ? neuronsFor(rates, r.inputTokens, 0) : null;
    await hold?.settle(neurons);
    await db.insert(usage).values({ ...base, inputTokens: r.inputTokens, outputTokens: 0, neurons: neurons?.toFixed(4) ?? null, neuronsBasis: neurons === null ? null : "rate_table", requestStatus: "ok", latencyMs: Date.now() - started });
    return r.vectors;
  } catch (e) {
    await hold?.settle(0);
    const code = e instanceof ProviderError ? e.code : "unknown";
    await db.insert(usage).values({ ...base, requestStatus: "error", errorCode: code, errorMessage: (e as Error).message?.slice(0, 300), latencyMs: Date.now() - started });
    if (code === "quota_exhausted") await markExhausted();
    throw e;
  }
}
async function embeddingRates(providerId: string, model: string): Promise<Rates> {
  const row = await modelInfo(providerId, model);
  return { inputNeurons: Number(row?.inputNeurons ?? CLOUDFLARE_MODELS.find((m) => m.model === model)?.inputNeurons ?? 20_000), outputNeurons: 0 };
}

/** The "test connection" button. Even this tiny request is reserved in the daily ledger and logged like every other. */
export async function probeProvider(provider: ProviderRow, model: string): Promise<{ reply: string; usage: Usage; latencyMs: number }> {
  const api = connectProvider(provider), started = Date.now(), base = { providerId: provider.id, provider: provider.name, model, purpose: "sandbox" as const };
  const rates = provider.kind === "cloudflare" ? await neuronRates(provider.id, model) : null;
  const hold = rates ? await reserveNeurons(neuronsFor(rates, 100, 200), false) : null;
  let reply = "", used: Usage = { inputTokens: null, outputTokens: null, cost: null, neurons: null };
  try {
    for await (const e of api.stream({ model, system: { stable: "Reply with one short word.", dynamic: "" }, turns: [{ role: "user", text: "سلام" }], maxTokens: 200, temperature: null, reasoning: false })) {
      if (e.type === "text") reply += e.text; else used = e.usage;
    }
    const neurons = used.neurons ?? (rates && used.inputTokens !== null && used.outputTokens !== null ? neuronsFor(rates, used.inputTokens, used.outputTokens) : null);
    await hold?.settle(neurons);
    await db.insert(usage).values({ ...base, inputTokens: used.inputTokens, outputTokens: used.outputTokens, neurons: neurons?.toFixed(4) ?? null, neuronsBasis: used.neurons !== null ? "provider" : neurons !== null ? "rate_table" : null, requestStatus: "ok", latencyMs: Date.now() - started });
    return { reply, usage: used, latencyMs: Date.now() - started };
  } catch (e) {
    await hold?.settle(0);
    const code = e instanceof ProviderError ? e.code : "unknown";
    await db.insert(usage).values({ ...base, requestStatus: "error", errorCode: code, errorMessage: (e as Error).message?.slice(0, 300), latencyMs: Date.now() - started });
    if (code === "quota_exhausted") await markExhausted();
    throw e;
  }
}
