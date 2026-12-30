export type ChatImage = { mime: string; base64: string };
export type ChatTurn = { role: "user" | "assistant"; text: string; images?: ChatImage[] };
export type ChatRequest = {
  model: string;
  /** `stable` is the same for every request of an agent, so vendors can cache it; `dynamic` changes per student and message */
  system: { stable: string; dynamic: string };
  turns: ChatTurn[];
  maxTokens: number;
  /** null: leave the parameter out; several current models reject it */
  temperature: number | null;
  /** let the model think silently before it answers, where it can */
  reasoning: boolean;
  signal?: AbortSignal;
};
/** Real numbers from the provider, or null. Never an estimate. */
export type Usage = { inputTokens: number | null; outputTokens: number | null; cost: number | null; neurons: number | null };
export type StopReason = "end" | "length" | "refusal" | "other";
export type ProviderEvent = { type: "text"; text: string } | { type: "end"; usage: Usage; stop: StopReason };

export type ProviderErrorCode =
  | "auth" | "quota_exhausted" | "capacity" | "rate_limit" | "overloaded" | "bad_request" | "too_large" | "not_found" | "paid_only"
  | "network" | "timeout" | "unsupported" | "unknown";
export class ProviderError extends Error {
  constructor(public code: ProviderErrorCode, message: string) { super(message); this.name = "ProviderError"; }
}
/** Only these may succeed when the very same request is sent again. */
export const RETRYABLE: ReadonlySet<ProviderErrorCode> = new Set(["capacity", "rate_limit", "overloaded", "network", "timeout"]);

/** Everything the teaching engine knows about a model vendor. A new vendor needs one new file that implements this. */
export interface AiProvider {
  stream(req: ChatRequest): AsyncGenerator<ProviderEvent>;
  listModels(): Promise<string[]>;
  embed(model: string, texts: string[]): Promise<{ vectors: number[][]; inputTokens: number | null }>;
}
export type RetryPolicy = { retries: number; baseMs: number };
export type ProviderConfig = { baseUrl: string; apiKey: string | null; timeoutMs: number; retry: RetryPolicy };

/** Exponential backoff with full jitter, so that many waiting requests do not come back at the same moment. */
export const backoffMs = (attempt: number, baseMs: number, random = Math.random) => Math.round(random() * Math.min(15_000, baseMs * 2 ** attempt));

export function codeFromStatus(status: number): ProviderErrorCode {
  if (status === 401 || status === 403) return "auth";
  if (status === 404 || status === 410) return "not_found";
  if (status === 408) return "timeout";
  if (status === 413) return "too_large";
  if (status === 429) return "rate_limit";
  if (status >= 500) return "overloaded";
  return status >= 400 ? "bad_request" : "unknown";
}
export const PROVIDER_ERROR_LABELS: Record<ProviderErrorCode, string> = {
  auth: "کلید یا حساب پذیرفته نشد", quota_exhausted: "سهمیه رایگان امروز تمام شده است", capacity: "ظرفیت مدل موقتاً پر است", rate_limit: "تعداد درخواست‌ها از حد گذشت",
  overloaded: "سرویس هوش مصنوعی در دسترس نیست", bad_request: "درخواست پذیرفته نشد", too_large: "درخواست خیلی بزرگ است", not_found: "مدل پیدا نشد یا کنار گذاشته شده است",
  paid_only: "این مدل فقط در طرح پولی است", network: "ارتباط برقرار نشد", timeout: "پاسخ طول کشید", unsupported: "پشتیبانی نمی‌شود", unknown: "خطای ناشناخته",
};
