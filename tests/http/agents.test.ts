/** The agent management module: agents, prompt versions, model change, orchestrator, memory isolation, sandbox. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bossClient, Client, event, mock, newStaff, newStudent, pg, query, uid, until } from "../support/client";
import { MODE_KEYS } from "@/domain/capabilities";

type Agent = { id: string; slug: string; subjectId: string; isPrimary: boolean; name: string };
let boss: Client, admin: Client;
const agents = async () => (await admin.get("/admin/agents")).body.agents as Agent[];
const agent = async (slug: string) => (await agents()).find((a) => a.slug === slug)!;
const detail = async (id: string) => (await admin.get(`/admin/agents/${id}`)).body;
const PROMPT = "این پرامپت فقط برای آزمایش نوشته شده و به اندازه کافی بلند است.";
const configOf = (c: Record<string, unknown>, over: Record<string, unknown> = {}) => ({ providerId: c.providerId, modelName: c.modelName, lightModelName: c.lightModelName, strongModelName: c.strongModelName, temperature: c.temperature, maxOutputTokens: c.maxOutputTokens, reasoning: c.reasoning, capabilities: c.capabilities, useAllSources: c.useAllSources, sourceIds: [], dailyMessageLimit: c.dailyMessageLimit, dailyTokenLimit: c.dailyTokenLimit, monthlyCostLimit: null, ...over });

beforeAll(async () => { boss = await bossClient(); admin = (await newStaff(boss, "admin")).client; });
beforeEach(() => mock.set());
afterAll(() => pg.end());

describe("three teachers", () => {
  it("exist with their own prompt and answer through the cloud provider", async () => {
    const list = await agents();
    expect(list.map((a) => a.slug).sort()).toEqual(["arabic_teacher", "english_teacher", "math_teacher"]);
    const { client: c } = await newStudent(admin), seen = new Set<string>();
    for (const code of ["english", "arabic", "math"]) {
      await mock.set();
      expect((await c.chat(code, "سلام")).text).toContain("پاسخ آزمایشی");
      const { requests: [r] } = await mock.requests();
      expect(r).toMatchObject({ model: "@cf/google/gemma-4-26b-a4b-it", stream: true, authorization: "present", thinking: { enable_thinking: false } });
      seen.add(/<teacher_profile>([\s\S]*?)<\/teacher_profile>/.exec(r.system)![1]);
    }
    expect(seen.size).toBe(3);
  });
  it("all seven modes work and reach the model as different instructions", async () => {
    const { client: c } = await newStudent(admin);
    for (const mode of MODE_KEYS) expect(event((await c.chat("math", "درس", { mode })).events, "done"), mode).toBeTruthy();
    const modes = (await mock.requests()).requests.map((r) => /Mode: [^.]+/.exec(r.system)?.[0]).filter(Boolean);
    expect(new Set(modes).size).toBe(MODE_KEYS.length);
  });
});

describe("prompt versions", () => {
  it("every edit is a new version; students stay on the published one; going back is possible", async () => {
    const a = await agent("english_teacher"), v1 = (await detail(a.id)).versions[0], { client: c } = await newStudent(admin);
    const sent = async () => { await mock.set(); await c.chat("english", "سلام"); return (await mock.requests()).requests[0].system; };
    const draft = await admin.post(`/admin/agents/${a.id}/prompts`, { systemPrompt: `${PROMPT} نشانه-دو`, learningRules: ["قاعده دو"], changeNote: "دومی" });
    expect(draft.body.version).toBe(2);
    expect(await sent()).not.toContain("نشانه-دو");
    expect((await admin.post(`/admin/agents/${a.id}/prompts/${draft.body.id}`, { action: "publish" })).status).toBe(200);
    expect(await sent()).toContain("نشانه-دو");
    expect((await admin.post(`/admin/agents/${a.id}/prompts/${v1.id}`, { action: "restore" })).status).toBe(200);
    const now = await sent(); expect(now).not.toContain("نشانه-دو"); expect(now).toContain(v1.systemPrompt);
    const vs = (await detail(a.id)).versions;
    expect(vs.map((v: { version: number; status: string }) => [v.version, v.status])).toEqual([[3, "published"], [2, "archived"], [1, "archived"]]);
    expect(vs[1].systemPrompt).toContain("نشانه-دو");
    expect(vs[0].restoredFrom).toBe(1);
  });
  it("two editors at the same moment get two different numbers, and one version stays published", async () => {
    const a = await agent("arabic_teacher"), rs = await Promise.all([1, 2, 3, 4].map((i) => admin.post(`/admin/agents/${a.id}/prompts`, { systemPrompt: `${PROMPT} ${i}`, learningRules: [], publish: true })));
    expect(new Set(rs.map((r) => r.body.version)).size).toBe(4);
    expect((await detail(a.id)).versions.filter((v: { status: string }) => v.status === "published")).toHaveLength(1);
  });
});

describe("configuration", () => {
  it("the model changes without touching prompt, memory or teaching rules", async () => {
    const a = await agent("math_teacher"), d = await detail(a.id), { client: c } = await newStudent(admin);
    await c.chat("math", "سلام");
    const before = (await mock.requests()).requests[0].system;
    expect((await admin.call("PUT", `/admin/agents/${a.id}/config`, configOf(d.config, { modelName: "@cf/zai-org/glm-4.7-flash", temperature: 0.2, maxOutputTokens: 777 }))).status).toBe(200);
    await mock.set(); const { client: c2 } = await newStudent(admin); await c2.chat("math", "سلام");
    const r = (await mock.requests()).requests[0];
    expect(r).toMatchObject({ model: "@cf/zai-org/glm-4.7-flash", maxTokens: 777 });
    expect(r.system).toBe(before);
    expect(JSON.parse(r.raw).temperature).toBe(0.2);
    await admin.call("PUT", `/admin/agents/${a.id}/config`, configOf(d.config));
  });
  it("PATCH changes only the given field", async () => {
    const a = await agent("math_teacher"), before = (await detail(a.id)).agent;
    await admin.call("PATCH", `/admin/agents/${a.id}`, { name: "استاد تازه" });
    const after = (await detail(a.id)).agent;
    expect(after).toMatchObject({ name: "استاد تازه", description: before.description, avatar: before.avatar, color: before.color, slug: before.slug });
  });
  it("a switched-off teacher says so plainly and answers again when switched on", async () => {
    const a = await agent("math_teacher"), { client: c } = await newStudent(admin);
    await admin.call("PATCH", `/admin/agents/${a.id}`, { status: "disabled" });
    const r = await c.chat("math", "سلام");
    expect(r.status).toBe(503); expect(r.body.error.code).toBe("agent_disabled");
    expect((await c.page("/class/math")).html).toContain("غیرفعال");
    await admin.call("PATCH", `/admin/agents/${a.id}`, { status: "active" });
    expect((await c.chat("math", "سلام")).status).toBe(200);
  });
  it("switching capabilities off is enforced by the server", async () => {
    const a = await agent("math_teacher"), d = await detail(a.id), { client: c } = await newStudent(admin);
    await admin.call("PUT", `/admin/agents/${a.id}/config`, configOf(d.config, { capabilities: ["memory"] }));
    expect(event((await c.chat("math", "تمرین ریاضی بده")).events, "exercise")).toBeUndefined();
    await admin.call("PUT", `/admin/agents/${a.id}/config`, configOf(d.config));
  });
  it("other providers stay locked, and no page or answer shows a credential", async () => {
    const r = await boss.post("/admin/providers", { name: "دیگری", kind: "openai_compatible", baseUrl: "https://example.com/v1", apiKey: "sk-test-secret-123456" });
    expect(r.body.error.code).toBe("provider_locked");
    const [cf] = (await boss.get("/admin/providers")).body.providers;
    expect((await boss.call("PATCH", `/admin/providers/${cf.id}`, { apiKey: "another-secret-key" })).body.error.code).toBe("env_only");
    for (const p of ["/admin/providers", "/admin/ai-teachers", "/admin/usage", "/admin/settings"]) expect((await boss.page(p)).html).not.toContain("test-token");
    expect(JSON.stringify(await query("select * from ai_providers"))).not.toContain("test-token");
  });
  it("test connection sends one real request and stores the outcome", async () => {
    const [cf] = (await boss.get("/admin/providers")).body.providers;
    expect((await boss.post(`/admin/providers/${cf.id}/test`, { model: "@cf/google/gemma-4-26b-a4b-it" })).body).toMatchObject({ ok: true, reply: "سلام" });
    await mock.set({ fail: [{ status: 401, repeat: 9 }] });
    expect((await boss.post(`/admin/providers/${cf.id}/test`, { model: "@cf/google/gemma-4-26b-a4b-it" })).body.ok).toBe(false);
    expect((await boss.get("/admin/providers")).body.providers[0].lastTestOk).toBe(false);
  });
});

describe("a new teacher without code changes", () => {
  it("is created for a new subject and teaches at once; deletion is logical", async () => {
    const code = `sci-${uid()}`, s = await admin.post("/admin/subjects", { name: "علوم تازه", code, contentLang: "fa" }), ch = await admin.post("/admin/chapters", { subjectId: s.body.id, chapterNumber: 1, title: "فصل یک" });
    await admin.post("/admin/topics", { chapterId: ch.body.id, title: "ماده" });
    const slug = `science_${uid()}`, a = await admin.post("/admin/agents", { name: "معلم علوم", slug, subjectId: s.body.id, prompt: { systemPrompt: `${PROMPT} علوم`, learningRules: ["کوتاه بگو"] } });
    expect(a.status).toBe(200);
    const { client: c } = await newStudent(admin), r = await c.chat(code, "سلام");
    expect(r.text).toContain("پاسخ آزمایشی");
    expect((await mock.requests()).requests[0].system).toContain(`${PROMPT} علوم`);
    expect((await admin.call("DELETE", `/admin/agents/${a.body.id}`)).status).toBe(200);
    expect((await agents()).some((x) => x.slug === slug)).toBe(false);
    expect(await query("select deleted_at from ai_agents where id = $1 and deleted_at is not null", [a.body.id])).toHaveLength(1);
    const conv = event(r.events, "meta")!.conversationId;
    expect((await c.get(`/ai/conversations/${conv}`)).body.messages).toHaveLength(2);
    expect((await c.chat(code, "سلام")).status).toBe(503);
    await admin.call("PATCH", `/admin/subjects/${s.body.id}`, { status: "disabled" });
  });
});

describe("memory", () => {
  it("is separate for each student and each subject, and goes back to the right one", async () => {
    const a = await newStudent(admin), b = await newStudent(admin);
    const m = event((await a.client.chat("math", "توضیح بده")).events, "meta")!;
    await a.client.chat("math", "بیشتر", { conversationId: m.conversationId });
    await a.client.post(`/ai/conversations/${m.conversationId}/finish`);
    await until(async () => (await query("select 1 from learning_profiles where student_id = $1 and learning_summary <> ''", [a.id]))[0]);
    await query("update learning_profiles p set learning_summary = 'رازِ-دانش‌آموز-الف' from subjects s where s.id = p.subject_id and s.code = 'math' and p.student_id = $1", [a.id]);
    const system = async (c: Client, code: string) => { await mock.set(); await c.chat(code, "سلام"); return (await mock.requests()).requests[0].system; };
    expect(await system(a.client, "math")).toContain("رازِ-دانش‌آموز-الف");
    expect(await system(a.client, "english")).not.toContain("رازِ-دانش‌آموز-الف");
    expect(await system(b.client, "math")).not.toContain("رازِ-دانش‌آموز-الف");
  });
  it("the model gets no name, username or student number; phone and e-mail are removed", async () => {
    const s = await newStudent(admin, { fullName: "نازنین قاسمی" });
    await s.client.chat("english", "شماره من 09121234567 و ایمیلم me@example.com است");
    const { requests: [r] } = await mock.requests();
    for (const x of ["نازنین", "قاسمی", s.username, "09121234567", "me@example.com"]) expect(r.raw).not.toContain(x);
    expect(r.user).toContain("حذف شد");
  });
  it("continues an old conversation with its history", async () => {
    const { client: c } = await newStudent(admin), id = event((await c.chat("arabic", "کلمه-نشانه-یک")).events, "meta")!.conversationId;
    await mock.set(); await c.chat("arabic", "ادامه", { conversationId: id });
    const { requests: [r] } = await mock.requests();
    expect(r.turns).toBe(4); expect(r.raw).toContain("کلمه-نشانه-یک");
  });
});

describe("the class", () => {
  it("an exercise with a wrong key is never shown", async () => {
    const { client: c } = await newStudent(admin), r = await c.chat("math", "تمرین خراب بده");
    expect(event(r.events, "exercise")).toBeUndefined(); expect(r.text).toContain("کنار گذاشته شد"); expect(r.text).not.toContain("2+2");
  });
  it("the same message sent twice is answered once; a retry after a failure is accepted", async () => {
    const { client: c } = await newStudent(admin), clientMessageId = crypto.randomUUID(), first = await c.chat("math", "سلام", { clientMessageId }), conversationId = event(first.events, "meta")!.conversationId;
    expect((await c.chat("math", "سلام", { clientMessageId, conversationId })).body.error.code).toBe("duplicate");
    const id2 = crypto.randomUUID();
    await mock.set({ fail: [{ status: 400 }] });
    expect(event((await c.chat("math", "دوباره", { conversationId, clientMessageId: id2 })).events, "error")).toBeTruthy();
    const again = await c.chat("math", "دوباره", { conversationId, clientMessageId: id2 });
    expect(event(again.events, "done")).toBeTruthy();
    const [{ n }] = await query<{ n: number }>("select count(*)::int as n from messages where conversation_id = $1 and role = 'student'", [conversationId]);
    expect(n).toBe(2);
  });
  it("two messages at once in one class: one is answered, the other is told to wait", async () => {
    const { client: c } = await newStudent(admin), conversationId = event((await c.chat("math", "سلام")).events, "meta")!.conversationId;
    await mock.set({ delayMs: 400 });
    const rs = await Promise.all([1, 2].map((i) => c.chat("math", `هم‌زمان ${i}`, { conversationId })));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
  });
  it("an interrupted answer keeps what was shown", async () => {
    const { client: c } = await newStudent(admin); await mock.set({ cutStream: true });
    const r = await c.chat("math", "سلام"), id = event(r.events, "meta")!.conversationId;
    expect(event(r.events, "error")).toBeTruthy();
    const last = (await c.get(`/ai/conversations/${id}`)).body.messages.at(-1);
    expect(last).toMatchObject({ role: "teacher", metadata: { partial: true } });
  });
  it("a photo and a text file reach the model", async () => {
    const { createCanvas } = await import("@napi-rs/canvas"), { client: c } = await newStudent(admin);
    const send = async (bytes: BlobPart, name: string) => { const f = new FormData(); f.set("file", new File([bytes], name)); return (await (await c.raw("POST", "/api/ai/files", { body: f })).json()).id as string; };
    const ids = [await send(createCanvas(60, 60).toBuffer("image/png") as unknown as BlobPart, "a.png"), await send("متن-نشانه-پیوست", "b.txt")];
    await c.chat("math", "این را ببین", { fileIds: ids });
    const { requests: [r] } = await mock.requests();
    expect(r.images).toBe(1); expect(r.user).toContain("متن-نشانه-پیوست"); expect(r.raw).toContain("data:image/jpeg;base64,");
  });
  it("the opening of a lesson is cached and shared, and holds no student data", async () => {
    const a = await newStudent(admin), b = await newStudent(admin);
    await a.client.stream("/ai/continue-lesson", { subject: "arabic", mode: "from_zero" });
    const n = (await mock.requests()).requests.length, r = await b.client.stream("/ai/continue-lesson", { subject: "arabic", mode: "from_zero" });
    expect(n).toBe(1); expect((await mock.requests()).requests.length).toBe(1);
    expect(event(r.events, "done")!.metadata.cached).toBe(true);
  });
});

describe("sandbox", () => {
  it("compares two versions, reports tokens, and leaves no trace in student records", async () => {
    const a = await agent("english_teacher"), vs = (await detail(a.id)).versions;
    const count = async () => (await query("select (select count(*) from conversations) as a, (select count(*) from messages) as b, (select count(*) from learning_profiles) as c, (select count(*) from topic_mastery) as d, (select count(*) from assessments) as e, (select count(*) from mistake_records) as f"))[0];
    const before = await count(), r = await admin.post(`/admin/agents/${a.id}/sandbox`, { message: "تمرین انگلیسی", versionIds: [vs[0].id, vs[1].id], mode: "practice" });
    expect(r.body.runs).toHaveLength(2);
    expect(r.body.runs.every((x: { inputTokens: number; status: string }) => x.inputTokens > 0 && x.status === "ok")).toBe(true);
    expect(new Set(r.body.runs.map((x: { promptVersion: number }) => x.promptVersion)).size).toBe(2);
    expect(await count()).toEqual(before);
    expect((await admin.get(`/admin/agents/${a.id}/sandbox`)).body.runs.length).toBeGreaterThanOrEqual(2);
    const [u] = await query("select student_id from ai_agent_usage where purpose = 'sandbox' limit 1"); expect(u.student_id).toBeNull();
  });
});

describe("usage and errors", () => {
  it("tokens are recorded from the provider's numbers; errors are listed for the manager", async () => {
    const { client: c, id } = await newStudent(admin); await mock.set({ reportNeurons: true }); await c.chat("math", "سلام");
    const [u] = await query("select input_tokens, output_tokens, neurons::float8 as neurons, neurons_basis, cost, request_status from ai_agent_usage where student_id = $1", [id]);
    expect(u).toMatchObject({ neurons: 12.5, neurons_basis: "provider", cost: null, request_status: "ok" }); expect(u.input_tokens).toBeGreaterThan(0);
    await mock.set({ fail: [{ status: 400 }] }); await c.chat("math", "خطا");
    const a = await agent("math_teacher"); expect((await detail(a.id)).errors[0].code).toBe("bad_request");
    const r = (await admin.get("/admin/ai-usage?days=7")).body; expect(r.total.requests).toBeGreaterThan(0); expect(r.daily.length).toBeGreaterThan(0); expect(r.monthly.length).toBeGreaterThan(0);
    // measured and calculated neurons are never mixed without saying so
    expect(r.total.neuronsReported).toBeGreaterThanOrEqual(12.5); expect(r.total.neurons).toBeGreaterThan(r.total.neuronsReported);
    expect((await admin.page("/admin/usage")).html).toContain("اعلام Cloudflare، بقیه از توکن واقعی");
  });
});
