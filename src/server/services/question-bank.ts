import { and, asc, count, desc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../db";
import { audit } from "../audit";
import type { CurrentUser } from "../auth";
import { badRequest, notFound } from "../errors";
import { agentForSubject, AgentUnavailable, loadAgent } from "../ai/agents";
import { draftQuestions } from "../ai/json-tasks";
import { retrieve } from "../ai/retrieval";
import { gradeWithEngine } from "@/domain/grading";
import { describeExpected, questionInputSchema, QUESTION_TYPES, type QuestionInput } from "@/domain/questions";
import { gradeByHand } from "./assessments";
import { questionTopics } from "./learning";
import { visibleClasses, visibleStudents, assertClass } from "./scope";

const { questions: q, curriculumTopics: topics, curriculumChapters: chapters, subjects, assignments, classes, assessments, assessmentAttempts: attempts, assessmentAnswers: answers, assessmentQuestions: aq, students, users } = schema;

export const questionFilter = z.object({ subjectId: z.uuid().optional(), topicId: z.uuid().optional(), type: z.enum(QUESTION_TYPES).optional(), status: z.enum(["active", "draft", "disabled"]).optional(), search: z.string().max(100).optional(), page: z.coerce.number().int().min(1).default(1) });
export async function listQuestions(f: z.output<typeof questionFilter>) {
  const size = 20;
  const where = and(f.subjectId ? eq(q.subjectId, f.subjectId) : undefined, f.topicId ? eq(q.topicId, f.topicId) : undefined, f.type ? eq(q.type, f.type) : undefined, f.status ? eq(q.status, f.status) : undefined, f.search ? sql`${q.content}->>'stem' ilike ${"%" + f.search.replace(/[\\%_]/g, "\\$&") + "%"}` : undefined);
  const [rows, [{ total }]] = await Promise.all([
    db.select({ q, topic: topics.title, subject: subjects.name }).from(q).innerJoin(topics, eq(topics.id, q.topicId)).innerJoin(subjects, eq(subjects.id, q.subjectId)).where(where).orderBy(sql`${q.status} = 'draft' desc`, desc(q.createdAt), asc(q.externalKey)).limit(size).offset((f.page - 1) * size),
    db.select({ total: count() }).from(q).where(where),
  ]);
  return { rows: rows.map((r) => ({ ...r.q, topic: r.topic, subject: r.subject, answerText: describeExpected(r.q.expected, r.q.content) })), total, page: f.page, pages: Math.max(1, Math.ceil(total / size)) };
}
export const questionSaveSchema = z.object({ topicId: z.uuid("مبحث را انتخاب کنید."), question: questionInputSchema });
async function subjectOfTopic(topicId: string) {
  const [t] = await db.select({ subjectId: chapters.subjectId, gradeId: chapters.gradeId, title: topics.title, objectives: topics.learningObjectives, chapterId: chapters.id }).from(topics).innerJoin(chapters, eq(chapters.id, topics.chapterId)).where(eq(topics.id, topicId));
  if (!t) throw notFound("مبحث");
  return t;
}
/** The saved key must be accepted by the grader itself; otherwise every student would lose the point. */
function assertKeyWorks(x: QuestionInput) {
  if (x.expected.kind === "open") return;
  const model = x.expected.kind === "index" ? String(x.expected.index) : x.expected.kind === "bool" ? String(x.expected.value) : null;
  if (model === null) return;
  const r = gradeWithEngine(x.expected, x.content, model);
  if (r.decided && r.ratio < 1) throw badRequest("کلید این سؤال با خود سامانه تصحیح نمی‌شود. پاسخ درست را بازبینی کنید.", "bad_key");
}
export async function saveQuestion(user: CurrentUser, id: string | null, input: z.output<typeof questionSaveSchema>, ip: string) {
  assertKeyWorks(input.question);
  const t = await subjectOfTopic(input.topicId);
  const v = { ...input.question, rubric: input.question.rubric ?? null, topicId: input.topicId, subjectId: t.subjectId };
  const [row] = id ? await db.update(q).set(v).where(eq(q.id, id)).returning({ id: q.id }) : await db.insert(q).values({ ...v, origin: "admin", createdBy: user.id }).returning({ id: q.id });
  if (!row) throw notFound("سؤال");
  await audit({ actorId: user.id, action: id ? "question.updated" : "question.created", resourceType: "question", resourceId: row.id, ip });
  return row;
}
export async function setQuestionStatus(user: CurrentUser, id: string, status: "active" | "disabled", ip: string) {
  const [row] = await db.update(q).set({ status }).where(eq(q.id, id)).returning({ id: q.id });
  if (!row) throw notFound("سؤال");
  await audit({ actorId: user.id, action: `question.${status}`, resourceType: "question", resourceId: id, ip });
}
/** Past exams keep their own copy of a question, so deleting it from the bank changes no result. */
export async function deleteQuestion(user: CurrentUser, id: string, ip: string) {
  const r = await db.delete(q).where(eq(q.id, id)).returning({ id: q.id });
  if (!r.length) throw notFound("سؤال");
  await audit({ actorId: user.id, action: "question.deleted", resourceType: "question", resourceId: id, ip });
}
/** The model proposes; every proposal is a draft until a person activates it. */
export async function draftWithAi(user: CurrentUser, input: { topicId: string; count: number; difficulty: number }, ip: string) {
  const t = await subjectOfTopic(input.topicId);
  const ref = await agentForSubject(t.subjectId, t.gradeId);
  if (!ref) throw new AgentUnavailable("disabled");
  const agent = await loadAgent(ref.id, { allowDisabled: true });
  const [s] = await db.select({ lang: subjects.contentLang }).from(subjects).where(eq(subjects.id, t.subjectId));
  const { passages } = await retrieve({ subjectId: t.subjectId, gradeId: t.gradeId, query: t.title, topicId: input.topicId, chapterId: t.chapterId, agentId: agent.id, useAllSources: true });
  const r = await draftQuestions({ agent, subjectId: t.subjectId }, { topic: t.title, objectives: t.objectives, count: input.count, difficulty: input.difficulty, answerLang: s.lang as "fa", passages: passages.slice(0, 3).map((p) => p.content) });
  if (r.questions.length) await db.insert(q).values(r.questions.map((x) => ({ ...x, rubric: x.rubric ?? null, topicId: input.topicId, subjectId: t.subjectId, origin: "ai" as const, status: "draft" as const, createdBy: user.id })));
  await audit({ actorId: user.id, action: "question.ai_drafted", resourceType: "topic", resourceId: input.topicId, metadata: { saved: r.questions.length, rejected: r.rejected }, ip });
  return { saved: r.questions.length, rejected: r.rejected };
}

// ---------- assignments ----------
export const assignmentSchema = z.object({
  classId: z.uuid("کلاس را انتخاب کنید."), subjectId: z.uuid("درس را انتخاب کنید."), kind: z.enum(["practice", "session_quiz", "chapter", "comprehensive"]),
  topicId: z.uuid().nullable().default(null), chapterId: z.uuid().nullable().default(null), title: z.string().trim().min(2, "عنوان را بنویسید.").max(120), questionCount: z.number().int().min(1).max(30).default(10), dueAt: z.iso.datetime().nullable().default(null),
}).refine((v) => !["practice", "session_quiz"].includes(v.kind) || v.topicId, { message: "مبحث را انتخاب کنید.", path: ["topicId"] }).refine((v) => v.kind !== "chapter" || v.chapterId, { message: "فصل را انتخاب کنید.", path: ["chapterId"] });
export async function createAssignment(user: CurrentUser, input: z.output<typeof assignmentSchema>, ip: string) {
  await assertClass(user, input.classId);
  const scope = input.topicId ? await subjectOfTopic(input.topicId) : null;
  if (scope && scope.subjectId !== input.subjectId) throw badRequest("این مبحث مال درس دیگری است.");
  const named = input.topicId ? [input.topicId] : input.kind === "chapter" ? (await db.select({ id: topics.id }).from(topics).where(and(eq(topics.chapterId, input.chapterId!), eq(topics.status, "active")))).map((t) => t.id) : null;
  const scopeIds = named && [...(await questionTopics(named)).keys()];
  const [{ n }] = await db.select({ n: count() }).from(q).innerJoin(topics, eq(topics.id, q.topicId)).where(and(eq(q.status, "active"), eq(q.subjectId, input.subjectId), scopeIds ? inArray(q.topicId, scopeIds.length ? scopeIds : ["00000000-0000-0000-0000-000000000000"]) : undefined));
  if (!n) throw badRequest("برای این بخش سؤال فعالی در بانک نیست.", "no_questions");
  const [a] = await db.insert(assignments).values({ ...input, dueAt: input.dueAt ? new Date(input.dueAt) : null, createdBy: user.id }).returning({ id: assignments.id });
  await audit({ actorId: user.id, action: "assignment.created", resourceType: "assignment", resourceId: a.id, ip });
  return a;
}
export async function listAssignments(user: CurrentUser) {
  return db.select({ id: assignments.id, title: assignments.title, kind: assignments.kind, questionCount: assignments.questionCount, dueAt: assignments.dueAt, createdAt: assignments.createdAt, className: classes.name, subjectName: subjects.name,
    members: sql<number>`(select count(*)::int from ${students} where class_id = ${assignments.classId})`,
    done: sql<number>`(select count(*)::int from ${assessments} e join ${attempts} t on t.assessment_id = e.id where e.assignment_id = ${assignments.id} and t.status <> 'in_progress')`,
    average: sql<number | null>`(select avg(t.score / nullif(e.total_score, 0) * 100)::float8 from ${assessments} e join ${attempts} t on t.assessment_id = e.id where e.assignment_id = ${assignments.id} and t.status = 'graded')`,
  }).from(assignments).innerJoin(classes, eq(classes.id, assignments.classId)).innerJoin(subjects, eq(subjects.id, assignments.subjectId)).where(visibleClasses(user)).orderBy(desc(assignments.createdAt)).limit(100);
}
export async function deleteAssignment(user: CurrentUser, id: string, ip: string) {
  const [a] = await db.select({ classId: assignments.classId }).from(assignments).where(eq(assignments.id, id));
  if (!a) throw notFound("تکلیف");
  await assertClass(user, a.classId);
  await db.delete(assignments).where(eq(assignments.id, id));
  await audit({ actorId: user.id, action: "assignment.deleted", resourceType: "assignment", resourceId: id, ip });
}

// ---------- answers that wait for a person ----------
export async function gradingQueue(user: CurrentUser) {
  const rows = await db.select({ a: answers, q: aq, student: users.fullName, studentId: students.id, subject: subjects.name, exam: assessments.title }).from(answers)
    .innerJoin(aq, eq(aq.id, answers.questionId)).innerJoin(attempts, eq(attempts.id, answers.attemptId)).innerJoin(assessments, eq(assessments.id, attempts.assessmentId)).innerJoin(subjects, eq(subjects.id, assessments.subjectId)).innerJoin(students, eq(students.id, attempts.studentId)).innerJoin(users, eq(users.id, students.userId))
    .where(and(visibleStudents(user), or(eq(answers.gradingStatus, "pending_review"), isNotNull(sql`${answers.detail}->>'objection'`)))).orderBy(asc(answers.answeredAt)).limit(100);
  return rows.map((r) => ({ answerId: r.a.id, student: r.student, studentId: r.studentId, subject: r.subject, exam: r.exam, content: r.q.questionContent, type: r.q.questionType, expected: describeExpected(r.q.expectedAnswer, r.q.questionContent), rubric: r.q.gradingRubric, answer: r.a.studentAnswer, maxScore: r.q.score, score: r.a.score, feedback: r.a.feedback, objection: r.a.detail.objection ?? null, criteria: r.a.detail.criteria ?? null, pending: r.a.gradingStatus === "pending_review" }));
}
export async function gradeFromQueue(user: CurrentUser, answerId: string, input: { points: number; feedback: string }, ip: string) {
  const [own] = await db.select({ id: answers.id }).from(answers).innerJoin(attempts, eq(attempts.id, answers.attemptId)).innerJoin(students, eq(students.id, attempts.studentId)).where(and(eq(answers.id, answerId), visibleStudents(user)));
  if (!own) throw notFound("پاسخ");
  await gradeByHand(answerId, input);
  await audit({ actorId: user.id, action: "answer.graded", resourceType: "answer", resourceId: answerId, metadata: { points: input.points }, ip });
}
