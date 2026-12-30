import type { ChatEvent } from "./ai/orchestrator";
import { AppError } from "./errors";

/**
 * Sends a generator of events as Server-Sent Events. The first step runs
 * before the response starts, so "not allowed", "busy" or "not configured"
 * still arrive as a normal HTTP error.
 */
export async function eventStream(events: AsyncGenerator<ChatEvent>, onEvent?: (e: ChatEvent) => void, onClose?: () => void): Promise<Response> {
  const encoder = new TextEncoder();
  const frame = (e: ChatEvent) => encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  let first: IteratorResult<ChatEvent>;
  try { first = await events.next(); } catch (e) { onClose?.(); throw e; }
  let closed = false;
  const stop = () => { if (!closed) { closed = true; onClose?.(); } };
  let beat: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async start(c) {
      // Keeps proxies from closing a quiet connection while a request waits in the queue.
      beat = setInterval(() => { try { c.enqueue(encoder.encode(": wait\n\n")); } catch { clearInterval(beat); } }, 15_000);
      if (!first.done) { onEvent?.(first.value); c.enqueue(frame(first.value)); }
    },
    async pull(c) {
      try {
        const n = await events.next();
        if (n.done) { clearInterval(beat); c.close(); stop(); return; }
        onEvent?.(n.value);
        c.enqueue(frame(n.value));
      } catch (e) {
        clearInterval(beat);
        if (!(e instanceof AppError)) console.error("[stream]", (e as Error).message);
        c.enqueue(frame({ type: "error", code: e instanceof AppError ? e.code : "internal", message: e instanceof AppError ? e.message : "خطایی رخ داد. دوباره امتحان کن." }));
        c.close(); stop();
      }
    },
    async cancel() { clearInterval(beat); await events.return(undefined).catch(() => {}); stop(); },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" } });
}
