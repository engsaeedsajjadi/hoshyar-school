import { Pool } from "pg";
import type { ChatEvent } from "@/server/ai/orchestrator";
import type { Control, Recorded } from "./mock-cloudflare";
import type { Expected, QuestionContent } from "@/domain/questions";

export const BASE = process.env.APP_URL!;
const MOCK = process.env.HOSHYAR_TEST_AI_URL!;
export const pg = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
export const query = async <T extends object = Record<string, unknown>>(text: string, values: unknown[] = []) => (await pg.query(text, values)).rows as T[];

export const mock = {
  set: (c: Partial<Control> = {}) => fetch(`${MOCK}/__control`, { method: "POST", body: JSON.stringify(c) }),
  requests: async () => (await (await fetch(`${MOCK}/__requests`)).json()) as { requests: Recorded[]; maxActive: number },
};

export type Res<T = any> = { status: number; body: T; headers: Headers }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** One browser: keeps its cookie and sends the headers that a browser sends. */
export class Client {
  cookie = "";
  constructor(public ip = `10.${rnd()}.${rnd()}.${rnd()}`) {}
  async raw(method: string, path: string, init: { body?: BodyInit; headers?: Record<string, string>; signal?: AbortSignal; origin?: string | null } = {}) {
    const origin = init.origin === undefined ? BASE : init.origin;
    const res = await fetch(BASE + path, { method, redirect: "manual", signal: init.signal, body: init.body, headers: { "X-Forwarded-For": this.ip, ...(this.cookie ? { Cookie: this.cookie } : {}), ...(origin ? { Origin: origin } : {}), ...init.headers } });
    for (const c of res.headers.getSetCookie()) { const [kv] = c.split(";"); this.cookie = kv.endsWith("=") ? "" : kv; }
    return res;
  }
  async call<T = any>(method: string, path: string, body?: unknown): Promise<Res<T>> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const res = await this.raw(method, "/api" + path, body === undefined ? {} : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    const text = await res.text();
    let parsed: unknown = text;
    try { parsed = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: parsed as T, headers: res.headers };
  }
  get = <T = any>(p: string) => this.call<T>("GET", p); // eslint-disable-line @typescript-eslint/no-explicit-any
  post = <T = any>(p: string, b: unknown = {}) => this.call<T>("POST", p, b); // eslint-disable-line @typescript-eslint/no-explicit-any
  async page(path: string) { const r = await this.raw("GET", path); return { status: r.status, location: r.headers.get("location"), html: await r.text(), headers: r.headers }; }

  async login(username: string, password: string) { return this.post("/auth/login", { username, password }); }
  /** First sign-in with a one-time password, then the forced change */
  async enter(username: string, oneTime: string, password = NEW_PASSWORD) {
    const l = await this.login(username, oneTime);
    if (l.status !== 200) throw new Error(`login ${l.status} ${JSON.stringify(l.body)}`);
    const c = await this.post("/auth/change-password", { currentPassword: oneTime, newPassword: password });
    if (c.status !== 200) throw new Error(`change password ${c.status} ${JSON.stringify(c.body)}`);
    return this;
  }
  async stream(path: string, body: unknown): Promise<{ status: number; events: ChatEvent[]; body: any; text: string }> { // eslint-disable-line @typescript-eslint/no-explicit-any
    const res = await this.raw("POST", "/api" + path, { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
    const raw = await res.text();
    if (!res.headers.get("content-type")?.startsWith("text/event-stream")) return { status: res.status, events: [], body: JSON.parse(raw), text: "" };
    const events = raw.split("\n\n").flatMap((f) => { const d = f.split("\n").find((l) => l.startsWith("data:")); return d ? [JSON.parse(d.slice(5)) as ChatEvent] : []; });
    return { status: res.status, events, body: null, text: events.map((e) => (e.type === "delta" ? e.text : "")).join("") };
  }
  chat = (subject: string, text: string, extra: Record<string, unknown> = {}) => this.stream("/ai/chat", { subject, mode: "practice", text, clientMessageId: crypto.randomUUID(), ...extra });
}
const rnd = () => 1 + Math.floor(Math.random() * 250);
export const NEW_PASSWORD = "Test-Only-Passphrase-47";
export const uid = () => Math.random().toString(36).slice(2, 8);
export const event = <T extends ChatEvent["type"]>(events: ChatEvent[], type: T) => events.find((e) => e.type === type) as Extract<ChatEvent, { type: T }> | undefined;

export async function bossClient() { const c = new Client(); await c.login(process.env.TEST_BOSS_USER!, process.env.TEST_BOSS_PASSWORD!); return c; }
export async function newStudent(manager: Client, opts: { classId?: string | null; fullName?: string } = {}) {
  const username = `st_${uid()}${uid()}`;
  const r = await manager.post<{ id: string; password: string }>("/admin/students", { fullName: opts.fullName ?? "دانش‌آموز آزمایشی", username, studentNumber: `T${uid()}${uid()}`, classId: opts.classId ?? null });
  if (r.status !== 200) throw new Error(`create student ${r.status} ${JSON.stringify(r.body)}`);
  const client = await new Client().enter(username, r.body.password);
  return { client, username, id: r.body.id };
}
export async function newStaff(boss: Client, role: string) {
  const username = `${role.slice(0, 3)}_${uid()}${uid()}`, r = await boss.post<{ id: string; password: string }>("/admin/staff", { fullName: "همکار آزمایشی", username, role });
  if (r.status !== 200) throw new Error(`create staff ${r.status} ${JSON.stringify(r.body)}`);
  return { client: await new Client().enter(username, r.body.password), id: r.body.id, username };
}

/** The key of a question, read from the database: only the tests can do this, the app never sends it. */
export async function correctAnswer(questionId: string): Promise<string> {
  const [q] = await query<{ e: Expected; c: QuestionContent }>("select expected_answer as e, question_content as c from assessment_questions where id = $1", [questionId]);
  switch (q.e.kind) {
    case "index": return String(q.e.index);
    case "bool": return String(q.e.value);
    case "number": case "expression": return q.e.value;
    case "text": return q.e.accepted[0];
    case "number_set": return q.e.values.join(", ");
    case "point": return `(${q.e.value.join(", ")})`;
    case "open": return "پاسخ کامل: " + q.e.model;
  }
}
/** Takes the placement test: right for the first `right` questions, then wrong. */
export async function takePlacement(c: Client, subject: string, right: number) {
  const { body: { attemptId } } = await c.post("/assessments/start", { subject, kind: "placement" });
  for (let i = 0; i < 80; i++) {
    const { body: a } = await c.get(`/assessments/${attemptId}`);
    if (a.status !== "in_progress") return { attemptId, view: a, asked: i };
    if (a.items.length !== 1) throw new Error("placement must show one question at a time");
    const q = a.items[0].question, options = q.content.options as string[] | undefined;
    const good = await correctAnswer(q.id), bad = options ? String((Number(good) + 1) % options.length) : "987654";
    const r = await c.post("/assessments/answer", { attemptId, questionId: q.id, answer: i < right ? good : bad });
    if (r.status !== 200) throw new Error(`placement answer ${r.status} ${JSON.stringify(r.body)}`);
  }
  throw new Error("placement did not end");
}
export async function until<T>(f: () => Promise<T | null | undefined | false>, ms = 15_000, every = 100): Promise<T> {
  const end = Date.now() + ms;
  for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error("condition was not reached in time"); await new Promise((r) => setTimeout(r, every)); }
}
