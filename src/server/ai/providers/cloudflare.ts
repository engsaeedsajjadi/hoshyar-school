import { ChatCompletionsProvider } from "./chat-completions";
import { codeFromStatus, ProviderError, type ChatRequest, type ProviderErrorCode } from "./types";

/**
 * Facts from Cloudflare's own pages, read on 2026-12-29:
 * developers.cloudflare.com/workers-ai/platform/pricing, /platform/errors and the two model pages.
 */
export const CLOUDFLARE_MODELS: { model: string; inputNeurons: number; outputNeurons: number; images: boolean }[] = [
  { model: "@cf/google/gemma-4-26b-a4b-it", inputNeurons: 9091, outputNeurons: 27273, images: true },
  { model: "@cf/zai-org/glm-4.7-flash", inputNeurons: 5500, outputNeurons: 36400, images: false },
  { model: "@cf/baai/bge-m3", inputNeurons: 1075, outputNeurons: 0, images: false },
];
/** A model without a published rate is counted at a deliberately high rate. */
export const UNKNOWN_RATE = { inputNeurons: 60_000, outputNeurons: 250_000 };
export const cloudflareBaseUrl = (accountId: string) => `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`;

const CODES: Record<number, ProviderErrorCode> = {
  3036: "quota_exhausted", 3040: "capacity", 5035: "paid_only", 3007: "timeout", 3008: "timeout", 3006: "too_large",
  5007: "not_found", 3042: "not_found", 5028: "not_found", 3023: "auth", 5018: "auth", 3041: "auth", 5016: "auth", 5004: "bad_request", 3003: "bad_request",
};

export class CloudflareWorkersAIProvider extends ChatCompletionsProvider {
  protected override tokenField = "max_completion_tokens" as const;

  /** Both chosen models read this switch in their chat template; without it, hidden thinking would eat the daily allowance. */
  protected override extraBody(req: ChatRequest) { return { chat_template_kwargs: { enable_thinking: req.reasoning } }; }

  protected override classify(status: number, body: string): ProviderError {
    const { code, message } = readError(body);
    const known = code !== null ? CODES[code] : undefined;
    const byText: ProviderErrorCode | undefined = /daily free allocation|used up your daily/i.test(message) ? "quota_exhausted" : /capacity temporarily exceeded/i.test(message) ? "capacity" : undefined;
    return new ProviderError(known ?? byText ?? codeFromStatus(status), `HTTP ${status}${code ? ` (${code})` : ""}: ${message.slice(0, 300)}`);
  }

  /** The compatible API documents no model list, so only the evaluated models are offered. */
  override async listModels() { return CLOUDFLARE_MODELS.filter((m) => m.outputNeurons > 0).map((m) => m.model); }
}

/** The error may arrive in Cloudflare's own envelope or in the OpenAI one. */
export function readError(body: string): { code: number | null; message: string } {
  try {
    const j = JSON.parse(body) as { errors?: { code?: number; message?: string }[]; error?: { code?: number | string; message?: string } | string };
    const e = j.errors?.[0] ?? (typeof j.error === "object" ? j.error : { message: String(j.error ?? body), code: undefined });
    const inText = /\b(3\d{3}|5\d{3})\b/.exec(String(e.message ?? ""));
    const code = Number(e.code) || (inText ? Number(inText[1]) : 0);
    return { code: CODES[code] ? code : null, message: String(e.message ?? body) };
  } catch { return { code: null, message: body }; }
}

/**
 * Neurons used by the whole Cloudflare account today, including other apps on
 * it. Needs the optional analytics token; any problem yields null ("unknown").
 */
export async function accountNeuronsToday(accountId: string, token: string, day: string): Promise<number | null> {
  try {
    const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        query: "query($a:String!,$from:Time!){viewer{accounts(filter:{accountTag:$a}){aiInferenceAdaptiveGroups(limit:1000,filter:{datetimeHour_geq:$from}){sum{totalNeurons}}}}}",
        variables: { a: accountId, from: `${day}T00:00:00Z` },
      }),
    });
    const j = (await res.json()) as { errors?: unknown[]; data?: { viewer?: { accounts?: { aiInferenceAdaptiveGroups?: { sum?: { totalNeurons?: number } }[] }[] } } };
    const groups = j.data?.viewer?.accounts?.[0]?.aiInferenceAdaptiveGroups;
    if (!res.ok || j.errors?.length || !Array.isArray(groups)) return null;
    return groups.reduce((s, g) => s + (g.sum?.totalNeurons ?? 0), 0);
  } catch { return null; }
}
