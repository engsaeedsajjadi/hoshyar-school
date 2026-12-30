import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "../db";
import { decryptSecret } from "../crypto";
import { env } from "../env";
import { AppError } from "../errors";
import { cloudflareCredentials, PROVIDER_KINDS, providerEnabled, type AiProvider, type ProviderKind } from "./providers";
import type { Capability } from "@/domain/capabilities";

const { aiAgents, aiAgentConfigs, aiAgentSubjects, aiAgentPromptVersions, aiProviders, aiModels } = schema;
export type Tier = "light" | "standard" | "strong";
export type ProviderRow = typeof aiProviders.$inferSelect;

export type LoadedAgent = {
  id: string; slug: string; name: string;
  config: typeof aiAgentConfigs.$inferSelect;
  prompt: { version: number; systemPrompt: string; learningRules: string[] };
  provider: { row: ProviderRow; api: AiProvider };
  model: (tier: Tier) => string;
  can: (c: Capability) => boolean;
};
export type AgentProblem = "disabled" | "no_prompt" | "not_configured";
export const AGENT_PROBLEMS: Record<AgentProblem, string> = {
  disabled: "این معلم فعلاً غیرفعال است.",
  no_prompt: "برای این معلم هنوز پرامپتی منتشر نشده است.",
  not_configured: "هوش مصنوعی این معلم هنوز تنظیم نشده است. تا آن وقت می‌توانی تمرین حل کنی و آزمون بدهی.",
};
export class AgentUnavailable extends AppError {
  constructor(public problem: AgentProblem) { super(503, `agent_${problem}`, AGENT_PROBLEMS[problem]); }
}

/** The agent in charge of a subject: the primary one, or null when a manager has assigned none. */
export async function agentForSubject(subjectId: string, gradeId: string) {
  const [row] = await db.select({ id: aiAgents.id, name: aiAgents.name, avatar: aiAgents.avatar, status: aiAgents.status, description: aiAgents.description })
    .from(aiAgentSubjects).innerJoin(aiAgents, eq(aiAgents.id, aiAgentSubjects.agentId))
    .where(and(eq(aiAgentSubjects.subjectId, subjectId), eq(aiAgentSubjects.gradeId, gradeId), eq(aiAgentSubjects.isPrimary, true), isNull(aiAgents.deletedAt)));
  return row ?? null;
}

export function connectProvider(row: ProviderRow): AiProvider {
  const e = env(), kind = row.kind as ProviderKind;
  const creds = kind === "cloudflare" ? cloudflareCredentials() : row.apiKeyCiphertext ? { baseUrl: row.baseUrl!, apiKey: decryptSecret(row.apiKeyCiphertext) } : null;
  if (row.status !== "active" || !providerEnabled(kind) || !creds) throw new AgentUnavailable("not_configured");
  return PROVIDER_KINDS[kind].create({ ...creds, timeoutMs: e.AI_REQUEST_TIMEOUT_MS, retry: { retries: e.AI_MAX_RETRIES, baseMs: e.AI_RETRY_BASE_MS } });
}

/** Loads configuration, published prompt and provider. `versionId` is used by the sandbox only. */
export async function loadAgent(agentId: string, opts: { versionId?: string; allowDisabled?: boolean } = {}): Promise<LoadedAgent> {
  const [row] = await db.select({ agent: aiAgents, config: aiAgentConfigs, provider: aiProviders }).from(aiAgents)
    .innerJoin(aiAgentConfigs, eq(aiAgentConfigs.agentId, aiAgents.id)).leftJoin(aiProviders, eq(aiProviders.id, aiAgentConfigs.providerId))
    .where(and(eq(aiAgents.id, agentId), isNull(aiAgents.deletedAt)));
  if (!row || (row.agent.status !== "active" && !opts.allowDisabled)) throw new AgentUnavailable("disabled");
  const [prompt] = await db.select().from(aiAgentPromptVersions).where(and(eq(aiAgentPromptVersions.agentId, agentId), opts.versionId ? eq(aiAgentPromptVersions.id, opts.versionId) : eq(aiAgentPromptVersions.status, "published")));
  if (!prompt) throw new AgentUnavailable("no_prompt");
  if (!row.provider) throw new AgentUnavailable("not_configured");
  const c = row.config;
  const standard = c.modelName ?? (row.provider.kind === "cloudflare" ? env().AI_DEFAULT_MODEL : null);
  if (!standard) throw new AgentUnavailable("not_configured");
  return {
    id: row.agent.id, slug: row.agent.slug, name: row.agent.name, config: c,
    prompt: { version: prompt.version, systemPrompt: prompt.systemPrompt, learningRules: prompt.learningRules },
    provider: { row: row.provider, api: connectProvider(row.provider) },
    model: (tier) => (tier === "light" ? c.lightModelName : tier === "strong" ? c.strongModelName : null) ?? standard,
    can: (cap) => c.capabilities.includes(cap),
  };
}

export async function agentProblem(agentId: string): Promise<AgentProblem | null> {
  try { await loadAgent(agentId); return null; } catch (e) { if (e instanceof AgentUnavailable) return e.problem; throw e; }
}

export async function modelInfo(providerId: string, model: string) {
  const [m] = await db.select().from(aiModels).where(and(eq(aiModels.providerId, providerId), eq(aiModels.modelName, model)));
  return m ?? null;
}
