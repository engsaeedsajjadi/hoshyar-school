/**
 * Official textbooks from the catalog to the lesson. The official site is a
 * local stand-in with invented pages, the books are synthetic, and the model is
 * the test stand-in, so this shows how the system behaves, not how a real model
 * teaches from a real book.
 */
import { request } from "node:https";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { REVIEW_KEYS } from "@/domain/book-review";
import { UNVERIFIED_PAGE } from "@/domain/grounding";
import { TEST_CHAPTERS, testBook, type TestBook } from "../support/books";
import { bookPage } from "../support/book-site";
import { BASE, bossClient, Client, event, mock, newStaff, newStudent, pg, query, until } from "../support/client";

const YEAR = "1405-1406";
type Sub = { id: string; code: string; chapters: { id: string; chapterNumber: number; sourceId: string | null; topics: { id: string; title: string }[] }[] };
let boss: Client, admin: Client, reader: Client, subjects: Sub[], gradeId: string;
const subject = (code: string) => subjects.find((s) => s.code === code)!, checklist = Object.fromEntries(REVIEW_KEYS.map((k) => [k, true]));
/** Talks to the stand-in of the official site itself */
const site = (path: string, body?: unknown) => new Promise<string>((resolve, reject) => { const r = request({ host: "127.0.0.1", port: Number(process.env.HOSHYAR_TEST_BOOKSITE_PORT), servername: "chap.sch.ir", ca: readFileSync(process.env.HOSHYAR_TEST_BOOKSITE_CA!), path, method: body ? "POST" : "GET" }, (res) => { let b = ""; res.on("data", (d) => (b += d)); res.on("end", () => resolve(b)); }); r.on("error", reject); r.end(body ? JSON.stringify(body) : undefined); });
const siteLog = async () => JSON.parse(await site("/__log")) as { path: string; headers: Record<string, string> }[];
type Card = { subject: { code: string }; job: { id: string; status: string; errorCode: string; errorMessage: string; failedStage: string; waiting: boolean; sourceId: string; attempts: number; progress: { note?: string } } | null; active: { id: string; version: number } | null; latest: { id: string; version: number; pages: number; chunks: number; unread: number } | null };
/** Looks at the page as another manager, so that waiting does not use up the request limit of the first one */
const overview = async (year = YEAR) => (await reader.get(`/admin/curriculum/sync?year=${year}`)).body, card = async (code: string, year = YEAR) => (await overview(year)).cards.find((c: Card) => c.subject.code === code) as Card;
const run = () => admin.post("/admin/curriculum/sync/run");
const settled = (code: string, year = YEAR) => until(async () => { const c = await card(code, year); return c.job && (["awaiting_review", "failed", "unchanged", "approved"].includes(c.job.status) || c.job.waiting) && c; }, 50_000, 400);
const sync = (codes: string[], by = admin) => by.post("/admin/curriculum/sync", { academicYear: YEAR, gradeId, subjectIds: codes.map((c) => subject(c).id) });
async function upload(bytes: Uint8Array<ArrayBuffer>, meta: Record<string, unknown>, c = admin) {
  const { body: u } = await c.post("/admin/curriculum/upload", { name: "book.pdf", size: bytes.length });
  for (let i = 0; i < u.partCount; i++) await c.raw("PUT", `/api/admin/curriculum/upload/${u.uploadId}/${i}`, { body: bytes.slice(i * u.partSize, (i + 1) * u.partSize) });
  return c.post("/admin/curriculum/sources", { uploadId: u.uploadId, sourceType: "official_book", title: "کتاب آزمایشی", ...meta });
}
const book = async (id: string) => (await admin.get(`/admin/curriculum/books/${id}`)).body;
/** Uploads a synthetic book and waits until a person can review it */
async function handIn(b: TestBook, meta: Record<string, unknown> = {}) { const r = await upload(testBook(b), { subjectId: subject(b.subject).id, academicYear: b.year ?? YEAR, ...meta }); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); await settled(b.subject, b.year ?? YEAR); return r.body.id as string; }
const approve = (id: string) => admin.post(`/admin/curriculum/books/${id}/approve`, { checklist }), activate = (id: string) => admin.post(`/admin/curriculum/books/${id}/activate`);
const sent = async () => (await mock.requests()).requests[0]?.system ?? "";
/** The synthetic books are short, and the reviewer is told so; the tests look at everything else. */
const issues = (d: { outline: { issues: { code: string; level: string }[] } }) => d.outline.issues.filter((i) => i.code !== "few_pages").map((i) => i.code);
const plain = (s: string) => s.replace(/\u200c/g, "");

beforeAll(async () => { await mock.set(); boss = await bossClient(); admin = (await newStaff(boss, "admin")).client; reader = (await newStaff(boss, "admin")).client; subjects = (await admin.get("/admin/subjects")).body.subjects; gradeId = (await overview()).gradeId; });
beforeEach(async () => { await mock.set(); });
afterAll(() => pg.end());

describe("before any textbook is active", () => {
  it("lessons say that no book is there and attribute nothing to it", async () => { const { client: c } = await newStudent(admin), r = await c.chat("math", "درس بده"); expect(event(r.events, "done")!.metadata.grounding).toBe("no_book"); expect(await sent()).toContain("Do not attribute anything to the textbook"); });
  it("the suggested outline is still used", async () => { expect(subject("math").chapters.every((c) => c.sourceId === null)).toBe(true); });
});

describe("discovery and download", () => {
  it("one request finds, downloads, checks and reads the three books; an unknown download host waits for a decision", async () => {
    expect((await sync(["math", "arabic", "english"])).body).toEqual({ started: 3, alreadyRunning: 0 });
    // Pressing the button again starts nothing twice.
    expect((await sync(["math", "arabic", "english"])).body.started).toBe(0);
    const [math, arabic, english] = await Promise.all(["math", "arabic", "english"].map((c) => settled(c)));
    expect([math.job!.status, arabic.job!.status, english.job!.status]).toEqual(["awaiting_review", "awaiting_review", "failed"]);
    expect(english.job).toMatchObject({ errorCode: "redirect_blocked", failedStage: "downloading" }); expect(english.job!.errorMessage).toContain("files.booksite.example"); expect(english.latest).toBeNull();
    const o = await overview(); expect(o.hosts).toEqual([expect.objectContaining({ host: "files.booksite.example", approved: false })]);
    expect(o.catalog.filter((c: { bookKind: string; academicYear: string }) => c.bookKind === "student_book" && c.academicYear === YEAR)).toHaveLength(3);
    // Three subjects shared one visit to the catalog.
    expect((await siteLog()).filter((l) => l.path === "/list/7")).toHaveLength(1);
  });
  it("the whole book was taken, stored, and its checksum matches the file", async () => {
    const d = await book((await card("arabic")).latest!.id), { createHash } = await import("node:crypto");
    expect(d.source).toMatchObject({ academicYear: YEAR, sourceVersion: 1, bookCode: "999", publicationStatus: "listed", actualDownloadUrl: "https://chap.sch.ir/files/arabic.pdf", officialSourceUrl: "https://chap.sch.ir/books/2", approvalStatus: "pending" });
    expect(d.source.checksumSha256).toBe(createHash("sha256").update(testBook({ subject: "arabic" })).digest("hex")); expect(d.source.downloadedAt).toBeTruthy(); expect(d.version.state).toBe("candidate");
    expect(issues(d)).toEqual([]); expect(d.outline.chapters.map((c: { title: string }) => c.title)).toEqual(TEST_CHAPTERS.arabic.map((c) => c.title));
  });
  it("only the chief manager decides about a download host, and only about one that the catalog led to", async () => {
    expect((await admin.post("/admin/curriculum/sync/hosts", { host: "files.booksite.example", approve: true })).status).toBe(403);
    expect((await boss.post("/admin/curriculum/sync/hosts", { host: "evil.example", approve: true })).status).toBe(404);
    expect((await boss.post("/admin/curriculum/sync/hosts", { host: "files.booksite.example", approve: true })).status).toBe(200);
    const failed = await card("english"); expect((await admin.post(`/admin/curriculum/sync/jobs/${failed.job!.id}/retry`)).status).toBe(200);
    const c = await settled("english"); expect(c.job!.status).toBe("awaiting_review"); expect((await book(c.latest!.id)).source.actualDownloadUrl).toBe("https://files.booksite.example/english.pdf");
  });
  it("an unchanged book is not downloaded again and makes no new version", async () => {
    await site("/__routes", { fail: 0 }); await sync(["math"]); const c = await until(async () => { const x = await card("math"); return x.job!.status === "unchanged" && x; }, 40_000, 400);
    expect(c.latest!.version).toBe(1); expect((await siteLog()).find((l) => l.path === "/files/math.pdf")!.headers["if-none-match"]).toBeTruthy();
    expect((await query("select count(*)::int as n from curriculum_source_versions v join subjects s on s.id = v.subject_id where s.code = 'math'"))[0].n).toBe(1);
  });
  it("an address typed by a manager must be on an official host", async () => {
    const go = (url: string) => admin.post("/admin/curriculum/sync/download", { academicYear: YEAR, gradeId, subjectId: subject("math").id, url });
    expect((await go("https://files-sharing.example/book.pdf")).body.error.code).toBe("host_not_allowed"); expect((await go("http://chap.sch.ir/files/math.pdf")).body.error.code).toBe("not_https"); expect((await go("https://127.0.0.1/x.pdf")).body.error.code).toBe("host_not_allowed");
  });
  it("a page instead of the PDF gives a precise failure and no version", async () => {
    await site("/__routes", { set: { "/files/fake.pdf": { type: "application/pdf", body: "not a pdf" } } });
    expect((await admin.post("/admin/curriculum/sync/download", { academicYear: "1404-1405", gradeId, subjectId: subject("math").id, url: "https://chap.sch.ir/files/fake.pdf" })).status).toBe(200);
    const c = await settled("math", "1404-1405"); expect(c.job).toMatchObject({ status: "failed", errorCode: "not_pdf", failedStage: "downloading" }); expect(c.latest).toBeNull();
  });
  it("a temporary failure is tried again later by itself", async () => {
    await query("update app_settings set updated_at = now() where key like 'book_catalog_%'"); await site("/__routes", { fail: 50 });
    await admin.post("/admin/curriculum/sync/download", { academicYear: "1404-1405", gradeId, subjectId: subject("arabic").id, url: "https://chap.sch.ir/files/arabic.pdf" });
    let c = await until(async () => { const x = await card("arabic", "1404-1405"); return x.job!.attempts > 0 && x.job!.waiting && x; }, 30_000, 400);
    expect(c.job).toMatchObject({ status: "downloading", errorCode: "server_error", attempts: 1 });
    await site("/__routes", { fail: 0 }); await query("update curriculum_sync_jobs set next_run_at = now() where id = $1", [c.job!.id]); await run();
    c = await until(async () => { const x = await card("arabic", "1404-1405"); return ["awaiting_review", "failed"].includes(x.job!.status) && x; }, 40_000, 400);
    expect(c.job!.status).toBe("awaiting_review");
    // The file itself says 1405-1406, so it cannot become the book of another year.
    expect((await book(c.latest!.id)).outline.issues[0]).toMatchObject({ level: "block", code: "wrong_year" }); expect((await approve(c.latest!.id)).status).toBe(409);
  });
  it("the periodic check runs once in its interval and needs the server's secret", async () => {
    const cron = (secret: string) => fetch(`${BASE}/api/cron/books`, { headers: { Authorization: `Bearer ${secret}` } });
    expect((await cron("wrong")).status).toBe(401);
    expect(await (await cron(process.env.CRON_SECRET!)).json()).toMatchObject({ scheduled: 0 });
    await query("update curriculum_sync_jobs set created_at = now() - interval '40 days'");
    expect(await (await cron(process.env.CRON_SECRET!)).json()).toMatchObject({ scheduled: 3 }); expect(await (await cron(process.env.CRON_SECRET!)).json()).toMatchObject({ scheduled: 0 });
  });
});

describe("a job survives a stopped server", () => {
  it("another run takes over after the lease and goes on with the same stage", async () => {
    const id = await handIn({ subject: "arabic", printing: "پنجم" }), [job] = await query<{ id: string }>("select id from curriculum_sync_jobs where source_id = $1", [id]);
    // As a server leaves it when it is switched off in the middle of reading
    await query("delete from textbook_outlines where source_id = $1", [id]); await query("update curriculum_sync_jobs set status = 'extracting', finished_at = null, locked_by = 'dead-server', lease_until = now() + interval '1 hour' where id = $1", [job.id]);
    await run(); await new Promise((r) => setTimeout(r, 1200)); expect((await query("select status from curriculum_sync_jobs where id = $1", [job.id]))[0].status).toBe("extracting");
    await query("update curriculum_sync_jobs set lease_until = now() - interval '1 second' where id = $1", [job.id]); await run();
    await until(async () => (await query("select status from curriculum_sync_jobs where id = $1", [job.id]))[0].status === "awaiting_review", 20_000);
    expect((await query("select code from curriculum_sync_logs where job_id = $1", [job.id])).map((l) => l.code)).toContain("recovered");
    expect((await query("select count(*)::int as n from source_pages where source_id = $1", [id]))[0].n).toBe(11); expect((await book(id)).outline.chapters).toHaveLength(3);
    await admin.call("DELETE", `/admin/curriculum/sources/${id}`);
  });
});

describe("files handed in by a manager", () => {
  it("a workbook, another grade and another subject cannot be approved", async () => {
    for (const [b, code] of [[{ subject: "english", kind: "workbook" }, "not_student_book"], [{ subject: "english", grade: 8 }, "wrong_grade"]] as [TestBook, string][]) { const id = await handIn(b), d = await book(id); expect(d.outline.issues.filter((i: { level: string }) => i.level === "block").map((i: { code: string }) => i.code)).toEqual([code]); expect((await approve(id)).body.error.code).toBe("not_ready_for_approval"); await admin.call("DELETE", `/admin/curriculum/sources/${id}`); }
    const r = await upload(testBook({ subject: "arabic", printing: "نهم" }), { subjectId: subject("math").id }); await settled("math"); expect((await book(r.body.id)).outline.issues.map((i: { code: string }) => i.code)).toContain("wrong_subject"); await admin.call("DELETE", `/admin/curriculum/sources/${r.body.id}`);
  });
  it("only a PDF counts as a textbook, and the same file is not taken twice", async () => {
    expect((await upload(new TextEncoder().encode("فقط متن") as Uint8Array<ArrayBuffer>, { subjectId: subject("math").id })).status).toBe(415);
    expect((await upload(testBook({ subject: "math" }), { subjectId: subject("math").id })).body.error.code).toBe("duplicate_file");
  });
  it("a file handed in is recorded as that, never as a download", async () => { const id = await handIn({ subject: "math", printing: "هفتم" }), d = await book(id); expect(d.source).toMatchObject({ publicationStatus: "uploaded", downloadedAt: null, actualDownloadUrl: null, sourceVersion: 2, edition: "هفتم 1405", bookCode: "999" }); await admin.call("DELETE", `/admin/curriculum/sources/${id}`); });
});

describe("pages without text", () => {
  it("are read by the cloud model as background work, and each one waits for a person", async () => {
    await query("update ai_daily_quota set used = 0, reserved = 0, exhausted_at = null");
    const id = await handIn({ subject: "arabic", printing: "دهم", blank: [6, 8] }), d = await book(id), asked = (await mock.requests()).requests.filter((r) => r.images > 0);
    expect(asked).toHaveLength(2); expect(d.stats).toMatchObject({ ocr: 2 }); expect(d.openPages.map((p: { pdfPage: number }) => p.pdfPage)).toEqual([6, 8]);
    expect((await approve(id)).body.error.message).toContain("بازبینی");
    expect((await admin.post(`/admin/curriculum/books/${id}/pages`, { pages: d.openPages.map((p: { page: number }) => p.page), result: "reviewed" })).body.count).toBe(2);
    expect((await book(id)).openPages).toEqual([]); await admin.call("DELETE", `/admin/curriculum/sources/${id}`);
  });
  it("when the free share of today is used, the job waits for tomorrow and lessons keep theirs", async () => {
    await query("insert into ai_daily_quota (day, used, reserved) values ((now() at time zone 'UTC')::date, 5700, 0) on conflict (day) do update set used = 5700, reserved = 0, exhausted_at = null");
    const r = await upload(testBook({ subject: "arabic", printing: "یازدهم", blank: [6] }), { subjectId: subject("arabic").id }), c = await until(async () => { const x = await card("arabic"); return x.job!.waiting && x; }, 30_000, 400);
    expect(c.job).toMatchObject({ status: "extracting", progress: { note: "waiting_quota" } }); expect((await mock.requests()).requests).toHaveLength(0);
    const { client: s } = await newStudent(admin); expect(event((await s.chat("math", "سلام")).events, "done")).toBeTruthy();
    // The next day
    await query("update ai_daily_quota set used = 0, exhausted_at = null"); await query("update curriculum_sync_jobs set next_run_at = now() where id = $1", [c.job!.id]); await run();
    expect((await settled("arabic")).job!.status).toBe("awaiting_review"); await admin.call("DELETE", `/admin/curriculum/sources/${r.body.id}`);
  });
  it("a provider error leaves the page for a person instead of failing the book", async () => {
    await mock.set({ fail: [{ status: 500, repeat: 60 }] }); const id = await handIn({ subject: "arabic", printing: "دوازدهم", blank: [6] }), d = await book(id);
    expect(d.openPages).toEqual([expect.objectContaining({ pdfPage: 6, extraction: "needs_reading" })]); expect(d.openPages[0].error).toBeTruthy();
    expect((await admin.post(`/admin/curriculum/books/${id}/pages`, { pages: [d.openPages[0].page], result: "no_text" })).status).toBe(200); expect((await book(id)).openPages).toEqual([]); await admin.call("DELETE", `/admin/curriculum/sources/${id}`);
  });
});

describe("approval, activation and teaching", () => {
  let mathId: string, old: { client: Client; id: string };
  it("a book that is not approved reaches nobody", async () => {
    mathId = (await card("math")).latest!.id; old = await newStudent(admin);
    const r = await old.client.chat("math", "دانه‌های زرافشان را چطور می‌شماریم؟"); expect(await sent()).not.toContain("زرافشان آنها"); expect(event(r.events, "done")!.metadata.sources).toBeUndefined();
    expect((await activate(mathId)).body.error.code).toBe("not_approved");
  });
  it("approval needs every point of the checklist", async () => { const r = await admin.post(`/admin/curriculum/books/${mathId}/approve`, { checklist: { ...checklist, page_numbers: false } }); expect(r.status).toBe(409); expect(r.body.error.message).toContain("شماره صفحه‌ها"); });
  it("the outline can be corrected, is compared with the pages again, and keeps the earlier topics it continues", async () => {
    const d = await book(mathId), ch = d.outline.chapters, earlier = d.earlier[0].id, topic = subject("math").chapters.find((c) => c.chapterNumber > 0)!.topics[0];
    // This student had already learned something in the earlier outline.
    await query("insert into topic_mastery (student_id, topic_id, mastery_score, attempts, taught_at, last_assessed_at) values ($1, $2, 72, 6, now(), now())", [old.id, topic.id]);
    const save = (chapters: unknown) => admin.call("PUT", `/admin/curriculum/books/${mathId}/outline`, { chapters });
    expect((await save([{ ...ch[0], title: "عنوانی که در کتاب نیست" }, ...ch.slice(1)])).status).toBe(200); expect(issues(await book(mathId))).toEqual(["not_in_contents", "chapter_unconfirmed"]);
    expect((await save([{ ...ch[0], sections: [{ ...ch[0].sections[0], previousTopicIds: ["00000000-0000-4000-8000-000000000000"] }] }])).body.error.code).toBe("bad_link");
    ch[0].sections[0].previousTopicIds = [topic.id]; expect((await save(ch)).status).toBe(200); expect(earlier).toBeTruthy(); expect((await book(mathId)).outline.edited).toBe(true); expect(issues(await book(mathId))).toEqual([]);
  });
  it("after approval students still see nothing; activation makes it the book of the lessons", async () => {
    expect((await approve(mathId)).status).toBe(200); expect((await book(mathId)).chunks).toBeGreaterThan(5);
    await old.client.chat("math", "دانه‌های زرافشان را چطور می‌شماریم؟"); expect(await sent()).not.toContain("زرافشان آنها");
    expect((await activate(mathId)).status).toBe(200); expect(await card("math")).toMatchObject({ active: { id: mathId, version: 1 } });
    subjects = (await admin.get("/admin/subjects")).body.subjects; expect(subject("math").chapters.map((c) => c.sourceId)).toEqual([mathId, mathId, mathId]);
  });
  it("the lesson brings the right passage, chapter and printed page, and the reply cites it", async () => {
    await mock.set(); const { client: c } = await newStudent(admin), r = await c.chat("math", "دانه‌های زرافشان را چطور می‌شماریم؟"), s = await sent(), done = event(r.events, "done")!;
    expect(s).toContain("زرافشان"); expect(s).toContain('official="yes"'); expect(s).toMatch(/<lesson book="[^"]+" year="1405-1406" chapter="1\. شمردن/); expect(s).toContain('pages="1-2"');
    expect(done.metadata).toMatchObject({ grounding: "book", sources: [expect.objectContaining({ official: true, pageStart: 1, academicYear: YEAR, chapter: plain(TEST_CHAPTERS.math[0].title) })] });
    // Another subject's teacher never gets it.
    await mock.set(); await c.chat("arabic", "دانه‌های زرافشان"); expect(await sent()).not.toContain("زرافشان آنها");
  });
  it("a page the student names is brought, and a page that the book does not have is said to be missing", async () => {
    await mock.set(); const { client: c } = await newStudent(admin); await c.chat("math", "صفحه ۵ را توضیح بده"); expect(await sent()).toContain("فیروزهای");
    await mock.set(); await c.chat("math", "تمرین صفحه ۹۰ را حل کن"); expect(await sent()).toContain("named page 90, which this book does not have");
  });
  it("an invented page number is taken out of the reply before the student sees it", async () => {
    await mock.set({ reply: "این مطلب در صفحه ۷۷ کتاب است [منبع 1]." }); const { client: c } = await newStudent(admin), r = await c.chat("math", "دانه‌ها را بگو"); expect(r.text).toContain(UNVERIFIED_PAGE); expect(r.text).not.toContain("۷۷"); expect(event(r.events, "done")!.metadata).toMatchObject({ removedPageClaims: 1 });
    await mock.set({ reply: "حاصل $12+5=18$ است [منبع 1]." }); expect((await c.chat("math", "جمع")).text).toContain("بررسی خودکار محاسبه");
  });
  it("a new student begins at the first section, and the order is not skipped", async () => {
    const { client: c, id } = await newStudent(admin); await mock.set(); await c.stream("/ai/continue-lesson", { subject: "math", mode: "from_zero" }); const s = await sent(); expect(s).toContain('part="1/2"'); expect(s).toContain("next section: ");
    const [t] = subject("math").chapters[0].topics; await query("insert into topic_mastery (student_id, topic_id, mastery_score, attempts, taught_at) values ($1, $2, 95, 9, now()) on conflict (student_id, topic_id) do update set mastery_score = 95, attempts = 9, taught_at = now()", [id, t.id]);
    await mock.set(); await c.stream("/ai/continue-lesson", { subject: "math", mode: "continue" }); expect(await sent()).toContain('part="2/2"');
  });
  it("the next class goes on from the page that was reached", async () => {
    const { client: c, id } = await newStudent(admin), [t] = subject("math").chapters[0].topics; await mock.set(); await c.chat("math", "صفحه ۲ را بگو", { topicId: t.id });
    expect((await query("select last_page from learning_profiles p join subjects s on s.id = p.subject_id where p.student_id = $1 and s.code = 'math'", [id]))[0].last_page).toBe(2);
    await mock.set(); await c.stream("/ai/continue-lesson", { subject: "math", mode: "continue" }); expect(await sent()).toContain('last_page_taught="2"');
    // Another student's place in the book is their own.
    const other = await newStudent(admin); await mock.set(); await other.client.stream("/ai/continue-lesson", { subject: "math", mode: "continue" }); expect(await sent()).not.toContain("last_page_taught");
  });
  it("earlier progress goes on in the book, and nothing of it was deleted", async () => {
    const rows = await query<{ code: string; mastery_score: string }>("select t.code, m.mastery_score from topic_mastery m join curriculum_topics t on t.id = m.topic_id where m.student_id = $1 order by t.code", [old.id]);
    expect(rows.map((r) => Number(r.mastery_score))).toEqual([72, 72]); expect((await query("select count(*)::int as n from conversations where student_id = $1", [old.id]))[0].n).toBeGreaterThan(0);
    // Its bank questions serve the section that continues it.
    const t = subject("math").chapters[0].topics[0], a = await old.client.post("/assessments/start", { subject: "math", kind: "practice", topicId: t.id }); expect(a.status).toBe(200); expect((await old.client.get(`/assessments/${a.body.attemptId}`)).body.items.length).toBeGreaterThan(0);
  });
  it("chapters of the book cannot be changed by hand, and the approved book is locked", async () => {
    const c = subject("math").chapters[0]; expect((await admin.call("PATCH", `/admin/chapters/${c.id}`, { title: "عنوان دیگر" })).body.error.code).toBe("book_outline"); expect((await admin.call("DELETE", `/admin/topics/${c.topics[0].id}`)).status).toBe(409);
    expect((await admin.call("PATCH", `/admin/curriculum/books/${mathId}`, { firstPageNumber: 5 })).body.error.code).toBe("approved_locked"); expect((await admin.call("DELETE", `/admin/curriculum/sources/${mathId}`)).body.error.code).toBe("book_in_history");
  });
  it("students and observers reach neither the file nor the review", async () => {
    const watcher = (await newStaff(boss, "supervisor")).client, [f] = await query<{ id: string }>("select file_id as id from curriculum_sources where id = $1", [mathId]);
    for (const c of [old.client, watcher, new Client()]) { for (const p of ["/admin/curriculum/sync", `/admin/curriculum/books/${mathId}`, `/admin/curriculum/books/${mathId}/questions`]) expect([401, 403]).toContain((await c.get(p)).status); for (const p of ["/admin/curriculum/sync", "/admin/curriculum/sync/run", `/admin/curriculum/books/${mathId}/activate`]) expect([401, 403]).toContain((await c.post(p, { academicYear: YEAR, gradeId, subjectIds: [subject("math").id] })).status); expect([401, 403, 404]).toContain((await c.raw("GET", `/api/files/${f.id}`)).status); }
  });
});

describe("a new edition", () => {
  it("waits beside the active one; the old one keeps teaching until the new one is activated, and can come back", async () => {
    const chapters = structuredClone(TEST_CHAPTERS.math); chapters[1].title = "پلکان عددهای آزمایشی"; chapters[0].sections[0].lines[0] = "برای شمردن دانه‌های مرجانی آن‌ها را در دسته‌های ده‌تایی می‌گذاریم.";
    const v1 = (await card("math")).active!.id, next = testBook({ subject: "math", chapters, printing: "دوم" });
    await site("/__routes", { set: { "/files/math.pdf": { type: "application/pdf", base64: Buffer.from(next).toString("base64") } } }); await sync(["math"]);
    const c = await until(async () => { const x = await card("math"); return x.job!.status === "awaiting_review" && x.latest!.version > 1 && x; }, 40_000), v2 = c.latest!.id; expect(c.active!.id).toBe(v1);
    const { client: s } = await newStudent(admin), ask = async () => { await mock.set(); await s.chat("math", "دانه‌های دسته‌های ده‌تایی"); return sent(); }; expect(await ask()).toContain("زرافشان");
    const diff = (await admin.get(`/admin/curriculum/books/${v2}/compare?with=${v1}`)).body; expect(diff.chapters).toEqual([expect.objectContaining({ kind: "renamed", number: 2 })]); expect(diff.changedPages).toContain(1); expect(diff.sameFile).toBe(false);
    expect((await approve(v2)).status).toBe(200); expect(await ask()).toContain("زرافشان");
    expect((await activate(v2)).status).toBe(200); const now = await ask(); expect(now).toContain("مرجانی"); expect(now).not.toContain("زرافشان");
    expect((await query("select state from curriculum_source_versions where source_id = $1", [v1]))[0].state).toBe("historical"); expect((await book(v1)).chunks).toBeGreaterThan(0);
    expect((await activate(v1)).status).toBe(200); expect(await ask()).toContain("زرافشان");
  });
  it("a book of another year is never used, also when it is approved and active there", async () => {
    const chapters = structuredClone(TEST_CHAPTERS.math); chapters[0].sections[0].lines[0] = "دانه‌های خاکستری سال پیش در دسته‌های ده‌تایی.";
    const id = await handIn({ subject: "math", year: "1404-1405", chapters }); expect((await approve(id)).status).toBe(200); expect((await activate(id)).status).toBe(200);
    const { client: s } = await newStudent(admin); await mock.set(); await s.chat("math", "دانه‌های خاکستری دسته‌های ده‌تایی"); const text = await sent(); expect(text).toContain("زرافشان"); expect(text).not.toContain("خاکستری سال");
  });
  it("taking an active book back stops its use at once", async () => {
    const id = (await card("math")).active!.id, { client: s } = await newStudent(admin); expect((await admin.post(`/admin/curriculum/books/${id}/withdraw`, { decision: "pending" })).status).toBe(200);
    await mock.set(); const r = await s.chat("math", "دانه‌های زرافشان"); expect(await sent()).not.toContain("زرافشان آنها"); expect(event(r.events, "done")!.metadata.grounding).toBe("no_book");
    expect((await approve(id)).status).toBe(200); expect((await activate(id)).status).toBe(200);
  });
});

describe("the teaching test with questions of the book", () => {
  it("counts a question only after the program and a person agree", async () => {
    const id = (await card("math")).active!.id, path = `/admin/curriculum/books/${id}/questions`; expect((await admin.post(path, { page: 900, question: "سؤال", answer: "1" })).body.error.code).toBe("no_page");
    const { body: q } = await admin.post(path, { page: 1, question: "پنج دسته ده‌تایی و دو دانه چند دانه است؟", answer: "52" }); expect((await admin.post(`${path}/${q.id}/verdict`, { verdict: "good" })).body.error.code).toBe("not_run");
    await mock.set({ reply: "پنج دسته می‌شود پنجاه و با دو دانه $50+2=52$ [منبع 1]." }); const r = await admin.post(`${path}/${q.id}/run`); expect(r.body.lastChecks).toEqual({ grounded: true, pageCorrect: true, answerFound: true, pageClaimsRemoved: 0 }); expect((await admin.get(path)).body.test).toMatchObject({ run: 1, passed: 0, complete: false });
    await admin.post(`${path}/${q.id}/verdict`, { verdict: "good" }); expect((await admin.get(path)).body.test).toMatchObject({ passed: 1, needed: 5, complete: false });
    await mock.set({ reply: "نمی‌دانم." }); expect((await admin.post(`${path}/${q.id}/run`)).body).toMatchObject({ humanVerdict: null, lastChecks: { grounded: false, answerFound: false } });
  });
});

describe("the pages of the panel", () => {
  it("show the three books, their state and the review", async () => {
    const p = await admin.page("/admin/curriculum/sync"); expect(p.status).toBe(200); for (const t of ["همگام‌سازی خودکار کتاب‌های درسی", "کتاب ریاضی", "کتاب عربی", "کتاب انگلیسی", "فعال برای تدریس", "آخرین همگام‌سازی موفق"]) expect(p.html).toContain(t);
    const id = (await card("english")).latest!.id, r = await admin.page(`/admin/curriculum/books/${id}`); expect(r.status).toBe(200); for (const t of ["تأیید نهایی", "شماره صفحه‌ها با کتاب چاپی یکی است", "The Test Harbour", "حقوق ناشر"]) expect(r.html).toContain(t); expect(r.html).not.toContain("فعال کردن برای تدریس");
    expect((await admin.page("/admin/curriculum/books/not-an-id")).html).not.toContain("مشخصات کتاب"); expect((await admin.page("/admin/sources")).html).toContain(`/admin/curriculum/books/${id}`);
  });
  it("a catalog page that says no year needs a person", async () => {
    await site("/__routes", { set: { "/books/2": { type: "text/html; charset=utf-8", body: bookPage({ title: "عربی پایه هفتم", year: "نامشخص", links: `<a href="/files/arabic.pdf">کل کتاب</a>` }) } } }); expect((await sync(["arabic"], boss)).body.started).toBe(1); const c = await settled("arabic"); expect(c.job!.errorCode).toBe("year_not_shown");
  });
});
