"use client";
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: { path: string; message: string }[]) { super(message); }
}
async function toError(res: Response): Promise<ApiError> {
  const j = await res.json().catch(() => null) as { error?: { code: string; message: string; details?: { path: string; message: string }[] } } | null;
  return new ApiError(res.status, j?.error?.code ?? "http", j?.error?.message ?? "پاسخی از سامانه نرسید. اینترنت را بررسی کنید و دوباره امتحان کنید.", j?.error?.details);
}
const offline = () => new ApiError(0, "offline", "اتصال به سامانه برقرار نشد. اینترنت را بررسی کنید.");

export async function call<T = { ok: true }>(path: string, opts: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown; form?: FormData; raw?: Blob } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form || opts.raw ? "POST" : "GET");
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, body: opts.form ?? opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined), headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined });
  } catch { throw offline(); }
  if (!res.ok) {
    const e = await toError(res);
    if (e.status === 401 && !path.startsWith("/auth/")) window.location.assign("/login");
    throw e;
  }
  return res.json() as Promise<T>;
}

/** Reads Server-Sent Events from a POST request. */
export async function streamCall<E extends { type: string }>(path: string, body: unknown, onEvent: (e: E) => void, signal: AbortSignal) {
  let res: Response;
  try { res = await fetch(`/api${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal }); }
  catch (e) { if (signal.aborted) return; throw e instanceof ApiError ? e : offline(); }
  if (!res.ok || !res.body) throw await toError(res);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "", ended = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      for (let i; (i = buffer.indexOf("\n\n")) !== -1; buffer = buffer.slice(i + 2)) {
        const data = buffer.slice(0, i).split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n");
        if (!data) continue;
        const e = JSON.parse(data) as E;
        if (e.type === "done" || e.type === "error") ended = true;
        onEvent(e);
      }
    }
  } catch (e) { if (signal.aborted) return; if (!(e instanceof SyntaxError)) throw new ApiError(0, "cut", "ارتباط وسط پاسخ قطع شد. صفحه را تازه کن تا ادامه بدهیم."); throw e; }
  if (!ended && !signal.aborted) throw new ApiError(0, "cut", "ارتباط وسط پاسخ قطع شد. صفحه را تازه کن تا ادامه بدهیم.");
}
