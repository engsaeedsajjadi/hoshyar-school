/**
 * Does the teacher really teach from the book? A manager enters real questions
 * of the approved book with the page and an answer that a person has checked;
 * the real teacher answers through the same retrieval as in class; the program
 * checks the citation and the page; an educator reads the reply and decides.
 * Questions and answers stay in the database, because they come from the book.
 */
import { and, asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { audit } from "../audit";
import type { CurrentUser } from "../auth";
import { badRequest, conflict, notFound } from "../errors";
import { agentForSubject, AgentUnavailable, loadAgent } from "../ai/agents";
import { completeText } from "../ai/gateway";
import { dynamicSystem, stableSystem, studentTurn } from "../ai/prompts";
import { retrieve } from "../ai/retrieval";
import { cleanPageClaims, wrongEqualities } from "@/domain/grounding";
import { evaluate, normalizeMath } from "@/domain/math-expr";
import { citedSources } from "@/domain/teacher-protocol";
import { compactAnswer, toLatinDigits } from "@/domain/text";

const { textbookQuestions: tq, curriculumSources: sources, curriculumSourceVersions: versions, sourcePages, subjects } = schema;
/** At least this many real questions of a subject must pass before its teaching is called tested. */
export const NEEDED = 5;
export const bookQuestionSchema = z.object({ page: z.number().int().min(1).max(2000), question: z.string().trim().min(3, "سؤال کتاب را بنویسید.").max(2000), answer: z.string().trim().min(1, "پاسخ بررسی‌شده را بنویسید.").max(2000) });
export async function addBookQuestion(user: CurrentUser, sourceId: string, input: z.output<typeof bookQuestionSchema>, ip: string) {
  const [s] = await db.select({ approval: sources.approvalStatus }).from(sources).innerJoin(versions, eq(versions.sourceId, sources.id)).where(eq(sources.id, sourceId));
  if (!s) throw notFound("کتاب");
  if (s.approval !== "approved") throw conflict("اول کتاب را تأیید کنید. سؤال آزمون باید از کتاب تأییدشده باشد.", "not_approved");
  const [p] = await db.select({ id: sourcePages.id }).from(sourcePages).where(and(eq(sourcePages.sourceId, sourceId), eq(sourcePages.pageNumber, input.page)));
  if (!p) throw badRequest("این شماره صفحه در کتاب نیست.", "no_page");
  const [q] = await db.insert(tq).values({ ...input, sourceId, createdBy: user.id }).returning({ id: tq.id });
  await audit({ actorId: user.id, action: "book_question.created", resourceType: "source", resourceId: sourceId, ip });
  return q;
}
export const listBookQuestions = (sourceId: string) => db.select().from(tq).where(eq(tq.sourceId, sourceId)).orderBy(asc(tq.page), asc(tq.createdAt));
export type BookQuestion = Awaited<ReturnType<typeof listBookQuestions>>[number];
export async function deleteBookQuestion(sourceId: string, id: string) {
  const r = await db.delete(tq).where(and(eq(tq.id, id), eq(tq.sourceId, sourceId))).returning({ id: tq.id });
  if (!r.length) throw notFound("سؤال");
}
/** Null when the answer is a sentence: then only a person can judge it. */
export function answerIn(reply: string, answer: string, maths: boolean): boolean | null {
  const n = maths ? evaluate(answer) : null;
  if (n !== null) return (normalizeMath(reply.replace(/[=\n،؛]/g, " ").replace(/ /g, "|")).split("|").some((t) => { const v = evaluate(t.replace(/[.:]+$/, "")); return v !== null && Math.abs(v - n) < 1e-6; })) || toLatinDigits(reply).split(/[^\d.\-/]+/).some((t) => t !== "" && evaluate(t) !== null && Math.abs(evaluate(t)! - n) < 1e-6);
  const a = compactAnswer(answer);
  return a.length && a.length <= 40 ? compactAnswer(reply).includes(a) : null;
}
export async function runBookQuestion(sourceId: string, id: string) {
  const [row] = await db.select({ q: tq, s: sources, lang: subjects.contentLang, state: versions.state }).from(tq).innerJoin(sources, eq(sources.id, tq.sourceId)).innerJoin(versions, eq(versions.sourceId, sources.id)).innerJoin(subjects, eq(subjects.id, sources.subjectId)).where(and(eq(tq.id, id), eq(tq.sourceId, sourceId)));
  if (!row) throw notFound("سؤال");
  if (row.state !== "active") throw conflict("این آزمون روی نسخه فعال اجرا می‌شود. اول این نسخه را فعال کنید.", "not_active");
  const ref = await agentForSubject(row.s.subjectId, row.s.gradeId);
  if (!ref) throw new AgentUnavailable("disabled");
  const agent = await loadAgent(ref.id, { allowDisabled: true });
  const found = await retrieve({ subjectId: row.s.subjectId, gradeId: row.s.gradeId, query: row.q.question, topicId: null, chapterId: null, agentId: agent.id, useAllSources: agent.config.useAllSources });
  if (found.book && found.book.sourceId !== sourceId) throw conflict("سال تحصیلی این کتاب با سال تنظیم‌شده مدرسه یکی نیست.", "wrong_year");
  const learning = { level: "beginner" as const, topic: null, weak: [], due: [], mistakes: [], summary: "", nextPlan: "" };
  const r = await completeText({ agent, tier: "standard", purpose: "evaluation", subjectId: row.s.subjectId, reasoning: false, maxTokens: 900, system: { stable: stableSystem(agent), dynamic: dynamicSystem({ mode: "fix", learning, sources: found.passages, book: found.book, missingPages: found.missingPages, media: [] }) },
    turns: [{ role: "user", text: studentTurn(`${row.q.question}\nدو بار تلاش کردم و درست نشد. حل کامل را از روی کتاب توضیح بده و منبع را بنویس.`) }] });
  const cited = citedSources(r.text, found.passages.map((p) => p.n)), used = found.passages.filter((p) => cited.includes(p.n) && p.official), claims = cleanPageClaims(r.text, found.passages.map((p) => ({ from: p.pageStart, to: p.pageEnd })));
  const checks = { grounded: used.length > 0, pageCorrect: used.some((p) => Math.abs(p.pageStart - row.q.page) <= 1), answerFound: row.lang === "math" && wrongEqualities(r.text).length ? false : answerIn(r.text, row.q.answer, row.lang === "math"), pageClaimsRemoved: claims.removed };
  // A new reply needs a new judgement.
  const [saved] = await db.update(tq).set({ lastRunAt: new Date(), lastReply: r.text, lastChecks: checks, humanVerdict: null, humanNote: "" }).where(eq(tq.id, id)).returning();
  return saved;
}
export const verdictSchema = z.object({ verdict: z.enum(["good", "bad"]), note: z.string().trim().max(1000).default("") });
export async function judgeBookQuestion(user: CurrentUser, sourceId: string, id: string, input: z.output<typeof verdictSchema>, ip: string) {
  const [q] = await db.update(tq).set({ humanVerdict: input.verdict, humanNote: input.note }).where(and(eq(tq.id, id), eq(tq.sourceId, sourceId), sql`${tq.lastRunAt} is not null`)).returning({ id: tq.id });
  if (!q) throw badRequest("اول پاسخ معلم هوشمند را بگیرید.", "not_run");
  await audit({ actorId: user.id, action: "book_question.judged", resourceType: "source", resourceId: sourceId, metadata: { verdict: input.verdict }, ip });
}
export type TeachingTest = { questions: number; run: number; passed: number; needed: number; complete: boolean };
/** "Teaches from the book" is said of a subject only when enough real questions passed both the program and a person, and none failed. */
export function teachingTest(list: Pick<BookQuestion, "lastChecks" | "humanVerdict" | "lastRunAt">[]): TeachingTest {
  const passed = list.filter((q) => q.lastChecks?.grounded && q.lastChecks.pageCorrect && q.lastChecks.answerFound !== false && q.humanVerdict === "good").length;
  return { questions: list.length, run: list.filter((q) => q.lastRunAt).length, passed, needed: NEEDED, complete: passed >= NEEDED && passed === list.length };
}
