import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, isNull, max, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema, type Tx } from "../db";
import { audit } from "../audit";
import type { CurrentUser } from "../auth";
import { encryptSecret } from "../crypto";
import { env } from "../env";
import { AppError, badRequest, conflict, notFound } from "../errors";
import { agentProblem, connectProvider, loadAgent } from "../ai/agents";
import { completeText, probeProvider } from "../ai/gateway";
import { dynamicSystem, stableSystem, studentTurn } from "../ai/prompts";
import { assertEndpointAllowed, cloudflareCredentials, PROVIDER_ERROR_LABELS, PROVIDER_KINDS, ProviderError, providerEnabled, type ProviderKind } from "../ai/providers";
import { CLOUDFLARE_MODELS } from "../ai/providers/cloudflare";
import { retrieve } from "../ai/retrieval";
import { gradeSeven } from "./students";
import { ALL_CAPABILITIES, MODE_KEYS, type Capability } from "@/domain/capabilities";

const { aiAgents: agents, aiAgentConfigs: configs, aiAgentSubjects: links, aiAgentPromptVersions: prompts, aiAgentSources, aiAgentTestRuns: runs, aiAgentUsage: usage, aiProviders: providers, aiModels, subjects } = schema;

const model = z.string().trim().max(160).transform((s) => s || null).nullable();
export const agentConfigSchema = z.object({
  providerId: z.uuid().nullable(), modelName: model, lightModelName: model, strongModelName: model,
  temperature: z.number().min(0).max(2).nullable(), maxOutputTokens: z.number().int().min(200, "دست‌کم ۲۰۰").max(16_000), reasoning: z.boolean(),
  capabilities: z.array(z.enum(ALL_CAPABILITIES as [Capability, ...Capability[]])), useAllSources: z.boolean(), sourceIds: z.array(z.uuid()).max(200).default([]),
  dailyMessageLimit: z.number().int().positive().max(10_000).nullable(), dailyTokenLimit: z.number().int().positive().nullable(), monthlyCostLimit: z.number().positive().nullable(),
});
export const agentSchema = z.object({
  name: z.string().trim().min(2, "نام معلم را بنویسید.").max(80),
  slug: z.string().trim().regex(/^[a-z][a-z0-9_]{2,40}$/, "شناسه باید با حرف کوچک انگلیسی شروع شود و فقط حرف کوچک، عدد و _ داشته باشد."),
  description: z.string().trim().max(400).default(""), subjectId: z.uuid("درس را انتخاب کنید."), avatar: z.enum(["speech", "book", "math", "spark"]).default("spark"), color: z.enum(["blue", "teal", "violet", "amber"]).default("blue"),
});
export const promptSchema = z.object({
  systemPrompt: z.string().trim().min(40, "پرامپت خیلی کوتاه است.").max(8000, "پرامپت نباید بیشتر از ۸۰۰۰ نویسه باشد؛ هر پیام دانش‌آموز آن را دوباره می‌فرستد."),
  learningRules: z.array(z.string().trim().min(3).max(400)).max(20), changeNote: z.string().trim().max(300).default(""),
});

export async function listAgents() {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const rows = await db.select({
    id: agents.id, slug: agents.slug, name: agents.name, description: agents.description, avatar: agents.avatar, color: agents.color, status: agents.status,
    subjectId: subjects.id, subjectName: subjects.name, isPrimary: links.isPrimary, provider: providers.name, modelName: configs.modelName, providerKind: providers.kind,
    version: sql<number | null>`(select version from ${prompts} where agent_id = ${agents.id} and status = 'published')`,
    requests: sql<number>`(select count(*)::int from ${usage} where agent_id = ${agents.id} and created_at >= ${since})`,
    errors: sql<number>`(select count(*)::int from ${usage} where agent_id = ${agents.id} and created_at >= ${since} and request_status = 'error')`,
  }).from(agents).innerJoin(configs, eq(configs.agentId, agents.id)).leftJoin(links, eq(links.agentId, agents.id)).leftJoin(subjects, eq(subjects.id, links.subjectId)).leftJoin(providers, eq(providers.id, configs.providerId))
    .where(isNull(agents.deletedAt)).orderBy(asc(subjects.sequence), agents.name);
  return Promise.all(rows.map(async (r) => ({ ...r, modelName: r.modelName ?? (r.providerKind === "cloudflare" ? env().AI_DEFAULT_MODEL : null), problem: r.status === "active" ? await agentProblem(r.id) : ("disabled" as const) })));
}
async function find(id: string, tx: Tx = db) {
  const [a] = await tx.select().from(agents).where(and(eq(agents.id, id), isNull(agents.deletedAt)));
  if (!a) throw notFound("معلم هوشمند");
  return a;
}
export async function agentDetail(id: string) {
  const a = await find(id);
  const [[config], [link], versions, sourceRows, errors, stats, providerRows] = await Promise.all([
    db.select().from(configs).where(eq(configs.agentId, id)),
    db.select().from(links).where(eq(links.agentId, id)),
    db.select().from(prompts).where(eq(prompts.agentId, id)).orderBy(desc(prompts.version)),
    db.select({ id: aiAgentSources.sourceId }).from(aiAgentSources).where(eq(aiAgentSources.agentId, id)),
    db.select({ id: usage.id, code: usage.errorCode, message: usage.errorMessage, model: usage.model, purpose: usage.purpose, createdAt: usage.createdAt }).from(usage).where(and(eq(usage.agentId, id), eq(usage.requestStatus, "error"))).orderBy(desc(usage.createdAt)).limit(20),
    db.select({ day: sql<string>`to_char(${usage.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`, requests: sql<number>`count(*)::int`, input: sql<number>`coalesce(sum(${usage.inputTokens}),0)::float8`, output: sql<number>`coalesce(sum(${usage.outputTokens}),0)::float8`, neurons: sql<number>`coalesce(sum(${usage.neurons}),0)::float8` }).from(usage).where(and(eq(usage.agentId, id), gte(usage.createdAt, new Date(Date.now() - 14 * 86_400_000)))).groupBy(sql`1`).orderBy(sql`1`),
    providerOptions(),
  ]);
  return { agent: a, config, subjectId: link?.subjectId ?? null, isPrimary: link?.isPrimary ?? false, versions, sourceIds: sourceRows.map((s) => s.id), errors, stats, providers: providerRows, problem: await agentProblem(id), defaultModel: env().AI_DEFAULT_MODEL };
}
export type AgentDetail = Awaited<ReturnType<typeof agentDetail>>;

export async function createAgent(user: CurrentUser, input: z.output<typeof agentSchema> & { prompt: z.output<typeof promptSchema> }, ip: string) {
  const grade = await gradeSeven();
  const [cf] = await db.select({ id: providers.id }).from(providers).where(eq(providers.kind, "cloudflare")).limit(1);
  return db.transaction(async (tx) => {
    const { subjectId, prompt, ...fields } = input;
    const [a] = await tx.insert(agents).values({ ...fields, createdBy: user.id }).onConflictDoNothing().returning({ id: agents.id });
    if (!a) throw conflict("این شناسه قبلاً استفاده شده است.", "slug_taken");
    const [has] = await tx.select({ id: links.agentId }).from(links).where(and(eq(links.subjectId, subjectId), eq(links.gradeId, grade.id), eq(links.isPrimary, true)));
    await tx.insert(links).values({ agentId: a.id, subjectId, gradeId: grade.id, isPrimary: !has });
    await tx.insert(configs).values({ agentId: a.id, providerId: cf?.id ?? null, capabilities: ALL_CAPABILITIES, updatedBy: user.id });
    await tx.insert(prompts).values({ agentId: a.id, version: 1, ...prompt, changeNote: prompt.changeNote || "نسخه اول", status: "published", createdBy: user.id, publishedAt: new Date(), publishedBy: user.id });
    await audit({ actorId: user.id, action: "agent.created", resourceType: "ai_agent", resourceId: a.id, metadata: { slug: input.slug }, ip }, tx);
    return a;
  });
}
// Written out, not agentSchema.partial(): that would fill the missing fields with their defaults and overwrite what is stored.
export const agentPatchSchema = z.object({
  name: agentSchema.shape.name.optional(), slug: agentSchema.shape.slug.optional(), subjectId: agentSchema.shape.subjectId.optional(),
  description: agentSchema.shape.description.unwrap().optional(), avatar: agentSchema.shape.avatar.unwrap().optional(), color: agentSchema.shape.color.unwrap().optional(),
  status: z.enum(["active", "disabled"]).optional(), isPrimary: z.literal(true).optional(),
});
export async function updateAgent(user: CurrentUser, id: string, input: z.output<typeof agentPatchSchema>, ip: string) {
  await find(id);
  const { subjectId, isPrimary, ...given } = input;
  // `.partial()` keeps the defaults of absent fields; only change what was really sent.
  const fields = Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined));
  await db.transaction(async (tx) => {
    if (Object.keys(fields).length) await tx.update(agents).set(fields).where(eq(agents.id, id));
    const [link] = await tx.select().from(links).where(eq(links.agentId, id));
    if (subjectId && link && subjectId !== link.subjectId) { if (link.isPrimary) throw conflict("این معلم مسئول درس فعلی است. اول معلم دیگری را مسئول آن کنید."); await tx.update(links).set({ subjectId }).where(eq(links.agentId, id)); }
    if (isPrimary && link) {
      await tx.update(links).set({ isPrimary: false }).where(and(eq(links.subjectId, link.subjectId), eq(links.gradeId, link.gradeId)));
      await tx.update(links).set({ isPrimary: true }).where(eq(links.agentId, id));
    }
    await audit({ actorId: user.id, action: input.status ? `agent.${input.status}` : "agent.updated", resourceType: "ai_agent", resourceId: id, metadata: { fields: Object.keys(input) }, ip }, tx);
  });
}
/** Logical deletion: conversations and reports that refer to the teacher stay intact. */
export async function deleteAgent(user: CurrentUser, id: string, ip: string) {
  const a = await find(id);
  await db.transaction(async (tx) => {
    await tx.update(agents).set({ deletedAt: new Date(), status: "disabled", slug: `${a.slug}__deleted_${Date.now()}` }).where(eq(agents.id, id));
    await tx.delete(links).where(eq(links.agentId, id));
    await audit({ actorId: user.id, action: "agent.deleted", resourceType: "ai_agent", resourceId: id, metadata: { slug: a.slug }, ip }, tx);
  });
}
export async function saveConfig(user: CurrentUser, id: string, input: z.output<typeof agentConfigSchema>, ip: string) {
  await find(id);
  if (input.providerId) {
    const [p] = await db.select().from(providers).where(eq(providers.id, input.providerId));
    if (!p) throw notFound("ارائه‌دهنده");
    if (!providerEnabled(p.kind)) throw badRequest("این ارائه‌دهنده در تنظیمات سرور قفل است.", "provider_locked");
    if (p.kind !== "cloudflare" && !input.modelName) throw badRequest("نام مدل را بنویسید.");
  }
  const { sourceIds, monthlyCostLimit, ...rest } = input;
  await db.transaction(async (tx) => {
    await tx.update(configs).set({ ...rest, monthlyCostLimit: monthlyCostLimit?.toString() ?? null, updatedBy: user.id, updatedAt: new Date() }).where(eq(configs.agentId, id));
    await tx.delete(aiAgentSources).where(eq(aiAgentSources.agentId, id));
    if (!input.useAllSources && sourceIds.length) await tx.insert(aiAgentSources).values(sourceIds.map((sourceId) => ({ agentId: id, sourceId })));
    await audit({ actorId: user.id, action: "agent.config_changed", resourceType: "ai_agent", resourceId: id, metadata: { model: input.modelName, provider: input.providerId }, ip }, tx);
  });
}

// ---------- prompt versions ----------
/** Every save is a new version. Nothing overwrites an old one, and students keep the published version until someone publishes. */
export async function savePrompt(user: CurrentUser, id: string, input: z.output<typeof promptSchema>, opts: { publish: boolean; restoredFrom?: number }, ip: string) {
  return db.transaction(async (tx) => {
    // Lock the agent row, so that two editors get two different numbers.
    const [a] = await tx.select({ id: agents.id }).from(agents).where(and(eq(agents.id, id), isNull(agents.deletedAt))).for("update");
    if (!a) throw notFound("معلم هوشمند");
    const [{ v }] = await tx.select({ v: max(prompts.version) }).from(prompts).where(eq(prompts.agentId, id));
    const [row] = await tx.insert(prompts).values({ agentId: id, version: (v ?? 0) + 1, ...input, status: "draft", restoredFrom: opts.restoredFrom ?? null, createdBy: user.id }).returning({ id: prompts.id, version: prompts.version });
    await audit({ actorId: user.id, action: "prompt.version_created", resourceType: "ai_agent", resourceId: id, metadata: { version: row.version, restoredFrom: opts.restoredFrom }, ip }, tx);
    if (opts.publish) await publish(tx, user, id, row.id, ip);
    return row;
  });
}
async function publish(tx: Tx, user: CurrentUser, agentId: string, versionId: string, ip: string) {
  await tx.update(prompts).set({ status: "archived" }).where(and(eq(prompts.agentId, agentId), eq(prompts.status, "published"), ne(prompts.id, versionId)));
  const [row] = await tx.update(prompts).set({ status: "published", publishedAt: new Date(), publishedBy: user.id }).where(and(eq(prompts.id, versionId), eq(prompts.agentId, agentId))).returning({ version: prompts.version });
  if (!row) throw notFound("نسخه");
  await audit({ actorId: user.id, action: "prompt.published", resourceType: "ai_agent", resourceId: agentId, metadata: { version: row.version }, ip }, tx);
  return row;
}
export async function publishVersion(user: CurrentUser, agentId: string, versionId: string, ip: string) {
  await find(agentId);
  return db.transaction((tx) => publish(tx, user, agentId, versionId, ip));
}
/** Going back writes the old text as a new published version, so the history stays complete. */
export async function restoreVersion(user: CurrentUser, agentId: string, versionId: string, ip: string) {
  const [old] = await db.select().from(prompts).where(and(eq(prompts.id, versionId), eq(prompts.agentId, agentId)));
  if (!old) throw notFound("نسخه");
  return savePrompt(user, agentId, { systemPrompt: old.systemPrompt, learningRules: old.learningRules, changeNote: `بازگشت به نسخه ${old.version}` }, { publish: true, restoredFrom: old.version }, ip);
}

// ---------- sandbox ----------
export const sandboxSchema = z.object({ message: z.string().trim().min(1, "پیام آزمایشی را بنویسید.").max(3000), versionIds: z.array(z.uuid()).min(1).max(2, "حداکثر دو نسخه را مقایسه کنید."), mode: z.enum(MODE_KEYS as [(typeof MODE_KEYS)[number], ...typeof MODE_KEYS]).default("fix"), model: z.string().max(160).nullable().default(null) });
/** Runs a message against one or two prompt versions. Writes only to ai_agent_test_runs and the usage log: no student, conversation, mastery or memory is touched. */
export async function runSandbox(user: CurrentUser, agentId: string, input: z.output<typeof sandboxSchema>) {
  await find(agentId);
  const [link] = await db.select().from(links).where(eq(links.agentId, agentId));
  const runGroup = randomUUID();
  const one = async (versionId: string) => {
    const agent = await loadAgent(agentId, { versionId, allowDisabled: true });
    const found = link ? await retrieve({ subjectId: link.subjectId, gradeId: link.gradeId, query: input.message, topicId: null, chapterId: null, agentId, useAllSources: agent.config.useAllSources }) : { passages: [], book: null }, sources = found.passages;
    const learning = { level: "beginner" as const, topic: null, weak: [], due: [], mistakes: [], summary: "", nextPlan: "" };
    const base = { agentId, promptVersionId: versionId, promptVersion: agent.prompt.version, runGroup, provider: agent.provider.row.name, model: input.model ?? agent.model("standard"), inputMessage: input.message, createdBy: user.id };
    try {
      const r = await completeText({ agent, tier: "standard", purpose: "sandbox", subjectId: link?.subjectId, model: input.model ?? undefined, system: { stable: stableSystem(agent), dynamic: dynamicSystem({ mode: input.mode, learning, sources, book: found.book, media: [] }) }, turns: [{ role: "user", text: studentTurn(input.message) }] });
      return { ...base, response: r.text, inputTokens: r.usage.inputTokens, outputTokens: r.usage.outputTokens, latencyMs: r.latencyMs, status: "ok" };
    } catch (e) {
      return { ...base, response: null, inputTokens: null, outputTokens: null, latencyMs: null, status: "error", error: e instanceof AppError ? e.message : "خطای ناشناخته" };
    }
  };
  const results = await Promise.all(input.versionIds.map(one));
  return db.insert(runs).values(results).returning();
}
export const listTestRuns = (agentId: string) => db.select().from(runs).where(eq(runs.agentId, agentId)).orderBy(desc(runs.createdAt)).limit(30);

// ---------- providers ----------
export const providerSchema = z.object({
  name: z.string().trim().min(2, "نام را بنویسید.").max(80), kind: z.enum(["anthropic", "openai_compatible"]), baseUrl: z.string().trim().max(300),
  apiKey: z.string().trim().max(500).optional(), status: z.enum(["active", "disabled"]).default("active"),
});
export async function providerOptions() {
  const rows = await db.select({ id: providers.id, name: providers.name, kind: providers.kind, status: providers.status, baseUrl: providers.baseUrl, apiKeyLast4: providers.apiKeyLast4, lastTestAt: providers.lastTestAt, lastTestOk: providers.lastTestOk, lastTestError: providers.lastTestError }).from(providers).orderBy(providers.createdAt);
  return rows.map((p) => ({ ...p, label: PROVIDER_KINDS[p.kind as ProviderKind].label, enabled: providerEnabled(p.kind), configured: p.kind === "cloudflare" ? !!cloudflareCredentials() : !!p.apiKeyLast4 }));
}
export async function saveProvider(user: CurrentUser, id: string | null, input: Partial<z.output<typeof providerSchema>>, ip: string) {
  const [old] = id ? await db.select().from(providers).where(eq(providers.id, id)) : [];
  if (id && !old) throw notFound("ارائه‌دهنده");
  if (old?.kind === "cloudflare" && (input.baseUrl || input.apiKey || input.kind)) throw badRequest("حساب و توکن Cloudflare فقط در متغیرهای محیطی سرور تنظیم می‌شود.", "env_only");
  const kind = (input.kind ?? old?.kind) as ProviderKind;
  if (!providerEnabled(kind)) throw badRequest("این نوع ارائه‌دهنده در تنظیمات سرور قفل است، چون می‌تواند هزینه داشته باشد.", "provider_locked");
  if (input.baseUrl) await assertEndpointAllowed(input.baseUrl);
  const { apiKey, ...rest } = input;
  const key = apiKey ? { apiKeyCiphertext: encryptSecret(apiKey), apiKeyLast4: apiKey.slice(-4) } : {};
  const values = { ...rest, ...key };
  const [row] = id ? await db.update(providers).set(values).where(eq(providers.id, id)).returning({ id: providers.id }) : await db.insert(providers).values(values as typeof providers.$inferInsert).onConflictDoNothing().returning({ id: providers.id });
  if (!row) throw conflict("ارائه‌دهنده‌ای با این نام هست.");
  await audit({ actorId: user.id, action: id ? "provider.updated" : "provider.created", resourceType: "ai_provider", resourceId: row.id, metadata: { keyChanged: !!apiKey }, ip });
  return row;
}
export async function deleteProvider(user: CurrentUser, id: string, ip: string) {
  const [p] = await db.select().from(providers).where(eq(providers.id, id));
  if (!p) throw notFound("ارائه‌دهنده");
  if (p.kind === "cloudflare") throw badRequest("ارائه‌دهنده اصلی حذف نمی‌شود.");
  await db.delete(providers).where(eq(providers.id, id));
  await audit({ actorId: user.id, action: "provider.deleted", resourceType: "ai_provider", resourceId: id, ip });
}
/** A real, very small request. */
export async function testProvider(id: string, modelName: string) {
  const [p] = await db.select().from(providers).where(eq(providers.id, id));
  if (!p) throw notFound("ارائه‌دهنده");
  let ok = false, error: string | null = null, reply = "";
  try { reply = (await probeProvider(p, modelName)).reply; ok = true; }
  catch (e) { if (e instanceof AppError && e.code === "quota_exhausted") throw e; error = e instanceof ProviderError ? `${PROVIDER_ERROR_LABELS[e.code]}: ${e.message}` : (e as Error).message; }
  await db.update(providers).set({ lastTestAt: new Date(), lastTestOk: ok, lastTestError: error }).where(eq(providers.id, id));
  return { ok, error, reply: reply.slice(0, 200) };
}
export async function providerModels(id: string) {
  const [p] = await db.select().from(providers).where(eq(providers.id, id));
  if (!p) throw notFound("ارائه‌دهنده");
  if (p.kind === "cloudflare") return CLOUDFLARE_MODELS.filter((m) => m.outputNeurons).map((m) => m.model);
  try { return await connectProvider(p).listModels(); } catch (e) { throw new AppError(502, "ai_models", e instanceof ProviderError ? PROVIDER_ERROR_LABELS[e.code] : "فهرست مدل‌ها دریافت نشد."); }
}
export const modelRateSchema = z.object({ providerId: z.uuid(), modelName: z.string().trim().min(1).max(160), inputPrice: z.number().min(0).nullable(), outputPrice: z.number().min(0).nullable() });
export async function saveModelRate(user: CurrentUser, input: z.output<typeof modelRateSchema>, ip: string) {
  const v = { inputPrice: input.inputPrice?.toString() ?? null, outputPrice: input.outputPrice?.toString() ?? null };
  await db.insert(aiModels).values({ providerId: input.providerId, modelName: input.modelName, ...v }).onConflictDoUpdate({ target: [aiModels.providerId, aiModels.modelName], set: v });
  await audit({ actorId: user.id, action: "model.price_changed", resourceType: "ai_model", resourceId: input.modelName, ip });
}
