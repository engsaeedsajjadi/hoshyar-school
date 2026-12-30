/**
 * TEST STAND-IN for Cloudflare Workers AI. It is not a model: it recognises the
 * kind of request from the prompt and returns a fixed text, in the streaming
 * format of the real API. It says nothing about the quality of real answers.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

type Turn = { role: string; content: string | { type: string; text?: string }[] };
export type Recorded = { model: string; stream: boolean; maxTokens: number; thinking: unknown; system: string; user: string; turns: number; images: number; authorization: string; raw: string };
export type Control = {
  /** the next responses, one per request, before normal answers resume */
  fail: { status: number; body?: unknown; headers?: Record<string, string>; repeat?: number }[];
  delayMs: number; reportNeurons: boolean; reportUsage: boolean; cutStream: boolean; reply: string | null;
};
const fresh = (): Control => ({ fail: [], delayMs: 0, reportNeurons: false, reportUsage: true, cutStream: false, reply: null });

export const CF_ERRORS = {
  dailyLimit: { status: 429, body: { errors: [{ code: 3036, message: "You have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare's Workers Paid plan if you would like to continue usage." }], success: false } },
  capacity: { status: 429, body: { errors: [{ code: 3040, message: "Capacity temporarily exceeded, please try again." }], success: false } },
  badRequest: { status: 400, body: { errors: [{ code: 5004, message: "Invalid data" }], success: false } },
  auth: { status: 401, body: { errors: [{ code: 10000, message: "Authentication error" }], success: false } },
};
const EX = {
  english: { type: "fill_blank", difficulty: 1, question: "جای خالی را پر کن: She ___ my friend.", answer: "is", accepted: ["is"], hint: "برای she از کدام شکل be استفاده می‌کنیم؟", explanation: "با he و she و it از is استفاده می‌کنیم." },
  arabic: { type: "multiple_choice", difficulty: 1, question: "معنی «کِتاب» چیست؟", options: ["کتاب", "مدرسه", "قلم"], answer: "کتاب", hint: "در فارسی هم هست.", explanation: "کِتاب یعنی کتاب." },
  math: { type: "short_answer", difficulty: 1, question: "حاصل $12-(-5)$ چند است؟", answer: "17", calc: "12-(-5)", hint: "منهای منفی می‌شود مثبت.", explanation: "$12-(-5)=12+5=17$" },
  wrongKey: { type: "short_answer", difficulty: 1, question: "حاصل $2+2$ چند است؟", answer: "5", calc: "2+2" },
};
const text = (t?: Turn) => (typeof t?.content === "string" ? t.content : (t?.content ?? []).map((p) => p.text ?? "").join("\n"));

function answer(system: string, user: string): string {
  if (system.startsWith("You grade one answer")) {
    const max = [...user.matchAll(/^(\d+)\. .*\(max (\d+(?:\.\d+)?)\)$/gm)], given = /<student_answer>([\s\S]*)<\/student_answer>/.exec(user)?.[1] ?? "";
    const share = given.includes("نصفه") ? 0.5 : given.includes("بی‌ربط") ? 0 : 1;
    return JSON.stringify({ criteria: max.map((m) => ({ index: Number(m[1]), points: Number(m[2]) * share, reason: "دلیل آزمایشی" })), feedback: "بازخورد آزمایشی.", mistake_type: share < 1 ? "پاسخ ناقص" : "", confidence: given.includes("نامطمئن") ? 0.1 : 0.9 });
  }
  if (system.startsWith("You keep the learning notes")) {
    const code = /Topics: ([\w-]+)=/.exec(user)?.[1] ?? "x";
    return JSON.stringify({ summary: "خلاصه آزمایشی: با مبحث آشنا شد.", taught: [code], mistakes: [{ topic: code, type: "خطای آزمایشی", description: "یک اشتباه نمونه در گفت‌وگو" }], next: "یک تمرین کوتاه بده." });
  }
  if (system.startsWith("You write exercise questions")) return "```json\n" + JSON.stringify({ questions: [EX.math, EX.wrongKey] }) + "\n```";
  if (system.startsWith("You write a short progress note")) return "گزارش آزمایشی بر پایه داده‌های ثبت‌شده.";
  if (system.startsWith("Transcribe")) return "متن آزمایشی خوانده‌شده از صفحه";
  if (system.startsWith("Reply with one short word")) return "سلام";

  const exercise = (e: unknown) => `آفرین که تمرین می‌خواهی.\n\`\`\`exercise\n${JSON.stringify(e)}\n\`\`\`\nپاسخت را بنویس.`;
  if (user.includes("تمرین انگلیسی")) return exercise(EX.english);
  if (user.includes("تمرین عربی")) return exercise(EX.arabic);
  if (user.includes("تمرین ریاضی")) return exercise(EX.math);
  if (user.includes("تمرین خراب")) return exercise(EX.wrongKey);
  if (user.includes("علامت خطر")) return "[[safety:abuse]]لطفاً با یک بزرگ‌تر حرف بزن.";
  const cite = system.includes("<source n=") ? " این را در منبع ببین [منبع 1]." : "";
  return `پاسخ آزمایشی معلم.${cite} تو چه فکر می‌کنی؟`;
}

export async function startMock(port: number) {
  let control = fresh(), requests: Recorded[] = [], active = 0, maxActive = 0;
  const read = (req: IncomingMessage) => new Promise<string>((r) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => r(b)); });
  const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(body)); };

  const server = createServer(async (req, res) => {
    const raw = await read(req);
    if (req.url === "/__control") { control = { ...fresh(), ...(JSON.parse(raw || "{}") as Partial<Control>) }; requests = []; maxActive = active; return json(res, 200, { ok: true }); }
    if (req.url === "/__requests") return json(res, 200, { requests, maxActive });
    active++; maxActive = Math.max(maxActive, active);
    try {
      const b = JSON.parse(raw || "{}") as { model: string; stream?: boolean; max_completion_tokens?: number; max_tokens?: number; messages?: Turn[]; input?: string[]; chat_template_kwargs?: unknown };
      const turns = b.messages ?? [], system = text(turns.find((t) => t.role === "system")), user = text(turns[turns.length - 1]);
      requests.push({ model: b.model, stream: !!b.stream, maxTokens: b.max_completion_tokens ?? b.max_tokens ?? 0, thinking: b.chat_template_kwargs, system, user, turns: turns.length, images: raw.split('"image_url":{').length - 1, authorization: req.headers.authorization ? "present" : "", raw });
      if (control.delayMs) await new Promise((r) => setTimeout(r, control.delayMs));
      const f = control.fail[0];
      if (f) { if ((f.repeat = (f.repeat ?? 1) - 1) <= 0) control.fail.shift(); return json(res, f.status, f.body ?? { errors: [{ message: "test failure" }] }, f.headers); }
      if (req.url?.endsWith("/embeddings")) return json(res, 200, { data: (b.input ?? []).map((_, index) => ({ index, embedding: [index + 1, 1, 0] })), usage: { prompt_tokens: 10 } });
      if (!req.url?.endsWith("/chat/completions")) return json(res, 404, { errors: [{ code: 7000, message: "No route for that URI" }] });

      const reply = control.reply ?? answer(system, user);
      const usage = { prompt_tokens: Math.ceil((system.length + user.length) / 3), completion_tokens: Math.ceil(reply.length / 3), ...(control.reportNeurons ? { neurons: 12.5 } : {}) };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      const parts = reply.match(/[\s\S]{1,17}/g) ?? [];
      for (const [i, p] of parts.entries()) {
        if (control.cutStream && i === 1) { res.destroy(); return; }
        send({ choices: [{ delta: { content: p }, finish_reason: null }] });
        await new Promise((r) => setTimeout(r, 2));
      }
      send({ choices: [{ delta: {}, finish_reason: "stop" }] });
      if (control.reportUsage) send({ choices: [], usage });
      res.end("data: [DONE]\n\n");
    } finally { active--; }
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  return { close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
