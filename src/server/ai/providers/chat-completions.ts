import { backoffMs, codeFromStatus, ProviderError, RETRYABLE, type AiProvider, type ChatRequest, type ProviderConfig, type ProviderEvent, type StopReason, type Usage } from "./types";

/** Client for the /chat/completions protocol, shared by every vendor that speaks it. */
export class ChatCompletionsProvider implements AiProvider {
  constructor(protected cfg: ProviderConfig) {}

  /** Vendor-specific request fields */
  protected extraBody(_req: ChatRequest): Record<string, unknown> { return {}; }
  protected tokenField: "max_tokens" | "max_completion_tokens" = "max_tokens";

  /** Vendors override this to recognise their own error codes. */
  protected classify(status: number, body: string): ProviderError {
    let message = body;
    try { message = JSON.parse(body)?.error?.message ?? body; } catch { /* not JSON */ }
    return new ProviderError(codeFromStatus(status), `HTTP ${status}: ${String(message).slice(0, 300)}`);
  }

  async *stream(req: ChatRequest): AsyncGenerator<ProviderEvent> {
    const base = {
      model: req.model, stream: true, stream_options: { include_usage: true },
      ...(req.temperature === null ? {} : { temperature: req.temperature }),
      messages: [
        { role: "system", content: [req.system.stable, req.system.dynamic].filter(Boolean).join("\n\n") },
        ...req.turns.map((t) => ({
          role: t.role,
          content: t.images?.length
            ? [{ type: "text", text: t.text }, ...t.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.base64}` } }))]
            : t.text,
        })),
      ],
    };
    const extra = this.extraBody(req);
    let res: Response;
    try {
      res = await this.request("/chat/completions", { ...base, ...extra, [this.tokenField]: req.maxTokens }, req.signal);
    } catch (e) {
      // One corrected attempt when the server names the field it dislikes; any other invalid request is final.
      if (!(e instanceof ProviderError) || e.code !== "bad_request") throw e;
      if (/max_completion_tokens/.test(e.message) && this.tokenField === "max_tokens") res = await this.request("/chat/completions", { ...base, ...extra, max_completion_tokens: req.maxTokens }, req.signal);
      else if (Object.keys(extra).some((k) => e.message.includes(k))) res = await this.request("/chat/completions", { ...base, [this.tokenField]: req.maxTokens }, req.signal);
      else throw e;
    }
    if (!res.body) throw new ProviderError("unknown", "Empty response body.");

    const usage: Usage = { inputTokens: null, outputTokens: null, cost: null, neurons: null };
    let stop: StopReason = "other", buf = "";
    const dec = new TextDecoder();
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        buf += dec.decode(chunk, { stream: true });
        const lines = buf.split(/\r?\n/);
        buf = lines.pop()!;
        for (const line of lines) {
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          let j: StreamChunk;
          try { j = JSON.parse(data); } catch { continue; }
          if (j.error || j.errors?.length) throw this.classify(Number(j.error?.code) >= 400 ? Number(j.error!.code) : 500, data);
          const c = j.choices?.[0];
          if (c?.delta?.content) yield { type: "text", text: c.delta.content };
          if (c?.finish_reason) stop = c.finish_reason === "stop" ? "end" : c.finish_reason === "length" ? "length" : c.finish_reason === "content_filter" ? "refusal" : "other";
          if (j.usage) {
            usage.inputTokens = j.usage.prompt_tokens ?? usage.inputTokens;
            usage.outputTokens = j.usage.completion_tokens ?? usage.outputTokens;
            if (typeof j.usage.cost === "number") usage.cost = j.usage.cost;
            if (typeof j.usage.neurons === "number") usage.neurons = j.usage.neurons;
          }
        }
      }
    } catch (e) {
      if (e instanceof ProviderError || req.signal?.aborted) throw e;
      throw new ProviderError("network", "The stream was interrupted.");
    }
    yield { type: "end", usage, stop };
  }

  async listModels(): Promise<string[]> {
    const j = (await (await this.request("/models", null)).json()) as { data?: { id: string }[] };
    return (j.data ?? []).map((m) => m.id);
  }

  async embed(model: string, texts: string[]) {
    const j = (await (await this.request("/embeddings", { model, input: texts })).json()) as { data: { index: number; embedding: number[] }[]; usage?: { prompt_tokens?: number } };
    if (j.data?.length !== texts.length) throw new ProviderError("unknown", "Unexpected embeddings response.");
    return { vectors: [...j.data].sort((a, b) => a.index - b.index).map((d) => d.embedding), inputTokens: j.usage?.prompt_tokens ?? null };
  }

  /** Sends one request. Temporary failures are repeated with backoff; permanent ones are thrown at once. */
  protected async request(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
    const url = this.cfg.baseUrl.replace(/\/+$/, "") + path;
    for (let attempt = 0; ; attempt++) {
      let error: ProviderError, retryAfter = 0;
      const timeout = AbortSignal.timeout(this.cfg.timeoutMs);
      try {
        const res = await fetch(url, {
          method: body ? "POST" : "GET", redirect: "error", cache: "no-store",
          headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(this.cfg.apiKey ? { Authorization: `Bearer ${this.cfg.apiKey}` } : {}) },
          body: body ? JSON.stringify(body) : undefined,
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (res.ok) return res;
        retryAfter = Math.min(Number(res.headers.get("retry-after")) || 0, 20) * 1000;
        error = this.classify(res.status, await res.text());
      } catch (e) {
        if (signal?.aborted) throw e;
        error = timeout.aborted ? new ProviderError("timeout", "Request timed out.") : new ProviderError("network", "Could not reach the endpoint.");
      }
      if (!RETRYABLE.has(error.code) || attempt >= this.cfg.retry.retries) throw error;
      await new Promise((r) => setTimeout(r, Math.max(retryAfter, backoffMs(attempt, this.cfg.retry.baseMs))));
      if (signal?.aborted) throw signal.reason;
    }
  }
}
type StreamChunk = {
  error?: { code?: string | number; message?: string };
  errors?: { code?: number; message?: string }[];
  choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number; neurons?: number } | null;
};
