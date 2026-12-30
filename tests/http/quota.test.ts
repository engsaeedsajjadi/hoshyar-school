/** Free allowance, queue, retries: what stops the app from ever spending money. */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bossClient, Client, event, mock, newStudent, pg, query } from "../support/client";
import { CF_ERRORS } from "../support/mock-cloudflare";

let boss: Client, settings: Record<string, unknown>;
const today = "(now() at time zone 'UTC')::date";
const ledger = async () => (await query<{ used: number; reserved: number; requests: number; exhausted_at: Date | null }>(`select used, reserved, requests, exhausted_at from ai_daily_quota where day = ${today}`))[0];
const setUsed = (n: number) => query(`insert into ai_daily_quota (day, used, reserved) values (${today}, $1, 0) on conflict (day) do update set used = $1, reserved = 0, exhausted_at = null`, [n]);
const put = (over: Record<string, unknown>) => boss.call("PUT", "/admin/settings", { ...settings, ...over });
beforeAll(async () => { boss = await bossClient(); settings = (await boss.get("/admin/settings")).body; });
beforeEach(async () => { await mock.set(); await setUsed(0); await put({}); });
afterAll(() => pg.end());

describe("the free allowance", () => {
  it("stops at the safety limit, says so, and sends nothing more", async () => {
    const { client: c } = await newStudent(boss);
    await setUsed(7_999);
    const r = await c.chat("math", "سلام"), e = event(r.events, "error")!;
    expect(e.code).toBe("quota_exhausted"); expect(e.message).toContain("سهمیه رایگان هوش مصنوعی برای امروز تمام شده است");
    expect((await mock.requests()).requests).toHaveLength(0);
    expect((await c.post("/assessments/start", { subject: "math", kind: "placement" })).status).toBe(200);
  });
  it("Cloudflare's own refusal (3036) closes the day at once, without a retry and without another provider", async () => {
    const { client: c } = await newStudent(boss);
    await mock.set({ fail: [{ ...CF_ERRORS.dailyLimit, repeat: 99 }] });
    expect(event((await c.chat("math", "سلام")).events, "error")!.code).toBe("quota_exhausted");
    expect((await mock.requests()).requests).toHaveLength(1);
    expect((await ledger()).exhausted_at).toBeTruthy();
    await mock.set();
    expect(event((await c.chat("arabic", "سلام")).events, "error")!.code).toBe("quota_exhausted");
    expect((await mock.requests()).requests).toHaveLength(0);
    expect((await boss.page("/admin")).html).toContain("تمام");
  });
  it("background work stops earlier and leaves room for lessons", async () => {
    const { client: c } = await newStudent(boss), a = (await boss.get("/admin/agents")).body.agents[0], v = (await boss.get(`/admin/agents/${a.id}`)).body.versions[0];
    await setUsed(5_700);
    expect((await boss.post(`/admin/agents/${a.id}/sandbox`, { message: "سلام", versionIds: [v.id] })).body.runs[0].status).toBe("error");
    expect(event((await c.chat("math", "سلام")).events, "done")).toBeTruthy();
  });
  it("many requests at once cannot pass the limit together", async () => {
    const students = await Promise.all(Array.from({ length: 6 }, () => newStudent(boss)));
    // Room for a few reservations only
    await setUsed(7_850);
    await mock.set({ delayMs: 150 });
    const rs = await Promise.all(students.map((s) => s.client.chat("math", "سلام")));
    const ok = rs.filter((r) => event(r.events, "done")).length, refused = rs.filter((r) => event(r.events, "error")?.code === "quota_exhausted").length, l = await ledger();
    expect(ok + refused).toBe(6); expect(ok).toBeGreaterThan(0); expect(refused).toBeGreaterThan(0);
    expect(l.used + l.reserved).toBeLessThanOrEqual(8_000);
  });
  it("an answer without a usage report keeps its reservation as an upper bound", async () => {
    const { client: c } = await newStudent(boss); await mock.set({ reportUsage: false }); await c.chat("math", "سلام");
    const l = await ledger(); expect(l.reserved).toBeGreaterThan(0); expect(l.used).toBe(0);
  });
  it("the settings cannot raise the limit above the free allowance", async () => {
    expect((await put({ quotaSafetyPercent: 120 })).status).toBe(422);
    expect((await put({ quotaSafetyPercent: 96 })).status).toBe(422);
  });
  it("managers see a warning before the limit", async () => {
    await setUsed(6_000);
    const r = (await boss.get("/admin/ai-usage")).body; expect(r.quota.state).toBe("background_paused");
    await setUsed(0); expect((await boss.get("/admin/ai-usage")).body.quota.state).toBe("ok");
  });
});

describe("limits of one student", () => {
  it("messages per day", async () => {
    await put({ dailyMessagesPerStudent: 2 }); const { client: c } = await newStudent(boss);
    await c.chat("math", "یک"); await c.chat("english", "دو");
    expect(event((await c.chat("math", "سه")).events, "error")!.code).toBe("student_message_limit");
    const other = await newStudent(boss); expect(event((await other.client.chat("math", "یک")).events, "done")).toBeTruthy();
  });
  it("tokens per day", async () => {
    await put({ dailyTokensPerStudent: 10 }); const { client: c } = await newStudent(boss);
    await c.chat("math", "یک"); expect(event((await c.chat("math", "دو")).events, "error")!.code).toBe("student_token_limit");
  });
  it("too many messages in a minute", async () => {
    const { client: c } = await newStudent(boss); await put({ dailyMessagesPerStudent: null });
    const rs = await Promise.all(Array.from({ length: 24 }, () => c.call("POST", "/ai/chat", { subject: "none", mode: "fix", text: "x", clientMessageId: crypto.randomUUID() })));
    expect(rs.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(4);
  });
});

describe("errors of the provider", () => {
  it("a full model is tried again with growing pauses, then answers", async () => {
    const { client: c } = await newStudent(boss); await mock.set({ fail: [{ ...CF_ERRORS.capacity, repeat: 2 }] });
    expect(event((await c.chat("math", "سلام")).events, "done")).toBeTruthy(); expect((await mock.requests()).requests).toHaveLength(3);
  });
  it("retries end, with a clear message, and the reservation is given back", async () => {
    const { client: c } = await newStudent(boss); await mock.set({ fail: [{ ...CF_ERRORS.capacity, repeat: 99 }] });
    const e = event((await c.chat("math", "سلام")).events, "error")!; expect(e.code).toBe("ai_capacity"); expect((await mock.requests()).requests).toHaveLength(4);
    expect((await ledger()).reserved).toBeCloseTo(0, 3);
  });
  it("a permanently wrong request and a wrong token are not repeated", async () => {
    const { client: c } = await newStudent(boss);
    for (const f of [CF_ERRORS.badRequest, CF_ERRORS.auth]) { await mock.set({ fail: [{ ...f, repeat: 99 }] }); expect(event((await c.chat("math", "سلام")).events, "error")).toBeTruthy(); expect((await mock.requests()).requests).toHaveLength(1); }
  });
});

describe("the queue", () => {
  it("never lets more than the set number run at once, and everyone is served", async () => {
    const students = await Promise.all(Array.from({ length: 8 }, () => newStudent(boss))); await mock.set({ delayMs: 250 });
    const rs = await Promise.all(students.map((s) => s.client.chat("english", "سلام")));
    expect(rs.every((r) => event(r.events, "done"))).toBe(true); expect(rs.some((r) => event(r.events, "waiting"))).toBe(true);
    expect((await mock.requests()).maxActive).toBeLessThanOrEqual(3);
    expect(await query("select 1 from ai_queue")).toHaveLength(0);
  });
});

describe("the owner's live check", () => {
  it("runs against the test server, scores both models and writes files without secrets", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "hs-check-")), root = process.cwd();
    const code = await new Promise((r) => spawn(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), "--tsconfig", path.join(root, "tsconfig.json"), path.join(root, "scripts/ai-check.ts")], { cwd: dir, env: process.env, stdio: "ignore" }).on("close", r));
    expect(code).toBe(0);
    const files = await readdir(path.join(dir, "results")), json = await readFile(path.join(dir, "results", files.find((f) => f.endsWith(".json"))!), "utf8"), md = await readFile(path.join(dir, "results", files.find((f) => f.endsWith(".md"))!), "utf8");
    const r = JSON.parse(json);
    expect(r.provider).toContain("TEST SERVER"); expect(md).toContain("ساختگی");
    expect(r.connection.ok).toBe(true); expect(r.teachers.map((t: { ok: boolean }) => t.ok)).toEqual([true, true, true]);
    expect(new Set(r.results.map((x: { model: string }) => x.model)).size).toBe(2); expect(r.results).toHaveLength(2 * new Set(r.results.map((x: { id: string }) => x.id)).size);
    expect(json + md).not.toMatch(/test-token|127\.0\.0\.1|Bearer [^[]/);
    expect(await query("select 1 from conversations c join students s on s.id = c.student_id where c.created_at > now() - interval '1 second'")).toHaveLength(0);
  });
});
