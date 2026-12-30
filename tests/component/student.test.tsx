import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth-forms";
import { AnswerInput, GuidedQuestion } from "@/components/learn/question";
import { RichText } from "@/components/learn/rich-text";
import { AttemptRunner } from "@/components/student/attempt";
import { Classroom, splitContent } from "@/components/student/classroom";
import type { ChatEvent } from "@/server/ai/orchestrator";
import type { AttemptView } from "@/server/services/assessments";
import type { PublicQuestion } from "@/domain/questions";

type Handler = (path: string, body: never, init?: RequestInit) => Response | Promise<Response>;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const sse = (...events: ChatEvent[]) => new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
let calls: { path: string; method: string; body: Record<string, unknown> }[];
const server = (h: Handler) => vi.stubGlobal("fetch", vi.fn(async (u: string, i?: RequestInit) => { const body = typeof i?.body === "string" ? JSON.parse(i.body) : {}; calls.push({ path: u.replace("/api", ""), method: i?.method ?? "GET", body }); return h(u.replace("/api", ""), body as never, i); }));
beforeEach(() => { calls = []; localStorage.clear(); window.matchMedia ??= (() => ({ matches: true })) as never; Element.prototype.scrollIntoView = () => {}; window.scrollTo = (() => {}) as never; });
afterEach(() => vi.unstubAllGlobals());

const q = (o: Partial<PublicQuestion> = {}): PublicQuestion => ({ id: "q1", sequence: 1, type: "short_answer", difficulty: 1, maxScore: 1, content: { stem: "حاصل $2+2$؟", answerLang: "math" }, ...o });
const T = "11111111-1111-4111-8111-111111111111", C = "22222222-2222-4222-8222-222222222222", X = "33333333-3333-4333-8333-333333333333";
const attempt = (o: Partial<AttemptView> = {}): AttemptView => ({ id: X, kind: "practice", title: "تمرین", status: "in_progress", guided: true, subject: { code: "math", name: "ریاضی", color: "violet", contentLang: "math" }, topicId: T, totalQuestions: 1, answeredCount: 0, score: null, totalScore: 1, percent: null, completedAt: null, report: null, placement: null as never, items: [{ question: q(), draft: null, result: null }], ...o });
const props = { subject: { code: "math", name: "ریاضی", color: "violet", contentLang: "math" }, teacher: { name: "استاد کیان", avatar: "math" }, problem: null, chapters: [{ id: "c", number: 1, title: "فصل یک", topics: [{ id: T, title: "عدد صحیح", description: "", status: "learning" as const, mastery: 10 }] }], conversations: [], initial: null, startTopicId: T, startMode: "fix" as const, placementDone: true };
const meta: ChatEvent = { type: "meta", conversationId: C, messageId: "m", topic: { id: T, title: "عدد صحیح" } };

describe("text of the teacher", () => {
  it("shows formulas, tables and lists, and never runs HTML", () => {
    const { container } = render(<RichText text={"حاصل $\\frac{1}{2}$\n\n| الف | ب |\n|---|---|\n| ۱ | ۲ |\n\n<img src=x onerror=alert(1)><script>alert(1)</script>\n\n[x](javascript:alert(1))"} />);
    expect(container.querySelector(".katex")).toBeTruthy(); expect(container.querySelector("table")).toBeTruthy(); expect(container.querySelector("script, img")).toBeNull(); expect(container.innerHTML).not.toContain("javascript:");
  });
  it("splits exercise marks out of the text", () => expect(splitContent(`الف [[exercise:${X}]] ب`).map((p) => p.kind)).toEqual(["text", "exercise", "text"]));
});

describe("answers", () => {
  it("multiple choice returns the index, sentence building the sentence", async () => {
    const on = vi.fn(), u = userEvent.setup(), { rerender } = render(<AnswerInput question={q({ type: "multiple_choice", content: { stem: "?", options: ["الف", "ب"] } })} value="" onChange={on} />); await u.click(screen.getByRole("radio", { name: "ب" })); expect(on).toHaveBeenLastCalledWith("1");
    rerender(<AnswerInput key="2" question={q({ type: "sentence_building", content: { stem: "?", tokens: ["name", "My", "is"], answerLang: "en" } })} value="" onChange={on} />); for (const w of ["My", "name", "is"]) await u.click(screen.getByRole("button", { name: w })); expect(on).toHaveBeenLastCalledWith("My name is");
  });
  it("a wrong answer shows the hint and allows one more try", async () => {
    const u = userEvent.setup(), done = vi.fn(), base = { questionId: "q1", answerId: "a", maxScore: 1, gradedBy: "engine", tries: 1 };
    server((_p, b: { answer: string }) => json(b.answer === "5" ? { saved: true, done: false, result: { ...base, answer: "5", status: "wrong", score: 0, feedback: "خطای محاسبه", canRetry: true, hint: "دوباره بشمار" } } : { saved: true, done: true, result: { ...base, answer: "4", tries: 2, status: "partial", score: 0.5, feedback: "", canRetry: false, explanation: "دو و دو چهار" } }));
    render(<GuidedQuestion attemptId={X} question={q()} initial={null} onResult={done} />);
    await u.type(screen.getByLabelText("پاسخ تو"), "5"); await u.click(screen.getByRole("button", { name: /بررسی|ثبت|فرستادن/ })); expect(await screen.findByText("دوباره بشمار")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: /دوباره/ })); const box = screen.getByLabelText("پاسخ تو"); await u.clear(box); await u.type(box, "4"); await u.click(screen.getByRole("button", { name: /بررسی|ثبت|فرستادن/ })); expect(await screen.findByText("دو و دو چهار")).toBeTruthy(); expect(done).toHaveBeenLastCalledWith(expect.objectContaining({ status: "partial" }), true);
  });
});

describe("the class", () => {
  it("streams an answer, keeps the conversation, and continues in it", async () => {
    server((p) => (p === "/ai/chat" ? sse(meta, { type: "delta", text: "سلام " }, { type: "delta", text: "دوست من" }, { type: "done", messageId: "t1", metadata: {} }) : json({ media: [] }))); const u = userEvent.setup(); render(<Classroom {...props} />);
    await u.type(screen.getByLabelText("پیام به معلم"), "جمع یعنی چه"); await u.click(screen.getByRole("button", { name: "فرستادن" })); expect(await screen.findByText("سلام دوست من")).toBeTruthy(); expect(screen.getByText("جمع یعنی چه")).toBeTruthy(); expect(window.location.search).toBe(`?c=${C}`);
    await u.type(screen.getByLabelText("پیام به معلم"), "بعدی"); await u.click(await screen.findByRole("button", { name: "فرستادن" })); await waitFor(() => expect(calls.filter((c) => c.path === "/ai/chat")).toHaveLength(2)); expect(calls.filter((c) => c.path === "/ai/chat")[1].body).toMatchObject({ conversationId: C, mode: "fix", topicId: T, subject: "math" });
  });
  it("shows an exercise card inside the answer", async () => { server((p) => (p === "/ai/chat" ? sse(meta, { type: "delta", text: "حل کن" }, { type: "exercise", exerciseId: "q1", attemptId: X }, { type: "done", messageId: "t", metadata: {} }) : p.startsWith("/assessments/") ? json(attempt()) : json({ media: [] }))); const u = userEvent.setup(); render(<Classroom {...props} />); await u.type(screen.getByLabelText("پیام به معلم"), "تمرین"); await u.click(screen.getByRole("button", { name: "فرستادن" })); expect(await screen.findByLabelText("پاسخ تو")).toBeTruthy(); });
  it("a failure offers a retry with the same message, written once on the screen", async () => {
    let n = 0; server((p) => (p !== "/ai/chat" ? json({ media: [] }) : ++n === 1 ? sse(meta, { type: "error", code: "ai_capacity", message: "مدل شلوغ است" }) : sse(meta, { type: "delta", text: "حالا شد" }, { type: "done", messageId: "t", metadata: {} }))); const u = userEvent.setup(); render(<Classroom {...props} />);
    await u.type(screen.getByLabelText("پیام به معلم"), "سؤال من"); await u.click(screen.getByRole("button", { name: "فرستادن" })); await screen.findByText("مدل شلوغ است"); await u.click(screen.getByRole("button", { name: "دوباره امتحان کن" })); await screen.findByText("حالا شد");
    const sent = calls.filter((c) => c.path === "/ai/chat"); expect(sent[1].body.clientMessageId).toBe(sent[0].body.clientMessageId); expect(sent[1].body.conversationId).toBe(C); expect(screen.getAllByText("سؤال من")).toHaveLength(1);
  });
  it("when the free allowance is used up it says so and offers no retry", async () => { server((p) => (p === "/ai/chat" ? sse(meta, { type: "error", code: "quota_exhausted", message: "سهمیه رایگان هوش مصنوعی برای امروز تمام شده است." }) : json({ media: [] }))); const u = userEvent.setup(); render(<Classroom {...props} />); await u.type(screen.getByLabelText("پیام به معلم"), "سلام"); await u.click(screen.getByRole("button", { name: "فرستادن" })); expect(await screen.findByText(/سهمیه رایگان هوش مصنوعی/)).toBeTruthy(); expect(screen.queryByRole("button", { name: "دوباره امتحان کن" })).toBeNull(); });
  it("without a configured provider it is closed, with a way to practice", () => { render(<Classroom {...props} problem="هوش مصنوعی این معلم هنوز تنظیم نشده است." />); expect(screen.getByText("کلاس الان باز نیست")).toBeTruthy(); expect((screen.getByLabelText("پیام به معلم") as HTMLTextAreaElement).disabled).toBe(true); expect(screen.getByRole("link", { name: "تمرین و آزمون" })).toBeTruthy(); });
  it("has the seven modes and larger text", async () => { const u = userEvent.setup(); render(<Classroom {...props} />); expect(within(screen.getByLabelText("حالت آموزش")).getAllByRole("option")).toHaveLength(7); await u.click(screen.getByRole("button", { name: "متن بزرگ‌تر" })); expect(document.getElementById("main")!.style.fontSize).toBe("1.12rem"); });
});

describe("exams and sign-in", () => {
  it("an exam saves by itself and submits", async () => {
    const exam = attempt({ kind: "chapter", guided: false, totalQuestions: 2, items: [{ question: q(), draft: null, result: null }, { question: q({ id: "q2", sequence: 2 }), draft: null, result: null }] });
    server((p) => (p === "/assessments/submit" ? json({ ...exam, status: "graded", score: 1, percent: 50, totalScore: 2, answeredCount: 2, report: { byTopic: [] }, items: exam.items.map((i) => ({ ...i, result: { questionId: i.question.id, answerId: i.question.id, answer: "4", tries: 1, maxScore: 1, score: 1, gradedBy: "engine", feedback: "", canRetry: false, status: "correct" } })) }) : json({ saved: true, done: false }))); const u = userEvent.setup(); render(<AttemptRunner initial={exam} />);
    await u.type(screen.getByLabelText("پاسخ تو"), "4"); await u.click(screen.getByRole("button", { name: "بعدی" })); await waitFor(() => expect(calls.some((c) => c.path === "/assessments/answer" && c.body.questionId === "q1" && c.body.answer === "4")).toBe(true));
    await u.click(screen.getByRole("button", { name: "پایان آزمون" })); expect(await screen.findByText(/۱ سؤال بی‌پاسخ/)).toBeTruthy(); await u.click(screen.getByRole("button", { name: "تمام می‌کنم" })); expect((await screen.findAllByText(/۵۰/)).length).toBeGreaterThan(0);
  });
  it("sign-in checks the fields and shows the server's answer", async () => { server(() => json({ error: { code: "bad_credentials", message: "نام کاربری یا رمز عبور درست نیست." } }, 401)); const u = userEvent.setup(); render(<LoginForm />); await u.click(screen.getByRole("button", { name: "ورود" })); expect(await screen.findByText("نام کاربری را بنویس.")).toBeTruthy(); expect(calls).toHaveLength(0); await u.type(screen.getByLabelText("نام کاربری"), "ali"); await u.type(screen.getByLabelText("رمز عبور"), "x"); await u.click(screen.getByRole("button", { name: "ورود" })); expect(await screen.findByText("نام کاربری یا رمز عبور درست نیست.")).toBeTruthy(); });
});
