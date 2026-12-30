/** Integration: accounts, import, classes, curriculum, question bank, assignments, exams, grading and the report card. */
import { createCanvas } from "@napi-rs/canvas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bossClient, Client, correctAnswer, event, mock, newStaff, newStudent, NEW_PASSWORD, pg, query, uid, until } from "../support/client";
import { docx, pdf, xlsx } from "../support/fixtures";

let boss: Client, admin: Client, subjects: { id: string; code: string; chapters: { id: string; chapterNumber: number; topics: { id: string; title: string }[] }[] }[];
beforeAll(async () => { await mock.set(); boss = await bossClient(); admin = (await newStaff(boss, "admin")).client; subjects = (await admin.get("/admin/subjects")).body.subjects; });
afterAll(() => pg.end());
const subject = (code: string) => subjects.find((s) => s.code === code)!;
async function upload(c: Client, bytes: Uint8Array<ArrayBuffer>, meta: Record<string, unknown>, name = "book.pdf") {
  const { body: u } = await c.post("/admin/curriculum/upload", { name, size: bytes.length });
  for (let i = 0; i < u.partCount; i++) expect((await c.raw("PUT", `/api/admin/curriculum/upload/${u.uploadId}/${i}`, { body: bytes.slice(i * u.partSize, (i + 1) * u.partSize) })).status).toBe(200);
  return c.post("/admin/curriculum/sources", { uploadId: u.uploadId, ...meta });
}
const ready = (id: string) => until(async () => { const { body } = await admin.get(`/admin/curriculum/sources/${id}`); return ["ready_for_review", "failed"].includes(body.source.processingStatus) && body; }, 40_000);

describe("accounts", () => {
  it("forgotten password: request, approval by a manager, one-time password", async () => {
    const s = await newStudent(admin);
    const visitor = new Client();
    expect((await visitor.post("/auth/forgot", { username: s.username })).body).toEqual((await visitor.post("/auth/forgot", { username: "nobody_here" })).body);
    const open = (await admin.get("/admin/reset-requests")).body.requests.find((r: { username: string }) => r.username === s.username);
    const r = await admin.post(`/admin/reset-requests/${open.id}`, { approve: true });
    expect(r.body.password).toBeTruthy();
    expect((await s.client.get("/auth/session")).body.user).toBeNull();
    expect((await visitor.login(s.username, NEW_PASSWORD)).status).toBe(401);
    expect((await visitor.login(s.username, r.body.password)).body.next).toBe("/change-password");
  });
  it("blocking ends the sessions and stops sign-in; unblocking opens it again", async () => {
    const s = await newStudent(admin);
    expect((await admin.call("PATCH", `/admin/students/${s.id}`, { status: "blocked" })).status).toBe(200);
    expect((await s.client.get("/student/profile")).status).toBe(401);
    expect((await new Client().login(s.username, NEW_PASSWORD)).body.error.code).toBe("account_inactive");
    await admin.call("PATCH", `/admin/students/${s.id}`, { status: "active" });
    expect((await new Client().login(s.username, NEW_PASSWORD)).status).toBe(200);
  });
  it("sessions can be listed and ended one by one", async () => {
    const s = await newStudent(admin), phone = new Client();
    await phone.login(s.username, NEW_PASSWORD);
    const other = (await s.client.get("/auth/sessions")).body.sessions.find((x: { current: boolean }) => !x.current);
    expect((await s.client.call("DELETE", `/auth/sessions/${other.id}`)).status).toBe(200);
    expect((await phone.get("/student/profile")).status).toBe(401);
    expect((await s.client.get("/student/profile")).status).toBe(200);
  });
  it("last sign-in and creation date are shown to the manager", async () => {
    const s = await newStudent(admin), row = (await admin.get(`/admin/students?search=${s.username}`)).body.rows[0];
    expect(row.lastLoginAt).toBeTruthy(); expect(row.createdAt).toBeTruthy(); expect(row.gradeTitle).toBe("پایه هفتم");
  });
  it("deleting a student removes everything that belongs to them", async () => {
    const s = await newStudent(admin);
    await s.client.chat("math", "سلام");
    expect((await admin.call("DELETE", `/admin/students/${s.id}`)).status).toBe(200);
    const [n] = await query("select (select count(*)::int from conversations where student_id = $1) + (select count(*)::int from learning_profiles where student_id = $1) as n", [s.id]);
    expect(n.n).toBe(0);
  });
  it("weak and reused passwords are refused", async () => {
    const s = await newStudent(admin), set = (newPassword: string) => s.client.post("/auth/change-password", { currentPassword: NEW_PASSWORD, newPassword });
    expect((await set("short")).status).toBe(422); expect((await set("1234567890")).status).toBe(422); expect((await set(NEW_PASSWORD)).body.error.code).toBe("same_password"); expect((await set(s.username + "-xyz")).body.error.code).toBe("weak_password");
  });
});

describe("import from CSV and Excel", () => {
  const send = async (bytes: BlobPart, name: string, dryRun: boolean) => {
    const f = new FormData(); f.set("file", new File([bytes], name)); f.set("dryRun", String(dryRun));
    const r = await admin.raw("POST", "/api/admin/students/import", { body: f });
    return { status: r.status, body: await r.json() };
  };
  it("checks first, then creates all rows", async () => {
    const cls = `هفتم ${uid()}`; await admin.post("/admin/classes", { name: cls, academicYear: "۱۴۰۵-۱۴۰۶" });
    const a = `im_${uid()}`, b = `im_${uid()}`, csv = `\uFEFFنام و نام خانوادگی,نام کاربری,شناسه دانش‌آموز,کلاس\nعلی کریمی,${a},${uid()},${cls}\nمریم نوری,${b},${uid()},${cls}\n`;
    const dry = await send(csv, "s.csv", true);
    expect(dry.body.created).toBe(0); expect(dry.body.rows.every((r: { ok: boolean }) => r.ok)).toBe(true);
    expect((await admin.get(`/admin/students?search=${a}`)).body.total).toBe(0);
    const real = await send(csv, "s.csv", false);
    expect(real.body.created).toBe(2);
    await new Client().enter(a, real.body.rows[0].password);
  });
  it("one bad row stops the whole file and names the reason", async () => {
    const u = `im_${uid()}`, r = await send(`نام,username,id\nعلی کریمی,${u},A1${uid()}\nب,بد,A2\n`, "s.csv", false);
    expect(r.body.created).toBe(0); expect(r.body.rows[1].errors.length).toBeGreaterThan(0);
    expect((await admin.get(`/admin/students?search=${u}`)).body.total).toBe(0);
  });
  it("reads a real XLSX file", async () => {
    const u = `xl_${uid()}`, r = await send(xlsx([["نام کامل", "نام کاربری", "شناسه"], ["زهرا موسوی", u, `X${uid()}`]]), "s.xlsx", false);
    expect(r.body.created).toBe(1);
  });
});

describe("curriculum", () => {
  it("subjects, chapters and topics can be added, ordered, disabled and removed", async () => {
    const code = `sci-${uid()}`, s = await admin.post("/admin/subjects", { name: "علوم", code, contentLang: "fa", color: "amber", description: "" });
    expect(s.status).toBe(200);
    const ch = await admin.post("/admin/chapters", { subjectId: s.body.id, chapterNumber: 1, title: "فصل اول" });
    const t1 = await admin.post("/admin/topics", { chapterId: ch.body.id, title: "مبحث یک", learningObjectives: ["هدف یک"] }), t2 = await admin.post("/admin/topics", { chapterId: ch.body.id, title: "مبحث دو" });
    expect((await admin.call("PUT", `/admin/chapters/${ch.body.id}/order`, { topicIds: [t2.body.id, t1.body.id] })).status).toBe(200);
    const mine = (await admin.get("/admin/subjects")).body.subjects.find((x: { code: string }) => x.code === code);
    expect(mine.chapters[0].topics.map((t: { title: string }) => t.title)).toEqual(["مبحث دو", "مبحث یک"]);
    expect((await admin.call("DELETE", `/admin/topics/${t1.body.id}`)).status).toBe(200);
    expect((await admin.call("PATCH", `/admin/subjects/${s.body.id}`, { status: "disabled" })).status).toBe(200);
    const st = await newStudent(admin);
    expect((await st.client.get("/teachers")).body.teachers.some((x: { subject: { code: string } }) => x.subject.code === code)).toBe(false);
  });

  it("TXT: extract → review → approve → the teacher cites it with the page; before approval it is invisible", async () => {
    const secret = "قورباغه‌های بنفش در مرداب نقره‌ای زندگی می‌کنند", s = subject("math");
    const r = await upload(admin, new TextEncoder().encode(`فصل ۱\n\nراهبردهای حل مسئله. ${secret}. این متن برای آزمایش نوشته شده است.`) as Uint8Array<ArrayBuffer>, { subjectId: s.id, title: "جزوه آزمایشی", sourceType: "handout", firstPageNumber: 41 }, "note.txt");
    expect(r.status).toBe(200);
    const d = await ready(r.body.id);
    expect(d.source.processingStatus).toBe("ready_for_review");
    expect(d.pages[0].pageNumber).toBe(41);
    expect(d.pages[0].chapterId).toBe(s.chapters.find((c) => c.chapterNumber === 1)!.id);

    const st = await newStudent(admin);
    await mock.set();
    expect((await st.client.chat("math", "قورباغه‌های بنفش کجا زندگی می‌کنند؟")).text).not.toContain("[منبع 1]");
    expect((await mock.requests()).requests[0].system).not.toContain("مرداب نقره‌ای");

    expect((await admin.post(`/admin/curriculum/sources/${r.body.id}/approval`, { decision: "approved" })).status).toBe(200);
    await mock.set();
    const after = await st.client.chat("math", "قورباغه‌های بنفش کجا زندگی می‌کنند؟");
    const sent = (await mock.requests()).requests[0].system;
    expect(sent).toContain("مرداب نقره‌ای"); expect(sent).toContain('official="no"');
    expect(event(after.events, "done")!.metadata.sources).toEqual([expect.objectContaining({ title: "جزوه آزمایشی", pageStart: 41, official: false })]);

    // Another subject's teacher does not get it.
    await mock.set(); await st.client.chat("english", "قورباغه‌های بنفش کجا زندگی می‌کنند؟");
    expect((await mock.requests()).requests[0].system).not.toContain("مرداب نقره‌ای");

    expect((await admin.call("PATCH", `/admin/curriculum/sources/${r.body.id}/pages/${d.pages[0].id}`, { text: "تغییر" })).status).toBe(409);
    await admin.post(`/admin/curriculum/sources/${r.body.id}/approval`, { decision: "rejected" });
    await mock.set(); await st.client.chat("math", "قورباغه‌های بنفش کجا زندگی می‌کنند؟");
    expect((await mock.requests()).requests[0].system).not.toContain("مرداب نقره‌ای");
    expect((await admin.call("DELETE", `/admin/curriculum/sources/${r.body.id}`)).status).toBe(200);
  });
  it("PDF: text page by page, chapters recognised", async () => {
    const s = subject("english"), r = await upload(admin, pdf(["Lesson 1\nHello, my name is Test Person.\nThis is page one.", "More text on the second page of lesson one.", "Lesson 2\nMy classmates and I are friends in this test."]), { subjectId: s.id, title: "کتاب آزمایشی", sourceType: "official_book", publisher: "ناشر آزمایشی", edition: "1405" });
    const d = await ready(r.body.id), ch = (n: number) => s.chapters.find((c) => c.chapterNumber === n)!.id;
    expect(d.pages.map((p: { chapterId: string }) => p.chapterId)).toEqual([ch(1), ch(1), ch(2)]);
    expect(d.pages[2].text).toContain("classmates");
    const img = await admin.raw("GET", `/api/admin/curriculum/sources/${r.body.id}/pages/${d.pages[0].id}/image`);
    expect(img.headers.get("content-type")).toBe("image/jpeg");
    expect((await img.arrayBuffer()).byteLength).toBeGreaterThan(2000);
    const again = await upload(admin, pdf(["Lesson 1\nHello, my name is Test Person.\nThis is page one.", "More text on the second page of lesson one.", "Lesson 2\nMy classmates and I are friends in this test."]), { subjectId: s.id, title: "همان کتاب", sourceType: "official_book" });
    expect(again.body.error.code).toBe("duplicate_file");
  });
  it("DOCX is read", async () => {
    const r = await upload(admin, docx(["Lesson 3", "Ages and numbers for the word file test."]), { subjectId: subject("english").id, title: "فایل ورد", sourceType: "supplementary" }, "a.docx");
    expect((await ready(r.body.id)).pages[0].text).toContain("word file test");
  });
  it("a page photo without text can be read by the model, or typed", async () => {
    const c = createCanvas(200, 200), x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 200, 200);
    const r = await upload(admin, new Uint8Array(c.toBuffer("image/png")) as Uint8Array<ArrayBuffer>, { subjectId: subject("arabic").id, title: "عکس صفحه", sourceType: "supplementary" }, "p.png");
    const d = await ready(r.body.id);
    expect(d.missing).toBe(1);
    expect((await admin.post(`/admin/curriculum/sources/${r.body.id}/approval`, { decision: "approved" })).body.error.code).toBe("no_text");
    await mock.set();
    expect((await admin.post(`/admin/curriculum/sources/${r.body.id}/pages/${d.pages[0].id}/read`)).body.text).toContain("متن آزمایشی");
    expect((await mock.requests()).requests[0].images).toBe(1);
  });
  it("a file of the wrong type is refused after its bytes are checked", async () => {
    const r = await upload(admin, new Uint8Array([0x4d, 0x5a, 0, 1, 2, 3]) as Uint8Array<ArrayBuffer>, { subjectId: subject("math").id, title: "برنامه", sourceType: "handout" }, "fake.pdf");
    expect(r.status).toBe(415);
  });
  it("a file larger than one part arrives in parts", async () => {
    const r = await upload(admin, new TextEncoder().encode("Lesson 1 big file. " + "word ".repeat(800_000)) as Uint8Array<ArrayBuffer>, { subjectId: subject("english").id, title: "فایل بزرگ", sourceType: "supplementary" }, "big.txt");
    expect(r.status).toBe(200);
    expect((await ready(r.body.id)).source.processingStatus).toBe("ready_for_review");
  });
});

describe("question bank and assignments", () => {
  it("a question can be written, edited and disabled; a broken one is refused", async () => {
    const topicId = subject("math").chapters[1].topics[0].id;
    const question = { type: "short_answer", difficulty: 1, content: { stem: "حاصل $3+4$؟", answerLang: "math" }, expected: { kind: "number", value: "7" }, hint: "بشمار", explanation: "" };
    const r = await admin.post("/admin/questions", { topicId, question });
    expect(r.status).toBe(200);
    expect((await admin.post("/admin/questions", { topicId, question: { ...question, type: "multiple_choice" } })).status).toBe(422);
    const [{ id }] = await query<{ id: string }>("select id from questions where content->>'stem' = $1", [question.content.stem]);
    expect((await admin.call("PUT", `/admin/questions/${id}`, { topicId, question: { ...question, difficulty: 2 } })).status).toBe(200);
    expect((await admin.call("PATCH", `/admin/questions/${id}`, { status: "disabled" })).status).toBe(200);
  });
  it("questions drafted by the model wait as drafts, and one with a wrong key is thrown away", async () => {
    await mock.set();
    const topicId = subject("math").chapters[1].topics[0].id, r = await admin.post("/admin/questions/draft", { topicId, count: 2, difficulty: 1 });
    expect(r.body).toEqual({ saved: 1, rejected: 1 });
    const [q] = await query("select status, origin from questions where topic_id = $1 and origin = 'ai'", [topicId]);
    expect(q).toEqual({ status: "draft", origin: "ai" });
  });
  it("a class assignment appears for its students, once", async () => {
    const cls = await admin.post("/admin/classes", { name: `تکلیف ${uid()}`, academicYear: "1405-1406" }), s = await newStudent(admin, { classId: cls.body.id }), other = await newStudent(admin), math = subject("math");
    const a = await admin.post("/admin/assignments", { classId: cls.body.id, subjectId: math.id, kind: "practice", topicId: math.chapters[1].topics[0].id, title: "تمرین هفته", questionCount: 2 });
    expect(a.status).toBe(200);
    const pending = (await s.client.get("/student/dashboard")).body.pending.assignments;
    expect(pending.map((p: { title: string }) => p.title)).toEqual(["تمرین هفته"]);
    expect((await other.client.post("/assessments/start", { assignmentId: a.body.id })).status).toBe(404);
    const { body: { attemptId } } = await s.client.post("/assessments/start", { assignmentId: a.body.id });
    for (const i of (await s.client.get(`/assessments/${attemptId}`)).body.items) await s.client.post("/assessments/answer", { attemptId, questionId: i.question.id, answer: await correctAnswer(i.question.id) });
    expect((await s.client.post("/assessments/start", { assignmentId: a.body.id })).body.error.code).toBe("already_done");
    expect((await admin.get("/admin/assignments")).body.assignments.find((x: { id: string }) => x.id === a.body.id)).toMatchObject({ done: 1, average: 100 });
  });
});

describe("exams, grading and the report card", () => {
  const exam = async (c: Client, body: Record<string, unknown>, share: number) => {
    const s = await c.post("/assessments/start", body);
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    const v = (await c.get(`/assessments/${s.body.attemptId}`)).body;
    expect(JSON.stringify(v)).not.toContain("correctAnswer");
    for (const [i, it] of v.items.entries()) {
      const good = await correctAnswer(it.question.id), opts = it.question.content.options;
      await c.post("/assessments/answer", { attemptId: v.id, questionId: it.question.id, answer: i < v.items.length * share ? good : opts ? String((Number(good) + 1) % opts.length) : "987654" });
    }
    return (await c.post("/assessments/submit", { attemptId: v.id })).body;
  };
  it("every kind of exam runs, is graded, and reaches the report card", async () => {
    await mock.set();
    const { client: c, id } = await newStudent(admin), math = subject("math"), ch = math.chapters.find((x) => x.chapterNumber === 2)!;
    expect((await c.post("/assessments/start", { subject: "math", kind: "weekly" })).body.error.code).toBe("nothing_studied");
    const quiz = await exam(c, { subject: "math", kind: "session_quiz", topicId: ch.topics[0].id }, 1);
    expect(quiz).toMatchObject({ status: "graded", percent: 100 });
    for (const [kind, share] of [["chapter", 0.5], ["weekly", 1], ["monthly", 1], ["school_mock", 0.5], ["comprehensive", 0.3]] as const) {
      const r = await exam(c, { subject: "math", kind, ...(kind === "chapter" ? { chapterId: ch.id } : {}) }, share);
      expect(r.status, kind).toBe("graded");
      expect(r.items[0].result.correctAnswer, kind).toBeDefined();
      if (share === 1) expect(r.percent, kind).toBe(100); else expect(r.percent, kind).toBeLessThan(100);
    }
    const card = (await c.get("/student/progress")).body.subjects.find((s: { code: string }) => s.code === "math");
    expect(card.examCount).toBe(6);
    expect(card.examAverage).toBeCloseTo(card.exams.reduce((s: number, e: { percent: number }) => s + e.percent, 0) / 6, 0);
    expect(card.mastery).toBeGreaterThan(0); expect(card.mistakes.length).toBeGreaterThan(0); expect(card.insights.length).toBeGreaterThan(0);
    const [m] = await query<{ due: Date }>("select next_review_at as due from topic_mastery where student_id = $1 and topic_id = $2", [id, ch.topics[0].id]);
    expect(m.due.getTime()).toBeGreaterThan(Date.now());
    expect((await admin.get("/admin/analytics")).status).toBe(200);
    const n = await admin.post(`/admin/students/${id}/narrative`);
    expect(n.status).toBe(200);
    const sent = (await mock.requests()).requests.find((r) => r.system.startsWith("You write a short progress note"))!;
    expect(sent.user).not.toContain("دانش‌آموز آزمایشی");
  });
  it("an exam answer can be changed until submission, and nothing after it", async () => {
    const { client: c } = await newStudent(admin), t = subject("math").chapters[1].topics[0].id;
    const { body: { attemptId } } = await c.post("/assessments/start", { subject: "math", kind: "session_quiz", topicId: t }), q = (await c.get(`/assessments/${attemptId}`)).body.items[0].question;
    await c.post("/assessments/answer", { attemptId, questionId: q.id, answer: "987654" });
    await c.post("/assessments/answer", { attemptId, questionId: q.id, answer: await correctAnswer(q.id) });
    const r = (await c.post("/assessments/submit", { attemptId })).body;
    expect(r.items[0].result.status).toBe("correct");
    expect((await c.post("/assessments/answer", { attemptId, questionId: q.id, answer: "1" })).body.error.code).toBe("closed");
  });

  const descriptive = async (c: Client, answer: string) => {
    const topicId = subject("english").chapters[1].topics[0].id, stem = `توضیح بده ${uid()}`;
    await admin.post("/admin/questions", { topicId, question: { type: "descriptive", difficulty: 2, content: { stem, answerLang: "fa" }, expected: { kind: "open", model: "پاسخ نمونه" }, rubric: { criteria: [{ title: "مفهوم", points: 3 }, { title: "مثال", points: 1 }] }, hint: "", explanation: "" } });
    await query("update questions set status = 'disabled' where topic_id = $1 and content->>'stem' <> $2", [topicId, stem]);
    const { body: { attemptId } } = await c.post("/assessments/start", { subject: "english", kind: "practice", topicId, count: 1 }), q = (await c.get(`/assessments/${attemptId}`)).body.items[0].question;
    expect(q.type).toBe("descriptive");
    return { attemptId, r: (await c.post("/assessments/answer", { attemptId, questionId: q.id, answer })).body };
  };
  it("a descriptive answer is graded by rubric, with the points of every criterion shown", async () => {
    await mock.set();
    const { client: c } = await newStudent(admin), { r } = await descriptive(c, "این پاسخ با کلمه‌های خودم نوشته شده");
    expect(r.result).toMatchObject({ status: "correct", gradedBy: "ai", score: 1 });
    expect(r.result.criteria).toHaveLength(2);
  });
  it("without the model, or when it is unsure, a person grades it; the student may object to a grade", async () => {
    await mock.set({ fail: [{ status: 500, repeat: 99 }] });
    const a = await newStudent(admin), first = await descriptive(a.client, "پاسخ من");
    expect(first.r.result.status).toBe("pending");
    await mock.set();
    const b = await newStudent(admin), second = await descriptive(b.client, "نامطمئن");
    expect(second.r.result.status).toBe("pending");
    const queue = (await admin.get("/admin/grading")).body.answers, mine = queue.find((x: { answerId: string }) => x.answerId === first.r.result.answerId);
    expect((await admin.post(`/admin/grading/${mine.answerId}`, { points: 0.75, feedback: "خوب بود" })).status).toBe(200);
    const v = (await a.client.get(`/assessments/${first.attemptId}`)).body;
    expect(v.items[0].result).toMatchObject({ score: 0.75, gradedBy: "human", feedback: "خوب بود" });
    expect((await a.client.post("/assessments/objection", { answerId: mine.answerId, reason: "فکر می‌کنم کامل بود" })).status).toBe(200);
    expect((await admin.get("/admin/grading")).body.answers.some((x: { answerId: string; objection?: string }) => x.answerId === mine.answerId && x.objection)).toBe(true);
  });
});

describe("pages of the app", () => {
  it("every manager page renders", async () => {
    const s = await newStudent(boss), math = subject("math"), src = (await boss.get("/admin/curriculum/sources")).body.sources[0], agent = (await boss.get("/admin/agents")).body.agents[0], cls = (await boss.get("/admin/classes")).body.classes[0];
    const paths = ["", "/students", `/students/${s.id}`, "/classes", `/classes/${cls.id}`, "/requests", "/staff", "/account", "/audit", "/curriculum", `/curriculum?subject=${math.code}`, "/sources", `/sources/${src.id}`, "/questions", "/assignments", "/grading", "/safety", "/ai-teachers", `/ai-teachers/${agent.id}`, "/providers", "/usage", "/settings"];
    const bad = (await Promise.all(paths.map(async (p) => { const r = await boss.page("/admin" + p); return r.status !== 200 || /صفحه پیدا نشد|خطایی رخ داد/.test(r.html.replace(/<script[\s\S]*?<\/script>/g, "")) ? `${p} ${r.status}` : null; }))).filter(Boolean);
    expect(bad).toEqual([]);
  });
  it("every student page renders, before and after the first lesson", async () => {
    const s = await newStudent(admin), paths = ["/dashboard", "/plan", "/exams", "/report", "/account", "/class/english", "/class/arabic", "/class/math"];
    const check = async () => (await Promise.all(paths.map(async (p) => { const r = await s.client.page(p); return r.status === 200 ? null : `${p} ${r.status} ${r.location}`; }))).filter(Boolean);
    expect(await check()).toEqual([]);
    await s.client.chat("math", "تمرین ریاضی بده");
    expect(await check()).toEqual([]);
    expect((await s.client.page("/class/none")).html).toContain("پیدا نشد");
  });
});
