/** Section 18 of the brief: the same twelve steps for English, Arabic and Mathematics, over the real HTTP API and database. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bossClient, Client, correctAnswer, event, mock, NEW_PASSWORD, pg, query, takePlacement, uid, until } from "../support/client";

let boss: Client;
beforeAll(async () => { boss = await bossClient(); await mock.set(); });
afterAll(() => pg.end());

describe.each([
  { subject: "english", name: "انگلیسی", ask: "تمرین انگلیسی بده", wrong: "are" },
  { subject: "arabic", name: "عربی", ask: "تمرین عربی بده", wrong: "2" },
  { subject: "math", name: "ریاضی", ask: "تمرین ریاضی بده", wrong: "7" },
])("the full path in $subject", ({ subject, ask, wrong }) => {
  const student = new Client(), username = `e2e_${subject}_${uid()}`;
  let studentId = "", oneTime = "", conversationId = "", exerciseAttempt = "", questionId = "";

  it("1. the manager signs in", async () => {
    const s = await boss.get("/auth/session");
    expect(s.body.user.role).toBe("super_admin");
    expect((await boss.page("/admin")).status).toBe(200);
  });
  it("2. creates a student", async () => {
    const r = await boss.post("/admin/students", { fullName: "سارا احمدی", username, studentNumber: `E${uid()}`, classId: null });
    expect(r.status).toBe(200);
    ({ id: studentId, password: oneTime } = r.body);
    expect(oneTime.length).toBeGreaterThanOrEqual(10);
  });
  it("3. the student signs in and must change the password", async () => {
    expect((await student.login(username, oneTime)).body.next).toBe("/change-password");
    expect((await student.get("/student/dashboard")).body.error.code).toBe("password_change_required");
    expect((await student.page("/dashboard")).location).toBe("/change-password");
    expect((await student.post("/auth/change-password", { currentPassword: oneTime, newPassword: NEW_PASSWORD })).status).toBe(200);
    const page = await student.page("/dashboard");
    expect(page.status).toBe(200);
    expect(page.html).toContain("سارا");
  });
  it("4. takes the placement test, one question at a time", async () => {
    const { view, asked } = await takePlacement(student, subject, 4);
    expect(asked).toBeGreaterThanOrEqual(8);
    expect(view.status).toBe("graded");
    expect(view.placement.start).toBeTruthy();
    const [p] = await query<{ initial_level: string; start_topic_id: string }>("select p.initial_level, p.start_topic_id from learning_profiles p join subjects s on s.id = p.subject_id where p.student_id = $1 and s.code = $2", [studentId, subject]);
    expect(p.start_topic_id).toBeTruthy();
    expect(["zero", "beginner", "intermediate"]).toContain(p.initial_level);
  });
  it("5. enters the class; the teacher opens the lesson at the found topic", async () => {
    expect((await student.page(`/class/${subject}`)).status).toBe(200);
    const r = await student.stream("/ai/continue-lesson", { subject, mode: "continue" });
    expect(r.status).toBe(200);
    conversationId = event(r.events, "meta")!.conversationId;
    expect(event(r.events, "done")).toBeTruthy();
  });
  it("6. talks with the teacher, and the conversation is stored", async () => {
    const r = await student.chat(subject, "این مبحث را ساده توضیح بده", { conversationId, mode: "continue" });
    expect(r.text).toContain("پاسخ آزمایشی معلم");
    expect(r.events.filter((e) => e.type === "delta").length).toBeGreaterThan(1);
    const c = await student.get(`/ai/conversations/${conversationId}`);
    expect(c.body.messages.map((m: { role: string }) => m.role)).toEqual(["teacher", "student", "teacher"]);
  });
  it("7. receives an exercise without its key", async () => {
    const r = await student.chat(subject, ask, { conversationId });
    const e = event(r.events, "exercise")!;
    expect(e).toBeTruthy();
    exerciseAttempt = e.attemptId; questionId = e.exerciseId;
    const a = await student.get(`/assessments/${exerciseAttempt}`);
    expect(JSON.stringify(a.body)).not.toMatch(/expected|correctAnswer|explanation/);
  });
  it("8 and 9. answers; a mistake earns a hint and a second try, then the answer is graded", async () => {
    const first = await student.post("/assessments/answer", { attemptId: exerciseAttempt, questionId, answer: wrong });
    expect(first.body.result).toMatchObject({ status: "wrong", canRetry: true });
    expect(first.body.result.hint).toBeTruthy();
    expect(first.body.result.correctAnswer).toBeUndefined();
    const second = await student.post("/assessments/answer", { attemptId: exerciseAttempt, questionId, answer: await correctAnswer(questionId) });
    expect(second.body).toMatchObject({ done: true, result: { status: "partial", score: 0.5, canRetry: false } });
    expect(second.body.result.explanation).toBeTruthy();
  });
  it("10. the progress is in the learning profile", async () => {
    await student.post(`/ai/conversations/${conversationId}/finish`);
    const p = await until(async () => (await query<{ learning_summary: string }>("select p.learning_summary from learning_profiles p join subjects s on s.id = p.subject_id where p.student_id = $1 and s.code = $2 and p.learning_summary <> ''", [studentId, subject]))[0]);
    expect(p.learning_summary).toContain("خلاصه آزمایشی");
    const [m] = await query<{ n: number; mistakes: number }>("select (select count(*)::int from topic_mastery where student_id = $1 and attempts > 0) as n, (select count(*)::int from mistake_records where student_id = $1) as mistakes", [studentId]);
    expect(m.n).toBeGreaterThan(0);
    expect(m.mistakes).toBeGreaterThan(0);
    const card = (await student.get("/teachers")).body.teachers.find((t: { subject: { code: string } }) => t.subject.code === subject);
    expect(card.progress).toBeGreaterThan(0);
    expect(card.exercises).toBeGreaterThan(0);
  });
  it("11. signs out, and the old cookie is dead", async () => {
    const old = student.cookie;
    expect((await student.post("/auth/logout")).status).toBe(200);
    student.cookie = old;
    expect((await student.get("/student/dashboard")).status).toBe(401);
  });
  it("12. the manager sees the report", async () => {
    const r = await boss.get(`/admin/students/${studentId}`);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body.report)).toContain("beginner");
    expect((await boss.page(`/admin/students/${studentId}`)).html).toContain("سارا احمدی");
  });
});
